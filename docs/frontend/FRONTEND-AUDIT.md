# DialPulse Client CRM — Frontend Audit (DP-UX-000, DP-UX-011 & DP-UX-012)

- **Workstream:** `DP-UX` — Enterprise Frontend and User Experience Hardening
- **Audit Baseline Reference Commit:** `2b742ec595e4c4b346b23542f07ff9ce76c96136`
- **Current Repository State:** Post `DP-CRM-002-A` (Loan Products + loop-bound fixes + frozen `bun.lock`) and `DP-UX-000` through `DP-UX-012` recovery & independent browser verification.
- **Audit Methodology:** Static source inspection, mathematical WCAG 2.2 AA contrast verification, real headless Chromium E2E (`playwright`), real rendered DOM `axe-core` WCAG 2.2 AA auditing across Light & Dark themes, 10-viewport responsive overflow verification (`320px`–`2560px`), Vite bundle splitting + Chromium CDP lab performance profiling, TypeScript static checks, and automated security/backend regression verification.

---

## 1. Initial Baseline Findings (Pre-Hardening)

### 1.1 Accessibility Defects (WCAG 2.2 AA)
| ID | Severity | Baseline Defect | Remediation Applied |
|---|---|---|---|
| A11Y-01 | Critical | `Dialog.tsx` called `useModalFocusTrap(isOpen)` without `onClose`, had static ARIA IDs, and lacked backdrop click handling. | Fixed signature to `useModalFocusTrap(isOpen, onClose, initialFocusSelector)`, generated unique IDs via `useId()`, added `tabIndex={-1}` and 44px close button. |
| A11Y-02 | Critical | `useModalFocusTrap.ts` lacked nested modal stack coordination and reference-counted scroll locks, allowing Escape to dismiss parent modals or unlock scroll prematurely. | Implemented `activeModalStack` + reference-counted `scrollLockCount` + `requestAnimationFrame` focus restoration. |
| A11Y-03 | High | `BottomSheet.tsx` and `LeadPreferencePortalModal.tsx` did not trap keyboard focus or provide `role="dialog" aria-modal="true"`; checkbox in `LeadPreferencePortalModal` used `<label onClick>` instead of `<input onChange>`. | Integrated `useModalFocusTrap`, ARIA dialog attributes, unique `useId()` titles, and native checkbox `onChange`. |
| A11Y-04 | High | `LeadCard.tsx` hid the stage selector dropdown with `lg:hidden`, preventing desktop keyboard users from moving Kanban cards across stages without pointer drag-and-drop (WCAG 2.5.7). | Removed `lg:hidden` so every Kanban card exposes a keyboard-accessible stage selector on all viewports. |
| A11Y-05 | High | Semantic tokens in `src/index.css` failed WCAG AA 4.5:1 contrast (`#059669` success = 3.77:1, `#D97706` warning = 3.19:1, `#0284C7` info = 4.10:1, `#94A3B8` outline = 2.56:1). | Hardened all light & dark semantic tokens in `src/index.css` (`#047857`, `#B45309`, `#0369A1`, `#64748B` light / `#7E8FA6` dark) verified mathematically by automated contrast tests. |
| A11Y-06 | Medium | Missing skip-to-main-content link, missing `#main-content` focus landmark, missing `scroll-margin` for sticky headers (WCAG 2.4.11), and missing `aria-activedescendant`/`aria-controls` on `MaterialDropdown`. | Added `.skip-to-main`, `id="main-content" tabIndex={-1}`, `:focus-visible` scroll margins, and full ARIA combobox/listbox semantics on `MaterialDropdown`. |
| A11Y-07 | Medium | Clickable `<div>` elements used for interactive rows in `DashboardView` and `LeaderboardView`, and sortable `<th>` elements in `LeadsListView` were not keyboard-activatable `<button>` controls. | Converted interactive rows to semantic `<button>` elements and wrapped sortable `<th>` headers in `<button>` with `aria-sort`. |

### 1.2 Product Integrity & Truthfulness Defects (DP-UX-002)
| ID | Severity | Baseline Defect | Remediation Applied |
|---|---|---|---|
| INT-01 | Critical | `PlatformDashboardView.tsx` used 5 `window.alert`, 2 `window.prompt`, and 1 `window.confirm` calls; `SettingsView.tsx` used `confirm('Reset TeleCRM 2.0...')`. | Replaced every native browser dialog across `src/` with accessible `Dialog` modals and inline `role="status"` / `role="alert"` banners. Verified zero occurrences in `src/`. |
| INT-02 | Critical | `GettingStartedView.tsx` rendered simulated Facebook/Google Sheets connect toggles (`fbConnected`/`sheetsConnected`), fake `#DP-89201` onboarding ticket, fake QR banner, and local-only custom fields. | Rebuilt `GettingStartedView.tsx` around live workspace checklist metrics (`leadsCount`, `callsCount`, `customFields`, `pipelineStages`), real route/modal triggers, and honest `"Not configured"` integration notices. |
| INT-03 | Critical | `LeaderboardView.tsx` displayed hardcoded `MOCK_LEADERBOARD` data instead of workspace records and showed `window.alert` on export. | Refactored `LeaderboardView.tsx` to compute live rankings from `users`, `leads`, `calls`, and `messages` props with real formula-sanitized CSV download. |
| INT-04 | Critical | `TrustComplianceView.tsx` showed hardcoded `VERIFIED_CALL_STATS`, `"CNAM Registered"`, fake `setTimeout(..., 1400)` simulated zip export, and local-only rule saves. | Wired live `api.getComplianceRules()` and `api.updateComplianceRules()`, live lead/call compliance metrics, honest `"Carrier CNAM not connected"` notice, and real JSON policy snapshot export. Removed unused `VERIFIED_CALL_STATS`. |
| INT-05 | High | `DashboardView.tsx` showed `'Live Engine Active'`, `'WACA Active'`, `'Meta Cloud API Connected'`, and hardcoded `'0 Violations'`. `TopBar.tsx` hardcoded `'DialPulse Realty · Production'`. `App.tsx` hardcoded `openTicketsCount={1}`. `Sidebar.tsx` hardcoded `'Official API'` and `'Active'` badges. | Replaced all static/simulated indicators with live backend data (`api.getComplianceRules()`, `api.getTickets()`, authenticated `securityContext?.tenantId`, live fatigue counts). |
| INT-06 | High | `LeadsListView.tsx` had a simulated Bulk WhatsApp broadcast (`setTimeout` -> `"Broadcast queued for..."`); `WhatsAppView.tsx` claimed `"Zero Silent Drops · Queue + Auto-Retry Guaranteed"` and `"Cloud API"`; `CallConsoleModal.tsx` claimed `"TeleCRM In-App Telecaller"` / `"Dialing Indian Mobile Gateway"`. | Replaced simulated bulk broadcast with honest `"Bulk Messaging Not Enabled"` dialog linking to 1-to-1 Messages; updated `WhatsAppView` and `CallConsoleModal` copy to transparently label simulated transport while preserving real persistence and compliance checks. |
| INT-07 | Medium | `ActivityLogsView.tsx` CSV export referenced stale fields (`timestamp`, `actionType`, `actorName`) and did not sanitize spreadsheet formula injection (`=`, `+`, `-`, `@`). | Fixed CSV export to use canonical `AuditLog` properties with RFC-4180 quoting and CWE-1236 formula neutralization. |

### 1.3 Architecture & Performance Findings (DP-UX-004 & DP-UX-008)
| ID | Severity | Baseline Defect | Remediation Applied |
|---|---|---|---|
| ARCH-01 | High | Application used local React `useState('leads')` with no URL sync, breaking Back/Forward, refresh preservation, deep links, and document titles. | Implemented History API router (`src/utils/navigation.ts`) supporting 14 canonical paths, `popstate` sync, Not Found & Access Restricted views, and dynamic `<title>` + `aria-live` announcements. |
| PERF-01 | High | All 14 views (including `recharts`-heavy `ReportsView`) were statically imported in `App.tsx`, creating a monolithic initial JS bundle. | Implemented `React.lazy` + `Suspense` route-level code splitting for all 13 secondary modules while keeping `LeadsListView` eager. |
| UX-01 | Medium | Mobile bottom nav labeled Messages as `"Chat"` while Sidebar used `"Messages"`; TopBar `/` shortcut was decorative only; Settings hardcoded `'Team Mumbai'`/`'Team Delhi'`. | Unified label to `"Messages"`, wired working `/` keyboard shortcut and debounced global search, and resolved team names dynamically from fetched `teams`. |

---

## 2. Second Audit Summary (DP-UX-011)

- Static analysis and initial unit/security regression suites passed, but the prior run erroneously assumed Chromium was unavailable in the container and had not yet executed live rendered DOM `axe-core` scans, 10-viewport responsive checks, or bundle chunk optimization.

---

## 3. Third Audit & DP-UX-012 Recovery Findings (Real Chromium Verification)

Independent recovery verification in `DP-UX-012` located the pre-installed container headless Chromium binary (`/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell`) and executed full rendered browser E2E, `axe-core`, responsive, and CDP profiling. This uncovered **real runtime defects missed by static analysis**, all of which were fixed and re-verified:

| ID | Severity | Runtime / Rendered DOM Defect Discovered in DP-UX-012 | Remediation & Verified Outcome |
|---|---|---|---|
| UX12-01 | Critical | **Mobile TopBar Button Overlap (`390x844`):** Tailwind v4 emitted `.inline-flex` after `.hidden`, causing `Button.tsx`'s base `inline-flex` class to override `hidden xl:inline-flex` on `#btn-quick-call`. On mobile viewports, Quick Call remained rendered on top of `#btn-open-sidebar` and intercepted pointer clicks. | Fixed display-class precedence in `src/components/ui/Button.tsx` and wrapped desktop quick actions cleanly in `src/components/layout/TopBar.tsx`. Verified `#btn-open-sidebar` click and mobile drawer open/close at `390x844` with `0` root horizontal overflow across all 10 viewports (`320px`–`2560px`). |
| UX12-02 | High | **`tests/fixtures/browser-ui.ts` & WCAG 2.5.3 Name Compatibility:** `#btn-user-role-dropdown` had an `aria-label` that conflicted with visible text (`label-content-name-mismatch`), and the popover sign-out control needed clean native `<button>` + `role="dialog"` semantics without breaking `browser-ui.ts` selectors. | Added `<span className="sr-only">User account and role menu</span>` inside `#btn-user-role-dropdown` and kept native `<button>` (`Sign Out`) inside `role="dialog"` popover. Both WCAG 2.5.3 and `browser-ui.ts` selectors pass cleanly. |
| UX12-03 | High | **60 Rendered DOM `axe-core` WCAG 2.2 AA Violations (13 Critical + 47 Serious):** Live browser `axe-core` scanning across Login + 13 authenticated routes (Light & Dark) + open dialogs caught missing `role="tab"`/`aria-selected` in `SettingsView`, unlabeled inputs in `TrustComplianceView` / `SettingsView` / `DashboardView` / `CallConsoleModal` / `AddLeadModal` / `LeadsListView`, dark/light color-contrast failures in `avatarColors.ts`, `KanbanBoard`, `LeadCard`, `CallsView`, `WhatsAppView`, `ReportsView`, `SupportView`, `ActivityLogsView`, `AuthBrand`, `LoginForm`, and `Sidebar` collapse `label-content-name-mismatch`. | Fixed all 60 violations across 15 components while preserving DialPulse M3 `#00695C` branding and login layout. Re-run of `tests/browser-ux-acceptance.test.ts` achieved **`811` axe rule passes with `0` critical, `0` serious, `0` moderate, and `0` minor violations**. |
| UX12-04 | Medium | **Call Console Compliance Error Alerting:** When `POST /api/calls` enforces live TRAI IST quiet hours (`19:00–09:00 Asia/Kolkata`, HTTP 403 `QUIET_HOURS`), `CallConsoleModal` needed accessible `role="alert" aria-live="assertive"` error rendering and `aria-pressed` states on Mute/Hold. | Added `role="alert" aria-live="assertive"` error feedback, `aria-label` on `#btn-end-call`, `aria-pressed` on Mute/Hold, and `htmlFor` on disposition inputs in `src/components/calling/CallConsoleModal.tsx`. Verified in `B4`. |
| UX12-05 | Medium | **Initial JS Bundle Size & Mixed-Import Warning:** Initial `index.js` was `873.59 kB` (`207.07 kB` gzip) and Vite emitted a mixed static/dynamic import warning. | Lazy-loaded heavy overlays (`LeadProfileView`, `AddLeadModal`, `BulkImportModal`, `CallConsoleModal`) in `src/App.tsx` and configured `manualChunks` (`vendor-react`, `vendor-icons`, `vendor-charts`) in `vite.config.ts`. Main `index.js` dropped to **`250.42 kB` (`47.83 kB` gzip)** — a **71.3% raw / 76.9% gzip reduction** with `0` Vite warnings; `vendor-charts` (`417.98 kB` / `121.68 kB` gzip) loads only on `/reports`. |
| UX12-06 | Info | **Reports RBAC & Demo Role-Switch Verification:** Verified in live Chromium (`A3`) that Telecaller accounts see `0` demo role-switch buttons on `/reports` and are properly constrained by server-side RBAC. | Verified and covered by automated regression test `A3` in `tests/browser-ux-acceptance.test.ts`. |

### Remaining Non-Automated Gates
- Human assistive-technology manual verification (`UX-REQ-034`), moderated real-user usability testing (`UX-REQ-028`), remote GitHub Actions CI run (including the 4 external-PostgreSQL suites, CodeQL, and OWASP ZAP), and Product Owner approval of `UX-REQ-035` scope exclusion remain explicitly tracked as pending before production sign-off.
