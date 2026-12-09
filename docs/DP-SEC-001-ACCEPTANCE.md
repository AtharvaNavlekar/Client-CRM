# DP-SEC-001 acceptance record

Status: fce5228 passed all three jobs (48292699921), including Chromium smoke and 411-package zero-finding audit. Additional acceptance increment pending CI. No production approval.

| Area | Development evidence | Release limitations |
|---|---|---|
| Authentication, sessions, MFA | CI 48264528954 and later regressions; recovery, step-up, encryption and rotation implemented | Browser E2E, all-factors-lost procedure, notifications and key operations need production-like verification |
| Tenant isolation | CI 48277477272; transaction-bound RLS, restricted roles, historical FK constraints, concurrency regressions | Migration rehearsal on restored production-like data, load and independent review |
| API security | CI 48282366913 and later; input limits, origin and CSP checks, typed sensitive fields | Full endpoint schema review, actual browser CSP/CSRF, independent SAST/DAST |
| Secrets/dependencies | CI 48289266971: zero detected high-confidence secret matches, zero critical/high; resolver 48289840687: 8/9 moderate findings removed | Exact final locked CI, one nested esbuild advisory risk-owner review, scanner coverage and exposure/rotation review |
| Transaction/AI | CI 48282366913; request receipts, bounded provider handling, disabled unsupported settlement | Delivery guarantees and real provider/billing integrations not implemented; data-processing approval and provider budgets |
| Architecture | CI 48289266971: 168 source files, 438 import edges, zero unresolved; local index and ownership docs | Incremental folder extraction, Understand Anything adoption not installed or approved |
| Infrastructure/recovery | CI 48289266971: synthetic backup, isolated restore, RLS and tamper checks passed | Actual encrypted storage, restore/rollback drill, measured RPO/RTO, monitoring, TLS, credential rotation and staging load tests |

All three mandatory jobs passed at 838e169. The final lockfile change requires a fresh successful combined run. See DEPENDENCY-TRIAGE.md, TENANT-ISOLATION.md and RELEASE-CHECKLIST.md. Automated checks are not an independent security assessment. DP-SEC-001 remains a standing engineering policy. No merge, production migration or deployment without founder approval.

Additional acceptance increment: production static serving is restricted to public browser assets and the SPA document. The inline theme initialization is now bundled JavaScript. Synthetic HTTP regression tests verify private artifact denial. Scoped esbuild override and temporary-directory migration generation check require exact locked CI. Actual browser E2E and independent review remain unverified.

Scoped esbuild resolver run 48291733163 reported zero dependency advisories; architecture map found zero unresolved imports (172 files, 441 edges). Final frozen CI, including migration-generation compatibility and production asset regression, must pass before this increment is accepted.

Commit e1168b2 passed all three mandatory jobs (run 48291949135), including schema generation, private-artifact denial, isolated recovery, and zero findings in both dependency audits. Added a locked Chromium smoke test for the built production UI over loopback HTTPS, synthetic login, reload and privileged MFA setup screen. It captures no credentials, tokens or traces. Full interactive MFA enrollment/recovery, multi-tab and independent review remain separate from this smoke test. Browser CI pending.

Browser-test dependency resolver run 48292492706: 411 packages audited with zero findings; architecture index 173 files / 443 relative imports / zero unresolved. Exact generated lock committed; frozen verification restored. Chromium execution and final combined CI pending.

## Remaining development acceptance increment

Workspace component state is identity/session keyed; stale directory and CRM loads are discarded after invalidation/unmount. Cookie-mutating MFA confirmation serializes with login/refresh/logout; unverified logout is not reported as successful. Real Chromium checks shared-cookie restoration, sibling-tab sign-out, cross-tab invalidation and reload after revocation. Protected API inventory tests anonymous denial for every directly declared route in server.ts; additional optional lead and custom-field type checks, structured query rejection and truthful unsupported reset. Inventory is not full schema or object-authorization proof. CI pending. See [MFA recovery operations](MFA-RECOVERY-OPERATIONS.md).
Full synthetic Chromium MFA lifecycle added using an isolated ephemeral CI account: mandatory enrollment, fresh authenticator sign-in, single-code recovery in another browser context, previous session denial, replacement enrollment and new-factor sign-in. No real identity or credential logging. API regression additionally covers concurrent single-use recovery, replacement confirmation, regeneration, old-code invalidation and restricted next recovery. Execution requires fresh combined CI.

## Signed-in access review — leads and queued lead operations

The prior development baseline at `23f84f0` passed all three mandatory jobs in [run 48298694234](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48298694234). Status for changes after that baseline follows the latest PR run.

| HTTP contract | Authorization and input checks | Regression evidence |
| --- | --- | --- |
| GET /api/leads | Actor scope limits the query before applying user filters. | F01, F04, F11, F14 and SEC-LEAD-SCOPE |
| GET /api/leads/:id and /:id/activity | Session tenant plus record owner or team. Inaccessible records receive the same 403 response. | SEC-LEAD-SCOPE, S07, S20 |
| POST /api/leads | Create permission, tenant-controlled stage and fields, bounded values and authorized assignment. Tenant and ownership come from the session and verified assignee. | F01, F03, F06 and api-security.test.ts |
| PUT /api/leads/:id | Record-scoped edit, separate reassignment and compliance checks. SQL requires a client version or timestamp. Legacy null versions start at one. | SEC-LEAD-SCOPE, SEC-LEAD-REVISION, F05, F06, F12, S07, S09 and tenant-integrity.test.ts |
| DELETE /api/leads/:id | Delete permission and record scope before a tenant-filtered delete and audit. | SEC-LEAD-SCOPE and S07 exercise denials |
| GET /api/leads/export | Export grant, csv/json format and optional boolean confirmation. Worker reloads the actor and limits its count by current scope. File delivery remains unsupported. | SEC-LEAD-EXPORT and api-security.test.ts exercise the HTTP boundary |
| POST /api/leads/import | Import and create grants at submission and execution. Per-row validation and duplicate handling happen in the worker. | F15, R03–R06 |
| POST /api/leads/bulk-update | Same role and edit check at both boundaries. IDs and edit fields use one validated contract. Worker checks each current record and target assignee. | F16, R07–R09, R13–R15 and api-security.test.ts |
| GET /api/jobs/:id | Tenant-scoped job lookup followed by creator or authorized tenant administrator check. | R10–R12 |

Controls covered here include SEC-01, SEC-02, SEC-08, SEC-14 and SEC-29. No migration or dependency change. This review covers the lead surface and jobs listed above. The anonymous inventory covers 61 directly declared protected method/path pairs. Review the remaining signed-in route families and their payload contracts separately, including auth/session, communications, tickets, compliance, configuration, reports, platform operations and mounted health/metrics. Independent review and operational release gates still apply.

Lead access, revisions and job authorization at `9f30053` passed all three mandatory jobs in [run 48344846732](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48344846732).

The CSV importer now preserves opt-out, pause and blocked-reason columns, including when quoted fields contain commas or newlines. New lead records use the same preference keys as contact enforcement. The lead API and contact checks also interpret restriction flags stored by previous import jobs. Duplicate rows retain the existing skip policy. Check the lead-import parser tests and the Redis import lifecycle test (R03–R06) for the new increment.

## Signed-in access review — communications (DP-SEC-001-A) and support tickets (DP-SEC-001-B)

Merged `main` baseline `d6112d24c6392a352f2b412f1f79efa8bc51b4db` passed post-merge CI in [run 48349693025](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48349693025). Subsequent hardening in this increment covers Communications (`DP-SEC-001-A`) and Support Tickets (`DP-SEC-001-B`) and establishes the persistent [Endpoint Authorization Matrix](ENDPOINT-AUTHORIZATION-MATRIX.md) across all 73 routes (68 declared in `server.ts` + 5 mounted infrastructure/UI routes).

| HTTP contract | Authorization and input checks | Regression evidence |
| --- | --- | --- |
| `GET /api/calls` | Strict query allowlist (`leadId`, `repId`), `calls:read`, tenant-scoped SQL lead check, `TEAM`/`ALL_TEAMS` `repId` membership check (uniform 403), preserves historical call visibility on assigned leads. | `F07`, `F08`, `lead-profile.test.ts`, `authorization.test.ts`, `communications-security.test.ts` |
| `POST /api/calls` | Strict body allowlist (`validateCallCreatePayload`), rejects spoofed `repId`/`repName`/`tenantId`/`teamId`, rejects non-string/oversized notes (>2000), rejects client-supplied `timestamp` in production (server clock enforced for compliance), tenant-scoped SQL lookup with uniform 403, atomic transaction with critical audit & `Idempotency-Key`. | `F07`, `F13`, `auth-and-compliance.test.ts`, `compliance.test.ts`, `authorization.test.ts`, `communications-security.test.ts` |
| `GET /api/leads/:id/activity` | Strict zero-query check, bounded `:id`, tenant-scoped SQL + `leads:read` check. | `F08`, `SEC-LEAD-SCOPE`, `communications-security.test.ts` |
| `GET /api/messages` & `/api/messages/health` | Strict query allowlist (`leadId` only on `/api/messages`, zero params on `/health`), tenant-scoped SQL lead check, `SELF`/`TEAM`/`ALL_TEAMS`/`COMPANY` scope preserved. | `lead-profile.test.ts`, `communications-security.test.ts` |
| `POST /api/messages` | Strict body allowlist (`validateMessageCreatePayload`), outbound-only, tenant-scoped SQL lookup with uniform 403, normalized tenant supervisory role check for non-hard-DNC overrides (hard DNC `LEAD_OPTED_OUT`/`LEAD_BLOCKED` non-overridable), `teamId` inherits `lead.teamId || user.teamId`, atomic transaction (message + lead `lastContactDate`/`updatedAt`/`version` + critical audit). | `regression-fixes.test.ts`, `auth-and-compliance.test.ts`, `compliance.test.ts`, `api-security.test.ts`, `communications-security.test.ts` |
| `POST /api/messages/simulate-reply` | Dev/test only (403 `DEMO_DISABLED` in production), `messageSending` rate limit, strict body allowlist, zero query params, atomic transaction with critical audit. | `communications-security.test.ts` |
| `POST /api/transcribe` | Added `enforceImpersonationForRawData`, strict body allowlist + `mimeType` validation, zero query params, `aiConfig.models.transcription`, clean `429 AI_QUOTA_EXCEEDED` mapping. | `api-security.test.ts`, `rate-limiting-comprehensive.test.ts`, `communications-security.test.ts` |
| `GET/POST /api/tickets`, `POST /api/tickets/:id/replies`, `PUT /api/tickets/:id` | Strict body/query allowlists, bounded `:id`, removed spoofable client identity fields in UI (`SupportView.tsx`, `api.ts`), atomic critical audit in locked `FOR UPDATE` transactions, verified rejected writes leave tickets/replies unchanged. | `S_TICKET_SCOPE`, `communications-security.test.ts` |

## Persistent DP-SEC-001 Progress Tracker

> **Master Ledger:** See [Master Requirement Register](MASTER-REQUIREMENT-REGISTER.md) for full `SEC-01..30`, `OPS-01..20`, `H01..H03`, `DP-SEC-001-A..I`, `DP-CRM-001..005`, and pre-deployment gate tracking.  
> **Environment boundary:** Development verification runs locally against PGlite with in-memory rate limiting. Full production-like verification requires GitHub Actions CI with PostgreSQL 16 (including RLS), Redis 7 (distributed rate limiting & BullMQ worker), and Chromium browser E2E, plus external operational/security sign-off before any production deployment.

| Requirement ID | Module | Acceptance criterion | Implementation status | Test evidence | Remaining blocker |
| --- | --- | --- | --- | --- | --- |
| `DP-SEC-001-LEAD` | Leads & Queued Jobs | Strict input schemas, object-level tenant/team/owner scope, optimistic concurrency, HTTP/worker parity | `VERIFIED` (dev/CI baseline `d6112d2`) | CI run `48349693025`; `dp-crm-001.test.ts`, `api-security.test.ts`, `lead-import.test.ts`, `redis-jobs-integration.test.ts` | Independent review & production operational gates (`REQUIRES EXTERNAL ACCEPTANCE` for prod) |
| `DP-SEC-001-A` | Communications API (`calls`, `messages`, `activity`, `transcribe`) | Strict allowlisted schemas, server-clock production compliance, tenant/team/owner isolation, atomic audited writes, impersonation enforcement on `/api/transcribe`, positive & negative regression tests | `IMPLEMENTED — VERIFICATION PENDING` | Local `communications-security.test.ts` + `bun run test:security` | Git push from repo checkout & fresh GitHub Actions CI (PostgreSQL RLS + Redis + Chromium) |
| `DP-SEC-001-B` | Support Tickets API (`GET/POST/PUT /api/tickets*`) | Strict allowlisted schemas, actor identity derived from token, atomic critical audit, negative tests proving rejected writes leave rows unchanged | `IMPLEMENTED — VERIFICATION PENDING` | Local `S_TICKET_SCOPE` + `communications-security.test.ts` | Git push & fresh GitHub Actions CI (PostgreSQL RLS) |
| `DP-SEC-001-C` | Auth, Sessions & MFA (`/api/auth/*`) | Strict payload/query contracts across all 12 auth routes, cross-user session revocation 404 verification leaving victim active | `IMPLEMENTED — VERIFICATION PENDING` | Local `hardening-security.test.ts`, `browser-session.test.ts`, `auth-security-config.test.ts` | Git push & fresh GitHub Actions CI (`mfa.test.ts` + Chromium MFA E2E) |
| `DP-SEC-001-D` | Compliance API (`/api/compliance/*`) | Zero-query checks, `leads:read` on rules read, `requireFreshMfa` + critical audit on rules update, strict compliance check query allowlist & cross-tenant denial | `IMPLEMENTED — VERIFICATION PENDING` | Local `hardening-security.test.ts`, `auth-and-compliance.test.ts`, `compliance.test.ts` | Git push & fresh GitHub Actions CI |
| `DP-SEC-001-E` | Settings, Teams, Users & Features (`/api/settings/*`, `/api/teams`, `/api/users`, `/api/features/check`) | Zero-query checks, strict allowlist validators, atomic audited user creation, escalation & entitlement spoofing rejection, platform denial on feature check | `IMPLEMENTED — VERIFICATION PENDING` | Local `hardening-security.test.ts`, `dp-crm-001.test.ts` | Git push & fresh GitHub Actions CI |
| `DP-SEC-001-F` | Reports, Audit Logs, Backups, Telemetry, Reset & Jobs | Fixed missing admin RBAC on `/api/backups`, `sensitiveAdmin` rate limiting, strict query/body contracts, normalized role checks, truthful 501 reset | `IMPLEMENTED — VERIFICATION PENDING` | Local `hardening-security.test.ts`, `dp-crm-001.test.ts`, `api-security.test.ts` | Git push & fresh GitHub Actions CI |
| `DP-SEC-001-G` | Platform Operations (`/api/platform/*` — Central CRM boundary) | `sensitiveAdmin` rate limits, strict schemas, 404 on missing tenant suspend/reactivate, atomic tx + critical audit, fail-closed 501 on billing/feature mutations (`H01`) | `IMPLEMENTED — VERIFICATION PENDING` | Local `hardening-security.test.ts`, `api-security.test.ts`, `dp-crm-001.test.ts` | Git push & fresh GitHub Actions CI |
| `DP-SEC-001-H` | Mounted Infrastructure, Health & Metrics | `Cache-Control: no-store` on health/metrics, minimized strict-prod `/health/ready`, fail-closed `requireMetricsAuth` unit verification | `IMPLEMENTED — VERIFICATION PENDING` | Local `hardening-security.test.ts`, `production-ui.test.ts` | Git push & fresh GitHub Actions CI + Chromium smoke |
| `H01` / `H02` / `H03` | Payment Integrity, AI Prompt Injection Containment, Preview/Prod Isolation | Fail-closed billing/entitlements, tool-less sanitized AI transcription with pre-provider auth, startup environment isolation guard | `IMPLEMENTED — VERIFICATION PENDING` | Local `hardening-security.test.ts` | Git push & fresh GitHub Actions CI |
| `DP-SEC-001-I` | Final Full Verification & Production Release Readiness | All CI jobs green (Core Regression + Redis/BullMQ + PostgreSQL RLS + Chromium E2E), zero high/critical advisories, independent security review & founder production sign-off | `REQUIRES EXTERNAL ACCEPTANCE` | Local suites only in container; external staging/prod drills not executed | GitHub CI run, staging backup/restore drill, independent review, founder approval |

