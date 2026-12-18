import { Job, UnrecoverableError } from 'bullmq';
import { ExportLeadsPayload } from '../types';
import { db, withTenantTransaction } from '../../db/client';
import { leads } from '../../db/schema';
import { eq, and, inArray, sql } from 'drizzle-orm';
import { can, getScope } from '../../policy';
import { auditService } from '../../services/auditService';
import { AuditEvents, AuditOutcomes } from '../../constants/auditEvents';
import { reloadJobActor } from '../authorization';

export async function processExportLeads(job: Job<ExportLeadsPayload>) {
  const { tenantId, securityContext, format, jobId } = job.data;
  return withTenantTransaction(tenantId, securityContext.actorUserId, async tx => {
  const { context } = await reloadJobActor(tenantId, securityContext, tx);
  if (!(await can(context, 'leads:export', {}, tx))) throw new UnrecoverableError('Authorization denied at execution time for EXPORT');
  const scope = await getScope(context, tx);
  const conditions = [eq(leads.tenantId, tenantId)];
  if (scope === 'SELF') conditions.push(eq(leads.assignedRepId, context.actorUserId));
  else if (scope === 'TEAM' && context.actorTeamId) conditions.push(eq(leads.teamId, context.actorTeamId));
  else if (scope === 'ALL_TEAMS' && context.actorManagesTeamIds?.length) conditions.push(inArray(leads.teamId, context.actorManagesTeamIds));
  else if (!['COMPANY', 'SYSTEM'].includes(scope)) throw new UnrecoverableError('Export scope denied');
  if (format !== 'csv' && format !== 'json') throw new UnrecoverableError('Invalid export format');
  // Export delivery is not implemented. Do not load customer records or claim
  // that an external storage URL contains a generated file.
  const [row] = await tx.select({ count: sql<number>`count(*)::int` }).from(leads).where(and(...conditions));
  await auditService.logCritical({
    eventType: AuditEvents.DATA_EXPORT_ELIGIBILITY_CHECKED, outcome: AuditOutcomes.SUCCESS,
    reason: 'Scoped export eligibility checked; no file generated',
    securityContext: context,
    metadata: { jobId, actionType: 'EXPORT', deliverySupported: false },
    tx
  });
  return { success: true, count: row?.count ?? 0, deliverySupported: false, message: 'Scoped export eligibility checked; file delivery is not implemented.' };
  });
}
