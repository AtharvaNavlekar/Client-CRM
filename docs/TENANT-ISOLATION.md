# Tenant isolation acceptance — DP-SEC-001

Application identity comes from the live session/user record, not request parameters. Tenant-owned records must be scoped by tenant and effective actor permissions. Platform tenant impersonation is disabled. Queue envelopes must match persisted job identity; processors reload active tenants and current actors.

## Database integrity

Migration 0004 validates tenant existence for teams, users and leads, and composite tenant/user and tenant/team relationships for live lead assignments and user teams. Missing tenant on teams/leads is prohibited. Invalid legacy rows cause migration failure rather than silent repair or deletion. Validate on a restored copy before any rollout. Historical calls/messages/tickets, session and audit records have distinct retention and deletion semantics: do not add cascading foreign keys without an approved retention model. Those relationships still require explicit application checks and a further integrity migration design.

## Authorization concurrency

Worker transactions acquire the tenant row then actor, settings and role rows; all permission reads and writes use the transaction. Settings writes take the same tenant lock. Tenant suspension and actor updates serialize against these operations. Bulk updates also compare the original ownership/team/version. Import uses per-row savepoints and one transactional completion audit. Integration test R15 resumes a job while a revocation transaction holds the tenant lock; the job must observe the committed revocation and leave the lead unchanged. This covers workers, not every HTTP authorization/write race.

## RLS assessment

PostgreSQL RLS is desirable defense in depth, not a substitute for object permissions. Presently API, worker, migrations, backup and maintenance use a shared connection abstraction, including PGlite. A policy based on session-level GUCs would risk pooled-connection tenant leakage, and owners/superusers can bypass RLS. Do not enable incomplete policies. The production design must separate non-owner, NOBYPASSRLS runtime roles from migration/backup roles; bind tenant/actor context with SET LOCAL or set_config(..., true) in the same transaction as each query; provide distinct pre-auth identity and platform control-plane paths; use FORCE ROW LEVEL SECURITY where appropriate; test no-context, pooled reuse, cross-tenant read/write, workers, maintenance and rollback on PostgreSQL. Until implemented and verified, database-level read isolation is not complete.

## Acceptance status

Application and worker controls from previous increments have CI evidence; new integrity migration and concurrent revocation regression need fresh CI. Production readiness is blocked by historical relationship integrity, RLS implementation, HTTP authorization concurrency review and independent security review. Never mark the entire tenant boundary certified merely because automated tests pass.

## Migration 0005

Historical lead identities are retained in a tenant-bound registry; communication, ticket and job foreign keys prevent cross-tenant relationships without cascading historical deletion. Runtime RLS groups and policies are created. Runtime wiring and verification follow within this same batch. Do not deploy this intermediate commit.

## Runtime wiring

All 39 tenant JSON business handlers and import/bulk/export workers use a restricted tenant transaction. Tenant identity is set with transaction-local set_config; JSON and queue publication happen after commit. The tenant row lock serializes business routes and workers with tenant settings and suspension. Actor and session rows are locked and rechecked. Auth/control use separate credentials in strict production. Production runtime does not run DDL. Provision migrations with a separate maintenance role, grant the two distinct non-owner login identities their respective group only, and configure DATABASE_URL (inheriting control grants) and TENANT_DATABASE_URL (permitted SET ROLE tenant runtime). Never expose maintenance credentials to the API/worker. Owner bypass is reserved for maintenance, not a runtime role. CI exercises RLS under SET LOCAL ROLE using synthetic fixtures, and tests no-context, cross-tenant writes, rollback, context reuse and history retention. Production-role deployment, legacy data migration rehearsal, load testing of tenant-wide locks and independent review remain release gates. No production changes applied.

## Acceptance regressions

Uniform 403 for absent/foreign lead IDs prevents existence disclosure. Runtime integration creates ephemeral separate non-owner database logins, verifies strict production startup, real tenant login and scoped reads, control raw-data denial, owner-credential rejection and privileged enrollment restrictions. HTTP concurrency test holds a tenant row lock while a mutation waits, commits permission revocation, and verifies that the mutation is rejected without changing the lead. The existing worker concurrency regression remains mandatory. These tests use synthetic data and development CI infrastructure, not a production deployment.


## Exact revision evidence — 10 December 2026

At f6e42db / CI 48367994951 (core job 148532109522), tenant-rls (1/1), tenant-integrity (2/2), tenant-runtime (1/1 with DP_BROWSER_E2E=true) passed. Runtime verifies restricted logins, cross-tenant denial, unsafe owner credential rejection and concurrent permission revocation without mutation; Chromium MFA marker mandatory. Redis R15/R16 revocation/suspension passed. Earlier RLS assessment above is historical, superseded by migration 0005 and tested runtime wiring. Actual production role/network setup, representative migration/load rehearsal and independent review remain open. See SECURITY-ACCEPTANCE-EVIDENCE.md.
