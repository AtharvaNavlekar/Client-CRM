// Offline maintenance command. Stop API/worker writes and back up before use.
// Default verifies decryptability without mutation; --apply rewrites old-key ciphertext.
import { db, closeDatabaseConnections } from '../server/db/client';
import { mfaFactors, users } from '../server/db/schema';
import { eq } from 'drizzle-orm';
import { mfaKey, previousMfaKey, decryptWithRotation, encryptFactor } from '../server/security/totp';

async function run() {
  const current = mfaKey(), previous = previousMfaKey();
  if (!current || !previous || current.equals(previous)) throw new Error('Distinct current and previous MFA keys are required');
  const apply = process.argv.includes('--apply');
  let affected = 0;
  // Per-user locking matches enrollment, login and refresh. Do not run while
  // any old-key writer remains active. Output counts only, never identities.
  const rows = await db.select({ userId: mfaFactors.userId }).from(mfaFactors);
  for (const row of rows) {
    const changed = await db.transaction(async tx => {
      await tx.select({ id: users.id }).from(users).where(eq(users.id, row.userId)).for('update');
      const [factor] = await tx.select().from(mfaFactors).where(eq(mfaFactors.userId, row.userId));
      if (!factor) return false;
      const active = decryptWithRotation(factor.encryptedSecret, row.userId, current, previous);
      const pending = factor.pendingEncryptedSecret ? decryptWithRotation(factor.pendingEncryptedSecret, row.userId, current, previous) : null;
      if (!active.needsRotation && !pending?.needsRotation) return false;
      if (apply) await tx.update(mfaFactors).set({
        encryptedSecret: active.needsRotation ? encryptFactor(active.secret, row.userId, current) : factor.encryptedSecret,
        pendingEncryptedSecret: pending?.needsRotation ? encryptFactor(pending.secret, row.userId, current) : factor.pendingEncryptedSecret
      }).where(eq(mfaFactors.userId, row.userId));
      return true;
    });
    if (changed) affected++;
  }
  console.log('MFA key rotation:', apply ? 'applied' : 'dry run', 'factors inspected:', rows.length, 'requiring rotation:', affected);
}
run().catch(() => { console.error('MFA key rotation failed. Retain both keys and inspect protected diagnostics.'); process.exitCode = 1; }).finally(() => closeDatabaseConnections());
