# DialPulse Client CRM — Frontend Test Strategy (DP-UX-010 & DP-UX-012)

## 1. Automated Verification Layers (Executed Locally & Wired in CI)

1. **Real Chromium E2E, `axe-core` Accessibility, 10-Viewport Responsive & CDP Lab Suite (`tests/browser-ux-acceptance.test.ts` — `npm run test:browser:ux`, wired into `.github/workflows/ci.yml` `core-regression`):**
   - **Suite A — Authentication, RBAC & History API Routing (`A1`–`A5`):** Login form rendering + `axe-core`, invalid login error feedback, Owner login/MFA guard, Telecaller RBAC enforcement on `/reports` (verifying 0 demo role-switch buttons), Team Lead History API deep links, Back/Forward navigation, hard reload persistence, Not Found fallback, and `/platform` unauthorized access guard.
   - **Suite B — Interactive Workflows, Focus Traps & Truthful UI (`B1`–`B7`):** Global `/` keyboard search shortcut, Add Lead modal focus trap + Escape dismissal + CRUD persistence, Kanban desktop keyboard stage movement (WCAG 2.5.7), Call Console truthful `"DialPulse Call Logger (Simulated Audio)"` disclosure + live HTTP 403 `QUIET_HOURS` compliance-guard `[role="alert"]` verification, Support Create Ticket dialog + `axe-core` + Escape, Messages & Compliance truthful simulation/unconnected CNAM disclosures, and Loan Products load verification.
   - **Suite C — Real Rendered DOM `axe-core` WCAG 2.2 AA Scan (`C1`–`C3`):** Executes `axe-core` directly inside headless Chromium across the Login screen, all 13 authenticated tenant routes in both Light and Dark themes, open interactive dialogs (`AddLeadModal`, `CallConsoleModal`, `SupportCreateTicket`), and the Mobile Navigation Drawer at `390x844` (**`811` rule passes; `0` critical, `0` serious, `0` moderate, `0` minor violations**).
   - **Suite D — 10-Viewport Responsive & Reflow Verification (`D1`–`D2`):** Measures `document.documentElement.scrollWidth <= window.innerWidth` across all 10 required widths (`320, 360, 390, 480, 768, 1024, 1280, 1440, 1920, 2560`) in both Light and Dark modes (`0` unintended root horizontal overflows), verifies mobile `BottomNavBar` visibility, and confirms clean logout.
   - **Suite E — Chromium CDP Lab Performance Telemetry (`E1`):** Captures real Chromium LCP, CLS, TBT, and JS heap metrics on the running dev server (`LCP=868ms`, `CLS=0.0017`, `TBT=52ms`, `Heap=7.83MB`), complemented by production `dist/` gzipped loopback CDP profiling (`LCP=568ms`, `CLS=0.0017`, `TBT=30ms`, `182.34 KB` gzipped JS transfer).
   - **Browser Binary Resolution:** Uses `chromium.executablePath()` when Playwright's browser is installed (GitHub Actions CI) and automatically falls back to the pre-installed container headless Chromium binary (`/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell`) locally.

2. **Frontend Static UX, Contrast Math, Routing & Integrity Suite (`tests/frontend-ux-hardening.test.ts` — registered in `npm test`):**
   - **URL Routing & RBAC Guards:** Route normalization, canonical bidirectional path mapping (all 14 routes + `/whatsapp` alias), zero PII in paths, unknown route -> Not Found, `/platform` RBAC guard.
   - **WCAG 2.2 AA Contrast Math:** Parses exact hex custom properties from `:root` and `.dark` in `src/index.css` and computes W3C relative luminance contrast ratios (`>= 4.5:1` for text, `>= 3.0:1` for outlines).
   - **Product Integrity Guards:** Scans every `.ts`/`.tsx` file in `src/` to guarantee zero native browser dialogs (`window.alert`, `window.confirm`, `window.prompt`) and zero simulated/hardcoded status strings (`DialPulse Realty`, `openTicketsCount={1}`, `Live Engine Active`, `Meta Cloud API Connected`, `0 Violations`, `fbConnected`, `sheetsConnected`, `#DP-89201`, `TeleCRM 2.0`, `MOCK_LEADERBOARD`, `VERIFIED_CALL_STATS`, etc.).
   - **Accessibility & Performance Contracts:** Verifies skip-to-main link, `#main-content`, `aria-live="polite"`, `React.lazy`/`Suspense`, `popstate` listener, stacked `activeModalStack` + ref-counted `scrollLockCount` focus trap, `useId()` ARIA IDs, `aria-activedescendant`/`aria-controls`, visible Kanban keyboard stage selector, unified `"Messages"` mobile nav label, and reduced-motion/scroll-margin CSS rules.

3. **Existing Security & Backend Regression Suites (Preserved 100%):**
   - `tests/loan-products.test.ts` (16/16 automotive finance API & loop-bound tests)
   - `tests/production-ui.test.ts` (production Express SPA serving & security header tests)
   - `security-tests/run-all.ts` (39/39 RBAC, JWT, XSS, CORS, CSP, rate-limit, compliance, health checks)
   - Full `npm test` suite: 14/18 suites pass locally in the PGlite container; the remaining 4 suites (`mfa.test.ts` #2, `tenant-integrity`, `tenant-rls`, `tenant-runtime`) require external PostgreSQL on `127.0.0.1:5432` and execute in GitHub Actions `core-regression`.

4. **Static, Bundle & Dependency Integrity Gates:**
   - `npm run lint` (`tsc --noEmit` — 0 TypeScript errors)
   - `npm run build` (`vite build && esbuild` — 0 warnings; main `index.js` `250.42 kB` / `47.83 kB` gzip)
   - `bun install --frozen-lockfile` (Bun `1.4.5` — zero lockfile drift)
   - `bun audit --audit-level=high` (`0` high/critical vulnerabilities)

---

## 2. Remaining External & Manual QA Gates (Required Before Production Sign-Off)

Automated Playwright and `axe-core` scans significantly reduce regressions but **do not substitute for human assistive-technology testing, usability research, or remote CI infrastructure validation**:

1. **Human Assistive Technology & Accessibility QA (`UX-REQ-034`):** Execute the step-by-step manual test procedures in `docs/frontend/ACCESSIBILITY-STANDARD.md` (Section 3) covering NVDA (Windows), VoiceOver (macOS/iOS), TalkBack (Android), keyboard-only full CRM navigation, 200% browser zoom, and WCAG 1.4.12 text-spacing overrides.
2. **Real User Research & Usability Validation (`UX-REQ-028`):** Conduct moderated task-completion sessions with actual DialPulse sales agents, team leads, and tenant admins (outside engineering) on lead intake, Kanban triage, call logging, and loan product setup.
3. **Remote GitHub Actions CI Execution:** Run the full CI pipeline (`.github/workflows/ci.yml`) on the target branch to confirm all 4 external-PostgreSQL/Redis suites, `test:browser:ux`, CodeQL, and OWASP ZAP pass on GitHub-hosted runners.
4. **Product Owner Scope Decision (`UX-REQ-035`):** Confirm written approval to classify live carrier/Meta/WhatsApp provider integration as a separate provider-integration workstream outside `DP-UX`.
