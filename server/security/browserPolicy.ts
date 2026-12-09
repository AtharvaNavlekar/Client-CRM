export function browserPolicy(env: NodeJS.ProcessEnv = process.env) {
  const preview = Boolean(env.K_SERVICE?.startsWith('ais-pre-'));
  const strict = env.NODE_ENV === 'production' && !preview;
  const origins = new Set<string>();
  const configured = env.PUBLIC_APP_ORIGIN?.trim();
  if (configured) {
    const url = new URL(configured);
    if (!['http:', 'https:'].includes(url.protocol) || (strict && url.protocol !== 'https:') || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error('Invalid public application origin');
    origins.add(url.origin);
  }
  if (!strict) {
    for (const origin of ['http://localhost:3000','http://localhost:5173','http://127.0.0.1:3000','http://127.0.0.1:5173']) origins.add(origin);
  }
  if (preview) origins.add('https://ai.studio');
  return {
    strict,
    allowsOrigin: (origin: string) => origins.has(origin),
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: strict ? ["'self'"] : ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      scriptSrcAttr: ["'none'"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: ["'self'", "data:", "https:", "blob:"],
      mediaSrc: ["'self'", "blob:"],
      connectSrc: strict ? ["'self'"] : ["'self'", "ws:", "wss:"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: preview ? ["'self'", "https://ai.studio"] : ["'none'"],
    }
  };
}
