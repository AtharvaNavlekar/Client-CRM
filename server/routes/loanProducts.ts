import type express from 'express';
import {
  canManageLoanProducts,
  canViewInactiveLoanProducts,
  canViewLoanProducts,
} from '../policy';
import { assertNoQueryParams } from '../security/requestValidation';
import {
  validateCreateLoanProductPayload,
  validateCreatePolicyRevisionPayload,
  validateDocumentsUpdatePayload,
  validateEligibilityUpdatePayload,
  validateListLoanProductsQuery,
  validateProductIdParam,
  validateStatusTogglePayload,
  validateUpdateLoanProductPayload,
  validateWorkflowUpdatePayload,
} from '../security/loanProductValidation';
import { loanProductService } from '../services/loanProductService';
import { auditService } from '../services/auditService';
import { AuditEvents, AuditOutcomes } from '../constants/auditEvents';

async function deny(req: express.Request, res: express.Response, action: string, message: string) {
  if (req.securityContext) {
    await auditService.logNormal({
      eventType: AuditEvents.AUTHZ_DENIED,
      outcome: AuditOutcomes.DENIED,
      securityContext: req.securityContext,
      resourceType: 'LoanProduct',
      resourceId: req.params?.id || undefined,
      action,
      reason: message,
    });
  }
  return res.status(403).json({ code: 'AUTHORIZATION_ERROR', error: message });
}

export const loanProductHandlers = {
  async list(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canViewLoanProducts(ctx))) {
      return deny(req, res, 'VIEW_LOAN_PRODUCTS', 'Insufficient permission to view loan products');
    }
    const query = validateListLoanProductsQuery(req.query as Record<string, unknown>);
    const [canManage, canViewInactive] = await Promise.all([
      canManageLoanProducts(ctx),
      canViewInactiveLoanProducts(ctx),
    ]);
    const result = await loanProductService.listProducts(ctx, query, { canManage, canViewInactive });
    return res.json(result);
  },

  async getById(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canViewLoanProducts(ctx))) {
      return deny(req, res, 'VIEW_LOAN_PRODUCT', 'Insufficient permission to view loan product');
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const productId = validateProductIdParam(req.params.id);
    const [canManage, canViewInactive] = await Promise.all([
      canManageLoanProducts(ctx),
      canViewInactiveLoanProducts(ctx),
    ]);
    const detail = await loanProductService.getProductDetail(ctx, productId, {
      canManage,
      canViewInactive,
    });
    return res.json(detail);
  },

  async create(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canManageLoanProducts(ctx))) {
      return deny(req, res, 'CREATE_LOAN_PRODUCT', 'Insufficient permission to create loan products');
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const payload = validateCreateLoanProductPayload(req.body);
    const created = await loanProductService.createProduct(ctx, payload);
    return res.status(201).json(created);
  },

  async update(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canManageLoanProducts(ctx))) {
      return deny(req, res, 'UPDATE_LOAN_PRODUCT', 'Insufficient permission to update loan products');
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const productId = validateProductIdParam(req.params.id);
    const payload = validateUpdateLoanProductPayload(req.body);
    const updated = await loanProductService.updateProduct(ctx, productId, payload);
    return res.json(updated);
  },

  async activate(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canManageLoanProducts(ctx))) {
      return deny(req, res, 'ACTIVATE_LOAN_PRODUCT', 'Insufficient permission to activate loan products');
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const productId = validateProductIdParam(req.params.id);
    const payload = validateStatusTogglePayload(req.body);
    const updated = await loanProductService.setProductStatus(ctx, productId, 'active', payload);
    return res.json(updated);
  },

  async deactivate(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canManageLoanProducts(ctx))) {
      return deny(req, res, 'DEACTIVATE_LOAN_PRODUCT', 'Insufficient permission to deactivate loan products');
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const productId = validateProductIdParam(req.params.id);
    const payload = validateStatusTogglePayload(req.body);
    const updated = await loanProductService.setProductStatus(ctx, productId, 'inactive', payload);
    return res.json(updated);
  },

  async listRevisions(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canViewLoanProducts(ctx))) {
      return deny(req, res, 'VIEW_LOAN_PRODUCT_REVISIONS', 'Insufficient permission to view loan product revisions');
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const productId = validateProductIdParam(req.params.id);
    const canViewInactive = await canViewInactiveLoanProducts(ctx);
    const revisions = await loanProductService.listProductRevisions(ctx, productId, { canViewInactive });
    return res.json({ revisions });
  },

  async createRevision(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canManageLoanProducts(ctx))) {
      return deny(req, res, 'CREATE_LOAN_PRODUCT_REVISION', 'Insufficient permission to publish policy revisions');
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const productId = validateProductIdParam(req.params.id);
    const payload = validateCreatePolicyRevisionPayload(req.body);
    const updated = await loanProductService.publishPolicyRevision(
      ctx,
      productId,
      payload,
      AuditEvents.LOAN_PRODUCT_POLICY_REVISION_CREATED
    );
    return res.status(201).json(updated);
  },

  async updateEligibility(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canManageLoanProducts(ctx))) {
      return deny(req, res, 'UPDATE_LOAN_PRODUCT_ELIGIBILITY', 'Insufficient permission to manage eligibility rules');
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const productId = validateProductIdParam(req.params.id);
    const payload = validateEligibilityUpdatePayload(req.body);
    const updated = await loanProductService.publishPolicyRevision(
      ctx,
      productId,
      {
        version: payload.version,
        expectedRevisionNumber: payload.expectedRevisionNumber,
        changeSummary: payload.changeSummary,
        eligibilityRules: payload.eligibilityRules,
      },
      AuditEvents.LOAN_PRODUCT_ELIGIBILITY_UPDATED
    );
    return res.json(updated);
  },

  async updateDocuments(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canManageLoanProducts(ctx))) {
      return deny(req, res, 'UPDATE_LOAN_PRODUCT_DOCUMENTS', 'Insufficient permission to manage document requirements');
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const productId = validateProductIdParam(req.params.id);
    const payload = validateDocumentsUpdatePayload(req.body);
    const updated = await loanProductService.publishPolicyRevision(
      ctx,
      productId,
      {
        version: payload.version,
        expectedRevisionNumber: payload.expectedRevisionNumber,
        changeSummary: payload.changeSummary,
        documentRequirements: payload.documentRequirements,
      },
      AuditEvents.LOAN_PRODUCT_DOCUMENTS_UPDATED
    );
    return res.json(updated);
  },

  async updateWorkflow(req: express.Request, res: express.Response) {
    const ctx = req.securityContext!;
    if (!(await canManageLoanProducts(ctx))) {
      return deny(req, res, 'UPDATE_LOAN_PRODUCT_WORKFLOW', 'Insufficient permission to manage workflow configuration');
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const productId = validateProductIdParam(req.params.id);
    const payload = validateWorkflowUpdatePayload(req.body);
    const updated = await loanProductService.publishPolicyRevision(
      ctx,
      productId,
      {
        version: payload.version,
        expectedRevisionNumber: payload.expectedRevisionNumber,
        changeSummary: payload.changeSummary,
        workflowStages: payload.workflowStages,
      },
      AuditEvents.LOAN_PRODUCT_WORKFLOW_UPDATED
    );
    return res.json(updated);
  },
};
