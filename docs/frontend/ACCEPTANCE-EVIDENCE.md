# DialPulse Client CRM — Acceptance Evidence (`DP-UX-012` & `DP-UX-013`)

> **Repository & Commit Reconciliation:**
> - **Latest Remote Commit Verified on GitHub Actions:** `4decb15117142b3786d6a936fc2b2979bc0a6a33` (`main`, `2026-12-10T18:45:52Z`).
> - **Container Workspace Note:** `.git` is stripped inside the hosted AI Studio container; remote workflow states were retrieved directly via the GitHub Actions REST API for `AtharvaNavlekar/Client-CRM`.
> - **Post-Baseline Changes (`DP-UX-013`):** Targeted fixes in `LeadsListView.tsx`, `BulkImportModal.tsx`, `SupportView.tsx`, `tests/frontend-ux-hardening.test.ts`, and `tests/browser-ux-acceptance.test.ts` plus governance docs have been verified locally and require a fresh GitHub Actions CI + SAST run once pushed.

---

## 1. Remote GitHub Actions CI & SAST Evidence (Commit `4decb15117142b3786d6a936fc2b2979bc0a6a33`)

| Workflow & Run ID | Job Name & Job ID | Status / Conclusion | Timestamp (UTC) | Verified Checks |
|---|---|---|---|---|
| **CI** [`48620066168`](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48620066168) | `Core Regression (PostgreSQL, Redis-Unavailable Fail-Closed)` (`149415582802`) | `completed` / **`success`** | `2026-12-10T18:46:00Z`–`18:50:21Z` | Frozen Bun `1.4.5` install, PostgreSQL 16 migrate/seed, `test:recovery` backup/restore rehearsal, `lint` + `build`, Drizzle schema check, external Postgres readiness, pinned OWASP ZAP passive scan (`DP_ZAP_BASELINE=true`), all 18 canonical test suites (`DP_BROWSER_E2E=true`), `test:browser:ux`, BullMQ fail-closed exit when Redis unavailable. |
| **CI** [`48620066168`](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48620066168) | `Redis & BullMQ Integration + Security Verification` (`149415582437`) | `completed` / **`success`** | `2026-12-10T18:46:00Z`–`18:46:48Z` | Frozen Bun install, Postgres + Redis 7 + BullMQ worker readiness, `test:integration:redis` (`R01–R19`), `test:rate-limit`, `test:security` (`SECURITY_TEST_REQUIRE_REDIS=true`). |
| **CI** [`48620066168`](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48620066168) | `Supply chain and repository security` (`149415583091`) | `completed` / **`success`** | `2026-12-10T18:46:01Z`–`18:46:16Z` | `security:scan` (source + reachable history), frozen Bun install (`--ignore-scripts`), `arch:map`, mandatory high/critical `security:audit`, advisory triage (`--audit-level=low`). |
| **SAST** [`48620066258`](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48620066258) | `CodeQL SAST (JavaScript and TypeScript)` (`149415581749`) | `completed` / **`success`** | `2026-12-10T18:46:00Z`–`18:48:37Z` | Pinned CodeQL engine, synthetic SARIF gate test, complete SARIF + severe-findings gate passed, scanner output cleaned. |

---

## 2. Local Automated Verification Evidence (Post `DP-UX-013` Consistency Fixes)

| Gate | Command | Exit Code | Measured Result & Evidence |
|---|---|---|---|
| Frozen Dependency Lockfile | `bun install --frozen-lockfile` | `0` | Bun `1.4.5`; `Checked 366 installs across 448 packages (no changes)`. |
| Supply-Chain Vulnerability Audit | `bun audit --audit-level=high` | `0` | `No vulnerabilities found (checked 412 packages)`. |
| TypeScript Strict Typecheck | `npm run lint` (`tsc --noEmit`) | `0` | Zero TypeScript errors across `src/`, `server/`, and `tests/`. |
| Production Client & Server Build | `npm run build` | `0` | `11.92s`, `2,326` modules, `0` warnings. Main `index.js`: `250.84 kB` (`47.99 kB` gzip); `vendor-react.js`: `430.77 kB` (`129.42 kB` gzip); `vendor-icons.js`: `43.32 kB` (`8.56 kB` gzip); **total cold-load initial JS = `724.93 kB` raw / `185.97 kB` gzip** (`-10.2%` gzip vs `207.07 kB` pre-split); `vendor-charts.js`: `417.98 kB` (`121.68 kB` gzip, lazy `/reports` only); `dist/server.cjs`: `507.5 kB`. |
| Frontend UX, Contrast, Integrity & CSV/RBAC Suite | `npx tsx tests/frontend-ux-hardening.test.ts` | `0` | **PASS (12/12)** — Includes new Test #12 verifying CSV formula neutralization (`^[=+\-@\t\r]`) across `LeadsListView`, `ActivityLogsView`, `LeaderboardView`, RBAC `leads:export`/`leads:import` gating, and zero legacy `telecrm_sample_leads_india.csv` filenames. |
| Real Chromium E2E, `axe-core` WCAG 2.2 AA, 10-Viewport & CDP Lab Suite | `npx tsx tests/browser-ux-acceptance.test.ts` (`npm run test:browser:ux`) | `0` | **PASS (18/18)** — Includes Telecaller RBAC check hiding `Export Filtered CSV`/`Import Leads CSV` (`A4`), genuinely executed Support Create Ticket dialog (`B5` `#btn-new-ticket`), live HTTP 403 `QUIET_HOURS` inline alert (`B4`), **`31` distinct rendered DOM `axe-core` scans**, **`36` unique WCAG 2.2 AA rules passed**, **`837` total pass instances**, **`0` critical / `0` serious / `0` moderate / `0` minor violations**, **`24` incomplete items across `3` unique rules** (`aria-prohibited-attr`, `aria-valid-attr-value`, `color-contrast` tracked for human review), `1,147` inapplicable instances, and **`0` horizontal overflow across all 10 viewports (`320px`–`2560px`) in Light & Dark modes**. |
| Automotive Finance Loan Products (`DP-CRM-002-A`) | `npx tsx tests/loan-products.test.ts` | `0` | **PASS (16/16)** — CRUD, RBAC, tenant isolation, loop-bound validation preserved. |
| Security Test Harness (`DP-SEC-001`) | `npm run test:security` | `0` | **PASS (39/39)** — Verified cleanly against fresh production build & rate-limit state (`0` vulnerabilities). |

---

## 3. Remaining External & Manual Acceptance Gates (Pending)

| Gate ID | Requirement / Gate | Status | Governing Artifact |
|---|---|---|---|
| `EXT-CI-01` | Re-run GitHub Actions CI + CodeQL SAST after pushing `DP-UX-013` consistency fixes & docs | **Pending Push** | `.github/workflows/ci.yml`, `RELEASE-SIGNOFF.md` |
| `EXT-QA-02` | `UX-REQ-034` — Human manual assistive-technology QA (13 categories + 24 `axe-core` `incomplete` items) | **Pending Human Execution** | `MANUAL-QA-CHECKLIST.md` |
| `EXT-QA-03` | `UX-REQ-028` — Moderated real-user usability research (`>= 8` participants across 5 roles) & business UAT | **Pending Human Execution** | `USER-RESEARCH.md`, `USER-ACCEPTANCE-TESTING.md` |
| `EXT-PO-04` | `UX-REQ-035` — Product Owner decision on proposed external provider integration scope exclusion | **Pending PO Approval** | `SCOPE-EXCLUSION-RECORD.md` |
