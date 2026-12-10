import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import path from 'node:path';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { mountProductionUi } from '../server/routes/productionUi';

test('production UI serves browser assets and never server artifacts', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'dp-ui-'));
  mkdirSync(path.join(root, 'assets'));
  writeFileSync(path.join(root, 'index.html'), '<html>Synthetic UI</html>');
  writeFileSync(path.join(root, 'assets', 'app-123.js'), '/* synthetic browser asset */');
  for (const file of ['favicon.svg', 'favicon.ico', 'login-illustration.jpg', 'private.jpg']) writeFileSync(path.join(root, file), 'synthetic asset');
  writeFileSync(path.join(root, 'server.cjs'), '/* synthetic private server */');
  writeFileSync(path.join(root, 'server.cjs.map'), '{}');
  writeFileSync(path.join(root, 'assets', 'app-123.js.map'), '{}');
  const app = express();
  mountProductionUi(app, root);
  const server = app.listen(0,'127.0.0.1');
  try {
    await new Promise<void>((resolve,reject)=>{ server.once('listening',resolve); server.once('error',reject); });
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = 'http://127.0.0.1:' + address.port;
    for (const route of ['/','/leads','/index.html','/assets/app-123.js','/favicon.svg','/favicon.ico','/login-illustration.jpg']) assert.equal((await fetch(base+route)).status,200);
    for (const route of ['/server.cjs','/server.cjs.map','/assets/app-123.js.map','/assets/../server.cjs','/missing.js','/private.jpg','/login-illustration.jpg.map']) assert.equal((await fetch(base+route)).status,404);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve=>server.close(()=>resolve()));
    rmSync(root,{recursive:true,force:true});
  }
});
