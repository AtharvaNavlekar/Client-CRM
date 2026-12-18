import { randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import { db } from '../db/client';
import { sessions, users, tenants, mfaFactors } from '../db/schema';
import { generateOpaqueRefreshToken, hashToken, signAccessToken } from '../auth';
import type { UserRole } from '../../src/types';
import { classifyIdentity, requiresPrivilegedMfa } from '../security/identity';
import { parseUtcTimestampMs } from '../security/utcTimestamp';

type SessionMetadata = { ip: string; userAgent?: string };
type RotationResult =
  | { ok: true; token: string; refreshToken: string; userId: string; expiresAt: string; rememberSession: boolean }
  | { ok: false; code: 'INVALID_TOKEN' | 'TOKEN_EXPIRED' | 'TOKEN_REUSE_DETECTED' | 'TENANT_INACTIVE'; userId?: string };

// The user row is the stable serialization point across all sessions belonging
// to that user. Every rotation and explicit family revocation takes this lock
// before reading mutable session state. No process-local mutex is required.
export async function rotateRefreshSession(rawToken: string, metadata: SessionMetadata, expectedUserId?: string): Promise<RotationResult> {
  if (!/^[a-f0-9]{64}$/.test(rawToken)) return { ok: false, code: 'INVALID_TOKEN' };
  const tokenHash = hashToken(rawToken);
  return db.transaction(async (tx): Promise<RotationResult> => {
    const [candidate] = await tx.select({ id: sessions.id, userId: sessions.userId })
      .from(sessions).where(eq(sessions.refreshTokenHash, tokenHash)).limit(1);
    // A stale tab must not rotate a different account's shared browser cookie.
    // This caller-provided constraint can only narrow authorization.
    if (!candidate || (expectedUserId !== undefined && candidate.userId !== expectedUserId)) return { ok: false, code: 'INVALID_TOKEN' };

    const [user] = await tx.select().from(users).where(eq(users.id, candidate.userId)).for('update');
    if (!user) return { ok: false, code: 'INVALID_TOKEN' };

    // Re-read after obtaining the lock; another request may have rotated or revoked it.
    const [session] = await tx.select().from(sessions)
      .where(and(eq(sessions.id, candidate.id), eq(sessions.refreshTokenHash, tokenHash))).limit(1);
    if (!session || session.userId !== user.id || session.tenantId !== user.tenantId) {
      return { ok: false, code: 'INVALID_TOKEN' };
    }
    const now = new Date();
    if (session.revokedAt) {
      await tx.update(sessions).set({ revokedAt: now.toISOString(), revokeReason: 'reuse_detected' })
        .where(and(eq(sessions.userId, user.id), eq(sessions.tokenFamilyId, session.tokenFamilyId), isNull(sessions.revokedAt)));
      return { ok: false, code: 'TOKEN_REUSE_DETECTED', userId: user.id };
    }
    const expiresAtMs = parseUtcTimestampMs(session.expiresAt);
    if (!Number.isFinite(expiresAtMs) || expiresAtMs <= now.getTime()) {
      return { ok: false, code: 'TOKEN_EXPIRED' };
    }
    const [factor] = await tx.select({ enabledAt: mfaFactors.enabledAt }).from(mfaFactors).where(eq(mfaFactors.userId, user.id));
    if (session.mfaSetupOnly || ((factor?.enabledAt || requiresPrivilegedMfa(user.role)) && !session.mfaVerifiedAt)) return { ok: false, code: 'INVALID_TOKEN' };
    const identity = classifyIdentity(user);
    if (identity === 'invalid') return { ok: false, code: 'INVALID_TOKEN' };
    const platformStaff = identity === 'platform';
    if (!platformStaff) {
      if (!user.tenantId) return { ok: false, code: 'TENANT_INACTIVE' };
      const [tenant] = await tx.select({ status: tenants.status }).from(tenants).where(eq(tenants.id, user.tenantId)).limit(1);
      if (!tenant || !['active', 'trial'].includes(tenant.status)) return { ok: false, code: 'TENANT_INACTIVE' };
    }

    const refreshToken = generateOpaqueRefreshToken();
    const id = randomUUID();
    // Preserve the existing absolute deadline across every rotation.
    const expiresAt = new Date(expiresAtMs);
    // Both writes and signing are inside one transaction. An insertion/signing
    // error rolls back the old-session revocation; no partially rotated session.
    await tx.update(sessions).set({ revokedAt: now.toISOString(), revokeReason: 'rotated' })
      .where(and(eq(sessions.id, session.id), isNull(sessions.revokedAt)));
    await tx.insert(sessions).values({
      id, userId: user.id, tenantId: user.tenantId, tokenFamilyId: session.tokenFamilyId,
      refreshTokenHash: hashToken(refreshToken), createdAt: now.toISOString(), mfaVerifiedAt: session.mfaVerifiedAt,
      expiresAt: expiresAt.toISOString(), lastUsedAt: now.toISOString(), rememberSession: session.rememberSession,
      createdIp: metadata.ip, lastUsedIp: metadata.ip,
      createdUserAgent: metadata.userAgent, lastUsedUserAgent: metadata.userAgent
    });
    const token = signAccessToken({
      id: user.id, email: user.email, role: user.role as UserRole,
      tenantId: user.tenantId ?? undefined, isPlatformStaff: platformStaff
    }, id);
    return { ok: true, token, refreshToken, userId: user.id, expiresAt: expiresAt.toISOString(), rememberSession: session.rememberSession };
  });
}

// Only the verified actor's session can select a family. Revoking the whole
// family prevents a concurrent refresh from leaving a usable successor.
export async function revokeSessionFamily(userId: string, sessionId: string, reason: 'logout' | 'user_revoked'): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
    if (!user) return false;
    const [session] = await tx.select({ family: sessions.tokenFamilyId }).from(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId))).limit(1);
    if (!session) return false;
    await tx.update(sessions).set({ revokedAt: new Date().toISOString(), revokeReason: reason })
      .where(and(eq(sessions.userId, userId), eq(sessions.tokenFamilyId, session.family), isNull(sessions.revokedAt)));
    return true;
  });
}
