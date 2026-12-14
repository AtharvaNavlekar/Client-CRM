# DP-CRM-002-B04 — Financial Obligations & Existing Loan Profiling

**Status:** Implemented on branch `feat/dp-crm-002-b04` (local verification completed; GitHub CI pending remote push)  
**Baseline Commit:** `11e6a839129c38a4e9b9452fa621974bfb17984e` (DP-CRM-002-B01, B02, B03 accepted)

## 1. Objective & Scope Boundary

`DP-CRM-002-B04` implements a secure, database-backed, exact-precision financial obligations and existing loan profiling module anchored to existing customer financial profiles (`customer_financial_profiles`).

### Explicitly In Scope
- Reusing `customer_financial_obligations` (introduced in migration `0009`) with additive migration `0012_financial_obligations_profiling.sql`.
- Normalized obligation taxonomy across four categories (`secured_loan`, `unsecured_loan`, `revolving_credit`, `other_declared`) and 23 structured obligation types.
- Borrower relationship modeling (`primary_borrower`, `co_borrower`, `joint_borrower`, `guarantor`, `other_responsible`) with explicit customer-attributable monthly repayment tracking.
- Repayment history, overdue, bounce/missed counts, restructuring, settlement, write-off, and controlled closure (`closed`, `foreclosed`) lifecycle workflows.
- Server-owned exact minor-unit aggregation (`computeObligationAggregate` + `sumExactMinorUnits`) with explicit completeness signaling (`complete`, `incomplete`, `requires_review`).
- Strict RBAC, tenant isolation, optimistic concurrency (`version`), idempotent creation (`Idempotency-Key`), verification invalidation, and sanitized audit logging.

### Explicitly Out of Scope (Deferred to Later Milestones)
- FOIR, DTI, LTV, disposable income, loan eligibility, sanction/approval decisions, credit scoring, or amortization schedules.
- Collection of loan account numbers, credit/debit card numbers, CVV/CVC, PINs, OTPs, card expiry dates, Aadhaar, PAN, or KYC documents.
- UI/sidebar/theme/layout modifications (backend API, schema, validation, security, tests, and documentation only).
- Changes to the 9 canonical RBAC roles or modification of historical migrations `0000`–`0011`.

## 2. Database Schema & Additive Migration `0012`

Reuses `customer_financial_obligations` without creating duplicate customer or obligation tables.

- **Migration File:** `server/db/migrations/0012_financial_obligations_profiling.sql`
- **Metadata:** `server/db/migrations/meta/0012_snapshot.json`, `server/db/migrations/meta/_journal.json`
- **Historical Data Preservation:** Zero table drops, column drops, truncates, or row deletes. All existing pre-0012 rows upgrade cleanly with non-destructive defaults (`obligation_category = 'other_declared'`, `borrower_relationship = 'primary_borrower'`, `information_source = 'not_recorded'`, `verification_status = 'unverified'`, `repayment_known = true`, `overdue_status = 'unknown'`, `is_restructured = false`, `is_settled = false`, `lifecycle_status = 'active'`, `version = 1`).
- **Tenant-Consistent Foreign Keys:** Added `cfo_tenant_created_by_fk` and `cfo_tenant_updated_by_fk` referencing `users(tenant_id, id)`.
- **Index:** Added `idx_cfo_tenant_profile_lifecycle (tenant_id, financial_profile_id, lifecycle_status)`.
- **PostgreSQL CHECK Constraints:**
  - `cfo_obligation_category_check`, expanded `cfo_obligation_type_check`, `cfo_borrower_relationship_check`, `cfo_information_source_check`, `cfo_verification_status_check`, `cfo_interest_rate_type_check`, `cfo_overdue_status_check`, `cfo_lifecycle_status_check`, `cfo_version_check`.
  - `cfo_amount_bounds_check`: enforces `repayment_known=false => monthly_emi_minor IS NULL AND customer_attributable_monthly_minor IS NULL`, `repayment_known=true => monthly_emi_minor >= 0`, `customer_attributable_monthly_minor <= monthly_emi_minor`, non-negative minor-unit monetary columns, and `interest_rate_bps BETWEEN 0 AND 100000`.
  - `cfo_tenure_bounds_check`: enforces tenure/EMI counts within `0..600` (`original_tenure_months` in `1..600`) and `remaining_tenure_months <= original_tenure_months`.
  - `cfo_repayment_history_check`: enforces non-negative monotonic bounce and missed repayment windows (`3m <= 6m <= 12m`).
- **RLS Preservation:** All 28 RLS-protected tables and 36 PostgreSQL policies (including `dialpulse_tenant_scope` on `customer_financial_obligations`) and runtime role grants remain untouched.

## 3. Obligation Taxonomy & Category Rules

| Category | Allowed `obligationType` Values | `isSecured` Behavior |
| --- | --- | --- |
| `secured_loan` | `car_loan`, `auto_loan`, `two_wheeler_loan`, `home_loan`, `loan_against_property`, `commercial_vehicle_loan`, `gold_loan`, `equipment_loan`, `other_secured_loan` | Defaults `true`; rejects `false` |
| `unsecured_loan` | `personal_loan`, `business_loan`, `professional_loan`, `education_loan`, `consumer_durable`, `other_unsecured_loan` | Defaults `false`; rejects `true` |
| `revolving_credit` | `credit_card`, `overdraft`, `cash_credit`, `other_revolving_credit` | Defaults `false` (`true` allowed for secured OD/CC) |
| `other_declared` | `bnpl`, `informal_borrowing`, `contractual_commitment`, `other` | Defaults `null` (`true`/`false`/`null` allowed) |

When `obligationCategory` is omitted on create, it is deterministically derived from `obligationType`. Mismatched category/type pairs are rejected (`400 VALIDATION_ERROR`).

## 4. Exact Aggregation & Completeness Semantics

Implemented in `computeObligationAggregate` (`server/repositories/financialProfilingRepository.ts`) using exact integer minor units (`BigInt` accumulation via `sumExactMinorUnits`, bounded by `MAX_LOAN_AMOUNT_MINOR`):

- **Currency Uniformity:** Active obligations must match the parent `customer_financial_profiles.currency`; mismatches fail closed (`400`).
- **Inactive Records (`active = false`):** Excluded from all active counts and monthly totals; included only in `totalObligationCount`.
- **Closed / Foreclosed (`lifecycleStatus IN ('closed', 'foreclosed')`):** Excluded from `knownActiveMonthlyObligationsMinor`; counted in `closedObligationCount`.
- **Special Statuses (`settled`, `written_off`):** Never treated as repaid closed loans and never blindly summed into ongoing EMIs; counted in `unresolvedSpecialStatusCount`.
- **Guarantor Liabilities (`borrowerRelationship = 'guarantor'`):** Tracked as contingent liabilities (`contingentLiabilityCount`); excluded from direct monthly obligations.
- **Planned Foreclosure (`toBeForeclosed = true` on active loan — corrected in `DP-CRM-002-B04-H01`):** Active loans planned for future foreclosure **remain included** in `knownActiveMonthlyObligationsMinor` (and in `unknownRepaymentCount` if repayment/attributable share is unknown) until actually closed or foreclosed via `POST .../close`. Read-only informational counts/totals are surfaced separately via `plannedForeclosureCount` and `plannedForeclosureKnownMonthlyMinor` and are never subtracted from current liabilities. See `docs/DP-CRM-002-B04-H01.md`.
- **Primary Borrower Active Obligations (tightened in `DP-CRM-002-B04-H02`):** If `repaymentKnown === true && monthlyEmiMinor !== null`, contributes the full `monthlyEmiMinor` (`knownRepaymentCount += 1`); `customerAttributableMonthlyMinor` cannot understate a `primary_borrower`'s direct liability (shared repayments must use `co_borrower`, `joint_borrower`, or `other_responsible`). Otherwise increments `unknownRepaymentCount`.
- **Shared Obligations (`co_borrower`, `joint_borrower`, `other_responsible`):** Never assumes 100% or silently assumes 0. Contributes ONLY when `repaymentKnown === true && customerAttributableMonthlyMinor !== null`; otherwise increments `unknownRepaymentCount`.
- **Revolving Credit:** Only explicitly declared `monthlyEmiMinor` (or `customerAttributableMonthlyMinor`) enters the monthly total. `creditLimitMinor`, `outstandingPrincipalMinor`, and `minimumMonthlyRepaymentMinor` are stored separately and never invented or converted into EMI.
- **Completeness Status (`completenessStatus`):**
  - `'incomplete'` if `unknownRepaymentCount > 0`
  - `'requires_review'` if `unknownRepaymentCount === 0 && unresolvedSpecialStatusCount > 0`
  - `'complete'` otherwise.
- **Consistency Review Flag:** Real-world restructured/delinquent loans where `outstandingPrincipalMinor > originalSanctionedAmountMinor` are accepted and surfaced with read-only `consistencyReviewRequired: true`.

## 5. HTTP API Contract

All 7 endpoints run inside `tenantRoute(...)` transactions and enforce live session revalidation, tenant RLS context, and strict sensitive financial authorization (`owner` or owner-delegated `financial:edit` within lead/team scope):

1. `GET /api/leads/:leadId/financial-profile/obligations` — Bounded list (max 100 rows) supporting validated query filters `includeInactive`, `lifecycleStatus`, `obligationCategory`, `borrowerRelationship`, plus full profile `aggregate`.
2. `POST /api/leads/:leadId/financial-profile/obligations` — Creates an obligation on a `draft` profile; supports optional `Idempotency-Key` / `X-Idempotency-Key` receipt protection.
3. `GET /api/leads/:leadId/financial-profile/obligations/:obligationId` — Retrieves single obligation scoped to tenant + lead + profile.
4. `PUT /api/leads/:leadId/financial-profile/obligations/:obligationId` — Optimistic-concurrency update (`version` required); strictly rejects setting `active`, `closureDate`, or transitioning into/out of `closed`/`foreclosed`.
5. `POST /api/leads/:leadId/financial-profile/obligations/:obligationId/deactivate` — Marks `active = false` without marking the loan closed (`version` required).
6. `POST /api/leads/:leadId/financial-profile/obligations/:obligationId/reactivate` — Marks `active = true` after currency verification (`version` required).
7. `POST /api/leads/:leadId/financial-profile/obligations/:obligationId/close` — Controlled closure (`{ version, closureStatus?: 'closed' | 'foreclosed', closureDate?, notes? }`). Preserves historical financial details, rejects closing already-closed/foreclosed/inactive/settled/written-off records (`409`), excludes from active monthly obligations, and recomputes profile totals.

## 6. Security, Access Control & Sanitized Audit Events

- **RBAC:** `telecaller`, undelegated `tl`/`tl_head`/`cto`/`it`, `platform_admin`, `platform_support`, `platform_security`, and impersonating sessions receive `403`. Delegated `financial:edit` remains strictly bounded by lead/team scope and revokes immediately without re-login.
- **Non-Disclosure:** Cross-tenant requests and cross-profile obligation IDs return `404`. Basic `GET /api/leads/:leadId/financial-profile` never exposes `monthlyExistingObligationsMinor` or `monthlyNetIncomeMinor` to telecallers.
- **Prohibited Field Defense:** Recursively blocks Aadhaar, PAN, KYC document fields, bank/loan account numbers, credit/debit card numbers, CVV/CVC, PIN, OTP, card expiry, FOIR, DTI, LTV, disposable income, amortization fields, and client-supplied aggregate totals (`400`).
- **Concurrency & Atomicity:** Acquires `FOR UPDATE` row lock on the parent `customer_financial_profiles` row and checks `version` on obligation mutations, ensuring serialized aggregate updates and clean `409 CONFLICT` responses on stale/competing writes.
- **Verification Invalidation:** Every obligation mutation (create, update, deactivate, reactivate, close) invalidates a `customer_confirmed` parent financial profile back to `unverified` and emits `FINANCIAL_VERIFICATION_INVALIDATED`.
- **Audit Events:** `FINANCIAL_OBLIGATION_VIEWED`, `FINANCIAL_OBLIGATION_CREATED`, `FINANCIAL_OBLIGATION_UPDATED`, `FINANCIAL_OBLIGATION_DEACTIVATED`, `FINANCIAL_OBLIGATION_REACTIVATED`, `FINANCIAL_OBLIGATION_CLOSED`, `FINANCIAL_OBLIGATION_LIFECYCLE_CHANGED`, `FINANCIAL_OBLIGATION_AGGREGATE_RECOMPUTED`, and `FINANCIAL_VERIFICATION_INVALIDATED`. Audit metadata never includes raw monetary figures, balances, limits, lender names, or free-text notes.

## 7. Automated Verification Suites

- `tests/financial-obligations.test.ts` — 35 independently identifiable test cases covering functional lifecycle, exact minor-unit aggregation, corrected planned-foreclosure inclusion (`DP-CRM-002-B04-H01`), revolving credit, co-borrower/guarantor semantics, special statuses, historical type/category compatibility, validation/prohibited field rejections, RBAC/delegation/revocation, cross-tenant/cross-profile isolation, idempotency, optimistic concurrency races, and sanitized audit logs.
- `tests/financial-profiling-foundation.test.ts` — Direct PostgreSQL CHECK constraint enforcement (`0012` & `0013`), DB-verified RLS-scoped aggregate reconciliation, immutable revision preservation, cross-tenant reconciliation denial, and transaction rollback atomicity for obligations.
- `tests/financial-obligation-reconciliation.test.ts` — 64-case `DP-CRM-002-B04-H02` regression suite covering authoritative DB actor/tenant verification, >1,000-profile keyset-paginated batching and cursor resumption, `draft`/`active`/`archived` lifecycle enforcement, restart persistence, zero-row update conflict detection, atomic audit rollback, distinct error classification, privacy sanitization, and CLI end-to-end execution.
- `tests/financial-provenance-upgrade.test.ts` — CI PostgreSQL 16 upgrade rehearsal from migration `0009` through `0013` verifying historical obligation data preservation, deterministic category/`is_secured` backfill, RLS/policy/grant invariance, and `0012`/`0013` CHECK enforcement.
