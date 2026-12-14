#!/usr/bin/env tsx
/**
 * DP-CRM-002-B04-H02 — Authorized, Resumable, Tenant-Scoped Obligation Aggregate Reconciliation
 *
 * Recomputes persisted `customer_financial_profiles.monthly_existing_obligations_minor`
 * for eligible `'draft'` working profiles inside RLS-enforced tenant transactions
 * (`SET LOCAL ROLE dialpulse_tenant_runtime`).
 *
 * Security & operational guarantees:
 * - Resolves and verifies tenant eligibility and canonical tenant `owner` actor directly from
 *   PostgreSQL BEFORE reading or mutating any financial profile (both `--dry-run` and `--apply`).
 * - Never trusts CLI-supplied roles, hardcoded ownership assertions, platform staff,
 *   cross-tenant actors, inactive accounts, or suspended tenants.
 * - Uses read-only maintenance database connection (never runs migrations or dev seeding).
 * - Processes all profiles across bounded, resumable keyset-paginated batches (`--batch-size`,
 *   `--cursor`, `--max-batches`) with no silent 1,000-profile limit.
 * - Never auto-mutates finalized (`active`) or `archived` profiles or immutable revisions.
 * - Verifies optimistic version update row counts and writes critical audit logs inside
 *   the same atomic transaction per profile.
 * - Defaults to `--dry-run`; requires `--apply` to persist changes.
 * - Never prints raw customer monetary amounts, SQL parameters, credentials, or PII.
 *
 * Usage:
 *   tsx scripts/reconcile-financial-obligations.ts \
 *     --tenant <tenantId> \
 *     --actor <actorUserId> \
 *     [--profile <profileId>] \
 *     [--batch-size <1..500>] \
 *     [--cursor <cursor>] \
 *     [--max-batches <n>] \
 *     [--dry-run | --apply]
 */
import { closeDatabaseConnections } from '../server/db/client';
import { connectDatabaseForMaintenance } from '../server/db/init';
import { isStrictProductionRuntime } from '../server/security/runtimeEnvironment';
import { SAFE_RECONCILIATION_ID_RE } from '../server/security/reconciliationAuthority';
import {
  DEFAULT_RECONCILIATION_BATCH_SIZE,
  reconcileTenantFinancialObligations,
  sanitizeReconciliationSummaryForOutput,
  validateReconciliationBatchSize,
  validateReconciliationMaxBatches,
} from '../server/services/financialObligationReconciliationService';

export interface ParsedReconciliationCliArgs {
  tenantId: string;
  actorUserId: string;
  financialProfileId: string | null;
  dryRun: boolean;
  batchSize: number;
  cursor: string | null;
  maxBatches: number | null;
}

export function parseReconciliationArgs(argv: string[]): ParsedReconciliationCliArgs {
  let tenantId = '';
  let actorUserId = '';
  let financialProfileId = '';
  let apply = false;
  let batchSize: number = DEFAULT_RECONCILIATION_BATCH_SIZE;
  let cursor: string | null = null;
  let maxBatches: number | null = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') {
      apply = true;
    } else if (arg === '--dry-run') {
      apply = false;
    } else if (arg === '--tenant') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --tenant');
      tenantId = value;
    } else if (arg === '--actor') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --actor');
      actorUserId = value;
    } else if (arg === '--profile') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --profile');
      financialProfileId = value;
    } else if (arg === '--batch-size') {
      const value = argv[++i];
      if (!value || !/^\d+$/.test(value)) {
        throw new Error('Invalid --batch-size value; expected integer 1..500');
      }
      batchSize = validateReconciliationBatchSize(Number(value));
    } else if (arg === '--cursor') {
      const value = argv[++i];
      if (!value) throw new Error('Missing value for --cursor');
      cursor = value;
    } else if (arg === '--max-batches') {
      const value = argv[++i];
      if (!value || !/^\d+$/.test(value)) {
        throw new Error('Invalid --max-batches value; expected positive integer');
      }
      maxBatches = validateReconciliationMaxBatches(Number(value));
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }

  if (!SAFE_RECONCILIATION_ID_RE.test(tenantId)) {
    throw new Error('A valid --tenant <tenantId> identifier is required');
  }
  if (!SAFE_RECONCILIATION_ID_RE.test(actorUserId)) {
    throw new Error('A valid --actor <actorUserId> identifier is required');
  }
  if (financialProfileId && !SAFE_RECONCILIATION_ID_RE.test(financialProfileId)) {
    throw new Error('Invalid --profile <profileId> identifier');
  }

  return {
    tenantId,
    actorUserId,
    financialProfileId: financialProfileId || null,
    dryRun: !apply,
    batchSize,
    cursor,
    maxBatches,
  };
}

function assertMaintenanceEnvironmentAllowed(): void {
  const isProd = process.env.NODE_ENV === 'production' || isStrictProductionRuntime();
  if (isProd && process.env.DIALPULSE_MAINTENANCE_AUTHORIZED !== 'true') {
    throw new Error(
      'Production reconciliation requires explicit DIALPULSE_MAINTENANCE_AUTHORIZED=true maintenance authorization'
    );
  }
}

function sanitizeCliErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    // Strip any potential SQL fragments or sensitive parameters; surface only safe message text
    const firstLine = err.message.split('\n')[0] || 'Reconciliation failed';
    return firstLine.slice(0, 240);
  }
  return 'Reconciliation failed';
}

async function main() {
  assertMaintenanceEnvironmentAllowed();
  const args = parseReconciliationArgs(process.argv.slice(2));
  await connectDatabaseForMaintenance();

  const summary = await reconcileTenantFinancialObligations({
    tenantId: args.tenantId,
    actorUserId: args.actorUserId,
    financialProfileId: args.financialProfileId,
    dryRun: args.dryRun,
    batchSize: args.batchSize,
    cursor: args.cursor,
    maxBatches: args.maxBatches,
    includeResults: false,
  });

  const sanitizedOutput = sanitizeReconciliationSummaryForOutput(summary);
  console.log(JSON.stringify(sanitizedOutput, null, 2));

  if (summary.failedCount > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error('[reconcile-financial-obligations] Failed:', sanitizeCliErrorMessage(err));
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDatabaseConnections().catch(() => {});
  });
