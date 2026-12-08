import { Request, Response, NextFunction, RequestHandler } from 'express';
import { ImpersonationSession, SecurityContext } from '../src/types';
import { db as pgDb } from './db/client';
import { impersonationSessions, tenants } from './db/schema';
import { eq, and, gt } from 'drizzle-orm';

declare global {
  namespace Express {
    interface Request {
      tenantId?: string;
      isPlatformStaff?: boolean;
      impersonationSession?: ImpersonationSession;
      securityContext?: SecurityContext;
    }
  }
}

/**
 * Centralized Tenant Scoping Middleware
 *
 * CRITICAL SECURITY INVARIANT:
 * Derives tenantId exclusively from the authenticated user's verified session record,
 * NEVER from any client-supplied body, query parameter, or header.
 *
 * For platform staff with an active impersonation session, tenantId is set to the
 * target tenant being actively impersonated with full audit trail logging.
 */
export const enforceTenantScope: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
  const path = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;
  if (
    path === '/api/health' ||
    path === '/api/auth/login' ||
    path === '/api/auth/refresh' ||
    path === '/robots.txt'
  ) {
    return next();
  }

  if (!req.user || !req.securityContext) {
    return next();
  }

  const user = req.user;
  const isPlatformStaff = req.securityContext.isPlatformStaff;

  if (isPlatformStaff) {
    const activeSessions = await pgDb.select().from(impersonationSessions)
      .where(
        and(
          eq(impersonationSessions.platformUserId, user.id),
          eq(impersonationSessions.active, true),
          gt(impersonationSessions.expiresAt, new Date().toISOString())
        )
      )
      .limit(1);

    const activeSession = activeSessions[0];

    if (activeSession) {
      req.securityContext.tenantId = activeSession.targetTenantId;
      req.securityContext.impersonating = true;
      req.securityContext.impersonationSessionId = activeSession.id;
      req.securityContext.actingAsUserId = activeSession.targetUserId;

      req.tenantId = activeSession.targetTenantId;
      req.impersonationSession = activeSession;
    } else {
      req.securityContext.tenantId = undefined;
      req.tenantId = undefined;
    }
  } else {
    if (!user.tenantId) {
      return res.status(403).json({
        error: 'Access denied: User is not associated with a tenant.',
        code: 'NO_TENANT_SCOPE'
      });
    }

    req.securityContext.tenantId = user.tenantId;
    req.tenantId = user.tenantId;
  }

  req.isPlatformStaff = isPlatformStaff;
  next();
};

/**
 * Helper to filter collections strictly by resolved tenant scope (never falls back to default tenant)
 */
export function scopeToTenant<T extends { tenantId?: string }>(
  items: T[],
  req: Request
): T[] {
  if (!req.tenantId) {
    return [];
  }
  return items.filter((item) => item.tenantId === req.tenantId);
}

/**
 * Middleware to reject requests if target tenant does not exist, is suspended, or is inactive
 */
export const verifyTenantActive: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
  if (req.isPlatformStaff && !req.tenantId) {
    return next();
  }

  const tenantId = req.tenantId;
  if (!tenantId) {
    return next();
  }

  const dbResult = await pgDb.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  const tenant = dbResult[0];

  if (!tenant) {
    return res.status(403).json({
      error: 'Access denied: Tenant organization not found.',
      code: 'TENANT_NOT_FOUND'
    });
  }

  if (tenant.status === 'suspended') {
    if (req.isPlatformStaff && req.securityContext?.impersonating && req.method === 'GET') {
      return next();
    }

    return res.status(403).json({
      error: `Access Suspended: The tenant organization "${tenant.name}" has been suspended.`,
      code: 'TENANT_SUSPENDED',
      suspensionReason: tenant.suspensionReason || 'Account compliance review required.',
      suspendedAt: tenant.suspendedAt
    });
  }

  if (tenant.status !== 'active' && tenant.status !== 'trial') {
    if (req.isPlatformStaff && req.securityContext?.impersonating && req.method === 'GET') {
      return next();
    }

    return res.status(403).json({
      error: `Access Denied: Tenant organization "${tenant.name}" is currently ${tenant.status}.`,
      code: 'TENANT_INACTIVE'
    });
  }

  next();
};
