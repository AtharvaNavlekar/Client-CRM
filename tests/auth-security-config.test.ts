import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { resolveAccessTokenExpiry, resolveSigningSecret } from '../server/security/authConfig';
import { hashPassword, hashPasswordAsync, verifyLoginPassword, verifyPassword } from '../server/security/passwords';

test('JWT expiry defaults to 15 minutes and accepts bounded numeric or unit durations', () => {
  for (const value of [undefined, '', '900', '15m', '900 seconds']) assert.equal(resolveAccessTokenExpiry(value), 900);
  assert.equal(resolveAccessTokenExpiry('60s'), 60);
});

test('JWT expiry rejects invalid, unbounded and ambiguous durations', () => {
  for (const value of ['0', '901', '1h', '16m', '1ms', '-1', 'bogus', '99999999999999999999']) {
    assert.throws(() => resolveAccessTokenExpiry(value), /JWT_EXPIRY/);
  }
});

test('production signing configuration rejects missing, short and predictable placeholders', () => {
  for (const value of [undefined, '', 'short', 'x'.repeat(64), 'replace-with-a-very-long-placeholder-secret']) {
    assert.throws(() => resolveSigningSecret(value, true), /JWT_SECRET/);
  }
  const generated = randomBytes(48).toString('hex');
  assert.equal(resolveSigningSecret(generated, true), generated);
  assert.notEqual(resolveSigningSecret(undefined, false), resolveSigningSecret(undefined, false));
});

test('bcrypt creation and verification enforce the UTF-8 input limit', async () => {
  for (const value of ['x'.repeat(73), 'é'.repeat(37), '']) {
    assert.throws(() => hashPassword(value), /Invalid password/);
    await assert.rejects(hashPasswordAsync(value), /Invalid password/);
    assert.equal(await verifyLoginPassword(value, null), false);
  }
  const password = 'é'.repeat(36);
  const hash = await hashPasswordAsync(password);
  assert.equal(verifyPassword(password, hash), true);
  assert.equal(await verifyLoginPassword(password, hash), true);
  assert.equal(await verifyLoginPassword(password + 'x', hash), false);
  assert.equal(await verifyLoginPassword(password, null), false);
  assert.equal(await verifyLoginPassword('wrong', hash), false);
});
