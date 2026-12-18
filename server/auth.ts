import express from 'express';
import jwt from 'jsonwebtoken';
import { resolveAccessTokenExpiry, resolveSigningSecret } from './security/authConfig';
import { classifyIdentity, requiresPrivilegedMfa } from './security/identity';
export { hashPassword, verifyPassword } from './security/passwords';
import crypto from 'crypto';
import { UserRole, RolePermission, User, Action } from '../src/types';
import { db } from './db/client';
import { isStrictProductionRuntime } from './security/runtimeEnvironment';
import { users, sessions, mfaFactors } from './db/schema';
import { eq } from 'drizzle-orm';
import { AppError } from './middleware/errorHandler';
import { tenantConfigService, normalizeRoleName } from './services/tenantConfigService';
import { parseUtcTimestampMs } from './security/utcTimestamp';

// Managed AI Studio preview retains its existing ephemeral-secret exception.
export const JWT_SECRET = resolveSigningSecret(process.env.JWT_SECRET, isStrictProductionRuntime());
export const JWT_EXPIRY = resolveAccessTokenExpiry(process.env.JWT_EXPIRY);

// Session & Token Utilities
export function generateOpaqueRefreshToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

// Token Generation
export function signAccessToken(
  user: { id: string; email: string; role: UserRole; tenantId?: string; isPlatformStaff?: boolean },
  sessionId: string
): string {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId,
      sessionId,
      isPlatformStaff: Boolean(user.isPlatformStaff),
      type: 'access',
      jti: crypto.randomUUID()
    },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: JWT_EXPIRY, issuer: 'dialpulse-crm', audience: 'dialpulse-client' }
  );
}

// Centralized RBAC Role Permission Resolver (Tenant-Aware)
export async function getRolePermission(role: string, tenantId?: string): Promise<RolePermission | undefined> {
  return tenantConfigService.getEffectiveRolePermission(role, tenantId);
}

// Centralized Authorization Function (Strict Tenant Isolation + Multi-Tier RBAC)
export async function authorize(
  user: User,
  action: Action,
  targetScope: { tenantId?: string; teamId?: string; ownerId?: string } = {}
): Promise<boolean> {
  const normalizedRole = normalizeRoleName(user.role);
  const perm = await getRolePermission(normalizedRole, user.tenantId);
  if (!perm) {
    return false;
  }

  const actionsList: string[] = (perm.actions as string[]) || [];
  if (!actionsList.includes(action)) {
    return false;
  }

  // 1. PLATFORM Scope
  if (perm.scope === 'PLATFORM' || user.isPlatformStaff) {
    if (['PLATFORM_ADMIN', 'PLATFORM_IMPERSONATE'].includes(action)) {
      return true;
    }
    // Fail closed for non-impersonating platform staff targeting tenant data
    return false;
  }

  // 2. Strict Tenant Boundary Check for Tenant-Scoped Users
  if (!user.tenantId) {
    return false;
  }
  if (targetScope.tenantId && targetScope.tenantId !== user.tenantId) {
    return false;
  }

  // 3. Intra-tenant hierarchical RBAC scope check
  switch (perm.scope) {
    case 'SELF':
      return targetScope.ownerId === user.id;
    case 'TEAM':
      return Boolean(user.teamId && targetScope.teamId && targetScope.teamId === user.teamId);
    case 'ALL_TEAMS':
      return Boolean(targetScope.teamId && user.managesTeamIds?.includes(targetScope.teamId));
    case 'SYSTEM':
    case 'COMPANY':
      return true;
    default:
      return false;
  }
}

// Approval Gating Checker
export async function actionRequiresApproval(user: User, action: Action): Promise<boolean> {
  const normalizedRole = normalizeRoleName(user.role);
  const perm = await getRolePermission(normalizedRole, user.tenantId);
  return Boolean(perm?.requiresApproval?.includes(action));
}

// Express Authentication Middleware
// Strictly verifies access JWT signature, type, persisted session existence, revocation,
// expiration, and session-to-user / session-to-tenant bindings.
export const authenticateToken: express.RequestHandler = async (req, res, next) => {
  const path = req.originalUrl ? req.originalUrl.split('?')[0] : req.path;
  // Public health, login and refresh handlers are registered before this middleware.
  // Never bypass the protected chain based on a request-controlled path.
  const knownPrefixes = [
    '/api/auth', '/api/dashboard', '/api/leads', '/api/calls', '/api/messages', '/api/tickets',
    '/api/users', '/api/settings', '/api/teams', '/api/reports', '/api/compliance',
    '/api/audit-logs', '/api/audit', '/api/crawler-telemetry', '/api/security',
    '/api/platform', '/api/backups', '/api/reset-data', '/api/jobs',
    '/api/features', '/api/health', '/api/transcribe', '/api/loan-products'
  ];
  const isKnownApi = knownPrefixes.some(
    (prefix) => path === prefix || path.startsWith(prefix + '/') || path.startsWith(prefix + '?')
  );
  if (path.startsWith('/api/') && !isKnownApi) {
    return next(new AppError('NOT_FOUND', 404, `Route ${req.method} ${path} not found`));
  }

  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;

  if (!token) {
    return res.status(401).json({
      error: 'Authentication required. No token provided.',
      code: 'UNAUTHORIZED'
    });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET, {
      algorithms: ['HS256'],
      issuer: 'dialpulse-crm',
      audience: 'dialpulse-client',
      maxAge: JWT_EXPIRY
    }) as {
      id?: string;
      email?: string;
      role?: UserRole;
      tenantId?: string;
      sessionId?: string;
      type?: string;
      exp?: number;
    };

    if (decoded.type !== 'access' || typeof decoded.id !== 'string' || !decoded.id || !Number.isFinite(decoded.exp) || !decoded.sessionId || typeof decoded.sessionId !== 'string') {
      return res.status(401).json({
        error: 'Invalid authentication token claims.',
        code: 'INVALID_TOKEN'
      });
    }

    const sessionRecords = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, decoded.sessionId))
      .limit(1);

    const session = sessionRecords[0];
    if (!session) {
      return res.status(401).json({
        error: 'Session is invalid or no longer active.',
        code: 'INVALID_SESSION'
      });
    }

    if (session.revokedAt) {
      return res.status(401).json({
        error: 'Session token has been revoked.',
        code: 'TOKEN_REVOKED'
      });
    }

    const sessionExpiry = parseUtcTimestampMs(session.expiresAt);
    if (!Number.isFinite(sessionExpiry) || sessionExpiry <= Date.now()) {
      return res.status(401).json({
        error: 'Session has expired. Please log in again.',
        code: 'SESSION_EXPIRED'
      });
    }

    if (session.userId !== decoded.id) {
      return res.status(401).json({
        error: 'Session user binding mismatch.',
        code: 'INVALID_SESSION'
      });
    }

    const usersData = await db.select().from(users).where(eq(users.id, decoded.id)).limit(1);
    const user = usersData[0] as unknown as User;

    if (!user) {
      return res.status(401).json({
        error: 'User account not found or deactivated.',
        code: 'USER_NOT_FOUND'
      });
    }

    const identity = classifyIdentity(user);
    if (identity === 'invalid') {
      return res.status(401).json({ error: 'Account identity configuration is invalid', code: 'INVALID_IDENTITY' });
    }
    const isPlatformStaff = identity === 'platform';

    if ((session.tenantId ?? null) !== (user.tenantId ?? null)) {
      return res.status(401).json({
        error: 'Session tenant binding mismatch.',
        code: 'INVALID_SESSION'
      });
    }

    const [factor] = await db.select({ enabledAt: mfaFactors.enabledAt }).from(mfaFactors).where(eq(mfaFactors.userId, user.id));
    if (session.mfaSetupOnly) {
      // Explicit method/path pairs only; never trust role claims to bypass setup.
      const allowed = new Set(['GET /api/auth/mfa/status', 'POST /api/auth/mfa/start', 'POST /api/auth/mfa/confirm', 'POST /api/auth/logout']);
      if (!allowed.has(req.method + ' ' + path)) return res.status(403).json({ code: 'MFA_SETUP_REQUIRED', error: 'Complete authenticator setup before using CRM' });
    } else if ((factor?.enabledAt || requiresPrivilegedMfa(user.role)) && !session.mfaVerifiedAt) {
      return res.status(401).json({ code: 'MFA_REQUIRED', error: 'Reauthenticate using your authenticator' });
    }

    req.user = {
      ...user,
      token
    };

    if (req.securityContext) {
      req.securityContext.sessionId = session.id;
      req.securityContext.mfaSetupOnly = session.mfaSetupOnly;
      req.securityContext.actorUserId = user.id;
      req.securityContext.actorRole = user.role;
      req.securityContext.actorTenantId = user.tenantId;
      req.securityContext.actorTeamId = user.teamId;
      req.securityContext.actorManagesTeamIds = user.managesTeamIds;
      req.securityContext.isPlatformStaff = isPlatformStaff;
    }

    next();
  } catch (err: any) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        error: 'Session token has expired. Please log in again.',
        code: 'TOKEN_EXPIRED'
      });
    }
    return res.status(401).json({
      error: 'Invalid authentication token.',
      code: 'INVALID_TOKEN'
    });
  }
};

/**
 * Protects Prometheus /metrics endpoints in every runtime; no anonymous development exception.
 * Accepts either a matching Bearer METRICS_AUTH_TOKEN or an authenticated platform staff JWT.
 */
async function verifyMetricsPlatformAccess(bearer: string): Promise<boolean> {
  try {
    const decoded = jwt.verify(bearer, JWT_SECRET, {
      algorithms: ['HS256'], issuer: 'dialpulse-crm', audience: 'dialpulse-client', maxAge: JWT_EXPIRY
    }) as { id?: string; sessionId?: string; type?: string; exp?: number };
    if (decoded.type !== 'access' || typeof decoded.id !== 'string' || typeof decoded.sessionId !== 'string' || !Number.isFinite(decoded.exp)) return false;
    const [sess] = await db.select().from(sessions).where(eq(sessions.id, decoded.sessionId)).limit(1);
    const sessionExpiry = sess ? parseUtcTimestampMs(sess.expiresAt) : NaN;
    if (!sess || sess.revokedAt || !Number.isFinite(sessionExpiry) || sessionExpiry <= Date.now() || sess.userId !== decoded.id || sess.mfaSetupOnly) return false;
    const [user] = await db.select().from(users).where(eq(users.id, sess.userId)).limit(1);
    if (!user || classifyIdentity(user) !== 'platform' || sess.tenantId !== user.tenantId) return false;
    const [factor] = await db.select({ enabledAt: mfaFactors.enabledAt }).from(mfaFactors).where(eq(mfaFactors.userId, user.id));
    return Boolean((!factor?.enabledAt && !requiresPrivilegedMfa(user.role)) || sess.mfaVerifiedAt);
  } catch { return false; }
}

function verifyMetricsScrapeToken(bearer: string, configuredToken: string | undefined): boolean {
  if (!configuredToken) return false;
  // Fixed-length digest comparison avoids length-dependent secret comparison.
  const supplied = crypto.createHash('sha256').update(bearer).digest();
  const expected = crypto.createHash('sha256').update(configuredToken).digest();
  return crypto.timingSafeEqual(supplied, expected);
}

export const requireMetricsAuth: express.RequestHandler = async (req, res, next) => {
  const configuredToken = process.env.METRICS_AUTH_TOKEN?.trim();
  const authHeader = req.headers.authorization;
  const bearer = typeof authHeader === 'string' && authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const deny = () => res.status(401).json({
    error: 'Authentication required to access metrics endpoint.', code: 'UNAUTHORIZED'
  });
  if (!bearer || bearer.length > 8192) return deny();
  // Both credential mechanisms verify the bounded input independently.
  // No request-dependent short circuit skips a credential verification.
  const scrapeAllowed = verifyMetricsScrapeToken(bearer, configuredToken);
  const staffAllowed = await verifyMetricsPlatformAccess(bearer);
  if (scrapeAllowed || staffAllowed) return next();
  return deny();
};
