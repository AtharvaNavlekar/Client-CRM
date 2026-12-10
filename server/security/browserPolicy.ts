import {
  AI_STUDIO_FRAME_ANCESTORS,
  AI_STUDIO_TRUSTED_PARENT_ORIGINS,
  classifyRuntimeEnvironment,
  isAiStudioPreview,
  isStrictProductionRuntime,
  resolveTrustedPreviewOrigins
} from './runtimeEnvironment';

export function browserPolicy(env: NodeJS.ProcessEnv = process.env) {
  const environment = classifyRuntimeEnvironment(env);
  const preview = isAiStudioPreview(env);
  // Staging must exercise the production browser policy, not dev shortcuts.
  const strict = isStrictProductionRuntime(env) || environment === 'staging';
  const origins = new Set<string>();

  const configured = env.PUBLIC_APP_ORIGIN?.trim();
  if (configured) {
    const url = new URL(configured);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      (strict && url.protocol !== 'https:') ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash
    ) {
      throw new Error('Invalid public application origin');
    }
    // Iframe parents are not API origins, even if accidentally configured.
    if (AI_STUDIO_TRUSTED_PARENT_ORIGINS.some(origin => origin === url.origin) ||
        url.hostname === 'scf.usercontent.goog' || url.hostname.endsWith('.scf.usercontent.goog')) {
      throw new Error('Iframe parent cannot be configured as a public application origin');
    }
    origins.add(url.origin);
  }

  if (!strict) {
    for (const origin of [
      'http://localhost:3000',
      'http://localhost:5173',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:5173'
    ]) {
      origins.add(origin);
    }
  }

  // CORS is independently restricted to the application's own verified preview
  // origin(s). Iframe parent origins (e.g. aistudio.google.com, ai.studio) are
  // authorized ONLY in CSP `frame-ancestors` and MUST NOT receive credentialed
  // cross-origin API access.
  if (preview) {
    for (const appOrigin of resolveTrustedPreviewOrigins(env)) {
      origins.add(appOrigin);
    }
  }

  return {
    environment,
    preview,
    strict,
    allowPreviewFraming: preview,
    allowsOrigin: (origin: string) => origins.has(origin),
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: strict ? ["'self'"] : ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'https:', 'blob:'],
      mediaSrc: ["'self'", 'blob:'],
      connectSrc: strict ? ["'self'"] : ["'self'", 'ws:', 'wss:'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: preview ? [...AI_STUDIO_FRAME_ANCESTORS] : ["'none'"],
      upgradeInsecureRequests: strict ? [] : null
    }
  };
}
