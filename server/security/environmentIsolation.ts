import {
  classifyRuntimeEnvironment,
  isAiStudioPreview,
  isStrictProductionRuntime,
  type RuntimeEnvironment
} from './runtimeEnvironment';

export { classifyRuntimeEnvironment, type RuntimeEnvironment };

const PROD_SEGMENT_RE = /(?:^|[._/-])(prod|production)(?:$|[._/-])/i;
const PREVIEW_HOST_RE = /(?:^|[._/-])(ais-pre-|ais-dev-)/i;
const NON_PROD_DB_RE = /(?:^|[._/-])(crm_local|ais-pre-|ais-dev-)(?:$|[._/-])/i;

function parseUrlSafe(raw?: string): URL | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed);
  } catch {
    return null;
  }
}

// Compare configured endpoint identity without retaining or logging credentials.
// Reject URL fields that could redirect a connection away from the inspected host.
function resourceEndpoint(raw: string | undefined, kind: 'database' | 'redis', name: string, expected = false): string | null {
  if (!raw?.trim()) return null;
  const url = parseUrlSafe(raw);
  const schemes = kind === 'database' ? ['postgres:', 'postgresql:'] : ['redis:', 'rediss:'];
  if (!url || !schemes.includes(url.protocol) || !url.hostname || url.hash ||
      (expected && (url.username || url.password || url.search))) {
    throw new Error('[ENVIRONMENT ISOLATION ERROR] Invalid ' + name + ' resource endpoint.');
  }
  for (const key of url.searchParams.keys()) {
    if (/^(?:host|hostname|port|database|dbname|db|user|username|password|path|socket|unix_socket|service|url)$/i.test(key)) {
      throw new Error('[ENVIRONMENT ISOLATION ERROR] Connection identity overrides prohibited in ' + name + '.');
    }
  }
  let resource: string;
  try { resource = decodeURIComponent(url.pathname.slice(1)); }
  catch { throw new Error('[ENVIRONMENT ISOLATION ERROR] Invalid resource path in ' + name + '.'); }
  if (kind === 'database' && (!resource || /[\/\\\x00-\x1f]/.test(resource))) {
    throw new Error('[ENVIRONMENT ISOLATION ERROR] Explicit database name required in ' + name + '.');
  }
  if (kind === 'redis' && resource && !/^\d+$/.test(resource)) {
    throw new Error('[ENVIRONMENT ISOLATION ERROR] Invalid Redis database in ' + name + '.');
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const port = url.port || (kind === 'database' ? '5432' : '6379');
  const protocol = kind === 'database' ? 'postgresql:' : url.protocol;
  return protocol + '//' + host + ':' + port + '/' + (kind === 'redis' ? String(Number(resource || '0')) : resource);
}

function verifyResourceBinding(actual: string | null, expected: string | null, required: boolean, name: string): void {
  if (actual && ((required && !expected) || (expected && actual !== expected))) {
    throw new Error('[ENVIRONMENT ISOLATION ERROR] ' + name + ' does not match an approved resource identity.');
  }
}

export interface EnvironmentIsolationReport {
  environment: RuntimeEnvironment;
  strictProduction: boolean;
  managedPreview: boolean;
}

/**
 * H03 — Preview, staging, development and production isolation guard.
 * Fails closed when non-production runtimes point at production resources or
 * live external billing/messaging/AI providers, or when strict production
 * enables preview/dev shortcuts.
 */
export function validateEnvironmentIsolation(
  env: NodeJS.ProcessEnv = process.env
): EnvironmentIsolationReport {
  const environment = classifyRuntimeEnvironment(env);
  const managedPreview = isAiStudioPreview(env);
  const strictProduction = isStrictProductionRuntime(env);

  const dbUrls = [
    { name: 'DATABASE_URL', value: env.DATABASE_URL },
    { name: 'TENANT_DATABASE_URL', value: env.TENANT_DATABASE_URL }
  ];
  const required = env.DIALPULSE_REQUIRE_RESOURCE_BINDINGS === 'true';
  const expectedDb = resourceEndpoint(env.DIALPULSE_EXPECTED_DATABASE_URL, 'database', 'expected database', true);
  const expectedRedis = resourceEndpoint(env.DIALPULSE_EXPECTED_REDIS_URL, 'redis', 'expected Redis', true);
  for (const {name, value} of dbUrls) {
    verifyResourceBinding(resourceEndpoint(value, 'database', name), expectedDb, required, name);
  }
  verifyResourceBinding(resourceEndpoint(env.REDIS_URL, 'redis', 'REDIS_URL'), expectedRedis, required, 'REDIS_URL');
  const redisUrl = parseUrlSafe(env.REDIS_URL);
  const prodDbHost = env.PRODUCTION_DATABASE_HOST?.trim().toLowerCase();
  const prodRedisHost = env.PRODUCTION_REDIS_HOST?.trim().toLowerCase();
  const prodOrigin = env.PRODUCTION_APP_ORIGIN?.trim().toLowerCase();
  const publicOrigin = env.PUBLIC_APP_ORIGIN?.trim().toLowerCase();
  const prodStorageBucket = env.PRODUCTION_STORAGE_BUCKET?.trim().toLowerCase();
  const storageBuckets = [env.STORAGE_BUCKET, env.GCS_BUCKET, env.S3_BUCKET].map(v => v?.trim()).filter((v): v is string => Boolean(v));
  const expectedBucket = env.DIALPULSE_EXPECTED_STORAGE_BUCKET?.trim() || null;
  for (const bucket of storageBuckets) verifyResourceBinding(bucket, expectedBucket, required, 'storage bucket');
  if (env.PUBLIC_APP_ORIGIN?.trim()) {
    verifyResourceBinding(env.PUBLIC_APP_ORIGIN.trim(), env.DIALPULSE_EXPECTED_APP_ORIGIN?.trim() || null, required, 'PUBLIC_APP_ORIGIN');
  }

  if (environment === 'staging') {
    if (env.ALLOW_DEMO_USER_SWITCH === 'true' || (env.ENABLE_DEV_PROVISIONING === 'true' && env.SKIP_DEV_PROVISIONING !== 'true')) {
      throw new Error('[ENVIRONMENT ISOLATION ERROR] Demo identity and provisioning shortcuts are prohibited in staging.');
    }
  }

  if (!strictProduction) {
    // Non-production environments (local dev, test, AI Studio dev/shared previews, staging)
    // MUST NEVER target production databases, Redis, storage, or origins.
    for (const { name, value } of dbUrls) {
      const parsed = parseUrlSafe(value);
      if (!parsed) continue;
      const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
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
      const host = redisUrl.hostname.toLowerCase().replace(/\.$/, '');
      if ((prodRedisHost && host === prodRedisHost) || PROD_SEGMENT_RE.test(host)) {
        throw new Error(
          `[ENVIRONMENT ISOLATION ERROR] REDIS_URL in ${environment} runtime must not reference a production Redis instance.`
        );
      }
    }

    if (storageBuckets.some(bucket => (prodStorageBucket && bucket.toLowerCase() === prodStorageBucket) || PROD_SEGMENT_RE.test(bucket))) {
      throw new Error(
        `[ENVIRONMENT ISOLATION ERROR] Storage bucket in ${environment} runtime must not reference production storage.`
      );
    }

    if (prodOrigin && publicOrigin && publicOrigin === prodOrigin) {
      throw new Error(
        `[ENVIRONMENT ISOLATION ERROR] PUBLIC_APP_ORIGIN in ${environment} runtime must not match PRODUCTION_APP_ORIGIN.`
      );
    }

    // Managed AI Studio preview runtimes (both ais-dev- and ais-pre-) must never
    // connect to live outbound messaging, live payment gateways, or paid external AI.
    if (managedPreview) {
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
      if (env.STRIPE_SECRET_KEY?.trim() || env.RAZORPAY_KEY_SECRET?.trim()) {
        throw new Error(
          '[ENVIRONMENT ISOLATION ERROR] Live payment provider credentials are prohibited in preview runtimes.'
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
      const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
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
