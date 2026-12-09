import { isManagedPreviewRuntime } from '../db/client';

export type RuntimeEnvironment = 'production' | 'preview' | 'staging' | 'development' | 'test';

const PROD_SEGMENT_RE = /(?:^|[._/-])(prod|production)(?:$|[._/-])/i;
const PREVIEW_HOST_RE = /(?:^|[._/-])(ais-pre-|ais-dev-)/i;
const NON_PROD_DB_RE = /(?:^|[._/-])(crm_local|ais-pre-)(?:$|[._/-])/i;

function parseUrlSafe(raw?: string): URL | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}

export function classifyRuntimeEnvironment(env: NodeJS.ProcessEnv = process.env): RuntimeEnvironment {
  if (isManagedPreviewRuntime(env)) return 'preview';
  const explicit = (env.APP_ENV || env.DIALPULSE_ENV || '').trim().toLowerCase();
  if (explicit === 'preview' || explicit === 'staging' || explicit === 'production' || explicit === 'development' || explicit === 'test') {
    return explicit;
  }
  const nodeEnv = (env.NODE_ENV || 'development').trim().toLowerCase();
  if (nodeEnv === 'production') return 'production';
  if (nodeEnv === 'test') return 'test';
  return 'development';
}

export interface EnvironmentIsolationReport {
  environment: RuntimeEnvironment;
  strictProduction: boolean;
  managedPreview: boolean;
}

/**
 * H03 — Preview, staging, development and production isolation guard.
 * Fails closed when non-production runtimes point at production resources or
 * live external billing/messaging providers, or when strict production enables
 * preview/dev shortcuts.
 */
export function validateEnvironmentIsolation(
  env: NodeJS.ProcessEnv = process.env
): EnvironmentIsolationReport {
  const managedPreview = isManagedPreviewRuntime(env);
  const environment = classifyRuntimeEnvironment(env);
  const strictProduction = environment === 'production' && !managedPreview;

  const dbUrls = [
    { name: 'DATABASE_URL', value: env.DATABASE_URL },
    { name: 'TENANT_DATABASE_URL', value: env.TENANT_DATABASE_URL }
  ];
  const redisUrl = parseUrlSafe(env.REDIS_URL);
  const prodDbHost = env.PRODUCTION_DATABASE_HOST?.trim().toLowerCase();
  const prodRedisHost = env.PRODUCTION_REDIS_HOST?.trim().toLowerCase();
  const prodOrigin = env.PRODUCTION_APP_ORIGIN?.trim().toLowerCase();
  const publicOrigin = env.PUBLIC_APP_ORIGIN?.trim().toLowerCase();

  if (!strictProduction) {
    // Non-production environments (development, test, preview, staging) MUST NEVER target production infrastructure.
    for (const { name, value } of dbUrls) {
      const parsed = parseUrlSafe(value);
      if (!parsed) continue;
      const host = parsed.hostname.toLowerCase();
      const dbName = parsed.pathname.replace(/^\/+/, '').toLowerCase();
      if (
        (prodDbHost && host === prodDbHost) ||
        PROD_SEGMENT_RE.test(host) ||
        PROD_SEGMENT_RE.test(dbName)
      ) {
        throw new Error(
          `[ENVIRONMENT ISOLATION ERROR] ${name} in ${environment} runtime must not reference a production database.`
        );
      }
    }

    if (redisUrl) {
      const host = redisUrl.hostname.toLowerCase();
      if ((prodRedisHost && host === prodRedisHost) || PROD_SEGMENT_RE.test(host)) {
        throw new Error(
          `[ENVIRONMENT ISOLATION ERROR] REDIS_URL in ${environment} runtime must not reference a production Redis instance.`
        );
      }
    }

    if (prodOrigin && publicOrigin && publicOrigin === prodOrigin) {
      throw new Error(
        `[ENVIRONMENT ISOLATION ERROR] PUBLIC_APP_ORIGIN in ${environment} runtime must not match PRODUCTION_APP_ORIGIN.`
      );
    }

    // Managed preview runtimes must never connect to live outbound messaging or paid external AI providers.
    if (environment === 'preview') {
      if (env.ENABLE_EXTERNAL_AI === 'true') {
        throw new Error(
          '[ENVIRONMENT ISOLATION ERROR] ENABLE_EXTERNAL_AI cannot be enabled in a preview runtime.'
        );
      }
      if (env.WHATSAPP_API_TOKEN?.trim() || env.TWILIO_AUTH_TOKEN?.trim()) {
        throw new Error(
          '[ENVIRONMENT ISOLATION ERROR] Live messaging provider credentials are prohibited in preview runtimes.'
        );
      }
    }
  } else {
    // Strict production MUST NEVER run with embedded DB, demo switching, dev seeding, or preview origins.
    if (env.USE_EMBEDDED_POSTGRES === 'true') {
      throw new Error(
        '[ENVIRONMENT ISOLATION ERROR] USE_EMBEDDED_POSTGRES cannot be enabled in production.'
      );
    }
    if (env.ALLOW_DEMO_USER_SWITCH === 'true') {
      throw new Error(
        '[ENVIRONMENT ISOLATION ERROR] ALLOW_DEMO_USER_SWITCH cannot be enabled in production.'
      );
    }
    if (env.ENABLE_DEV_PROVISIONING === 'true' && env.SKIP_DEV_PROVISIONING !== 'true') {
      throw new Error(
        '[ENVIRONMENT ISOLATION ERROR] ENABLE_DEV_PROVISIONING cannot be active in production.'
      );
    }
    if (publicOrigin && PREVIEW_HOST_RE.test(publicOrigin)) {
      throw new Error(
        '[ENVIRONMENT ISOLATION ERROR] PUBLIC_APP_ORIGIN in production must not point to a preview or development host.'
      );
    }

    const previewDbHost = env.PREVIEW_DATABASE_HOST?.trim().toLowerCase();
    const stagingDbHost = env.STAGING_DATABASE_HOST?.trim().toLowerCase();
    for (const { name, value } of dbUrls) {
      const parsed = parseUrlSafe(value);
      if (!parsed) continue;
      const host = parsed.hostname.toLowerCase();
      const dbName = parsed.pathname.replace(/^\/+/, '').toLowerCase();
      if (
        (previewDbHost && host === previewDbHost) ||
        (stagingDbHost && host === stagingDbHost) ||
        NON_PROD_DB_RE.test(host) ||
        NON_PROD_DB_RE.test(dbName)
      ) {
        throw new Error(
          `[ENVIRONMENT ISOLATION ERROR] ${name} in production must not point to a local, preview, or staging database.`
        );
      }
    }
  }

  return { environment, strictProduction, managedPreview };
}
