# DP-CRM-002 — Automotive finance workflow kickoff

Status: DRAFT / requirements and architecture discovery, 10 December 2026. Base main 2b742ec595e4c4b346b23542f07ff9ce76c96136. This document starts the next roadmap phase; it does not certify security closure or implement a loan-processing feature.

## Entry gate
PR #4 merged. Main core CI 48581833337 passed; main SAST 48581833354 failed with 10 high-classified remote-property-injection findings. The exact merged tree 787c24b369ba16aa3e59887e109cc9a5cfeb6ece matches the previously green PR head 548e616. The CodeQL CLI version was 2.27.6 in both runs. A controlled rerun of the failing job was requested; inconsistency is not proof of a false positive. Investigate privately, remedy or document independent disposition and re-establish green exact-head CI. Retain all DP-SEC-001 release gates, including DAST triage, queue durability, staging and independent review. No production deployment. Feature implementation remains gated until the security baseline is re-established and owner-approved business requirements are recorded.

## Existing baseline (source inspection)
- server/db/schema.ts: tenant-scoped leads, assigned representative/team, configurable stage, version/updatedAt, custom fields, tenantSettings JSONB; composite tenant/lead, assignee and team relationships.
- server/repositories/lead.repository.ts: scoped lead mutations and optimistic concurrency. Reuse the existing tenant transaction and authorization adapter, not direct unscoped queries.
- server.ts: existing leads, teams/users, settings/fields, settings/pipeline and assignment APIs.
- server/policy.ts: server-derived identity, role actions and object-level scope. Do not grant finance privileges based on client fields.
- Existing pipeline, lead profile and add-lead components: extend them without changing core UI conventions.
- Existing CRM does not constitute a verified lender integration, financial eligibility engine or secure KYC vault.

## Proposed deliverables (not approved lender policy)
| Increment | Scope | Acceptance evidence |
|---|---|---|
| 002-A | Tenant-configured loan product catalog and workflow definitions; active/inactive state and versioned policy | Role ceiling, cross-tenant denial, explicit field allowlists, stale write rejection, no default fabricated lender policy |
| 002-B | Lead-linked finance profiling: requested amount, employment/business category, income/document readiness indicators and consent metadata | Validate types and monetary precision; no real document uploads or sensitive identifiers in seed/test records; denied writes leave state unchanged |
| 002-C | Configurable eligibility and missing-document checklist, server-evaluated against an approved policy revision | Deterministic synthetic examples, boundary/negative tests, unknown policy fails closed; never represent an internal result as lender approval |
| 002-D | Workflow handover and application tracking, including configurable profiling, checklist, login, sanction and disbursement stages | Server-side state transition rules, role assignment, concurrency/idempotency, immutable transition audit; no simulated disbursement treated as real |
| 002-E | Lead finance UI, scoped operational views and regression | Preserve Material Design 3, loading/error/empty states, accessible form validation, exact CI including real PG/RLS and browser tests |

## Decisions required before implementation
Owner approves product types, profiling fields and data minimization, role/action matrix, permissible stage transitions and exception/escalation rules, policy authorship and publication process, currency/rounding, lender integration ownership, retention/deletion, consent and document handling. No hardcoded rates, lender qualification thresholds, approval guarantees, KYC numbers, document images, financial statements or real customer records. Central CRM owns platform-level identity/lifecycle; Workspace/Integration owns external provider connections; no direct shared database or unapproved external calls.

## Proposed persistence and API boundary
Use additive Drizzle/PostgreSQL migration only after review. Consider normalized product definitions, policy revisions, lead-linked finance profiles and application transition history, with tenant-scoped keys, composite foreign keys and indexes. Do not add redundant copies of leads or invent a second source of truth. Store money in explicit minor units with currency and bounds, not binary floating-point financial calculations. Every tenant route must use tenantRoute, recheck object scope, permissions and version before mutation; extend RLS grants/policies, runtime guard inventory and tests together. Design idempotency before adding state transitions; complete durable queue work before using asynchronous external publication. No changes to live data.

## Definition of done
Approved requirements and traceability; migrations and rollback plan; positive/negative and unchanged-state tests; synthetic cross-tenant RLS and concurrency coverage; typecheck, build, core, Redis, supply-chain, CodeQL and DAST on exact candidate; explicit unsupported features; reviewed UI and operational docs. Independent release sign-off remains separate. Work in a dedicated branch; do not merge or deploy without owner approval.

## Current progress
- [x] Source roadmap and existing lead/pipeline/authorization boundaries inspected.
- [x] Scope and proposed incremental acceptance criteria drafted.
- [ ] Re-establish security baseline following post-merge SAST failure.
- [ ] Approve business rules and data handling.
- [ ] Implement and verify 002-A through 002-E.
