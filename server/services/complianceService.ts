import { Lead, SecurityContext, ContactFrequencyRules } from '../../src/types';
import { evaluateCompliance, ComplianceCheckResult, ComplianceEvaluationInput } from '../compliance';
import { compliancePolicyRepository } from '../repositories/compliancePolicyRepository';
import { db as pgDb } from '../db/client';
import * as schema from '../db/schema';
import { eq, and, gte, sql } from 'drizzle-orm';

/**
 * Compliance Service — the single entry point for all compliance checks.
 * 
 * Architecture:
 *   1. Fetch tenant compliance policy from repository
 *   2. Query recent call/message counts for the lead (tenant-scoped)
 *   3. Call the pure evaluateCompliance() function
 *   4. Return the result
 * 
 * All communication paths (calls, messages, bulk, import) must go through this service.
 * Platform staff and impersonating users are NOT exempt from compliance.
 */

/**
 * Count recent calls for a specific lead within the policy's rolling window.
 */
async function countRecentCalls(leadId: string, tenantId: string, windowDays: number): Promise<number> {
  const cutoffDate = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  const cutoffIso = cutoffDate.toISOString();

  try {
    const rows = await pgDb
      .select()
      .from(schema.calls)
      .where(
        and(
          eq(schema.calls.tenantId, tenantId),
          eq(schema.calls.leadId, leadId),
          gte(schema.calls.timestamp, cutoffIso)
        )
      );
    return rows.length;
  } catch {
    throw new Error('Compliance activity counts unavailable');
  }
}

/**
 * Count recent outbound messages for a specific lead and channel within the policy's rolling window.
 */
async function countRecentMessages(
  leadId: string,
  tenantId: string,
  windowDays: number,
  channel: 'whatsapp' | 'sms'
): Promise<number> {
  const cutoffDate = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
  const cutoffIso = cutoffDate.toISOString();

  try {
    const rows = await pgDb
      .select({ count: sql<number>`count(*)` })
      .from(schema.messages)
      .where(
        and(
          eq(schema.messages.tenantId, tenantId),
          eq(schema.messages.leadId, leadId),
          eq(schema.messages.direction, 'outbound'),
          sql`lower(${schema.messages.channel}) = ${channel}`,
          gte(schema.messages.timestamp, cutoffIso)
        )
      );
    return Number(rows[0]?.count || 0);
  } catch {
    throw new Error('Compliance activity counts unavailable');
  }
}

/**
 * Main compliance check function.
 * 
 * This is the ONLY function endpoints should call for compliance decisions.
 * It handles:
 *   - Policy retrieval (tenant-scoped with safe defaults)
 *   - Activity count queries (tenant-scoped from PostgreSQL)
 *   - Pure evaluation delegation
 * 
 * Platform staff cannot bypass compliance — the evaluator has no concept of
 * isPlatformStaff. Authorization and compliance are separate decisions.
 */
export async function checkLeadCompliance(
  lead: Lead,
  channel: 'Call' | 'WhatsApp' | 'SMS',
  securityContext: SecurityContext,
  tenantId?: string,
  options?: { timestamp?: Date }
): Promise<ComplianceCheckResult> {
  // Resolve effective tenant ID
  const effectiveTenantId = securityContext.tenantId;
  if (!effectiveTenantId || lead.tenantId !== effectiveTenantId || (tenantId && tenantId !== effectiveTenantId)) throw new Error('Invalid compliance tenant context');

  // 1. Fetch effective compliance policy (tenant-scoped, with safe defaults)
  const policy = await compliancePolicyRepository.getEffectivePolicy(effectiveTenantId);

  // 2. Query recent activity counts (channel-isolated so SMS cannot bypass SMS caps or pollute WhatsApp caps)
  const recentCallCount = await countRecentCalls(lead.id, effectiveTenantId, policy.callCapDays);
  const recentWhatsAppCount = await countRecentMessages(lead.id, effectiveTenantId, policy.whatsAppCapDays, 'whatsapp');
  const recentSmsDbCount = await countRecentMessages(lead.id, effectiveTenantId, policy.smsCapDays, 'sms');

  // Use the higher of database count and lead-embedded count for safety
  const effectiveCallCount = Math.max(recentCallCount, lead.contactAttempts7d?.calls || 0);
  const effectiveMsgCount = Math.max(recentWhatsAppCount, lead.contactAttempts7d?.whatsapp || 0);
  const effectiveSmsCount = Math.max(recentSmsDbCount, lead.contactAttempts7d?.sms || 0);

  // 3. Pure evaluation
  return evaluateCompliance({
    lead,
    channel,
    policy,
    recentCallCount: effectiveCallCount,
    recentMessageCount: effectiveMsgCount,
    recentSmsCount: effectiveSmsCount,
    timestamp: options?.timestamp,
  });
}

export const complianceService = {
  checkLeadCompliance,
};
