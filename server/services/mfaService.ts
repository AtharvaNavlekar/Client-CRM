import { randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { db } from '../db/client';
import { users, sessions, mfaFactors } from '../db/schema';
import { base32, encryptFactor, decryptFactor, matchTotp, freshMfa, mfaKey } from '../security/totp';
import { verifyLoginPassword } from '../security/passwords';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Result = { ok: true; verifiedAt: string | null } | { ok: false; code: string };

export async function isMfaEnabled(userId: string): Promise<boolean> {
  const [factor] = await db.select({ enabledAt: mfaFactors.enabledAt }).from(mfaFactors).where(eq(mfaFactors.userId, userId));
  return Boolean(factor?.enabledAt);
}

// Caller must hold the user's row lock. Counter consumption and session writes
// occur in the same database transaction, including across app instances.
export async function consumeLoginFactor(tx: Tx, userId: string, code: unknown): Promise<Result> {
  const [factor] = await tx.select().from(mfaFactors).where(eq(mfaFactors.userId, userId));
  if (!factor?.enabledAt) return { ok: true, verifiedAt: null };
  const key = mfaKey();
  if (!key) return { ok: false, code: 'MFA_UNAVAILABLE' };
  const now = Date.now();
  const counter = matchTotp(decryptFactor(factor.encryptedSecret, userId, key), code, factor.lastCounter, now);
  if (counter === null) return { ok: false, code: 'MFA_REQUIRED' };
  await tx.update(mfaFactors).set({ lastCounter: counter }).where(eq(mfaFactors.userId, userId));
  return { ok: true, verifiedAt: new Date(now).toISOString() };
}

async function lockedActor(tx: Tx, userId: string, sessionId: string, password: unknown) {
  const [user] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
  if (!user || !(await verifyLoginPassword(password, user.passwordHash))) return null;
  const [session] = await tx.select().from(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  if (!session || session.tenantId !== user.tenantId || new Date(session.expiresAt).getTime() <= Date.now()) return null;
  return user;
}

export async function startMfa(userId: string, sessionId: string, password: unknown) {
  const key = mfaKey();
  if (!key) return { ok: false as const, code: 'MFA_UNAVAILABLE' };
  return db.transaction(async tx => {
    const user = await lockedActor(tx, userId, sessionId, password);
    if (!user) return { ok: false as const, code: 'REAUTH_REQUIRED' };
    const [factor] = await tx.select().from(mfaFactors).where(eq(mfaFactors.userId, userId));
    if (factor?.enabledAt) return { ok: false as const, code: 'MFA_ALREADY_ENABLED' };
    const secret = randomBytes(20);
    const values = { userId, encryptedSecret: encryptFactor(secret, userId, key), enabledAt: null, pendingExpiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(), lastCounter: -1 };
    await tx.insert(mfaFactors).values(values).onConflictDoUpdate({ target: mfaFactors.userId, set: values });
    return { ok: true as const, secret: base32(secret) };
  });
}

export async function confirmMfa(userId: string, sessionId: string, password: unknown, code: unknown): Promise<Result> {
  const key = mfaKey();
  if (!key) return { ok: false, code: 'MFA_UNAVAILABLE' };
  return db.transaction(async tx => {
    if (!(await lockedActor(tx, userId, sessionId, password))) return { ok: false, code: 'REAUTH_REQUIRED' };
    const [factor] = await tx.select().from(mfaFactors).where(eq(mfaFactors.userId, userId));
    const now = Date.now();
    if (!factor || factor.enabledAt || new Date(factor.pendingExpiresAt).getTime() <= now) return { ok: false, code: 'MFA_SETUP_INVALID' };
    const counter = matchTotp(decryptFactor(factor.encryptedSecret, userId, key), code, factor.lastCounter, now);
    if (counter === null) return { ok: false, code: 'MFA_REQUIRED' };
    const at = new Date(now).toISOString();
    await tx.update(mfaFactors).set({ enabledAt: at, lastCounter: counter }).where(eq(mfaFactors.userId, userId));
    // Reauthenticate every session after enrollment; no password-only legacy
    // session can inherit the second-factor assurance.
    await tx.update(sessions).set({ revokedAt: at, revokeReason: 'mfa_enrolled' }).where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
    return { ok: true, verifiedAt: at };
  });
}

export async function stepUpMfa(userId: string, sessionId: string, password: unknown, code: unknown): Promise<Result> {
  return db.transaction(async tx => {
    if (!(await lockedActor(tx, userId, sessionId, password))) return { ok: false, code: 'REAUTH_REQUIRED' };
    const result = await consumeLoginFactor(tx, userId, code);
    if (!result.ok) return result;
    if (!result.verifiedAt) return { ok: false, code: 'MFA_ENROLLMENT_REQUIRED' };
    await tx.update(sessions).set({ mfaVerifiedAt: result.verifiedAt }).where(eq(sessions.id, sessionId));
    return result;
  });
}

// Existing authorization must run first. Production requires enrollment for
// the selected privileged mutations; development/test fixtures without MFA
// retain compatibility, while enrolled users always require fresh assurance.
export async function requireFreshMfa(req: Request, res: Response): Promise<boolean> {
  const userId = req.user?.id, sessionId = req.securityContext?.sessionId;
  if (!userId || !sessionId) { res.status(401).json({ code: 'UNAUTHORIZED', error: 'Authentication required' }); return false; }
  const enabled = await isMfaEnabled(userId);
  if (!enabled && (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test')) return true;
  if (!enabled) { res.status(403).json({ code: 'MFA_ENROLLMENT_REQUIRED', error: 'Set up authenticator MFA in Account security first' }); return false; }
  const [session] = await db.select().from(sessions).where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  if (!session || new Date(session.expiresAt).getTime() <= Date.now() || !freshMfa(session.mfaVerifiedAt)) {
    res.status(403).json({ code: 'STEP_UP_REQUIRED', error: 'Verify your password and a new authenticator code in Account security, then retry' });
    return false;
  }
  return true;
}
