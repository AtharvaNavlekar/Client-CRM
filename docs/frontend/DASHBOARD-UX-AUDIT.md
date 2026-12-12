# DialPulse Client CRM — Enterprise Dashboard UX Audit & Empirical Disposition (`DP-UX-015`)

- **Workstream:** `DP-UX-015` — Enterprise Dashboard Decision Architecture & Human UX Remediation
- **Audit Method:** Live authenticated Chromium inspection across all 6 tenant roles (`owner`, `cto`, `it`, `tl_head`, `tl`, `telecaller`) in Light & Dark themes (`1280x900`, `1024x768`, `390x844`), static code audit, and before/after empirical DOM measurement.
- **Preserved Protections:** `DP-SEC-001`, `DP-HOTFIX-001`, `DP-HOTFIX-002`, `DP-CRM-002-A`, `DP-UX-EXC-001`, Material Design 3 `#00695C` branding, frozen `bun.lock`.

---

## 1. Critique Disposition Table (Evidence-Based Verification)

| # | Reported Critique / Deficiency | Disposition | Empirical Before Evidence | Remediation Implemented (`UX-DASH-*`) |
|---|---|---|---|---|
| 1 | Duplicate `Add Lead` primary action on Dashboard (TopBar + Dashboard hero) | **Confirmed** | DOM audit showed `addLeadButtons: 2` across all 6 roles (`#btn-add-lead-topbar` + Dashboard hero button). | `UX-DASH-005`: Single primary `#btn-add-lead-topbar` action per viewport; removed redundant Dashboard header button. |
| 2 | Duplicate `Refresh` controls without consolidated status timestamp | **Confirmed** | DOM audit showed `refreshButtons: 2` (TopBar icon button + Dashboard button) with no last-successful-refresh timestamp. | `UX-DASH-006`: Hidden TopBar refresh on `/dashboard` (`hideRefreshButton`); single `#btn-dashboard-refresh` with last-successful-sync timestamp (updated only on success) and accessible error + retry. |
| 3 | Full-width `Account security` banner (`<details>`) consuming top viewport chrome on every screen | **Confirmed** | DOM audit showed a `37px` `<details>` strip rendered on every role/route inside `App.tsx`. | `UX-DASH-007`: Relocated routine MFA enrollment/status into User Account Menu modal (`#btn-open-account-security`) and Settings `Account Security` tab (`#tab-security`); preserved mandatory `mfaSetupOnly` full-screen block untouched. |
| 4 | Misleading `"₹85.0 L won rep revenue"` subtext beneath `"Calls Completed: 0"` | **Confirmed** | `dashboard-owner-light-1280.png` (before) displayed `CALLS COMPLETED 0` paired directly with `₹ 85.0 L won rep revenue`. | `UX-DASH-009`: Separated `Calls Completed` (showing connected calls + talk duration) from `Won Value (Est.)` (labeled as estimated opportunity value, never recognized revenue). |
| 5 | False `"All callbacks on track"` subtext when `0` follow-ups were scheduled | **Confirmed** | `tl` and `telecaller` before screenshots displayed `FOLLOW-UPS DUE 0` with `"All callbacks on track"` despite zero scheduled reminders. | `UX-DASH-002`: Four explicit states (`overdue`, `due_today`, `upcoming_only`, `none_scheduled`); displays `"No follow-ups scheduled"` or `"No reminders set (N in Follow-up stage)"`. |
| 6 | Inconsistent reporting periods mixing all-time snapshots with undated activity metrics | **Confirmed** | Legacy `DashboardView` had no global period selector; open pipeline, calls, and won totals mixed all-time and undated records. | `UX-DASH-001` & `UX-DASH-010`: Server-backed `GET /api/dashboard/summary` with 8 validated periods (`today`, `yesterday`, `last_7_days`, `last_30_days`, `this_month`, `previous_month`, `this_quarter`, `custom`), explicit `Snapshot` vs period badges, and genuine prior-period comparison (`insufficient_history`, `zero_prior_baseline`, `no_activity`, `comparable`). |
| 7 | Missing prominent `Requires Attention` Action Center for overdue/urgent exceptions | **Confirmed** | Legacy Dashboard had no prioritized exception queue; users had to inspect multiple screens to find uncontacted leads, overdue callbacks, urgent tickets, or compliance exceptions. | `UX-DASH-002`: Dedicated `#dashboard-action-center` with severity ranking, category filter pills, direct `Open lead` / `Open ticket` / `Review` drill-downs, and compliance-aware `Call` actions (suppressed on compliance exceptions). |
| 8 | Identical dashboard composition across `owner`, `cto`, `it`, `tl_head`, `tl` (zero role differentiation beyond telecaller) | **Confirmed** | Before DOM audit showed identical `totalDashboardScrollH: 1774px` and identical section order across all 5 non-telecaller roles. | `UX-DASH-011`: Role-driven experiences via backend RBAC (`owner` Executive Operations, `cto`/`it` Systems & Operations with above-the-fold Configuration Readiness, `tl_head` Multi-Team Operations, `tl` Team Operations, `telecaller` My Sales Workspace with personal focus queue). |
| 9 | Sidebar collapsed / hidden labels at `1024px`–`1279px` and flat ungrouped navigation list | **Confirmed** | Legacy `Sidebar` auto-collapsed at `1024px–1279px` and showed restricted admin links (`Settings`, `Activity`, `Reports`) to non-authorized roles. | `UX-DASH-003`: Expanded `256px` (`w-64`) desktop default at `1024px+`, user-controlled persisted compact mode (`dialpulse_sidebar_compact`) with tooltips + `aria-label`, 5 clear categories (`Workspace`, `Lead Management`, `Communication`, `Operations`, `Administration` + `Platform`), and permission-aware visibility. |
| 10 | Nested vertical scroll container inside DashboardView | **Confirmed** | Legacy `DashboardView` wrapped itself in `h-full overflow-y-auto` inside `main`. | `UX-DASH-012`: Single dominant scroll container in `App.tsx` wrapping `DashboardView`; clean content flow across `320px`–`2560px`. |
| 11 | Hardcoded pipeline stages & inaccessible visual bars | **Confirmed** | Legacy funnel used static arrays without semantic table equivalent or tenant stage reconciliation. | `UX-DASH-013`: Driven by tenant `pipelineStages` with 100% total reconciliation, Active vs Won vs Lost separation, Bars/Table toggle, clickable stage drill-downs, and always-present `sr-only` semantic table. |
| 12 | Unscoped TopBar search & non-configurable single-character `/` shortcut (WCAG 2.1.4) | **Confirmed** | Global `/` shortcut had no user setting to disable for speech/assistive-tech users. | `UX-DASH-016`: Lead-scoped `"Search leads"` input plus persisted user toggle (`dialpulse_slash_shortcut_enabled`) in User Account Menu. |
| 13 | Mobile `Add Lead` button missing accessible name below `640px` & Dark-mode `#3` rank contrast on `/leaderboard` | **Confirmed (Discovered during `DP-UX-015` axe-core revalidation)** | Full 31-scan `axe-core` audit flagged `#btn-add-lead-topbar` (`button-name` at `390x844`) and `/leaderboard` dark `#3` badge (`3.85:1`). | `UX-DASH-004`: Fixed with `sr-only sm:not-sr-only` label on `#btn-add-lead-topbar` and opaque high-contrast dark badge on `/leaderboard`; `31` rendered scans now report `0` violations. |
| 14 | Human screen-reader (NVDA/VoiceOver/TalkBack) & real-user moderated usability verification | **Requires Human Verification** | Automated `axe-core` and Playwright cannot prove full WCAG conformance or human usability. | Preserved truthfully as `PENDING HUMAN EXECUTION` (`UX-REQ-028`, `UX-REQ-034`). |

---

## 2. Empirical Before vs. After Measurements (Chromium `1280x900` & `1024x768`)

| Metric | Before Remediation (`DP-UX-014` Baseline) | After Remediation (`DP-UX-015`) |
|---|---|---|
| Visible `Add Lead` buttons on `/dashboard` | `2` (all 6 roles) | **`1`** (all 6 roles) |
| Visible `Refresh` buttons on `/dashboard` | `2` (all 6 roles) | **`1`** (consolidated + last-synced timestamp) |
| Full-width top `Account security` `<details>` strip | `1` (`37px` height on every screen) | **`0`** (moved to Account Menu modal & Settings tab; `mfaSetupOnly` preserved) |
| Desktop Sidebar width at `1024x768` | Collapsed icon rail (`~72px`) | **`256px`** expanded default (persisted compact toggle available) |
| Visible Sidebar nav items (`owner` / `tl` / `telecaller`) | `13 / 13 / 13` (restricted links shown) | **`13 / 11 / 10`** (permission-aware) |
| Misleading `"won rep revenue"` under Calls Completed | Present on all roles | **`0` occurrences** |
| False `"All callbacks on track"` with 0 scheduled | Present (`tl`, `telecaller`) | **`0` occurrences** |
| Role-specific dashboard sections | Identical for 5 of 6 roles | Distinct compositions (`owner`, `cto`/`it`, `tl_head`, `tl`, `telecaller`) |
| Rendered `axe-core` WCAG 2.2 AA violations (31 scans) | `0` (prior baseline) | **`0`** (`31` scans, `36` unique rules, `835` pass instances) |
| 10-Viewport horizontal overflow (`320px`–`2560px`, Light & Dark) | `0` | **`0`** |

---

## 3. Before & After Screenshot Inventory

- **Before (`docs/frontend/screenshots/before/`, 13 PNGs):**
  - `dashboard-{owner,cto,it,tl_head,tl,telecaller}-{light,dark}-1280.png`
  - `dashboard-owner-light-1024.png`
- **After (`docs/frontend/screenshots/after/`, 14 PNGs):**
  - `dashboard-{owner,cto,it,tl_head,tl,telecaller}-{light,dark}-1280.png`
  - `dashboard-owner-light-1024.png`, `dashboard-owner-light-390.png`
