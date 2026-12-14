import { AppError } from '../middleware/errorHandler';
import type { SecurityContext } from '../../src/types';

/**
 * Unforgeable internal runtime brand proving that a reconciliation authority
 * was verified directly against authoritative PostgreSQL `tenants`, `users`,
 * and effective role-permission records (never from CLI arguments or hardcoded roles).
 */
const RECONCILIATION_AUTHORITY_BRAND: unique symbol = Symbol('dialpulse.reconciliationAuthority');

export const SAFE_RECONCILIATION_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

export interface VerifiedReconciliationAuthority {
  readonly [RECONCILIATION_AUTHORITY_BRAND]: true;
  readonly tenantId: string;
  readonly tenantStatus: 'active';
  readonly actorUserId: string;
  readonly actorRole: 'owner';
  readonly securityContext: Readonly<SecurityContext>;
  readonly verifiedAt: string;
}

export function createVerifiedReconciliationAuthority(params: {
  tenantId: string;
  actorUserId: string;
  securityContext: SecurityContext;
}): VerifiedReconciliationAuthority {
  return Object.freeze({
    [RECONCILIATION_AUTHORITY_BRAND]: true as const,
    tenantId: params.tenantId,
    tenantStatus: 'active' as const,
    actorUserId: params.actorUserId,
    actorRole: 'owner' as const,
    securityContext: Object.freeze({ ...params.securityContext }),
    verifiedAt: new Date().toISOString(),
  });
}

export function assertVerifiedReconciliationAuthority(
  authority: VerifiedReconciliationAuthority | null | undefined,
  expectedTenantId: string
): asserts authority is VerifiedReconciliationAuthority {
  if (
    !authority ||
    typeof authority !== 'object' ||
    (authority as unknown as Record<PropertyKey, unknown>)[RECONCILIATION_AUTHORITY_BRAND] !== true ||
    authority.tenantStatus !== 'active' ||
    authority.actorRole !== 'owner' ||
    authority.tenantId !== expectedTenantId ||
    !SAFE_RECONCILIATION_ID_RE.test(authority.tenantId) ||
    !SAFE_RECONCILIATION_ID_RE.test(authority.actorUserId) ||
    authority.securityContext.tenantId !== expectedTenantId ||
    authority.securityContext.actorTenantId !== expectedTenantId ||
    authority.securityContext.actorUserId !== authority.actorUserId ||
    authority.securityContext.actorRole !== 'owner' ||
    authority.securityContext.isPlatformStaff === true ||
    authority.securityContext.impersonating === true ||
    authority.securityContext.mfaSetupOnly === true
  ) {
    throw new AppError('AUTHORIZATION_ERROR', 403, 'Reconciliation authorization failed');
  }
}
