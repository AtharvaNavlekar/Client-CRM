import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/client';
import * as schema from '../db/schema';
import { AppError } from '../middleware/errorHandler';
import { can, getRolePermission } from '../policy';
import { normalizeRoleName } from '../services/tenantConfigService';
import { financialProfilingRepository as repo } from '../repositories/financialProfilingRepository';
import { loanProductRepository } from '../repositories/loanProductRepository';
import { canViewCustomerFinancialProfile, canEditCustomerFinancialProfile } from '../security/financialProfilingAuth';
import { validateCreateFinancialProfileInput, validateUpdateFinancialProfileInput, validateCreateLoanEnquiryInput } from '../security/financialProfilingValidation';
import { assertNoQueryParams, assertAllowedKeys } from '../security/requestValidation';
import { auditService } from '../services/auditService';
import { AuditEvents, AuditOutcomes } from '../constants/auditEvents';
import type { SecurityContext, CustomerFinancialProfile, CustomerLoanEnquiry } from '../../src/types';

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
async function target(req: Request, edit = false) {
  assertNoQueryParams(req.query as Record<string, unknown>);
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
async function audit(ctx: SecurityContext,eventType: keyof typeof AuditEvents,resourceType:string,resourceId:string) {
  // No customer data, amounts, free text, or snapshots in audit metadata.
  await auditService.logCritical({eventType,outcome:AuditOutcomes.SUCCESS,securityContext:ctx,resourceType,resourceId,action:eventType});
}
async function enquiry(t: Target, enquiryId: string) {
  const row = await repo.findEnquiryById(t.tenantId,enquiryId);
  if (!row || row.leadId !== t.leadId) return missing();
  return row;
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
  }
};
