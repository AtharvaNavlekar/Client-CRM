import type { RequestHandler } from 'express';
import { resolveVerifiedPreviewOriginForRequest } from '../security/runtimeEnvironment';

function canonicalOrigin(value: string): string {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid application origin');
  return url.origin;
}

// Cookie-bearing authentication routes are same-origin only. CORS is not
// a CSRF defense. Reject browser cross-site AND same-site sibling origins,
// including opaque origins. CLI clients without browser context remain
// compatible, but login/refresh still require non-simple JSON content type.
export function createAuthCsrfGuard(
  configuredOrigin = process.env.PUBLIC_APP_ORIGIN,
  env: NodeJS.ProcessEnv = process.env
): RequestHandler {
  const fixedOrigin = configuredOrigin?.trim() ? canonicalOrigin(configuredOrigin.trim()) : undefined;
  return (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const deny = () => res.status(403).json({ error: 'Cross-origin authentication request rejected', code: 'CSRF_REJECTED' });
    const site = req.get('sec-fetch-site');
    if (site !== undefined && site !== 'same-origin') return deny();

    const origin = req.get('origin');
    const referer = req.get('referer');
    if (origin !== undefined || referer !== undefined) {
      try {
        // Never trust an arbitrary X-Forwarded-Host header.
        // Only recognize a server-verified AI Studio preview origin from trusted
        // APP_URL / SHARED_APP_URL env vars when behind the local preview proxy
        // over HTTPS (`Host: localhost:3000` + exact verified `X-Forwarded-Host`).
        const host = req.get('host');
        const verifiedPreviewOrigin = fixedOrigin
          ? null
          : resolveVerifiedPreviewOriginForRequest({
              reqSecure: req.secure,
              host,
              forwardedHost: req.get('x-forwarded-host'),
              env
            });
        const expected =
          fixedOrigin ||
          verifiedPreviewOrigin ||
          (host ? canonicalOrigin(`${req.protocol}://${host}`) : undefined);
        if (!expected) return deny();
        if (origin !== undefined && origin !== expected) return deny();
        if (referer !== undefined && new URL(referer).origin !== expected) return deny();
      } catch {
        return deny();
      }
    }
    // A browser HTML form cannot submit application/json. Prevent simple
    // cross-origin POSTs even when legacy clients omit browser metadata.
    const path = req.path.toLowerCase().replace(/\/+$/, '');
    if (req.method === 'POST' && ['/login', '/refresh'].includes(path)) {
      const mediaType = req.get('content-type')?.split(';')[0].trim().toLowerCase();
      if (mediaType !== 'application/json') return deny();
    }
    return next();
  };
}
