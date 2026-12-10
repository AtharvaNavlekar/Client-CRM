export type RuntimeEnvironment =
  | 'local_development'
  | 'ai_studio_dev_preview'
  | 'ai_studio_shared_preview'
  | 'test'
  | 'staging'
  | 'production';

const AI_STUDIO_DEV_PREFIX = 'ais-dev-';
const AI_STUDIO_SHARED_PREFIX = 'ais-pre-';
const AI_STUDIO_PREVIEW_HOST_RE = /^ais-(?:dev|pre)-[a-z0-9-]+(?:\.[a-z0-9-]+)?\.run\.app$/i;

export const AI_STUDIO_TRUSTED_PARENT_ORIGINS = [
  'https://aistudio.google.com',
  'https://ai.studio'
] as const;

// Minimal iframe embedding allowlist for verified Google AI Studio previews.
// `https://*.scf.usercontent.goog` is retained solely because Google AI Studio
// wraps hosted applet previews inside dynamic per-session Secure Content Frame
// subdomains under `*.scf.usercontent.goog` that cannot be statically enumerated;
// broader wildcards (`*`, `*.aistudio.google.com`, `*.ai.studio`) are prohibited.
export const AI_STUDIO_FRAME_ANCESTORS = [
  "'self'",
  'https://aistudio.google.com',
  'https://ai.studio',
  'https://*.scf.usercontent.goog'
] as const;

/**
 * Single source of truth for classifying the server runtime environment.
 * Relies exclusively on trusted server-side environment variables — NEVER on
 * incoming HTTP Host headers, query parameters, or browser-controlled values.
 */
export function classifyRuntimeEnvironment(
  env: NodeJS.ProcessEnv = process.env
): RuntimeEnvironment {
  const kService = env.K_SERVICE?.trim();

  // Trusted Cloud Run service naming conventions for Google AI Studio previews.
  if (kService) {
    if (kService.startsWith(AI_STUDIO_DEV_PREFIX)) {
      return 'ai_studio_dev_preview';
    }
    if (kService.startsWith(AI_STUDIO_SHARED_PREFIX)) {
      return 'ai_studio_shared_preview';
    }
  }

  const explicit = (env.APP_ENV || env.DIALPULSE_ENV || '').trim().toLowerCase();
  if (explicit === 'ai_studio_dev_preview') return 'ai_studio_dev_preview';
  if (explicit === 'ai_studio_shared_preview' || explicit === 'preview') {
    return 'ai_studio_shared_preview';
  }
  if (explicit === 'staging') return 'staging';
  if (explicit === 'test') return 'test';
  if (explicit === 'local_development' || explicit === 'development') {
    return 'local_development';
  }
  if (explicit === 'production') return 'production';

  const nodeEnv = (env.NODE_ENV || 'development').trim().toLowerCase();
  if (nodeEnv === 'production') return 'production';
  if (nodeEnv === 'test') return 'test';
  return 'local_development';
}

export function isAiStudioDevPreview(env: NodeJS.ProcessEnv = process.env): boolean {
  return classifyRuntimeEnvironment(env) === 'ai_studio_dev_preview';
}

export function isAiStudioSharedPreview(env: NodeJS.ProcessEnv = process.env): boolean {
  return classifyRuntimeEnvironment(env) === 'ai_studio_shared_preview';
}

export function isAiStudioPreview(env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = classifyRuntimeEnvironment(env);
  return mode === 'ai_studio_dev_preview' || mode === 'ai_studio_shared_preview';
}

/**
 * Backward-compatible helper indicating whether the server is running inside a
 * Google AI Studio managed preview runtime (`ais-dev-` or `ais-pre-`).
 */
export function isManagedPreviewRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return isAiStudioPreview(env);
}

export function isStrictProductionRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return classifyRuntimeEnvironment(env) === 'production';
}

export function isLocalDevelopmentRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return classifyRuntimeEnvironment(env) === 'local_development';
}

/**
 * Extracts verified HTTPS preview app origins from trusted platform env vars
 * (`APP_URL` / `SHARED_APP_URL`) only when running inside an AI Studio preview.
 */
export function resolveTrustedPreviewOrigins(
  env: NodeJS.ProcessEnv = process.env
): string[] {
  if (!isAiStudioPreview(env)) return [];
  const results = new Set<string>();
  for (const raw of [env.APP_URL, env.SHARED_APP_URL]) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    try {
      const parsed = new URL(trimmed);
      if (
        parsed.protocol === 'https:' &&
        !parsed.username &&
        !parsed.password &&
        AI_STUDIO_PREVIEW_HOST_RE.test(parsed.hostname)
      ) {
        results.add(parsed.origin);
      }
    } catch {
      // Ignore malformed non-origin values
    }
  }
  return [...results];
}

/**
 * Verifies that an incoming request Host header strictly matches a platform-verified
 * HTTPS preview origin (`APP_URL` / `SHARED_APP_URL`). Prevents forged
 * `X-Forwarded-Proto: https` on local loopback or untrusted hosts from eliciting
 * cross-site `SameSite=None` cookies.
 */
export function isVerifiedPreviewHost(
  requestHost: string | undefined,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (!isAiStudioPreview(env) || !requestHost) return false;
  const normalizedHost = requestHost.trim().toLowerCase();
  if (!normalizedHost) return false;
  for (const origin of resolveTrustedPreviewOrigins(env)) {
    try {
      if (new URL(origin).host.toLowerCase() === normalizedHost) {
        return true;
      }
    } catch {
      // Ignore malformed origin
    }
  }
  return false;
}

export interface RefreshCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: 'strict' | 'none';
  path: '/api/auth';
  maxAge?: number;
}

/**
 * Builds HttpOnly refresh cookie attributes.
 * `SameSite=None; Secure` is emitted ONLY when ALL three conditions hold:
 * 1. The runtime is classified via trusted platform env as an AI Studio preview.
 * 2. Express determined the request arrived over HTTPS (`reqSecure === true`).
 * 3. The request Host strictly matches a verified HTTPS preview origin.
 * Strict production and local development ALWAYS enforce `SameSite=Strict`.
 */
export function buildRefreshCookieOptions(params: {
  reqSecure: boolean;
  host?: string;
  env?: NodeJS.ProcessEnv;
  maxAgeMs?: number;
}): RefreshCookieOptions {
  const env = params.env ?? process.env;
  const previewHttps =
    isAiStudioPreview(env) &&
    params.reqSecure &&
    isVerifiedPreviewHost(params.host, env);
  const strictProd = isStrictProductionRuntime(env) || classifyRuntimeEnvironment(env) === 'staging';

  const options: RefreshCookieOptions = {
    httpOnly: true,
    secure: strictProd || previewHttps || env.NODE_ENV === 'production',
    sameSite: previewHttps ? 'none' : 'strict',
    path: '/api/auth'
  };

  if (typeof params.maxAgeMs === 'number' && Number.isFinite(params.maxAgeMs) && params.maxAgeMs > 0) {
    options.maxAge = Math.floor(params.maxAgeMs);
  }

  return options;
}

/**
 * Resolves the HTTP listen port cleanly across local dev, AI Studio proxy,
 * CLI `--port` flag, and Cloud Run `PORT`.
 */
export function resolveServerPort(
  env: NodeJS.ProcessEnv = process.env,
  argv: readonly string[] = process.argv
): number {
  const parsePort = (raw?: string): number | undefined => {
    if (!raw) return undefined;
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) return undefined;
    const n = Number(trimmed);
    return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : undefined;
  };

  const portArgIdx = argv.indexOf('--port');
  if (portArgIdx !== -1) {
    const cliPort = parsePort(argv[portArgIdx + 1]);
    if (cliPort !== undefined) return cliPort;
  }

  return (
    parsePort(env.APP_PORT) ??
    parsePort(env.DEFAULT_APP_PORT) ??
    (env.NGINX_PORT ? 3000 : parsePort(env.PORT) ?? 3000)
  );
}
