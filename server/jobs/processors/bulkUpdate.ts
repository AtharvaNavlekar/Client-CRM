import { reloadJobActor } from '../authorization';
import { Job, UnrecoverableError } from 'bullmq';
import { eq, inArray, and, sql, isNull } from 'drizzle-orm';
import { BulkUpdateLeadsPayload } from '../types';
import { db, withTenantTransaction } from '../../db/client';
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
  if (!Array.isArray(leadIds) || leadIds.length === 0 || leadIds.length > 500 || leadIds.some(id => typeof id !== 'string' || !id || id.length > 200)) {
    throw new UnrecoverableError('leadIds array must be non-empty.');
  }
  if (!stage && !assignedRepId) {
    throw new UnrecoverableError('At least one of stage or assignedRepId must be provided.');
  }

  return withTenantTransaction(tenantId, securityContext.actorUserId, async tx => {
  const { actor: actorUser, context: freshContext } = await reloadJobActor(tenantId, securityContext, tx);

  if (!(await can(freshContext, 'leads:update', {}, tx))) {
    throw new UnrecoverableError('Authorization denied at execution time for bulk update.');
  }

  if (assignedRepId && !(await can(freshContext, 'leads:reassign', {}, tx))) {
    throw new UnrecoverableError('Authorization denied at execution time for bulk reassignment.');
  }

  // 2. Validate stage against tenant effective pipeline
  let validatedStage: string | undefined = undefined;
  if (stage) {
    const trimmedStage = String(stage).trim();
    const valid = await tenantConfigService.isValidStageForTenant(tenantId, trimmedStage, tx);
    if (!valid) {
      throw new UnrecoverableError(`Invalid pipeline stage "${trimmedStage}" for this tenant.`);
    }
    validatedStage = trimmedStage;
  }

  // 3. Validate target assignee belongs to tenant & is within actor's supervisory scope
  let targetRep: { id: string; name: string; teamId: string | null } | null = null;
  if (assignedRepId) {
    const [rep] = await tx
      .select()
      .from(users)
      .where(and(eq(users.id, assignedRepId), eq(users.tenantId, tenantId)))
      .limit(1).for('share');
    if (!rep) {
      throw new UnrecoverableError('Invalid rep ID or rep does not belong to tenant.');
    }
    if (!(await canManageAssignee(freshContext, rep, tx))) {
      throw new UnrecoverableError('Authorization denied: target representative is outside managed team scope.');
    }
    targetRep = { id: rep.id, name: rep.name, teamId: rep.teamId || null };
  }

  // 4. Fetch target leads in tenant and enforce per-record authorization
  const tenantLeads = await tx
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
    const canUpdate = await can(freshContext, 'leads:update', resource, tx);
    const canReassign = !targetRep || (await can(freshContext, 'leads:reassign', resource, tx));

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

  const updatedIds: string[] = [];
  {
    // Compare authorization-relevant ownership and version at write time.
    // Concurrent reassignment must not turn an earlier decision into a bypass.
    for (const lead of tenantLeads.filter(item => authorizedLeadIds.includes(item.id))) {
      const rows = await tx.update(leads).set(updateData).where(and(
        eq(leads.id, lead.id), eq(leads.tenantId, tenantId),
        eq(leads.assignedRepId, lead.assignedRepId),
        lead.teamId === null ? isNull(leads.teamId) : eq(leads.teamId, lead.teamId),
        lead.version === null ? isNull(leads.version) : eq(leads.version, lead.version)
      )).returning({ id: leads.id });
      if (rows.length) updatedIds.push(rows[0].id);
      else skippedUnauthorizedCount++;
    }

    await auditService.logCritical({
      eventType: AuditEvents.BULK_LEAD_UPDATE,
      outcome: AuditOutcomes.SUCCESS,
      securityContext: freshContext,
      resourceType: 'Job',
      resourceId: jobId,
      action: 'BULK_LEAD_UPDATE',
      reason: `Background job updated ${updatedIds.length} leads (${skippedUnauthorizedCount} skipped out-of-scope).`,
      metadata: {
        jobId,
        updatedCount: updatedIds.length,
        skippedUnauthorizedCount,
        stage: validatedStage || null,
        assignedRepId: targetRep?.id || null,
        assignedTeamId: targetRep?.teamId || null,
      },
      tx,
    });
  }

  return {
    success: true,
    count: updatedIds.length,
    updatedLeadIds: updatedIds,
    skippedUnauthorizedCount,
  };
  });
}
