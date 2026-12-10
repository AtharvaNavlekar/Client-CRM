import crypto from 'crypto';
import { db } from '../db/client';
import { AppError } from '../middleware/errorHandler';
import { auditService } from './auditService';
import { AuditEvents, AuditOutcomes } from '../constants/auditEvents';
import { loanProductRepository } from '../repositories/loanProductRepository';
import type {
  LoanProductDetail,
  LoanProductListResponse,
  LoanProductPolicyRevision,
  SecurityContext,
} from '../../src/types';
import type {
  ValidatedCreateLoanProductPayload,
  ValidatedCreatePolicyRevisionPayload,
  ValidatedDocumentRequirementInput,
  ValidatedEligibilityRuleInput,
  ValidatedListLoanProductsQuery,
  ValidatedStatusTogglePayload,
  ValidatedUpdateLoanProductPayload,
  ValidatedWorkflowStageInput,
} from '../security/loanProductValidation';

function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
}

function isUniqueConstraintError(err: any): boolean {
  const code = err?.code || err?.cause?.code;
  return code === '23505';
}

function conflictError(message: string, currentVersion: number): AppError {
  const err = new AppError('CONCURRENCY_CONFLICT', 409, message);
  err.currentVersion = currentVersion;
  return err;
}

function requireTenantScope(ctx: SecurityContext): { tenantId: string; actorUserId: string } {
  if (!ctx?.tenantId || !ctx.actorUserId || ctx.isPlatformStaff || ctx.impersonating) {
    throw new AppError('NO_TENANT_SCOPE', 403, 'Verified tenant session required');
  }
  return { tenantId: ctx.tenantId, actorUserId: ctx.actorUserId };
}

function mapRulesToInsert(
  tenantId: string,
  productId: string,
  revisionId: string,
  rules: ValidatedEligibilityRuleInput[],
  now: string
) {
  return rules.map((r, idx) => ({
    id: newId('lper'),
    tenantId,
    productId,
    revisionId,
    ruleKey: r.ruleKey,
    label: r.label,
    ruleType: r.ruleType,
    operator: r.operator,
    ruleValue: r.ruleValue ?? null,
    unit: r.unit,
    isMandatory: r.isMandatory,
    enabled: r.enabled,
    sortOrder: idx,
    notes: r.notes,
    createdAt: now,
    updatedAt: now,
  }));
}

function mapDocsToInsert(
  tenantId: string,
  productId: string,
  revisionId: string,
  docs: ValidatedDocumentRequirementInput[],
  now: string
) {
  return docs.map((d, idx) => ({
    id: newId('lpdr'),
    tenantId,
    productId,
    revisionId,
    documentCode: d.documentCode,
    documentName: d.documentName,
    category: d.category,
    mandatory: d.mandatory,
    applicableCustomerCategories: d.applicableCustomerCategories,
    stageKey: d.stageKey,
    description: d.description,
    enabled: d.enabled,
    sortOrder: idx,
    createdAt: now,
    updatedAt: now,
  }));
}

function mapStagesToInsert(
  tenantId: string,
  productId: string,
  revisionId: string,
  stages: ValidatedWorkflowStageInput[],
  now: string
) {
  return stages.map((s, idx) => ({
    id: newId('lpws'),
    tenantId,
    productId,
    revisionId,
    stageKey: s.stageKey,
    stageName: s.stageName,
    stageOrder: idx,
    stageType: s.stageType,
    ownerRole: s.ownerRole,
    slaHours: s.slaHours,
    requiresApproval: s.requiresApproval,
    enabled: s.enabled,
    description: s.description,
    createdAt: now,
    updatedAt: now,
  }));
}

async function loadProductDetail(
  tenantId: string,
  productId: string,
  options: { canManage: boolean; includeInactive: boolean },
  executor: any = db
): Promise<LoanProductDetail> {
  const product = await loanProductRepository.findById(tenantId, productId, {}, executor);
  if (!product) {
    throw new AppError('NOT_FOUND', 404, 'Loan product not found');
  }
  if (!options.includeInactive && product.status !== 'active') {
    throw new AppError('AUTHORIZATION_ERROR', 403, 'Inactive loan products are not accessible for your role');
  }

  const revisions = await loanProductRepository.listRevisions(tenantId, product.id, executor);
  const currentRevision =
    (product.currentRevisionId
      ? revisions.find((r) => r.id === product.currentRevisionId)
      : undefined) || revisions[0] || null;

  const [eligibilityRules, documentRequirements, workflowStages] = currentRevision
    ? await Promise.all([
        loanProductRepository.listEligibilityRules(tenantId, currentRevision.id, executor),
        loanProductRepository.listDocumentRequirements(tenantId, currentRevision.id, executor),
        loanProductRepository.listWorkflowStages(tenantId, currentRevision.id, executor),
      ])
    : [[], [], []];

  return {
    product,
    currentRevision,
    eligibilityRules,
    documentRequirements,
    workflowStages,
    revisionCount: revisions.length,
    permissions: {
      canManage: options.canManage,
    },
  };
}

export const loanProductService = {
  async listProducts(
    securityContext: SecurityContext,
    query: ValidatedListLoanProductsQuery,
    permissions: { canManage: boolean; canViewInactive: boolean }
  ): Promise<LoanProductListResponse> {
    const { tenantId } = requireTenantScope(securityContext);
    const activeOnly = !permissions.canViewInactive;

    const [products, summary] = await Promise.all([
      loanProductRepository.listByTenant(tenantId, {
        search: query.search,
        category: query.category,
        status: query.status,
        activeOnly,
      }),
      loanProductRepository.getSummaryCounts(tenantId, activeOnly),
    ]);

    return {
      products,
      summary,
      permissions: {
        canManage: permissions.canManage,
        activeOnly,
      },
    };
  },

  async getProductDetail(
    securityContext: SecurityContext,
    productId: string,
    permissions: { canManage: boolean; canViewInactive: boolean }
  ): Promise<LoanProductDetail> {
    const { tenantId } = requireTenantScope(securityContext);
    return loadProductDetail(tenantId, productId, {
      canManage: permissions.canManage,
      includeInactive: permissions.canViewInactive,
    });
  },

  async listProductRevisions(
    securityContext: SecurityContext,
    productId: string,
    permissions: { canViewInactive: boolean }
  ): Promise<LoanProductPolicyRevision[]> {
    const { tenantId } = requireTenantScope(securityContext);
    const product = await loanProductRepository.findById(tenantId, productId);
    if (!product) {
      throw new AppError('NOT_FOUND', 404, 'Loan product not found');
    }
    if (!permissions.canViewInactive && product.status !== 'active') {
      throw new AppError('AUTHORIZATION_ERROR', 403, 'Inactive loan products are not accessible for your role');
    }

    const [revisions, counts] = await Promise.all([
      loanProductRepository.listRevisions(tenantId, product.id),
      loanProductRepository.getRevisionCountsForProduct(tenantId, product.id),
    ]);

    return revisions.map((rev) => ({
      ...rev,
      eligibilityRulesCount: counts.rulesByRev.get(rev.id) ?? 0,
      documentRequirementsCount: counts.docsByRev.get(rev.id) ?? 0,
      workflowStagesCount: counts.stagesByRev.get(rev.id) ?? 0,
    }));
  },

  async createProduct(
    securityContext: SecurityContext,
    payload: ValidatedCreateLoanProductPayload
  ): Promise<LoanProductDetail> {
    const { tenantId, actorUserId } = requireTenantScope(securityContext);
    const now = new Date().toISOString();

    const existingCode = await loanProductRepository.findByCode(tenantId, payload.code);
    if (existingCode) {
      throw new AppError('DUPLICATE_PRODUCT_CODE', 409, `Loan product code "${payload.code}" already exists in this tenant`);
    }

    const productId = newId('lp');
    const revisionId = newId('lprev');

    try {
      await loanProductRepository.insertProduct({
        id: productId,
        tenantId,
        code: payload.code,
        name: payload.name,
        category: payload.category,
        description: payload.description,
        status: payload.status,
        currency: payload.currency,
        minAmountMinor: payload.minAmountMinor,
        maxAmountMinor: payload.maxAmountMinor,
        minTenureMonths: payload.minTenureMonths,
        maxTenureMonths: payload.maxTenureMonths,
        interestRateType: payload.interestRateType,
        applicableCustomerCategories: payload.applicableCustomerCategories,
        currentRevisionNumber: 1,
        currentRevisionId: revisionId,
        version: 1,
        createdAt: now,
        updatedAt: now,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      });

      await loanProductRepository.insertRevision({
        id: revisionId,
        tenantId,
        productId,
        revisionNumber: 1,
        status: 'active',
        changeSummary: payload.changeSummary,
        currency: payload.currency,
        minAmountMinor: payload.minAmountMinor,
        maxAmountMinor: payload.maxAmountMinor,
        minTenureMonths: payload.minTenureMonths,
        maxTenureMonths: payload.maxTenureMonths,
        interestRateType: payload.interestRateType,
        applicableCustomerCategories: payload.applicableCustomerCategories,
        createdAt: now,
        createdBy: actorUserId,
      });

      await loanProductRepository.insertEligibilityRules(
        mapRulesToInsert(tenantId, productId, revisionId, payload.eligibilityRules, now)
      );
      await loanProductRepository.insertDocumentRequirements(
        mapDocsToInsert(tenantId, productId, revisionId, payload.documentRequirements, now)
      );
      await loanProductRepository.insertWorkflowStages(
        mapStagesToInsert(tenantId, productId, revisionId, payload.workflowStages, now)
      );

      await auditService.logCritical({
        eventType: AuditEvents.LOAN_PRODUCT_CREATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext,
        resourceType: 'LoanProduct',
        resourceId: productId,
        action: 'CREATE_LOAN_PRODUCT',
        metadata: {
          code: payload.code,
          category: payload.category,
          status: payload.status,
          currency: payload.currency,
          minAmountMinor: payload.minAmountMinor,
          maxAmountMinor: payload.maxAmountMinor,
          minTenureMonths: payload.minTenureMonths,
          maxTenureMonths: payload.maxTenureMonths,
          interestRateType: payload.interestRateType,
          revisionNumber: 1,
        },
        tx: db,
      });

      return loadProductDetail(tenantId, productId, { canManage: true, includeInactive: true });
    } catch (err: any) {
      if (isUniqueConstraintError(err)) {
        throw new AppError('DUPLICATE_PRODUCT_CODE', 409, `Loan product code "${payload.code}" already exists in this tenant`);
      }
      throw err;
    }
  },

  async updateProduct(
    securityContext: SecurityContext,
    productId: string,
    payload: ValidatedUpdateLoanProductPayload
  ): Promise<LoanProductDetail> {
    const { tenantId, actorUserId } = requireTenantScope(securityContext);
    const now = new Date().toISOString();

    const existing = await loanProductRepository.findById(tenantId, productId, { forUpdate: true });
    if (!existing) {
      throw new AppError('NOT_FOUND', 404, 'Loan product not found');
    }

    if (existing.version !== payload.version) {
      throw conflictError('Loan product was modified by another request; reload and retry', existing.version);
    }

    const nextCode = payload.code ?? existing.code;
    if (nextCode !== existing.code) {
      const collision = await loanProductRepository.findByCode(tenantId, nextCode);
      if (collision && collision.id !== existing.id) {
        throw new AppError('DUPLICATE_PRODUCT_CODE', 409, `Loan product code "${nextCode}" already exists in this tenant`);
      }
    }

    const nextCurrency = payload.currency ?? existing.currency;
    const nextMinAmount = payload.minAmountMinor ?? existing.minAmountMinor;
    const nextMaxAmount = payload.maxAmountMinor ?? existing.maxAmountMinor;
    if (nextMinAmount > nextMaxAmount) {
      throw new AppError('VALIDATION_ERROR', 400, 'minAmountMinor cannot exceed maxAmountMinor');
    }

    const nextMinTenure = payload.minTenureMonths ?? existing.minTenureMonths;
    const nextMaxTenure = payload.maxTenureMonths ?? existing.maxTenureMonths;
    if (nextMinTenure > nextMaxTenure) {
      throw new AppError('VALIDATION_ERROR', 400, 'minTenureMonths cannot exceed maxTenureMonths');
    }

    const nextRateType = payload.interestRateType ?? existing.interestRateType;
    const nextCustomerCategories = payload.applicableCustomerCategories ?? existing.applicableCustomerCategories;

    const policyParamsChanged =
      nextCurrency !== existing.currency ||
      nextMinAmount !== existing.minAmountMinor ||
      nextMaxAmount !== existing.maxAmountMinor ||
      nextMinTenure !== existing.minTenureMonths ||
      nextMaxTenure !== existing.maxTenureMonths ||
      nextRateType !== existing.interestRateType ||
      JSON.stringify(nextCustomerCategories) !== JSON.stringify(existing.applicableCustomerCategories);

    let nextRevisionId = existing.currentRevisionId;
    let nextRevisionNumber = existing.currentRevisionNumber;

    if (policyParamsChanged) {
      const prevRevisionId = existing.currentRevisionId;
      const [prevRules, prevDocs, prevStages] = prevRevisionId
        ? await Promise.all([
            loanProductRepository.listEligibilityRules(tenantId, prevRevisionId),
            loanProductRepository.listDocumentRequirements(tenantId, prevRevisionId),
            loanProductRepository.listWorkflowStages(tenantId, prevRevisionId),
          ])
        : [[], [], []];

      nextRevisionNumber = existing.currentRevisionNumber + 1;
      nextRevisionId = newId('lprev');

      await loanProductRepository.markActiveRevisionsSuperseded(tenantId, existing.id);
      await loanProductRepository.insertRevision({
        id: nextRevisionId,
        tenantId,
        productId: existing.id,
        revisionNumber: nextRevisionNumber,
        status: 'active',
        changeSummary: payload.changeSummary || 'Updated product financial parameters',
        currency: nextCurrency,
        minAmountMinor: nextMinAmount,
        maxAmountMinor: nextMaxAmount,
        minTenureMonths: nextMinTenure,
        maxTenureMonths: nextMaxTenure,
        interestRateType: nextRateType,
        applicableCustomerCategories: nextCustomerCategories,
        createdAt: now,
        createdBy: actorUserId,
      });

      await loanProductRepository.insertEligibilityRules(
        prevRules.map((r, idx) => ({
          id: newId('lper'),
          tenantId,
          productId: existing.id,
          revisionId: nextRevisionId!,
          ruleKey: r.ruleKey,
          label: r.label,
          ruleType: r.ruleType,
          operator: r.operator,
          ruleValue: r.ruleValue,
          unit: r.unit ?? null,
          isMandatory: r.isMandatory,
          enabled: r.enabled,
          sortOrder: idx,
          notes: r.notes ?? null,
          createdAt: now,
          updatedAt: now,
        }))
      );

      await loanProductRepository.insertDocumentRequirements(
        prevDocs.map((d, idx) => ({
          id: newId('lpdr'),
          tenantId,
          productId: existing.id,
          revisionId: nextRevisionId!,
          documentCode: d.documentCode,
          documentName: d.documentName,
          category: d.category,
          mandatory: d.mandatory,
          applicableCustomerCategories: d.applicableCustomerCategories,
          stageKey: d.stageKey ?? null,
          description: d.description ?? null,
          enabled: d.enabled,
          sortOrder: idx,
          createdAt: now,
          updatedAt: now,
        }))
      );

      await loanProductRepository.insertWorkflowStages(
        prevStages.map((s, idx) => ({
          id: newId('lpws'),
          tenantId,
          productId: existing.id,
          revisionId: nextRevisionId!,
          stageKey: s.stageKey,
          stageName: s.stageName,
          stageOrder: idx,
          stageType: s.stageType,
          ownerRole: s.ownerRole,
          slaHours: s.slaHours ?? null,
          requiresApproval: s.requiresApproval,
          enabled: s.enabled,
          description: s.description ?? null,
          createdAt: now,
          updatedAt: now,
        }))
      );
    }

    try {
      const updated = await loanProductRepository.updateProductWithVersionCheck(
        tenantId,
        existing.id,
        existing.version,
        {
          code: nextCode,
          name: payload.name ?? existing.name,
          category: payload.category ?? existing.category,
          description: payload.description ?? existing.description,
          currency: nextCurrency,
          minAmountMinor: nextMinAmount,
          maxAmountMinor: nextMaxAmount,
          minTenureMonths: nextMinTenure,
          maxTenureMonths: nextMaxTenure,
          interestRateType: nextRateType,
          applicableCustomerCategories: nextCustomerCategories,
          currentRevisionNumber: nextRevisionNumber,
          currentRevisionId: nextRevisionId,
          version: existing.version + 1,
          updatedAt: now,
          updatedBy: actorUserId,
        }
      );

      if (!updated) {
        throw new AppError('CONCURRENCY_CONFLICT', 409, 'Loan product was modified concurrently; retry');
      }

      await auditService.logCritical({
        eventType: AuditEvents.LOAN_PRODUCT_UPDATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext,
        resourceType: 'LoanProduct',
        resourceId: existing.id,
        action: 'UPDATE_LOAN_PRODUCT',
        metadata: {
          code: updated.code,
          version: updated.version,
          policyRevisionCreated: policyParamsChanged,
          revisionNumber: updated.currentRevisionNumber,
        },
        tx: db,
      });

      return loadProductDetail(tenantId, existing.id, { canManage: true, includeInactive: true });
    } catch (err: any) {
      if (isUniqueConstraintError(err)) {
        throw new AppError('DUPLICATE_PRODUCT_CODE', 409, `Loan product code "${nextCode}" already exists in this tenant`);
      }
      throw err;
    }
  },

  async setProductStatus(
    securityContext: SecurityContext,
    productId: string,
    targetStatus: 'active' | 'inactive',
    payload: ValidatedStatusTogglePayload
  ): Promise<LoanProductDetail> {
    const { tenantId, actorUserId } = requireTenantScope(securityContext);
    const now = new Date().toISOString();

    const existing = await loanProductRepository.findById(tenantId, productId, { forUpdate: true });
    if (!existing) {
      throw new AppError('NOT_FOUND', 404, 'Loan product not found');
    }
    if (existing.version !== payload.version) {
      throw conflictError('Loan product version mismatch; reload and retry', existing.version);
    }

    const updated = await loanProductRepository.updateProductWithVersionCheck(
      tenantId,
      existing.id,
      existing.version,
      {
        status: targetStatus,
        version: existing.version + 1,
        updatedAt: now,
        updatedBy: actorUserId,
      }
    );

    if (!updated) {
      throw new AppError('CONCURRENCY_CONFLICT', 409, 'Loan product was modified concurrently; retry');
    }

    await auditService.logCritical({
      eventType:
        targetStatus === 'active'
          ? AuditEvents.LOAN_PRODUCT_ACTIVATED
          : AuditEvents.LOAN_PRODUCT_DEACTIVATED,
      outcome: AuditOutcomes.SUCCESS,
      securityContext,
      resourceType: 'LoanProduct',
      resourceId: existing.id,
      action: targetStatus === 'active' ? 'ACTIVATE_LOAN_PRODUCT' : 'DEACTIVATE_LOAN_PRODUCT',
      reason: payload.reason,
      metadata: {
        code: updated.code,
        previousStatus: existing.status,
        newStatus: targetStatus,
        version: updated.version,
      },
      tx: db,
    });

    return loadProductDetail(tenantId, existing.id, { canManage: true, includeInactive: true });
  },

  async publishPolicyRevision(
    securityContext: SecurityContext,
    productId: string,
    payload: ValidatedCreatePolicyRevisionPayload,
    auditEvent:
      | typeof AuditEvents.LOAN_PRODUCT_POLICY_REVISION_CREATED
      | typeof AuditEvents.LOAN_PRODUCT_ELIGIBILITY_UPDATED
      | typeof AuditEvents.LOAN_PRODUCT_DOCUMENTS_UPDATED
      | typeof AuditEvents.LOAN_PRODUCT_WORKFLOW_UPDATED = AuditEvents.LOAN_PRODUCT_POLICY_REVISION_CREATED
  ): Promise<LoanProductDetail> {
    const { tenantId, actorUserId } = requireTenantScope(securityContext);
    const now = new Date().toISOString();

    const existing = await loanProductRepository.findById(tenantId, productId, { forUpdate: true });
    if (!existing) {
      throw new AppError('NOT_FOUND', 404, 'Loan product not found');
    }
    if (existing.version !== payload.version) {
      throw conflictError('Loan product version conflict; reload and retry', existing.version);
    }
    if (
      payload.expectedRevisionNumber !== undefined &&
      payload.expectedRevisionNumber !== existing.currentRevisionNumber
    ) {
      throw conflictError('Policy revision conflict; reload latest policy revision before saving', existing.version);
    }

    const nextCurrency = payload.currency ?? existing.currency;
    const nextMinAmount = payload.minAmountMinor ?? existing.minAmountMinor;
    const nextMaxAmount = payload.maxAmountMinor ?? existing.maxAmountMinor;
    if (nextMinAmount > nextMaxAmount) {
      throw new AppError('VALIDATION_ERROR', 400, 'minAmountMinor cannot exceed maxAmountMinor');
    }

    const nextMinTenure = payload.minTenureMonths ?? existing.minTenureMonths;
    const nextMaxTenure = payload.maxTenureMonths ?? existing.maxTenureMonths;
    if (nextMinTenure > nextMaxTenure) {
      throw new AppError('VALIDATION_ERROR', 400, 'minTenureMonths cannot exceed maxTenureMonths');
    }

    const nextRateType = payload.interestRateType ?? existing.interestRateType;
    const nextCustomerCategories = payload.applicableCustomerCategories ?? existing.applicableCustomerCategories;

    const prevRevisionId = existing.currentRevisionId;
    const [prevRules, prevDocs, prevStages] = prevRevisionId
      ? await Promise.all([
          payload.eligibilityRules === undefined
            ? loanProductRepository.listEligibilityRules(tenantId, prevRevisionId)
            : Promise.resolve([]),
          payload.documentRequirements === undefined
            ? loanProductRepository.listDocumentRequirements(tenantId, prevRevisionId)
            : Promise.resolve([]),
          payload.workflowStages === undefined
            ? loanProductRepository.listWorkflowStages(tenantId, prevRevisionId)
            : Promise.resolve([]),
        ])
      : [[], [], []];

    const nextRevisionNumber = existing.currentRevisionNumber + 1;
    const nextRevisionId = newId('lprev');

    await loanProductRepository.markActiveRevisionsSuperseded(tenantId, existing.id);
    await loanProductRepository.insertRevision({
      id: nextRevisionId,
      tenantId,
      productId: existing.id,
      revisionNumber: nextRevisionNumber,
      status: 'active',
      changeSummary: payload.changeSummary,
      currency: nextCurrency,
      minAmountMinor: nextMinAmount,
      maxAmountMinor: nextMaxAmount,
      minTenureMonths: nextMinTenure,
      maxTenureMonths: nextMaxTenure,
      interestRateType: nextRateType,
      applicableCustomerCategories: nextCustomerCategories,
      createdAt: now,
      createdBy: actorUserId,
    });

    const rulesToInsert =
      payload.eligibilityRules !== undefined
        ? mapRulesToInsert(tenantId, existing.id, nextRevisionId, payload.eligibilityRules, now)
        : prevRules.map((r, idx) => ({
            id: newId('lper'),
            tenantId,
            productId: existing.id,
            revisionId: nextRevisionId,
            ruleKey: r.ruleKey,
            label: r.label,
            ruleType: r.ruleType,
            operator: r.operator,
            ruleValue: r.ruleValue,
            unit: r.unit ?? null,
            isMandatory: r.isMandatory,
            enabled: r.enabled,
            sortOrder: idx,
            notes: r.notes ?? null,
            createdAt: now,
            updatedAt: now,
          }));

    const docsToInsert =
      payload.documentRequirements !== undefined
        ? mapDocsToInsert(tenantId, existing.id, nextRevisionId, payload.documentRequirements, now)
        : prevDocs.map((d, idx) => ({
            id: newId('lpdr'),
            tenantId,
            productId: existing.id,
            revisionId: nextRevisionId,
            documentCode: d.documentCode,
            documentName: d.documentName,
            category: d.category,
            mandatory: d.mandatory,
            applicableCustomerCategories: d.applicableCustomerCategories,
            stageKey: d.stageKey ?? null,
            description: d.description ?? null,
            enabled: d.enabled,
            sortOrder: idx,
            createdAt: now,
            updatedAt: now,
          }));

    const stagesToInsert =
      payload.workflowStages !== undefined
        ? mapStagesToInsert(tenantId, existing.id, nextRevisionId, payload.workflowStages, now)
        : prevStages.map((s, idx) => ({
            id: newId('lpws'),
            tenantId,
            productId: existing.id,
            revisionId: nextRevisionId,
            stageKey: s.stageKey,
            stageName: s.stageName,
            stageOrder: idx,
            stageType: s.stageType,
            ownerRole: s.ownerRole,
            slaHours: s.slaHours ?? null,
            requiresApproval: s.requiresApproval,
            enabled: s.enabled,
            description: s.description ?? null,
            createdAt: now,
            updatedAt: now,
          }));

    await loanProductRepository.insertEligibilityRules(rulesToInsert);
    await loanProductRepository.insertDocumentRequirements(docsToInsert);
    await loanProductRepository.insertWorkflowStages(stagesToInsert);

    const updated = await loanProductRepository.updateProductWithVersionCheck(
      tenantId,
      existing.id,
      existing.version,
      {
        currency: nextCurrency,
        minAmountMinor: nextMinAmount,
        maxAmountMinor: nextMaxAmount,
        minTenureMonths: nextMinTenure,
        maxTenureMonths: nextMaxTenure,
        interestRateType: nextRateType,
        applicableCustomerCategories: nextCustomerCategories,
        currentRevisionNumber: nextRevisionNumber,
        currentRevisionId: nextRevisionId,
        version: existing.version + 1,
        updatedAt: now,
        updatedBy: actorUserId,
      }
    );

    if (!updated) {
      throw new AppError('CONCURRENCY_CONFLICT', 409, 'Loan product was modified concurrently; retry');
    }

    await auditService.logCritical({
      eventType: auditEvent,
      outcome: AuditOutcomes.SUCCESS,
      securityContext,
      resourceType: 'LoanProductPolicyRevision',
      resourceId: nextRevisionId,
      action: auditEvent,
      reason: payload.changeSummary,
      metadata: {
        productId: existing.id,
        productCode: updated.code,
        revisionNumber: nextRevisionNumber,
        version: updated.version,
        eligibilityRulesCount: rulesToInsert.length,
        documentRequirementsCount: docsToInsert.length,
        workflowStagesCount: stagesToInsert.length,
      },
      tx: db,
    });

    return loadProductDetail(tenantId, existing.id, { canManage: true, includeInactive: true });
  },
};
