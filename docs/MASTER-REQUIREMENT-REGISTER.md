# DialPulse Client CRM — Master Requirement Register & Acceptance Ledger

**Repository:** `https://github.com/AtharvaNavlekar/Client-CRM.git`  
**Verified GitHub Baseline:** `d6112d24c6392a352f2b412f1f79efa8bc51b4db` (Post-merge CI run `48349693025` — all 3 mandatory jobs passed)  
**Target PR Branch:** `security/dp-sec-001-final-acceptance` → `main`  
**Unresolved Specification Reconciliation Limitation:** `DialPulse_Client_CRM_Master_Implementation_and_AI_Studio_Prompt.md` is still absent from the `/app/applet` workspace. No hidden or unprovided requirement from that file can be claimed verified; all registered items below reflect the active directives and existing repository governance docs (`docs/SECURITY-CHECKLIST.md`, `docs/RELEASE-CHECKLIST.md`, `docs/TENANT-ISOLATION.md`, `docs/DP-SEC-001-ACCEPTANCE.md`).

---

## Current acceptance update — 10 December 2026

The original master source is recovered: [normalized specification](MASTER-SECURITY-SPECIFICATION.md). [Current evidence and crosswalk](SECURITY-ACCEPTANCE-EVIDENCE.md) reconciles exact-revision CI, all source IDs, open findings and external drill/approval gates. All three jobs passed at f6e42db, including mandatory Chromium MFA lifecycle and PostgreSQL RLS. New H03 patch 901232e requires fresh CI. Source OPS numbering and roadmap labels differ from this historical register: use crosswalk, not matching numbers. The following historical AI Studio tables are retained for traceability; their stale pending/verified labels and counts do not reflect current acceptance.

## Historical AI Studio Multi-Axis Verification Summary

> **Truthful Reporting Rule:** Implementation, local sandbox verification, GitHub Actions CI verification, browser verification, and production acceptance are tracked independently. Local verification executes against PGlite without Redis, `.git`, or an external Chromium runner. **DP-SEC-001 is NOT yet closed for production or for starting `DP-CRM-002`** until the workspace changes are synchronized to GitHub branch `security/dp-sec-001-final-acceptance`, all 3 GitHub Actions jobs pass on the exact commit, and the missing master specification file is reconciled.

| Axis / Metric | Current Verified Status |
|---|---|
| **Total Registered Criteria** | **75** |
| **Overall Baseline Counts** | `20 VERIFIED (Baseline d6112d2 CI)` · `35 IMPLEMENTED — CI PENDING` · `12 REQUIRES EXTERNAL ACCEPTANCE` · `4 NOT STARTED (DP-CRM-002..005)` · `4 NOT APPLICABLE` |
| **Implementation (Code)** | **55 / 55** security & runtime controls implemented locally (including Phase 2 preview hardening, `rememberMe` cookie persistence, and Phase 3 Redis-mode test separation) |
| **Local Sandbox Verification** | **PASSING** — `tsc --noEmit` (0 errors), `bun run build` (clean, 0 leaked secrets in `dist/`), `bun run security:audit` (0 vulnerabilities / 411 packages), `24/24` `node:test` suites, `39/39` `auth-and-compliance`, `8/8` `api-security`, `6/6` `lead-profile`, `13/13` `deterrence-and-crawlers`, `6/6` `regression-fixes`, `34/34` `dp-crm-001`, `5/5` `redis-infrastructure`, and **`39/39` `bun run test:security`** (Redis-unavailable fail-closed `503 JOB_QUEUE_UNAVAILABLE` verified; `SECURITY_TEST_REQUIRE_REDIS=true` independently verified to fail closed when Redis is absent) |
| **GitHub CI Verification** | **PENDING** — Workspace has no `.git` directory; requires synchronization to branch `security/dp-sec-001-final-acceptance` and fresh green CI across `core-regression` (PostgreSQL 16 RLS + Chromium E2E + recovery + drizzle-kit), `redis-integration` (Redis 7 + BullMQ + distributed rate-limit + `SECURITY_TEST_REQUIRE_REDIS=true` security harness), and `supply-chain` (`security:scan`, `arch:map`, `security:audit`) |
| **Browser Verification** | **PARTIAL** — Product owner visually confirmed DialPulse login renders inside the hosted Google AI Studio iframe (`ais-dev-`). Authenticated multi-tab, reload, MFA enrollment/recovery, and browser cookie/CSRF E2E remain **PENDING** Chromium CI |
| **Master Spec Reconciliation** | **OPEN LIMITATION** — `DialPulse_Client_CRM_Master_Implementation_and_AI_Studio_Prompt.md` absent from workspace |
| **Production Readiness** | **NOT APPROVED FOR PRODUCTION** — Requires green GitHub CI + all 12 external acceptance gates + founder sign-off |

---

## Phase 2 Preview & Runtime Security Audit Summary

All 11 audit conditions against `server/security/runtimeEnvironment.ts` and every consumer were verified and tightened:
1. **Request-independent classification:** `classifyRuntimeEnvironment` reads only trusted server env (`K_SERVICE`, `APP_ENV`, `DIALPULSE_ENV`, `NODE_ENV`); incoming `Host`, `X-Forwarded-Host`, and `X-Forwarded-Proto` headers cannot change runtime mode.
2. **Preview isolation from production resources:** `validateEnvironmentIsolation` blocks preview access to production DB/Redis/storage/origins and blocks live AI, messaging, and payment credentials.
3. **Minimal `frame-ancestors` allowlist:** Removed broad `https://*.aistudio.google.com` and `https://*.ai.studio` wildcards; retained only `'self'`, `https://aistudio.google.com`, `https://ai.studio`, and `https://*.scf.usercontent.goog` (required because Google AI Studio wraps hosted applets inside dynamic per-session Secure Content Frame subdomains under `*.scf.usercontent.goog`).
4. **Independent CORS restriction (Remediated):** Removed `https://aistudio.google.com` and `https://ai.studio` from CORS allowlist in `server/security/browserPolicy.ts`. Parent iframe origins receive framing permission only and are denied credentialed cross-origin API access.
5. **Verified HTTPS preview cookie guard (Remediated):** `buildRefreshCookieOptions` + `isVerifiedPreviewHost` restrict `SameSite=None; Secure` exclusively to requests where `isAiStudioPreview()`, `req.secure`, AND `Host` strictly match a platform-verified `APP_URL`/`SHARED_APP_URL` preview host. Forged `X-Forwarded-Proto: https` on loopback or untrusted hosts stays `SameSite=Strict`.
6. **Effective CSRF protection:** `createAuthCsrfGuard` blocks cross-site/same-site `Sec-Fetch-Site`, foreign `Origin`, foreign `Referer`, and non-JSON HTML forms (`403 CSRF_REJECTED`) even when a `SameSite=None` cookie is present.
7. **Truthful third-party cookie handling & Remember Me:** If a browser blocks third-party cookies inside an iframe, refresh fails closed (`401`) and transitions cleanly to sign-in without loops or `localStorage` fallback. Wired the existing LoginForm `"Remember me"` checkbox end-to-end (`rememberMe: true` → 7-day `HttpOnly` cookie with `Max-Age`; `rememberMe: false` → 12-hour session cookie without `Max-Age`).
8. **Strict production controls preserved:** Production enforces `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `SameSite=Strict; Secure; HttpOnly`, RLS, RBAC, and fail-closed startup.

---

## 1. Security Baseline (`SEC-01` through `SEC-30`)

| ID | Control | Implementation | Local Verification | GitHub CI Verification | Browser Verification | Production Acceptance | Exact Evidence | Remaining Blockers |
|---|---|---|---|---|---|---|---|---|
| `SEC-01` | Broken access control (deny-by-default RBAC) | Implemented | Passed | Pending | N/A | Pending | `server.ts`, `server/policy.ts`, `ENDPOINT-AUTHORIZATION-MATRIX.md`; `api-security`, `communications-security`, `hardening-security` | Fresh GitHub CI + independent review |
| `SEC-02` | IDOR / BOLA (tenant, team, owner scope) | Implemented | Passed | Pending | N/A | Pending | `tenantTransaction.ts`, `server.ts`, `sessionService.ts`; `communications-security`, `hardening-security` | Fresh GitHub CI with PostgreSQL 16 RLS |
| `SEC-03` | API key exposure (backend-only secrets, clean bundle) | Implemented | Passed | Verified (`d6112d2`); rerun pending | N/A | Pending | `aiProvider.ts`, `scripts/security-scan.mjs`, `dist/` grep clean; CI `48349693025` | Rerun `security:scan` on pushed branch |
| `SEC-04` | Price manipulation (server-owned financial fields) | Implemented | Passed | Pending | N/A | Pending | `H01` in `server.ts`, `requestValidation.ts`; `hardening-security` | Fresh CI; real billing is future `DP-CRM-004` |
| `SEC-05` | Negative quantity / numeric bounds | Implemented | Passed | Pending | N/A | Pending | `requestValidation.ts` (`0..86400`, pagination, bounded numbers); `communications-security`, `api-security` | Fresh GitHub CI |
| `SEC-06` | Fake payments / unverified settlement | Implemented | Passed | Pending | N/A | Pending | `H01`: `/api/platform/billing/:id/mark-paid` fails closed `501 NOT_IMPLEMENTED`; `hardening-security` | Fresh CI; real signed provider required for `DP-CRM-004` |
| `SEC-07` | Coupon / reward abuse | `NOT APPLICABLE` | N/A | N/A | N/A | N/A | Codebase audit (`server.ts`, `schema.ts`) | CRM has no coupon/discount/reward flows |
| `SEC-08` | Privilege escalation & delegation ceiling | Implemented | Passed | Pending | N/A | Pending | `identity.ts`, `policy.ts`, `server.ts`; `hardening-security`, `dp-crm-001` | Fresh GitHub CI |
| `SEC-09` | Authentication / OTP bypass & MFA assurance | Implemented | Passed (core auth) | Pending (`mfa.test.ts`) | Pending (Chromium MFA) | Pending | `passwords.ts`, `mfaService.ts`, `server.ts`; `auth-security-config`, `auth-and-compliance`, `hardening-security` | CI `mfa.test.ts` + Chromium MFA lifecycle |
| `SEC-10` | Prompt injection containment (`H02`) | Implemented | Passed | Pending | N/A | Pending | `aiProvider.ts`, `aiService.ts` (`sanitizeUntrustedAiText`); `hardening-security` | Fresh GitHub CI |
| `SEC-11` | Cross-Site Scripting (XSS) & strict CSP | Implemented | Passed | Verified (`d6112d2`); rerun pending | Partial (login render) | Pending | `browserPolicy.ts`, `productionUi.ts`; `production-ui`, `hardening-security` | Fresh CI + Chromium smoke |
| `SEC-12` | Malicious uploads & media validation | Implemented | Passed | Pending | N/A | Pending | `validateAudioPayload` (4MB + magic bytes), CSV parser (`lead-import.test.ts`); `communications-security` | Fresh CI; malware scanning required before arbitrary uploads |
| `SEC-13` | Environment leaks & isolation (`H03`) | Implemented | Passed | Pending | N/A | Pending | `environmentIsolation.ts`, `runtimeEnvironment.ts`, `logger.ts`; `hardening-security` | Fresh GitHub CI + cloud project isolation review |
| `SEC-14` | SQL / Command injection | Implemented | Passed | Pending | N/A | Pending | Drizzle parameterized SQL, `postgres-tools.ts`, allowlist validators; `hardening-security` | Fresh GitHub CI |
| `SEC-15` | JWT flaws | Implemented | Passed | Verified (`d6112d2`); rerun pending | N/A | Pending | `server/auth.ts`, `authConfig.ts`; `auth-security-config`, CI `48349693025` | Rerun on pushed branch |
| `SEC-16` | Rate limit bypass / DoS | Implemented | Passed (memory) | Pending (Redis 7) | N/A | Pending | `rateLimits.ts`, `requestValidation.ts`, `server.ts` | CI `redis-integration` (`test:rate-limit`) |
| `SEC-17` | Row-Level Security (RLS) bypass | Implemented | N/A (PGlite) | Pending (PostgreSQL 16) | N/A | Pending | `0005_tenant_rls.sql`, `tenantTransaction.ts`, `TENANT-ISOLATION.md` | Fresh CI against PostgreSQL 16 (`tenant-rls.test.ts`) |
| `SEC-18` | Predictable tokens | Implemented | Passed | Verified (`d6112d2`) | N/A | Pending | CSPRNG `crypto.randomBytes`/`randomUUID`, SHA-256 hashed refresh/recovery tokens; CI `48349693025` | Independent review |
| `SEC-19` | Cross-Site Request Forgery (CSRF) | Implemented | Passed | Verified (`d6112d2`); rerun pending | Pending (Chromium) | Pending | `authCsrf.ts` + Phase 2 live cross-site/form/origin/referer denial tests in `hardening-security` & `auth-and-compliance` | Fresh CI + Chromium browser verification |
| `SEC-20` | CORS misconfiguration | Implemented | Passed | Pending (tightened) | N/A | Pending | `browserPolicy.ts` (decoupled from iframe parents); live CORS denial tests in `hardening-security` | Fresh GitHub CI |
| `SEC-21` | Server-Side Request Forgery (SSRF) | Implemented | Passed | Verified (`d6112d2`) | N/A | Pending | Static SDK destinations only; `api-security` | Maintain on future webhook/integration work |
| `SEC-22` | Session management (rotation, reuse, revocation, remember-me) | Implemented | Passed | Pending | Pending (multi-tab Chromium) | Pending | `sessionService.ts`, `browserSession.ts`, `buildRefreshCookieOptions`, `rememberMe`; `browser-session`, `auth-and-compliance`, `hardening-security` | Fresh CI + Chromium multi-tab & reload E2E |
| `SEC-23` | OAuth / SSO flaws | `NOT APPLICABLE` | N/A | N/A | N/A | N/A | Codebase audit (`server.ts`, `auth.ts`) | No external OAuth/OIDC/SAML SSO login flow |
| `SEC-24` | Prototype pollution | Implemented | Passed | Verified (`d6112d2`) | N/A | Pending | `requestValidation.ts` (`validateApiEnvelope`), strict allowlists; `api-security` | None |
| `SEC-25` | Regular Expression Denial of Service (ReDoS) | Implemented | Passed | Verified (`d6112d2`) | N/A | Pending | Linear bounded regexes in `requestValidation.ts`, `runtimeEnvironment.ts`, `environmentIsolation.ts` | None |
| `SEC-26` | WebSocket hijacking | `NOT APPLICABLE` | N/A | N/A | N/A | N/A | Codebase audit (`server.ts`, `vite.config.ts`) | No production WebSocket endpoints (REST/HTTPS only) |
| `SEC-27` | Server-Side Template Injection (SSTI) | `NOT APPLICABLE` | N/A | N/A | N/A | N/A | Codebase audit (`server.ts`, `productionUi.ts`) | Static React SPA + JSON API only |
| `SEC-28` | Dependency & supply-chain risk | Implemented | Passed | Verified (`d6112d2`); rerun pending | N/A | Pending | Frozen `bun.lock`, `bun audit --audit-level=high` (0 findings / 411 packages), `DEPENDENCY-TRIAGE.md` | Rerun `supply-chain` CI on pushed commit |
| `SEC-29` | Mass assignment | Implemented | Passed | Pending | N/A | Pending | Strict allowlists across all route families; `communications-security`, `hardening-security` | Fresh GitHub CI |
| `SEC-30` | Security misconfiguration | Implemented | Passed | Pending | Partial (login render) | Pending | `runtimeEnvironment.ts`, `browserPolicy.ts`, `environmentIsolation.ts`, `health.ts`; `hardening-security` | Fresh GitHub CI + production env audit |

---

## 2. Operational, Reliability & Performance Controls (`OPS-01` through `OPS-20`)

| ID | Control Area | Implementation | Local Verification | GitHub CI Verification | Production Acceptance | Exact Evidence / Blocker |
|---|---|---|---|---|---|---|
| `OPS-01` | Distributed rate limiting (Redis) | Implemented | Memory fallback passed | Pending (`test:rate-limit`) | Pending | Requires CI Redis 7 run |
| `OPS-02` | Request & resource limits | Implemented | Passed | Verified (`d6112d2`) | Pending | `validateApiEnvelope`, AI concurrency limiter |
| `OPS-03` | Idempotency receipts | Implemented | Passed | Pending | Pending | `0006_request_receipts.sql`, `communications-security` |
| `OPS-04` | Database indexing & composite tenant FKs | Implemented | Passed | Verified (`d6112d2`) | Pending | Migrations `0001`–`0006`, CI `48349693025` |
| `OPS-05` | Query optimization & scoped SQL | Implemented | Passed | Pending | Pending | SQL-level tenant/team/owner scoping; staging benchmark pending (`OPS-09`) |
| `OPS-06` | Connection pooling & clean shutdown | Implemented | Passed | Verified (`d6112d2`) | Pending | `server/db/client.ts`, `server/infrastructure/redis.ts` |
| `OPS-07` | Tenant-safe caching & `no-store` headers | Implemented | Passed | Verified (`d6112d2`) | Pending | `Cache-Control: no-store` on `/api/auth`, `/api/health`, `/health/*` |
| `OPS-08` | Error monitoring & external alerting | Partial (app telemetry) | N/A | N/A | `REQUIRES EXTERNAL ACCEPTANCE` | External APM/alert routing required in production |
| `OPS-09` | Load & p95 latency measurement | Partial (histograms) | N/A | N/A | `REQUIRES EXTERNAL ACCEPTANCE` | Staging load test against PostgreSQL + Redis required |
| `OPS-10` | Automated backup & restore scripts | Implemented | N/A (no pg_dump in container) | Verified (`d6112d2`); rerun pending | Pending | `scripts/backup.ts`, `scripts/restore.ts`, `backup-restore.test.ts` |
| `OPS-11` | Encrypted offsite backup & DR drill (RPO/RTO) | Policy documented | N/A | N/A | `REQUIRES EXTERNAL ACCEPTANCE` | KMS offsite storage + timed staging restore drill (RTO < 15 min) |
| `OPS-12` | Environment separation (`H03`) | Implemented | Passed | Pending | Pending | `environmentIsolation.ts`, `hardening-security`; cloud project separation review |
| `OPS-13` | Dependency vulnerability gate | Implemented | Passed (0 / 411) | Verified (`d6112d2`); rerun pending | Pending | `bun audit --audit-level=high` = 0 findings |
| `OPS-14` | Secret management & key rotation | Tooling ready | N/A | N/A | `REQUIRES EXTERNAL ACCEPTANCE` | Cloud Secret Manager injection & rotation drill required |
| `OPS-15` | External provider usage budgets | App quota cap | Passed | Pending | `REQUIRES EXTERNAL ACCEPTANCE` | Cloud/provider hard billing caps required on consoles |
| `OPS-16` | Deployment safeguards & health probes | Implemented | Passed | Pending | Pending | `/health/live`, minimized `/health/ready`, `/api/health` |
| `OPS-17` | Automated CI verification gates | Implemented | Local suites passed | Pending | Pending | `.github/workflows/ci.yml` (`SECURITY_TEST_REQUIRE_REDIS=true` enforced in `redis-integration`) |
| `OPS-18` | Structured logging & PII redaction | Implemented | Passed | Verified (`d6112d2`) | Pending | `logger.ts`, `auditService.ts` |
| `OPS-19` | TLS & edge security headers | App headers ready | Passed | Pending | `REQUIRES EXTERNAL ACCEPTANCE` | Edge TLS termination & custom domain certs in production hosting |
| `OPS-20` | Emergency rollback rehearsal | Policy documented | N/A | N/A | `REQUIRES EXTERNAL ACCEPTANCE` | Live staging container + DB rollback drill required |

---

## 3. Advanced Hardening Packages (`H01`–`H03`) & Route-Family Phases (`DP-SEC-001-LEAD`, `A`–`I`, `DP-HOTFIX-001`)

| ID | Scope | Implementation | Local Verification | GitHub CI Verification | Browser Verification | Production Acceptance | Exact Evidence / Remaining Gate |
|---|---|---|---|---|---|---|---|
| `H01` | Payment & Entitlement Integrity | Implemented | Passed | Pending | N/A | Pending | Fail-closed `501` on billing/feature mutations; `hardening-security` |
| `H02` | AI Prompt Injection Containment | Implemented | Passed | Pending | N/A | Pending | Tool-less `temperature: 0`, `sanitizeUntrustedAiText`, pre-provider auth; `hardening-security` |
| `H03` | Preview & Production Isolation | Implemented | Passed | Pending | N/A | Pending | Startup guard in `configureApp`; `hardening-security` |
| `DP-SEC-001-LEAD` | Leads & Queued Jobs | Implemented | Passed | Verified (`d6112d2`); rerun pending | N/A | Pending | CI `48349693025`; Redis fail-closed (`503`) verified locally, live Redis enqueue enforced in CI `redis-integration` |
| `DP-SEC-001-A` | Communications API | Implemented | Passed | Pending | N/A | Pending | `communications-security.test.ts` (all passed) |
| `DP-SEC-001-B` | Support Tickets API | Implemented | Passed | Pending | N/A | Pending | `communications-security.test.ts` (all passed) |
| `DP-SEC-001-C` | Auth, Sessions & MFA | Implemented | Passed | Pending (`mfa.test.ts`) | Pending (Chromium) | Pending | `hardening-security`, `browser-session`, `auth-and-compliance` (39/39), `rememberMe` wired |
| `DP-SEC-001-D` | Compliance API | Implemented | Passed | Pending | N/A | Pending | `hardening-security`, `auth-and-compliance` |
| `DP-SEC-001-E` | Settings, Teams, Users & Features | Implemented | Passed | Pending | N/A | Pending | `hardening-security`, `dp-crm-001` |
| `DP-SEC-001-F` | Reports, Audit, Backups, Telemetry, Reset, Jobs | Implemented | Passed | Pending | N/A | Pending | Fixed `/api/backups` RBAC; `hardening-security`, `test:security` (39/39) |
| `DP-SEC-001-G` | Platform Operations (`/api/platform/*`) | Implemented | Passed | Pending | N/A | Pending | Atomic tx + 404 + fail-closed `501`; `hardening-security`, `dp-crm-001` |
| `DP-SEC-001-H` | Mounted Infrastructure, Health & Metrics | Implemented | Passed | Pending | Partial | Pending | Minimized strict-prod `/health/ready`, fail-closed `/metrics`; `hardening-security`, `production-ui` |
| `DP-HOTFIX-001` | AI Studio Preview (`ais-dev-` / `ais-pre-`) & Phase 2 Tightening | Implemented | Passed | Pending | **Login render confirmed by product owner**; authenticated E2E pending Chromium CI | N/A (preview scope) | Product owner visually confirmed login page inside hosted AI Studio iframe; Phase 2 decoupled CORS from iframe parents, removed broad wildcards, and guarded `SameSite=None` against forged `X-Forwarded-Proto` |
| `DP-SEC-001-I` | Final Full Verification & Production Release Sign-Off | In Gate | Local 100% passed | Pending | Partial | `REQUIRES EXTERNAL ACCEPTANCE` | Requires GitHub sync, green CI, master spec reconciliation, external staging drills, independent review, founder sign-off |

---

## 4. Product Roadmap Directives (`DP-CRM-001` through `DP-CRM-005`)

| ID | Directive | Status | Notes |
|---|---|---|---|
| `DP-CRM-001` | Core Lead Management Workflow + CI/Redis Verification | `VERIFIED` | Merged & verified at `d6112d2` (CI run `48349693025`) |
| `DP-CRM-002` | Commercial Multi-Tenant CRM Feature Expansion | `NOT STARTED` (HELD) | Held until `DP-SEC-001` passes GitHub CI verification and master spec is reconciled |
| `DP-CRM-003` | Live Telephony / WhatsApp Provider & Webhook Integration | `NOT STARTED` | Held behind `DP-CRM-002` & provider security/budget gates |
| `DP-CRM-004` | Commercial Billing & Subscription Provider Integration | `NOT STARTED` | Unimplemented billing endpoints remain fail-closed `501` (`H01`) |
| `DP-CRM-005` | Central CRM Control Plane Extraction | `NOT STARTED` | `/api/platform/*` isolated behind `isVerifiedPlatformStaff` |

---

## 5. Pre-Deployment Acceptance Gates (`REL-01` through `REL-06`)

| ID | Release Gate | Status | Notes |
|---|---|---|---|
| `REL-01` | Exact release commit passes all CI jobs (Core + Redis + RLS + Chromium + Supply Chain) | `IMPLEMENTED — CI PENDING` | Sync workspace to `security/dp-sec-001-final-acceptance` and run full GitHub Actions CI |
| `REL-02` | Zero unresolved critical/high vulnerabilities & full dependency triage | `VERIFIED` (local); rerun in CI | `bun audit --audit-level=high`: 0 findings across 411 packages |
| `REL-03` | Independent SAST/DAST & security architecture review | `REQUIRES EXTERNAL ACCEPTANCE` | Automated tests do not substitute for independent review |
| `REL-04` | Production-like staging backup/restore, migration & rollback drill | `REQUIRES EXTERNAL ACCEPTANCE` | Measure RPO/RTO on staging infrastructure |
| `REL-05` | Lost-all-factors MFA recovery operations approval & dry run | `REQUIRES EXTERNAL ACCEPTANCE` | See `docs/MFA-RECOVERY-OPERATIONS.md`; no bypass shipped |
| `REL-06` | Release Engineer, Security Lead & Founder formal sign-off | `REQUIRES EXTERNAL ACCEPTANCE` | See `docs/RELEASE-CHECKLIST.md` Section 5 |

---

## 6. Phase 5 — GitHub Synchronization Procedure

This AI Studio container does not include a `.git` repository or GitHub CLI credentials. Synchronize the verified workspace files from your local Git clone of `https://github.com/AtharvaNavlekar/Client-CRM.git` as follows:

```bash
# 1. Start from verified main baseline
git clone https://github.com/AtharvaNavlekar/Client-CRM.git
cd Client-CRM
git checkout main
git pull origin main
git rev-parse HEAD   # Confirm baseline d6112d24c6392a352f2b412f1f79efa8bc51b4db

# 2. Create dedicated acceptance branch
git checkout -b security/dp-sec-001-final-acceptance

# 3. Export/sync workspace source files from AI Studio into the clone
#    EXCLUDING node_modules/, dist/, data/, .env, and any local secrets.

# 4. Verify cleanliness before committing
git status --short
git diff --stat
# Confirm: NO .env, NO dist/, NO data/, NO secret strings, and bun.lock is unchanged
bun install --frozen-lockfile
bun run lint
bun run build
bun run security:scan
bun run security:audit

# 5. Commit and push to GitHub, then open PR targeting main
git add .
git commit -m "security(DP-SEC-001): finalize route hardening, preview isolation, remember-me, and Redis-mode security tests"
git push -u origin security/dp-sec-001-final-acceptance
# Open PR: security/dp-sec-001-final-acceptance -> main and verify all 3 CI jobs pass:
# - Core Regression (PostgreSQL, Redis-Unavailable Fail-Closed, Chromium E2E)
# - Redis & BullMQ Integration + Security Verification (SECURITY_TEST_REQUIRE_REDIS=true)
# - Supply chain and repository security
```

---

## 7. Continuation Checkpoint (Hold Before `DP-CRM-002`)

- **Completed and locally verified:** `DP-SEC-001-A..H`, `H01..H03`, `DP-HOTFIX-001` (with product owner visual login confirmation), Phase 2 preview/CORS/framing/cookie/CSRF tightening, end-to-end `rememberMe`, and Phase 3 Redis-available vs Redis-unavailable test separation (`bun run test:security` 39/39 local pass + `SECURITY_TEST_REQUIRE_REDIS=true` fail-closed proof).
- **Mandatory gates before closing `DP-SEC-001` or starting `DP-CRM-002`:**
  1. Synchronize workspace changes to GitHub branch `security/dp-sec-001-final-acceptance`, open PR to `main`, and obtain a green GitHub Actions CI run across all 3 mandatory jobs on the exact commit.
  2. Supply `DialPulse_Client_CRM_Master_Implementation_and_AI_Studio_Prompt.md` in the workspace or repository so any remaining requirements in that document can be reconciled item-by-item.
  3. Complete Chromium authenticated browser E2E (`DP_BROWSER_E2E=true` in CI) and external staging/security release gates before any production deployment.
