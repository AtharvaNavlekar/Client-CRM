import { Job, UnrecoverableError } from 'bullmq';
import { eq, inArray, and, sql } from 'drizzle-orm';
import { BulkUpdateLeadsPayload } from '../types';
import { db } from '../../db/client';
import { leads, users, tenants } from '../../db/schema';
import { can, canManageAssignee } from '../../policy';
import { auditService } from '../../services/auditService';
import { AuditEvents, AuditOutcomes } from '../../constants/auditEvents';
import { tenantConfigService } from '../../services/tenantConfigService';
import { SecurityContext } from '../../../src/types';

export async function processBulkUpdate(job: Job<BulkUpdateLeadsPayload>) {
  const { tenantId, securityContext, leadIds, stage, assignedRepId, jobId } = job.data;

  if (!tenantId) {
    throw new UnrecoverableError('Tenant context is required for bulk update.');
  }
  if (!Array.isArray(leadIds) || leadIds.length === 0) {
    throw new UnrecoverableError('leadIds array must be non-empty.');
  }
  if (!stage && !assignedRepId) {
    throw new UnrecoverableError('At least one of stage or assignedRepId must be provided.');
  }

  // 1. Reload tenant status & actor user from DB at execution time
  const [tenantRow] = await db.select().from(tenants).where(eq(tenants.id, tenantId)).limit(1);
  if (!tenantRow || (tenantRow.status !== 'active' && tenantRow.status !== 'trial')) {
    throw new UnrecoverableError('Tenant organization is inactive or not found.');
  }

  const [actorUser] = await db.select().from(users).where(eq(users.id, securityContext.actorUserId)).limit(1);
  if (!actorUser) {
    throw new UnrecoverableError('Actor user no longer exists.');
  }

  const isPlatformStaff = Boolean(
    actorUser.isPlatformStaff ||
    ['platform_admin', 'platform_support', 'platform_security'].includes(actorUser.role)
  );
  if (!isPlatformStaff && actorUser.tenantId !== tenantId) {
    throw new UnrecoverableError('Actor user does not belong to target tenant.');
  }

  const freshContext: SecurityContext = {
    ...securityContext,
    actorUserId: actorUser.id,
    actorRole: actorUser.role,
    actorTenantId: actorUser.tenantId || undefined,
    actorTeamId: actorUser.teamId || undefined,
    actorManagesTeamIds: (actorUser.managesTeamIds as string[] | null) || undefined,
    isPlatformStaff,
    tenantId,
  };

  if (!(await can(freshContext, 'leads:update'))) {
    throw new UnrecoverableError('Authorization denied at execution time for bulk update.');
  }

  if (assignedRepId && !(await can(freshContext, 'leads:reassign'))) {
    throw new UnrecoverableError('Authorization denied at execution time for bulk reassignment.');
  }

  // 2. Validate stage against tenant effective pipeline
  let validatedStage: string | undefined = undefined;
  if (stage) {
    const trimmedStage = String(stage).trim();
    const valid = await tenantConfigService.isValidStageForTenant(tenantId, trimmedStage);
    if (!valid) {
      throw new UnrecoverableError(`Invalid pipeline stage "${trimmedStage}" for this tenant.`);
    }
    validatedStage = trimmedStage;
  }

  // 3. Validate target assignee belongs to tenant & is within actor's supervisory scope
  let targetRep: { id: string; name: string; teamId: string | null } | null = null;
  if (assignedRepId) {
    const [rep] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, assignedRepId), eq(users.tenantId, tenantId)))
      .limit(1);
    if (!rep) {
      throw new UnrecoverableError('Invalid rep ID or rep does not belong to tenant.');
    }
    if (!(await canManageAssignee(freshContext, rep))) {
      throw new UnrecoverableError('Authorization denied: target representative is outside managed team scope.');
    }
    targetRep = { id: rep.id, name: rep.name, teamId: rep.teamId || null };
  }

  // 4. Fetch target leads in tenant and enforce per-record authorization
  const tenantLeads = await db
    .select()
    .from(leads)
    .where(and(inArray(leads.id, leadIds), eq(leads.tenantId, tenantId)));

  const authorizedLeadIds: string[] = [];
  let skippedUnauthorizedCount = 0;

  for (const lead of tenantLeads) {
    const resource = {
      tenantId: lead.tenantId || undefined,
      teamId: lead.teamId ?? '',
      ownerId: lead.assignedRepId,
    };
    const canUpdate = await can(freshContext, 'leads:update', resource);
    const canReassign = !targetRep || (await can(freshContext, 'leads:reassign', resource));

    if (canUpdate && canReassign) {
      authorizedLeadIds.push(lead.id);
    } else {
      skippedUnauthorizedCount++;
    }
  }

  if (authorizedLeadIds.length === 0) {
    return {
      success: true,
      count: 0,
      skippedUnauthorizedCount,
      message: 'No authorized leads found in tenant to update.'
    };
  }

  // 5. Perform atomic update with SQL version increment and transactional critical audit
  const updateData: Record<string, any> = {
    updatedAt: new Date().toISOString(),
    version: sql`COALESCE(${leads.version}, 1) + 1`,
  };
  if (validatedStage) {
    updateData.stage = validatedStage;
  }
  if (targetRep) {
    updateData.assignedRepId = targetRep.id;
    updateData.assignedRepName = targetRep.name;
    updateData.teamId = targetRep.teamId;
  }

  await db.transaction(async (tx) => {
    await tx
      .update(leads)
      .set(updateData)
      .where(and(inArray(leads.id, authorizedLeadIds), eq(leads.tenantId, tenantId)));

    await auditService.logCritical({
      eventType: AuditEvents.BULK_LEAD_UPDATE,
      outcome: AuditOutcomes.SUCCESS,
      securityContext: freshContext,
      resourceType: 'Job',
      resourceId: jobId,
      action: 'BULK_LEAD_UPDATE',
      reason: `Background job updated ${authorizedLeadIds.length} leads (${skippedUnauthorizedCount} skipped out-of-scope).`,
      metadata: {
        jobId,
        updatedCount: authorizedLeadIds.length,
        skippedUnauthorizedCount,
        stage: validatedStage || null,
        assignedRepId: targetRep?.id || null,
        assignedTeamId: targetRep?.teamId || null,
      },
      tx,
    });
  });

  return {
    success: true,
    count: authorizedLeadIds.length,
    updatedLeadIds: authorizedLeadIds,
    skippedUnauthorizedCount,
  };
}
