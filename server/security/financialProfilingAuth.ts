import type { LoanProductStatus, SecurityContext } from '../../src/types';
import { AppError } from '../middleware/errorHandler';
import { can, getRolePermission } from '../policy';
import { resolveEffectiveAccessProfile } from './rbacMatrix';
import { normalizeRoleName } from '../services/tenantConfigService';

export interface LeadAuthorizationTarget {
  tenantId: string;
  assignedRepId: string;
  teamId?: string | null;
}

export interface LoanProductBindingTarget {
  tenantId: string;
  status: LoanProductStatus;
}

/**
 * Resolves whether the caller is authorized to access customer financial profiling data
 * for their tenant at all (before record-level lead scope enforcement).
 *
 * Security boundaries (DP-CRM-002-B01):
 * - No new canonical roles are introduced.
 * - Platform staff (platform_admin, platform_support, platform_security) are strictly denied,
 *   including during impersonation, to preserve tenant customer financial privacy.
 * - Incomplete MFA setup sessions (mfaSetupOnly) are strictly denied.
 * - Technical tenant roles (cto, it) are denied by default because their EffectiveAccessProfile
 *   masks commercial/financial lead fields unless the tenant Owner explicitly delegates
 *   commercial EDIT or REASSIGN access.
 */
export async function hasCommercialFinancialProfileAccess(
  context: SecurityContext | undefined | null,
  executor?: any
): Promise<boolean> {
  if (!context || !context.actorUserId || !context.actorRole) {
    return false;
  }
  if (context.mfaSetupOnly) {
    return false;
  }
  if (context.isPlatformStaff || context.impersonating || !context.tenantId) {
    return false;
  }

  const normalizedRole = normalizeRoleName(context.actorRole as string);
  const perm = await getRolePermission(normalizedRole, context.tenantId, executor);
  if (!perm || perm.scope === 'PLATFORM') {
    return false;
  }

  const effectiveProfile = resolveEffectiveAccessProfile(context, perm);

  // Technical roles (cto/it) without explicit commercial delegation have fieldPermissions.value === 'masked'
  // and must never inspect or mutate customer financial profiling data.
  return (
    effectiveProfile.fieldPermissions.value === 'view' ||
    effectiveProfile.fieldPermissions.value === 'edit'
  );
}

/**
 * Verifies whether the caller can view the financial profile anchored to a specific existing lead.
 * Enforces tenant isolation, commercial financial access, VIEW capability, and hierarchical lead scope
 * (SELF / TEAM / ALL_TEAMS / COMPANY).
 */
export async function canViewCustomerFinancialProfile(
  context: SecurityContext | undefined | null,
  lead: LeadAuthorizationTarget,
  executor?: any
): Promise<boolean> {
  if (!(await hasCommercialFinancialProfileAccess(context, executor))) {
    return false;
  }
  if (!context?.tenantId || !lead.tenantId || lead.tenantId !== context.tenantId) {
    return false;
  }

  return can(
    context,
    'leads:read',
    {
      tenantId: lead.tenantId,
      teamId: lead.teamId ?? null,
      ownerId: lead.assignedRepId,
    },
    executor
  );
}

/**
 * Verifies whether the caller can create or update the financial profile, enquiries,
 * income/employment records, obligations, or vehicle relationships anchored to a specific lead.
 * Enforces tenant isolation, commercial financial access, EDIT capability, and hierarchical lead scope.
 */
export async function canEditCustomerFinancialProfile(
  context: SecurityContext | undefined | null,
  lead: LeadAuthorizationTarget,
  executor?: any
): Promise<boolean> {
  if (!(await hasCommercialFinancialProfileAccess(context, executor))) {
    return false;
  }
  if (!context?.tenantId || !lead.tenantId || lead.tenantId !== context.tenantId) {
    return false;
  }

  return can(
    context,
    'leads:update',
    {
      tenantId: lead.tenantId,
      teamId: lead.teamId ?? null,
      ownerId: lead.assignedRepId,
    },
    executor
  );
}

/**
 * Verifies whether the caller may associate a specific loan product with a customer loan enquiry.
 * - Must belong to the exact same tenant.
 * - Telecallers may only select active loan products (unless explicitly delegated MANAGE_POLICY).
 */
export async function canBindLoanProductToEnquiry(
  context: SecurityContext | undefined | null,
  product: LoanProductBindingTarget,
  executor?: any
): Promise<boolean> {
  if (!(await hasCommercialFinancialProfileAccess(context, executor))) {
    return false;
  }
  if (!context?.tenantId || !product.tenantId || product.tenantId !== context.tenantId) {
    return false;
  }

  if (product.status === 'active') {
    return true;
  }

  const normalizedRole = normalizeRoleName(context.actorRole as string);
  if (normalizedRole === 'telecaller') {
    return can(context, 'MANAGE_POLICY', { tenantId: product.tenantId }, executor);
  }
  return can(context, 'VIEW', { tenantId: product.tenantId }, executor);
}

export async function assertCanViewCustomerFinancialProfile(
  context: SecurityContext | undefined | null,
  lead: LeadAuthorizationTarget,
  executor?: any
): Promise<void> {
  const allowed = await canViewCustomerFinancialProfile(context, lead, executor);
  if (!allowed) {
    throw new AppError(
      'AUTHORIZATION_ERROR',
      403,
      'You do not have permission to view this customer financial profile.'
    );
  }
}

export async function assertCanEditCustomerFinancialProfile(
  context: SecurityContext | undefined | null,
  lead: LeadAuthorizationTarget,
  executor?: any
): Promise<void> {
  const allowed = await canEditCustomerFinancialProfile(context, lead, executor);
  if (!allowed) {
    throw new AppError(
      'AUTHORIZATION_ERROR',
      403,
      'You do not have permission to modify this customer financial profile.'
    );
  }
}
