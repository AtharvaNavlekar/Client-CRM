# Financial Obligation Aggregate Reconciliation — Operational Runbook

**Scope:** Controlled maintenance execution of `scripts/reconcile-financial-obligations.ts` to recompute persisted `customer_financial_profiles.monthly_existing_obligations_minor` for eligible `'draft'` working profiles inside PostgreSQL RLS-enforced tenant transactions.

## 1. Pre-Flight Requirements (Mandatory)

Before running reconciliation against any staging or production environment:

1. **Change Approval:** Obtain documented tenant owner authorization and maintenance change approval ticket.
2. **Verified Backup:** Take a verified PostgreSQL backup (`bun run db:backup` or managed snapshot) and confirm restore capability before `--apply`.
3. **Database Schema Readiness:** Confirm migrations `0000` through `0013` are applied and all 28 RLS-protected tables + 36 policies are active.
4. **Authorized Tenant Owner Identity:** Confirm the target `--tenant <tenantId>` has `status = 'active'` and `--actor <actorUserId>` is an active canonical `owner` belonging to that exact tenant (platform staff, non-owners, cross-tenant actors, disabled accounts, and suspended tenants are rejected automatically in both `--dry-run` and `--apply`).
5. **Maintenance Environment Boundary:** In production (`NODE_ENV=production`), execution fails closed unless `DIALPULSE_MAINTENANCE_AUTHORIZED=true` is explicitly set in the approved maintenance environment alongside `DATABASE_URL` and `TENANT_DATABASE_URL` (`dialpulse_tenant_runtime`). Never expose reconciliation as an HTTP endpoint.

## 2. Standard Execution Procedure

### Step 1 — Mandatory Dry-Run (Zero Database Mutations)
Always execute `--dry-run` first (also the default mode if omitted). `scripts/reconcile-financial-obligations.ts` uses `connectDatabaseForMaintenance()`, performing zero migrations, zero dev seeding, and zero writes during `--dry-run`:

```bash
DIALPULSE_MAINTENANCE_AUTHORIZED=true \
./node_modules/.bin/tsx scripts/reconcile-financial-obligations.ts \
  --tenant <tenantId> \
  --actor <ownerUserId> \
  --batch-size 100 \
  --dry-run
```

Inspect the sanitized JSON output:
- `scannedCount`, `reconciledCount` (profiles that *would* change), `unchangedCount`, `skippedCount` (`active`/`archived` profiles), `failedCount`, `manualReviewCount`, `verificationInvalidatedCount`, `batchesProcessed`, `nextCursor`, `completed`.
- Confirm zero unexpected `failedProfiles` (`currency_mismatch`, `arithmetic_overflow`, `invalid_monetary_value`, `database_failure`).

### Step 2 — Controlled Apply (Full or Chunked with Cursor)
For small/medium tenants (or full automated pass across >1,000 profiles):

```bash
DIALPULSE_MAINTENANCE_AUTHORIZED=true \
./node_modules/.bin/tsx scripts/reconcile-financial-obligations.ts \
  --tenant <tenantId> \
  --actor <ownerUserId> \
  --batch-size 100 \
  --apply
```

For very large tenants or bounded maintenance windows, limit batches per invocation with `--max-batches` and resume safely with `--cursor`:

```bash
# Chunk 1
DIALPULSE_MAINTENANCE_AUTHORIZED=true \
./node_modules/.bin/tsx scripts/reconcile-financial-obligations.ts \
  --tenant <tenantId> \
  --actor <ownerUserId> \
  --batch-size 200 \
  --max-batches 5 \
  --apply

# If output reports "completed": false and non-null "nextCursor", resume:
DIALPULSE_MAINTENANCE_AUTHORIZED=true \
./node_modules/.bin/tsx scripts/reconcile-financial-obligations.ts \
  --tenant <tenantId> \
  --actor <ownerUserId> \
  --batch-size 200 \
  --cursor "<nextCursor>" \
  --apply
```

Repeat until output reports `"completed": true` and `"nextCursor": null`.

### Step 3 — Single-Profile Targeted Run
To reconcile a single profile after manual review remediation:

```bash
DIALPULSE_MAINTENANCE_AUTHORIZED=true \
./node_modules/.bin/tsx scripts/reconcile-financial-obligations.ts \
  --tenant <tenantId> \
  --actor <ownerUserId> \
  --profile <financialProfileId> \
  --apply
```

## 3. Post-Run Verification & Idempotency Check

1. Re-run with `--dry-run` (or `--apply`) and confirm `reconciledCount === 0`, `failedCount === 0`, and `completed === true`.
2. Confirm sanitized critical audit logs (`FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED` and `FINANCIAL_VERIFICATION_INVALIDATED`) exist for every changed profile, attributed to the verified tenant `owner`.
3. Confirm `customer_financial_profile_revisions` rows remain completely untouched.

## 4. Handling Manual Review & Failure Codes

| Code / Reason | Meaning | Required Operator Action |
| --- | --- | --- |
| `archived_profile_inconsistent` | Archived profile total differs from active obligations; skipped safely | Do NOT auto-mutate; review via authorized business workflow only |
| `active_profile_inconsistent` | Finalized `active` profile total differs; skipped safely | Do NOT auto-mutate; follow authorized profile revision process |
| `incomplete_obligations` | Active obligation has unknown EMI or missing shared attributable share | Commercial team collects missing repayment details |
| `unresolved_special_status` | Obligation is `settled` or `written_off` | Manual underwriting/commercial review required |
| `consistency_review_required` | Outstanding > sanctioned, legacy understated primary share, or settled/active conflict | Commercial team verifies obligation figures |
| `currency_mismatch` | Obligation currency differs from profile currency | Correct invalid currency record before re-running |
| `arithmetic_overflow` / `invalid_monetary_value` | Sum exceeds safe minor-unit bounds or corrupted DB value | Escalate to database/engineering team; inspect record bounds |
| `concurrent_modification` | Concurrent user edit changed profile `version` mid-update | Safe to re-run reconciliation for that `--profile` |
| `audit_failure` / `database_failure` | Critical audit write or DB error occurred; profile update rolled back atomically | Inspect DB/audit health; re-run once database is healthy |

## 5. Privacy & Security Rules

- CLI output and audit metadata are sanitized and never print raw customer monetary amounts, balances, lender names, notes, SQL parameters, or credentials.
- Never bypass PostgreSQL RLS or execute raw `UPDATE customer_financial_profiles` SQL outside audited tenant transactions.
- Never modify `customer_financial_profile_revisions`.

### H03 maintenance safety

The operator must retain authorization throughout execution. Each profile and scan page rechecks current tenant and owner authorization; a revoked identity stops processing. A failed profile means the run is not successfully completed even if no continuation cursor remains; resolve failures and rerun from the beginning (idempotent). Unexpected CLI errors are deliberately generic; use protected operational diagnostics. The maintenance gate runs before database initialization.
