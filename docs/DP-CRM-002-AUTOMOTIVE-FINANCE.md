# DP-CRM-002-A — Automotive Finance Product Management

**Module:** Tenant-Configurable Loan Product Management  
**Target Branch:** `feat/dp-crm-002-automotive-finance`  
**Status:** Implemented and verified locally (pending PostgreSQL 16 CI + PR #5 checks)

---

## 1. Scope & Governance

DP-CRM-002-A establishes the first production-grade foundation of DialPulse's automotive finance workflow: a tenant-scoped, RBAC-governed, policy-versioned **Loan Product Management** module.

### Non-Negotiable Product Governance Rules
- **Configurable Categories Only:** Supports `personal_loan` (PL), `business_loan` (BL), `car_personal_loan` (CPL), `car_loan`, `used_car_loan`, `car_loan_top_up`, `loan_against_car`, and `custom_loan_product` as tenant-configurable catalog categories—never auto-approved lender offerings.
- **No Hardcoded Lender Rules:** No bank/NBFC interest rate percentages, approval cutoffs, credit bureau scores, LTV ratios, or underwriting decisions are pre-populated. Interest rate structure defaults to `unconfigured`, and unapproved eligibility rules default to `enabled = false` with nullable `rule_value`.
- **Exact Financial Precision:** Loan minimum and maximum bounds are stored as PostgreSQL `BIGINT` exact integer minor units (`min_amount_minor`, `max_amount_minor`, e.g. INR paise) with explicit ISO currency codes (`currency`). Floating-point values are rejected at both UI string parsing and API validation layers.
- **No Customer KYC Storage:** Document checklist entries define required document **types** only. Customer documents and KYC identifiers are never stored in this module.

---

## 2. Database Schema & Additive Migration

Migration: `server/db/migrations/0008_loan_products.sql` (purely additive; zero destructive alterations to existing tables).

| Table | Purpose | Key Constraints & Isolation |
|---|---|---|
| `loan_products` | Tenant loan product catalog & current policy pointer | `UNIQUE(tenant_id, code)`, `UNIQUE(tenant_id, id)`, composite FKs to `tenants` & `users(tenant_id, id)`, `BIGINT` amount bounds CHECK, tenure bounds CHECK (`1..600`), optimistic concurrency `version` |
| `loan_product_policy_revisions` | Immutable versioned snapshots of product financial parameters | `UNIQUE(tenant_id, product_id, revision_number)`, `status IN ('active','superseded')`, composite FK to `loan_products(tenant_id, id)` |
| `loan_product_eligibility_rules` | Configurable underwriting / eligibility conditions per revision | `UNIQUE(tenant_id, revision_id, rule_key)`, defaults `enabled = false`, nullable `rule_value` |
| `loan_product_document_requirements` | Required document type checklist per revision | `UNIQUE(tenant_id, revision_id, document_code)`, document type metadata only |
| `loan_product_workflow_stages` | Ordered operational workflow stages per revision | `UNIQUE(tenant_id, revision_id, stage_key)`, `owner_role` constrained to tenant CRM roles, optional `sla_hours (1..8760)` |

### PostgreSQL RLS & Runtime Role Isolation
- All 5 tables have `ENABLE ROW LEVEL SECURITY` with `dialpulse_tenant_scope` policy enforcing `tenant_id = NULLIF(current_setting('dialpulse.tenant_id', true), '')` for `dialpulse_tenant_runtime`.
- `REVOKE ALL` from `PUBLIC` and `dialpulse_control_runtime`.
- `dialpulse_tenant_runtime` receives `SELECT, INSERT, UPDATE` (no `DELETE`) on `loan_products` and `loan_product_policy_revisions`, and `SELECT, INSERT` (append-only, no `UPDATE` or `DELETE`) on `loan_product_eligibility_rules`, `loan_product_document_requirements`, and `loan_product_workflow_stages`, preserving revision immutability at the database role boundary.
- `verifyRuntimeDatabaseRoles()` in `server/db/client.ts` enforces all **22** RLS-protected tables and asserts `dialpulse_control_runtime` holds zero privileges on raw tenant tables including all 5 loan product tables.

---

## 3. RBAC Authorization Matrix

All endpoints execute inside `enforceImpersonationForRawData` + `tenantRoute` (transactional RLS context + active session/tenant/MFA verification). No automatic privileges were added to existing roles.

| Role | List / View Active | View Inactive | Create / Update / Status / Policy Revisions |
|---|---|---|---|
| **Owner** | Allowed | Allowed | Allowed (`MANAGE_POLICY`) |
| **CTO / IT** | Allowed | Allowed | Allowed when `MANAGE_POLICY` is assigned in tenant role settings |
| **TL Head / TL** | Allowed | Allowed | Denied (`403`) unless explicitly delegated `MANAGE_POLICY` by tenant admin |
| **Telecaller** | Allowed (read-only) | Denied (`403` on detail; omitted from list) | Denied (`403`) |
| **Platform Staff** | Denied (`403`) | Denied (`403`) | Denied (`403`) |

---

## 4. Authenticated API Contract

| Method | Path | Purpose | Rate Limit / Concurrency |
|---|---|---|---|
| `GET` | `/api/loan-products` | List tenant products (`search`, `category`, `status`) + real computed summary counts | Authenticated tenant scope |
| `GET` | `/api/loan-products/:id` | Product detail with current policy revision, rules, document checklist, workflow stages | Authenticated tenant scope |
| `POST` | `/api/loan-products` | Create product + initial revision v1 atomically | `authenticatedApi`, unique `(tenant_id, code)` (`409`) |
| `PUT` | `/api/loan-products/:id` | Update product metadata/bounds (auto-publishes policy revision when financial params change) | `authenticatedApi`, requires `version` (`409 CONCURRENCY_CONFLICT`) |
| `POST` | `/api/loan-products/:id/activate` | Activate product (visible to telecallers) | `sensitiveAdmin`, requires `version` |
| `POST` | `/api/loan-products/:id/deactivate` | Deactivate product (hidden from telecallers, history preserved) | `sensitiveAdmin`, requires `version` |
| `GET` | `/api/loan-products/:id/revisions` | Immutable policy revision history with item counts | Authenticated tenant scope |
| `POST` | `/api/loan-products/:id/revisions` | Publish new immutable policy revision atomically | `authenticatedApi`, requires `version` + optional `expectedRevisionNumber` |
| `PUT` | `/api/loan-products/:id/eligibility` | Publish new policy revision with updated eligibility rules | `authenticatedApi`, optimistic concurrency |
| `PUT` | `/api/loan-products/:id/documents` | Publish new policy revision with updated document checklist | `authenticatedApi`, optimistic concurrency |
| `PUT` | `/api/loan-products/:id/workflow` | Publish new policy revision with updated workflow stages | `authenticatedApi`, optimistic concurrency |

Every mutation writes a critical transactional audit event (`LOAN_PRODUCT_CREATED`, `LOAN_PRODUCT_UPDATED`, `LOAN_PRODUCT_ACTIVATED`, `LOAN_PRODUCT_DEACTIVATED`, `LOAN_PRODUCT_POLICY_REVISION_CREATED`, `LOAN_PRODUCT_ELIGIBILITY_UPDATED`, `LOAN_PRODUCT_DOCUMENTS_UPDATED`, `LOAN_PRODUCT_WORKFLOW_UPDATED`).

---

## 5. Readiness for DP-CRM-002-B

This foundation provides stable composite tenant foreign keys `(tenant_id, id)` on `loan_products` and `loan_product_policy_revisions`, enabling **DP-CRM-002-B** (Loan Applications / Lead-to-Loan Linking, Document Collection Tracking, and Stage Progression) to bind each application to a specific immutable `(tenant_id, product_id, revision_id)` without retroactively altering in-flight applications when product policies evolve.
