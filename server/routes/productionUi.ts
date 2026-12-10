import express from 'express';
import rateLimit from 'express-rate-limit';
import path from 'node:path';

// Only browser assets and the SPA document are public.
export function mountProductionUi(app: express.Express, distPath = path.resolve(process.cwd(), 'dist')) {
  // Vite copies these reviewed public files to the dist root. Serve exact
  // names only, never the whole dist directory (which includes server code).
  for (const file of ['favicon.svg', 'favicon.ico', 'login-illustration.jpg']) {
    app.get('/' + file, rateLimit({windowMs:60_000,limit:600,standardHeaders:'draft-8',legacyHeaders:false,passOnStoreError:false}), (_req, res, next) => {
      res.sendFile(file, {root:distPath, dotfiles:'deny', maxAge:'1h'}, err => {
        if (err && !res.headersSent) res.sendStatus(404);
        else if (err) next(err);
      });
    });
  }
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
