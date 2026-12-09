# DP-SEC-001 — Secure engineering control register

Scope: Client CRM. Standing policy for future changes. This register records requirements, not blanket PASS claims. On each affected control record status (PASS / FAIL / NOT APPLICABLE / UNVERIFIED), commit, affected path/line, evidence, test result, severity, owner and remediation. Default to UNVERIFIED until evidence exists. A missing feature is not automatically secure; assess applicability and do not build it just to satisfy a checklist.

## Source references
- [Understand Anything](https://github.com/Egonex-AI/Understand-Anything): codebase understanding, dependency and change impact analysis.
- [Vibe Coding AppSecurity](https://github.com/dkpython7/Vibe-Coding/blob/main/AppSecurity.md): server input checks, password hashing, throttling, enumeration defense, managed identity evaluation.
- Founder-supplied Ultimate Vibe Coding Security Audit Guide (30 categories).
- Founder-supplied Vibe-Coded App Security Checklist, Rishabh Pandey (Dec 8, 2026): duplicate requests, password DoS, secrets, infrastructure, deployment and recovery.
- OWASP ASVS and relevant cheat sheets are supplementary review references. These guides are not proof of compliance.

## 30-category baseline

| ID | Risk | Required control / evidence |
|---|---|---|
| SEC-01 | Broken access control | Server-side deny-by-default policy; positive and negative authorization tests. |
| SEC-02 | IDOR/BOLA | Tenant and object scope in reads/writes, exports, jobs and storage; cross-tenant tests. |
| SEC-03 | API key exposure | Backend-only credentials; scan client bundles, tracked source and history; rotate any exposure. |
| SEC-04 | Price manipulation | Server-owned prices and financial calculations; reject tampered amounts. |
| SEC-05 | Negative quantity | Validate numeric bounds, precision and database constraints. |
| SEC-06 | Fake payments | Verify provider state, signed webhooks, amount/currency/reference and replay protection. |
| SEC-07 | Coupon/reward abuse | Atomic usage limits and uniqueness; concurrency tests when applicable. |
| SEC-08 | Privilege escalation | Trusted role assignment; prevent tenant-to-platform escalation, enforce privilege delegation, test unauthorized roles. |
| SEC-09 | Authentication/OTP bypass | Bounded password input, secure hashing, generic account errors, distributed throttling, single-use OTP/recovery, privileged MFA. |
| SEC-10 | Prompt injection | Treat retrieved text as data; independently authorize tools, isolate tenants, validate output and constrain sensitive actions. |
| SEC-11 | XSS | Context-aware output encoding, safe rendering, HTML sanitization when needed, CSP. |
| SEC-12 | Malicious uploads | Size/type/signature checks, private non-executable storage, malware scan and authorized download. |
| SEC-13 | Environment leaks | Ignore local secrets, use approved secret storage, redact logs and rotate compromised keys. |
| SEC-14 | Injection | Parameterized ORM/query operations; strict typed input and field allowlists. |
| SEC-15 | JWT flaws | Algorithm, signature, issuer, audience, expiry and purpose verification; key management. |
| SEC-16 | Rate limit bypass/DoS | Trusted proxy, IP/account/tenant limits, bounded body/timeout/concurrency, fail closed where critical. |
| SEC-17 | RLS bypass | Tenant-scoped DB access, least-privilege DB roles; assess RLS/views/functions as defense in depth. |
| SEC-18 | Predictable tokens | CSPRNG, sufficient entropy, short lifetimes, single use and protected storage. |
| SEC-19 | CSRF | No sensitive GET writes; cookie-aware origin/token checks and SameSite. |
| SEC-20 | CORS | Explicit trusted origins and restricted credentialed methods/headers. |
| SEC-21 | SSRF | Restrict outbound destinations/redirects and block unauthorized internal/metadata services. |
| SEC-22 | Session management | Revocation, rotation and reuse detection, secure cookie handling; avoid persistent browser bearer storage. |
| SEC-23 | OAuth/SSO | Validate issuer, audience, signature, state/nonce, redirect, PKCE and linking when used. |
| SEC-24 | Prototype pollution | Reject dangerous keys; strict schema and safe merges. |
| SEC-25 | ReDoS | Bounded input and safe regex patterns. |
| SEC-26 | WebSocket hijacking | Origin/session/channel authorization, message limits and expiry. |
| SEC-27 | Template injection | Treat user content as data; safe template contexts and escaping. |
| SEC-28 | Dependency risk | Frozen lockfile, trusted packages, vulnerability scanning, pinned CI tools. |
| SEC-29 | Mass assignment | Explicit allowed request fields; prevent writes to protected identity/financial fields. |
| SEC-30 | Misconfiguration | Validated production settings, HTTPS/security headers, no debug or demo data, private infrastructure. |

## Additional operating controls

- **Identity:** Argon2id preferred for new password systems; current bcrypt has a 72-byte bound. Do not silently truncate. Existing accounts using over-limit passwords need an approved reset/migration path before rollout. Benchmark work factors and reduce enumeration timing differences. Avoid lockout policies that can deny legitimate users service. Evaluate managed identity without rewriting the existing system blindly.
- **Transactions:** scope idempotency by tenant, actor, operation and payload; durable uniqueness/atomic transactions for financial or retry-sensitive writes. Review refresh-token rotation races and session invalidation.
- **Data:** minimize PII, mask logs/exports, restrict access and retention, use synthetic fixtures. Tenant-safe cache keys, TTL/invalidation, bounded pool, indexed queries and measured p95 latency. Do not cache stale permissions.
- **Operations:** separate dev/staging/prod, private Redis/DB, encrypted transport/storage, tested backup restoration, alerting, cost limits for AI/SMS, capacity/WAF/redundancy based on risk. Review applicable privacy and finance obligations before real data.
- **Supply chain:** review dependencies and tool permissions/licenses; use a dedicated secret scanner across current source/history and dependency/SAST checks before release; do not substitute pattern matching alone.
- **Architecture:** inspect imports and trust boundaries before changing source. Optional Understand Anything analysis stays outside production runtime; ignore graph artifacts by default and review privacy before sending source to any third party.

## Foundation implementation and outstanding evidence

This increment adds server-side tenant-role allowlisting and password input bounds in login/invitations, negative HTTP regression checks, and a fail-closed existing client build secret check. CI evidence is required; no claim that the entire control register is implemented.

Known open review items (do not claim fixed): Browser access tokens now remain in memory via src/services/browserSession.ts; legacy storage values are removed, refresh is cookie-based, same-tab requests share one refresh promise, and supported browsers serialize cookie mutations with Web Locks. Cross-tab invalidation broadcasts no credentials. Stale-tab account constraints are checked server-side. Switched identities deliberately require sign-in after reload/expiry. Browser E2E, unsupported-browser cross-tab behavior, cookie/CSRF and preview compatibility remain unverified. Session rotation and family revocation now share a user-row transaction lock in server/services/sessionService.ts, with HTTP regression cases for rotation, logout and concurrent replay. CI verification is required. Review remaining within-tenant role delegation and team scope, existing privileged identities, MFA, refresh absolute lifetime, cross-tab browser E2E and broader privileged access. This increment validates JWT lifetime (1–900 seconds), enforces a production secret minimum and rejects obvious placeholders (not proof of entropy), uses current persisted staff role/flag for metrics, centralizes bcrypt bounds including bootstrap and dev provisioning, and uses asynchronous bcrypt with dummy verification for unknown accounts. Timing resistance is not benchmarked; bcryptjs remains CPU-bound. Existing role-only platform identities need review before metrics rollout. MFA, password policy migration, preview compatibility and other privileged endpoints remain unverified. Review tracked credentials.md and Git history for real secrets; rotate any exposed credentials. Current artifact check is limited; dedicated history scanning, dependency scanning and SAST remain outstanding. External tool installation, production infrastructure, backups/restore and legal compliance require separate evidence.

## Authorization increment (verification pending)

Tenant invitations require company-scoped authorized tenant actors and a fixed role-delegation ceiling: owner may delegate tenant roles, CTO cannot create owner, IT may provision operational roles only within effective permissions. Team IDs must resolve inside the authenticated tenant; TL heads need an explicit valid managed-team list. The UI derives teams from the tenant directory. IT retains existing non-RBAC settings management but only company-scoped owners/CTOs can edit tenant role policy. Platform directory requires a verified current platform role and staff flag; lifecycle/SOC require platform management; billing/feature endpoints require platform admin. Global crawler telemetry is restricted to platform management. Unsafe impersonation initiation fails closed with 501 until a persisted, audited workflow is delivered. Reports scope, full impersonation lifecycle, MFA, historical bad team assignments and the full tenant isolation audit remain open. Validate role boundaries with founder before release.

## Absolute session lifetime increment

New login sessions retain the existing seven-day deadline; refresh rotation preserves that deadline rather than extending it. Existing sessions retain their previously stored expiry; this does not retroactively shorten historical sessions. The authenticated session directory exposes expiry for the actor's own sessions, and an HTTP regression checks deadline preservation. CI verification pending. MFA, step-up authentication, CSRF and browser E2E remain open.

## Cookie-auth CSRF increment

All unsafe /api/auth requests reject non-same-origin Fetch Metadata, foreign or opaque Origin and foreign Referer before body parsing/session mutation. Login and refresh additionally require application/json (including empty refresh requests) to reject simple browser form submissions without metadata. Native clients without browser headers remain supported; bearer verification and refresh-cookie validation are unchanged. Optional PUBLIC_APP_ORIGIN pins the exact externally visible origin; otherwise the guard derives it from Host and Express protocol. Production must pin the origin and verify trusted proxy behavior before deployment. No wildcard origin is accepted by this guard. Global CORS policy, actual browser/AI Studio preview compatibility and other cookie-auth endpoints if introduced later still require review. CI verification pending.

## Privileged identity increment

Login, access-token authentication, refresh and metrics share a fail-closed identity classifier: platform role plus staff flag plus global scope are required, and contradictory identities are denied. Persisted session-to-tenant binding is checked for every access identity. Legacy account switching is explicitly development/test-only, subject to the role delegation ceiling, and its demo session expires at the access-token deadline. Production and production-mode previews must use real sign-in; do not substitute this demo mechanism for audited impersonation. Existing inconsistent staff records need review. MFA enrollment/recovery, real step-up authentication and end-to-end privileged identity integration remain open. CI verification pending.

## MFA and step-up increment

Authenticator TOTP enrollment uses password re-verification, encrypted per-user secrets (AES-256-GCM with subject-bound AAD), ten-minute pending setup, and transactional single-use counters. Enrollment revokes previous sessions. Enrolled users must provide a new code at login; session assurance survives refresh without extending freshness. Selected user provisioning, role policy, platform lifecycle, billing and feature mutations require five-minute MFA assurance for enrolled users in every environment, and enrollment plus assurance in production. Password-only development/test fixtures remain supported. Demo switching is denied for MFA accounts. A browser setup/step-up panel and login input are included. The migration is additive; use a separately managed, stable 32-byte hex encryption key, never a JWT-derived or client key. CI uses ephemeral masked keys.

**Not release-ready:** recovery and reset governance, encryption-key rotation, independent cryptographic review, browser E2E, mandatory MFA for all privileged logins (not just selected mutations), remaining privileged endpoint inventory and enrollment rollout require separate work. Do not enroll real accounts until recovery procedures exist. CI verification pending.

## Recovery and privileged enrollment increment

Recovery codes are high-entropy, subject-bound hash-only, consumed transactionally. Password plus a recovery code revokes previous sessions and grants a ten-minute, non-refreshable setup-only session, never CRM access or step-up. The old factor remains active until replacement is confirmed; pending setup binds to the session. Confirmation replaces the factor and recovery set, revokes all sessions, and displays new codes once. Existing enrolled users can regenerate codes using password plus live TOTP. Production platform roles and owner/CTO/IT require MFA before normal API access; legacy password-only sessions fail closed and new password-only privileged logins receive setup-only sessions. Development/test may explicitly opt into enforcement. Machine scrape-token auth remains separate. Migration is additive. CI verification pending. Remaining release blockers: actual production-mode HTTP/browser verification, encryption-key rotation, independently reviewed lost-all-factors recovery procedures (no administrative bypass implemented), factor notification/alert delivery, and review of remaining privileged mutations. Existing enrolled accounts without backup codes must generate them before rollout.

## MFA rotation and scoped reports increment

Recovery UI typecheck errors corrected without removing account-keyed remounts. Key rotation accepts a current and optional previous encryption key, re-encrypts active factors on valid TOTP and pending factors on confirmation. Offline `tsx scripts/rotate-mfa-key.ts` checks decryptability; `--apply` migrates active and pending ciphertext under user locks. Back up database and keys, stop all old-key writers, run dry run, apply, then dry run again (zero requiring rotation) before retiring the previous key. Never commit keys; retain protected backups according to recovery policy. Partial failures require retaining both keys. Test actual maintenance and rollback before production. Reports now require lead-read permission and apply actor SELF/TEAM/ALL_TEAMS/company scope in SQL across leads, calls, users and messages; representative association uses IDs, not names. Platform reports denied pending audited impersonation. CI pending. Lost-all-factors recovery requires independently verified identity and approved operational process, not a software bypass; browser E2E, production-mode MFA coverage, alert delivery and the wider tenant endpoint audit are outstanding.

## Tenant endpoint isolation increment

Support ticket queries and mutations enforce tenant, current actor scope, assignee and linked lead visibility; validate assignment and input, use transactional ticket/reply writes and return uniform 403 for inaccessible IDs. Legacy unassigned tickets are company/system-only; orphaned or cross-tenant links are hidden pending data review. Restricted users create tickets assigned to themselves by default. Team directories and call/message read endpoints enforce effective visibility permission. Compliance checks require verified tenant/record scope (calls resolve their linked lead), and compliance rule access no longer defaults to a sample tenant. Synthetic customer replies are development/test only and require lead edit access. Historical platform impersonation records cannot activate a tenant context until a session-bound audited implementation exists. CI pending; remaining endpoints, workers, data integrity constraints and authorization concurrency still require review. No production readiness claim.

## Worker tenant boundary increment

Import, bulk update and export reload the current actor and active tenant from PostgreSQL, reject non-tenant identities and discard queued impersonation claims. Export eligibility counts apply current SELF/TEAM/ALL_TEAMS/company scope; the previous fabricated download URL is removed (actual export delivery remains unsupported). Queue IDs are prebound to persisted job IDs before publication. Workers reject mismatched tenant/type/actor/queue identity and terminal job replays before updating state; failure callbacks check binding too. Bulk writes compare previously authorized ownership, team and version at mutation time. Job status admin access requires company scope and read permission. Messaging no longer falls back to a demo tenant. Redis integration adds a mismatched-envelope regression. CI pending. Previously queued jobs without a matching queue binding must be reviewed before rollout; drain queues before upgrading. Database-level composite foreign keys/RLS, import deduplication side channels, concurrent permission revocation and independent tenant boundary review remain release gates.

## Database integrity and concurrency increment

See [tenant isolation acceptance](TENANT-ISOLATION.md). Migration 0004 validates live assignment tenant relationships, and workers serialize against current tenant, actor and policy state. New database-negative and concurrent revocation tests included; CI pending. Historical relationship constraints, transaction-scoped RLS and broader HTTP concurrency are explicitly not yet accepted.

## RLS and historical tenant integrity increment

Migration 0005 adds transaction-scoped RLS and historical composite references. Business routes and processors share a scoped transaction, with post-commit queue publication and rechecked live actor/session. Strict production requires separated restricted database logins and external migrations. See TENANT-ISOLATION.md. CI pending; no production changes applied.

## API boundary hardening increment

Exact CORS origin allowlist, strict production CSP (no inline/eval scripts, no external connections), bounded iterative JSON validation, scalar query filters, safe malformed/oversized-body errors, typed numeric and compliance fields, outbound-only user messaging, strict inline audio base64/container signature/size validation, sanitized transcription errors, and browser API path/redirect rejection. Managed preview is explicitly separate from strict production; review actual browser CSP compatibility. Audio validation is container identification, not full media parsing or malware scanning; no arbitrary URL ingestion added. General upload/storage functionality and actual provider sending are not implemented by this batch. Existing CSV delivery, provider timeout/cost controls, complete route-by-route schema coverage, and browser E2E remain open. CI pending.

## Transaction / AI increment

Migration 0006 introduces optional Idempotency-Key receipts for selected create and queue routes, tenant/actor/operation scoped, hashed request identity and 24-hour retention. Replay returns only resource/job ID, never previous customer content; clients must explicitly reuse keys across retries. Concurrent requests serialize in existing tenant transaction. Existing clients without a key are unchanged. External AI production use requires explicit opt-in, server-side audio checks, bounded output and SDK abort signal; cost tracking remains an estimate and provider budgets and data-processing approval are mandatory. Billing/feature mutation placeholders now return 501 instead of false success. Legacy compliance security test uses actual schema and rejects old unsupported field. CI pending; actual payment integration, guaranteed queue publication and provider billing limits are separate work.

## Supply chain, architecture and recovery increment

Mandatory CI repository/history high-confidence secret checks and high/critical dependency audit added. Scan limitations and actual rotation remain subject to review. Tracked demo credential guide replaced. Local static import index and module ownership document added without installing third-party tooling. Backup/restore commands use no shell interpolation, private files, checksum metadata and explicit empty target. CI recovery rehearsal uses synthetic data. Actual encrypted offsite storage, production monitoring/alerting, browser E2E, independent SAST/DAST, dependency remediation and founder acceptance remain required. CI pending.

## Per-change and release gate

Each PR: read AGENTS.md; map affected controls; inspect dependency impact; preserve existing tests; test positive/negative paths; run bun run lint, bun run build and relevant tests; record CI links/counts and unverified controls. No unresolved critical/high security finding may be shipped. Full release review includes secret/history scanning, dependency/SAST, auth/tenant checks, applicable replay/DoS/input checks, deployment configuration, logs/alerts, restore drill, rollback and independent review appropriate to risk. See [release checklist](RELEASE-CHECKLIST.md). Do not deploy without owner approval.

### Supply-chain remediation / recovery compatibility

Targeted dependency remediation: body-parser 1.20.9, shell-quote 1.11.0, source-map-js 1.2.2, ws 8.23.0 and Vite 6.4.4, per GHSA-27r3-jxmh-p828, GHSA-pqg4-j6r4-53mv, GHSA-68fv-2mgg-jv7q, GHSA-37g9-w4hg-h9qr and GHSA-587h-7wmj-h5pm. Lockfile must be regenerated by Bun, reviewed and frozen install/audit rerun; do not invent integrity values. Recovery CI selects matching PostgreSQL 16 tools; backup metadata records PostgreSQL major and restore requires a matching major. Cross-major recovery requires a separately approved upgrade procedure. CI pending.

Bun resolver run 48288012279 generated the five patched package entries and passed high/critical audit (417 checked, 9 below threshold). The exact generated lock diff is now committed; temporary resolver workflow removed, frozen installs restored. No audit exclusions. The remaining lower-severity advisories require triage. Final CI pending.

CI recovery fix: runner package repository did not contain PostgreSQL 16 client tools (run 48288247377). The synthetic recovery job now uses the exact image of its running PostgreSQL service via argument-safe Docker wrappers and a temporary directory. Production maintenance tooling remains unchanged. Low/moderate advisory reporting is a separate non-blocking inventory step; the high/critical gate remains mandatory. Acceptance requires triage of the inventory, not merely the gate.

All nine moderate advisories from run 48289266971 are individually triaged in [DEPENDENCY-TRIAGE.md](DEPENDENCY-TRIAGE.md). That run passed all three mandatory jobs including isolated recovery. Runtime IP/query dependencies and Vite have targeted patched versions; the fixed-path native cleaner replaces rimraf to remove glob/minimatch exposure. Lockfile resolution pending. Residual nested Drizzle Kit esbuild advisory requires toolchain compatibility and risk-owner review. No ignored advisories.

Moderate remediation candidate run 48289840687: 8 of 9 moderate advisories removed; zero critical/high and one moderate remains (nested development esbuild). Exact Bun-generated lock diff committed. All mandatory jobs must pass on the final locked commit. Production acceptance remains separate from branch implementation verification.
