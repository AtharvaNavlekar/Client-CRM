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
