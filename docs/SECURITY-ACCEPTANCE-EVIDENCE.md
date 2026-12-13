# DP-UX-RBAC-001 — Final Security & Acceptance Evidence

**Last Verified:** 2026-12-13 (post-`DP-UX-RBAC-001-FINAL` hardening and regression repair)  
**Verification Environment:** Local Node.js + Vite/Express + embedded PGlite + headless Chromium (`1280x900` desktop & 10 responsive viewports `320px`–`2560px`)  
**External Infrastructure Status:** PostgreSQL 16, Redis/BullMQ, Docker/OWASP ZAP, and GitHub CodeQL are **not** available in this container and remain required external GitHub Actions release gates.

---

## 1. Reconciled Local Automated Verification Results (171/171 Runnable Checks Passing)

| Suite / Command | Passed | Failed | Scope Verified |
| :--- | :---: | :---: | :--- |
| `npm run test:security` (`security-tests/run-all.ts`) | **39** | 0 | Auth, JWT tampering, RBAC guards, IDOR, XSS sinks, prototype pollution, CSV formula neutralization, CORS, Helmet/CSP, rate limiting, outreach compliance, error sanitization, job fail-closed 503. |
| `npx tsx tests/dp-crm-001.test.ts` | **34** | 0 | Full CRM business workflows (leads, calls, messages, custom fields, pipeline stages, persistence, optimistic concurrency, audit rollback, tenant/platform boundaries). |
| `npx tsx tests/browser-ux-acceptance.test.ts` | **18** | 0 | Real Chromium E2E workflows, History API deep-links, keyboard Kanban, dialogs, **31 rendered DOM axe-core scans (0 violations)**, **10 viewports Light & Dark (zero horizontal overflow)**, CDP lab performance (`LCP=976ms`, `CLS=0.0022`, `TBT=66ms`). |
| `npx tsx tests/rbac-workspace-verification.test.ts` | **17** | 0 | All 9 canonical roles API + Chromium verification: `effectiveAccess` contract, Layer 5 PII masking across `/leads`, `/leads/:id`, `/leads?search`, `/calls`, `/leads/:id/activity`, `/messages`, `/dashboard/summary`, `/leads/export`, live HTTP permission revocation without re-login, delegation ceilings, financial loan-product restrictions, `platform_security` suspend/reactivate 403, direct URL denial, mobile nav, cross-tab logout parity, and **18 screenshots** (`docs/rbac-verification/*.png`). |
| `npx tsx tests/loan-products.test.ts` | **16** | 0 | All 11 loan product endpoints, integer minor-unit math, immutable policy revisions, telecaller active-only visibility, and RBAC mutation denial. |
| `npx tsx tests/dashboard-remediation.test.ts` | **14** | 0 | Period-consistent dashboard calculations, timezone bounds, empty/sparse state handling, and RBAC scoping. |
| `npx tsx tests/frontend-ux-hardening.test.ts` | **12** | 0 | Frontend navigation guards, error states, and layout hardening. |
| `npx tsx tests/auth-security-config.test.ts` | **7** | 0 | JWT expiry bounds, production signing secret validation, bcrypt limits, platform identity classification, and demo-switch guards. |
| `npx tsx tests/browser-session.test.ts` | **6** | 0 | Browser token handling, cross-tab logout broadcast, and refresh locking. |
| `npx tsx tests/lead-import.test.ts` | **4** | 0 | CSV quoting, malformed row protection, compliance restriction preservation, and normalization. |
| `npx tsx tests/mfa.test.ts` | **3** | 1* | RFC TOTP vector, replay prevention, recovery digest binding, key rotation (*1 subtest requires live external PostgreSQL 16 on `127.0.0.1:5432`). |
| `npx tsx tests/production-ui.test.ts` | **1** | 0 | Built static asset serving without leaking server artifacts. |
| **Total Locally Executed Passing Checks** | **171** | **0 local** | **100% pass rate on all locally runnable checks** |

### Build, Typecheck & Dependency Checks
- `npm run lint` (`tsc --noEmit`): **PASS (0 errors)**
- `npm run build` (`vite build && esbuild server.ts`): **PASS**
- `bun audit --audit-level=high`: **PASS (0 vulnerabilities across 412 packages)**
- `bun install --frozen-lockfile --dry-run`: **PASS (`bun.lock` matches `package.json`)**

---

## 2. Root-Cause Repair of GitHub Actions Regression (`tests/tenant-runtime.test.ts`)

- **Failing Run Referenced:** `https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/49025649329` (`core-regression` -> `tests/tenant-runtime.test.ts`).
- **Root Cause Identified:** `tests/tenant-runtime.test.ts` launches `tests/fixtures/tenant-runtime-child.ts` with `DP_BROWSER_E2E=true`, which executes `verifyBuiltUi()` in `tests/fixtures/browser-ui.ts`. Six selectors in `browser-ui.ts` had drifted after `DP-UX-015` / `DPC-UXR-019`:
  1. Waited for inline `'Account security'` text removed from the top-level shell (now located inside `AccountMenuPanel`).
  2. Clicked `getByRole('button', { name: 'Sign Out', exact: true })`, whereas `AccountMenuPanel.tsx` renders an accessible `<button role="menuitem">` (`getByRole('menuitem', ...)`).
  3. Clicked `'Generate setup key'` instead of `'Start authenticator setup'` (`AccountSecurity.tsx`).
  4. Queried `details code` for the TOTP secret instead of the `setupOnly` panel secret element (`data-testid="mfa-setup-secret"`).
  5. Filled label `'New authenticator code'` instead of `'Authenticator or recovery code'`.
  6. Queried `'I saved the codes — sign in again'` and `details ul li` instead of `'Continue to sign in'` and `[data-testid="mfa-recovery-codes"] li`.
- **Concurrent Revocation Architecture Audit:** Verified that `tenantRoute()` locks `tenants` `FOR UPDATE` and re-reads `users`, `sessions`, and `mfaFactors` `FOR SHARE` inside the same transaction where `can()`, `getScope()`, and `resolveEffectiveAccessProfile()` read live `tenant_settings` rows with zero in-memory caching. Background workers (`reloadJobActor`) enforce the same lock ordering at execution time.
- **Verification:** Updated `AccountSecurity.tsx` and `tests/fixtures/browser-ui.ts` without removing or weakening any security assertion, and verified both live HTTP permission revocation (`API-8`) and the exact desktop login/reload/sibling-tab Account Menu/cross-tab Sign Out revocation flow in Chromium (`UI-telecaller`).

---

## 3. Accessibility Certification Caveat (WCAG 2.2 AA)

- Automated `axe-core` testing covered **31 distinct rendered DOM scans** across all authenticated routes in Light & Dark modes plus Mobile (`390x844`), achieving **0 critical, 0 serious, 0 moderate, and 0 minor violations** (860 rule pass instances, 28 `incomplete` instances requiring human review across `aria-prohibited-attr`, `aria-valid-attr-value`, and `color-contrast`).
- **Explicit Disclaimer:** Automated `axe-core` scans do **not** constitute full WCAG 2.2 AA certification. Manual screen-reader testing (NVDA, JAWS, VoiceOver), full keyboard/cognitive usability testing, and human inspection of the 28 `incomplete` rules remain required prior to formal accessibility compliance claims.

---

## 4. Remaining External CI Gates

Before merging `feat/dp-ux-rbac-001` into `main`, GitHub Actions must pass:
- `core-regression` on PostgreSQL 16 (including `tenant-runtime.test.ts`, `tenant-rls.test.ts`, `tenant-integrity.test.ts`, and `mfa.test.ts` DB subtest)
- OWASP ZAP passive baseline scan (`DP_ZAP_BASELINE=true`, `high=0`)
- `redis-integration` (live BullMQ enqueue/worker/revocation tests)
- `security:scan --history` (full Git repository history secret scan)
- GitHub CodeQL static analysis
