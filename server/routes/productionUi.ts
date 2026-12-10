import express from 'express';
import rateLimit from 'express-rate-limit';
import path from 'node:path';

// Only browser assets and the SPA document are public.
export function mountProductionUi(app: express.Express, distPath = path.resolve(process.cwd(), 'dist')) {
  app.use('/assets', (req, res, next) => {
    if (!/^\/[A-Za-z0-9_/-]+(?:\.[A-Za-z0-9_-]+)*\.(?:js|css|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|otf)$/i.test(req.path)) return res.sendStatus(404);
    next();
  }, express.static(path.join(distPath, 'assets'), { dotfiles: 'deny', index: false, redirect: false, fallthrough: false, immutable: true, maxAge: '1y' }));
  // Bound fallback file reads even if this router is mounted independently.
  app.get('*', rateLimit({windowMs:60_000,limit:600,standardHeaders:'draft-8',legacyHeaders:false,passOnStoreError:false}), (req, res) => {
    if (req.path !== '/index.html' && (req.path.split('/').some(part => part.startsWith('.') || part.includes('.')) || !req.accepts('html'))) return res.sendStatus(404);
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(distPath, 'index.html'));
  });
}
