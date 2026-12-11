# DialPulse Client CRM — Frontend Test Strategy (`DP-UX-010`–`DP-UX-013`)

## 1. Automated Verification Layers (Executed Locally & in GitHub Actions CI)

1. **Real Chromium E2E, `axe-core` Accessibility, 10-Viewport Responsive & CDP Lab Suite (`tests/browser-ux-acceptance.test.ts` — `npm run test:browser:ux`, wired into `.github/workflows/ci.yml` `core-regression`):**
   - **Suite A — Authentication, RBAC & History API Routing (`A1`–`A5`):** Login rendering + `axe-core`, invalid credentials error feedback, Owner MFA restriction guard, Telecaller RBAC enforcement on `/reports` (0 demo role-switch buttons) and `/leads` overflow menu (verifying `Export Filtered CSV` and `Import Leads CSV` are hidden), Team Lead History API deep links, Back/Forward, reload persistence, Not Found fallback, and `/platform` unauthorized access guard.
   - **Suite B — Interactive Workflows, Focus Traps & Truthful UI (`B1`–`B7`):** Global `/` search shortcut, Add Lead modal focus trap + Escape + CRUD, Kanban desktop keyboard stage movement (WCAG 2.5.7), Call Console truthful `"DialPulse Call Logger (Simulated Audio)"` disclosure + live HTTP 403 `QUIET_HOURS` inline `[role="alert"]`, Support Create Ticket dialog (`#btn-new-ticket` strictly required — no conditional skip) + `axe-core` + Escape, Messages & Compliance truthful simulation/unconnected CNAM disclosures, and Loan Products catalog load.
   - **Suite C — Rendered DOM `axe-core` WCAG 2.2 AA Coverage (`C1`–`C3`):** Executes **`31` distinct rendered DOM scans** across Login, all 13 authenticated tenant routes (Light & Dark), open interactive dialogs (`AddLeadModal`, `CallConsoleModal`, `SupportCreateTicket`), and Mobile Drawer (`390x844`). Reports exact **`36` unique passing WCAG 2.2 AA rules**, **`837` total pass instances**, **`0` violations** (`critical`/`serious`/`moderate`/`minor`), **`24` incomplete (manual review) instances across `3` unique rules** (`aria-prohibited-attr`, `aria-valid-attr-value`, `color-contrast`), and `1,147` inapplicable instances.
   - **Suite D — 10-Viewport Responsive & Reflow Verification (`D1`–`D2`):** Verifies `0` unintended root horizontal overflows across `320, 360, 390, 480, 768, 1024, 1280, 1440, 1920, 2560` in Light & Dark modes, `BottomNavBar` breakpoint visibility, and clean logout.
   - **Suite E — Chromium CDP Lab Performance Telemetry (`E1`):** Captures loopback Chromium LCP, CLS, TBT, and JS heap metrics.

2. **Frontend Static UX, Contrast Math, Routing, CSV/RBAC & Integrity Suite (`tests/frontend-ux-hardening.test.ts` — `12/12` in `npm test`):**
   - Route normalization & bidirectional path mapping, `/platform` RBAC guard, WCAG 2.2 AA mathematical token contrast (`:root` & `.dark`), zero native browser dialogs (`window.alert/confirm/prompt`), zero simulated status literals, skip-link/landmark/lazy/popstate contracts, modal focus-trap & ARIA contracts, reduced-motion/scroll-margin CSS rules, and **Test #12** verifying spreadsheet formula neutralization (`^[=+\-@\t\r]`) across all CSV exporters (`LeadsListView`, `ActivityLogsView`, `LeaderboardView`), `leads:export`/`leads:import` RBAC gating, and zero legacy `telecrm_` sample filenames.

3. **Backend, Security, PostgreSQL, Redis/BullMQ, SAST & Passive DAST Suites (Preserved 100%):**
   - All 18 canonical `npm test` suites (external PostgreSQL 16 in CI `core-regression`), `tests/loan-products.test.ts` (`16/16`), `security-tests/run-all.ts` (`39/39`), `test:integration:redis` (`R01–R19`), `test:rate-limit`, BullMQ fail-closed `R20`, `test:recovery` backup/restore rehearsal, pinned OWASP ZAP passive scan (`DP_ZAP_BASELINE=true`), CodeQL SAST SARIF gate, `bun install --frozen-lockfile`, and `bun audit --audit-level=high`.
   - Verified green on baseline commit `4decb15117142b3786d6a936fc2b2979bc0a6a33` (CI `48620066168`, SAST `48620066258`); fresh remote CI run required after pushing `DP-UX-013` updates.

---

## 2. Human & External Acceptance Gates (Required Before Release Sign-Off)

Automated tests do **not** establish 100% WCAG compliance, usability validation, or zero vulnerabilities on their own:
1. **Manual Assistive Technology QA (`UX-REQ-034`):** Execute all 13 categories in `docs/frontend/MANUAL-QA-CHECKLIST.md` (including reviewing the `24` `axe-core` `incomplete` items).
2. **Moderated Real-User Research & Business UAT (`UX-REQ-028`):** Execute `docs/frontend/USER-RESEARCH.md` (`>= 8` participants across 5 roles) and `docs/frontend/USER-ACCEPTANCE-TESTING.md` using synthetic staging records.
3. **Scope Exclusion Governance (`UX-REQ-035`):** Obtain Product Owner decision on `docs/frontend/SCOPE-EXCLUSION-RECORD.md`.
4. **Final Remote CI & Release Sign-Off:** Confirm green CI + SAST on the pushed `DP-UX-013` commit and complete `docs/frontend/RELEASE-SIGNOFF.md`.
