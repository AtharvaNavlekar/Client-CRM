import { test } from 'node:test';
import { bulkLeadUpdateError } from '../server/jobs/types';
import assert from 'node:assert/strict';
import { validateJsonEnvelope, validateAudioPayload, validateCompliancePatch, validateLeadComplianceFields, validateLeadOptionalFields, isBoundedNumber } from '../server/security/requestValidation';
import { browserPolicy } from '../server/security/browserPolicy';
import { authFetch } from '../src/services/api';
import { readFileSync } from 'node:fs';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { createRateLimiters, loadRateLimitConfig } from '../server/middleware/rateLimits';

test('bounded request envelope rejects pollution, depth, width, invalid text and root arrays', () => {
  assert.throws(() => validateJsonEnvelope(JSON.parse('{"nested":{"__proto__":{"x":1}}}')));
  assert.throws(() => validateJsonEnvelope(JSON.parse('{"constructor":{}}')));
  let deep: any = {}; for (let i = 0; i < 30; i++) deep = { child: deep };
  assert.throws(() => validateJsonEnvelope(deep));
  assert.throws(() => validateJsonEnvelope({ list: Array(50001).fill(0) }));
  assert.throws(() => validateJsonEnvelope({ name: 'bad\0text' }));
  assert.throws(() => validateJsonEnvelope([]));
  validateJsonEnvelope({ leads: [{ name: 'Synthetic', notes: '<literal text>' }] });
});
test('typed validation rejects coercion, invalid compliance policy, malformed preferences and spoofed audio', () => {
  for (const value of [true, [], {}, Infinity, -1, '1e99']) assert.equal(isBoundedNumber(value, 100), false);
  assert.equal(isBoundedNumber('12.5', 100), true);
  for (const value of [{ callCapDays: 0 }, { smsCapMaxAttempts: -1 }, { quietHoursEnabled: 'false' }, { quietHoursStart: '25:00' }, { timezone: 'Invalid/Zone' }, { unknown: true }]) assert.throws(() => validateCompliancePatch(value));
  validateCompliancePatch({ callCapDays: 7, timezone: 'Asia/Kolkata', quietHoursEnabled: true });
  assert.throws(() => validateLeadComplianceFields({ preferences: { isOptedOut: 'false' } }));
  assert.throws(() => validateLeadComplianceFields({ contactAttempts7d: { calls: -1 } }));
  assert.throws(() => validateAudioPayload('aHR0cHM6Ly9leGFtcGxlLmNvbQ==', 'audio/webm'));
  assert.throws(() => validateAudioPayload('abcd', 'text/html'));
  const valid = Buffer.from('1a45dfa300000000', 'hex').toString('base64');
  assert.equal(validateAudioPayload(valid, 'audio/webm').base64, valid);
});
test('production CORS/CSP require exact origins and prohibit inline scripts', () => {
  const policy = browserPolicy({ NODE_ENV: 'production', PUBLIC_APP_ORIGIN: 'https://crm.example.test' });
  assert.equal(policy.allowsOrigin('https://crm.example.test'), true);
  for (const origin of ['https://attacker.run.app','https://attacker.google.com','http://localhost:3000','null','https://crm.example.test.evil.test']) assert.equal(policy.allowsOrigin(origin), false);
  assert.deepEqual(policy.directives.scriptSrc, ["'self'"]);
  assert.deepEqual(policy.directives.frameAncestors, ["'none'"]);
  assert.throws(() => browserPolicy({ NODE_ENV: 'production', PUBLIC_APP_ORIGIN: 'http://crm.example.test' }));
});
test('browser bearer requests reject traversal and absolute destinations before fetch', async () => {
  for (const url of ['/api/../other','/api/%2e%2e/other','/api/\\evil','/api/%5cfoo','https://example.test/api/leads','/api/leads#fragment']) await assert.rejects(authFetch(url));
});
test('live API rejects malformed JSON, duplicate query parameters and unsafe payloads', async () => {
  const base = process.env.TEST_URL || 'http://127.0.0.1:3000';
  const login = await fetch(base + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'rahul@telecrm.in', password: process.env.DIALPULSE_DEV_DEMO_PASSWORD || 'password123' }) });
  assert.equal(login.status, 200);
  const { token } = await login.json();
  const request = (path: string, method: string, body?: string) => fetch(base + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body });
  for (const body of ['[]','{"name":"Synthetic","nested":{"__proto__":{"x":1}}}','{"name":','{"name":"a","phone":"9999999999","value":true}']) assert.equal((await request('/api/leads', 'POST', body)).status, 400);
  assert.equal((await request('/api/leads?stage=New&stage=Contacted','GET')).status, 400);
  assert.equal((await request('/api/messages','POST',JSON.stringify({leadId:'lead-101',text:'Synthetic',direction:'inbound'}))).status, 400);
  assert.equal((await request('/api/transcribe','POST',JSON.stringify({audioBase64:'abcd',mimeType:'text/html'}))).status, 400);
  assert.equal((await request('/api/leads?filter[stage]=New','GET')).status,400);
  assert.equal((await request('/api/leads','POST',JSON.stringify({name:'Synthetic',phone:'9999999999',source:{invalid:true}}))).status,400);
  assert.equal((await request('/api/leads', 'POST', JSON.stringify({name:'Synthetic', phone:'9999999999', email:[]}))).status, 400);
  assert.equal((await request('/api/leads/bulk-update', 'POST', JSON.stringify({leadIds:[null], stage:'New'}))).status, 400);
  assert.equal((await request('/api/leads/export?format=other', 'GET')).status, 400);
  assert.equal((await request('/api/reset-data','POST','{}')).status,501);
  const oversized = await request('/api/leads','POST',JSON.stringify({notes:'x'.repeat(5*1024*1024)}));
  assert.equal(oversized.status, 413);
});

test('all declared protected API handlers reject anonymous requests', async () => {
  const base = process.env.TEST_URL || 'http://127.0.0.1:3000';
  const source = readFileSync('server.ts','utf8');
  const publicRoutes = new Set(['/api/health','/api/auth/login','/api/auth/refresh']);
  const routes = [...source.matchAll(/targetApp\.(get|post|put|delete|patch)\(\s*['"]([^'"]+)['"]/g)]
    .filter(([, , path]) => path.startsWith('/api/') && !publicRoutes.has(path));
  assert.ok(routes.length >= 50, 'Protected route inventory unexpectedly incomplete');
  for (const [,method,path] of routes) {
    const url = base + path.replace(/:[A-Za-z][A-Za-z0-9_]*/g,'synthetic-id');
    const response = await fetch(url,{method:method.toUpperCase(),...(method==='get'?{}:{headers:{'Content-Type':'application/json'},body:'{}'})});
    assert.equal(response.status,401,method.toUpperCase()+' '+path);
    await response.arrayBuffer();
  }
});
test('bulk edit payload uses the same bounded field contract for HTTP and queued work', () => {
  const valid = { leadIds: ['synthetic-lead'], stage: 'Contacted' };
  assert.equal(bulkLeadUpdateError(valid), undefined);
  assert.equal(bulkLeadUpdateError({ leadIds: valid.leadIds, assignedRepId: 'synthetic-rep' }), undefined);
  for (const changes of [
    { leadIds: [] }, { leadIds: [false] }, { leadIds: ['  '] }, { leadIds: ['x'.repeat(201)] },
    { leadIds: Array(501).fill('synthetic') }, { stage: ['New'] }, { stage: '  ' },
    { stage: 'x'.repeat(61) }, { stage: undefined }, { assignedRepId: {} }
  ]) assert.equal(typeof bulkLeadUpdateError({ ...valid, ...changes }), 'string');
});

test('optional lead fields reject structured values and invalid confirmation types', () => {
  for (const body of [{source:{}},{assignedRepId:[]},{callbackReminder:42},{lastContactDate:{}},{confirmed:'true'},{industry:'x'.repeat(101)}]) assert.throws(()=>validateLeadOptionalFields(body));
  validateLeadOptionalFields({source:'Synthetic',industry:null,confirmed:true});
});


test('pre-authentication ingress limit blocks before expensive handler and preserves liveness', async () => {
  const cfg = loadRateLimitConfig({NODE_ENV:'test',RATE_LIMIT_STORE:'memory',RATE_LIMIT_REQUIRE_REDIS:'false',RATE_LIMIT_INGRESS_LIMIT:'2'});
  const limits = await createRateLimiters({config:cfg});
  const app=express(); let expensiveCalls=0;
  app.use(rateLimit(limits.ingressIpOptions));
  app.get('/health/live',(_req,res)=>res.sendStatus(200));
  app.post('/api/fixture',(_req,res)=>{expensiveCalls++;res.sendStatus(200);});
  const server=app.listen(0,'127.0.0.1');
  try {
    await new Promise<void>((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
    const address=server.address();assert.ok(address&&typeof address!=='string');
    const base='http://127.0.0.1:'+address.port;
    for(let i=0;i<2;i++) assert.equal((await fetch(base+'/api/fixture',{method:'POST'})).status,200);
    assert.equal((await fetch(base+'/api/fixture',{method:'POST'})).status,429);
    assert.equal(expensiveCalls,2);
    assert.equal((await fetch(base+'/health/live')).status,200);
  } finally {server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
});


test('public API handlers do not bypass authentication on other methods or protected paths', async () => {
  const base = process.env.TEST_URL || 'http://127.0.0.1:3000';
  const checks = [
    ['GET','/api/auth/login'],['GET','/api/auth/refresh'],['POST','/api/health'],
    ['GET','/api/auth/me?path=/api/health'],['GET','/api/leads?path=/api/auth/login']
  ];
  for (const [method,path] of checks) {
    const response = await fetch(base+path,{method,...(method==='POST'?{headers:{'Content-Type':'application/json'},body:'{}'}:{})});
    assert.equal(response.status,401,method+' '+path);
    await response.arrayBuffer();
  }
  assert.equal((await fetch(base+'/api/health')).status,200);
});
