import { UnrecoverableError } from 'bullmq';
import { eq, and } from 'drizzle-orm';
import { db } from '../db/client';
import { users, tenants, jobs, tenantSettings, rolePermissions } from '../db/schema';
import { classifyIdentity } from '../security/identity';
import { normalizeRoleName } from '../services/tenantConfigService';
import type { SecurityContext } from '../../src/types';

// Redis is transport, not the authority for actor identity or tenant scope.
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function reloadJobActor(tenantId: string, queued: SecurityContext, tx: Tx) {
  if (!tenantId || !queued?.actorUserId || queued.tenantId !== tenantId) throw new UnrecoverableError('Invalid job identity.');
  const [tenant] = await tx.select({ status: tenants.status }).from(tenants).where(eq(tenants.id, tenantId)).for('update');
  if (!tenant || !['active', 'trial'].includes(tenant.status)) throw new UnrecoverableError('Tenant organization is inactive or not found.');
  const [actor] = await tx.select().from(users).where(eq(users.id, queued.actorUserId)).for('share');
  if (!actor || classifyIdentity(actor) !== 'tenant' || actor.tenantId !== tenantId) throw new UnrecoverableError('Actor user does not belong to target tenant.');
  // Serialize with settings changes and role/tenant revocation. All processor
  // permission reads and writes must use this same transaction.
  await tx.select().from(tenantSettings).where(eq(tenantSettings.tenantId, tenantId)).for('share');
  await tx.select().from(rolePermissions).where(eq(rolePermissions.role, normalizeRoleName(actor.role))).for('share');
  const context: SecurityContext = {
    ...queued,
    actorUserId: actor.id,
    actorRole: actor.role,
    actorTenantId: tenantId,
    actorTeamId: actor.teamId || undefined,
    actorManagesTeamIds: Array.isArray(actor.managesTeamIds) ? actor.managesTeamIds.filter((id): id is string => typeof id === 'string') : undefined,
    tenantId,
    isPlatformStaff: false,
    impersonating: false,
    impersonationSessionId: undefined,
    actingAsUserId: undefined
  };
  return { actor, context };
}

// A mismatched queue envelope must not execute or update another durable job.
export async function boundJob(jobId: string, queueId: string | undefined, type: string, tenantId: string, actorId: string) {
  if (!jobId || !queueId || !tenantId || !actorId) return undefined;
  const [row] = await db.select().from(jobs).where(and(
    eq(jobs.id, jobId), eq(jobs.queueJobId, queueId), eq(jobs.type, type),
    eq(jobs.tenantId, tenantId), eq(jobs.createdBy, actorId)
  )).limit(1);
  return row;
}
