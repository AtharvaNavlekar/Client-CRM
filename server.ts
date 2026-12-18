import { normalizeImportedLead } from './src/utils/leadImport';
import {
  ALLOWED_DASHBOARD_PERIODS,
  computeDashboardSummary,
  DashboardPeriodId,
  resolveDashboardPeriod
} from './src/utils/dashboardMetrics';
import { bulkLeadUpdateError } from './server/jobs/types';
import {
  validateApiEnvelope,
  validateCompliancePatch,
  validateLeadComplianceFields,
  validateLeadOptionalFields,
  validateAudioPayload,
  isBoundedNumber,
  isLeadRevisionTimestamp,
  assertAllowedKeys,
  assertNoQueryParams,
  assertEmptyBody,
  validateBoundedText,
  validateCallCreatePayload,
  validateMessageCreatePayload,
  validateSimulateReplyPayload,
  validateTranscribePayload,
  validateTicketCreatePayload,
  validateTicketReplyPayload,
  validateTicketUpdatePayload,
  validateLoginPayload,
  validateRefreshPayload,
  validateMfaStartPayload,
  validateMfaVerifyPayload,
  validateSwitchUserPayload,
  validateComplianceCheckQuery,
  validateUserCreatePayload,
  validateSettingsFieldsPayload,
  validateSettingsRolesPayload,
  validateSettingsPipelinePayload,
  validateFeatureCheckQuery,
  validateTenantSuspendPayload,
  validateClientSecurityEventPayload,
  parsePaginationParams
} from './server/security/requestValidation';
import { validateEnvironmentIsolation } from './server/security/environmentIsolation';
import {
  buildRefreshCookieOptions,
  isAiStudioPreview,
  isStrictProductionRuntime,
  resolveServerPort
} from './server/security/runtimeEnvironment';
import { browserPolicy } from './server/security/browserPolicy';
import { mountProductionUi } from './server/routes/productionUi';
import { evaluateCompliance } from './server/compliance';
import { generateOpaqueRefreshToken, hashToken } from './server/auth';
import { rotateRefreshSession, revokeSessionFamily } from './server/services/sessionService';
import { createAuthCsrfGuard } from './server/middleware/authCsrf';
import { classifyIdentity, allowDemoUserSwitch } from './server/security/identity';
import {
  resolveEffectiveAccessProfile,
  applyLeadFieldPermissions,
  applyCallFieldPermissions,
  applyMessageFieldPermissions,
} from './server/security/rbacMatrix';
import { consumeAuthenticationFactor, isMfaEnabled, startMfa, confirmMfa, stepUpMfa, requireFreshMfa, regenerateRecoveryCodes } from './server/services/mfaService';
import { mfaKey } from './server/security/totp';
import { formatUtcIsoString, parseUtcTimestampMs } from './server/security/utcTimestamp';
import { db, closeDatabaseConnections, withTenantTransaction } from './server/db/client';
import { tenantRoute, verifyTenantAccessInTx } from './server/middleware/tenantTransaction';
import { auditService } from './server/services/auditService';
import { AuditEvents, AuditOutcomes } from './server/constants/auditEvents';
import { sessions, impersonationSessions } from './server/db/schema';
import { eq, sql, and, asc, desc, or, ilike, inArray, isNull, gte, lte } from 'drizzle-orm';
import * as schema from './server/db/schema';
import express from 'express';
import 'express-async-errors';
import { can, getScope, canBulkUpdateLeads, canImportLeads, canManageAssignee, canDelegateTenantRole, canEditTenantRolePolicy } from './server/policy';
import {
  tenantConfigService,
  validateLeadCustomFieldValues,
  normalizeRoleName
} from './server/services/tenantConfigService';
import { leadRepository } from './server/repositories/lead.repository';
import { createServer as createHttpServer } from 'node:http';
import path from 'path';
import crypto from 'crypto';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import { redisService } from './server/infrastructure/redis';
import {
  createRateLimiters,
  CreateRateLimitersOptions,
  getTrustedClientIp,
  loadRateLimitConfig
} from './server/middleware/rateLimits';
import jwt from 'jsonwebtoken';
import { isBcryptPasswordInput, hashPasswordAsync, verifyLoginPassword } from './server/security/passwords';
import { initializeDatabase } from './server/db/init';
import { aiService, AIService } from './server/services/ai/aiService';
import { aiConfig } from './server/services/ai/aiConfig';
import {
  calculateReports,
  sanitizeUser,
  getComplianceRules,
  DEFAULT_FREQUENCY_RULES
} from './server/db';
import {
  checkCompliance,
  validateLeadCommunicationCompliance,
  isQuietHours,
  ComplianceCheckResult
} from './server/compliance';
import { complianceService } from './server/services/complianceService';
import { compliancePolicyRepository } from './server/repositories/compliancePolicyRepository';
import { healthRouter } from './server/routes/health';
import { loanProductHandlers } from './server/routes/loanProducts';
import { financialProfilingHandlers } from './server/routes/financialProfiling';
import { metricsRegistry } from './server/infrastructure/metrics';
import {
  authenticateToken,
  actionRequiresApproval,
  getRolePermission,
  requireMetricsAuth,
  JWT_SECRET,
  JWT_EXPIRY,
  hashPassword,
  verifyPassword,
  signAccessToken,
  } from './server/auth';
import {
  Lead,
  Call,
  Message,
  Ticket,
  User,
  UserRole,
  RolePermission,
  ContactFrequencyRules,
  Team
} from './src/types';

import {
  AI_CRAWLER_USER_AGENTS,
  isAiCrawler,
  logBlockedCrawlerAttempt,
  getRecentCrawlerBlocks,
  generateRobotsTxtContent,
  getAiCrawlerBlockHtml
} from './server/crawlerAgents';
import { enforceTenantScope, verifyTenantActive, scopeToTenant } from './server/tenantMiddleware';
import { enqueueJob } from './server/jobs/queue';
import { jobRepository } from './server/repositories/jobRepository';
import { logger } from './server/infrastructure/logger';
import { telemetryMiddleware } from './server/middleware/telemetry';
import { globalErrorHandler, AppError } from './server/middleware/errorHandler';


// Middleware to prevent platform staff from accessing raw data without an impersonation session

async function adapterLogAudit(req: express.Request, action: string, details: string, user: any, ip: string, meta: any = {}) {
  let eventType: any = AuditEvents.UNKNOWN_EVENT;
  let outcome: any = AuditOutcomes.SUCCESS;
  
  if (action === 'ACCESS_DENIED') {
    outcome = AuditOutcomes.DENIED;
    if (meta.actionType === 'VIEW') eventType = AuditEvents.AUTHZ_DENIED;
    else if (meta.actionType === 'MANAGE_USERS') eventType = AuditEvents.AUTHZ_DENIED;
    else if (meta.actionType === 'EXPORT') eventType = AuditEvents.DATA_EXPORT_DENIED;
    else if (meta.actionType === 'MANAGE_POLICY') eventType = AuditEvents.AUTHZ_DENIED;
    else eventType = AuditEvents.AUTHZ_DENIED;
  } else if (action === 'USER_LOGIN') {
    eventType = AuditEvents.AUTH_LOGIN_SUCCESS;
  } else if (action === 'USER_LOGOUT') {
    eventType = AuditEvents.AUTH_LOGOUT;
  } else if (action === 'SECURITY_ALERT') {
    eventType = AuditEvents.SECURITY_ALERT_CREATED;
  } else if (action === 'USER_INVITED') {
    eventType = AuditEvents.USER_CREATED;
  } else if (action === 'DATA_EXPORT' || action === 'DATA_EXPORT_REQUESTED') {
    eventType = AuditEvents.DATA_EXPORT_REQUESTED;
  } else if (action === 'DATA_EXPORT_ELIGIBILITY_CHECKED') {
    eventType = AuditEvents.DATA_EXPORT_ELIGIBILITY_CHECKED;
  } else if (action === 'LEAD_CREATED') {
    eventType = AuditEvents.LEAD_CREATED;
  } else if (action === 'LEAD_REASSIGNED') {
    eventType = AuditEvents.LEAD_REASSIGNED;
  } else if (action === 'LEAD_STAGE_CHANGED') {
    eventType = AuditEvents.LEAD_STAGE_CHANGED;
  } else if (action === 'LEAD_UPDATED') {
    eventType = AuditEvents.LEAD_UPDATED;
  } else if (action === 'LEAD_DELETED') {
    eventType = AuditEvents.LEAD_DELETED;
  } else if (action === 'CSV_BULK_IMPORT') {
    eventType = AuditEvents.CSV_BULK_IMPORT;
  } else if (action === 'CSV_BULK_IMPORT_QUEUED') {
    eventType = AuditEvents.CSV_BULK_IMPORT_QUEUED;
  } else if (action === 'BULK_LEAD_UPDATE') {
    eventType = AuditEvents.BULK_LEAD_UPDATE;
  } else if (action === 'BULK_LEAD_UPDATE_QUEUED') {
    eventType = AuditEvents.BULK_LEAD_UPDATE_QUEUED;
  } else if (action === 'COMPLIANCE_VIOLATION') {
    eventType = AuditEvents.COMPLIANCE_VIOLATION;
  } else if (action === 'CALL_LOGGED') {
    eventType = AuditEvents.CALL_CREATED;
  } else if (action === 'WHATSAPP_MESSAGE_QUEUED' || action === 'WHATSAPP_INBOUND') {
    eventType = AuditEvents.MESSAGE_CREATED;
  } else if (action === 'COMPLIANCE_RULES_UPDATED') {
    eventType = AuditEvents.COMPLIANCE_POLICY_UPDATED;
  } else if (action === 'TICKET_CREATED') {
    eventType = AuditEvents.TICKET_CREATED;
  } else if (action === 'TICKET_REPLY' || action === 'TICKET_UPDATED') {
    eventType = AuditEvents.TICKET_UPDATED;
  } else if (action === 'CUSTOM_FIELDS_UPDATED') {
    eventType = AuditEvents.CUSTOM_FIELDS_UPDATED;
  } else if (action === 'ROLE_PERMISSIONS_UPDATED') {
    eventType = AuditEvents.ROLE_PERMISSIONS_UPDATED;
  } else if (action === 'PIPELINE_CONFIG_UPDATED') {
    eventType = AuditEvents.PIPELINE_CONFIG_UPDATED;
  } else if (action === 'AUTO_ASSIGNMENT_TOGGLED') {
    eventType = AuditEvents.AUTO_ASSIGNMENT_TOGGLED;
  } else if (action === 'AUDIO_TRANSCRIBED') {
    eventType = AuditEvents.AUDIO_TRANSCRIBED;
  } else if (action === 'TENANT_SUSPENDED') {
    eventType = AuditEvents.TENANT_SUSPENDED;
  } else if (action === 'TENANT_REACTIVATED') {
    eventType = AuditEvents.TENANT_REACTIVATED;
  } else if (action === 'IMPERSONATION_STARTED') {
    eventType = AuditEvents.IMPERSONATION_STARTED;
  } else if (action === 'IMPERSONATION_ENDED') {
    eventType = AuditEvents.IMPERSONATION_ENDED;
  } else if (action === 'INVOICE_PAID') {
    eventType = AuditEvents.INVOICE_PAID;
  } else if (action === 'FEATURE_FLAG_UPDATED') {
    eventType = AuditEvents.FEATURE_FLAG_UPDATED;
  } else {
    eventType = (AuditEvents as any)[action] || AuditEvents.UNKNOWN_EVENT;
  }

  const secCtx = req.securityContext || {
    requestId: 'unknown',
    ipAddress: ip,
    actorUserId: user?.id || 'system',
    actorRole: user?.role || 'system',
    isPlatformStaff: false,
    impersonating: false
  };

  await auditService.logNormal({
    eventType,
    outcome,
    securityContext: secCtx,
    action: action,
    reason: details,
    metadata: meta
  });
}


const enforceImpersonationForRawData = async (req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (req.isPlatformStaff && !req.impersonationSession) {
    await adapterLogAudit(req, 'ACCESS_DENIED', `Denied raw data access to ${req.user!.name || req.user!.id} (No active impersonation session)`, req.user, req.ip || '127.0.0.1', { actionType: 'VIEW' });
    return res.status(403).json({
      error: 'Platform staff must have an active impersonation session to view or modify raw tenant data.',
      code: 'IMPERSONATION_REQUIRED'
    });
  }
  next();
};

// ============================================================================
// GEMINI API & SECRETS CONFIGURATION NOTICE (Priority 6)
// Server-side only. Never import this into any file under `src/` or reference it
// via `import.meta.env.VITE_*` — verify by grepping the built `dist/` output for
// the key value after every production build.
// ============================================================================
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

// Express user type augmentation
declare global {
  namespace Express {
    interface Request {
      user?: User & {
        token?: string;
      };
    }
  }
}

// Input Validation Helpers
const validateEmail = (email: any): boolean => {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length < 3 || trimmed.length > 100) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
};

const validatePhone = (phone: any): boolean => {
  if (typeof phone !== 'string') return false;
  const trimmed = phone.trim();
  if (trimmed.length < 8 || trimmed.length > 25) return false;
  // Reject null bytes or script tags
  if (phone.includes('\0') || /<script/i.test(phone)) return false;
  return /^[\d\s+\-()]{8,25}$/.test(trimmed);
};

const validateText = (text: any, minLen = 1, maxLen = 2000): boolean => {
  if (typeof text !== 'string') return false;
  if (text.includes('\0')) return false;
  const trimmed = text.trim();
  return trimmed.length >= minLen && trimmed.length <= maxLen;
};

// CSV / Formula Injection Sanitizer (CWE-1236)
const sanitizeFormula = (val: any): string => {
  if (typeof val !== 'string') return val;
  const trimmed = val.trim();
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'` + trimmed;
  }
  return trimmed;
};

const normalizeLeadForResponse = <T extends Record<string, any>>(lead: T): T => {
  const normalized = normalizeImportedLead(lead as any) as Record<string, any>;
  return {
    ...normalized,
    ...(normalized.createdDate !== undefined ? { createdDate: formatUtcIsoString(normalized.createdDate) ?? normalized.createdDate } : {}),
    ...(normalized.lastContactDate !== undefined ? { lastContactDate: formatUtcIsoString(normalized.lastContactDate) } : {}),
    ...(normalized.callbackReminder !== undefined ? { callbackReminder: formatUtcIsoString(normalized.callbackReminder) } : {}),
    ...(normalized.updatedAt !== undefined ? { updatedAt: formatUtcIsoString(normalized.updatedAt) } : {}),
  } as T;
};

const normalizeCallForResponse = <T extends Record<string, any>>(call: T): T => ({
  ...call,
  ...(call.timestamp !== undefined ? { timestamp: formatUtcIsoString(call.timestamp) ?? call.timestamp } : {}),
});


// Export app for testing
export const app = express();

export interface ConfigureAppOptions {
  skipDatabaseInit?: boolean;
  rateLimiterOptions?: CreateRateLimitersOptions;
  aiService?: AIService;
}

export async function configureApp(
  targetApp: express.Express = app,
  options: ConfigureAppOptions = {}
) {
  // H03: Fail-closed preview/staging/dev vs production environment isolation check
  const envReport = validateEnvironmentIsolation(process.env);
  logger.info('[INIT] Runtime environment classified', {
    environment: envReport.environment,
    strictProduction: envReport.strictProduction,
    managedPreview: envReport.managedPreview
  });

  const rlConfig = options.rateLimiterOptions?.config ?? loadRateLimitConfig();

  // Trust proxy strictly validated (never permissive 'true')
  targetApp.set('trust proxy', rlConfig.trustProxy);

  if (!options.skipDatabaseInit) {
    // Initialize Database: Apply migrations and idempotent dev provisioning
    await initializeDatabase();
  }

  const getClientIp = (req: express.Request) => getTrustedClientIp(req);

  // 0. Initialize Canonical Security Context
  targetApp.use((req, res, next) => {
    req.securityContext = {
      requestId: crypto.randomUUID(),
      ipAddress: getClientIp(req),
      userAgent: req.get('user-agent'),
      actorUserId: '', // Populated by authenticateToken
      actorRole: '',   // Populated by authenticateToken
      isPlatformStaff: false,
      impersonating: false
    };
    next();
  });

  // Strict production CSP & DENY framing; verified AI Studio preview (ais-dev-/ais-pre-)
  // permits embedding only by exact trusted AI Studio parent origins via frame-ancestors.
  const browser = browserPolicy();
  const REMEMBERED_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const EPHEMERAL_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
  const refreshCookieOptions = (req: express.Request, maxAgeMs?: number): express.CookieOptions =>
    buildRefreshCookieOptions({
      reqSecure: req.secure,
      host: req.get('host'),
      forwardedHost: req.get('x-forwarded-host'),
      maxAgeMs
    });
  targetApp.disable('x-powered-by');
  targetApp.set('query parser', 'simple');
  targetApp.use(
    helmet({
      contentSecurityPolicy: { directives: browser.directives },
      crossOriginEmbedderPolicy: false,
      frameguard: { action: 'deny' }
    })
  );
  // The default remains DENY. The verified AI Studio runtime requires an
  // explicit CSP ancestor allowlist in place of conflicting X-Frame-Options.
  // No request header or query parameter selects this exception.
  targetApp.use((_req, res, next) => {
    if (browser.allowPreviewFraming) res.removeHeader('X-Frame-Options');
    res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), payment=(), usb=(), microphone=(self)');
    next();
  });
  targetApp.use(cors({
    origin: (origin, callback) => callback(null, !origin || browser.allowsOrigin(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Idempotency-Key', 'X-Idempotency-Key'],
    exposedHeaders: ['Content-Disposition', 'RateLimit', 'RateLimit-Policy', 'Retry-After', 'X-Total-Count', 'X-Limit', 'X-Offset', 'X-Has-More']
  }));

  // Protect unauthenticated and public requests before parsing, I/O or auth.
  // 2. Initialize Distributed Rate Limiting Suite (waits for Redis readiness if configured)
  const rateLimiters = await createRateLimiters({
    config: rlConfig,
    ...(options.rateLimiterOptions || {})
  });
  logger.info('[INIT] Rate limiting initialized', {
    storeType: rateLimiters.activeStoreType,
    requireRedis: rlConfig.requireRedis
  });
  targetApp.use(rateLimit(rateLimiters.ingressIpOptions));

  // --------------------------------------------------------------------------
  // AI CRAWLER & SCRAPING AGENT BLOCKING MIDDLEWARE (Feature 2)
  // --------------------------------------------------------------------------
  targetApp.use((req, res, next) => {
    if (req.path === '/robots.txt') {
      return next();
    }

    const ua = (req.headers['user-agent'] as string) || '';
    const crawlerCheck = isAiCrawler(ua);

    if (crawlerCheck.isCrawler) {
      logBlockedCrawlerAttempt({
        userAgent: ua,
        path: req.originalUrl || req.path,
        ip: getClientIp(req),
        matchedAgent: crawlerCheck.matchedAgent
      });

      return res
        .status(403)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(getAiCrawlerBlockHtml());
    }

    next();
  });

  targetApp.get('/robots.txt', async (req, res) => {
    res.type('text/plain').send(generateRobotsTxtContent());
  });

  const publicDir = path.join(process.cwd(), 'public');
  targetApp.use(express.static(publicDir));
  targetApp.get('/favicon.ico', (req, res) => {
    res.sendFile(path.join(publicDir, 'favicon.ico'));
  });
  targetApp.get('/favicon.svg', (req, res) => {
    res.sendFile(path.join(publicDir, 'favicon.svg'));
  });

  // Reject cross-origin auth mutations before parsing bodies or touching sessions.
  targetApp.use('/api/auth', createAuthCsrfGuard());
  targetApp.use(express.json({ limit: '5mb' }));

  targetApp.use('/api', validateApiEnvelope);

  // Mount Health & Metrics early (bypass typical middlewares)
  targetApp.use('/health', healthRouter);
  targetApp.get('/metrics', requireMetricsAuth, (req, res) => {
    res.set('Content-Type', 'text/plain; version=0.0.4');
    res.send(metricsRegistry.metrics());
  });

  // 1. Observability & Telemetry
  targetApp.use(telemetryMiddleware);


function parseCookies(cookieHeader?: string): Record<string, string> {
  const forbiddenCookieKeys = new Set(['__proto__', 'constructor', 'prototype']);
  const entries = new Map<string, string>();
  if (!cookieHeader) return Object.create(null);
  cookieHeader.split(';').forEach(cookie => {
    const parts = cookie.split('=');
    const key = parts.shift()!.trim();
    if (!key || forbiddenCookieKeys.has(key)) return;
    try { entries.set(key, decodeURI(parts.join('='))); } catch { /* Ignore malformed cookie values. */ }
  });
  return Object.fromEntries(entries);
}

  // 3. Auth Routes
  targetApp.use('/api/auth', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  targetApp.post(
    '/api/auth/login',
    rateLimiters.loginIpRequest,
    rateLimiters.loginIpFailed,
    rateLimiters.loginAccountFailed,
    async (req, res) => {
    const requestId = req.securityContext?.requestId || crypto.randomUUID();
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { email, password, mfaCode, rememberMe } = validateLoginPayload(req.body);
    if (!email || !isBcryptPasswordInput(password)) return res.status(400).json({ error: 'Invalid email or password format' });
    if (!validateEmail(email)) return res.status(400).json({ error: 'Invalid email address format' });

    const normalizedEmail = String(email).trim().toLowerCase();

    let user;
    try {
      const usersData = await db.select().from(schema.users).where(eq(schema.users.email, normalizedEmail)).limit(1);
      user = usersData[0];
    } catch (dbErr: any) {
      console.error(`[AUTH_LOGIN_DB_ERROR] requestId=${requestId} code=${dbErr?.code || 'UNKNOWN'}`, dbErr?.message || dbErr);
      return res.status(503).json({
        error: 'Authentication service temporarily unavailable. Please try again shortly.',
        code: 'DATABASE_UNAVAILABLE',
        requestId
      });
    }

    const isMatch = await verifyLoginPassword(password, user?.passwordHash);
    if (!user || !isMatch) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    // Verify tenant exists and is active/trial (unless global platform staff)
    const identity = classifyIdentity(user);
    if (identity === 'invalid') {
      return res.status(403).json({ error: 'Account identity configuration is invalid', code: 'INVALID_IDENTITY' });
    }
    const isPlatformUser = identity === 'platform';
    if (!isPlatformUser) {
      if (!user.tenantId) {
        return res.status(403).json({
          error: 'Access denied: User is not associated with a tenant.',
          code: 'NO_TENANT_SCOPE'
        });
      }
      try {
        const tenantData = await db.select().from(schema.tenants).where(eq(schema.tenants.id, user.tenantId)).limit(1);
        const tenant = tenantData[0];
        if (!tenant) {
          return res.status(403).json({
            error: 'Access denied: Tenant organization not found.',
            code: 'TENANT_NOT_FOUND'
          });
        }
        if (tenant.status === 'suspended') {
          return res.status(403).json({
            error: `Access Suspended: The tenant organization "${tenant.name}" has been suspended.`,
            code: 'TENANT_SUSPENDED',
            suspensionReason: tenant.suspensionReason || 'Account compliance review required.',
            suspendedAt: tenant.suspendedAt
          });
        }
        if (tenant.status !== 'active' && tenant.status !== 'trial') {
          return res.status(403).json({
            error: `Access Denied: Tenant organization "${tenant.name}" is currently ${tenant.status}.`,
            code: 'TENANT_INACTIVE'
          });
        }
      } catch (tenantErr: any) {
        console.error(`[AUTH_TENANT_CHECK_ERROR] requestId=${requestId}`, tenantErr?.message || tenantErr);
        return res.status(503).json({
          error: 'Authentication service temporarily unavailable. Please try again shortly.',
          code: 'DATABASE_UNAVAILABLE',
          requestId
        });
      }
    }

    const tokenFamilyId = crypto.randomUUID();
    const rawRefreshToken = generateOpaqueRefreshToken();
    const refreshTokenHash = hashToken(rawRefreshToken);
    const sessionId = crypto.randomUUID();

    const now = new Date();
    // Only explicit consent creates a persistent refresh cookie.
    const rememberSession = rememberMe === true;
    const sessionTtlMs = rememberSession ? REMEMBERED_SESSION_TTL_MS : EPHEMERAL_SESSION_TTL_MS;
    const expiresAt = new Date(now.getTime() + sessionTtlMs);

    let setupOnly = false;
    try {
      const created = await db.transaction(async tx => {
        const [locked] = await tx.select().from(schema.users).where(eq(schema.users.id, user.id)).for('update');
        if (!locked || locked.passwordHash !== user.passwordHash || locked.role !== user.role || locked.tenantId !== user.tenantId || locked.isPlatformStaff !== user.isPlatformStaff) return { ok: false as const, code: 'REAUTH_REQUIRED' };
        const factor = await consumeAuthenticationFactor(tx, locked, mfaCode);
        if (!factor.ok) return factor;
        await tx.insert(sessions).values({
        mfaVerifiedAt: factor.verifiedAt,
        mfaSetupOnly: Boolean(factor.setupOnly),
        rememberSession: !factor.setupOnly && rememberSession,
        id: sessionId,
        userId: user.id,
        tenantId: user.tenantId,
        tokenFamilyId,
        refreshTokenHash,
        createdAt: now.toISOString(),
        expiresAt: factor.setupOnly ? new Date(now.getTime() + 10 * 60 * 1000).toISOString() : expiresAt.toISOString(),
        lastUsedAt: now.toISOString(),
        createdIp: getClientIp(req),
        lastUsedIp: getClientIp(req),
        createdUserAgent: req.headers['user-agent']?.substring(0, 255),
        lastUsedUserAgent: req.headers['user-agent']?.substring(0, 255),
        });
        return { ok: true as const, setupOnly: Boolean(factor.setupOnly) };
      });
      if (created.ok === false) {
        return res.status(created.code === 'MFA_UNAVAILABLE' ? 503 : 401).json({ code: created.code, error: 'Authentication requires valid credentials and a fresh authenticator code when enrolled' });
      }
      setupOnly = created.setupOnly;
    } catch (sessErr: any) {
      console.error(`[AUTH_SESSION_INSERT_ERROR] requestId=${requestId}`, sessErr?.message || sessErr);
      return res.status(503).json({
        error: 'Authentication service temporarily unavailable. Please try again shortly.',
        code: 'DATABASE_UNAVAILABLE',
        requestId
      });
    }

    const token = signAccessToken({ id: user.id, email: user.email, role: user.role as any, tenantId: user.tenantId, isPlatformStaff: user.isPlatformStaff }, sessionId);

    await adapterLogAudit(req, 'USER_LOGIN', `${user.name} logged into DialPulse CRM`, { id: user.id, name: user.name, role: user.role }, getClientIp(req));
    
    if (setupOnly) res.clearCookie('refreshToken', refreshCookieOptions(req));
    else res.cookie('refreshToken', rawRefreshToken, refreshCookieOptions(req, rememberSession ? sessionTtlMs : undefined));

    let rolePermission = null;
    let hasTenantOverride = false;
    try {
      rolePermission = (await tenantConfigService.getEffectiveRolePermission(user.role, user.tenantId || undefined)) || null;
      hasTenantOverride = await tenantConfigService.hasTenantRoleOverrides(user.tenantId || undefined);
    } catch (permErr: any) {
      console.warn(`[AUTH_ROLE_PERMS_WARN] requestId=${requestId}`, permErr?.message);
    }

    const loginSecCtx = {
      actorUserId: user.id,
      actorRole: user.role,
      tenantId: user.tenantId || undefined,
      actorTeamId: user.teamId || undefined,
      actorManagesTeamIds: (user.managesTeamIds as string[] | undefined) || undefined,
      actingAsUserId: user.id,
      sessionId,
      mfaSetupOnly: setupOnly,
      impersonating: false,
      isPlatformStaff: Boolean(user.isPlatformStaff)
    };
    const effectiveAccess = setupOnly
      ? null
      : resolveEffectiveAccessProfile(loginSecCtx, rolePermission, { hasTenantOverride });

    res.json({ 
      user: sanitizeUser(user as any), 
      token, 
      expiresIn: JWT_EXPIRY,
      securityContext: loginSecCtx,
      permissions: setupOnly ? null : rolePermission,
      effectiveAccess
    });
  });

  targetApp.post('/api/auth/refresh', rateLimiters.sessionRefresh, async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    const cookies = parseCookies(req.headers.cookie);
    const rawRefreshToken = cookies['refreshToken'];
    if (!rawRefreshToken) return res.status(401).json({ error: 'Refresh token is required', code: 'REFRESH_TOKEN_REQUIRED' });

    const { expectedUserId } = validateRefreshPayload(req.body);
    const rotated = await rotateRefreshSession(rawRefreshToken, {
      ip: getClientIp(req), userAgent: req.headers['user-agent']?.substring(0, 255)
    }, expectedUserId);
    if (rotated.ok === false) {
      if (rotated.code === 'TOKEN_REUSE_DETECTED') {
        await adapterLogAudit(req, 'SECURITY_ALERT', 'Token reuse detected', { id: rotated.userId, role: 'unknown' }, getClientIp(req), { severity: 'HIGH' });
      }
      return res.status(401).json({ error: 'Refresh session is invalid or no longer active', code: rotated.code });
    }

    const remainingMs = parseUtcTimestampMs(rotated.expiresAt) - Date.now();
    // Rotation does not change persistence consent or extend the original deadline.
    if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
      res.clearCookie('refreshToken', refreshCookieOptions(req));
      return res.status(401).json({ error: 'Refresh session is invalid or no longer active', code: 'TOKEN_EXPIRED' });
    }
    res.cookie('refreshToken', rotated.refreshToken, refreshCookieOptions(req, rotated.rememberSession ? remainingMs : undefined));
    res.json({ token: rotated.token, userId: rotated.userId, expiresIn: JWT_EXPIRY });
  });

  // Health check for testing
  targetApp.get('/api/health', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'ok' });
  });

  // Public handlers above are explicitly registered and terminate the request.
  // Every remaining API route enters the protected middleware chain.
  // 3. Global Authentication Middleware (validates JWT tokens in Authorization header)
  targetApp.use('/api', authenticateToken);
  targetApp.use('/api', enforceTenantScope);
  targetApp.use('/api', verifyTenantActive);

  // 4. General Authenticated API Rate Limiter (runs after verified tenant/user context)
  targetApp.use('/api', rateLimiters.authenticatedApi);

  // Apply impersonation enforcement for raw tenant data and configuration routes
  targetApp.use('/api/leads', enforceImpersonationForRawData);
  targetApp.use('/api/calls', enforceImpersonationForRawData);
  targetApp.use('/api/messages', enforceImpersonationForRawData);
  targetApp.use('/api/tickets', enforceImpersonationForRawData);
  targetApp.use('/api/teams', enforceImpersonationForRawData);
  targetApp.use('/api/dashboard', enforceImpersonationForRawData);
  targetApp.use('/api/reports', enforceImpersonationForRawData);
  targetApp.use('/api/settings', enforceImpersonationForRawData);
  targetApp.use('/api/jobs', enforceImpersonationForRawData);
  targetApp.use('/api/compliance', enforceImpersonationForRawData);
  targetApp.use('/api/users', enforceImpersonationForRawData);
  targetApp.use('/api/transcribe', enforceImpersonationForRawData);

  // Authenticated client deterrence telemetry (non-authoritative; never used for access decisions)
  targetApp.post('/api/security/events', async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    const payload = validateClientSecurityEventPayload(req.body);
    req.log.warn('Client security deterrence event received', {
      eventType: payload.eventType,
      detectionCategory: payload.detectionCategory,
      metadata: payload.metadata
    });
    if (req.securityContext) {
      await auditService.logNormal({
        eventType: AuditEvents.SECURITY_ALERT_CREATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: req.securityContext,
        resourceType: 'ClientSecurityEvent',
        resourceId: payload.eventType,
        action: payload.eventType,
        reason: payload.detectionCategory || 'client_deterrence',
        metadata: payload.metadata || undefined
      });
    }
    return res.status(202).json({ received: true, event: payload.eventType });
  });

  const isLeadComplianceAdmin = async (req: express.Request): Promise<boolean> =>
    normalizeRoleName(req.user!.role) === 'owner' ||
    (await can(req.securityContext!, 'compliance:manage'));

  targetApp.get('/api/auth/mfa/status', async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    res.json({ enabled: await isMfaEnabled(req.user!.id), available: Boolean(mfaKey()), setupOnly: Boolean(req.securityContext?.mfaSetupOnly) });
  });
  const mfaFailure = (res: express.Response, code: string) =>
    res.status(code === 'MFA_UNAVAILABLE' ? 503 : 403).json({ code, error: 'MFA operation denied; verify credentials, setup state and a fresh code' });
  targetApp.post('/api/auth/mfa/start', rateLimiters.sensitiveAdmin, async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { password } = validateMfaStartPayload(req.body);
    const result = await startMfa(req.user!.id, req.securityContext!.sessionId!, password);
    if (result.ok === false) return mfaFailure(res, result.code);
    res.json({ secret: result.secret });
  });
  targetApp.post('/api/auth/mfa/confirm', rateLimiters.sensitiveAdmin, async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { password, code } = validateMfaVerifyPayload(req.body);
    const result = await confirmMfa(req.user!.id, req.securityContext!.sessionId!, password, code);
    if (result.ok === false) return mfaFailure(res, result.code);
    res.clearCookie('refreshToken', refreshCookieOptions(req));
    await adapterLogAudit(req, 'SECURITY_ALERT', 'Authenticator MFA enrolled; previous sessions revoked', req.user, getClientIp(req));
    res.json({ success: true, reauthenticationRequired: true, recoveryCodes: result.recoveryCodes });
  });
  targetApp.post('/api/auth/mfa/recovery-codes', rateLimiters.sensitiveAdmin, async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { password, code } = validateMfaVerifyPayload(req.body);
    const result = await regenerateRecoveryCodes(req.user!.id, req.securityContext!.sessionId!, password, code);
    if (result.ok === false) return mfaFailure(res, result.code);
    await adapterLogAudit(req, 'SECURITY_ALERT', 'Authenticator recovery codes replaced', req.user, getClientIp(req));
    res.json({ recoveryCodes: result.recoveryCodes });
  });
  targetApp.post('/api/auth/mfa/step-up', rateLimiters.sensitiveAdmin, async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { password, code } = validateMfaVerifyPayload(req.body);
    const result = await stepUpMfa(req.user!.id, req.securityContext!.sessionId!, password, code);
    if (result.ok === false) return mfaFailure(res, result.code);
    await adapterLogAudit(req, 'SECURITY_ALERT', 'Authenticator step-up verified', req.user, getClientIp(req));
    res.json({ success: true, validForSeconds: 300 });
  });

  targetApp.get('/api/auth/me', async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!req.user || !req.user.id) return res.status(401).json({ error: 'Not authenticated' });
    const usersData = await db.select().from(schema.users).where(eq(schema.users.id, req.user.id)).limit(1);
    const user = usersData[0];
    if (!user) return res.status(404).json({ error: 'User not found' });

    const effectiveTenantId = req.securityContext?.tenantId || user.tenantId || undefined;
    const [rolePermission, hasTenantOverride] = await Promise.all([
      tenantConfigService.getEffectiveRolePermission(user.role, effectiveTenantId),
      tenantConfigService.hasTenantRoleOverrides(effectiveTenantId)
    ]);

    const meSecCtx = req.securityContext || {
      actorUserId: user.id,
      actorRole: user.role,
      tenantId: user.tenantId || undefined,
      actorTeamId: user.teamId || undefined,
      actorManagesTeamIds: (user.managesTeamIds as string[] | undefined) || undefined,
      actingAsUserId: user.id,
      impersonating: false,
      isPlatformStaff: Boolean(user.isPlatformStaff),
      mfaSetupOnly: false
    };
    const effectiveAccess = meSecCtx.mfaSetupOnly
      ? null
      : resolveEffectiveAccessProfile(meSecCtx, rolePermission || null, { hasTenantOverride });

    res.json({
      user: sanitizeUser(user as any),
      permissions: meSecCtx.mfaSetupOnly ? null : (rolePermission || null),
      effectiveAccess,
      securityContext: meSecCtx
    });
  });

  const LOGOUT_KEYS = new Set(['refreshToken']);
  targetApp.post('/api/auth/logout', async (req, res) => {
    // Authentication middleware already verified the bearer and its persisted session.
    // Never select a revocation target from an unverified cookie/body/JWT decode.
    assertNoQueryParams(req.query as Record<string, unknown>);
    assertAllowedKeys(req.body, LOGOUT_KEYS, 'logout request');
    const actorId = req.user?.id;
    const sessionId = req.securityContext?.sessionId;
    if (!actorId || !sessionId || !(await revokeSessionFamily(actorId, sessionId, 'logout'))) {
      return res.status(401).json({ error: 'Session is invalid', code: 'INVALID_SESSION' });
    }

    res.clearCookie('refreshToken', refreshCookieOptions(req));
    await adapterLogAudit(req, 'USER_LOGOUT', `${req.user?.name || 'User'} signed out`, { id: req.user?.id, name: req.user?.name, role: req.user?.role }, getClientIp(req));
    res.json({ success: true, message: 'Successfully logged out' });
  });

  
  targetApp.get('/api/auth/sessions', async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    const userSessions = await db.select().from(sessions).where(eq(schema.sessions.userId, req.user.id));
    // Filter out active ones for display
    const nowMs = Date.now();
    const active = userSessions.filter(s => !s.revokedAt && parseUtcTimestampMs(s.expiresAt) > nowMs);
    res.json({ sessions: active.map(s => ({ id: s.id, createdAt: s.createdAt, lastUsedAt: s.lastUsedAt, expiresAt: s.expiresAt, lastUsedIp: s.lastUsedIp, current: s.id === req.securityContext?.sessionId })) });
  });

  targetApp.delete('/api/auth/sessions/:id', rateLimiters.sensitiveAdmin, async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
    const sessionId = req.params.id;
    if (!validateBoundedText(sessionId, 1, 200)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid session ID' });
    }
    if (!(await revokeSessionFamily(req.user.id, sessionId, 'user_revoked'))) {
      return res.status(404).json({ error: 'Session not found' });
    }
    res.json({ success: true });
  });

  // Switch user (Privilege Escalation Protected: Owner / CTO within same tenant only)
  targetApp.post('/api/auth/switch-user', rateLimiters.sensitiveAdmin, async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!allowDemoUserSwitch()) {
      return res.status(403).json({ error: 'Demo account switching is disabled', code: 'DEMO_SWITCH_DISABLED' });
    }
    const role = normalizeRoleName(String(req.user?.role || ''));
    if (role !== 'owner' && role !== 'cto') {
      return res.status(403).json({ error: 'Forbidden: Admin authorization required', code: 'FORBIDDEN' });
    }
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    const { userId } = validateSwitchUserPayload(req.body);
    const targetUsers = await db
      .select()
      .from(schema.users)
      .where(and(eq(schema.users.id, userId), eq(schema.users.tenantId, tenantId)))
      .limit(1);
    if (!targetUsers.length) {
      return res.status(404).json({ error: 'User not found in tenant' });
    }
    const targetUser = targetUsers[0];
    if (classifyIdentity(targetUser) !== 'tenant' || !canDelegateTenantRole(role, normalizeRoleName(targetUser.role))) {
      return res.status(403).json({ error: 'Forbidden: Cannot switch to platform staff account.', code: 'FORBIDDEN' });
    }

    if (await isMfaEnabled(req.user!.id) || await isMfaEnabled(targetUser.id)) {
      return res.status(403).json({ code: 'MFA_DEMO_SWITCH_DENIED', error: 'Use direct login for MFA-protected accounts' });
    }
    // Demo sessions are access-token-only, bounded by the access lifetime.
    const now = new Date();
    const expiresAt = new Date(now.getTime() + JWT_EXPIRY * 1000);
    const newSessionId = crypto.randomUUID();
    const rawRefreshToken = generateOpaqueRefreshToken();
    await db.insert(sessions).values({
      id: newSessionId,
      userId: targetUser.id,
      tenantId: targetUser.tenantId,
      tokenFamilyId: crypto.randomUUID(),
      refreshTokenHash: hashToken(rawRefreshToken),
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      lastUsedAt: now.toISOString(),
      createdIp: getClientIp(req),
      lastUsedIp: getClientIp(req),
      createdUserAgent: req.headers['user-agent']?.substring(0, 255),
      lastUsedUserAgent: req.headers['user-agent']?.substring(0, 255),
    });

    const token = signAccessToken(
      {
        id: targetUser.id,
        email: targetUser.email,
        role: targetUser.role as any,
        tenantId: targetUser.tenantId || undefined,
        isPlatformStaff: false
      },
      newSessionId
    );
    const permissions = await tenantConfigService.getEffectiveRolePermission(targetUser.role, targetUser.tenantId || undefined);
    // A switched identity must never silently recover the original user's cookie.
    // Switching remains access-token-only; a reload or expiry requires sign-in.
    res.clearCookie('refreshToken', refreshCookieOptions(req));
    res.json({ user: sanitizeUser(targetUser as any), token, permissions: permissions || null });
  });

  targetApp.get('/api/teams', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!(await can(req.securityContext!, 'leads:read'))) return res.status(403).json({ code: 'FORBIDDEN', error: 'Team access denied' });
    const scope = await getScope(req.securityContext!);
    const context = req.securityContext!;
    const conditions = [eq(schema.teams.tenantId, tenantId)];
    if (scope === 'SELF' || scope === 'TEAM') {
      if (!context.actorTeamId) return res.json([]);
      conditions.push(eq(schema.teams.id, context.actorTeamId));
    } else if (scope === 'ALL_TEAMS') {
      if (!context.actorManagesTeamIds?.length) return res.json([]);
      conditions.push(inArray(schema.teams.id, context.actorManagesTeamIds));
    } else if (!['COMPANY', 'SYSTEM'].includes(scope)) return res.status(403).json({ code: 'FORBIDDEN', error: 'Team access denied' });
    const tenantTeams = await db.select().from(schema.teams).where(and(...conditions));
    res.json(tenantTeams);
  }));

  function setPaginationHeaders(res: express.Response, total: number, limit: number, offset: number): void {
    res.setHeader('X-Total-Count', String(total));
    res.setHeader('X-Limit', String(limit));
    res.setHeader('X-Offset', String(offset));
    res.setHeader('X-Has-More', String(offset + limit < total));
  }

  // 4. User Directory APIs
  const USERS_QUERY_KEYS = new Set(['limit', 'offset']);
  targetApp.get('/api/users', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertAllowedKeys(req.query, USERS_QUERY_KEYS, 'query parameter');
    const { limit, offset } = parsePaginationParams(req.query as Record<string, unknown>, { defaultLimit: 200, maxLimit: 500 });
    if (!(await can(req.securityContext!, 'leads:read'))) return res.status(403).json({ code: 'FORBIDDEN', error: 'Directory access denied' });

    const scope = await getScope(req.securityContext!);
    if (scope === 'DENY') {
      setPaginationHeaders(res, 0, limit, offset);
      return res.json([]);
    }

    const conditions = [eq(schema.users.tenantId, tenantId)];
    if (scope === 'TEAM') {
      if (!req.securityContext!.actorTeamId) {
        setPaginationHeaders(res, 0, limit, offset);
        return res.json([]);
      }
      conditions.push(eq(schema.users.teamId, req.securityContext!.actorTeamId));
    } else if (scope === 'ALL_TEAMS') {
      if (!req.securityContext!.actorManagesTeamIds?.length) {
        setPaginationHeaders(res, 0, limit, offset);
        return res.json([]);
      }
      conditions.push(inArray(schema.users.teamId, req.securityContext!.actorManagesTeamIds));
    } else if (scope === 'SELF') {
      conditions.push(eq(schema.users.id, req.securityContext!.actorUserId));
    }

    const whereClause = and(...conditions);
    const [countRows, usersData] = await Promise.all([
      db.select({ total: sql<number>`count(*)::int` }).from(schema.users).where(whereClause),
      db.select().from(schema.users).where(whereClause).orderBy(asc(schema.users.id)).limit(limit).offset(offset)
    ]);
    setPaginationHeaders(res, Number(countRows[0]?.total ?? 0), limit, offset);
    res.json(usersData.map(sanitizeUser as any));
  }));

  // Account creation is gated by MANAGE_USERS permission
  targetApp.post('/api/users', tenantRoute(async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!(await can(req.securityContext!, 'users:create'))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', `Denied MANAGE_USERS`, req.user, getClientIp(req), { actionType: 'MANAGE_USERS' });
      return res.status(403).json({ error: 'Forbidden' });
    }

    const validatedBody = validateUserCreatePayload(req.body);
    const { name, email, role, title, phone, password, teamId, managesTeamIds } = validatedBody as any;
    if (typeof name !== 'string' || !name.trim() || name.length > 200 || !validateEmail(email)) {
      return res.status(400).json({ error: 'Valid name and email are required' });
    }
    if (password !== undefined && password !== null && password !== '' && !isBcryptPasswordInput(password)) {
      return res.status(400).json({ error: 'Invalid password format' });
    }

    const validRoles = ['telecaller', 'tl', 'tl_head', 'it', 'owner', 'cto'];
    let assignedRole = role ?? 'telecaller';
    if (assignedRole === 'Rep') assignedRole = 'telecaller';
    if (assignedRole === 'Team Lead') assignedRole = 'tl';
    if (assignedRole === 'Admin') assignedRole = 'owner';
    // Tenant invitations cannot create platform staff or arbitrary roles.
    if (typeof assignedRole !== 'string' || !validRoles.includes(assignedRole)) {
      return res.status(400).json({ error: 'Invalid tenant role', code: 'INVALID_ROLE' });
    }

    const ctx = req.securityContext!;
    const tenantId = ctx.tenantId;
    if (!tenantId || ctx.isPlatformStaff || ctx.impersonating ||
        !['COMPANY', 'SYSTEM'].includes(await getScope(ctx)) ||
        !canDelegateTenantRole(ctx.actorRole, assignedRole)) {
      return res.status(403).json({ error: 'Role delegation is not permitted', code: 'FORBIDDEN_DELEGATION' });
    }
    // Team ownership must come from the authenticated tenant, not demo defaults.
    const tenantTeams = await db.select({ id: schema.teams.id }).from(schema.teams)
      .where(eq(schema.teams.tenantId, tenantId)).orderBy(schema.teams.id);
    const allowedTeams = new Set(tenantTeams.map(t => t.id));
    let selectedTeam: string | null = null;
    let managedTeams: string[] | null = null;
    if (assignedRole === 'telecaller' || assignedRole === 'tl') {
      const requested = teamId ?? tenantTeams[0]?.id;
      if (typeof requested !== 'string' || !allowedTeams.has(requested) || managesTeamIds != null) {
        return res.status(400).json({ error: 'Select a valid team in your tenant', code: 'INVALID_TEAM' });
      }
      selectedTeam = requested;
    } else if (assignedRole === 'tl_head') {
      if (teamId != null || !Array.isArray(managesTeamIds) || managesTeamIds.length < 1 ||
          managesTeamIds.length > 100 || managesTeamIds.some(id => typeof id !== 'string' || !allowedTeams.has(id))) {
        return res.status(400).json({ error: 'Select valid supervised teams in your tenant', code: 'INVALID_TEAM' });
      }
      managedTeams = [...new Set<string>(managesTeamIds)];
    } else if (teamId != null || managesTeamIds != null) {
      return res.status(400).json({ error: 'Team fields are not permitted for this role', code: 'INVALID_TEAM' });
    }
    if (normalizeRoleName(ctx.actorRole) === 'it') {
      const target = await tenantConfigService.getEffectiveRolePermission(assignedRole, tenantId);
      if (!target || target.scope === 'PLATFORM') {
        return res.status(403).json({ error: 'Role delegation is not permitted', code: 'FORBIDDEN_DELEGATION' });
      }
      for (const action of target.actions) {
        if (!(await can(ctx, action))) {
          return res.status(403).json({ error: 'Role delegation is not permitted', code: 'FORBIDDEN_DELEGATION' });
        }
      }
    }
    const existingUsers = await db.select().from(schema.users).where(eq(schema.users.email, email.trim().toLowerCase())).limit(1);
    if (existingUsers.length > 0) return res.status(400).json({ error: 'A user with this email already exists' });

    if (!(await requireFreshMfa(req, res))) return;
    const passwordHash = await hashPasswordAsync(password || crypto.randomBytes(32).toString('hex'));
    const defaultTitle: Record<string, string> = { owner: 'Owner', cto: 'CTO', it: 'IT Admin', tl_head: 'Head', tl: 'Team Lead', telecaller: 'Telecaller' };

    const newUser = {
      id: `usr-${crypto.randomUUID()}`,
      tenantId,
      name: name.trim(),
      email: email.trim().toLowerCase(),
      role: assignedRole,
      teamId: selectedTeam,
      managesTeamIds: managedTeams,
      passwordHash,
      title: title || defaultTitle[assignedRole] || 'Team Member',
      phone: phone || '+91 98' + Math.floor(10000000 + Math.random() * 90000000),
      authVersion: 1
    };

    await db.transaction(async (tx) => {
      await tx.insert(schema.users).values(newUser);
      await auditService.logCritical({
        eventType: AuditEvents.USER_CREATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: req.securityContext!,
        resourceType: 'User',
        resourceId: newUser.id,
        action: 'USER_INVITED',
        reason: `Created user ${newUser.name}`,
        metadata: { userId: newUser.id, role: newUser.role, teamId: newUser.teamId },
        tx
      });
    });

    res.json(sanitizeUser(newUser as any));
  }));

  // 5. Leads APIs
  const LEADS_QUERY_KEYS = new Set(['repId', 'source', 'stage', 'search', 'limit', 'offset']);
  targetApp.get('/api/leads', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertAllowedKeys(req.query, LEADS_QUERY_KEYS, 'query parameter');
    const { limit, offset } = parsePaginationParams(req.query as Record<string, unknown>, { defaultLimit: 200, maxLimit: 500 });

    if (!(await can(req.securityContext!, 'leads:read'))) {
      return res.status(403).json({ error: 'Forbidden: Lacks leads:read permission.', code: 'FORBIDDEN' });
    }

    const scope = await getScope(req.securityContext!);
    if (scope === 'DENY') {
      setPaginationHeaders(res, 0, limit, offset);
      return res.json([]);
    }

    const conditions = [eq(schema.leads.tenantId, tenantId)];

    if (scope === 'TEAM') {
      if (!req.securityContext!.actorTeamId) {
        setPaginationHeaders(res, 0, limit, offset);
        return res.json([]);
      }
      conditions.push(eq(schema.leads.teamId, req.securityContext!.actorTeamId));
    } else if (scope === 'ALL_TEAMS') {
      if (!req.securityContext!.actorManagesTeamIds?.length) {
        setPaginationHeaders(res, 0, limit, offset);
        return res.json([]);
      }
      conditions.push(inArray(schema.leads.teamId, req.securityContext!.actorManagesTeamIds));
    } else if (scope === 'SELF') {
      conditions.push(eq(schema.leads.assignedRepId, req.securityContext!.actorUserId));
    }

    const actorPerm = await tenantConfigService.getEffectiveRolePermission(
      String(req.securityContext!.actorRole || ''),
      tenantId
    );
    const accessProfile = resolveEffectiveAccessProfile(req.securityContext!, actorPerm || null);

    const { repId, source, stage, search } = req.query;
    if (repId && typeof repId === 'string' && repId !== 'all') {
      conditions.push(eq(schema.leads.assignedRepId, repId));
    }
    if (source && typeof source === 'string' && source !== 'all') {
      conditions.push(eq(schema.leads.source, source));
    }
    if (stage && typeof stage === 'string' && stage !== 'all') {
      conditions.push(eq(schema.leads.stage, stage));
    }
    if (search && typeof search === 'string' && search.trim().length > 0) {
      const q = `%${search.trim()}%`;
      // Layer 5 protection: prevent brute-force searching across masked/hidden PII fields
      const canSearchPii =
        accessProfile.fieldPermissions.phone === 'view' || accessProfile.fieldPermissions.phone === 'edit';
      if (canSearchPii) {
        conditions.push(or(
          ilike(schema.leads.name, q),
          ilike(schema.leads.phone, q),
          ilike(schema.leads.email, q),
          ilike(schema.leads.notes, q)
        )!);
      } else {
        conditions.push(ilike(schema.leads.name, q));
      }
    }

    const whereClause = and(...conditions);
    const [countRows, leads] = await Promise.all([
      db.select({ total: sql<number>`count(*)::int` }).from(schema.leads).where(whereClause),
      db
        .select()
        .from(schema.leads)
        .where(whereClause)
        .orderBy(desc(schema.leads.createdDate), desc(schema.leads.id))
        .limit(limit)
        .offset(offset)
    ]);
    setPaginationHeaders(res, Number(countRows[0]?.total ?? 0), limit, offset);
    res.json(leads.map((l) => applyLeadFieldPermissions(normalizeLeadForResponse(l), accessProfile)));
  }));

  // Data Export API (gated by EXPORT permission, approval workflow, rate limit, and duplicate job guard)
  targetApp.get(
    '/api/leads/export',
    rateLimiters.duplicateSubmissionGuard('export'),
    rateLimiters.leadExport,
    tenantRoute(async (req, res) => {
    if (!(await can(req.securityContext!, 'leads:export'))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', `Denied EXPORT to ${req.user!.name} (${req.user!.role})`, req.user, getClientIp(req), { actionType: 'EXPORT' });
      return res.status(403).json({
        error: `Forbidden: Current role '${req.user!.role}' lacks EXPORT permission.`,
        code: 'FORBIDDEN',
        action: 'EXPORT'
      });
    }

    const { format = 'csv', confirmed } = req.query;
    if ((format !== 'csv' && format !== 'json') ||
        (confirmed !== undefined && confirmed !== 'true' && confirmed !== 'false')) {
      return res.status(400).json({ error: 'Invalid export format or confirmation.', code: 'VALIDATION_ERROR' });
    }
    const requiresApproval = await actionRequiresApproval(req.user!, 'EXPORT');
    if (requiresApproval && confirmed !== 'true' && req.user!.role !== 'owner' && (req.user!.role as any) !== 'Admin') {
      return res.status(202).json({
        requiresApproval: true,
        action: 'EXPORT',
        message: 'Exporting customer records requires explicit confirmation. All exports are recorded in the security audit trail.',
        warning: 'High-impact data export requires explicit confirmation.'
      });
    }

    // Queue the background job (fails truthfully with 503 if Redis/BullMQ unavailable)
    const job = await enqueueJob('EXPORT_LEADS', req.securityContext!, { format });

    await adapterLogAudit(req, 'DATA_EXPORT_REQUESTED', `Queued export job in ${format} format`, req.user, getClientIp(req), {
      actionType: 'EXPORT',
      requiredApproval: requiresApproval,
      metadata: { jobId: job.id }
    });

    res.status(202).json({
      message: 'Export job queued successfully',
      jobId: job.id,
      status: 'QUEUED'
    });
  }));

  async function denyLeadAccess(req: express.Request, res: express.Response, id: string, actionType: string) {
    await adapterLogAudit(req, 'ACCESS_DENIED', 'Lead access denied', req.user, getClientIp(req), { actionType, resourceId: id });
    return res.status(403).json({ code: 'FORBIDDEN', error: 'Lead access denied' });
  }

  // Lead Activity & Assignment History Timeline (F08 / F11)
  targetApp.get('/api/leads/:id/activity', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { id } = req.params;
    if (!validateBoundedText(id, 1, 200)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid lead ID' });
    }
    const rows = await db.select().from(schema.leads).where(and(eq(schema.leads.tenantId, tenantId), eq(schema.leads.id, id))).limit(1);
    const lead = rows[0];
    if (!lead) return denyLeadAccess(req, res, id, 'VIEW_LEAD');

    if (!(await can(req.securityContext!, 'leads:read', { tenantId: lead.tenantId || undefined, teamId: lead.teamId ?? '', ownerId: lead.assignedRepId }))) {
      return denyLeadAccess(req, res, id, 'VIEW_LEAD');
    }

    const [leadCalls, leadAuditHistory] = await Promise.all([
      db
        .select()
        .from(schema.calls)
        .where(and(eq(schema.calls.tenantId, tenantId), eq(schema.calls.leadId, id)))
        .orderBy(desc(schema.calls.timestamp))
        .limit(100),
      db
        .select()
        .from(schema.auditLogs)
        .where(and(eq(schema.auditLogs.tenantId, tenantId), eq(schema.auditLogs.resourceId, id)))
        .orderBy(desc(schema.auditLogs.occurredAt))
        .limit(100)
    ]);

    const actorPerm = await tenantConfigService.getEffectiveRolePermission(
      String(req.securityContext!.actorRole || ''),
      tenantId
    );
    const accessProfile = resolveEffectiveAccessProfile(req.securityContext!, actorPerm || null);

    res.json({
      leadId: id,
      calls: leadCalls.map((c) => applyCallFieldPermissions(normalizeCallForResponse(c), accessProfile)),
      auditHistory: leadAuditHistory
    });
  }));

  // Single Lead Inspection (gated by VIEW authorization on lead scope)
  targetApp.get('/api/leads/:id', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { id } = req.params;
    if (!validateBoundedText(id, 1, 200)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid lead ID' });
    }
    const leads = await db.select().from(schema.leads).where(and(eq(schema.leads.tenantId, tenantId), eq(schema.leads.id, id))).limit(1);
    const lead = leads[0];
    if (!lead) return denyLeadAccess(req, res, id, 'VIEW_LEAD');

    if (!(await can(req.securityContext!, 'leads:read', { tenantId: lead.tenantId || undefined, teamId: lead.teamId ?? '', ownerId: lead.assignedRepId }))) {
      return denyLeadAccess(req, res, id, 'VIEW_LEAD');
    }
    const actorPerm = await tenantConfigService.getEffectiveRolePermission(
      String(req.securityContext!.actorRole || ''),
      tenantId
    );
    const accessProfile = resolveEffectiveAccessProfile(req.securityContext!, actorPerm || null);
    res.json(applyLeadFieldPermissions(normalizeLeadForResponse(lead), accessProfile));
  }));

  targetApp.get('/api/jobs/:id', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!validateBoundedText(req.params.id, 1, 200)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid job ID' });
    }
    const job = await jobRepository.getJobById(req.params.id, tenantId);
    if (!job) {
      return res.status(404).json({ error: 'Job not found' });
    }

    const isCreator = job.createdBy === req.securityContext!.actorUserId;
    const normRole = normalizeRoleName(String(req.securityContext!.actorRole || ''));
    const isTenantAdmin = ['owner', 'cto', 'it'].includes(normRole) && ['COMPANY', 'SYSTEM'].includes(await getScope(req.securityContext!)) && await can(req.securityContext!, 'leads:read');

    if (!isCreator && !isTenantAdmin) {
      return res.status(403).json({ error: 'Forbidden: Cannot view this job', code: 'FORBIDDEN' });
    }

    const rawError = job.errorDetails as Record<string, any> | null | undefined;
    const safeErrorDetails = rawError
      ? {
          code: typeof rawError.code === 'string' ? rawError.code : 'JOB_FAILED',
          message: typeof rawError.message === 'string' ? rawError.message : 'Background job failed.',
          ...(typeof rawError.attemptsMade === 'number' ? { attemptsMade: rawError.attemptsMade } : {}),
          ...(typeof rawError.maxAttempts === 'number' ? { maxAttempts: rawError.maxAttempts } : {})
        }
      : null;

    return res.json({
      id: job.id,
      type: job.type,
      status: job.status,
      tenantId: job.tenantId,
      createdBy: job.createdBy,
      progress: job.progress,
      resultMetadata: job.resultMetadata,
      errorDetails: safeErrorDetails,
      createdAt: job.createdAt,
      startedAt: job.startedAt,
      completedAt: job.completedAt,
      failedAt: job.failedAt
    });
  }));

  targetApp.post('/api/leads', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }

    if (!(await can(req.securityContext!, 'leads:create'))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', `Denied create access to ${req.user!.name}`, req.user, getClientIp(req), { actionType: 'CREATE_LEAD' });
      return res.status(403).json({ error: 'Forbidden: Lacks leads:create permission.', code: 'FORBIDDEN' });
    }

    const {
      name,
      phone,
      email,
      source,
      notes,
      stage,
      value,
      industry,
      callbackReminder,
      customFields,
      assignedRepId,
      preferences,
      fatigueStatus,
      contactAttempts7d,
      blockedReason,
      declaredCallReason,
      assignedCampaign
    } = req.body;

    validateLeadOptionalFields(req.body);
    if (!name || !validateText(name, 1, 100)) return res.status(400).json({ error: 'Invalid name (1-100 characters required)', code: 'VALIDATION_ERROR' });
    if (!phone || !validatePhone(phone)) return res.status(400).json({ error: 'Invalid phone number format', code: 'VALIDATION_ERROR' });
    if (email != null && (typeof email !== 'string' || (email.trim() !== '' && !validateEmail(email)))) {
      return res.status(400).json({ error: 'Invalid email address format', code: 'VALIDATION_ERROR' });
    }
    if (notes !== undefined && notes !== null && typeof notes !== 'string') {
      return res.status(400).json({ error: 'Invalid notes value', code: 'VALIDATION_ERROR' });
    }
    if (typeof notes === 'string' && notes.length > 2000) {
      return res.status(400).json({ error: 'Notes cannot exceed 2000 characters', code: 'VALIDATION_ERROR' });
    }
    if (value !== undefined && value !== null && value !== '') {
      const parsedVal = Number(value);
      if (!isBoundedNumber(value, 1e12)) {
        return res.status(400).json({ error: 'Deal value must be a bounded non-negative number', code: 'VALIDATION_ERROR' });
      }
    }
    let normalizedCallback: string | null = null;
    if (callbackReminder !== undefined && callbackReminder !== null && String(callbackReminder).trim() !== '') {
      const parsedCb = parseUtcTimestampMs(String(callbackReminder));
      if (!Number.isFinite(parsedCb)) {
        return res.status(400).json({ error: 'Invalid callbackReminder timestamp', code: 'VALIDATION_ERROR' });
      }
      normalizedCallback = new Date(parsedCb).toISOString();
    }

    // Protect compliance state fields from non-admin tampering
    const hasComplianceFields =
      preferences !== undefined ||
      fatigueStatus !== undefined ||
      contactAttempts7d !== undefined ||
      blockedReason !== undefined;
    const isComplianceAdmin = await isLeadComplianceAdmin(req);
    if (hasComplianceFields && !isComplianceAdmin) {
      return res.status(403).json({
        error: 'Forbidden: Only compliance administrators may set compliance or suppression fields.',
        code: 'COMPLIANCE_FIELD_FORBIDDEN'
      });
    }

    validateLeadComplianceFields(req.body);
    // Validate pipeline stage against tenant-configured stages
    let resolvedStage: string;
    if (stage !== undefined && stage !== null && String(stage).trim() !== '') {
      const requestedStage = String(stage).trim();
      const stageValid = await tenantConfigService.isValidStageForTenant(tenantId, requestedStage);
      if (!stageValid) {
        return res.status(400).json({
          error: `Invalid pipeline stage "${requestedStage}" for this organization.`,
          code: 'INVALID_STAGE'
        });
      }
      resolvedStage = requestedStage;
    } else {
      resolvedStage = await tenantConfigService.getDefaultStageForTenant(tenantId);
    }

    // Validate custom fields against tenant definitions
    const fieldDefinitions = await tenantConfigService.getCustomFields(tenantId);
    const validatedCustomFields = validateLeadCustomFieldValues(customFields, fieldDefinitions, {}, {
      requireAllRequired: true
    });

    // Resolve and authorize assignment
    let finalRepId = req.user!.id;
    let finalRepName = req.user!.name;
    let finalTeamId: string | null = req.user!.teamId || null;

    if (assignedRepId && String(assignedRepId).trim() !== '' && String(assignedRepId) !== req.user!.id) {
      if (!(await can(req.securityContext!, 'leads:reassign'))) {
        return res.status(403).json({
          error: 'Forbidden: You do not have permission to assign leads to another representative.',
          code: 'FORBIDDEN'
        });
      }
      const repRows = await db
        .select()
        .from(schema.users)
        .where(and(eq(schema.users.id, String(assignedRepId)), eq(schema.users.tenantId, tenantId)))
        .limit(1);
      if (!repRows.length) {
        return res.status(400).json({ error: 'Invalid assignedRepId: representative not found in tenant.', code: 'INVALID_ASSIGNEE' });
      }
      const targetRep = repRows[0];
      if (!(await canManageAssignee(req.securityContext!, targetRep))) {
        return res.status(403).json({
          error: 'Forbidden: Cannot assign leads outside your managed team scope.',
          code: 'FORBIDDEN'
        });
      }
      finalRepId = targetRep.id;
      finalRepName = targetRep.name;
      finalTeamId = targetRep.teamId || null;
    }

    const nowIso = new Date().toISOString();
    const newLead = {
      id: `ld-${crypto.randomUUID()}`,
      tenantId,
      name: name.trim(),
      phone: phone.trim(),
      email: email && String(email).trim() ? String(email).trim().toLowerCase() : null,
      source: source && typeof source === 'string' && source.trim() ? source.trim().slice(0, 100) : 'Organic',
      notes: typeof notes === 'string' ? notes.trim() : '',
      industry: industry && typeof industry === 'string' ? industry.trim().slice(0, 100) : null,
      value: value !== undefined && value !== null && value !== '' ? Number(value) : 0,
      callbackReminder: normalizedCallback,
      stage: resolvedStage,
      createdDate: nowIso,
      lastContactDate: nowIso,
      updatedAt: nowIso,
      version: 1,
      assignedRepId: finalRepId,
      assignedRepName: finalRepName,
      teamId: finalTeamId,
      fatigueStatus: isComplianceAdmin && fatigueStatus ? fatigueStatus : 'normal',
      contactAttempts7d: isComplianceAdmin && contactAttempts7d ? contactAttempts7d : { calls: 0, whatsapp: 0, sms: 0 },
      blockedReason: isComplianceAdmin && blockedReason ? blockedReason : null,
      preferences: isComplianceAdmin && preferences !== undefined ? preferences : null,
      declaredCallReason: typeof declaredCallReason === 'string' ? declaredCallReason.trim().slice(0, 200) : null,
      assignedCampaign: typeof assignedCampaign === 'string' ? assignedCampaign.trim().slice(0, 100) : null,
      customFields: validatedCustomFields
    };

    const insertedLead = await db.transaction(async (tx) => {
      const created = await leadRepository.create(newLead as any, tx);
      await auditService.logCritical({
        eventType: AuditEvents.LEAD_CREATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: req.securityContext!,
        resourceType: 'Lead',
        resourceId: created.id,
        action: 'LEAD_CREATED',
        metadata: {
          stage: created.stage,
          assignedRepId: created.assignedRepId,
          assignedRepName: created.assignedRepName,
          teamId: created.teamId
        },
        tx
      });
      return created;
    });

    res.json(normalizeLeadForResponse(insertedLead));
  }));

  // Optimistic Concurrency Update with Scope Authorization, Atomic DB Precondition & Transactional Audit
  targetApp.put('/api/leads/:id', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }

    assertNoQueryParams(req.query as Record<string, unknown>);
    const { id } = req.params;
    if (!validateBoundedText(id, 1, 200)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid lead ID' });
    }
    const leads = await db.select().from(schema.leads).where(and(eq(schema.leads.tenantId, tenantId), eq(schema.leads.id, id))).limit(1);
    if (!leads.length) return denyLeadAccess(req, res, id, 'UPDATE_LEAD');
    const lead = leads[0];

    if (!(await can(req.securityContext!, 'leads:update', { tenantId: lead.tenantId || undefined, teamId: lead.teamId ?? '', ownerId: lead.assignedRepId }))) {
      return denyLeadAccess(req, res, id, 'UPDATE_LEAD');
    }

    const { name, phone, email, source, stage, notes, assignedRepId, version, updatedAt } = req.body;
    if (version === undefined && updatedAt === undefined) {
      return res.status(409).json({
        error: 'Conflict: Concurrency version or updatedAt must be supplied to prevent conflicting overwrites.',
        code: 'CONCURRENCY_VERSION_REQUIRED'
      });
    }

    let precondition: { version: number } | { updatedAt: string };
    if (version !== undefined) {
      if (!isBoundedNumber(version, 2147483647, true) || Number(version) < 1) {
        return res.status(400).json({ error: 'Invalid version number', code: 'VALIDATION_ERROR' });
      }
      precondition = { version: Number(version) };
    } else {
      // Compare the timestamp exactly as supplied, preserving PostgreSQL fractional precision.
      if (!isLeadRevisionTimestamp(updatedAt)) {
        return res.status(400).json({ error: 'A valid update timestamp is required.', code: 'VALIDATION_ERROR' });
      }
      precondition = { updatedAt };
    }

    // Protect compliance state fields from non-compliance-admin tampering
    const hasComplianceFields =
      req.body.preferences !== undefined ||
      req.body.fatigueStatus !== undefined ||
      req.body.contactAttempts7d !== undefined ||
      req.body.blockedReason !== undefined;
    const actorNormRole = normalizeRoleName(req.user!.role);
    const isComplianceAdmin = await isLeadComplianceAdmin(req);
    if (hasComplianceFields && !isComplianceAdmin) {
      return res.status(403).json({
        error: 'Forbidden: Only compliance administrators may modify compliance or suppression fields.',
        code: 'COMPLIANCE_FIELD_FORBIDDEN'
      });
    }

    // Layer 5 operational field protection: telecallers cannot modify commercial deal value
    if (
      actorNormRole === 'telecaller' &&
      req.body.value !== undefined &&
      Number(req.body.value || 0) !== Number(lead.value || 0)
    ) {
      return res.status(403).json({
        error: 'You do not have permission to change commercial deal valuation. Contact your Team Leader.',
        code: 'FIELD_EDIT_FORBIDDEN'
      });
    }

    validateLeadOptionalFields(req.body);
    validateLeadComplianceFields(req.body);
    const updates: Record<string, any> = {
      updatedAt: new Date().toISOString()
    };

    if (name !== undefined) {
      if (!validateText(name, 1, 100)) {
        return res.status(400).json({ error: 'Invalid name (1-100 characters required)', code: 'VALIDATION_ERROR' });
      }
      updates.name = name.trim();
    }
    if (phone !== undefined) {
      if (!validatePhone(phone)) {
        return res.status(400).json({ error: 'Invalid phone number format', code: 'VALIDATION_ERROR' });
      }
      updates.phone = phone.trim();
    }
    if (email !== undefined) {
      if (email === null || (typeof email === 'string' && email.trim() === '')) {
        updates.email = null;
      } else {
        if (!validateEmail(email)) {
          return res.status(400).json({ error: 'Invalid email address format', code: 'VALIDATION_ERROR' });
        }
        updates.email = String(email).trim().toLowerCase();
      }
    }
    if (source !== undefined) {
      if (typeof source !== 'string' || source.trim().length === 0 || source.trim().length > 100) {
        return res.status(400).json({ error: 'Invalid lead source', code: 'VALIDATION_ERROR' });
      }
      updates.source = source.trim();
    }
    if (stage !== undefined) {
      const nextStage = String(stage).trim();
      const stageValid = await tenantConfigService.isValidStageForTenant(tenantId, nextStage);
      if (!stageValid) {
        return res.status(400).json({
          error: `Invalid pipeline stage "${nextStage}" for this organization.`,
          code: 'INVALID_STAGE'
        });
      }
      updates.stage = nextStage;
    }
    if (notes !== undefined) {
      if (notes === null) {
        updates.notes = '';
      } else if (typeof notes !== 'string' || notes.length > 2000) {
        return res.status(400).json({ error: 'Notes must be a string up to 2000 characters', code: 'VALIDATION_ERROR' });
      } else {
        updates.notes = notes.trim();
      }
    }
    if (req.body.value !== undefined) {
      if (req.body.value === null || req.body.value === '') {
        updates.value = 0;
      } else {
        const parsedVal = Number(req.body.value);
        if (!isBoundedNumber(req.body.value, 1e12)) {
          return res.status(400).json({ error: 'Deal value must be a bounded non-negative number', code: 'VALIDATION_ERROR' });
        }
        updates.value = parsedVal;
      }
    }
    if (req.body.industry !== undefined) {
      updates.industry = req.body.industry ? String(req.body.industry).trim().slice(0, 100) : null;
    }
    if (req.body.callbackReminder !== undefined) {
      if (req.body.callbackReminder === null || String(req.body.callbackReminder).trim() === '') {
        updates.callbackReminder = null;
      } else {
        const parsedCb = parseUtcTimestampMs(String(req.body.callbackReminder));
        if (!Number.isFinite(parsedCb)) {
          return res.status(400).json({ error: 'Invalid callbackReminder timestamp', code: 'VALIDATION_ERROR' });
        }
        updates.callbackReminder = new Date(parsedCb).toISOString();
      }
    }
    if (req.body.customFields !== undefined) {
      const definitions = await tenantConfigService.getCustomFields(tenantId);
      updates.customFields = validateLeadCustomFieldValues(
        req.body.customFields,
        definitions,
        (lead.customFields as Record<string, any>) || {},
        { requireAllRequired: false }
      );
    }
    if (isComplianceAdmin) {
      if (req.body.preferences !== undefined) updates.preferences = req.body.preferences;
      if (req.body.fatigueStatus !== undefined) updates.fatigueStatus = req.body.fatigueStatus;
      if (req.body.contactAttempts7d !== undefined) updates.contactAttempts7d = req.body.contactAttempts7d;
      if (req.body.blockedReason !== undefined) updates.blockedReason = req.body.blockedReason;
    }
    if (req.body.declaredCallReason !== undefined) {
      updates.declaredCallReason = req.body.declaredCallReason ? String(req.body.declaredCallReason).trim().slice(0, 200) : null;
    }
    if (req.body.assignedCampaign !== undefined) {
      updates.assignedCampaign = req.body.assignedCampaign ? String(req.body.assignedCampaign).trim().slice(0, 100) : null;
    }
    if (req.body.lastContactDate !== undefined && req.body.lastContactDate !== null) {
      const parsedLcd = parseUtcTimestampMs(String(req.body.lastContactDate));
      if (!Number.isFinite(parsedLcd)) {
        return res.status(400).json({ error: 'Invalid lastContactDate timestamp', code: 'VALIDATION_ERROR' });
      }
      updates.lastContactDate = new Date(parsedLcd).toISOString();
    }

    // Reassignment authorization & rep/team synchronization
    let reassignmentMeta: Record<string, any> | null = null;
    if (assignedRepId !== undefined && assignedRepId !== lead.assignedRepId) {
      if (!(await can(req.securityContext!, 'leads:reassign', { tenantId: lead.tenantId || undefined, teamId: lead.teamId ?? '', ownerId: lead.assignedRepId }))) {
        await adapterLogAudit(req, 'ACCESS_DENIED', `Denied reassignment on lead ${id}`, req.user, getClientIp(req), { actionType: 'REASSIGN' });
        return res.status(403).json({ error: 'Forbidden: Lacks leads:reassign permission.', code: 'FORBIDDEN' });
      }
      if (!assignedRepId || typeof assignedRepId !== 'string') {
        return res.status(400).json({ error: 'A valid assignedRepId within this tenant is required.', code: 'INVALID_ASSIGNEE' });
      }
      const repRows = await db
        .select()
        .from(schema.users)
        .where(and(eq(schema.users.id, assignedRepId), eq(schema.users.tenantId, tenantId)))
        .limit(1);
      if (!repRows.length) {
        return res.status(400).json({ error: 'Target representative not found in this organization.', code: 'INVALID_ASSIGNEE' });
      }
      const targetRep = repRows[0];
      if (!(await canManageAssignee(req.securityContext!, targetRep))) {
        await adapterLogAudit(req, 'ACCESS_DENIED', `Denied cross-team reassignment on lead ${id}`, req.user, getClientIp(req), { actionType: 'REASSIGN' });
        return res.status(403).json({
          error: 'Forbidden: Cannot reassign lead to a representative outside your managed team scope.',
          code: 'FORBIDDEN'
        });
      }
      updates.assignedRepId = targetRep.id;
      updates.assignedRepName = targetRep.name;
      updates.teamId = targetRep.teamId || null;
      reassignmentMeta = {
        previousRepId: lead.assignedRepId,
        previousRepName: lead.assignedRepName,
        newRepId: targetRep.id,
        newRepName: targetRep.name,
        previousTeamId: lead.teamId,
        newTeamId: targetRep.teamId || null
      };
    }

    const stageChanged = updates.stage !== undefined && updates.stage !== lead.stage;
    const callbackChanged =
      updates.callbackReminder !== undefined && updates.callbackReminder !== (lead.callbackReminder ?? null);

    // Atomic conditional update + transactional critical audit inside single PostgreSQL transaction
    const updatedLead = await db.transaction(async (tx) => {
      const updated = await leadRepository.updateWithConcurrency(id, tenantId, precondition, updates, tx);
      if (!updated) {
        const latestRows = await tx
          .select({ version: schema.leads.version })
          .from(schema.leads)
          .where(and(eq(schema.leads.id, id), eq(schema.leads.tenantId, tenantId)))
          .limit(1);
        const err: any = new AppError(
          'CONCURRENCY_CONFLICT',
          409,
          'Conflict: Lead has been modified by another user. Please refresh and retry.'
        );
        err.currentVersion = latestRows[0]?.version ?? lead.version ?? 1;
        throw err;
      }

      if (reassignmentMeta) {
        await auditService.logCritical({
          eventType: AuditEvents.LEAD_REASSIGNED,
          outcome: AuditOutcomes.SUCCESS,
          securityContext: req.securityContext!,
          resourceType: 'Lead',
          resourceId: id,
          action: 'LEAD_REASSIGNED',
          reason: `Reassigned lead from ${reassignmentMeta.previousRepName || reassignmentMeta.previousRepId} to ${reassignmentMeta.newRepName}`,
          metadata: reassignmentMeta,
          tx
        });
      }

      if (stageChanged) {
        await auditService.logCritical({
          eventType: AuditEvents.LEAD_STAGE_CHANGED,
          outcome: AuditOutcomes.SUCCESS,
          securityContext: req.securityContext!,
          resourceType: 'Lead',
          resourceId: id,
          action: 'LEAD_STAGE_CHANGED',
          reason: `Moved stage from ${lead.stage} to ${updates.stage}`,
          metadata: { previousStage: lead.stage, newStage: updates.stage },
          tx
        });
      }

      if (callbackChanged) {
        await auditService.logCritical({
          eventType: AuditEvents.CALLBACK_UPDATED,
          outcome: AuditOutcomes.SUCCESS,
          securityContext: req.securityContext!,
          resourceType: 'Lead',
          resourceId: id,
          action: 'CALLBACK_UPDATED',
          reason: updates.callbackReminder ? `Scheduled callback for ${updates.callbackReminder}` : 'Cleared callback reminder',
          metadata: {
            previousCallbackReminder: lead.callbackReminder ?? null,
            newCallbackReminder: updates.callbackReminder
          },
          tx
        });
      }

      if (!reassignmentMeta && !stageChanged && !callbackChanged) {
        await auditService.logCritical({
          eventType: AuditEvents.LEAD_UPDATED,
          outcome: AuditOutcomes.SUCCESS,
          securityContext: req.securityContext!,
          resourceType: 'Lead',
          resourceId: id,
          action: 'LEAD_UPDATED',
          metadata: {
            changedFields: Object.keys(updates).filter((k) => k !== 'updatedAt')
          },
          tx
        });
      }

      return updated;
    });

    res.json(normalizeLeadForResponse(updatedLead));
  }));

  // Lead deletion gated by DELETE permission, tenant boundary, and transactional critical audit
  targetApp.delete('/api/leads/:id', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }

    assertNoQueryParams(req.query as Record<string, unknown>);
    const { id } = req.params;
    if (!validateBoundedText(id, 1, 200)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid lead ID' });
    }
    if (!(await can(req.securityContext!, 'leads:delete'))) {
      return denyLeadAccess(req, res, id, 'DELETE_LEAD');
    }

    const leads = await db.select().from(schema.leads).where(and(eq(schema.leads.tenantId, tenantId), eq(schema.leads.id, id))).limit(1);
    if (!leads.length) return denyLeadAccess(req, res, id, 'DELETE_LEAD');
    const lead = leads[0];

    if (!(await can(req.securityContext!, 'leads:delete', { tenantId: lead.tenantId || undefined, teamId: lead.teamId ?? '', ownerId: lead.assignedRepId }))) {
      return denyLeadAccess(req, res, id, 'DELETE_LEAD');
    }

    await db.transaction(async (tx) => {
      await leadRepository.delete(id, tenantId, tx);
      await auditService.logCritical({
        eventType: AuditEvents.LEAD_DELETED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: req.securityContext!,
        resourceType: 'Lead',
        resourceId: id,
        action: 'LEAD_DELETED',
        metadata: { deletedLeadName: lead.name, previousStage: lead.stage },
        tx
      });
    });

    res.json({ success: true, message: 'Lead deleted permanently.' });
  }));

  // Bulk import leads from CSV (gated by leads:import authorization, rate limit, batch limit, duplicate guard, Redis queue)
  targetApp.post(
    '/api/leads/import',
    rateLimiters.duplicateSubmissionGuard('import'),
    rateLimiters.leadImport,
    rateLimiters.enforceImportBatchLimit,
    tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }

    if (!(await canImportLeads(req.securityContext!))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', `Denied lead CSV import for ${req.user!.name}`, req.user, getClientIp(req), { actionType: 'REASSIGN' });
      return res.status(403).json({
        error: `Forbidden: Current role '${req.user!.role}' lacks permission to import leads.`,
        code: 'FORBIDDEN',
        action: 'REASSIGN'
      });
    }

    const { leads: rawLeads } = req.body;
    if (!Array.isArray(rawLeads) || rawLeads.length === 0) {
      return res.status(400).json({ error: 'No valid leads provided for import', code: 'VALIDATION_ERROR' });
    }

    // Queue background job using exact ImportLeadsPayload shape `{ leads }`
    const job = await enqueueJob('IMPORT_LEADS', req.securityContext!, { leads: rawLeads });

    await adapterLogAudit(req, 'CSV_BULK_IMPORT_QUEUED', `Queued import job for ${rawLeads.length} leads.`, req.user, getClientIp(req), {
      actionType: 'EDIT',
      metadata: { jobId: job.id, count: rawLeads.length }
    });

    res.status(202).json({
      message: 'Import job queued successfully',
      jobId: job.id,
      status: 'QUEUED',
      count: rawLeads.length
    });
  }));

  // Bulk edit (gated by policy + stage/assignee pre-validation + Redis queue)
  targetApp.post(
    '/api/leads/bulk-update',
    rateLimiters.duplicateSubmissionGuard('bulk_update'),
    rateLimiters.bulkUpdate,
    tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }

    if (!(await canBulkUpdateLeads(req.securityContext!))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', `Denied bulk-update for ${req.user!.name}`, req.user, getClientIp(req), { actionType: 'EDIT' });
      return res.status(403).json({
        error: 'Forbidden: Bulk updates are restricted to authorized Team Lead and Admin roles.',
        code: 'FORBIDDEN'
      });
    }

    const { leadIds, stage, assignedRepId } = req.body;
    const inputError = bulkLeadUpdateError(req.body);
    if (inputError) return res.status(400).json({ error: inputError, code: 'VALIDATION_ERROR' });

    if (stage) {
      const stageValid = await tenantConfigService.isValidStageForTenant(tenantId, stage.trim());
      if (!stageValid) {
        return res.status(400).json({ error: `Invalid pipeline stage "${stage}" for this organization.`, code: 'INVALID_STAGE' });
      }
    }

    if (assignedRepId) {
      if (!(await can(req.securityContext!, 'leads:reassign'))) {
        return res.status(403).json({ error: 'Forbidden: Lacks leads:reassign permission.', code: 'FORBIDDEN' });
      }
      const repRows = await db
        .select()
        .from(schema.users)
        .where(and(eq(schema.users.id, String(assignedRepId)), eq(schema.users.tenantId, tenantId)))
        .limit(1);
      if (!repRows.length) {
        return res.status(400).json({ error: 'Target representative not found in this organization.', code: 'INVALID_ASSIGNEE' });
      }
      if (!(await canManageAssignee(req.securityContext!, repRows[0]))) {
        return res.status(403).json({ error: 'Forbidden: Target representative is outside your managed scope.', code: 'FORBIDDEN' });
      }
    }

    // Queue the background job (fails truthfully with 503 if Redis/BullMQ unavailable)
    const job = await enqueueJob('BULK_UPDATE_LEADS', req.securityContext!, {
      leadIds,
      stage: stage?.trim(),
      assignedRepId
    });

    await adapterLogAudit(req, 'BULK_LEAD_UPDATE_QUEUED', `Queued bulk update job for ${leadIds.length} leads.`, req.user, getClientIp(req), {
      actionType: assignedRepId ? 'REASSIGN' : 'EDIT',
      metadata: { jobId: job.id, count: leadIds.length }
    });

    res.status(202).json({
      message: 'Bulk update job queued successfully',
      jobId: job.id,
      status: 'QUEUED',
      count: leadIds.length
    });
  }));

  // 6. Calls APIs
  const CALLS_QUERY_KEYS = new Set(['leadId', 'repId', 'limit', 'offset']);
  targetApp.get('/api/calls', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }

    assertAllowedKeys(req.query, CALLS_QUERY_KEYS, 'query parameter');
    const { limit, offset } = parsePaginationParams(req.query as Record<string, unknown>, { defaultLimit: 200, maxLimit: 500 });
    const requestedRepId = req.query.repId as string | undefined;
    const requestedLeadId = req.query.leadId as string | undefined;
    if (requestedRepId !== undefined && !validateBoundedText(requestedRepId, 1, 200)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid repId filter' });
    }
    if (requestedLeadId !== undefined && !validateBoundedText(requestedLeadId, 1, 200)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid leadId filter' });
    }

    if (!(await can(req.securityContext!, 'calls:read'))) return res.status(403).json({ code: 'FORBIDDEN', error: 'Read access denied' });
    const scope = await getScope(req.securityContext!);
    if (scope === 'DENY') {
      setPaginationHeaders(res, 0, limit, offset);
      return res.json([]);
    }

    // If querying calls for a specific lead, verify lead belongs to tenant and caller can read that lead
    if (requestedLeadId) {
      const leadRows = await db
        .select()
        .from(schema.leads)
        .where(and(eq(schema.leads.id, requestedLeadId), eq(schema.leads.tenantId, tenantId)))
        .limit(1);
      const targetLead = leadRows[0];
      if (!targetLead) {
        return res.status(403).json({ error: 'Forbidden: Cannot access calls for this lead.', code: 'FORBIDDEN' });
      }
      if (!(await can(req.securityContext!, 'leads:read', { tenantId: targetLead.tenantId || undefined, teamId: targetLead.teamId ?? '', ownerId: targetLead.assignedRepId }))) {
        return res.status(403).json({ error: 'Forbidden: Cannot access calls for this lead.', code: 'FORBIDDEN' });
      }
    }

    const conditions = [eq(schema.calls.tenantId, tenantId)];
    if (requestedLeadId) conditions.push(eq(schema.calls.leadId, requestedLeadId));

    if (scope === 'SELF') {
      if (requestedRepId && requestedRepId !== req.securityContext!.actorUserId) {
        return res.status(403).json({
          error: 'Forbidden: Cannot access calls of other representatives.',
          code: 'FORBIDDEN'
        });
      }
      if (!requestedLeadId) {
        conditions.push(eq(schema.calls.repId, req.securityContext!.actorUserId));
      }
    } else if (scope === 'TEAM') {
      if (!req.securityContext!.actorTeamId) {
        setPaginationHeaders(res, 0, limit, offset);
        return res.json([]);
      }
      if (requestedRepId) {
        const [targetRep] = await db
          .select({ id: schema.users.id, teamId: schema.users.teamId })
          .from(schema.users)
          .where(and(eq(schema.users.id, requestedRepId), eq(schema.users.tenantId, tenantId)))
          .limit(1);
        if (!targetRep || targetRep.teamId !== req.securityContext!.actorTeamId) {
          return res.status(403).json({
            error: 'Forbidden: Cannot access calls outside your team scope.',
            code: 'FORBIDDEN'
          });
        }
        conditions.push(eq(schema.calls.repId, requestedRepId));
      }
      conditions.push(eq(schema.calls.teamId, req.securityContext!.actorTeamId));
    } else if (scope === 'ALL_TEAMS') {
      if (!req.securityContext!.actorManagesTeamIds?.length) {
        setPaginationHeaders(res, 0, limit, offset);
        return res.json([]);
      }
      if (requestedRepId) {
        const [targetRep] = await db
          .select({ id: schema.users.id, teamId: schema.users.teamId })
          .from(schema.users)
          .where(and(eq(schema.users.id, requestedRepId), eq(schema.users.tenantId, tenantId)))
          .limit(1);
        if (!targetRep || !targetRep.teamId || !req.securityContext!.actorManagesTeamIds.includes(targetRep.teamId)) {
          return res.status(403).json({
            error: 'Forbidden: Cannot access calls outside your managed teams.',
            code: 'FORBIDDEN'
          });
        }
        conditions.push(eq(schema.calls.repId, requestedRepId));
      }
      conditions.push(inArray(schema.calls.teamId, req.securityContext!.actorManagesTeamIds));
    } else if (requestedRepId) {
      conditions.push(eq(schema.calls.repId, requestedRepId));
    }

    const actorPerm = await tenantConfigService.getEffectiveRolePermission(
      String(req.securityContext!.actorRole || ''),
      tenantId
    );
    const accessProfile = resolveEffectiveAccessProfile(req.securityContext!, actorPerm || null);
    const whereClause = and(...conditions);
    const [countRows, calls] = await Promise.all([
      db.select({ total: sql<number>`count(*)::int` }).from(schema.calls).where(whereClause),
      db.select().from(schema.calls).where(whereClause).orderBy(desc(schema.calls.timestamp), desc(schema.calls.id)).limit(limit).offset(offset)
    ]);
    setPaginationHeaders(res, Number(countRows[0]?.total ?? 0), limit, offset);
    res.json(calls.map((c) => applyCallFieldPermissions(normalizeCallForResponse(c), accessProfile)));
  }));

  targetApp.post('/api/calls', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }

    assertNoQueryParams(req.query as Record<string, unknown>);
    const {
      leadId,
      outcome: resolvedOutcome,
      duration: parsedDuration,
      notes: cleanNotes,
      callTimestamp,
      complianceTimestamp,
      callbackReminder: nextCallbackReminder
    } = validateCallCreatePayload(req.body, { isProduction: isStrictProductionRuntime() });

    const leads = await db
      .select()
      .from(schema.leads)
      .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId)))
      .limit(1);
    const lead = leads[0];
    if (!lead) {
      await adapterLogAudit(req, 'ACCESS_DENIED', `Denied call logging for inaccessible lead ${leadId}`, req.user, getClientIp(req), { actionType: 'CALL_CREATE', resourceId: leadId });
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Lead access denied' });
    }

    if (!(await can(req.securityContext!, 'calls:create', { tenantId: lead.tenantId || undefined, teamId: lead.teamId ?? '', ownerId: lead.assignedRepId }))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', `Denied call logging for lead ${leadId}`, req.user, getClientIp(req), { actionType: 'CALL_CREATE', resourceId: leadId });
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Lead access denied' });
    }

    const compliance = await complianceService.checkLeadCompliance(
      lead as any,
      'Call',
      req.securityContext!,
      tenantId,
      { timestamp: complianceTimestamp }
    );
    if (!compliance.allowed) {
      return res.status(compliance.statusCode || 403).json({
        error: compliance.reason,
        code: compliance.code,
        details: compliance.details
      });
    }

    const complianceFlags: string[] = [];
    if (cleanNotes.length > 0 && /(credit card|ssn|social security|password)/i.test(cleanNotes)) {
      complianceFlags.push('PII_DETECTED');
      await adapterLogAudit(req, 'COMPLIANCE_VIOLATION', `PII detected in call notes for ${leadId}`, req.user, getClientIp(req), { severity: 'HIGH', resourceId: leadId });
    }

    const newCall = {
      id: `call-${crypto.randomUUID()}`,
      tenantId,
      leadId,
      leadName: lead.name,
      leadPhone: lead.phone,
      repId: req.user!.id,
      repName: req.user!.name,
      teamId: lead.teamId || req.user!.teamId || null,
      outcome: resolvedOutcome,
      duration: parsedDuration,
      timestamp: callTimestamp,
      notes: cleanNotes,
      complianceFlags
    };

    const { insertedCall, updatedLead } = await db.transaction(async (tx) => {
      const [callRow] = await tx.insert(schema.calls).values(newCall as any).returning();

      const leadUpdate: Record<string, any> = {
        lastContactDate: newCall.timestamp,
        updatedAt: new Date().toISOString(),
        version: sql`COALESCE(${schema.leads.version}, 1) + 1`
      };
      if (nextCallbackReminder !== undefined) {
        leadUpdate.callbackReminder = nextCallbackReminder;
      }

      const [leadRow] = await tx
        .update(schema.leads)
        .set(leadUpdate)
        .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId)))
        .returning();

      await auditService.logCritical({
        eventType: AuditEvents.CALL_CREATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: req.securityContext!,
        resourceType: 'Lead',
        resourceId: leadId,
        action: 'CALL_LOGGED',
        reason: `Logged ${newCall.outcome} call (${newCall.duration}s)`,
        metadata: {
          callId: callRow.id,
          outcome: callRow.outcome,
          duration: callRow.duration,
          callbackUpdated: nextCallbackReminder !== undefined
        },
        tx
      });

      return { insertedCall: callRow, updatedLead: leadRow };
    });

    const normalizedCall = normalizeCallForResponse(insertedCall);
    res.json({
      ...normalizedCall,
      call: normalizedCall,
      lead: normalizeLeadForResponse(updatedLead)
    });
  }));

  // 7. WhatsApp Messaging APIs
  const MESSAGES_QUERY_KEYS = new Set(['leadId', 'limit', 'offset']);
  targetApp.get('/api/messages', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });

    assertAllowedKeys(req.query, MESSAGES_QUERY_KEYS, 'query parameter');
    const { limit, offset } = parsePaginationParams(req.query as Record<string, unknown>, { defaultLimit: 200, maxLimit: 500 });
    const requestedLeadId = req.query.leadId as string | undefined;
    if (requestedLeadId !== undefined && !validateBoundedText(requestedLeadId, 1, 200)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid leadId filter' });
    }

    if (!(await can(req.securityContext!, 'leads:read'))) return res.status(403).json({ code: 'FORBIDDEN', error: 'Read access denied' });
    const scope = await getScope(req.securityContext!);
    if (scope === 'DENY') {
      setPaginationHeaders(res, 0, limit, offset);
      return res.json([]);
    }

    if (requestedLeadId) {
      const leadRows = await db
        .select()
        .from(schema.leads)
        .where(and(eq(schema.leads.id, requestedLeadId), eq(schema.leads.tenantId, tenantId)))
        .limit(1);
      const targetLead = leadRows[0];
      if (!targetLead) {
        return res.status(403).json({ error: 'Forbidden: Cannot access messages for this lead.', code: 'FORBIDDEN' });
      }
      if (!(await can(req.securityContext!, 'leads:read', { tenantId: targetLead.tenantId || undefined, teamId: targetLead.teamId ?? '', ownerId: targetLead.assignedRepId }))) {
        return res.status(403).json({ error: 'Forbidden: Cannot access messages for this lead.', code: 'FORBIDDEN' });
      }
    }

    const conditions = [eq(schema.messages.tenantId, tenantId)];
    if (requestedLeadId) conditions.push(eq(schema.messages.leadId, requestedLeadId));

    if (scope === 'TEAM') {
      if (!req.securityContext!.actorTeamId) {
        setPaginationHeaders(res, 0, limit, offset);
        return res.json([]);
      }
      conditions.push(eq(schema.messages.teamId, req.securityContext!.actorTeamId));
    } else if (scope === 'ALL_TEAMS') {
      if (!req.securityContext!.actorManagesTeamIds?.length) {
        setPaginationHeaders(res, 0, limit, offset);
        return res.json([]);
      }
      conditions.push(inArray(schema.messages.teamId, req.securityContext!.actorManagesTeamIds));
    } else if (scope === 'SELF' && !requestedLeadId) {
      conditions.push(eq(schema.messages.repId, req.securityContext!.actorUserId));
    }

    const actorPerm = await tenantConfigService.getEffectiveRolePermission(
      String(req.securityContext!.actorRole || ''),
      tenantId
    );
    const accessProfile = resolveEffectiveAccessProfile(req.securityContext!, actorPerm || null);
    const whereClause = and(...conditions);
    const [countRows, msgs] = await Promise.all([
      db.select({ total: sql<number>`count(*)::int` }).from(schema.messages).where(whereClause),
      db.select().from(schema.messages).where(whereClause).orderBy(desc(schema.messages.timestamp), desc(schema.messages.id)).limit(limit).offset(offset)
    ]);
    setPaginationHeaders(res, Number(countRows[0]?.total ?? 0), limit, offset);
    res.json(msgs.map((m) => applyMessageFieldPermissions(m, accessProfile)));
  }));

  targetApp.get('/api/messages/health', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);

    if (!(await can(req.securityContext!, 'leads:read'))) return res.status(403).json({ code: 'FORBIDDEN', error: 'Read access denied' });
    const scope = await getScope(req.securityContext!);
    if (scope === 'DENY') {
      return res.json({ totalOutbound: 0, delivered: 0, queued: 0, retrying: 0, failed: 0, deliveryRate: 100 });
    }

    const conditions = [eq(schema.messages.direction, 'outbound'), eq(schema.messages.tenantId, tenantId)];

    if (scope === 'TEAM') {
      if (!req.securityContext!.actorTeamId) {
        return res.json({ totalOutbound: 0, delivered: 0, queued: 0, retrying: 0, failed: 0, deliveryRate: 100 });
      }
      conditions.push(eq(schema.messages.teamId, req.securityContext!.actorTeamId));
    } else if (scope === 'ALL_TEAMS') {
      if (!req.securityContext!.actorManagesTeamIds?.length) {
        return res.json({ totalOutbound: 0, delivered: 0, queued: 0, retrying: 0, failed: 0, deliveryRate: 100 });
      }
      conditions.push(inArray(schema.messages.teamId, req.securityContext!.actorManagesTeamIds));
    } else if (scope === 'SELF') {
      conditions.push(eq(schema.messages.repId, req.securityContext!.actorUserId));
    }

    const outboundRows = await db
      .select({
        deliveryStatus: schema.messages.deliveryStatus,
        status: schema.messages.status
      })
      .from(schema.messages)
      .where(and(...conditions));

    let delivered = 0;
    let queued = 0;
    let retrying = 0;
    let failed = 0;

    for (const row of outboundRows) {
      const ds = (row.deliveryStatus || row.status || '').toLowerCase();
      if (ds === 'delivered' || ds === 'sent') {
        delivered += 1;
      } else if (ds === 'queued') {
        queued += 1;
      } else if (ds === 'failed-retrying' || ds === 'retrying') {
        retrying += 1;
      } else if (ds === 'failed') {
        failed += 1;
      }
    }

    const totalOutbound = outboundRows.length;
    const deliveryRate = totalOutbound > 0 ? Math.round((delivered / totalOutbound) * 100) : 100;

    res.json({
      totalOutbound,
      delivered,
      queued,
      retrying,
      failed,
      deliveryRate
    });
  }));

  const SUPERVISORY_OVERRIDE_ROLES = new Set(['owner', 'cto', 'it', 'tl', 'tl_head']);

  targetApp.post(
    '/api/messages',
    rateLimiters.duplicateSubmissionGuard('message'),
    rateLimiters.messageSending,
    rateLimiters.messageRecipient,
    tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });

    assertNoQueryParams(req.query as Record<string, unknown>);
    const { leadId, text, channel, direction, overrideCompliance } = validateMessageCreatePayload(req.body);

    const leads = await db
      .select()
      .from(schema.leads)
      .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId)))
      .limit(1);
    const lead = leads[0];
    if (!lead) {
      await adapterLogAudit(req, 'ACCESS_DENIED', `Denied message send for inaccessible lead ${leadId}`, req.user, getClientIp(req), { actionType: 'MESSAGE_CREATE', resourceId: leadId });
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Lead access denied' });
    }

    if (!(await can(req.securityContext!, 'messages:create', { tenantId: lead.tenantId || undefined, teamId: lead.teamId ?? '', ownerId: lead.assignedRepId }))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', `Denied message send for lead ${leadId}`, req.user, getClientIp(req), { actionType: 'MESSAGE_CREATE', resourceId: leadId });
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Lead access denied' });
    }

    let overriddenRuleCode: string | null = null;
    if (direction === 'outbound') {
      const normalizedActorRole = normalizeRoleName(req.securityContext!.actorRole);
      const isSupervisoryRole = !req.securityContext!.isPlatformStaff && SUPERVISORY_OVERRIDE_ROLES.has(normalizedActorRole);
      const compliance = await complianceService.checkLeadCompliance(
        lead as any,
        channel === 'sms' ? 'SMS' : 'WhatsApp',
        req.securityContext!,
        tenantId
      );

      if (!compliance.allowed) {
        const isHardDnc = compliance.code === 'LEAD_OPTED_OUT' || compliance.code === 'LEAD_BLOCKED';
        const canOverride = Boolean(overrideCompliance && isSupervisoryRole && !isHardDnc);

        if (!canOverride) {
          return res.status(compliance.statusCode || 403).json({
            error: compliance.reason,
            code: compliance.code,
            details: compliance.details
          });
        }
        overriddenRuleCode = compliance.code || 'COMPLIANCE_RULE';
      }
    }

    const nowIso = new Date().toISOString();
    const newMsg = {
      id: `msg-${crypto.randomUUID()}`,
      tenantId,
      leadId,
      repId: req.user!.id,
      teamId: lead.teamId || req.user!.teamId || null,
      direction,
      channel,
      text,
      timestamp: nowIso,
      status: 'sent',
      deliveryStatus: 'Delivered'
    };

    await db.transaction(async (tx) => {
      await tx.insert(schema.messages).values(newMsg);
      await tx
        .update(schema.leads)
        .set({
          lastContactDate: newMsg.timestamp,
          updatedAt: nowIso,
          version: sql`COALESCE(${schema.leads.version}, 1) + 1`
        })
        .where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId)));

      if (overriddenRuleCode) {
        await auditService.logCritical({
          eventType: AuditEvents.COMPLIANCE_OVERRIDE,
          outcome: AuditOutcomes.SUCCESS,
          securityContext: req.securityContext!,
          resourceType: 'Lead',
          resourceId: leadId,
          action: 'COMPLIANCE_OVERRIDE',
          reason: `Supervisor ${req.user!.name} overrode ${overriddenRuleCode} for ${channel} message to ${leadId}`,
          metadata: { ruleViolated: overriddenRuleCode, leadId, messageId: newMsg.id, channel },
          tx
        });
      }

      await auditService.logCritical({
        eventType: AuditEvents.MESSAGE_CREATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: req.securityContext!,
        resourceType: 'Lead',
        resourceId: leadId,
        action: 'MESSAGE_SENT',
        reason: `Sent ${newMsg.channel} message to ${leadId}`,
        metadata: { messageId: newMsg.id, channel: newMsg.channel, direction: newMsg.direction },
        tx
      });
    });

    res.json(newMsg);
  }));

  targetApp.post(
    '/api/messages/simulate-reply',
    rateLimiters.messageSending,
    tenantRoute(async (req, res) => {
    // Synthetic inbound messages must never be represented as customer replies
    // in production, including managed production previews.
    if (!['development', 'test'].includes(process.env.NODE_ENV || '')) return res.status(403).json({ code: 'DEMO_DISABLED', error: 'Reply simulation is disabled' });
    const context = req.securityContext!;
    const tenantId = context.tenantId;
    if (!tenantId || context.isPlatformStaff) return res.status(403).json({ code: 'FORBIDDEN', error: 'Tenant access required' });

    assertNoQueryParams(req.query as Record<string, unknown>);
    const { leadId, replyText } = validateSimulateReplyPayload(req.body);

    const [lead] = await db.select().from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId))).limit(1);
    if (!lead || !(await can(context, 'leads:update', { tenantId, teamId: lead.teamId ?? '', ownerId: lead.assignedRepId }))) return res.status(403).json({ code: 'FORBIDDEN', error: 'Lead access denied' });
    const nowIso = new Date().toISOString();
    const replyMsg = { id: crypto.randomUUID(), tenantId, leadId, repId: lead.assignedRepId, teamId: lead.teamId,
      direction: 'inbound', channel: 'whatsapp', text: replyText, timestamp: nowIso, status: 'delivered', deliveryStatus: 'Delivered' };
    await db.transaction(async tx => {
      await tx.insert(schema.messages).values(replyMsg);
      await tx.update(schema.leads).set({ lastContactDate: replyMsg.timestamp, updatedAt: nowIso, version: sql`COALESCE(${schema.leads.version}, 1) + 1` }).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, tenantId)));
      await auditService.logCritical({
        eventType: AuditEvents.SIMULATE_REPLY,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: context,
        resourceType: 'Lead',
        resourceId: leadId,
        action: 'SIMULATE_REPLY',
        reason: 'Synthetic inbound message created',
        metadata: { messageId: replyMsg.id, channel: replyMsg.channel },
        tx
      });
    });
    res.json(replyMsg);
  }));

  // 8. Compliance Rules & Verification APIs
  targetApp.get('/api/compliance/rules', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId || req.securityContext?.isPlatformStaff || !(await can(req.securityContext!, 'leads:read'))) return res.status(403).json({ code: 'FORBIDDEN', error: 'Tenant access required' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    const rules = await compliancePolicyRepository.getEffectivePolicy(tenantId);
    res.json(rules);
  }));

  targetApp.put('/api/compliance/rules', tenantRoute(async (req, res) => {
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!(await can(req.securityContext!, 'compliance:manage'))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', `Denied MANAGE_COMPLIANCE_RULES to ${req.user!.name}`, req.user, getClientIp(req), { actionType: 'MANAGE_COMPLIANCE_RULES' });
      return res.status(403).json({
        error: `Forbidden: Current role '${req.user!.role}' lacks MANAGE_COMPLIANCE_RULES permission.`,
        code: 'FORBIDDEN',
        action: 'MANAGE_COMPLIANCE_RULES'
      });
    }

    const tenantId = req.securityContext?.tenantId;
    if (!tenantId || req.securityContext?.isPlatformStaff) return res.status(403).json({ code: 'FORBIDDEN', error: 'Tenant access required' });

    const { confirmed, ...updates } = req.body ?? {};
    if (confirmed !== undefined && typeof confirmed !== 'boolean') {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid confirmation flag' });
    }
    const expectedVersion = updates.version;
    delete updates.version;
    if (expectedVersion !== undefined && (typeof expectedVersion !== 'number' || !isBoundedNumber(expectedVersion, 2147483647, true) || expectedVersion < 1)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid compliance version' });
    validateCompliancePatch(updates);

    const requiresApproval = await actionRequiresApproval(req.user!, 'MANAGE_COMPLIANCE_RULES');
    if (requiresApproval && confirmed !== true) {
      return res.status(202).json({
        requiresApproval: true,
        action: 'MANAGE_COMPLIANCE_RULES',
        message: 'Updating calling compliance rules affects company-wide frequency caps and quiet hours. Confirm update?',
        warning: 'Compliance rule update requires explicit confirmation.'
      });
    }

    if (!(await requireFreshMfa(req, res))) return;

    try {
      const updated = await compliancePolicyRepository.upsert(tenantId, updates, req.user!.id, expectedVersion);
      await auditService.logCritical({
        eventType: AuditEvents.COMPLIANCE_POLICY_UPDATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: req.securityContext!,
        resourceType: 'CompliancePolicy',
        resourceId: tenantId,
        action: 'MANAGE_COMPLIANCE_RULES',
        reason: `Updated compliance policy for tenant ${tenantId}`,
        metadata: { requiredApproval: requiresApproval, updatedFields: Object.keys(updates) }
      });
      res.json({ success: true, rules: updated });
    } catch (err: any) {
      if (err?.code === 'POLICY_VERSION_CONFLICT') {
        return res.status(409).json({
          error: err.message,
          code: 'POLICY_VERSION_CONFLICT',
          currentVersion: err.currentVersion,
          expectedVersion: err.expectedVersion,
        });
      }
      throw err;
    }
  }));

  targetApp.get('/api/compliance/check', tenantRoute(async (req, res) => {
    const context = req.securityContext!;
    const tenantId = context.tenantId;
    if (!tenantId || context.isPlatformStaff || !(await can(context, 'leads:read'))) return res.status(403).json({ code: 'FORBIDDEN', error: 'Tenant access denied' });
    validateComplianceCheckQuery(req.query as Record<string, unknown>);
    const { entityType, entityId, leadId, channel } = req.query;
    const type = entityType ?? (leadId ? 'lead' : undefined);
    const id = entityId ?? leadId;
    if ((type !== 'lead' && type !== 'call') || typeof id !== 'string' || !validateText(id, 1, 200) ||
        (channel !== undefined && !['Call', 'WhatsApp', 'SMS'].includes(String(channel))) || Array.isArray(channel)) return res.status(400).json({ error: 'Invalid compliance check parameters' });
    const resolvedChannel = (channel ?? 'Call') as 'Call' | 'WhatsApp' | 'SMS';
    let targetLeadId = id;
    if (type === 'call') {
      const [call] = await db.select().from(schema.calls).where(and(eq(schema.calls.id, id), eq(schema.calls.tenantId, tenantId))).limit(1);
      if (!call || !(await can(context, 'calls:read', { tenantId, teamId: call.teamId ?? '', ownerId: call.repId }))) return res.status(403).json({ code: 'FORBIDDEN', error: 'Entity access denied' });
      targetLeadId = call.leadId;
    }
    const [lead] = await db.select().from(schema.leads).where(and(eq(schema.leads.id, targetLeadId), eq(schema.leads.tenantId, tenantId))).limit(1);
    if (!lead || !(await can(context, 'leads:read', { tenantId, teamId: lead.teamId ?? '', ownerId: lead.assignedRepId }))) return res.status(403).json({ code: 'FORBIDDEN', error: 'Entity access denied' });
    res.json(await complianceService.checkLeadCompliance(lead as unknown as Lead, resolvedChannel, context, tenantId));
  }));

  // 9. Support tickets: tenant, assignee and linked lead must be visible.
  async function ticketScope(req: express.Request, write = false) {
    const context = req.securityContext!;
    const tenantId = context.tenantId;
    if (!tenantId || context.isPlatformStaff || context.impersonating || !(await can(context, write ? 'leads:update' : 'leads:read'))) return null;
    const scope = await getScope(context);
    const conditions = [eq(schema.tickets.tenantId, tenantId)];
    const leadConditions = [eq(schema.leads.tenantId, tenantId)];
    const userConditions = [eq(schema.users.tenantId, tenantId)];
    if (scope === 'SELF') {
      leadConditions.push(eq(schema.leads.assignedRepId, context.actorUserId));
      userConditions.push(eq(schema.users.id, context.actorUserId));
    } else if (scope === 'TEAM' && context.actorTeamId) {
      leadConditions.push(eq(schema.leads.teamId, context.actorTeamId));
      userConditions.push(eq(schema.users.teamId, context.actorTeamId));
    } else if (scope === 'ALL_TEAMS' && context.actorManagesTeamIds?.length) {
      leadConditions.push(inArray(schema.leads.teamId, context.actorManagesTeamIds));
      userConditions.push(inArray(schema.users.teamId, context.actorManagesTeamIds));
    } else if (!['COMPANY', 'SYSTEM'].includes(scope)) return null;
    const visibleUsers = db.select({ id: schema.users.id }).from(schema.users).where(and(...userConditions));
    const visibleLeads = db.select({ id: schema.leads.id }).from(schema.leads).where(and(...leadConditions));
    const assigneeCondition = inArray(schema.tickets.assignedRepId, visibleUsers);
    conditions.push(['COMPANY', 'SYSTEM'].includes(scope) ? or(isNull(schema.tickets.assignedRepId), assigneeCondition)! : assigneeCondition);
    conditions.push(or(isNull(schema.tickets.leadId), inArray(schema.tickets.leadId, visibleLeads))!);
    return { context, tenantId, conditions };
  }
  const ticketDenied = (res: express.Response) => res.status(403).json({ code: 'FORBIDDEN', error: 'Ticket access denied' });
  async function validTicketAssignee(context: NonNullable<express.Request['securityContext']>, id: unknown) {
    if (!validateText(id, 1, 200)) return false;
    const [user] = await db.select().from(schema.users).where(and(eq(schema.users.id, id as string), eq(schema.users.tenantId, context.tenantId!))).limit(1);
    if (!user || user.isPlatformStaff) return false;
    if (user.id !== context.actorUserId && !(await can(context, 'leads:reassign'))) return false;
    return canManageAssignee(context, user);
  }
  const TICKETS_QUERY_KEYS = new Set(['limit', 'offset']);
  targetApp.get('/api/tickets', tenantRoute(async (req, res) => {
    const access = await ticketScope(req);
    if (!access) return ticketDenied(res);
    assertAllowedKeys(req.query, TICKETS_QUERY_KEYS, 'query parameter');
    const { limit, offset } = parsePaginationParams(req.query as Record<string, unknown>, { defaultLimit: 100, maxLimit: 500 });
    const whereClause = and(...access.conditions);
    const [countRows, rows] = await Promise.all([
      db.select({ total: sql<number>`count(*)::int` }).from(schema.tickets).where(whereClause),
      db.select().from(schema.tickets).where(whereClause).orderBy(desc(schema.tickets.createdDate), desc(schema.tickets.id)).limit(limit).offset(offset)
    ]);
    const replies = rows.length ? await db.select().from(schema.ticketReplies).where(inArray(schema.ticketReplies.ticketId, rows.map(t => t.id))).orderBy(schema.ticketReplies.timestamp) : [];
    setPaginationHeaders(res, Number(countRows[0]?.total ?? 0), limit, offset);
    res.json(rows.map(ticket => ({ ...ticket, replies: replies.filter(reply => reply.ticketId === ticket.id) })));
  }));

  targetApp.post('/api/tickets', tenantRoute(async (req, res) => {
    const access = await ticketScope(req, true);
    if (!access) return ticketDenied(res);
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { subject, priority, leadId, initialMessage, assignedRepId } = validateTicketCreatePayload(req.body);
    const assignee = assignedRepId ?? access.context.actorUserId;
    if (!(await validTicketAssignee(access.context, assignee))) return ticketDenied(res);
    let leadName: string | null = null;
    if (leadId) {
      const [lead] = await db.select().from(schema.leads).where(and(eq(schema.leads.id, leadId), eq(schema.leads.tenantId, access.tenantId))).limit(1);
      if (!lead || !(await can(access.context, 'leads:read', { tenantId: access.tenantId, teamId: lead.teamId ?? '', ownerId: lead.assignedRepId }))) return ticketDenied(res);
      leadName = lead.name;
    }
    const now = new Date();
    const ticket = { id: crypto.randomUUID(), tenantId: access.tenantId, subject, status: 'Open',
      createdDate: now.toISOString(), slaDueTime: new Date(now.getTime() + 4 * 3600000).toISOString(), priority,
      leadId, leadName, assignedRepId: assignee };
    const replies = await db.transaction(async tx => {
      await tx.insert(schema.tickets).values(ticket);
      const createdReplies = [];
      if (initialMessage) {
        const reply = { id: crypto.randomUUID(), ticketId: ticket.id, sender: req.user!.name, senderRole: req.user!.role, text: initialMessage, timestamp: now.toISOString() };
        await tx.insert(schema.ticketReplies).values(reply);
        createdReplies.push(reply);
      }
      await auditService.logCritical({
        eventType: AuditEvents.TICKET_CREATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: access.context,
        resourceType: 'Ticket',
        resourceId: ticket.id,
        action: 'TICKET_CREATED',
        reason: 'Support ticket opened',
        metadata: { ticketId: ticket.id, leadId: ticket.leadId, assignedRepId: ticket.assignedRepId, priority: ticket.priority },
        tx
      });
      return createdReplies;
    });
    res.json({ ...ticket, replies });
  }));

  targetApp.post('/api/tickets/:id/replies', tenantRoute(async (req, res) => {
    const access = await ticketScope(req, true);
    if (!access) return ticketDenied(res);
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { id } = req.params;
    if (!validateBoundedText(id, 1, 200)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid ticket ID' });
    const { text, updateStatus } = validateTicketReplyPayload(req.body);
    const result = await db.transaction(async tx => {
      const [ticket] = await tx.select().from(schema.tickets).where(and(eq(schema.tickets.id, id), ...access.conditions)).for('update');
      if (!ticket) return null;
      await tx.insert(schema.ticketReplies).values({ id: crypto.randomUUID(), ticketId: id, sender: req.user!.name, senderRole: req.user!.role, text, timestamp: new Date().toISOString() });
      const status = updateStatus ?? (ticket.status === 'Open' ? 'In Progress' : ticket.status);
      await tx.update(schema.tickets).set({ status }).where(and(eq(schema.tickets.id, id), eq(schema.tickets.tenantId, access.tenantId)));
      const replies = await tx.select().from(schema.ticketReplies).where(eq(schema.ticketReplies.ticketId, id)).orderBy(schema.ticketReplies.timestamp);
      await auditService.logCritical({
        eventType: AuditEvents.TICKET_REPLY,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: access.context,
        resourceType: 'Ticket',
        resourceId: id,
        action: 'TICKET_REPLY',
        reason: 'Support ticket reply added',
        metadata: { ticketId: id, status },
        tx
      });
      return { ...ticket, status, replies };
    });
    if (!result) return ticketDenied(res);
    res.json(result);
  }));

  targetApp.put('/api/tickets/:id', tenantRoute(async (req, res) => {
    const access = await ticketScope(req, true);
    if (!access) return ticketDenied(res);
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { id } = req.params;
    if (!validateBoundedText(id, 1, 200)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid ticket ID' });
    const { status, priority, assignedRepId } = validateTicketUpdatePayload(req.body);
    if (assignedRepId !== undefined && (!(await can(access.context, 'leads:reassign')) || !(await validTicketAssignee(access.context, assignedRepId)))) return ticketDenied(res);
    const updates = { ...(status !== undefined ? { status } : {}), ...(priority !== undefined ? { priority } : {}), ...(assignedRepId !== undefined ? { assignedRepId } : {}) };
    const result = await db.transaction(async tx => {
      const [ticket] = await tx.select().from(schema.tickets).where(and(eq(schema.tickets.id, id), ...access.conditions)).for('update');
      if (!ticket) return null;
      if (Object.keys(updates).length) await tx.update(schema.tickets).set(updates).where(and(eq(schema.tickets.id, id), eq(schema.tickets.tenantId, access.tenantId)));
      const replies = await tx.select().from(schema.ticketReplies).where(eq(schema.ticketReplies.ticketId, id)).orderBy(schema.ticketReplies.timestamp);
      await auditService.logCritical({
        eventType: AuditEvents.TICKET_UPDATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: access.context,
        resourceType: 'Ticket',
        resourceId: id,
        action: 'TICKET_UPDATED',
        reason: 'Support ticket updated',
        metadata: { ticketId: id, updatedFields: Object.keys(updates) },
        tx
      });
      return { ...ticket, ...updates, replies };
    });
    if (!result) return ticketDenied(res);
    res.json(result);
  }));

  // 10. Reports & Analytics (strictly tenant-scoped & awaited)
  targetApp.get('/api/reports', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const context = req.securityContext!;
    if (!(await can(context, 'leads:read')) || context.isPlatformStaff || context.impersonating) return res.status(403).json({ code: 'FORBIDDEN', error: 'Report access denied' });
    const reportNormRole = normalizeRoleName(String(context.actorRole || ''));
    if (reportNormRole === 'it' && !(await can(context, 'EDIT')) && !(await can(context, 'EXPORT'))) {
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Commercial reports require explicit authorization.' });
    }
    const scope = await getScope(context);
    if (scope === 'DENY') return res.status(403).json({ code: 'FORBIDDEN', error: 'Report access denied' });
    const stats = await calculateReports(tenantId, scope, context);
    res.json(stats);
  }));

  // 10b. Enterprise Dashboard Decision Summary (strictly tenant-scoped, RBAC-enforced, period-consistent)
  targetApp.get('/api/dashboard/summary', tenantRoute(async (req, res) => {
    const context = req.securityContext!;
    const tenantId = context.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    if (context.isPlatformStaff && !context.impersonating) {
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Tenant workspace access required' });
    }
    if (!(await can(context, 'leads:read'))) {
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Dashboard access denied' });
    }
    const scope = await getScope(context);
    if (scope === 'DENY') {
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Dashboard scope denied' });
    }

    const rawQuery = (req.query || {}) as Record<string, unknown>;
    assertAllowedKeys(rawQuery, new Set(['period', 'startDate', 'endDate']), 'dashboard summary query');

    const rawPeriod = rawQuery.period === undefined ? 'this_month' : rawQuery.period;
    if (typeof rawPeriod !== 'string' || !ALLOWED_DASHBOARD_PERIODS.has(rawPeriod)) {
      return res.status(400).json({
        code: 'VALIDATION_ERROR',
        error: 'Invalid reporting period. Allowed values: today, yesterday, last_7_days, last_30_days, this_month, previous_month, this_quarter, custom.'
      });
    }
    const periodId = rawPeriod as DashboardPeriodId;

    const rawStart = rawQuery.startDate;
    const rawEnd = rawQuery.endDate;
    if ((rawStart !== undefined && typeof rawStart !== 'string') || (rawEnd !== undefined && typeof rawEnd !== 'string')) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'startDate and endDate must be YYYY-MM-DD strings.' });
    }
    if (periodId !== 'custom' && (rawStart !== undefined || rawEnd !== undefined)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'startDate and endDate are only permitted when period=custom.' });
    }

    const [tenantRow] = await db
      .select({ id: schema.tenants.id, name: schema.tenants.name, timezone: schema.tenants.timezone })
      .from(schema.tenants)
      .where(eq(schema.tenants.id, tenantId))
      .limit(1);

    const tenantTimezone = tenantRow?.timezone || 'Asia/Kolkata';
    const resolvedPeriod = resolveDashboardPeriod(periodId, {
      timezone: tenantTimezone,
      customStartDate: typeof rawStart === 'string' ? rawStart : undefined,
      customEndDate: typeof rawEnd === 'string' ? rawEnd : undefined
    });
    if (resolvedPeriod.ok === false) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: resolvedPeriod.error });
    }

    // Build strictly scoped Drizzle predicates per domain
    const leadConditions = [eq(schema.leads.tenantId, tenantId)];
    const callConditions = [eq(schema.calls.tenantId, tenantId)];
    const userConditions = [eq(schema.users.tenantId, tenantId), eq(schema.users.isPlatformStaff, false)];
    const teamConditions = [eq(schema.teams.tenantId, tenantId)];

    if (scope === 'SELF') {
      leadConditions.push(eq(schema.leads.assignedRepId, context.actorUserId));
      callConditions.push(eq(schema.calls.repId, context.actorUserId));
      userConditions.push(eq(schema.users.id, context.actorUserId));
      if (context.actorTeamId) {
        teamConditions.push(eq(schema.teams.id, context.actorTeamId));
      }
    } else if (scope === 'TEAM' && context.actorTeamId) {
      leadConditions.push(eq(schema.leads.teamId, context.actorTeamId));
      callConditions.push(eq(schema.calls.teamId, context.actorTeamId));
      userConditions.push(eq(schema.users.teamId, context.actorTeamId));
      teamConditions.push(eq(schema.teams.id, context.actorTeamId));
    } else if (scope === 'ALL_TEAMS' && context.actorManagesTeamIds?.length) {
      leadConditions.push(inArray(schema.leads.teamId, context.actorManagesTeamIds));
      callConditions.push(inArray(schema.calls.teamId, context.actorManagesTeamIds));
      userConditions.push(inArray(schema.users.teamId, context.actorManagesTeamIds));
      teamConditions.push(inArray(schema.teams.id, context.actorManagesTeamIds));
    } else if (!['COMPANY', 'SYSTEM'].includes(scope) && !(context.isPlatformStaff && context.impersonating)) {
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Dashboard scope denied' });
    }

    const normalizedRole = normalizeRoleName(String(context.actorRole || ''));
    const isTenantAdmin = !context.isPlatformStaff && !context.impersonating && ['owner', 'it', 'cto'].includes(normalizedRole);
    const ticketAccess = await ticketScope(req);

    const [
      scopedLeadsRaw,
      scopedCallsRaw,
      earliestCallRows,
      callContactedRows,
      scopedUsersRaw,
      scopedTeamsRaw,
      scopedTicketsRaw,
      pipelineStagesCfg,
      customFieldsCfg,
      complianceRulesCfg,
      loanProductRows,
      auditCountRows
    ] = await Promise.all([
      db.select().from(schema.leads).where(and(...leadConditions)).orderBy(desc(schema.leads.createdDate), desc(schema.leads.id)),
      db
        .select()
        .from(schema.calls)
        .where(and(
          ...callConditions,
          gte(schema.calls.timestamp, resolvedPeriod.range.previousStartIso),
          lte(schema.calls.timestamp, resolvedPeriod.range.endIso)
        ))
        .orderBy(desc(schema.calls.timestamp), desc(schema.calls.id)),
      db
        .select({ minTs: sql<string | null>`min(${schema.calls.timestamp})` })
        .from(schema.calls)
        .where(and(...callConditions)),
      db
        .selectDistinct({ leadId: schema.calls.leadId })
        .from(schema.calls)
        .where(and(...callConditions)),
      db.select({
        id: schema.users.id,
        tenantId: schema.users.tenantId,
        name: schema.users.name,
        email: schema.users.email,
        role: schema.users.role,
        teamId: schema.users.teamId,
        managesTeamIds: schema.users.managesTeamIds
      }).from(schema.users).where(and(...userConditions)),
      db.select({ id: schema.teams.id }).from(schema.teams).where(and(...teamConditions)),
      // Query all scoped non-closed tickets without truncation so newer resolved/closed tickets never hide open/overdue items
      ticketAccess
        ? db
            .select()
            .from(schema.tickets)
            .where(and(...ticketAccess.conditions, sql`lower(${schema.tickets.status}) NOT IN ('resolved', 'closed')`))
            .orderBy(desc(schema.tickets.createdDate), desc(schema.tickets.id))
        : Promise.resolve([]),
      tenantConfigService.getPipelineStages(tenantId),
      tenantConfigService.getCustomFields(tenantId),
      compliancePolicyRepository.getEffectivePolicy(tenantId).catch(() => null),
      !context.isPlatformStaff && !context.impersonating
        ? db.select({ status: schema.loanProducts.status }).from(schema.loanProducts).where(eq(schema.loanProducts.tenantId, tenantId))
        : Promise.resolve(null),
      isTenantAdmin
        ? db.select({ count: sql<number>`count(*)::int` }).from(schema.auditLogs).where(eq(schema.auditLogs.tenantId, tenantId))
        : Promise.resolve(null)
    ]);

    const normalizedLeads = scopedLeadsRaw.map(normalizeImportedLead);
    const visibleLeadIds = normalizedLeads.map((l) => l.id);

    const [scopedMessagesRaw, earliestMsgRows, msgContactedRows] = visibleLeadIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(schema.messages)
            .where(and(
              eq(schema.messages.tenantId, tenantId),
              inArray(schema.messages.leadId, visibleLeadIds),
              gte(schema.messages.timestamp, resolvedPeriod.range.previousStartIso),
              lte(schema.messages.timestamp, resolvedPeriod.range.endIso)
            ))
            .orderBy(desc(schema.messages.timestamp), desc(schema.messages.id)),
          db
            .select({ minTs: sql<string | null>`min(${schema.messages.timestamp})` })
            .from(schema.messages)
            .where(and(eq(schema.messages.tenantId, tenantId), inArray(schema.messages.leadId, visibleLeadIds))),
          db
            .selectDistinct({ leadId: schema.messages.leadId })
            .from(schema.messages)
            .where(and(
              eq(schema.messages.tenantId, tenantId),
              inArray(schema.messages.leadId, visibleLeadIds),
              eq(schema.messages.direction, 'outbound')
            ))
        ])
      : [[], [], []];

    const toNullableMs = (val: string | null | undefined): number | null => {
      if (!val) return null;
      const ms = parseUtcTimestampMs(val);
      return Number.isFinite(ms) ? ms : null;
    };
    const contactedLeadIds = new Set<string>();
    for (const row of callContactedRows) {
      if (row.leadId) contactedLeadIds.add(row.leadId);
    }
    for (const row of msgContactedRows) {
      if (row.leadId) contactedLeadIds.add(row.leadId);
    }

    let loanProductsCounts: { active: number; inactive: number } | null = null;
    if (Array.isArray(loanProductRows)) {
      const canSeeInactive = normalizedRole !== 'telecaller';
      let active = 0;
      let inactive = 0;
      for (const row of loanProductRows) {
        if (row.status === 'active') active += 1;
        else if (canSeeInactive) inactive += 1;
      }
      loanProductsCounts = { active, inactive };
    }

    const actorPerm = await tenantConfigService.getEffectiveRolePermission(
      String(context.actorRole || ''),
      tenantId
    );
    const accessProfile = resolveEffectiveAccessProfile(context, actorPerm || null);
    const maskedLeadsForSummary = normalizedLeads.map((l) => applyLeadFieldPermissions(l, accessProfile));
    const maskedCallsForSummary = scopedCallsRaw.map((c) => applyCallFieldPermissions(c, accessProfile));
    const maskedMessagesForSummary = scopedMessagesRaw.map((m) => applyMessageFieldPermissions(m, accessProfile));

    const summary = computeDashboardSummary({
      tenantId,
      tenantName: tenantRow?.name || tenantId,
      timezone: tenantTimezone,
      actorRole: normalizedRole,
      actorScope: scope,
      actorUserId: context.actorUserId,
      actorName: req.user?.name || context.actorUserId,
      period: resolvedPeriod.range,
      leads: maskedLeadsForSummary as any,
      calls: maskedCallsForSummary as any,
      messages: maskedMessagesForSummary as any,
      tickets: scopedTicketsRaw.map((t) => ({ ...t, replies: [] })) as any,
      users: scopedUsersRaw as any,
      teamsCount: scopedTeamsRaw.length,
      pipelineStages: pipelineStagesCfg,
      customFieldsCount: customFieldsCfg.length,
      complianceRules: complianceRulesCfg,
      loanProductsCounts,
      recentAuditEventsCount: auditCountRows ? Number(auditCountRows[0]?.count ?? 0) : null,
      earliestCallMsOverride: toNullableMs(earliestCallRows[0]?.minTs),
      earliestMsgMsOverride: toNullableMs(earliestMsgRows[0]?.minTs),
      contactedLeadIdsOverride: contactedLeadIds
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json(summary);
  }));

  // 11. Audit Logs (Business actions)
  targetApp.get('/api/audit-logs', tenantRoute(async (req, res) => {
    const context = req.securityContext!;
    const tenantId = context.tenantId;
    if (!tenantId && !context.isPlatformStaff) return res.status(403).json({ error: 'Tenant context required' });
    assertNoQueryParams(req.query as Record<string, unknown>);

    const normalizedRole = normalizeRoleName(String(context.actorRole || ''));
    const isTenantAdmin = !context.isPlatformStaff && !context.impersonating && ['owner', 'it', 'cto'].includes(normalizedRole);
    const isPlatformManager = isVerifiedPlatformStaff(req) && (await can(context, 'platform:manage'));
    if (!isTenantAdmin && !isPlatformManager) {
      return res.status(403).json({ error: 'Forbidden: Requires admin or IT privileges' });
    }

    const conditions = [];
    if (tenantId) conditions.push(eq(schema.auditLogs.tenantId, tenantId));
    
    const logs = await db.select()
      .from(schema.auditLogs)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(schema.auditLogs.occurredAt))
      .limit(100);

    res.json(logs);
  }, true));

  // Dedicated Infrastructure Telemetry: Blocked AI Crawler attempts (separate from business audit log)
  targetApp.get('/api/crawler-telemetry', async (req, res) => {
    if (!isVerifiedPlatformStaff(req) || !(await can(req.securityContext!, 'platform:manage'))) {
      return res.status(403).json({ error: 'Forbidden: Insufficient privileges to view infrastructure telemetry.' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    const blocks = getRecentCrawlerBlocks(100);
    res.json({ count: blocks.length, blocks });
  });

  const isAdminOrPlatformAdmin = (req: express.Request): boolean => {
    if (isVerifiedPlatformStaff(req) && req.user?.role === 'platform_admin') return true;
    const normalizedRole = normalizeRoleName(String(req.securityContext?.actorRole || ''));
    return !req.securityContext?.isPlatformStaff && ['owner', 'it', 'cto'].includes(normalizedRole);
  };

  // 12. Automated Backups & Snapshots
  targetApp.get('/api/backups', tenantRoute(async (req, res) => {
    if (!isAdminOrPlatformAdmin(req)) {
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Forbidden: Requires Admin or IT role.' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    // Backups are managed externally via infrastructure. Return empty array for authorized admins.
    res.json([]);
  }));

  targetApp.post('/api/backups', rateLimiters.sensitiveAdmin, tenantRoute(async (req, res) => {
    if (!isAdminOrPlatformAdmin(req)) {
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Forbidden: Requires Admin or IT role.' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    return res.status(501).json({ code: 'NOT_IMPLEMENTED', error: 'Not Implemented: Backups are now managed by infrastructure scripts (pg_dump). Application identity no longer has backup privileges.' });
  }));

  // Admin & IT restore
  targetApp.post('/api/backups/:id/restore', rateLimiters.sensitiveAdmin, tenantRoute(async (req, res) => {
    if (!isAdminOrPlatformAdmin(req)) {
      return res.status(403).json({ code: 'FORBIDDEN', error: 'Forbidden: Requires Admin or IT role.' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!validateBoundedText(req.params.id, 1, 200)) {
      return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid backup ID' });
    }
    return res.status(501).json({ code: 'NOT_IMPLEMENTED', error: 'Not Implemented: Restores must be performed by infrastructure administrators using secure restore scripts.' });
  }));

  // Database Reset (Owner, CTO, IT only)
  targetApp.post('/api/reset-data', rateLimiters.sensitiveAdmin, tenantRoute(async (req, res) => {
    const normalizedRole = normalizeRoleName(String(req.securityContext?.actorRole || ''));
    if (req.securityContext?.isPlatformStaff || !['owner', 'it', 'cto'].includes(normalizedRole)) {
      return res.status(403).json({ error: 'Forbidden: Admin role required' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    assertEmptyBody(req.body, 'reset request');
    return res.status(501).json({ code: 'NOT_IMPLEMENTED', error: 'Database reset is not available through the application' });
  }));

  // 14. Tenant-Scoped Settings APIs (Custom Fields, Role Permissions, Pipeline Stages)
  targetApp.get('/api/settings', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);

    const canManageSettings = await can(req.securityContext!, 'MANAGE_POLICY');
    const [customFields, pipelineStages, rolePermissions] = await Promise.all([
      tenantConfigService.getCustomFields(tenantId),
      tenantConfigService.getPipelineStages(tenantId),
      canManageSettings ? tenantConfigService.getEffectiveRolePermissions(tenantId) : Promise.resolve([])
    ]);

    res.json({
      customFields,
      pipelineStages,
      rolePermissions: canManageSettings ? rolePermissions : [],
      autoAssignmentEnabled: false,
      autoAssignmentSupported: false,
      canManageSettings
    });
  }));

  targetApp.put('/api/settings/fields', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!(await can(req.securityContext!, 'MANAGE_POLICY'))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', 'Denied update to tenant custom fields', req.user, getClientIp(req), { actionType: 'MANAGE_POLICY' });
      return res.status(403).json({ error: 'Forbidden: Admin role required', code: 'FORBIDDEN' });
    }
    const customFieldsPayload = validateSettingsFieldsPayload(req.body);
    const saved = await tenantConfigService.saveCustomFields(tenantId, customFieldsPayload as any, req.securityContext!);
    res.json({ success: true, customFields: saved });
  }));

  targetApp.put('/api/settings/roles', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!(await canEditTenantRolePolicy(req.securityContext!))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', 'Denied update to tenant role permissions', req.user, getClientIp(req), { actionType: 'MANAGE_POLICY' });
      return res.status(403).json({ error: 'Forbidden: Admin role required', code: 'FORBIDDEN' });
    }
    const rolePermissionsPayload = validateSettingsRolesPayload(req.body);
    if (!(await requireFreshMfa(req, res))) return;
    const saved = await tenantConfigService.saveRolePermissions(tenantId, rolePermissionsPayload as any, req.securityContext!);
    res.json({ success: true, rolePermissions: saved });
  }));

  targetApp.put('/api/settings/pipeline', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!(await can(req.securityContext!, 'MANAGE_POLICY'))) {
      await adapterLogAudit(req, 'ACCESS_DENIED', 'Denied update to tenant pipeline stages', req.user, getClientIp(req), { actionType: 'MANAGE_POLICY' });
      return res.status(403).json({ error: 'Forbidden: Admin role required', code: 'FORBIDDEN' });
    }
    const stagesPayload = validateSettingsPipelinePayload(req.body);
    const saved = await tenantConfigService.savePipelineStages(tenantId, stagesPayload as any, req.securityContext!);
    res.json({ success: true, pipelineStages: saved });
  }));

  targetApp.put('/api/settings/auto-assignment', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext?.tenantId;
    if (!tenantId) {
      return res.status(403).json({ error: 'Tenant context required', code: 'NO_TENANT_SCOPE' });
    }
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!(await can(req.securityContext!, 'MANAGE_POLICY'))) {
      return res.status(403).json({ error: 'Forbidden: Admin role required', code: 'FORBIDDEN' });
    }
    return res.status(501).json({
      error: 'Automatic lead assignment is not enabled in this release. Manual lead assignment is active.',
      code: 'AUTO_ASSIGNMENT_UNSUPPORTED'
    });
  }));

  // 15. Audio Transcription API via aiService
  // Decoupled into 3 phases so external Gemini I/O never holds a tenant row lock or DB transaction.
  const activeAiService = options.aiService ?? aiService;
  targetApp.post(
    '/api/transcribe',
    rateLimiters.aiTranscription,
    rateLimiters.aiTranscriptionConcurrency,
    async (req, res, next) => {
      const ctx = req.securityContext;
      if (!ctx) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      if (!ctx.tenantId || !ctx.actorUserId || !ctx.sessionId || ctx.isPlatformStaff || ctx.impersonating || ctx.mfaSetupOnly) {
        return res.status(403).json({ code: 'NO_TENANT_SCOPE', error: 'Verified tenant session required' });
      }

      try {
        assertNoQueryParams(req.query as Record<string, unknown>);
        const { base64: cleanBase64, mime: audioMime } = validateTranscribePayload(req.body);

        // Step 1: Short transaction — validate tenant/actor/session/MFA, `ai:use`, and monthly quota,
        // then commit and release all locks before any external AI network I/O.
        const preflight = await withTenantTransaction(ctx.tenantId, ctx.actorUserId, async (tx) => {
          await verifyTenantAccessInTx(tx, ctx, 'share');
          return activeAiService.prepareTranscription(ctx, cleanBase64, audioMime);
        });

        if (!preflight.authorized) {
          return res.status(403).json({ error: 'AI access denied', code: 'FORBIDDEN' });
        }

        // Step 2: Execute external AI provider I/O outside any DB transaction or row lock.
        let executionResult: Awaited<ReturnType<typeof activeAiService.executeTranscriptionProvider>> | null = null;
        let executionError: unknown = null;
        try {
          executionResult = await activeAiService.executeTranscriptionProvider(cleanBase64, audioMime);
        } catch (err) {
          executionError = err;
        }

        // Step 3: Short transaction — persist AI usage ledger + audit outcome.
        if (executionResult) {
          await withTenantTransaction(ctx.tenantId, ctx.actorUserId, async (tx) => {
            await verifyTenantAccessInTx(tx, ctx, 'share');
            await activeAiService.recordTranscriptionSuccess(ctx, executionResult!);
          });
          return res.json({
            text: executionResult.text,
            model: aiConfig.models.transcription
          });
        }

        await withTenantTransaction(ctx.tenantId, ctx.actorUserId, async (tx) => {
          await verifyTenantAccessInTx(tx, ctx, 'share');
          await activeAiService.recordTranscriptionFailure(ctx, executionError);
        });
        logger.error('Audio transcription endpoint error', undefined, { route: '/api/transcribe' }, ctx);
        return res.status(503).json({
          error: 'Transcription unavailable',
          code: 'TRANSCRIPTION_FAILED'
        });
      } catch (err: any) {
        if (err instanceof AppError) {
          return next(err);
        }
        logger.error('Audio transcription endpoint error', undefined, { route: '/api/transcribe' }, ctx);
        // aiService will throw if unauthorized, quota exceeded, or provider error.
        const msg = typeof err?.message === 'string' ? err.message : '';
        if (msg.includes('Unauthorized')) {
          return res.status(403).json({ error: 'AI access denied', code: 'FORBIDDEN' });
        }
        if (msg.includes('quota exceeded')) {
          return res.status(429).json({ error: 'Monthly AI transcription quota exceeded', code: 'AI_QUOTA_EXCEEDED' });
        }
        return res.status(503).json({
          error: 'Transcription unavailable',
          code: 'TRANSCRIPTION_FAILED'
        });
      }
    }
  );

  // ==========================================
  // PLATFORM OPERATIONS (Steps 1-5)
  // ==========================================

  const isVerifiedPlatformStaff = (req: express.Request): boolean =>
    Boolean(req.securityContext?.isPlatformStaff && req.user?.isPlatformStaff === true &&
      ['platform_admin', 'platform_support', 'platform_security'].includes(req.user.role));

  // Step 1: Tenant directory and lifecycle control
  targetApp.get('/api/platform/tenants', async (req, res) => {
    if (!isVerifiedPlatformStaff(req)) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    const tenants = await db.select().from(schema.tenants);
    res.json(tenants);
  });

  targetApp.get('/api/platform/tenants/:id', async (req, res) => {
    if (!isVerifiedPlatformStaff(req)) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { id } = req.params;
    if (!validateBoundedText(id, 1, 200)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid tenant ID' });
    const tenants = await db.select().from(schema.tenants).where(eq(schema.tenants.id, id)).limit(1);
    if (!tenants.length) return res.status(404).json({ error: 'Not found' });
    res.json(tenants[0]);
  });

  targetApp.post('/api/platform/tenants/:id/suspend', rateLimiters.sensitiveAdmin, async (req, res) => {
    if (!isVerifiedPlatformStaff(req) || req.user?.role !== 'platform_admin' || !(await can(req.securityContext!, 'platform:manage'))) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    const { id } = req.params;
    if (!validateBoundedText(id, 1, 200)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid tenant ID' });
    const { reason } = validateTenantSuspendPayload(req.body);
    if (!(await requireFreshMfa(req, res))) return;
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.tenants)
        .set({
          status: 'suspended',
          suspendedAt: new Date().toISOString(),
          suspensionReason: reason || 'Suspended by platform administrator'
        })
        .where(eq(schema.tenants.id, id))
        .returning();
      if (!row) return null;
      await auditService.logCritical({
        eventType: AuditEvents.TENANT_SUSPENDED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: req.securityContext!,
        resourceType: 'Tenant',
        resourceId: id,
        action: 'TENANT_SUSPENDED',
        reason: reason || `Suspended tenant ${id}`,
        metadata: { tenantId: id },
        tx
      });
      return row;
    });
    if (!updated) return res.status(404).json({ code: 'NOT_FOUND', error: 'Tenant not found' });
    res.json({ success: true, tenant: updated });
  });

  targetApp.post('/api/platform/tenants/:id/reactivate', rateLimiters.sensitiveAdmin, async (req, res) => {
    if (!isVerifiedPlatformStaff(req) || req.user?.role !== 'platform_admin' || !(await can(req.securityContext!, 'platform:manage'))) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    assertEmptyBody(req.body, 'tenant reactivation request');
    const { id } = req.params;
    if (!validateBoundedText(id, 1, 200)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid tenant ID' });
    if (!(await requireFreshMfa(req, res))) return;
    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(schema.tenants)
        .set({ status: 'active', suspendedAt: null, suspensionReason: null })
        .where(eq(schema.tenants.id, id))
        .returning();
      if (!row) return null;
      await auditService.logCritical({
        eventType: AuditEvents.TENANT_REACTIVATED,
        outcome: AuditOutcomes.SUCCESS,
        securityContext: req.securityContext!,
        resourceType: 'Tenant',
        resourceId: id,
        action: 'TENANT_REACTIVATED',
        reason: `Reactivated tenant ${id}`,
        metadata: { tenantId: id },
        tx
      });
      return row;
    });
    if (!updated) return res.status(404).json({ code: 'NOT_FOUND', error: 'Tenant not found' });
    res.json({ success: true, tenant: updated });
  });

  // Step 2: Cross-tenant Security Operations Center
  targetApp.get('/api/platform/soc/alerts', async (req, res) => {
    if (!isVerifiedPlatformStaff(req) || !(await can(req.securityContext!, 'platform:manage'))) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    res.json([]);
  });

  // Step 3: Impersonation
  targetApp.post('/api/platform/impersonate', rateLimiters.sensitiveAdmin, async (req, res) => {
    if (!isVerifiedPlatformStaff(req) || !(await can(req.securityContext!, 'users:impersonate_tenant'))) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    // The previous stub issued a mismatched subject/session token and returned
    // a raw user row without establishing an impersonation session. Fail closed.
    return res.status(501).json({ error: 'Impersonation initiation is not enabled', code: 'IMPERSONATION_UNSUPPORTED' });
  });

  targetApp.post('/api/platform/impersonate/end', rateLimiters.sensitiveAdmin, async (req, res) => {
    if (!isVerifiedPlatformStaff(req)) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    assertEmptyBody(req.body, 'impersonation end request');
    
    // Find active session in postgres (strictly owned by caller)
    const activeRecords = await db.select().from(impersonationSessions)
      .where(
        and(
          eq(impersonationSessions.platformUserId, req.user!.id),
          eq(impersonationSessions.active, true)
        )
      )
      .limit(1);

    if (activeRecords.length > 0) {
       const active = activeRecords[0];
       await db.transaction(async (tx) => {
         await tx.update(impersonationSessions)
           .set({ active: false, endedAt: new Date().toISOString() })
           .where(eq(impersonationSessions.id, active.id));

         await auditService.logCritical({
           eventType: AuditEvents.IMPERSONATION_ENDED,
           outcome: AuditOutcomes.SUCCESS,
           securityContext: req.securityContext!,
           resourceType: 'ImpersonationSession',
           resourceId: active.id,
           action: 'IMPERSONATION_ENDED',
           reason: `Ended impersonating ${active.targetTenantName}.`,
           metadata: { targetTenantId: active.targetTenantId },
           tx
         });
       });
    }
    res.json({ success: true });
  });

  // Step 4: Billing across tenants (H01 — Fail-closed until verified payment processor & reconciled ledger exist)
  targetApp.get('/api/platform/billing', async (req, res) => {
    if (!isVerifiedPlatformStaff(req) || req.user?.role !== 'platform_admin' || !(await can(req.securityContext!, 'platform:manage'))) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    res.json([]);
  });

  targetApp.post('/api/platform/billing/:id/mark-paid', rateLimiters.sensitiveAdmin, async (req, res) => {
    if (!isVerifiedPlatformStaff(req) || req.user?.role !== 'platform_admin' || !(await can(req.securityContext!, 'platform:manage'))) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!validateBoundedText(req.params.id, 1, 200)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid invoice ID' });
    if (!(await requireFreshMfa(req, res))) return;
    // H01: No payment processor or reconciled ledger is connected. Never report a payment as settled.
    res.status(501).json({ code: 'NOT_IMPLEMENTED', error: 'Payment reconciliation is not available' });
  });

  // Step 5: Feature-flag / release control (H01 — Entitlement integrity)
  targetApp.get('/api/platform/features', async (req, res) => {
    if (!isVerifiedPlatformStaff(req) || req.user?.role !== 'platform_admin' || !(await can(req.securityContext!, 'platform:manage'))) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    res.json([]);
  });

  targetApp.put('/api/platform/features/:id', rateLimiters.sensitiveAdmin, async (req, res) => {
    if (!isVerifiedPlatformStaff(req) || req.user?.role !== 'platform_admin' || !(await can(req.securityContext!, 'platform:manage'))) return res.status(403).json({ error: 'Forbidden' });
    assertNoQueryParams(req.query as Record<string, unknown>);
    if (!validateBoundedText(req.params.id, 1, 200)) return res.status(400).json({ code: 'VALIDATION_ERROR', error: 'Invalid feature ID' });
    if (!(await requireFreshMfa(req, res))) return;
    res.status(501).json({ code: 'NOT_IMPLEMENTED', error: 'Feature mutation is not available' });
  });

  // Helper endpoint to check a flag for a specific tenant (can be called by frontend)
  targetApp.get('/api/features/check', tenantRoute(async (req, res) => {
    const tenantId = req.securityContext!.tenantId;
    if (!tenantId || req.securityContext!.isPlatformStaff) return res.status(403).json({ code: 'FORBIDDEN', error: 'Tenant context required' });
    validateFeatureCheckQuery(req.query as Record<string, unknown>);
    res.json({ ok: true });
  }));

  // =========================================================================
  // DP-CRM-002-A: AUTOMOTIVE FINANCE — LOAN PRODUCT MANAGEMENT ROUTES
  // Strictly tenant-scoped, RBAC-enforced, versioned, and critically audited.
  // =========================================================================
  targetApp.get('/api/loan-products', enforceImpersonationForRawData, tenantRoute(loanProductHandlers.list));
  targetApp.get('/api/loan-products/:id', enforceImpersonationForRawData, tenantRoute(loanProductHandlers.getById));
  targetApp.post('/api/loan-products', enforceImpersonationForRawData, tenantRoute(loanProductHandlers.create));
  targetApp.put('/api/loan-products/:id', enforceImpersonationForRawData, tenantRoute(loanProductHandlers.update));
  targetApp.post('/api/loan-products/:id/activate', enforceImpersonationForRawData, rateLimiters.sensitiveAdmin, tenantRoute(loanProductHandlers.activate));
  targetApp.post('/api/loan-products/:id/deactivate', enforceImpersonationForRawData, rateLimiters.sensitiveAdmin, tenantRoute(loanProductHandlers.deactivate));
  targetApp.get('/api/loan-products/:id/revisions', enforceImpersonationForRawData, tenantRoute(loanProductHandlers.listRevisions));
  targetApp.post('/api/loan-products/:id/revisions', enforceImpersonationForRawData, tenantRoute(loanProductHandlers.createRevision));
  targetApp.put('/api/loan-products/:id/eligibility', enforceImpersonationForRawData, tenantRoute(loanProductHandlers.updateEligibility));
  targetApp.put('/api/loan-products/:id/documents', enforceImpersonationForRawData, tenantRoute(loanProductHandlers.updateDocuments));
  targetApp.put('/api/loan-products/:id/workflow', enforceImpersonationForRawData, tenantRoute(loanProductHandlers.updateWorkflow));

  // DP-CRM-002-B02: customer-anchored profile and enquiry operations.
  // tenantRoute revalidates session and actor and serializes tenant mutations before JSON commit.
  targetApp.get('/api/leads/:leadId/financial-profile', tenantRoute(financialProfilingHandlers.getProfile));
  targetApp.post('/api/leads/:leadId/financial-profile', tenantRoute(financialProfilingHandlers.createProfile));
  targetApp.put('/api/leads/:leadId/financial-profile', tenantRoute(financialProfilingHandlers.updateProfile));
  targetApp.get('/api/leads/:leadId/loan-enquiries', tenantRoute(financialProfilingHandlers.listEnquiries));
  targetApp.post('/api/leads/:leadId/loan-enquiries', tenantRoute(financialProfilingHandlers.createEnquiry));
  targetApp.get('/api/leads/:leadId/loan-enquiries/:enquiryId', tenantRoute(financialProfilingHandlers.getEnquiry));
  targetApp.put('/api/leads/:leadId/loan-enquiries/:enquiryId', tenantRoute(financialProfilingHandlers.updateEnquiry));

  // DP-CRM-002-B03: customer employment and income profiling operations.
  targetApp.get('/api/leads/:leadId/financial-profile/incomes', tenantRoute(financialProfilingHandlers.listIncomes));
  targetApp.post('/api/leads/:leadId/financial-profile/incomes', tenantRoute(financialProfilingHandlers.createIncome));
  targetApp.get('/api/leads/:leadId/financial-profile/incomes/:incomeId', tenantRoute(financialProfilingHandlers.getIncome));
  targetApp.put('/api/leads/:leadId/financial-profile/incomes/:incomeId', tenantRoute(financialProfilingHandlers.updateIncome));
  targetApp.post('/api/leads/:leadId/financial-profile/incomes/:incomeId/deactivate', tenantRoute(financialProfilingHandlers.deactivateIncome));
  targetApp.post('/api/leads/:leadId/financial-profile/incomes/:incomeId/reactivate', tenantRoute(financialProfilingHandlers.reactivateIncome));
  targetApp.post('/api/leads/:leadId/financial-profile/incomes/:incomeId/set-primary', tenantRoute(financialProfilingHandlers.setPrimaryIncome));

  // DP-CRM-002-B04: customer financial obligations and existing loan profiling operations.
  targetApp.get('/api/leads/:leadId/financial-profile/obligations', tenantRoute(financialProfilingHandlers.listObligations));
  targetApp.post('/api/leads/:leadId/financial-profile/obligations', tenantRoute(financialProfilingHandlers.createObligation));
  targetApp.get('/api/leads/:leadId/financial-profile/obligations/:obligationId', tenantRoute(financialProfilingHandlers.getObligation));
  targetApp.put('/api/leads/:leadId/financial-profile/obligations/:obligationId', tenantRoute(financialProfilingHandlers.updateObligation));
  targetApp.post('/api/leads/:leadId/financial-profile/obligations/:obligationId/deactivate', tenantRoute(financialProfilingHandlers.deactivateObligation));
  targetApp.post('/api/leads/:leadId/financial-profile/obligations/:obligationId/reactivate', tenantRoute(financialProfilingHandlers.reactivateObligation));
  targetApp.post('/api/leads/:leadId/financial-profile/obligations/:obligationId/close', tenantRoute(financialProfilingHandlers.closeObligation));

  // 404 handler for API routes
  targetApp.all('/api/*', (req, res, next) => {
    next(new AppError('NOT_FOUND', 404, `Route ${req.method} ${req.path} not found`));
  });

  // Global Error Handler
  targetApp.use(globalErrorHandler);

  return { rateLimiters, config: rlConfig };
}

async function startServer() {
  if (isAiStudioPreview(process.env) && !process.env.REDIS_URL?.trim()) {
    // Managed AI Studio preview sandboxes do not run a Redis instance; override
    // preview-injected Redis requirement flags so dev server boots cleanly with MemoryStore.
    if (process.env.RATE_LIMIT_REQUIRE_REDIS === 'true') {
      process.env.RATE_LIMIT_REQUIRE_REDIS = 'false';
    }
    if (process.env.RATE_LIMIT_STORE === 'redis') {
      process.env.RATE_LIMIT_STORE = 'memory';
    }
  }
  await configureApp(app);

  const httpServer = createHttpServer(app);
  let viteServer: { close: () => Promise<void> } | null = null;

  // Vite middleware for development & static serving for production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const disableHmrAndWs = isAiStudioPreview(process.env) || process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: disableHmrAndWs
        ? { middlewareMode: true, hmr: false, ws: false, watch: null }
        : { middlewareMode: true, hmr: { server: httpServer } },
      appType: 'spa',
    });
    viteServer = vite;
    app.use(vite.middlewares);
  } else {
    mountProductionUi(app);
  }

  const serverPort = resolveServerPort(process.env, process.argv);
  httpServer.listen(serverPort, '0.0.0.0', () => {
    console.log(`[INIT] Server running on http://0.0.0.0:${serverPort}`);
  });

  let shuttingDown = false;
  const gracefulShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[SHUTDOWN] Received ${signal}; closing server and database connections...`);
    httpServer.close(() => {});
    try {
      if (viteServer) {
        await viteServer.close();
      }
      await closeDatabaseConnections();
    } catch (err) {
      console.error('[SHUTDOWN] Error closing server resources:', err);
    }
    process.exit(0);
  };

  process.once('SIGTERM', () => { void gracefulShutdown('SIGTERM'); });
  process.once('SIGINT', () => { void gracefulShutdown('SIGINT'); });
}

if (process.env.DIALPULSE_NO_AUTOSTART !== 'true') {
  startServer().catch(err => { console.error(err); process.exit(1); });
}
