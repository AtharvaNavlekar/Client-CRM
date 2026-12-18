import type { Request, Response, NextFunction } from 'express';
import { and, eq } from 'drizzle-orm';
import { withTenantTransaction } from '../db/client';
import { tenants, users, sessions, mfaFactors } from '../db/schema';
import { classifyIdentity, requiresPrivilegedMfa } from '../security/identity';
import { parseUtcTimestampMs } from '../security/utcTimestamp';
import type { SecurityContext } from '../../src/types';
import { AppError } from './errorHandler';
import { prepareReceipt, saveReceipt } from '../security/idempotency';

type Handler = (req: Request, res: Response) => Promise<unknown>;
type TenantTx = Parameters<Parameters<typeof withTenantTransaction>[2]>[0];
export type TenantLockMode = 'update' | 'share';

export interface TenantRouteOptions {
  allowPlatform?: boolean;
  tenantLock?: TenantLockMode;
}

/**
 * Verifies tenant status, actor role/team invariants, active non-MFA-setup session,
 * and MFA assurance inside the active RLS-scoped transaction.
 *
 * Locking policy:
 * - Mutations use `FOR UPDATE` on `tenants` so tenant-level state transitions,
 *   idempotency receipts (`request_receipts`), and concurrent suspension checks serialize.
 * - Read-only `GET`/`HEAD` routes default to `FOR SHARE` on `tenants`: concurrent readers
 *   do not serialize behind each other, while PostgreSQL still prevents a concurrent
 *   `UPDATE tenants` (e.g., suspension) from racing mid-read.
 */
export async function verifyTenantAccessInTx(
  tx: TenantTx,
  ctx: SecurityContext,
  tenantLock: TenantLockMode = 'update'
): Promise<void> {
  if (!ctx.tenantId || !ctx.actorUserId || !ctx.sessionId || ctx.isPlatformStaff || ctx.impersonating || ctx.mfaSetupOnly) {
    throw new AppError('AUTHORIZATION_ERROR', 403, 'Verified tenant session required');
  }
  const [tenant] = await tx
    .select()
    .from(tenants)
    .where(eq(tenants.id, ctx.tenantId))
    .for(tenantLock);
  if (!tenant || !['active', 'trial'].includes(tenant.status)) {
    throw new AppError('AUTHORIZATION_ERROR', 403, 'Tenant is unavailable');
  }
  const [actor] = await tx
    .select()
    .from(users)
    .where(and(eq(users.id, ctx.actorUserId), eq(users.tenantId, ctx.tenantId)))
    .for('share');
  if (
    !actor ||
    classifyIdentity(actor) !== 'tenant' ||
    actor.role !== ctx.actorRole ||
    (actor.teamId || null) !== (ctx.actorTeamId || null) ||
    JSON.stringify(actor.managesTeamIds || []) !== JSON.stringify(ctx.actorManagesTeamIds || [])
  ) {
    throw new AppError('AUTHORIZATION_ERROR', 403, 'Account permissions changed; retry');
  }
  const [session] = await tx
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, ctx.sessionId), eq(sessions.userId, actor.id), eq(sessions.tenantId, ctx.tenantId)))
    .for('share');
  if (!session || session.revokedAt || session.mfaSetupOnly || !(parseUtcTimestampMs(session.expiresAt) > Date.now())) {
    throw new AppError('AUTHENTICATION_ERROR', 401, 'Session is no longer active');
  }
  const [factor] = await tx
    .select({ enabledAt: mfaFactors.enabledAt })
    .from(mfaFactors)
    .where(eq(mfaFactors.userId, actor.id));
  if ((factor?.enabledAt || requiresPrivilegedMfa(actor.role)) && !session.mfaVerifiedAt) {
    throw new AppError('AUTHENTICATION_ERROR', 401, 'MFA verification required');
  }
}

// JSON-only business route adapter. No response leaves before database commit.
export function tenantRoute(handler: Handler, optionsOrAllowPlatform: boolean | TenantRouteOptions = false) {
  const opts: TenantRouteOptions =
    typeof optionsOrAllowPlatform === 'boolean'
      ? { allowPlatform: optionsOrAllowPlatform }
      : optionsOrAllowPlatform;
  const allowPlatform = Boolean(opts.allowPlatform);

  return async (req: Request, res: Response, next: NextFunction) => {
    const ctx = req.securityContext;
    if (allowPlatform && ctx?.isPlatformStaff && !ctx.tenantId) return handler(req, res);
    if (!ctx?.tenantId || !ctx.actorUserId || !ctx.sessionId || ctx.isPlatformStaff || ctx.impersonating || ctx.mfaSetupOnly) {
      return res.status(403).json({ code: 'NO_TENANT_SCOPE', error: 'Verified tenant session required' });
    }
    const tenantLock: TenantLockMode =
      opts.tenantLock ?? (req.method === 'GET' || req.method === 'HEAD' ? 'share' : 'update');
    const originalJson = res.json;
    let body: unknown;
    let captured = false;
    try {
      await withTenantTransaction(ctx.tenantId, ctx.actorUserId, async tx => {
        await verifyTenantAccessInTx(tx, ctx, tenantLock);
        res.json = function (value: unknown) { if (captured) throw new Error('Multiple tenant responses'); captured = true; body = value; return res; } as Response['json'];
        const receipt = await prepareReceipt(req);
        if (receipt?.existing) { res.status(receipt.existing.statusCode).json(receipt.existing.response); return; }
        await handler(req, res);
        if (!captured) throw new Error('Tenant route did not return JSON');
        if (receipt) await saveReceipt(receipt, res.statusCode, body);
      });
      res.json = originalJson;
      return originalJson.call(res, body);
    } catch (error) {
      res.json = originalJson;
      next(error);
    }
  };
}
