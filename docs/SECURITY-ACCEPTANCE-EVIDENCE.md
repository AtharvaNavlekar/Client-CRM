# DP-SEC-001 — current acceptance evidence and source reconciliation

Assessment date: 10 December 2026. Tested revision: f6e42db1922b3d7139d18572d0ef95f915ed8301 (PR #4). [CI 48367994951](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48367994951) passed all three mandatory jobs. Follow-up security patch 901232e3e2176505cbce6a8dfde14c6bdda36689 needs fresh exact-revision verification. This is internal engineering review, not independent penetration testing or production approval.

Source: [normalized master specification](MASTER-SECURITY-SPECIFICATION.md), sections 1–8, from the original owner-supplied 1,100-line file. A = 30-category security guide; B = attacks/audits/deployment checklist; C = three detailed hardening prompts; D = handoff; E = original continuation. The original appendices remain with the owner. Legacy OPS numbering and product roadmap labels differ from the original. This crosswalk supersedes stale historical register statuses; preserve old IDs for evidence, do not equate different requirements with identical IDs.

## 1. Exact-revision CI evidence

| Evidence | Result at f6e42db | Source |
|---|---|---|
| Core regression | PASS: PostgreSQL 16, locked Chromium, migrations, seed, migration generator, lint/build, API readiness, tests, worker outage | [job 148532109522](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48367994951/job/148532109522) |
| Chromium production lifecycle | PASS: DP_BROWSER_E2E=true explicitly set; tenant-runtime test requires child exit 0 and exact MFA lifecycle success marker. Child stdout is captured, not independently printed on success. Browser fixture requires production CSP, synthetic login, reload, sibling tab/logout, setup-only UI, enrollment, TOTP sign-in, recovery, original context revocation, replacement and logout | tests/tenant-runtime.test.ts:18,30–44; tests/fixtures/tenant-runtime-child.ts:34–55; tests/fixtures/browser-ui.ts:31–97,105–133 |
| Production DB role/runtime | PASS 1/1: distinct synthetic restricted logins, raw control read denial, tenant-specific read, foreign tenant denial, owner credential rejection, concurrent revocation denies write and preserves notes/version | tests/tenant-runtime.test.ts:19–82; tests/fixtures/tenant-runtime-child.ts |
| RLS and integrity | PASS RLS 1/1, integrity 2/2: no-context denial, cross-tenant reads/writes, transaction-local context reset, rollback, historical call association | tests/tenant-rls.test.ts:8–44; tests/tenant-integrity.test.ts; server/db/client.ts:77–112; migration 0005 |
| MFA and browser contracts | PASS MFA 4/4, browser-session 6/6 incl. MFA start payload, auth-security-config 6/6 | Core job output |
| API/CRM | PASS API 8/8, communications 3/3, hardening 5/5, production-ui 1/1, request receipts 1/1, auth/compliance 39 checks, DP-CRM-001 34/34, lead-profile 6/6, regression-fixes 6/6 | Core job output, matching tests |
| Synthetic recovery | PASS 1/1 backup, isolated restore, permission mode, RLS denial, tamper/nonempty-target rejection | security-tests/backup-restore.test.ts:9–34; core recovery step |
| Live Redis | PASS 20/20 R01–R19, 20/20 distributed limiter; security harness passed with SECURITY_TEST_REQUIRE_REDIS=true; core outage worker check passed separately | [job 148532110174](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48367994951/job/148532110174) |
| Supply chain | PASS frozen install, source/history scanner, full and high/critical audits zero advisories across 411 packages; architecture index 179 files, 475 imports, zero unresolved | [job 148532110480](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48367994951/job/148532110480) |

Chromium uses loopback HTTPS, not the actual AI Studio iframe. The owner observed login rendering in AI Studio, but authenticated hosted-preview/browser-policy behavior still needs user/staging confirmation. No adversarial, restore or load testing against production.

## 2. Original 30 security categories

V = verified named automated assertion(s) on tested revision, not the whole category or production certification; P = partial coverage/verification; O = confirmed open issue; N/A = conditional feature absent per current route/schema/dependency inventory; E = external acceptance. All V retain independent review and actual deployment gates.

| Source ID | Status | Evidence and remaining acceptance |
|---|---|---|
| SEC-01 | P | server.ts, policy.ts, endpoint matrix; API/hardening/CRM tests pass; every route-specific wrong-role/allowed/denied-write matrix still needs full review. |
| SEC-02 | P | tenant-runtime, tenant-rls, communications, Redis R11–R16; verify nested/aggregate/other-team/nonexistent cases exhaustively; file delivery unsupported. |
| SEC-03 | P/E | supply-chain scanner, build, server-side provider config; actual host scopes/logs/network and exposure rotation review external. |
| SEC-04 | P | platform billing/feature mutations 501 and spoofed fields rejected; actual financial calculations future approved workflows. |
| SEC-05 | P | requestValidation.ts, communications/API bounds; financial/inventory domains future; complete numeric boundary review. |
| SEC-06 | V (disabled scope) | H01 server-side 501; signed payment/provider settlement not implemented, future owning service. |
| SEC-07 | N/A | No coupon/reward routes or schema; future commission/incentive rules need transaction integrity. |
| SEC-08 | P | identity.ts, policy.ts, hardening role spoof/delegation tests; all role changes/legacy identities independent review. |
| SEC-09 | P | MFA 4/4, auth config, Chromium; lost-all-factors proofing, notification and reset operations not approved. |
| SEC-10 | P | aiProvider tool-less fixed destination, bounded output/denied caller tests; agent retrieval/tools/approval conditional on future integration. |
| SEC-11 | P | production CSP/browser smoke and artifact denial; full inert stored/reflected/DOM rendering and rich-content review unverified. |
| SEC-12 | P | audio bounds/signatures, CSV parser/formula tests; arbitrary file storage/download/scanning not implemented. |
| SEC-13 | P/E | scanner/build/logger; actual exposure and secret-manager scopes/rotation external. |
| SEC-14 | P | Drizzle parameterized paths, validated filters, RLS, malformed input tests; complete raw-query/command review outstanding. |
| SEC-15 | V | auth.ts:29–45,154–157 HS256 issuer/audience/expiry; actual key custody external. |
| SEC-16 | P | live rate limits 20/20, proxy spoofing/outage/concurrency/body bounds; edge WAF/load/cost unverified. |
| SEC-17 | V (tested boundary) | RLS, integrity, runtime and worker revocation; 17 protected tables checked at startup; actual migration/roles and independent review external. |
| SEC-18 | V | CSPRNG tokens, recovery digests, expiry/replay; real key custody external. |
| SEC-19 | V (tested boundary) | authCsrf.ts, auth/compliance, hardening, Chromium same-origin; actual preview host/proxy behavior unverified. |
| SEC-20 | P | exact origins and separate frame ancestors, API/hardening tests; real hosted origins/config external. |
| SEC-21 | P | aiProvider fixed SDK destination, no arbitrary URL tools in transcription; full URL route inventory and future provider egress/redirect policy pending. |
| SEC-22 | O | Browser/rotation tests passed, but server.ts:558,604,647–649 infers persistent cookie from remaining lifetime. Omitted rememberMe gets 7d server lifetime/session cookie then persistent refresh; remembered session near expiry loses persistence. Persist original choice with safe legacy/migration and rotation tests. |
| SEC-23 | N/A | No external OAuth/OIDC/SAML login routes/dependencies. |
| SEC-24 | V (envelope) | API security pollution/nested malformed envelope tests; retain dependency/merge review. |
| SEC-25 | P | Bounded regex inputs, patched dependencies; representative long-input timing and full regex inventory outstanding. |
| SEC-26 | N/A | No production WebSocket business endpoint; Vite dev transport distinct. |
| SEC-27 | N/A | Static React SPA/JSON APIs, no server-side user templates; revisit email rendering when added. |
| SEC-28 | V (scan scope) | Frozen install, audits zero/411, migration tool compatibility; scanner limits and exact release recheck. |
| SEC-29 | P | Strict validators, spoofed-field tests, MFA contract fix; complete per-route mutable-field and denied-write coverage. |
| SEC-30 | O/E | strict runtime roles, headers and static denial; H03 preview invocation gap patched in 901232e, fresh CI pending; actual network/TLS/resource identity external. |

## 3. Source operational requirements versus legacy ledger

| Source OPS ID | Original requirement | Legacy mapping | Evidence / remaining work |
|---|---|---|---|
| 01 | Durable replay/duplicate protection | OPS-03; SEC-06/29 | P: one lead effect/replay/conflict tested; optional receipts, critical creates and crash/publication recovery need review. |
| 02 | Pre-hash password bounds | SEC-09; OPS-02 | V: bcrypt UTF-8 limit and input bounds; legacy/recovery review. |
| 03 | Short tokens, rotation, revocation | SEC-09/15/22 | O: lifecycle tested; SEC-22 persistence gap open. |
| 04 | Public rate policy, edge/budget | OPS-01/15; SEC-16 | P/E: live limiter 20/20; per-public-route policy and real edge/budgets pending. |
| 05 | Size, timeout, concurrency, errors | OPS-02/18; SEC-12/16/30 | P: envelope, AI deadline/concurrency tested; inventory all external calls and bounded resource behavior. |
| 06 | Redundancy or explicit single-instance failure | OPS-16/20 | E: staging topology/failover/drain unverified. |
| 07 | Safe cache TTL/invalidation/revocation | OPS-07 | P: no-store is not proof of safe tenant caching; document intentionally uncached reads and measure. |
| 08 | N+1/query counts | OPS-05/09 | P: scoped SQL; representative counts/plans unmeasured. |
| 09 | Indexes matched to queries | OPS-04/05 | P: migrations/indexes; representative EXPLAIN/index review pending. |
| 10 | Pool and timeout/capacity | OPS-06 | P: db/client.ts:56–63 connect_timeout=3; explicit connection budgets and saturation tests outstanding. |
| 11 | p95/p99, throughput, resource/error budgets | OPS-09 | E: define workload/targets, measure staging, no invented results. |
| 12 | Input and DB/storage access rules | SEC-02/12/14/17/29; OPS-12 | P: RLS/input tests; storage/network and full endpoint coverage pending. |
| 13 | Secret scanning/rotation | SEC-03/13; OPS-14/13 | P/E: scan passed; actual secret management and exposure review external. |
| 14 | Private/restricted Redis/DB/admin | SEC-17/30; OPS-12/19 | E: role/metrics tests; provider network and access matrix unverified. |
| 15 | Separate data/storage/credentials | H03; OPS-12 | O/E: preview AI invocation fixed in follow-up; resource identities/credential scopes require verification. |
| 16 | Redacted monitoring and alerts | OPS-08/18 | P/E: logging/metrics tests; actual alert receipt not exercised. |
| 17 | Encrypted backup/retention/restore/rollback | OPS-10/11/20 | P/E: synthetic restore passed; schedule/offsite KMS/retention and timed representative drill pending. |
| 18 | Cloud/SMS/AI cost budgets | OPS-15 | E: application estimates not hard provider cap; verify dashboards and alerts. |
| 19 | Preflight, frozen lock, branch rules/review | OPS-13/17; REL-01/02 | P: exact parent CI green; current candidate recheck; main reported unprotected, owner branch rules/review needed. |
| 20 | Provider readiness/retry/reconciliation | H01/H02; SEC-21; OPS-15/16 | P/E: truthful unsupported billing, AI timeout, Redis tests; actual provider contracts and test credentials with owning service. |

## 4. Advanced packages and endpoint families

H01: disabled payment/entitlement scope tested (501, RBAC, spoofed-field rejection). Stripe signature, durable event identity, customer/amount/currency binding, order/cancel/expiry/refund/replay tests apply to future owning service. H02: tool-less transcription, bounded output, denied callers tested; future agent tools/approvals and arbitrary retrieval require separate trust-boundary tests. H03: startup/resource-name checks and browser-policy tests. Confirmed gap in f6e42db: raw NODE_ENV opt-in permitted injected Gemini client in ais-dev development without explicit opt-in. Commit 901232e denies managed-preview transcription before provider/quota/DB work and adds mocked zero-call cases for both preview types, NODE_ENV and opt-in settings. Fresh CI pending. Hostname heuristics and optional IDs cannot certify actual production resource separation.

Inventory at f6e42db: 68 direct method/path declarations (64 API, 4 root); 3 mounted health GETs, SPA wildcard GET, /assets mount = 73 route/mount entries. 61 direct protected API routes and 3 public API routes per auth exemptions; not exhaustive authenticated tests or HEAD/OPTIONS aliases.

| Phase | Evidence | Remaining |
|---|---|---|
| LEAD | CRM/lead-profile/RLS/Redis | Receipt/queue crash and all object cases. |
| A communications | Communications 3/3, API, auth/compliance | Historical reassignment visibility and denied-write coverage. |
| B tickets | Existing scope/security suites | Every reply/assignment/no-mutation case. |
| C auth | MFA, Chromium, browser sessions | SEC-22 persistence, operational recovery. |
| D compliance | Auth/compliance 39, hardening | Legacy restrictions and wider policy review. |
| E settings | Hardening/DP-CRM-001 | All delegation/invitation mutations. |
| F reporting/jobs | Redis R10–R16, API/hardening | Secure export delivery unsupported; report/backup review. |
| G platform | Scoped platform routes/hardening | No real settlement or cross-app staff migration; Central ownership. |
| H infrastructure | production-ui, headers/health, role startup | Edge, logging and failover. |
| I acceptance | Parent CI green, source mapping complete | New CI, open engineering and external gates. |

Source roadmap: DP-CRM-001 core; DP-CRM-002 automotive finance; DP-CRM-003 sales audit/QC; DP-CRM-004 reports/secure exports; DP-CRM-005 commercial readiness. Legacy ledger labels 002 commercial expansion, 003 telephony/WhatsApp, 004 billing, 005 control-plane extraction conflict. Retain provider and platform work as separate ecosystem dependencies; no silent roadmap replacement or new product implementation.

## 5. Source pre-deployment checklist crosswalk

A's 15 checks: authorization SEC-01 P; ownership 02 P; keys 03 P/E; prices/payments 04/06 H01 disabled scope; auth/OTP 09 P; validation 05/29 P; injection 14 P; uploads 12 P; JWT/session 15/22 O; rate limits 16 P; DB policy 17 tested; AI tools 10/H02 P; dependency audit 28 tested; production config 30/H03 O/E; regressions parent CI green, next revision pending.

B's 12-point audit is retained in source section 4 and crosswalk above. Ten-minute checklist: (1) source/history scan passed; (2) build/private artifact checks passed, actual host unverified; (3) rate threshold tested; (4) CSP verified, full inert XSS cases outstanding; (5) repeat lead-create tested, real payment N/A; (6) byte cap tested, representative long-password HTTP timing unverified; (7) private artifact/RLS denial tested, actual storage rules external; (8) guard tests passed but host resource identities unverified; (9) staging alert receipt not executed; (10) CI backup/restore exists, actual scheduled backup/retention unverified. Re-run safely before release; no destructive production tests.

## 6. Internal findings and priorities — not independent sign-off

| Finding | Priority | State and next action |
|---|---|---|
| H03-PREVIEW-AI | High | Confirmed at f6e42db; 901232e runtime guard and zero-call mock test committed, fresh CI required. |
| SEC22-COOKIE-MODE | Medium | Persist session-family choice; review safe migration/legacy policy and test explicit true/false/omitted, multiple rotations and final 12h; retain MFA/revocation. |
| H03-RESOURCE-IDENTITY | High release gate | Optional identities/hostname heuristics cannot prove production isolation. Verify explicit resource allowlists and least-privilege scopes; strengthen config/negative tests before real-data release. |
| OPS01-PUBLICATION | Medium | Verify all critical receipts and queue crash/retry durability, no exactly-once assumption. |
| OPS06/08/09/10/11/14/17/18/19/20 | Release gates | Staging failover, query/pool/capacity, private services, actual backup, budget and branch rules unverified. |
| Independent assessment | External | Distinct reviewer must inspect exact release revision, threat model, auth/tenant/RLS/MFA, AI/outbound, dependencies and infrastructure; internal review cannot self-certify. |

## 7. External staging and production drill register

Prerequisite: owner identifies authorized isolated staging project, service, PostgreSQL 16, Redis 7, storage/KMS, secret manager and monitoring. Verify identities from provider control plane, synthetic data only unless separately approved sanitized representative data, no production credentials. No authorized staging/production provider session or confirmed resource configuration supplied. CI rehearsal is not staging. No adversarial/destructive/load/restore tests on live production.

| Gate | Safe procedure / required evidence | Status |
|---|---|---|
| D01 isolation | Inspect actual service identities, DB roles, credential scopes/private networking; redacted environment matrix; prove no preview access to production. | External pending, DevOps/security |
| D02 migration | Restore approved sanitized representative snapshot to isolated empty staging DB; record checksum, migration revision/time, integrity counts, RLS; rehearse rollback or forward recovery on separate copy. | CI synthetic PASS, staging pending |
| D03 backup/DR | Verify schedule, offsite encryption/KMS/access/retention; use backup/restore scripts on isolated empty target; prove checksum, tamper denial, RLS/login. Record last restorable point (RPO), outage-to-ready (RTO), compare approved objectives. | CI synthetic PASS, real RPO/RTO unmeasured |
| D04 load/availability | Agree tenant/request mix and latency/error/throughput/connection budgets; capture plans/query counts, pool saturation, queue backlog, CPU/memory and latency; rehearse drain/DB/Redis outages and recovery. | External staging pending |
| D05 rollback | Pin approved previous image/commit and schema compatibility; exercise isolated deployment rollback with health, session, tenant checks, timestamps and owner. | External staging pending |
| D06 monitoring | Trigger sanitized synthetic error and latency/budget signal; verify alert receipt/acknowledgement/correlation ID and no PII. | External pending |
| D07 credentials/TLS | Review exposure/access, actual certificate/WAF/private networking and secret scopes; test-only rotation and old-key denial, dependent services and rollback. Production rotation separately authorized. | External pending |
| D08 provider spend/integration | Test-mode owner service only; confirm quota/budget/alert and no unapproved outbound calls. | External/conditional |
| D09 MFA recovery | Independently approve MFA-RECOVERY-OPERATIONS.md; tabletop all factors lost, two authorized reviewers, identity evidence, notification, deny failed proof. No bypass or real account reset. | External pending |
| D10 independent review | SAST/DAST on authorized staging, exact revision threat model and review, findings triage/owner, retest and signed report. | External pending |
| D11 founder decision | Record exact SHA/image, green CI, scope reconciliation, risk decisions, independent report, drill evidence, rollback owner, explicit approval/rejection. | NOT APPROVED |

Production after specific authorization: non-destructive read-only deployment/certificate/health/alert/backup checks. No live attacks/mutations. Deployment and credential changes separate.

Approval template (unsigned): candidate SHA/image digest; CI run; redacted staging identity; independent review reference/reviewer; D01–D10 evidence; unresolved risks and decisions; Release Engineer decision/date; Security Lead decision/date; Founder decision/date; deployment window and rollback owner. Do not fill another person's approval.

## 8. Acceptance decision

Chromium/RLS individual evidence reconciliation COMPLETE at f6e42db. All 30 SEC, 20 source OPS, H01–03, route phases, roadmap and predeploy source requirements mapped; mapping complete, not all criteria verified. New H03 patch needs fresh CI; SEC-22 and other partial controls open. Independent review, actual staging drills and founder approval are not established. DP-SEC-001 OPEN; DP-CRM-002 held; PR #4 remains unmerged. No production approval. Continue confirmed engineering gaps, then exact CI and external evidence. Historic 55/55 and 75-row count are not valid full acceptance denominators.


## Scanner and independent-review increment — 10 December 2026

The parent 0719de4 / CI 48380139231 passed all three mandatory jobs. Added dedicated pinned CodeQL SAST and mandatory passive ZAP scan within the synthetic production-mode Chromium fixture; fresh CI required. [Independent assessment handoff](INDEPENDENT-SECURITY-ASSESSMENT.md) records scope, private evidence handling, independent penetration-test coverage and unsigned reviewer decision. Do not certify external review or production acceptance from these automated checks. SEC-22 and other existing findings remain open.


## Closure increment — 10 December 2026

At 8f24315, all three original jobs passed (CI 48459076383); CodeQL 48459076399 remained red on two high-classified authorization results. Previous 70d3b3a verified session consent migration and rotations. The new revision removes anonymous metrics access in development/preview as well as production, rejects malformed expiry, validates runtime DB and Redis resource configuration before client initialization and supports explicit credential-free expected endpoint bindings with a deployment-controlled enforcement switch. The owner must configure and verify these identities using the infrastructure control plane; the switch is not enabled in actual hosting by this commit. The temporary encrypted diagnostic step and script are removed; use an owner-approved private channel for full findings. No scanner suppression, independent sign-off or production approval. Fresh exact-revision CI required.


### Regression correction after f350142

CI 48462418258 identified two fixture-contract failures: the unsafe-owner child inherited active development provisioning and terminated before the intended database role check; the observability harness still expected anonymous metrics. The follow-up aligns the unsafe fixture with the production-positive fixture (owner credentials remain the differentiator), requires the exact unsafe-role rejection, checks both metrics endpoints with anonymous, invalid and ephemeral authorized credentials, and registers the three public API handlers before the protected middleware chain rather than using path-based authentication exemptions. The CodeQL 48462418200 two high-classified findings remain open until rescanned; no suppression or waiver. Fresh four-job verification required.


### Exact-location SAST triage and fixture correction

At 7ce164a the Redis and supply-chain jobs passed (48463499600); the production restricted-role/Chromium lifecycle passed, but S19 still inherited active development provisioning and rejected before its intended missing-database check. S19 now explicitly disables dev provisioning and retains its exact DATABASE_URL error assertion. SAST diagnostic 48463935562 on 1575a27 confirmed both remaining alerts concern conditional evaluation of the metrics credential verifiers. The follow-up evaluates both independent verifiers on a bounded bearer, accepts only a verified credential and retains the live session/MFA/identity checks. Added malformed, empty and oversized credential negatives. No alerts suppressed. Temporary encrypted diagnostic step and script removed after use. Exact final revision CI and all unresolved release gates remain required.


### Staging identity boundary — 10 December 2026

Exact parent ef76ce4: all four CI jobs passed, CodeQL 48464296558 reported zero findings across 103 rule descriptors; CI 48464296645 passed core, Redis and supply-chain. Redis harness 39/39, live jobs 20/20, distributed rate limit 21/21, dependency audit zero/411. This follow-up addresses SEC-08/09/30 and H03: explicit staging and production cannot use development identity/MFA exceptions merely because NODE_ENV is development/test; staging provisioning and demo switching flags are rejected and the provisioner refuses staging directly. Existing isolated synthetic development/test preview behavior remains to preserve compatibility; hosted preview identity and data isolation are still external gates. Added environment matrix assertions; fresh CI required. No change to deployment settings, dependencies or schema. Lower-severity DAST triage and all outstanding operational/independent release gates remain open.


### Browser and dynamic assessment increment — 10 December 2026

At 58a9224, all four jobs passed: CI 48471975202 and SAST 48471975158. Staging identity/MFA, resource binding and preview no-provider-call tests passed. ZAP reported 0 high, 3 medium, 2 low, 5 informational (medium rules 10055-4, 10055-6, 90003). Lower findings are not waived. This patch applies production CSP/CORS and secure cookie rules in staging, rejects iframe parent origins as configured API origins, and serves only the three existing reviewed root UI assets (not arbitrary dist files). The synthetic ZAP fixture emits fixed response-category counts in addition to rule IDs; no raw locations, request data, proof or customer details are published. Added positive/negative browser-policy and static-file tests. Fresh exact-revision CI is required. No schema/dependency changes, no deployment or external approval. Controls SEC-11/19/20/30, H03 and DP-SEC-001-H/I.
