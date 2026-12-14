import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client';
import * as schema from '../db/schema';
import { AppError } from '../middleware/errorHandler';
import { can, getRolePermission } from '../policy';
import { normalizeRoleName } from '../services/tenantConfigService';
import {
  computeObligationAggregate,
  financialProfilingRepository as repo,
} from '../repositories/financialProfilingRepository';
import { loanProductRepository } from '../repositories/loanProductRepository';
import { canViewCustomerFinancialProfile, canEditCustomerFinancialProfile } from '../security/financialProfilingAuth';
import {
  OBLIGATION_TYPE_TO_CATEGORY,
  validateCreateFinancialProfileInput,
  validateUpdateFinancialProfileInput,
  validateCreateLoanEnquiryInput,
  validateCreateIncomeEmploymentApiInput,
  validateUpdateIncomeEmploymentInput,
  validateIncomeLifecycleActionInput,
  validateCreateFinancialObligationApiInput,
  validateUpdateFinancialObligationInput,
  validateObligationLifecycleActionInput,
  validateCloseObligationInput,
  validateListObligationsQuery,
  validateMergedObligationConsistency,
} from '../security/financialProfilingValidation';
import { assertNoQueryParams, assertAllowedKeys } from '../security/requestValidation';
import { auditService } from '../services/auditService';
import { AuditEvents, AuditOutcomes } from '../constants/auditEvents';
import type {
  SecurityContext,
  CustomerFinancialProfile,
  CustomerLoanEnquiry,
  CustomerIncomeEmployment,
  CustomerIncomeEmploymentView,
  CustomerFinancialObligation,
  CustomerFinancialObligationView,
} from '../../src/types';

const basicKeys = new Set(['customerCategory','residenceType','ageYears','city','state','informationSource','verificationStatus']);
const enquiryKeys = new Set(['loanProductId','policyRevisionId','requestedAmountMinor','requestedTenureMonths','downPaymentMinor','purposeNotes']);
const bad = (message: string): never => { throw new AppError('VALIDATION_ERROR',400,message); };
const missing = (): never => { throw new AppError('NOT_FOUND',404,'Record not found'); };
const conflict = (): never => { throw new AppError('CONFLICT',409,'Record changed or is no longer editable; reload and retry'); };
const forbidden = (): never => { throw new AppError('AUTHORIZATION_ERROR',403,'Financial profiling access denied'); };
function id(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 100 || !/^[A-Za-z0-9_-]+$/.test(value)) return bad('Invalid record identifier');
  return value;
}
function body(req: Request, keys: ReadonlySet<string>, update = false): Record<string, unknown> {
  const raw: unknown = req.body;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return bad('Expected a JSON object');
  const value = raw as Record<string, unknown>;
  assertAllowedKeys(value, new Set([...keys,...(update ? ['version'] : [])]), 'financial profiling');
  if (update && (!Number.isSafeInteger(value.version) || Number(value.version) < 1 || Number(value.version) >= 1_000_000_000)) return bad('A valid version is required');
  if (update && Object.keys(value).length < 2) return bad('At least one editable field is required');
  return value;
}
async function target(
  req: Request,
  edit = false,
  options: { allowIncludeInactive?: boolean; allowedQueryKeys?: readonly string[] } = {}
) {
  const query = req.query as Record<string, unknown>;
  if (options.allowedQueryKeys) {
    assertAllowedKeys(query, new Set(options.allowedQueryKeys), 'query');
  } else if (options.allowIncludeInactive) {
    assertAllowedKeys(query, new Set(['includeInactive']), 'query');
  } else {
    assertNoQueryParams(query);
  }
  const ctx = req.securityContext!;
  if (!ctx?.tenantId || ctx.isPlatformStaff || ctx.impersonating || ctx.mfaSetupOnly) return forbidden();
  const tenantId = ctx.tenantId;
  const leadId = id(req.params.leadId);
  const [lead] = await db.select({ tenantId: schema.leads.tenantId, assignedRepId: schema.leads.assignedRepId, teamId: schema.leads.teamId })
    .from(schema.leads).where(and(eq(schema.leads.tenantId,tenantId),eq(schema.leads.id,leadId))).limit(1);
  if (!lead) return missing();
  const resource = {tenantId, assignedRepId: lead.assignedRepId, teamId: lead.teamId};
  if (!(await canViewCustomerFinancialProfile(ctx,resource))) return forbidden();
  if (edit && !(await canEditCustomerFinancialProfile(ctx,resource))) return forbidden();
  return {ctx,tenantId,leadId,resource};
}
type Target = Awaited<ReturnType<typeof target>>;
async function financialEdit(t: Target): Promise<boolean> {
  const role = normalizeRoleName(t.ctx.actorRole);
  // Explicit owner responsibility or owner-delegated action. Generic EDIT alone is insufficient.
  if (role === 'telecaller') return false;
  if (!(await canEditCustomerFinancialProfile(t.ctx,t.resource))) return false;
  const perm = await getRolePermission(role,t.tenantId);
  if (!perm || perm.requiresApproval?.includes('financial:edit')) return false;
  return role === 'owner' || await can(t.ctx,'financial:edit',{tenantId:t.tenantId,teamId:t.resource.teamId ?? null,ownerId:t.resource.assignedRepId});
}
// Confirmation is an authorized staff attestation, not identity/KYC verification.
async function provenance(t: Target, source: unknown, status: unknown, fallbackSource: CustomerFinancialProfile['informationSource'] = 'not_recorded') {
  let informationSource: CustomerFinancialProfile['informationSource'] = fallbackSource;
  switch (source) {
    case undefined: break;
    case 'not_recorded': informationSource = 'not_recorded'; break;
    case 'customer_reported': informationSource = 'customer_reported'; break;
    case 'staff_entered': informationSource = 'staff_entered'; break;
    default: return bad('Invalid informationSource');
  }
  let verificationStatus: CustomerFinancialProfile['verificationStatus'] = 'unverified';
  switch (status) {
    case undefined:
    case 'unverified': break;
    case 'customer_confirmed': verificationStatus = 'customer_confirmed'; break;
    default: return bad('Invalid verificationStatus');
  }
  if (verificationStatus === 'customer_confirmed') {
    if (!(await financialEdit(t))) return forbidden();
    if (informationSource === 'not_recorded') return bad('Record an information source before confirmation');
  }
  return {informationSource,verificationStatus};
}
async function profile(t: Target) {
  const p = await repo.findProfileByLeadId(t.tenantId,t.leadId);
  return p ?? missing();
}
function projectProfile(p: CustomerFinancialProfile, edit: boolean) {
  // Deliberately exclude future-phase sensitive fields, totals and raw revision snapshots.
  return {id:p.id,leadId:p.leadId,customerCategory:p.customerCategory,residenceType:p.residenceType,ageYears:p.ageYears,city:p.city,state:p.state,currency:p.currency,profileStatus:p.profileStatus,version:p.version,createdAt:p.createdAt,updatedAt:p.updatedAt,canEditFinancial:edit,informationSource:p.informationSource,verificationStatus:p.verificationStatus};
}
function projectEnquiry(e: CustomerLoanEnquiry) {
  return {id:e.id,leadId:e.leadId,financialProfileId:e.financialProfileId,loanProductId:e.loanProductId,policyRevisionId:e.policyRevisionId,enquiryCode:e.enquiryCode,status:e.status,currency:e.currency,requestedAmountMinor:e.requestedAmountMinor,requestedTenureMonths:e.requestedTenureMonths,downPaymentMinor:e.downPaymentMinor,purposeNotes:e.purposeNotes,version:e.version,createdAt:e.createdAt,updatedAt:e.updatedAt};
}
function projectIncome(i: CustomerIncomeEmployment): CustomerIncomeEmploymentView {
  return {
    id: i.id,
    financialProfileId: i.financialProfileId,
    employmentType: i.employmentType,
    employerOrBusinessName: i.employerOrBusinessName,
    industrySector: i.industrySector,
    designationOrRole: i.designationOrRole,
    currentTenureMonths: i.currentTenureMonths,
    totalExperienceMonths: i.totalExperienceMonths,
    currency: i.currency,
    incomeKnown: i.incomeKnown,
    grossMonthlyIncomeMinor: i.grossMonthlyIncomeMinor,
    netMonthlyIncomeMinor: i.netMonthlyIncomeMinor,
    annualTurnoverMinor: i.annualTurnoverMinor,
    incomeProofAvailability: i.incomeProofAvailability,
    isPrimary: i.isPrimary,
    active: i.active,
    version: i.version,
    createdAt: i.createdAt,
    updatedAt: i.updatedAt,
  };
}
function projectObligation(o: CustomerFinancialObligation): CustomerFinancialObligationView {
  const consistencyReviewRequired =
    (o.outstandingPrincipalMinor !== null &&
      o.originalSanctionedAmountMinor !== null &&
      o.outstandingPrincipalMinor > o.originalSanctionedAmountMinor) ||
    (o.borrowerRelationship === 'primary_borrower' &&
      o.monthlyEmiMinor !== null &&
      o.customerAttributableMonthlyMinor !== null &&
      o.customerAttributableMonthlyMinor < o.monthlyEmiMinor) ||
    (o.isSettled && o.lifecycleStatus === 'active');
  return {
    id: o.id,
    financialProfileId: o.financialProfileId,
    obligationCategory: o.obligationCategory,
    obligationType: o.obligationType,
    isSecured: o.isSecured,
    lenderName: o.lenderName,
    borrowerRelationship: o.borrowerRelationship,
    loanPurpose: o.loanPurpose,
    informationSource: o.informationSource,
    verificationStatus: o.verificationStatus,
    currency: o.currency,
    repaymentKnown: o.repaymentKnown,
    monthlyEmiMinor: o.monthlyEmiMinor,
    customerAttributableMonthlyMinor: o.customerAttributableMonthlyMinor,
    outstandingPrincipalMinor: o.outstandingPrincipalMinor,
    originalSanctionedAmountMinor: o.originalSanctionedAmountMinor,
    originalDisbursedAmountMinor: o.originalDisbursedAmountMinor,
    creditLimitMinor: o.creditLimitMinor,
    minimumMonthlyRepaymentMinor: o.minimumMonthlyRepaymentMinor,
    interestRateBps: o.interestRateBps,
    interestRateType: o.interestRateType,
    originalTenureMonths: o.originalTenureMonths,
    remainingTenureMonths: o.remainingTenureMonths,
    commencementDate: o.commencementDate,
    expectedMaturityDate: o.expectedMaturityDate,
    nextRepaymentDate: o.nextRepaymentDate,
    emisPaidCount: o.emisPaidCount,
    emisRemainingCount: o.emisRemainingCount,
    overdueStatus: o.overdueStatus,
    overdueAmountMinor: o.overdueAmountMinor,
    bounceCount3m: o.bounceCount3m,
    bounceCount6m: o.bounceCount6m,
    bounceCount12m: o.bounceCount12m,
    missedCount3m: o.missedCount3m,
    missedCount6m: o.missedCount6m,
    missedCount12m: o.missedCount12m,
    lastMissedRepaymentDate: o.lastMissedRepaymentDate,
    isRestructured: o.isRestructured,
    isSettled: o.isSettled,
    lifecycleStatus: o.lifecycleStatus,
    closureDate: o.closureDate,
    toBeForeclosed: o.toBeForeclosed,
    active: o.active,
    version: o.version,
    notes: o.notes,
    createdBy: o.createdBy,
    updatedBy: o.updatedBy,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    consistencyReviewRequired,
  };
}
async function audit(
  ctx: SecurityContext,
  eventType: keyof typeof AuditEvents,
  resourceType: string,
  resourceId: string,
  metadata?: Record<string, string | number | boolean | null>
) {
  // No customer data, amounts, free text, or snapshots in audit metadata.
  await auditService.logCritical({
    eventType,
    outcome: AuditOutcomes.SUCCESS,
    securityContext: ctx,
    resourceType,
    resourceId,
    action: eventType,
    metadata,
  });
}
async function enquiry(t: Target, enquiryId: string) {
  const row = await repo.findEnquiryById(t.tenantId,enquiryId);
  if (!row || row.leadId !== t.leadId) return missing();
  return row;
}
async function requireIncomeAccess(
  req: Request,
  options: { allowIncludeInactive?: boolean; allowedQueryKeys?: readonly string[] } = {}
) {
  const t = await target(req, true, options);
  if (!(await financialEdit(t))) return forbidden();
  return t;
}
async function lockedDraftProfile(t: Target) {
  const p = await repo.findProfileByLeadId(t.tenantId, t.leadId, { forUpdate: true });
  if (!p) return missing();
  if (p.profileStatus !== 'draft') return conflict();
  return p;
}
async function incomeForProfile(t: Target, financialProfileId: string, incomeId: string, forUpdate = false) {
  const row = await repo.findIncomeEmploymentById(t.tenantId, incomeId, {
    financialProfileId,
    forUpdate,
  });
  return row ?? missing();
}
async function obligationForProfile(
  t: Target,
  financialProfileId: string,
  obligationId: string,
  forUpdate = false
) {
  const row = await repo.findObligationById(t.tenantId, obligationId, {
    financialProfileId,
    forUpdate,
  });
  return row ?? missing();
}
function parseIncludeInactive(raw: unknown): boolean {
  if (raw === undefined) return true;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  return bad('includeInactive must be "true" or "false"');
}
async function bind(t: Target,productId:string,revisionId:string,currency:string) {
  const product = await loanProductRepository.findById(t.tenantId,productId);
  const revision = await loanProductRepository.findRevisionById(t.tenantId,productId,revisionId);
  if (!product || !revision) return missing();
  if (product.status !== 'active' || revision.status !== 'active' || product.currentRevisionId !== revisionId) return conflict();
  if (product.currency !== currency) return bad('Loan product and profile currency must match');
}
export const financialProfilingHandlers = {
  async getProfile(req: Request,res: Response) {
    const t = await target(req);
    const p = await profile(t);
    await audit(t.ctx,AuditEvents.FINANCIAL_PROFILE_VIEWED,'CustomerFinancialProfile',p.id);
    return res.json(projectProfile(p,await financialEdit(t)));
  },
  async createProfile(req: Request,res: Response) {
    const t = await target(req,true);
    const {informationSource,verificationStatus,...raw} = body(req,basicKeys);
    const v = validateCreateFinancialProfileInput({...raw,leadId:t.leadId});
    const metadata = await provenance(t,informationSource,verificationStatus);
    if (await repo.findProfileByLeadId(t.tenantId,t.leadId)) return conflict();
    const now = new Date().toISOString();
    const p = await repo.insertProfile({id:randomUUID(),tenantId:t.tenantId,leadId:t.leadId,customerCategory:v.customerCategory,residenceType:v.residenceType,city:v.city,state:v.state,ageYears:v.ageYears,...metadata,currency:'INR',profileStatus:'draft',createdAt:now,updatedAt:now,createdBy:t.ctx.actorUserId,updatedBy:t.ctx.actorUserId});
    await audit(t.ctx,AuditEvents.FINANCIAL_PROFILE_CREATED,'CustomerFinancialProfile',p.id);
    return res.status(201).json(projectProfile(p,await financialEdit(t)));
  },
  async updateProfile(req: Request,res: Response) {
    const t = await target(req,true);
    const {informationSource,verificationStatus,...raw} = body(req,basicKeys,true);
    const v = validateUpdateFinancialProfileInput(raw);
    const p = await profile(t);
    if (p.profileStatus !== 'draft' || p.version !== v.version) return conflict();
    // Any edit invalidates old confirmation unless explicitly re-attested by an authorized actor.
    const metadata = await provenance(t,informationSource,verificationStatus,p.informationSource);
    const patch: Partial<typeof schema.customerFinancialProfiles.$inferInsert> = {...metadata,version:v.version+1,updatedAt:new Date().toISOString(),updatedBy:t.ctx.actorUserId};
    if (v.customerCategory !== undefined) patch.customerCategory=v.customerCategory;
    if (v.residenceType !== undefined) patch.residenceType=v.residenceType;
    if (v.city !== undefined) patch.city=v.city;
    if (v.state !== undefined) patch.state=v.state;
    if (v.ageYears !== undefined) patch.ageYears=v.ageYears;
    const updated=await repo.updateProfileWithVersionCheck(t.tenantId,p.id,v.version,patch);
    if (!updated) return conflict();
    await audit(t.ctx,AuditEvents.FINANCIAL_PROFILE_UPDATED,'CustomerFinancialProfile',p.id);
    return res.json(projectProfile(updated,await financialEdit(t)));
  },
  async listEnquiries(req: Request,res: Response) {
    const t=await target(req);
    const p=await profile(t);
    // A bounded response prevents unbounded financial data retrieval.
    const rows=await repo.listEnquiriesByProfileId(t.tenantId,p.id,db,101);
    if (rows.length>100) return conflict();
    const result=rows.map(projectEnquiry);
    await audit(t.ctx,AuditEvents.FINANCIAL_PROFILE_VIEWED,'CustomerFinancialProfile',p.id);
    return res.json({enquiries:result,canEditFinancial:await financialEdit(t)});
  },
  async getEnquiry(req: Request,res: Response) {
    const t=await target(req);
    const e=await enquiry(t,id(req.params.enquiryId));
    await audit(t.ctx,AuditEvents.FINANCIAL_PROFILE_VIEWED,'CustomerLoanEnquiry',e.id);
    return res.json(projectEnquiry(e));
  },
  async createEnquiry(req: Request,res: Response) {
    const t=await target(req,true);
    if (!(await financialEdit(t))) return forbidden();
    const p=await profile(t);
    if (p.profileStatus !== 'draft') return conflict();
    const raw=body(req,enquiryKeys);
    const v=validateCreateLoanEnquiryInput({...raw,financialProfileId:p.id,leadId:t.leadId,currency:p.currency});
    await bind(t,v.loanProductId,v.policyRevisionId,p.currency);
    const count=await db.select({id:schema.customerLoanEnquiries.id}).from(schema.customerLoanEnquiries).where(and(eq(schema.customerLoanEnquiries.tenantId,t.tenantId),eq(schema.customerLoanEnquiries.financialProfileId,p.id))).limit(100);
    if (count.length>=100) return conflict();
    const now=new Date().toISOString();
    const e=await repo.insertEnquiry({id:randomUUID(),tenantId:t.tenantId,leadId:t.leadId,financialProfileId:p.id,loanProductId:v.loanProductId,policyRevisionId:v.policyRevisionId,enquiryCode:'ENQ-'+randomUUID().toUpperCase(),status:'draft',currency:p.currency,requestedAmountMinor:v.requestedAmountMinor,requestedTenureMonths:v.requestedTenureMonths,downPaymentMinor:v.downPaymentMinor,purposeNotes:v.purposeNotes,createdAt:now,updatedAt:now,createdBy:t.ctx.actorUserId,updatedBy:t.ctx.actorUserId});
    await audit(t.ctx,AuditEvents.FINANCIAL_ENQUIRY_CREATED,'CustomerLoanEnquiry',e.id);
    return res.status(201).json(projectEnquiry(e));
  },
  async updateEnquiry(req: Request,res: Response) {
    const t=await target(req,true);
    if (!(await financialEdit(t))) return forbidden();
    const p=await profile(t);
    const e=await enquiry(t,id(req.params.enquiryId));
    const raw=body(req,new Set(['requestedAmountMinor','requestedTenureMonths','downPaymentMinor','purposeNotes']),true);
    if (p.profileStatus !== 'draft' || e.status !== 'draft' || e.version !== raw.version) return conflict();
    // The pinned product and policy revision are immutable once the enquiry is created.
    const v=validateCreateLoanEnquiryInput({financialProfileId:p.id,leadId:t.leadId,loanProductId:e.loanProductId,policyRevisionId:e.policyRevisionId,currency:e.currency,requestedAmountMinor:raw.requestedAmountMinor === undefined ? e.requestedAmountMinor : raw.requestedAmountMinor,requestedTenureMonths:raw.requestedTenureMonths === undefined ? e.requestedTenureMonths : raw.requestedTenureMonths,downPaymentMinor:raw.downPaymentMinor === undefined ? e.downPaymentMinor : raw.downPaymentMinor,purposeNotes:raw.purposeNotes === undefined ? e.purposeNotes : raw.purposeNotes});
    const updated=await repo.updateEnquiryWithVersionCheck(t.tenantId,e.id,e.version,{requestedAmountMinor:v.requestedAmountMinor,requestedTenureMonths:v.requestedTenureMonths,downPaymentMinor:v.downPaymentMinor,purposeNotes:v.purposeNotes,version:e.version+1,updatedAt:new Date().toISOString(),updatedBy:t.ctx.actorUserId});
    if (!updated) return conflict();
    await audit(t.ctx,AuditEvents.FINANCIAL_ENQUIRY_UPDATED,'CustomerLoanEnquiry',e.id);
    return res.json(projectEnquiry(updated));
  },

  // -------------------------------------------------------------------------
  // DP-CRM-002-B03: Employment & Income Profiling
  // -------------------------------------------------------------------------
  async listIncomes(req: Request, res: Response) {
    const t = await requireIncomeAccess(req, { allowIncludeInactive: true });
    const includeInactive = parseIncludeInactive(req.query.includeInactive);
    const p = await profile(t);
    const allRows = await repo.listIncomeEmploymentByProfileId(
      t.tenantId,
      p.id,
      { activeOnly: false, limit: 101 }
    );
    if (allRows.length > 100) return conflict();

    const activeRows = allRows.filter((row) => row.active);
    const primary = activeRows.find((row) => row.isPrimary) ?? null;
    const items = (includeInactive ? allRows : activeRows).map(projectIncome);

    await audit(t.ctx, AuditEvents.FINANCIAL_INCOME_VIEWED, 'CustomerFinancialProfile', p.id, {
      financialProfileId: p.id,
      includeInactive,
      activeIncomeCount: activeRows.length,
      totalIncomeCount: allRows.length,
    });

    return res.json({
      financialProfileId: p.id,
      currency: p.currency,
      profileVersion: p.version,
      verificationStatus: p.verificationStatus,
      aggregateActiveNetMonthlyIncomeMinor: p.monthlyNetIncomeMinor,
      activeIncomeCount: activeRows.length,
      totalIncomeCount: allRows.length,
      primaryIncomeId: primary?.id ?? null,
      canEditFinancial: true,
      items,
    });
  },

  async getIncome(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await profile(t);
    const row = await incomeForProfile(t, p.id, id(req.params.incomeId));

    await audit(t.ctx, AuditEvents.FINANCIAL_INCOME_VIEWED, 'CustomerIncomeEmployment', row.id, {
      financialProfileId: p.id,
      employmentType: row.employmentType,
      active: row.active,
      isPrimary: row.isPrimary,
    });

    return res.json({
      data: projectIncome(row),
      aggregateActiveNetMonthlyIncomeMinor: p.monthlyNetIncomeMinor,
      profileVersion: p.version,
      verificationStatus: p.verificationStatus,
    });
  },

  async createIncome(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await lockedDraftProfile(t);
    const v = validateCreateIncomeEmploymentApiInput(req.body);

    if (v.currency !== p.currency) {
      return bad('Income currency must match customer financial profile currency');
    }

    const existingCount = await db
      .select({ id: schema.customerIncomeEmployment.id })
      .from(schema.customerIncomeEmployment)
      .where(
        and(
          eq(schema.customerIncomeEmployment.tenantId, t.tenantId),
          eq(schema.customerIncomeEmployment.financialProfileId, p.id)
        )
      )
      .limit(100);
    if (existingCount.length >= 100) return conflict();

    const now = new Date().toISOString();
    let clearedPreviousPrimary = 0;
    if (v.isPrimary) {
      clearedPreviousPrimary = await repo.clearPrimaryIncomeForProfile(t.tenantId, p.id, now);
    }

    const created = await repo.insertIncomeEmployment({
      id: `cie_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      tenantId: t.tenantId,
      financialProfileId: p.id,
      employmentType: v.employmentType,
      employerOrBusinessName: v.employerOrBusinessName,
      industrySector: v.industrySector,
      designationOrRole: v.designationOrRole,
      currentTenureMonths: v.currentTenureMonths,
      totalExperienceMonths: v.totalExperienceMonths,
      currency: v.currency,
      incomeKnown: v.incomeKnown,
      grossMonthlyIncomeMinor: v.grossMonthlyIncomeMinor,
      netMonthlyIncomeMinor: v.netMonthlyIncomeMinor,
      annualTurnoverMinor: v.annualTurnoverMinor,
      incomeProofAvailability: v.incomeProofAvailability,
      isPrimary: v.isPrimary,
      active: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    });

    const totals = await repo.recomputeAndPersistProfileTotals(
      t.tenantId,
      p.id,
      t.ctx.actorUserId,
      db,
      { invalidateVerification: true, bumpVersion: true }
    );

    await audit(t.ctx, AuditEvents.FINANCIAL_INCOME_CREATED, 'CustomerIncomeEmployment', created.id, {
      financialProfileId: p.id,
      employmentType: created.employmentType,
      incomeKnown: created.incomeKnown,
      isPrimary: created.isPrimary,
      active: created.active,
    });

    if (created.isPrimary || clearedPreviousPrimary > 0) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_INCOME_PRIMARY_CHANGED,
        'CustomerIncomeEmployment',
        created.id,
        {
          financialProfileId: p.id,
          isPrimary: created.isPrimary,
          clearedPreviousPrimary,
        }
      );
    }

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_INCOME_AGGREGATE_RECOMPUTED,
      'CustomerFinancialProfile',
      p.id,
      {
        financialProfileId: p.id,
        activeIncomeCount: totals.activeIncomeCount,
        profileVersion: totals.profileVersion,
      }
    );

    if (totals.verificationInvalidated) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
        'CustomerFinancialProfile',
        p.id,
        {
          financialProfileId: p.id,
          previousVerificationStatus: p.verificationStatus,
          nextVerificationStatus: totals.verificationStatus,
        }
      );
    }

    return res.status(201).json({
      data: projectIncome(created),
      aggregateActiveNetMonthlyIncomeMinor: totals.monthlyNetIncomeMinor,
      profileVersion: totals.profileVersion,
      verificationStatus: totals.verificationStatus,
    });
  },

  async updateIncome(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await lockedDraftProfile(t);
    const v = validateUpdateIncomeEmploymentInput(req.body);
    if (Object.keys(req.body as Record<string, unknown>).length < 2) {
      return bad('At least one editable field is required');
    }

    const existing = await incomeForProfile(t, p.id, id(req.params.incomeId), true);
    if (existing.version !== v.version) return conflict();

    const nextCurrency = v.currency ?? existing.currency;
    if (nextCurrency !== p.currency) {
      return bad('Income currency must match customer financial profile currency');
    }

    const nextIncomeKnown = v.incomeKnown ?? existing.incomeKnown;
    let nextGross: number | null;
    let nextNet: number | null;

    if (!nextIncomeKnown) {
      if (
        (v.grossMonthlyIncomeMinor !== undefined && v.grossMonthlyIncomeMinor !== null) ||
        (v.netMonthlyIncomeMinor !== undefined && v.netMonthlyIncomeMinor !== null)
      ) {
        return bad(
          'grossMonthlyIncomeMinor and netMonthlyIncomeMinor must be null or omitted when incomeKnown is false'
        );
      }
      nextGross = null;
      nextNet = null;
    } else {
      nextGross =
        v.grossMonthlyIncomeMinor !== undefined
          ? v.grossMonthlyIncomeMinor
          : existing.grossMonthlyIncomeMinor;
      nextNet =
        v.netMonthlyIncomeMinor !== undefined
          ? v.netMonthlyIncomeMinor
          : existing.netMonthlyIncomeMinor;
      if (nextGross === null || nextNet === null) {
        return bad(
          'grossMonthlyIncomeMinor and netMonthlyIncomeMinor are required when incomeKnown is true'
        );
      }
      if (nextNet > nextGross) {
        return bad('netMonthlyIncomeMinor cannot exceed grossMonthlyIncomeMinor');
      }
    }

    const nextCurrentTenure =
      v.currentTenureMonths !== undefined ? v.currentTenureMonths : existing.currentTenureMonths;
    const nextTotalExperience =
      v.totalExperienceMonths !== undefined
        ? v.totalExperienceMonths
        : existing.totalExperienceMonths;
    if (
      nextCurrentTenure !== null &&
      nextTotalExperience !== null &&
      nextCurrentTenure > nextTotalExperience
    ) {
      return bad('currentTenureMonths cannot exceed totalExperienceMonths');
    }

    const now = new Date().toISOString();
    const patch: Partial<typeof schema.customerIncomeEmployment.$inferInsert> = {
      currency: nextCurrency,
      incomeKnown: nextIncomeKnown,
      grossMonthlyIncomeMinor: nextGross,
      netMonthlyIncomeMinor: nextNet,
      currentTenureMonths: nextCurrentTenure,
      totalExperienceMonths: nextTotalExperience,
      version: existing.version + 1,
      updatedAt: now,
    };
    if (v.employmentType !== undefined) patch.employmentType = v.employmentType;
    if (v.employerOrBusinessName !== undefined) patch.employerOrBusinessName = v.employerOrBusinessName;
    if (v.industrySector !== undefined) patch.industrySector = v.industrySector;
    if (v.designationOrRole !== undefined) patch.designationOrRole = v.designationOrRole;
    if (v.annualTurnoverMinor !== undefined) patch.annualTurnoverMinor = v.annualTurnoverMinor;
    if (v.incomeProofAvailability !== undefined) {
      patch.incomeProofAvailability = v.incomeProofAvailability;
    }

    const updated = await repo.updateIncomeEmploymentWithVersionCheck(
      t.tenantId,
      existing.id,
      p.id,
      existing.version,
      patch
    );
    if (!updated) return conflict();

    const totals = await repo.recomputeAndPersistProfileTotals(
      t.tenantId,
      p.id,
      t.ctx.actorUserId,
      db,
      { invalidateVerification: true, bumpVersion: true }
    );

    await audit(t.ctx, AuditEvents.FINANCIAL_INCOME_UPDATED, 'CustomerIncomeEmployment', updated.id, {
      financialProfileId: p.id,
      employmentType: updated.employmentType,
      incomeKnown: updated.incomeKnown,
      active: updated.active,
      isPrimary: updated.isPrimary,
    });

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_INCOME_AGGREGATE_RECOMPUTED,
      'CustomerFinancialProfile',
      p.id,
      {
        financialProfileId: p.id,
        activeIncomeCount: totals.activeIncomeCount,
        profileVersion: totals.profileVersion,
      }
    );

    if (totals.verificationInvalidated) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
        'CustomerFinancialProfile',
        p.id,
        {
          financialProfileId: p.id,
          previousVerificationStatus: p.verificationStatus,
          nextVerificationStatus: totals.verificationStatus,
        }
      );
    }

    return res.json({
      data: projectIncome(updated),
      aggregateActiveNetMonthlyIncomeMinor: totals.monthlyNetIncomeMinor,
      profileVersion: totals.profileVersion,
      verificationStatus: totals.verificationStatus,
    });
  },

  async deactivateIncome(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await lockedDraftProfile(t);
    const { version } = validateIncomeLifecycleActionInput(req.body);
    const existing = await incomeForProfile(t, p.id, id(req.params.incomeId), true);

    if (existing.version !== version) return conflict();
    if (!existing.active) {
      throw new AppError('CONFLICT', 409, 'Income record is already inactive');
    }

    const now = new Date().toISOString();
    const updated = await repo.updateIncomeEmploymentWithVersionCheck(
      t.tenantId,
      existing.id,
      p.id,
      existing.version,
      {
        active: false,
        isPrimary: false,
        version: existing.version + 1,
        updatedAt: now,
      }
    );
    if (!updated) return conflict();

    const totals = await repo.recomputeAndPersistProfileTotals(
      t.tenantId,
      p.id,
      t.ctx.actorUserId,
      db,
      { invalidateVerification: true, bumpVersion: true }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_INCOME_DEACTIVATED,
      'CustomerIncomeEmployment',
      updated.id,
      {
        financialProfileId: p.id,
        wasPrimary: existing.isPrimary,
        active: false,
      }
    );

    if (existing.isPrimary) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_INCOME_PRIMARY_CHANGED,
        'CustomerIncomeEmployment',
        updated.id,
        {
          financialProfileId: p.id,
          isPrimary: false,
        }
      );
    }

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_INCOME_AGGREGATE_RECOMPUTED,
      'CustomerFinancialProfile',
      p.id,
      {
        financialProfileId: p.id,
        activeIncomeCount: totals.activeIncomeCount,
        profileVersion: totals.profileVersion,
      }
    );

    if (totals.verificationInvalidated) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
        'CustomerFinancialProfile',
        p.id,
        {
          financialProfileId: p.id,
          previousVerificationStatus: p.verificationStatus,
          nextVerificationStatus: totals.verificationStatus,
        }
      );
    }

    return res.json({
      data: projectIncome(updated),
      aggregateActiveNetMonthlyIncomeMinor: totals.monthlyNetIncomeMinor,
      profileVersion: totals.profileVersion,
      verificationStatus: totals.verificationStatus,
    });
  },

  async reactivateIncome(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await lockedDraftProfile(t);
    const { version } = validateIncomeLifecycleActionInput(req.body);
    const existing = await incomeForProfile(t, p.id, id(req.params.incomeId), true);

    if (existing.version !== version) return conflict();
    if (existing.active) {
      throw new AppError('CONFLICT', 409, 'Income record is already active');
    }
    if (existing.currency !== p.currency) {
      return bad('Income currency must match customer financial profile currency');
    }

    const now = new Date().toISOString();
    const updated = await repo.updateIncomeEmploymentWithVersionCheck(
      t.tenantId,
      existing.id,
      p.id,
      existing.version,
      {
        active: true,
        isPrimary: false,
        version: existing.version + 1,
        updatedAt: now,
      }
    );
    if (!updated) return conflict();

    const totals = await repo.recomputeAndPersistProfileTotals(
      t.tenantId,
      p.id,
      t.ctx.actorUserId,
      db,
      { invalidateVerification: true, bumpVersion: true }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_INCOME_REACTIVATED,
      'CustomerIncomeEmployment',
      updated.id,
      {
        financialProfileId: p.id,
        active: true,
        isPrimary: false,
      }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_INCOME_AGGREGATE_RECOMPUTED,
      'CustomerFinancialProfile',
      p.id,
      {
        financialProfileId: p.id,
        activeIncomeCount: totals.activeIncomeCount,
        profileVersion: totals.profileVersion,
      }
    );

    if (totals.verificationInvalidated) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
        'CustomerFinancialProfile',
        p.id,
        {
          financialProfileId: p.id,
          previousVerificationStatus: p.verificationStatus,
          nextVerificationStatus: totals.verificationStatus,
        }
      );
    }

    return res.json({
      data: projectIncome(updated),
      aggregateActiveNetMonthlyIncomeMinor: totals.monthlyNetIncomeMinor,
      profileVersion: totals.profileVersion,
      verificationStatus: totals.verificationStatus,
    });
  },

  async setPrimaryIncome(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await lockedDraftProfile(t);
    const { version } = validateIncomeLifecycleActionInput(req.body);
    const existing = await incomeForProfile(t, p.id, id(req.params.incomeId), true);

    if (existing.version !== version) return conflict();
    if (!existing.active) {
      throw new AppError('CONFLICT', 409, 'Only an active income record can be set as primary');
    }

    const now = new Date().toISOString();
    const clearedPreviousPrimary = await repo.clearPrimaryIncomeForProfile(
      t.tenantId,
      p.id,
      now,
      existing.id
    );

    const updated = await repo.updateIncomeEmploymentWithVersionCheck(
      t.tenantId,
      existing.id,
      p.id,
      existing.version,
      {
        isPrimary: true,
        version: existing.version + 1,
        updatedAt: now,
      }
    );
    if (!updated) return conflict();

    const totals = await repo.recomputeAndPersistProfileTotals(
      t.tenantId,
      p.id,
      t.ctx.actorUserId,
      db,
      { invalidateVerification: true, bumpVersion: true }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_INCOME_PRIMARY_CHANGED,
      'CustomerIncomeEmployment',
      updated.id,
      {
        financialProfileId: p.id,
        isPrimary: true,
        clearedPreviousPrimary,
      }
    );

    if (totals.verificationInvalidated) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
        'CustomerFinancialProfile',
        p.id,
        {
          financialProfileId: p.id,
          previousVerificationStatus: p.verificationStatus,
          nextVerificationStatus: totals.verificationStatus,
        }
      );
    }

    return res.json({
      data: projectIncome(updated),
      aggregateActiveNetMonthlyIncomeMinor: totals.monthlyNetIncomeMinor,
      profileVersion: totals.profileVersion,
      verificationStatus: totals.verificationStatus,
    });
  },

  // -------------------------------------------------------------------------
  // DP-CRM-002-B04: Financial Obligations & Existing Loan Profiling
  // -------------------------------------------------------------------------
  async listObligations(req: Request, res: Response) {
    const t = await requireIncomeAccess(req, {
      allowedQueryKeys: [
        'includeInactive',
        'lifecycleStatus',
        'obligationCategory',
        'borrowerRelationship',
      ],
    });
    const filters = validateListObligationsQuery(req.query as Record<string, unknown>);
    const p = await profile(t);
    const allRows = await repo.listObligationsByProfileId(
      t.tenantId,
      p.id,
      { activeOnly: false, limit: 101 }
    );
    if (allRows.length > 100) return conflict();

    const aggregate = computeObligationAggregate(allRows, p.currency);
    const items = allRows
      .filter((row) => {
        if (!filters.includeInactive && !row.active) return false;
        if (filters.lifecycleStatus && row.lifecycleStatus !== filters.lifecycleStatus) return false;
        if (filters.obligationCategory && row.obligationCategory !== filters.obligationCategory) {
          return false;
        }
        if (
          filters.borrowerRelationship &&
          row.borrowerRelationship !== filters.borrowerRelationship
        ) {
          return false;
        }
        return true;
      })
      .map(projectObligation);

    await audit(t.ctx, AuditEvents.FINANCIAL_OBLIGATION_VIEWED, 'CustomerFinancialProfile', p.id, {
      financialProfileId: p.id,
      includeInactive: filters.includeInactive,
      activeObligationCount: aggregate.activeObligationCount,
      totalObligationCount: aggregate.totalObligationCount,
      completenessStatus: aggregate.completenessStatus,
    });

    return res.json({
      financialProfileId: p.id,
      currency: p.currency,
      profileVersion: p.version,
      verificationStatus: p.verificationStatus,
      aggregate,
      canEditFinancial: true,
      items,
    });
  },

  async getObligation(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await profile(t);
    const row = await obligationForProfile(t, p.id, id(req.params.obligationId));
    const allRows = await repo.listObligationsByProfileId(
      t.tenantId,
      p.id,
      { activeOnly: false, limit: 101 }
    );
    if (allRows.length > 100) return conflict();
    const aggregate = computeObligationAggregate(allRows, p.currency);

    await audit(t.ctx, AuditEvents.FINANCIAL_OBLIGATION_VIEWED, 'CustomerFinancialObligation', row.id, {
      financialProfileId: p.id,
      obligationCategory: row.obligationCategory,
      obligationType: row.obligationType,
      lifecycleStatus: row.lifecycleStatus,
      active: row.active,
    });

    return res.json({
      data: projectObligation(row),
      aggregate,
      profileVersion: p.version,
      verificationStatus: p.verificationStatus,
    });
  },

  async createObligation(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await lockedDraftProfile(t);
    const v = validateCreateFinancialObligationApiInput(req.body);

    if (v.currency !== p.currency) {
      return bad('Obligation currency must match customer financial profile currency');
    }

    const existingCount = await db
      .select({ id: schema.customerFinancialObligations.id })
      .from(schema.customerFinancialObligations)
      .where(
        and(
          eq(schema.customerFinancialObligations.tenantId, t.tenantId),
          eq(schema.customerFinancialObligations.financialProfileId, p.id)
        )
      )
      .limit(100);
    if (existingCount.length >= 100) return conflict();

    const now = new Date().toISOString();
    const created = await repo.insertObligation({
      id: `cfo_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      tenantId: t.tenantId,
      financialProfileId: p.id,
      obligationCategory: v.obligationCategory,
      obligationType: v.obligationType,
      isSecured: v.isSecured,
      lenderName: v.lenderName,
      borrowerRelationship: v.borrowerRelationship,
      loanPurpose: v.loanPurpose,
      informationSource: v.informationSource,
      verificationStatus: v.verificationStatus,
      currency: v.currency,
      repaymentKnown: v.repaymentKnown,
      monthlyEmiMinor: v.monthlyEmiMinor,
      customerAttributableMonthlyMinor: v.customerAttributableMonthlyMinor,
      outstandingPrincipalMinor: v.outstandingPrincipalMinor,
      originalSanctionedAmountMinor: v.originalSanctionedAmountMinor,
      originalDisbursedAmountMinor: v.originalDisbursedAmountMinor,
      creditLimitMinor: v.creditLimitMinor,
      minimumMonthlyRepaymentMinor: v.minimumMonthlyRepaymentMinor,
      interestRateBps: v.interestRateBps,
      interestRateType: v.interestRateType,
      originalTenureMonths: v.originalTenureMonths,
      remainingTenureMonths: v.remainingTenureMonths,
      commencementDate: v.commencementDate,
      expectedMaturityDate: v.expectedMaturityDate,
      nextRepaymentDate: v.nextRepaymentDate,
      emisPaidCount: v.emisPaidCount,
      emisRemainingCount: v.emisRemainingCount,
      overdueStatus: v.overdueStatus,
      overdueAmountMinor: v.overdueAmountMinor,
      bounceCount3m: v.bounceCount3m,
      bounceCount6m: v.bounceCount6m,
      bounceCount12m: v.bounceCount12m,
      missedCount3m: v.missedCount3m,
      missedCount6m: v.missedCount6m,
      missedCount12m: v.missedCount12m,
      lastMissedRepaymentDate: v.lastMissedRepaymentDate,
      isRestructured: v.isRestructured,
      isSettled: v.isSettled,
      lifecycleStatus: v.lifecycleStatus,
      closureDate: v.closureDate,
      toBeForeclosed: v.toBeForeclosed,
      active: true,
      version: 1,
      notes: v.notes,
      createdBy: t.ctx.actorUserId,
      updatedBy: t.ctx.actorUserId,
      createdAt: now,
      updatedAt: now,
    });

    const totals = await repo.recomputeAndPersistProfileTotals(
      t.tenantId,
      p.id,
      t.ctx.actorUserId,
      db,
      { invalidateVerification: true, bumpVersion: true }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_CREATED,
      'CustomerFinancialObligation',
      created.id,
      {
        financialProfileId: p.id,
        obligationCategory: created.obligationCategory,
        obligationType: created.obligationType,
        borrowerRelationship: created.borrowerRelationship,
        lifecycleStatus: created.lifecycleStatus,
        repaymentKnown: created.repaymentKnown,
        active: created.active,
      }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED,
      'CustomerFinancialProfile',
      p.id,
      {
        financialProfileId: p.id,
        activeObligationCount: totals.obligationAggregate.activeObligationCount,
        totalObligationCount: totals.obligationAggregate.totalObligationCount,
        knownRepaymentCount: totals.obligationAggregate.knownRepaymentCount,
        unknownRepaymentCount: totals.obligationAggregate.unknownRepaymentCount,
        plannedForeclosureCount: totals.obligationAggregate.plannedForeclosureCount,
        completenessStatus: totals.obligationAggregate.completenessStatus,
        profileVersion: totals.profileVersion,
      }
    );

    if (totals.verificationInvalidated) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
        'CustomerFinancialProfile',
        p.id,
        {
          financialProfileId: p.id,
          previousVerificationStatus: p.verificationStatus,
          nextVerificationStatus: totals.verificationStatus,
        }
      );
    }

    return res.status(201).json({
      data: projectObligation(created),
      aggregate: totals.obligationAggregate,
      profileVersion: totals.profileVersion,
      verificationStatus: totals.verificationStatus,
    });
  },

  async updateObligation(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await lockedDraftProfile(t);
    const v = validateUpdateFinancialObligationInput(req.body);
    const existing = await obligationForProfile(t, p.id, id(req.params.obligationId), true);

    if (existing.version !== v.version) return conflict();
    if (existing.lifecycleStatus === 'closed' || existing.lifecycleStatus === 'foreclosed') {
      throw new AppError(
        'CONFLICT',
        409,
        'Closed or foreclosed obligation cannot be modified or reopened via update'
      );
    }

    const nextCurrency = v.currency ?? existing.currency;
    if (nextCurrency !== p.currency) {
      return bad('Obligation currency must match customer financial profile currency');
    }

    const nextType = v.obligationType ?? existing.obligationType;
    const canonicalCategoryForNextType = OBLIGATION_TYPE_TO_CATEGORY[nextType];
    const reconcilingLegacyCategory =
      v.obligationCategory === undefined &&
      v.obligationType === undefined &&
      existing.obligationCategory === 'other_declared' &&
      canonicalCategoryForNextType !== 'other_declared';
    const nextCategory =
      v.obligationCategory ??
      (v.obligationType !== undefined || reconcilingLegacyCategory
        ? canonicalCategoryForNextType
        : existing.obligationCategory);

    let nextIsSecured: boolean | null;
    if (v.isSecured !== undefined) {
      nextIsSecured = v.isSecured;
    } else if (
      v.obligationType !== undefined ||
      v.obligationCategory !== undefined ||
      reconcilingLegacyCategory
    ) {
      nextIsSecured =
        nextCategory === 'secured_loan'
          ? true
          : nextCategory === 'unsecured_loan'
            ? false
            : existing.isSecured;
    } else {
      nextIsSecured = existing.isSecured;
    }

    const nextInformationSource = v.informationSource ?? existing.informationSource;
    // Editing an obligation invalidates prior obligation-level confirmation unless explicitly re-attested.
    const nextVerificationStatus = v.verificationStatus ?? 'unverified';

    const nextRepaymentKnown = v.repaymentKnown ?? existing.repaymentKnown;
    let nextMonthlyEmiMinor: number | null;
    let nextCustomerAttributableMonthlyMinor: number | null;
    if (!nextRepaymentKnown) {
      if (
        (v.monthlyEmiMinor !== undefined && v.monthlyEmiMinor !== null) ||
        (v.customerAttributableMonthlyMinor !== undefined &&
          v.customerAttributableMonthlyMinor !== null)
      ) {
        return bad(
          'monthlyEmiMinor and customerAttributableMonthlyMinor must be null or omitted when repaymentKnown is false'
        );
      }
      nextMonthlyEmiMinor = null;
      nextCustomerAttributableMonthlyMinor = null;
    } else {
      nextMonthlyEmiMinor =
        v.monthlyEmiMinor !== undefined ? v.monthlyEmiMinor : existing.monthlyEmiMinor;
      nextCustomerAttributableMonthlyMinor =
        v.customerAttributableMonthlyMinor !== undefined
          ? v.customerAttributableMonthlyMinor
          : existing.customerAttributableMonthlyMinor;
    }

    let nextLifecycleStatus = v.lifecycleStatus ?? existing.lifecycleStatus;
    const nextIsSettled =
      v.isSettled !== undefined
        ? v.isSettled
        : v.lifecycleStatus !== undefined
          ? v.lifecycleStatus === 'settled'
          : existing.isSettled;
    if (v.isSettled === true && v.lifecycleStatus === undefined) {
      nextLifecycleStatus = 'settled';
    }
    const nextToBeForeclosed =
      v.toBeForeclosed !== undefined
        ? v.toBeForeclosed
        : nextLifecycleStatus === 'settled' || nextLifecycleStatus === 'written_off'
          ? false
          : existing.toBeForeclosed;

    const nextOverdueStatus = v.overdueStatus ?? existing.overdueStatus;
    const nextOverdueAmountMinor =
      v.overdueAmountMinor !== undefined
        ? v.overdueAmountMinor
        : v.overdueStatus === 'none' || v.overdueStatus === 'unknown'
          ? null
          : existing.overdueAmountMinor;

    const merged = {
      obligationCategory: nextCategory,
      obligationType: nextType,
      borrowerRelationship:
        v.borrowerRelationship !== undefined ? v.borrowerRelationship : existing.borrowerRelationship,
      isSecured: nextIsSecured,
      informationSource: nextInformationSource,
      verificationStatus: nextVerificationStatus,
      repaymentKnown: nextRepaymentKnown,
      monthlyEmiMinor: nextMonthlyEmiMinor,
      customerAttributableMonthlyMinor: nextCustomerAttributableMonthlyMinor,
      originalTenureMonths:
        v.originalTenureMonths !== undefined
          ? v.originalTenureMonths
          : existing.originalTenureMonths,
      remainingTenureMonths:
        v.remainingTenureMonths !== undefined
          ? v.remainingTenureMonths
          : existing.remainingTenureMonths,
      emisPaidCount: v.emisPaidCount !== undefined ? v.emisPaidCount : existing.emisPaidCount,
      emisRemainingCount:
        v.emisRemainingCount !== undefined ? v.emisRemainingCount : existing.emisRemainingCount,
      commencementDate:
        v.commencementDate !== undefined ? v.commencementDate : existing.commencementDate,
      expectedMaturityDate:
        v.expectedMaturityDate !== undefined
          ? v.expectedMaturityDate
          : existing.expectedMaturityDate,
      lastMissedRepaymentDate:
        v.lastMissedRepaymentDate !== undefined
          ? v.lastMissedRepaymentDate
          : existing.lastMissedRepaymentDate,
      closureDate: existing.closureDate,
      overdueStatus: nextOverdueStatus,
      overdueAmountMinor: nextOverdueAmountMinor,
      bounceCount3m: v.bounceCount3m !== undefined ? v.bounceCount3m : existing.bounceCount3m,
      bounceCount6m: v.bounceCount6m !== undefined ? v.bounceCount6m : existing.bounceCount6m,
      bounceCount12m: v.bounceCount12m !== undefined ? v.bounceCount12m : existing.bounceCount12m,
      missedCount3m: v.missedCount3m !== undefined ? v.missedCount3m : existing.missedCount3m,
      missedCount6m: v.missedCount6m !== undefined ? v.missedCount6m : existing.missedCount6m,
      missedCount12m: v.missedCount12m !== undefined ? v.missedCount12m : existing.missedCount12m,
      isSettled: nextIsSettled,
      lifecycleStatus: nextLifecycleStatus,
      toBeForeclosed: nextToBeForeclosed,
    };

    validateMergedObligationConsistency(merged);

    const now = new Date().toISOString();
    const patch: Partial<typeof schema.customerFinancialObligations.$inferInsert> = {
      obligationCategory: merged.obligationCategory,
      obligationType: merged.obligationType,
      isSecured: merged.isSecured,
      informationSource: merged.informationSource,
      verificationStatus: merged.verificationStatus,
      currency: nextCurrency,
      repaymentKnown: merged.repaymentKnown,
      monthlyEmiMinor: merged.monthlyEmiMinor,
      customerAttributableMonthlyMinor: merged.customerAttributableMonthlyMinor,
      originalTenureMonths: merged.originalTenureMonths,
      remainingTenureMonths: merged.remainingTenureMonths,
      emisPaidCount: merged.emisPaidCount,
      emisRemainingCount: merged.emisRemainingCount,
      commencementDate: merged.commencementDate,
      expectedMaturityDate: merged.expectedMaturityDate,
      lastMissedRepaymentDate: merged.lastMissedRepaymentDate,
      overdueStatus: merged.overdueStatus,
      overdueAmountMinor: merged.overdueAmountMinor,
      bounceCount3m: merged.bounceCount3m,
      bounceCount6m: merged.bounceCount6m,
      bounceCount12m: merged.bounceCount12m,
      missedCount3m: merged.missedCount3m,
      missedCount6m: merged.missedCount6m,
      missedCount12m: merged.missedCount12m,
      isSettled: merged.isSettled,
      lifecycleStatus: merged.lifecycleStatus,
      toBeForeclosed: merged.toBeForeclosed,
      version: existing.version + 1,
      updatedBy: t.ctx.actorUserId,
      updatedAt: now,
    };
    if (v.lenderName !== undefined) patch.lenderName = v.lenderName;
    if (v.borrowerRelationship !== undefined) patch.borrowerRelationship = v.borrowerRelationship;
    if (v.loanPurpose !== undefined) patch.loanPurpose = v.loanPurpose;
    if (v.outstandingPrincipalMinor !== undefined) {
      patch.outstandingPrincipalMinor = v.outstandingPrincipalMinor;
    }
    if (v.originalSanctionedAmountMinor !== undefined) {
      patch.originalSanctionedAmountMinor = v.originalSanctionedAmountMinor;
    }
    if (v.originalDisbursedAmountMinor !== undefined) {
      patch.originalDisbursedAmountMinor = v.originalDisbursedAmountMinor;
    }
    if (v.creditLimitMinor !== undefined) patch.creditLimitMinor = v.creditLimitMinor;
    if (v.minimumMonthlyRepaymentMinor !== undefined) {
      patch.minimumMonthlyRepaymentMinor = v.minimumMonthlyRepaymentMinor;
    }
    if (v.interestRateBps !== undefined) patch.interestRateBps = v.interestRateBps;
    if (v.interestRateType !== undefined) patch.interestRateType = v.interestRateType;
    if (v.nextRepaymentDate !== undefined) patch.nextRepaymentDate = v.nextRepaymentDate;
    if (v.isRestructured !== undefined) patch.isRestructured = v.isRestructured;
    if (v.notes !== undefined) patch.notes = v.notes;

    const updated = await repo.updateObligationWithVersionCheck(
      t.tenantId,
      existing.id,
      p.id,
      existing.version,
      patch
    );
    if (!updated) return conflict();

    const totals = await repo.recomputeAndPersistProfileTotals(
      t.tenantId,
      p.id,
      t.ctx.actorUserId,
      db,
      { invalidateVerification: true, bumpVersion: true }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_UPDATED,
      'CustomerFinancialObligation',
      updated.id,
      {
        financialProfileId: p.id,
        obligationCategory: updated.obligationCategory,
        obligationType: updated.obligationType,
        borrowerRelationship: updated.borrowerRelationship,
        lifecycleStatus: updated.lifecycleStatus,
        repaymentKnown: updated.repaymentKnown,
        active: updated.active,
      }
    );

    if (existing.lifecycleStatus !== updated.lifecycleStatus) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_OBLIGATION_LIFECYCLE_CHANGED,
        'CustomerFinancialObligation',
        updated.id,
        {
          financialProfileId: p.id,
          previousLifecycleStatus: existing.lifecycleStatus,
          nextLifecycleStatus: updated.lifecycleStatus,
        }
      );
    }

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED,
      'CustomerFinancialProfile',
      p.id,
      {
        financialProfileId: p.id,
        activeObligationCount: totals.obligationAggregate.activeObligationCount,
        totalObligationCount: totals.obligationAggregate.totalObligationCount,
        knownRepaymentCount: totals.obligationAggregate.knownRepaymentCount,
        unknownRepaymentCount: totals.obligationAggregate.unknownRepaymentCount,
        plannedForeclosureCount: totals.obligationAggregate.plannedForeclosureCount,
        completenessStatus: totals.obligationAggregate.completenessStatus,
        profileVersion: totals.profileVersion,
      }
    );

    if (totals.verificationInvalidated) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
        'CustomerFinancialProfile',
        p.id,
        {
          financialProfileId: p.id,
          previousVerificationStatus: p.verificationStatus,
          nextVerificationStatus: totals.verificationStatus,
        }
      );
    }

    return res.json({
      data: projectObligation(updated),
      aggregate: totals.obligationAggregate,
      profileVersion: totals.profileVersion,
      verificationStatus: totals.verificationStatus,
    });
  },

  async deactivateObligation(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await lockedDraftProfile(t);
    const { version } = validateObligationLifecycleActionInput(req.body);
    const existing = await obligationForProfile(t, p.id, id(req.params.obligationId), true);

    if (existing.version !== version) return conflict();
    if (!existing.active) {
      throw new AppError('CONFLICT', 409, 'Obligation record is already inactive');
    }

    const now = new Date().toISOString();
    // Deactivating preserves lifecycleStatus; it does NOT mark the loan closed.
    const updated = await repo.updateObligationWithVersionCheck(
      t.tenantId,
      existing.id,
      p.id,
      existing.version,
      {
        active: false,
        version: existing.version + 1,
        updatedBy: t.ctx.actorUserId,
        updatedAt: now,
      }
    );
    if (!updated) return conflict();

    const totals = await repo.recomputeAndPersistProfileTotals(
      t.tenantId,
      p.id,
      t.ctx.actorUserId,
      db,
      { invalidateVerification: true, bumpVersion: true }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_DEACTIVATED,
      'CustomerFinancialObligation',
      updated.id,
      {
        financialProfileId: p.id,
        lifecycleStatus: updated.lifecycleStatus,
        active: false,
      }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED,
      'CustomerFinancialProfile',
      p.id,
      {
        financialProfileId: p.id,
        activeObligationCount: totals.obligationAggregate.activeObligationCount,
        totalObligationCount: totals.obligationAggregate.totalObligationCount,
        knownRepaymentCount: totals.obligationAggregate.knownRepaymentCount,
        unknownRepaymentCount: totals.obligationAggregate.unknownRepaymentCount,
        plannedForeclosureCount: totals.obligationAggregate.plannedForeclosureCount,
        completenessStatus: totals.obligationAggregate.completenessStatus,
        profileVersion: totals.profileVersion,
      }
    );

    if (totals.verificationInvalidated) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
        'CustomerFinancialProfile',
        p.id,
        {
          financialProfileId: p.id,
          previousVerificationStatus: p.verificationStatus,
          nextVerificationStatus: totals.verificationStatus,
        }
      );
    }

    return res.json({
      data: projectObligation(updated),
      aggregate: totals.obligationAggregate,
      profileVersion: totals.profileVersion,
      verificationStatus: totals.verificationStatus,
    });
  },

  async reactivateObligation(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await lockedDraftProfile(t);
    const { version } = validateObligationLifecycleActionInput(req.body);
    const existing = await obligationForProfile(t, p.id, id(req.params.obligationId), true);

    if (existing.version !== version) return conflict();
    if (existing.active) {
      throw new AppError('CONFLICT', 409, 'Obligation record is already active');
    }
    if (existing.currency !== p.currency) {
      return bad('Obligation currency must match customer financial profile currency');
    }

    const now = new Date().toISOString();
    const updated = await repo.updateObligationWithVersionCheck(
      t.tenantId,
      existing.id,
      p.id,
      existing.version,
      {
        active: true,
        version: existing.version + 1,
        updatedBy: t.ctx.actorUserId,
        updatedAt: now,
      }
    );
    if (!updated) return conflict();

    const totals = await repo.recomputeAndPersistProfileTotals(
      t.tenantId,
      p.id,
      t.ctx.actorUserId,
      db,
      { invalidateVerification: true, bumpVersion: true }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_REACTIVATED,
      'CustomerFinancialObligation',
      updated.id,
      {
        financialProfileId: p.id,
        lifecycleStatus: updated.lifecycleStatus,
        active: true,
      }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED,
      'CustomerFinancialProfile',
      p.id,
      {
        financialProfileId: p.id,
        activeObligationCount: totals.obligationAggregate.activeObligationCount,
        totalObligationCount: totals.obligationAggregate.totalObligationCount,
        knownRepaymentCount: totals.obligationAggregate.knownRepaymentCount,
        unknownRepaymentCount: totals.obligationAggregate.unknownRepaymentCount,
        plannedForeclosureCount: totals.obligationAggregate.plannedForeclosureCount,
        completenessStatus: totals.obligationAggregate.completenessStatus,
        profileVersion: totals.profileVersion,
      }
    );

    if (totals.verificationInvalidated) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
        'CustomerFinancialProfile',
        p.id,
        {
          financialProfileId: p.id,
          previousVerificationStatus: p.verificationStatus,
          nextVerificationStatus: totals.verificationStatus,
        }
      );
    }

    return res.json({
      data: projectObligation(updated),
      aggregate: totals.obligationAggregate,
      profileVersion: totals.profileVersion,
      verificationStatus: totals.verificationStatus,
    });
  },

  async closeObligation(req: Request, res: Response) {
    const t = await requireIncomeAccess(req);
    const p = await lockedDraftProfile(t);
    const v = validateCloseObligationInput(req.body);
    const existing = await obligationForProfile(t, p.id, id(req.params.obligationId), true);

    if (existing.version !== v.version) return conflict();
    if (!existing.active) {
      throw new AppError('CONFLICT', 409, 'Inactive obligation record cannot be closed');
    }
    if (existing.lifecycleStatus === 'closed' || existing.lifecycleStatus === 'foreclosed') {
      throw new AppError('CONFLICT', 409, 'Obligation is already closed or foreclosed');
    }
    if (
      existing.lifecycleStatus === 'settled' ||
      existing.lifecycleStatus === 'written_off' ||
      existing.isSettled
    ) {
      throw new AppError(
        'CONFLICT',
        409,
        'Settled or written-off obligations cannot be closed as repaid'
      );
    }

    const now = new Date().toISOString();
    const nextClosureDate = v.closureDate ?? now.slice(0, 10);
    if (existing.commencementDate !== null && nextClosureDate < existing.commencementDate) {
      return bad('closureDate cannot be before commencementDate');
    }

    // Controlled closure preserves all historical amounts, tenure, rate, and repayment history.
    const updated = await repo.updateObligationWithVersionCheck(
      t.tenantId,
      existing.id,
      p.id,
      existing.version,
      {
        lifecycleStatus: v.closureStatus,
        closureDate: nextClosureDate,
        toBeForeclosed: false,
        notes: v.notes !== undefined ? v.notes : existing.notes,
        version: existing.version + 1,
        updatedBy: t.ctx.actorUserId,
        updatedAt: now,
      }
    );
    if (!updated) return conflict();

    const totals = await repo.recomputeAndPersistProfileTotals(
      t.tenantId,
      p.id,
      t.ctx.actorUserId,
      db,
      { invalidateVerification: true, bumpVersion: true }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_CLOSED,
      'CustomerFinancialObligation',
      updated.id,
      {
        financialProfileId: p.id,
        previousLifecycleStatus: existing.lifecycleStatus,
        closureStatus: updated.lifecycleStatus,
      }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_LIFECYCLE_CHANGED,
      'CustomerFinancialObligation',
      updated.id,
      {
        financialProfileId: p.id,
        previousLifecycleStatus: existing.lifecycleStatus,
        nextLifecycleStatus: updated.lifecycleStatus,
      }
    );

    await audit(
      t.ctx,
      AuditEvents.FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED,
      'CustomerFinancialProfile',
      p.id,
      {
        financialProfileId: p.id,
        activeObligationCount: totals.obligationAggregate.activeObligationCount,
        totalObligationCount: totals.obligationAggregate.totalObligationCount,
        closedObligationCount: totals.obligationAggregate.closedObligationCount,
        plannedForeclosureCount: totals.obligationAggregate.plannedForeclosureCount,
        completenessStatus: totals.obligationAggregate.completenessStatus,
        profileVersion: totals.profileVersion,
      }
    );

    if (totals.verificationInvalidated) {
      await audit(
        t.ctx,
        AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
        'CustomerFinancialProfile',
        p.id,
        {
          financialProfileId: p.id,
          previousVerificationStatus: p.verificationStatus,
          nextVerificationStatus: totals.verificationStatus,
        }
      );
    }

    return res.json({
      data: projectObligation(updated),
      aggregate: totals.obligationAggregate,
      profileVersion: totals.profileVersion,
      verificationStatus: totals.verificationStatus,
    });
  },
};
