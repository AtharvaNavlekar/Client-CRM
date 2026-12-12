# DPC-UXR Evidence Manifest

**Verification Date:** 2026-12-12  
**Runtime Target:** `http://127.0.0.1:3000` (AI Studio preview container; Express + PostgreSQL/PGlite + Vite production bundle)

---

## 1. Baseline Visual Audit Preservation (Untouched)

The pre-redevelopment baseline evidence remains preserved verbatim on disk:
- **Canonical local audit directory:** `dialpulse-ui-audit/` (389 PNG screenshots, 43 `axe-core` JSON reports, coverage matrix, and browser logs)
- **Archived audit bundles:** `public/DialPulse-Client-CRM-UI-Audit-Part1.zip`, `public/DialPulse-Client-CRM-UI-Audit-Part2.zip`, `public/DialPulse-Client-CRM-UI-Audit-Part3.zip`
- **External Google Drive Note:** External Google Drive URLs cannot be fetched directly from inside this isolated container without user OAuth; the identical canonical baseline artifact directory on disk (`dialpulse-ui-audit/`) served as the verified local source of truth.

---

## 2. Automated Verification Test Runs (Post-DPC-UXR)

| Suite Command | Scope | Result | Date |
| :--- | :--- | :--- | :--- |
| `npm run lint` (`tsc --noEmit`) | Full TypeScript strict typecheck across client & server | **PASS (0 errors)** | 2026-12-12 |
| `npm run build` | Vite client production build + esbuild server bundle | **PASS** | 2026-12-12 |
| `npx tsx tests/frontend-ux-hardening.test.ts` | Routing, WCAG Light/Dark contrast, zero fake status, keyboard/ARIA, CSV injection | **PASS (12/12)** | 2026-12-12 |
| `npx tsx tests/dashboard-remediation.test.ts` | `DP-UX-015` metric engine, `/api/dashboard/summary` RBAC/tenant isolation, Chromium UI1–UI6, 10-viewport reflow | **PASS (14/14)** | 2026-12-12 |
| `npx tsx tests/browser-ux-acceptance.test.ts` | 18 Chromium end-to-end UX, accessibility, keyboard, responsive, and multi-role acceptance checks | **PASS (18/18)** | 2026-12-12 |
| `npx tsx tests/loan-products.test.ts` | `DP-CRM-002-A` loan catalog, eligibility rules, checklist definitions, workflow stages, policy revisions | **PASS (16/16)** | 2026-12-12 |
| `npm run test:security` | `DP-SEC-001` 9-category security harness (IDOR, RBAC, Auth/JWT, XSS/CSV, CORS/CSP, Concurrency, Rate Limits, Outreach Compliance, Fail-closed Queue) | **PASS (39/39, 0 vulnerabilities)** | 2026-12-12 |
| `npx tsx tests/browser-session.test.ts` | Preview session transport, refresh serialization, logout & MFA payload integrity | **PASS (6/6)** | 2026-12-12 |
| `npx tsx tests/production-ui.test.ts` | Production static asset serving isolation (zero server artifact leaks) | **PASS (1/1)** | 2026-12-12 |
| Live Playwright + `axe-core` DPC-UXR Verification | 22 WCAG 2.2 AA scans (Desktop 1440x900 Light/Dark + Mobile 390x844 Light) + defect assertions (`UX-001`–`UX-020`) | **PASS (0 violations, 597 rule passes, 0 page errors)** | 2026-12-12 |

**Raw Machine Output:** `docs/frontend/redevelopment/live-verification-results.json`

---

## 3. Post-Fix Visual Evidence Screenshots (`docs/frontend/redevelopment/screenshots/`)

| # | Filename | Route / State | Viewport | Theme | Key Defects Verified |
| :---: | :--- | :--- | :--- | :--- | :--- |
| 01 | `01-login-desktop-light.png` | `/login` (Pre-auth) | `1440x900` | Light | `UX-017`, `UX-018`, `UX-020` |
| 02 | `02-login-desktop-dark.png` | `/login` (Pre-auth Dark) | `1440x900` | Dark | `UX-012`, `UX-020` |
| 03 | `03-dashboard-owner-desktop-light.png` | `/dashboard` (Owner) | `1440x900` | Light | `UX-003`, `UX-005`, `UX-012` |
| 04 | `04-dashboard-owner-scrolled-light.png` | `/dashboard` (Scrolled 600px) | `1440x900` | Light | `UX-005` (zero blank void) |
| 05 | `05-add-lead-modal-desktop-light.png` | `AddLeadModal` open | `1440x900` | Light | `UX-001` |
| 06 | `06-account-security-modal-desktop-light.png` | TopBar Account Security modal | `1440x900` | Light | `UX-004` |
| 07 | `07-leads-desktop-light.png` | `/leads` (Saved Views + progressive filter) | `1440x900` | Light | `UX-006`, `UX-007`, `UX-017` |
| 08 | `08-pipeline-desktop-light.png` | `/pipeline` (Kanban board) | `1440x900` | Light | `UX-003`, `UX-008` |
| 09 | `09-loan-products-desktop-light.png` | `/loan-products` | `1440x900` | Light | `UX-003`, `DP-CRM-002-A` |
| 10 | `10-calls-desktop-light.png` | `/calls` | `1440x900` | Light | `UX-003`, `UX-016`, `UX-017` |
| 11 | `11-compliance-caller-id-desktop-light.png` | `/compliance` (Caller Identity tab) | `1440x900` | Light | `UX-003`, `UX-014` (`0` broken imgs) |
| 12 | `12-reports-desktop-light.png` | `/reports` (Owner) | `1440x900` | Light | `UX-003`, `UX-013`, `UX-017` |
| 13 | `13-settings-security-desktop-light.png` | `/settings` (Personal vs Workspace + `#tab-security`) | `1440x900` | Light | `UX-004`, `UX-011`, `UX-017` |
| 14 | `14-dashboard-owner-desktop-dark.png` | `/dashboard` (Owner Dark) | `1440x900` | Dark | `UX-012` |
| 15 | `15-leads-desktop-dark.png` | `/leads` (Dark) | `1440x900` | Dark | `UX-012`, `UX-006`, `UX-007` |
| 16 | `16-leads-mobile-light.png` | `/leads` (Mobile) | `390x844` | Light | `UX-002`, `UX-003`, `UX-010` |
| 17 | `17-pipeline-mobile-light.png` | `/pipeline` (Mobile stage tabs) | `390x844` | Light | `UX-009`, `UX-003` |
| 18 | `18-dashboard-mobile-light.png` | `/dashboard` (Mobile) | `390x844` | Light | `UX-005`, `UX-010` |
| 19 | `19-dashboard-telecaller-desktop-light.png` | `/dashboard` (Telecaller `SELF` scope) | `1440x900` | Light | Role-based dashboard isolation |
