# DP-CRM-002-B03 — Employment & Income Profiling

## 1. Module Purpose and Boundaries

`DP-CRM-002-B03` delivers the database-backed employment, business, and income profiling module for existing customer financial profiles in DialPulse Client CRM.

- Anchors strictly to existing `leads` via `customer_financial_profiles` (zero duplicate customer tables).
- Reuses `customer_income_employment` introduced in migration `0009` and extends it additively via migration `0011_income_employment_profiling.sql`.
- Supports salaried, self-employed professional, self-employed business owner, corporate, partnership, pension, rental, and other income categories.
- **Explicit non-goals (out of scope for B03):** FOIR, DTI, LTV, EMI estimation, lender eligibility decisions, Aadhaar/PAN/KYC document collection, bank account credentials, credit bureau integrations, and new UI screens or sidebar modules.

## 2. Database Schema & Additive Migration (`0011_income_employment_profiling.sql`)

Generated directly via `drizzle-kit generate` with zero RLS weakening and zero drift (`node scripts/prepare-financial-migration.mjs` verified):

- Added `income_known boolean NOT NULL DEFAULT true` to distinguish unknown/unrecorded income (`income_known = false`, nullable gross/net) from declared zero income (`income_known = true`, `0` paise).
- Relaxed `NOT NULL` on `gross_monthly_income_minor` and `net_monthly_income_minor` strictly guarded by `cie_income_bounds_check`:
  - When `income_known = false`, both `gross_monthly_income_minor` and `net_monthly_income_minor` MUST be `NULL`.
  - When `income_known = true`, both MUST be non-null, `>= 0`, and `gross_monthly_income_minor >= net_monthly_income_minor`.
  - `annual_turnover_minor` remains optional and `>= 0`.
- Added `version integer NOT NULL DEFAULT 1` with `CHECK (version >= 1)` (`cie_version_check`) for optimistic concurrency control.
- Added `CHECK (active = true OR is_primary = false)` (`cie_primary_active_check`) so inactive income records can never hold primary status.
- Tightened `cie_tenure_bounds_check` so `current_tenure_months <= total_experience_months` whenever both values are recorded.
- Added partial unique index `idx_cie_single_active_primary` on `(tenant_id, financial_profile_id) WHERE active = true AND is_primary = true` to enforce single-active-primary uniqueness at the PostgreSQL layer even under concurrent writes.
- Preserved all 28 RLS-protected tables, all 36 security policies (`dialpulse_tenant_scope`), and all least-privilege role grants (`dialpulse_tenant_runtime` / `dialpulse_control_runtime`).

## 3. Employment & Income Categories

Allowed `employmentType` values (enforced in both TypeScript validation and PostgreSQL `CHECK` constraint):

- `salaried`
- `self_employed_professional`
- `self_employed_business`
- `corporate`
- `partnership`
- `pension`
- `rental`
- `other`

Allowed `incomeProofAvailability` declarations (metadata only — no file uploads or KYC documents):

- `not_declared`, `salary_slip_available`, `itr_available`, `bank_statement_available`, `audited_financials_available`, `other_available`.

## 4. Exact Monetary Representation & Aggregation Rules

- All monetary values use exact integer minor units (`BIGINT`, e.g. INR paise where ₹1 = 100 paise).
- Rejects negative numbers, floating-point values, unsafe integers (`!Number.isSafeInteger`), currency mismatches against the parent financial profile, and arithmetic overflow (`sumExactMinorUnits`).
- **Active Net Income Aggregation:**
  - Server-owned exclusively — client-supplied aggregate fields (e.g. `monthlyNetIncomeMinor`) are rejected with `400`.
  - Recomputed atomically inside `withTenantTransaction` under `SELECT ... FOR UPDATE` on `customer_financial_profiles`.
  - Sums ONLY active records (`active = true`) where `income_known = true` and `net_monthly_income_minor IS NOT NULL`.
  - Excludes inactive records, unknown income records, gross monthly income, and business `annual_turnover_minor` (turnover is never divided by 12 or mixed into personal net income).
  - Verifies currency uniformity across all active income rows against `customer_financial_profiles.currency`.

## 5. Primary Income Uniqueness & Lifecycle Semantics

- Creating an income record with `isPrimary: true` atomically clears any existing active primary on that profile (incrementing the cleared row's `version`) before inserting the new primary row.
- `POST .../set-primary` requires `active = true` (returns `409` for inactive records) and atomically transfers primary status under the parent profile lock.
- `POST .../deactivate` requires `active = true`, sets `active = false` and `is_primary = false`, increments `version`, and recomputes aggregate active net monthly income excluding the deactivated record.
- `POST .../reactivate` requires `active = false`, restores `active = true` with `is_primary = false` (never stealing primary from another active record), increments `version`, and recomputes aggregate totals.

## 6. Verification Status Invalidation Rule

- Any income creation, update, deactivation, reactivation, or primary reassignment on a draft profile automatically resets `customer_financial_profiles.verification_status` from `customer_confirmed` to `unverified`, increments the profile `version`, and emits a `FINANCIAL_VERIFICATION_INVALIDATED` audit event.

## 7. API Endpoints

All 7 endpoints are mounted under `tenantRoute(...)` in `server.ts`, requiring a verified tenant session, active tenant lock, live actor/session revalidation, and MFA assurance when enrolled/required:

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/leads/:leadId/financial-profile/incomes` | List bounded income records (optional `?includeInactive=true\|false`), aggregate active net income, primary ID, and profile metadata |
| `POST` | `/api/leads/:leadId/financial-profile/incomes` | Create income record (supports optional `Idempotency-Key` receipt protection) |
| `GET` | `/api/leads/:leadId/financial-profile/incomes/:incomeId` | Retrieve single income record scoped to tenant + lead + profile |
| `PUT` | `/api/leads/:leadId/financial-profile/incomes/:incomeId` | Update income record with optimistic concurrency (`version`) |
| `POST` | `/api/leads/:leadId/financial-profile/incomes/:incomeId/deactivate` | Deactivate active income record (`version`) and recompute aggregates |
| `POST` | `/api/leads/:leadId/financial-profile/incomes/:incomeId/reactivate` | Reactivate inactive income record (`version`) and recompute aggregates |
| `POST` | `/api/leads/:leadId/financial-profile/incomes/:incomeId/set-primary` | Atomically assign active income record as primary (`version`) |

## 8. RBAC & Data Privacy Boundaries

- Preserves the exact 9 canonical roles without introducing new roles.
- Enforces `EffectiveAccessProfile` commercial lead scope + explicit `financialEdit` authorization (`owner` or owner-delegated `financial:edit` without pending approval gate) on **all 7** income endpoints:
  - **Telecallers:** Denied (`403`) on all reads and writes; basic `GET /api/leads/:leadId/financial-profile` continues to exclude `monthlyNetIncomeMinor`.
  - **IT & CTO (without explicit commercial delegation + `financial:edit`):** Denied (`403`).
  - **TL / TL Head:** Denied (`403`) by default; allowed within their assigned `TEAM` / `ALL_TEAMS` lead boundary when explicitly granted `financial:edit` by Owner; immediate revocation takes effect without re-login.
  - **Platform staff (normal or impersonating):** Denied (`403`).
  - **Cross-tenant & cross-profile access:** Uniformly denied (`404`) without disclosing record existence.

## 9. Concurrency, Idempotency & Transaction Integrity

- Optimistic concurrency (`version`) enforced via `WHERE version = expectedVersion` on updates and lifecycle transitions; stale versions return `409 Conflict`.
- Concurrent mutations on the same profile serialize cleanly via `SELECT ... FOR UPDATE` on `customer_financial_profiles` inside `withTenantTransaction`.
- Optional `Idempotency-Key` / `X-Idempotency-Key` supported on `POST /api/leads/:leadId/financial-profile/incomes` via `request_receipts` (stores only `{ id, replayed: true }` with 24-hour retention; rejects mismatched payload reuse with `409 Conflict` and never stores sensitive customer income payloads).

## 10. Sanitized Audit Events

Recorded via `auditService.logCritical` with structural non-monetary metadata only (zero raw salary figures, turnover amounts, employer bank details, or KYC identifiers):

- `FINANCIAL_INCOME_VIEWED`
- `FINANCIAL_INCOME_CREATED`
- `FINANCIAL_INCOME_UPDATED`
- `FINANCIAL_INCOME_DEACTIVATED`
- `FINANCIAL_INCOME_REACTIVATED`
- `FINANCIAL_INCOME_PRIMARY_CHANGED`
- `FINANCIAL_INCOME_AGGREGATE_RECOMPUTED`
- `FINANCIAL_VERIFICATION_INVALIDATED`

## 11. Security Controls Mapped (`DP-SEC-001`)

- `SEC-01` (Access Control), `SEC-02` (IDOR/BOLA), `SEC-04` (Server-Owned Financial Calculations), `SEC-05` (Numeric Bounds & Precision), `SEC-08` (Privilege Escalation & Immediate Revocation), `SEC-14` (Parameterized Queries & Field Allowlists), `SEC-17` (PostgreSQL RLS & Least-Privilege Roles), `SEC-24` (Prototype Pollution), `SEC-29` (Mass Assignment), and Idempotency/Transaction Integrity controls.

## 12. Future Phase Boundaries

- `DP-CRM-002-B04`: Financial Obligations & Existing Liabilities
- `DP-CRM-002-B05`: Vehicle Relationship & Collateral Profiling
- `DP-CRM-002-B06+`: Revision workflows, readiness/completeness, and future explicitly approved UI/decision phases.
