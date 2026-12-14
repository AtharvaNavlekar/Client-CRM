import crypto from 'crypto';
import { and, eq } from 'drizzle-orm';
import { withTenantTransaction } from '../db/client';
import * as schema from '../db/schema';
import { classifyIdentity } from './identity';
import { normalizeRoleName, tenantConfigService } from '../services/tenantConfigService';
import { AppError } from '../middleware/errorHandler';
import type { SecurityContext } from '../../src/types';

/**
 * Unforgeable internal runtime brand proving that a reconciliation authority
 * was verified directly against authoritative PostgreSQL `tenants`, `users`,
 * and effective role-permission records (never from CLI arguments or hardcoded roles).
 */
const RECONCILIATION_AUTHORITY_BRAND: unique symbol = Symbol('dialpulse.reconciliationAuthority');
const issuedAuthorities = new WeakSet<object>();
const DISABLED_ROLE_NAMES = new Set(['disabled', 'inactive', 'suspended', 'revoked', 'deleted']);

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

function createVerifiedReconciliationAuthority(params: {
  tenantId: string;
  actorUserId: string;
  securityContext: SecurityContext;
}): VerifiedReconciliationAuthority {
  const authority = Object.freeze({
    [RECONCILIATION_AUTHORITY_BRAND]: true as const,
    tenantId: params.tenantId,
    tenantStatus: 'active' as const,
    actorUserId: params.actorUserId,
    actorRole: 'owner' as const,
    securityContext: Object.freeze({ ...params.securityContext }),
    verifiedAt: new Date().toISOString(),
  });
  issuedAuthorities.add(authority);
  return authority;
}

export function assertVerifiedReconciliationAuthority(
  authority: VerifiedReconciliationAuthority | null | undefined,
  expectedTenantId: string
): asserts authority is VerifiedReconciliationAuthority {
  if (
    !authority ||
    typeof authority !== 'object' ||
    !issuedAuthorities.has(authority) ||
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

function authDenied(): never {
  throw new AppError('AUTHORIZATION_ERROR', 403, 'Reconciliation authorization failed');
}

function isActorAccountDisabled(user: typeof schema.users.$inferSelect): boolean {
  const rawRole = String(user.role || '').trim().toLowerCase();
  if (!rawRole || DISABLED_ROLE_NAMES.has(rawRole)) {
    return true;
  }
  const passwordHash = typeof user.passwordHash === 'string' ? user.passwordHash.trim() : '';
  if (!passwordHash || passwordHash.toLowerCase().startsWith('disabled:')) {
    return true;
  }
  return false;
}

/**
 * Resolves and verifies tenant and actor authority strictly from authoritative PostgreSQL
 * records (`tenants`, `users`, and effective tenant RBAC permissions) inside a tenant-scoped
 * RLS transaction. Never trusts caller-supplied roles or hardcoded ownership assertions.
 */
export async function verifyReconciliationAuthority(
  tenantId: string,
  actorUserId: string,
  options: {
    requestId?: string;
  } = {}
): Promise<VerifiedReconciliationAuthority> {
  if (!SAFE_RECONCILIATION_ID_RE.test(tenantId) || !SAFE_RECONCILIATION_ID_RE.test(actorUserId)) {
    authDenied();
  }

  const runVerification = async (tx: any): Promise<VerifiedReconciliationAuthority> => {
    const tenantRows = await tx
      .select()
      .from(schema.tenants)
      .where(eq(schema.tenants.id, tenantId))
      .limit(1);

    const tenant = tenantRows[0];
    if (!tenant || tenant.status !== 'active') {
      authDenied();
    }

    const userRows = await tx
      .select()
      .from(schema.users)
      .where(and(eq(schema.users.tenantId, tenantId), eq(schema.users.id, actorUserId)))
      .limit(1);

    const user = userRows[0];
    if (!user) {
      authDenied();
    }

    // Reject cross-tenant, platform staff, disabled/passwordless, and non-owner accounts
    if (user.tenantId !== tenantId) {
      authDenied();
    }
    if (Boolean(user.isPlatformStaff) || classifyIdentity(user) !== 'tenant') {
      authDenied();
    }
    if (isActorAccountDisabled(user)) {
      authDenied();
    }

    const canonicalRole = normalizeRoleName(user.role);
    if (canonicalRole !== 'owner') {
      authDenied();
    }

    const effectivePerm = await tenantConfigService.getEffectiveRolePermission(
      canonicalRole,
      tenantId,
      tx
    );
    const effectiveActions: string[] = Array.isArray(effectivePerm?.actions)
      ? (effectivePerm.actions as string[])
      : [];
    if (
      !effectivePerm ||
      effectivePerm.scope !== 'COMPANY' ||
      !effectiveActions.includes('EDIT') ||
      !effectiveActions.includes('MANAGE_USERS') ||
      !effectiveActions.includes('MANAGE_POLICY')
    ) {
      authDenied();
    }

    const securityContext: SecurityContext = {
      tenantId: tenant.id,
      actorUserId: user.id,
      actorRole: 'owner',
      actorTenantId: tenant.id,
      actorTeamId: user.teamId ?? undefined,
      isPlatformStaff: false,
      impersonating: false,
      mfaSetupOnly: false,
      ipAddress: '127.0.0.1',
      userAgent: 'dialpulse-obligation-reconciliation',
      requestId: options.requestId || `reconcile_cfo_${crypto.randomUUID().slice(0, 12)}`,
    };

    return createVerifiedReconciliationAuthority({
      tenantId: tenant.id,
      actorUserId: user.id,
      securityContext,
    });
  };

  return withTenantTransaction(tenantId, actorUserId, runVerification);
}

