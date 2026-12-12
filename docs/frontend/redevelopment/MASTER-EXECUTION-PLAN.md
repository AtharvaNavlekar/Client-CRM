# DPC-UXR Master Execution Plan — DialPulse Client CRM

**Program Namespace:** `DPC-UXR`  
**Product:** DialPulse Client CRM (`https://github.com/AtharvaNavlekar/Client-CRM`)  
**Baseline Commit Reference:** Post-`8cb16a9a124513181f624bddfb94a16baabd199c` + `DP-UX-015` (local workspace; no `.git` directory mounted in container)  
**Audit Baseline Reference:** `dialpulse-ui-audit/` (389 baseline PNG captures, 43 baseline `axe-core` JSON reports, packaged in `public/DialPulse-Client-CRM-UI-Audit-Part{1,2,3}.zip`)  
**Execution Date:** 2026-12-12  

---

## 1. Program Governance & Non-Negotiable Protections

All redevelopment waves preserved the following invariants without regression:
- **Security Hardening (`DP-SEC-001`)**: Server-side RBAC, CSRF origin/token checks, JWT revocation, rate limiting, Helmet CSP, formula-injection CSV neutralization, and zero `dangerouslySetInnerHTML` or native `window.alert`/`confirm`/`prompt`.
- **Preview & Dev Auth Compatibility (`DP-HOTFIX-001` & `DP-HOTFIX-002`)**: Preview session transport and isolated development accounts preserved.
- **Loan Products Engine (`DP-CRM-002-A`)**: Full catalog, eligibility rules, document checklist definitions, workflow stages, and immutable policy revisions preserved (`16/16` tests passing).
- **Dashboard Decision Architecture (`DP-UX-015`)**: Role-specific Owner/CTO/IT/TL/Telecaller dashboards, `/api/dashboard/summary`, period switcher, and WCAG 2.1.4 `/` shortcut toggle preserved (`14/14` tests passing).
- **Brand & Data Architecture**: `#00695C` primary teal brand, Roboto / Plus Jakarta Sans / JetBrains Mono typography, PostgreSQL + Drizzle ORM, Redis + BullMQ fail-closed job queue, and multi-tenant isolation preserved.
- **Historical Documentation**: All pre-existing files under `docs/frontend/` remain untouched; all `DPC-UXR` artifacts live exclusively under `docs/frontend/redevelopment/`.

---

## 2. Controlled Five-Wave Execution Architecture

| Wave | Workstream IDs | Scope | Execution Status |
| :--- | :--- | :--- | :--- |
| **Wave 1: Audit Reconciliation & Foundation** | `DPC-UXR-001`, `DPC-UXR-002` | Reconcile all 20 canonical UX defects (`UX-001`–`UX-020`) from baseline captures; upgrade Light/Dark Material Design 3 design tokens (`src/index.css`); build 8 reusable enterprise primitives (`Tabs`, `SideSheet`, `FormField`, `StatusChip`, `PermissionGuardUI`, `ChartFrame`, `SavedViewSelector`, `PageToolbar`). | **Completed & Verified** |
| **Wave 2: Shell, Auth, Account Security & Scroll Integrity** | `DPC-UXR-003` | Eliminate blank Account Security modal/tab (`UX-004`), fix Dashboard nested scroll void (`UX-005`), add pre-auth Dark Mode toggle (`UX-020`), enforce 44px mobile / 40px desktop TopBar touch targets (`UX-010`), and ensure semantic `<h1>` on pre-auth views (`UX-017`). | **Completed & Verified** |
| **Wave 3: Core CRM Workflows (Leads, Profile & Pipeline)** | `DPC-UXR-004`, `DPC-UXR-005`, `DPC-UXR-006` | Fix `AddLeadModal` `Escape` & inline dirty-state confirmation (`UX-001`); redevelop Leads toolbar with Saved Views, progressive desktop filters, WCAG 2.5.3 mobile filter label (`UX-002`), and `sessionStorage` context persistence (`UX-007`); streamline Pipeline cards (`UX-008`) and add mobile stage selector (`UX-009`). | **Completed & Verified** |
| **Wave 4: Operational Modules, Compliance, Reports & Settings** | `DPC-UXR-007`–`DPC-UXR-013` | Fix broken Compliance Caller Identity image (`UX-014`); refactor Settings into hierarchical Personal vs Workspace navigation (`UX-011`); harden Calls/WhatsApp truthful status boundaries (`UX-016`); add empty-data explanations & RBAC `<h1>` on Reports (`UX-013`); enforce `tabIndex={0}` keyboard-accessible scrollable regions (`UX-003`) and semantic `<h1>` across all modules (`UX-017`). | **Completed & Verified** |
| **Wave 5: Cross-Product Boundaries, Live QA & Release Governance** | `DPC-UXR-014`, `DPC-UXR-016`, `DPC-UXR-017` | Document Client CRM vs Central CRM vs Integration Service boundaries (preserving `DPC-UXR-015` gap for historical `DP-UX-015`); run full automated regression (`106` automated tests across 7 suites) + live Chromium Playwright & `axe-core` WCAG 2.2 AA verification (`22` scans, `0` violations, `19` fresh after-fix screenshots); publish all 19 release governance docs. | **Completed (Automated Verified; Human Sign-off Pending)** |
