# DialPulse Client CRM — Acceptance Evidence (DP-UX-012)

> **Environment Note (Git Metadata):** The hosted AI Studio container strips `.git` from `/app/applet`, so `git status` / `git diff` cannot be executed locally. Recovery verification was therefore performed via full source-tree audit, strict TypeScript typechecking, production build inspection, frozen lockfile verification, and live end-to-end Chromium execution.

---

## 1. Automated Verification Evidence (Independently Executed in DP-UX-012)

| Gate | Command | Exit Code | Measured Result & Evidence |
|---|---|---|---|
| Frozen Dependency Lockfile | `bun install --frozen-lockfile` | `0` | Bun `1.4.5` (matches `.github/workflows/ci.yml`); `Checked 366 installs across 448 packages (no changes)`. |
| Supply-Chain Vulnerability Audit | `bun audit --audit-level=high` | `0` | `No vulnerabilities found (checked 412 packages)`. |
| TypeScript Strict Typecheck | `npm run lint` (`tsc --noEmit`) | `0` | Zero TypeScript errors across `src/`, `server/`, and `tests/`. |
| Production Client & Server Build | `npm run build` | `0` | Zero warnings (`10.83s`, 2,326 modules). Main `index.js`: `250.42 kB` (`47.83 kB` gzip, down 77% gzip); `vendor-react.js`: `430.77 kB` (`129.42 kB` gzip); `vendor-charts.js`: `417.98 kB` (`121.68 kB` gzip, lazy `/reports` only); `dist/server.cjs`: `507.5 kB`. |
| Real Chromium Browser E2E, `axe-core` WCAG 2.2 AA, 10-Viewport Responsive & CDP Lab Suite | `npx tsx tests/browser-ux-acceptance.test.ts` (registered as `npm run test:browser:ux`) | `0` | **18/18 real Chromium checks PASSED** using `/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell`. Includes: login, invalid credentials, owner/MFA guard, telecaller Reports RBAC, History API Back/Forward/Reload/Not Found/`/platform` guard, `/` shortcut, Add Lead modal focus trap + CRUD, Kanban keyboard stage move, Call Console compliance-guarded feedback (HTTP 403 `QUIET_HOURS` inline `role="alert"`), Support dialog Escape close, truthful Messages/Compliance/Loan Products checks, **811 `axe-core` WCAG 2.2 AA passes with `0` critical / `0` serious / `0` moderate / `0` minor violations** across Login + 13 routes Light & Dark + open modals + Mobile Drawer at `390x844`, and **0 horizontal overflow across all 10 viewports (`320`–`2560px`) in Light & Dark modes**. |
| Production Bundle Chromium CDP Lab Profile | Loopback gzipped `dist/` static server + Chromium CDP `Performance.enable` | `0` | `LCP = 568 ms` (`<= 2500 ms`), `CLS = 0.0017` (`<= 0.1`), `TBT = 30 ms` (`<= 200 ms`), `DCL = 185 ms`, `Load = 186 ms`, `8` initial requests (`3` JS chunks), `182.34 KB` initial gzipped JS transfer, `24.96 KB` gzipped CSS, `4.14 MB` JS heap. |
| Frontend UX, Contrast & Integrity Suite | `npx tsx tests/frontend-ux-hardening.test.ts` | `0` | **PASS** — Routing, RBAC guards, WCAG AA token math, zero native browser dialogs, zero simulated status strings, A11y/lazy contracts. |
| Automotive Finance Loan Products Suite (`DP-CRM-002-A`) | `npx tsx tests/loan-products.test.ts` | `0` | **PASS (16/16)** — CRUD, RBAC, tenant isolation, loop-bound validation preserved. |
| Production UI Serving & SPA Fallback Suite | `npx tsx tests/production-ui.test.ts` | `0` | **PASS** — CSP headers, History API SPA fallback, `/api/*` non-interception verified. |
| Canonical Regression Suites (Local PGlite-Compatible) | `lead-import`, `auth-security-config`, `browser-session`, `api-security`, `communications-security`, `hardening-security`, `request-receipts`, `auth-and-compliance`, `lead-profile`, `regression-fixes`, `dp-crm-001` | `0` | **14 of 18** `npm test` files PASS in local container; 4 PostgreSQL-service suites (`mfa.test.ts` #2, `tenant-integrity`, `tenant-rls`, `tenant-runtime`) require external PostgreSQL `127.0.0.1:5432` provided by GitHub Actions `core-regression`. |
| Security Test Harness (`DP-SEC-001`) | `npm run test:security` (`tsx security-tests/run-all.ts`) | `0` | **PASS (39/39)** — RBAC, JWT, XSS/injection, CORS/CSP, concurrency, rate limiting, outreach compliance, fail-closed jobs, health endpoints. |
| AI Studio Preview & SPA Routing Probes | `curl` against `http://127.0.0.1:3000` (`/`, `/leads`, `/dashboard`, `/loan-products`, `/health/ready`, `/api/nonexistent-probe`) | `0` | HTML `200` for SPA routes, JSON `200` for `/health/ready`, JSON `404` for `/api/nonexistent-probe` (SPA fallback never intercepts `/api/*`). |

---

## 2. Real Defects Discovered & Remediated During DP-UX-012 Independent Verification

1. **Mobile TopBar Overlap at 390px (`Button.tsx` + `TopBar.tsx`):** Tailwind v4 CSS utility ordering caused `Button`'s base `inline-flex` to override `hidden xl:inline-flex`, keeping `#btn-quick-call` and `#btn-bulk-import` visible on 390px mobile and blocking clicks on `#btn-open-sidebar`. Fixed via explicit display-utility detection in `Button.tsx` and responsive wrappers + `min-w-0 flex-1` search container in `TopBar.tsx`.
2. **CI `browser-ui.ts` Selector Regression (`TopBar.tsx`):** `role="menuitem"` on `Sign Out` broke `tests/fixtures/browser-ui.ts` (`getByRole('button', { name: 'Sign Out', exact: true })`). Fixed by keeping `Sign Out` as a native `<button>` inside `role="dialog" aria-label="User account menu"`.
3. **Leftover Demo Role-Switch Buttons (`ReportsView.tsx`):** Removed `"Switch to Team Lead"` and `"Switch to Owner"` buttons in the telecaller restricted view and verified via Chromium test `A4`.
4. **60 Rendered DOM `axe-core` WCAG 2.2 AA Violations (13 Critical + 47 Serious -> 0/0/0/0):**
   - **Critical (13 -> 0):** Added `aria-label` to `LeadsListView` pagination prev/next buttons, `DashboardView` activity-range `<Select>`, 9 unlabeled inputs in `TrustComplianceView`, 6 pipeline stage inputs + `role="tab"`/`aria-selected` in `SettingsView`, and `htmlFor` + `role="alert"` in `AddLeadModal` & `CallConsoleModal`.
   - **Serious (47 -> 0):** Fixed `label-content-name-mismatch` on `Sidebar` collapse toggle and `TopBar` `#btn-user-role-dropdown` (using `sr-only` text while preserving `browser-ui.ts` selector matching); upgraded low-contrast `bg-emerald-600`, `text-slate-400`, `text-teal-600`, `text-amber-600`, and bare dark-mode `text-[#475569]` / `text-slate-500` across `avatarColors.ts`, `KanbanBoard.tsx`, `LeadCard.tsx`, `CallsView.tsx`, `WhatsAppView.tsx`, `ReportsView.tsx`, `SupportView.tsx`, `ActivityLogsView.tsx`, `SettingsView.tsx`, `AuthBrand.tsx`, and `LoginForm.tsx`.

---

## 3. Remaining External / Manual Acceptance Gates (Honestly Pending)

Passing automated `axe-core`, security tests, and CDP lab checks **does NOT establish 100% WCAG compliance, zero vulnerabilities, or production release readiness on its own.** The following mandatory gates remain **Pending External Acceptance**:

| Gate ID | Gate Description | Why Pending | Required Next Action |
|---|---|---|---|
| EXT-QA-01 | Remote GitHub Actions CI run (`core-regression` with external PostgreSQL 16 + ZAP + `test:browser:ux`, `redis-integration`, `supply-chain`, CodeQL) | Container lacks `.git` / remote push access and external PostgreSQL/Redis services. | Push branch / open PR and verify all 4 GitHub Actions workflows + CodeQL pass. |
| EXT-QA-02 | Human assistive technology manual QA (`UX-REQ-034`): NVDA (Windows), VoiceOver (macOS/iOS), TalkBack (Android), keyboard-only full workflow pass, 200% browser zoom, WCAG 1.4.12 text spacing | Requires real human screen-reader and assistive-device evaluation; automated `axe-core` catches ~30–40% of accessibility defects. | Execute concrete manual QA checklist in `ACCESSIBILITY-STANDARD.md`. |
| EXT-QA-03 | Real user research & moderated usability validation (`UX-REQ-028`): 5–8 participants across 3+ sales/manager roles | `USER-RESEARCH.md` personas and metrics are provisional unvalidated hypotheses. | Run discovery & usability sessions using `USER-RESEARCH.md` scripts and update metrics with observed field data. |
| EXT-QA-04 | Product Owner approval of `UX-REQ-035` proposed scope exclusion (live carrier SIP/CNAM & Meta Cloud API webhook credentials) | External third-party telecom/Meta credentials are out of scope for frontend hardening. | Obtain formal PO sign-off to defer `UX-REQ-035` to backend/telephony phase. |
