#!/usr/bin/env tsx
/**
 * DP-CRM-002-B04-H01 — Safe, Idempotent, Tenant-Scoped Obligation Aggregate Reconciliation
 *
 * Recomputes persisted `customer_financial_profiles.monthly_existing_obligations_minor`
 * for current working profiles inside an RLS-enforced tenant transaction
 * (`SET LOCAL ROLE dialpulse_tenant_runtime`).
 *
 * Guarantees:
 * - Never bypasses PostgreSQL RLS or crosses tenant boundaries.
 * - Never mutates immutable `customer_financial_profile_revisions` snapshots.
 * - Defaults to `--dry-run`; requires `--apply` to persist changes.
 * - Strictly idempotent: unchanged profiles are no-ops (no version bump, no verification reset).
 * - Invalidates `customer_confirmed` verification status and emits sanitized audit events
 *   only when a profile's persisted monthly obligation total materially changes.
 * - Never prints raw customer monetary amounts or PII to stdout/stderr.
 *
 * Usage:
 *   tsx scripts/reconcile-financial-obligations.ts --tenant <tenantId> --actor <actorUserId> [--profile <profileId>] [--apply]
 */
import { withTenantTransaction, closeDatabaseConnections } from '../server/db/client';
import { initializeDatabase } from '../server/db/init';
import { financialProfilingRepository } from '../server/repositories/financialProfilingRepository';
import { auditService } from '../server/services/auditService';
import { AuditEvents, AuditOutcomes } from '../server/constants/auditEvents';
import type { SecurityContext } from '../src/types';

const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

function parseArgs(argv: string[]) {
  let tenantId = '';
  let actorUserId = '';
  let financialProfileId = '';
  let apply = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') {
      apply = true;
    } else if (arg === '--dry-run') {
      apply = false;
    } else if (arg === '--tenant' && argv[i + 1]) {
      tenantId = argv[++i];
    } else if (arg === '--actor' && argv[i + 1]) {
      actorUserId = argv[++i];
    } else if (arg === '--profile' && argv[i + 1]) {
      financialProfileId = argv[++i];
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }

  if (!SAFE_ID_RE.test(tenantId)) {
    throw new Error('A valid --tenant <tenantId> identifier is required');
  }
  if (!SAFE_ID_RE.test(actorUserId)) {
    throw new Error('A valid --actor <actorUserId> identifier is required');
  }
  if (financialProfileId && !SAFE_ID_RE.test(financialProfileId)) {
    throw new Error('Invalid --profile <profileId> identifier');
  }

  return { tenantId, actorUserId, financialProfileId: financialProfileId || null, dryRun: !apply };
}

async function main() {
  const { tenantId, actorUserId, financialProfileId, dryRun } = parseArgs(process.argv.slice(2));
  await initializeDatabase();

  const ctx: SecurityContext = {
    tenantId,
    actorUserId,
    actorRole: 'owner',
    actorTenantId: tenantId,
    isPlatformStaff: false,
    impersonating: false,
    ipAddress: '127.0.0.1',
    requestId: `reconcile_cfo_${Date.now()}`,
  };

  const summary = await withTenantTransaction(tenantId, actorUserId, async (tx) => {
    const resultSummary = financialProfileId
      ? await (async () => {
          const single = await financialProfilingRepository.reconcileProfileObligationAggregate(
            tenantId,
            financialProfileId,
            actorUserId,
            tx,
            { dryRun }
          );
          const results = single ? [single] : [];
          return {
            tenantId,
            dryRun,
            scannedCount: results.length,
            reconciledCount: results.filter((r) => r.changed).length,
            unchangedCount: results.filter((r) => !r.changed).length,
            verificationInvalidatedCount: results.filter((r) => r.verificationInvalidated).length,
            manualReviewCount: results.filter((r) => r.manualReviewRequired).length,
            results,
          };
        })()
      : await financialProfilingRepository.reconcileTenantObligationAggregates(
          tenantId,
          actorUserId,
          tx,
          { dryRun }
        );

    if (!dryRun) {
      for (const item of resultSummary.results) {
        if (!item.changed || !item.aggregate) continue;
        await auditService.logCritical({
          eventType: AuditEvents.FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED,
          outcome: AuditOutcomes.SUCCESS,
          securityContext: ctx,
          resourceType: 'CustomerFinancialProfile',
          resourceId: item.financialProfileId,
          action: 'reconcile_financial_obligations',
          metadata: {
            financialProfileId: item.financialProfileId,
            reconciliationRun: true,
            activeObligationCount: item.aggregate.activeObligationCount,
            totalObligationCount: item.aggregate.totalObligationCount,
            knownRepaymentCount: item.aggregate.knownRepaymentCount,
            unknownRepaymentCount: item.aggregate.unknownRepaymentCount,
            plannedForeclosureCount: item.aggregate.plannedForeclosureCount,
            completenessStatus: item.aggregate.completenessStatus,
            profileVersion: item.nextProfileVersion,
          },
          tx,
        });
        if (item.verificationInvalidated) {
          await auditService.logCritical({
            eventType: AuditEvents.FINANCIAL_VERIFICATION_INVALIDATED,
            outcome: AuditOutcomes.SUCCESS,
            securityContext: ctx,
            resourceType: 'CustomerFinancialProfile',
            resourceId: item.financialProfileId,
            action: 'reconcile_financial_obligations',
            metadata: {
              financialProfileId: item.financialProfileId,
              reconciliationRun: true,
              previousVerificationStatus: item.previousVerificationStatus,
              nextVerificationStatus: item.nextVerificationStatus,
            },
            tx,
          });
        }
      }
    }

    return resultSummary;
  });

  // Output strictly sanitized summary (no customer PII or raw monetary values)
  const sanitizedOutput = {
    tenantId: summary.tenantId,
    dryRun: summary.dryRun,
    scannedCount: summary.scannedCount,
    reconciledCount: summary.reconciledCount,
    unchangedCount: summary.unchangedCount,
    verificationInvalidatedCount: summary.verificationInvalidatedCount,
    manualReviewCount: summary.manualReviewCount,
    changedProfileIds: summary.results
      .filter((r) => r.changed)
      .map((r) => ({
        financialProfileId: r.financialProfileId,
        previousProfileVersion: r.previousProfileVersion,
        nextProfileVersion: r.nextProfileVersion,
        verificationInvalidated: r.verificationInvalidated,
      })),
    manualReviewProfiles: summary.results
      .filter((r) => r.manualReviewRequired)
      .map((r) => ({
        financialProfileId: r.financialProfileId,
        reviewReasons: r.reviewReasons,
      })),
  };

  console.log(JSON.stringify(sanitizedOutput, null, 2));
}

main()
  .catch((err) => {
    console.error('[reconcile-financial-obligations] Failed:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabaseConnections();
  });
