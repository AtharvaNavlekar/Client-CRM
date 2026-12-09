import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { base32, encryptFactor, decryptFactor, totpAt, matchTotp, freshMfa, decryptWithRotation } from '../server/security/totp';
import { db, closeDatabaseConnections } from '../server/db/client';
import { users, sessions } from '../server/db/schema';
import { eq } from 'drizzle-orm';
import { hashPasswordAsync } from '../server/security/passwords';
import { createRecoveryCodes, consumeRecoveryCode } from '../server/security/recoveryCodes';
import { requiresPrivilegedMfa } from '../server/security/identity';

test('RFC TOTP vector, counter replay, encrypted factor subject binding, freshness', () => {
  const secret = Buffer.from('12345678901234567890');
  assert.equal(base32(secret), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
  assert.equal(totpAt(secret, 1), '287082');
  assert.equal(matchTotp(secret, '287082', -1, 59000), 1);
  assert.equal(matchTotp(secret, '287082', 1, 59000), null);
  assert.equal(matchTotp(secret, 'x', -1, 59000), null);
  const key = randomBytes(32), encrypted = encryptFactor(secret, 'actor-a', key);
  assert.deepEqual(decryptFactor(encrypted, 'actor-a', key), secret);
  assert.throws(() => decryptFactor(encrypted, 'actor-b', key));
  assert.throws(() => decryptFactor(encrypted, 'actor-a', randomBytes(32)));
  assert.equal(freshMfa(new Date(1000).toISOString(), 301000), true);
  assert.equal(freshMfa(new Date(1000).toISOString(), 301001), false);
  assert.equal(freshMfa(new Date(1000).toISOString(), 999), false);
});

test('MFA enrollment revokes password-only sessions, login consumes codes and step-up rejects replay', async () => {
  // Ephemeral database fixture; the API and test process must use the same key.
  assert.match(process.env.MFA_ENCRYPTION_KEY || '', /^[a-f0-9]{64}$/);
  const id = randomUUID(), email = id + '@example.test', password = randomBytes(20).toString('hex');
  const url = process.env.TEST_URL || 'http://localhost:3000';
  const request = async (path: string, body: object, token?: string) => {
    const res = await fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie') };
  };
  try {
    await db.insert(users).values({ id, email, name: 'Synthetic MFA owner', role: 'owner', tenantId: 'tenant-apex', passwordHash: await hashPasswordAsync(password), isPlatformStaff: false });
    const first = await request('/api/auth/login', { email, password });
    assert.equal(first.status, 200);
    const started = await request('/api/auth/mfa/start', { password }, first.data.token);
    assert.equal(started.status, 200);
    // Decode the setup key independently of the server encryption implementation.
    let bits = 0, value = 0; const bytes: number[] = [];
    for (const char of started.data.secret as string) {
      value = (value << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char); bits += 5;
      if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
    }
    const secret = Buffer.from(bytes), counter = Math.floor(Date.now()/30000);
    const confirmed = await request('/api/auth/mfa/confirm', { password, code: totpAt(secret, counter - 1) }, first.data.token);
    assert.equal(confirmed.status, 200);
    const codes: string[] = confirmed.data.recoveryCodes;
    assert.equal(codes.length, 8);
    const old = await fetch(url + '/api/auth/me', { headers: { Authorization: 'Bearer ' + first.data.token } });
    assert.equal(old.status, 401);
    const missing = await request('/api/auth/login', { email, password });
    assert.equal(missing.status, 401); assert.equal(missing.data.code, 'MFA_REQUIRED'); assert.equal(missing.cookie, null);
    const login = await request('/api/auth/login', { email, password, mfaCode: totpAt(secret, counter) });
    assert.equal(login.status, 200);
    const replay = await request('/api/auth/login', { email, password, mfaCode: totpAt(secret, counter) });
    assert.equal(replay.status, 401);
    const denied = await request('/api/auth/mfa/step-up', { password, code: totpAt(secret, counter) }, login.data.token);
    assert.equal(denied.status, 403);
    const step = await request('/api/auth/mfa/step-up', { password, code: totpAt(secret, counter + 1) }, login.data.token);
    assert.equal(step.status, 200);
    const recoveryAttempts = await Promise.all([request('/api/auth/login', { email, password, mfaCode: codes[0] }),request('/api/auth/login', { email, password, mfaCode: codes[0] })]);
    assert.equal(recoveryAttempts.filter(r=>r.status===200).length,1,'Concurrent recovery use must have exactly one winner');
    assert.equal(recoveryAttempts.filter(r=>r.status===401).length,1);
    const recovered = recoveryAttempts.find(r=>r.status===200)!;
    assert.equal(recovered.data.securityContext.mfaSetupOnly, true);
    assert.ok(!recovered.cookie || recovered.cookie.includes('refreshToken=;'));
    const deniedData = await fetch(url + '/api/leads', { headers: { Authorization: 'Bearer ' + recovered.data.token } });
    assert.equal(deniedData.status, 403);
    const deniedStep = await request('/api/auth/mfa/step-up', { password, code: totpAt(secret, counter + 1) }, recovered.data.token);
    assert.equal(deniedStep.status, 403);
    const oldSession = await fetch(url + '/api/auth/me', { headers: { Authorization: 'Bearer ' + login.data.token } });
    assert.equal(oldSession.status, 401);
    const reused = await request('/api/auth/login', { email, password, mfaCode: codes[0] });
    assert.equal(reused.status, 401);
    const replacement = await request('/api/auth/mfa/start', { password }, recovered.data.token);
    assert.equal(replacement.status, 200);
    let replacementBits=0,replacementValue=0;
    const replacementBytes:number[]=[];
    for (const char of replacement.data.secret as string) {
      replacementValue=(replacementValue<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(char);replacementBits+=5;
      if(replacementBits>=8){replacementBytes.push((replacementValue>>>(replacementBits-8))&255);replacementBits-=8;}
    }
    const replacementSecret=Buffer.from(replacementBytes), replacementCounter=Math.floor(Date.now()/30000);
    const replacementConfirm=await request('/api/auth/mfa/confirm',{password,code:totpAt(replacementSecret,replacementCounter-1)},recovered.data.token);
    assert.equal(replacementConfirm.status,200);
    const replacementCodes:string[]=replacementConfirm.data.recoveryCodes;
    assert.equal(replacementCodes.length,8);
    assert.equal((await request('/api/auth/login',{email,password,mfaCode:codes[1]})).status,401,'Old unused recovery code must not survive replacement');
    const relogin=await request('/api/auth/login',{email,password,mfaCode:totpAt(replacementSecret,replacementCounter)});
    assert.equal(relogin.status,200);
    const regenerated=await request('/api/auth/mfa/recovery-codes',{password,code:totpAt(replacementSecret,replacementCounter+1)},relogin.data.token);
    assert.equal(regenerated.status,200);
    assert.equal(regenerated.data.recoveryCodes.length,8);
    assert.equal((await request('/api/auth/login',{email,password,mfaCode:replacementCodes[0]})).status,401,'Regeneration invalidates prior unused recovery codes');
    const nextRecovery=await request('/api/auth/login',{email,password,mfaCode:regenerated.data.recoveryCodes[0]});
    assert.equal(nextRecovery.status,200);
    assert.equal(nextRecovery.data.securityContext.mfaSetupOnly,true);
  } finally {
    await db.delete(sessions).where(eq(sessions.userId, id));
    await db.delete(users).where(eq(users.id, id));
    await closeDatabaseConnections();
  }
});

test('recovery digests are single-use and bound to the account; privileged MFA cannot be disabled in production', () => {
  const { codes, hashes } = createRecoveryCodes('a');
  assert.equal(new Set(codes).size, 8);
  assert.ok(codes.every(code => /^[a-f0-9]{32}$/.test(code) && !hashes.includes(code)));
  const remaining = consumeRecoveryCode('a', hashes, codes[0]);
  assert.equal(remaining?.length, 7);
  assert.equal(consumeRecoveryCode('a', remaining!, codes[0]), null);
  assert.equal(consumeRecoveryCode('b', hashes, codes[0]), null);
  for (const role of ['owner', 'cto', 'it', 'platform_admin', 'platform_support', 'platform_security', 'Admin']) assert.equal(requiresPrivilegedMfa(role, { NODE_ENV: 'production' }), true);
  assert.equal(requiresPrivilegedMfa('telecaller', { NODE_ENV: 'production' }), false);
  assert.equal(requiresPrivilegedMfa('owner', { NODE_ENV: 'test' }), false);
  assert.equal(requiresPrivilegedMfa('owner', { NODE_ENV: 'test', REQUIRE_PRIVILEGED_MFA: 'true' }), true);
});

test('MFA rotation decrypts prior-key ciphertext and re-encrypts under current key', () => {
  const oldKey = randomBytes(32), current = randomBytes(32), secret = randomBytes(20);
  const original = encryptFactor(secret, 'rotation-test', oldKey);
  const decoded = decryptWithRotation(original, 'rotation-test', current, oldKey);
  assert.equal(decoded.needsRotation, true);
  assert.deepEqual(decoded.secret, secret);
  const replacement = encryptFactor(decoded.secret, 'rotation-test', current);
  assert.equal(decryptWithRotation(replacement, 'rotation-test', current).needsRotation, false);
  assert.throws(() => decryptWithRotation(original, 'another-user', current, oldKey));
  assert.throws(() => decryptWithRotation(original, 'rotation-test', current));
});
