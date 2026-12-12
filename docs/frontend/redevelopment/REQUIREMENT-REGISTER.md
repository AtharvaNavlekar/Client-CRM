# DPC-UXR Requirement Register — DialPulse Client CRM

**Historical Preservation Notice:** All 35 original frontend requirements (`UX-REQ-001`–`UX-REQ-035`) are preserved verbatim. Approved frontend delivery scope remains **34 requirements** (`UX-REQ-035` formally excluded under Product Owner scope exclusion `DP-UX-EXC-001` and transferred to DialPulse Integration Service / Workspace backlog).

---

## 1. Historical Frontend Delivery Scope Summary (35 Registered / 34 Approved)

| Category | Count | Verification State |
| :--- | :---: | :--- |
| Implemented & Automatically Verified (`UX-REQ-001`–`UX-REQ-027`, `UX-REQ-029`–`UX-REQ-033`) | **32 / 34** | Verified via live Chromium, `axe-core` WCAG 2.2 AA, security & regression suites |
| Implemented — Human Verification Pending (`UX-REQ-028`, `UX-REQ-034`) | **2 / 34** | Automated prerequisites met; awaits real human usability & assistive-tech sessions |
| Formally Excluded from Client CRM Frontend (`UX-REQ-035`) | **1 / 35** | Approved exclusion `DP-UX-EXC-001` (carrier SIP/CNAM, Meta Cloud API, provider webhooks) |

### Explicit Human-Verification Pending Requirements (Never Fabricated)
- **`UX-REQ-028` — Moderated Human Usability Testing:** Requires real sales reps, team leads, and owners completing scripted CRM tasks in a staging environment with observed task completion time and System Usability Scale (SUS) scoring. **Status: `Human verification pending`.**
- **`UX-REQ-034` — Assistive Technology Manual Verification:** Requires manual screen-reader navigation with NVDA (Windows), VoiceOver (macOS/iOS), TalkBack (Android), and JAWS verifying live region announcements, modal focus return, and table reading order. Automated `axe-core` WCAG 2.2 AA prerequisites pass with `0` violations, but manual AT sign-off remains **`Human verification pending`.**

---

## 2. DPC-UXR Redevelopment Program Requirements (`DPC-UXR-REQ-001`–`DPC-UXR-REQ-018`)

| Requirement ID | Linked Defects | Requirement Description | Verification Evidence | Status |
| :--- | :--- | :--- | :--- | :--- |
| `DPC-UXR-REQ-001` | `UX-001` | `AddLeadModal` must dismiss on `Escape` and backdrop click; when dirty, show inline confirmation without `window.confirm`. | Live Chromium check: `pristineEscape=true`, `dirtyConfirmBanner=true`, `secondEscapeClosed=true` | **Verified** |
| `DPC-UXR-REQ-002` | `UX-002` | Mobile Leads filter toggle accessible name must contain visible label ("Filters") per WCAG 2.5.3. | `axe-core` mobile scan: `label-content-name-mismatch = 0` | **Verified** |
| `DPC-UXR-REQ-003` | `UX-003` | Every horizontal/vertical scrollable data table, tab strip, and code block must be keyboard focusable (`tabIndex={0}`). | 22 `axe-core` scans across 1440px & 390px: `scrollable-region-focusable = 0` | **Verified** |
| `DPC-UXR-REQ-004` | `UX-004` | Account Security modal (TopBar) and Settings tab (`#tab-security`) must never return `null` or render blank; must show loading, error+retry, MFA controls, or truthful session overview. | Live Chromium check: `modalLen=528`, `settingsTabLen=528`; screenshots `06` & `13` | **Verified** |
| `DPC-UXR-REQ-005` | `UX-005` | Document views (including `/dashboard`) must scroll smoothly inside a single `#main-content` scroll region with zero blank void. | Live Chromium check: `overflowY=auto`, `scrollHeight=2199`, `scrolledTo=600`; screenshot `04` | **Verified** |
| `DPC-UXR-REQ-006` | `UX-006`, `UX-007` | Leads workspace must provide Saved Views (`All Leads`, `My New Leads`, `Callbacks Due`, `Uncontacted`, `High Value`), progressive filter toggle, and persist context across navigation. | Live Chromium round-trip check: `dialpulse_leads_view_state_v1` persisted `high_value` across `/dashboard` round-trip | **Verified** |
| `DPC-UXR-REQ-007` | `UX-008` | Pipeline Kanban cards must prioritize scannable 5-data-point hierarchy while preserving keyboard stage selector (`Move {name} to stage`). | `frontend-ux-hardening.test.ts` + screenshot `08-pipeline-desktop-light.png` | **Verified** |
| `DPC-UXR-REQ-008` | `UX-009` | Mobile Pipeline (`390x844`) must expose a quick stage selector tab bar above the board. | Live Chromium mobile check: `mobileStageSelectorButtons=7`; screenshot `17` | **Verified** |
| `DPC-UXR-REQ-009` | `UX-010` | TopBar action icon buttons (`#btn-refresh-topbar`, `#btn-theme-toggle`) must meet `>=44x44px` on mobile and `>=40x40px` on desktop. | Live Chromium mobile bounding-box check: `44x44` on both buttons | **Verified** |
| `DPC-UXR-REQ-010` | `UX-011` | Settings must organize options into hierarchical **Personal** vs **Workspace** sections, remove unwired `'backups'` tab state, and preserve `#tab-*` selectors. | Live Chromium check: `personalGroup=true`, `workspaceGroup=true`; screenshot `13` | **Verified** |
| `DPC-UXR-REQ-011` | `UX-012`, `UX-015` | Design tokens must deliver elevated visual calm (`#F7F9F8` light / `#101513` dark), preserve `#00695C`, and pass WCAG AA contrast (`>=4.5:1` text, `>=3.0:1` outline). | `frontend-ux-hardening.test.ts` checks 5 & 6 passed; 22 `axe-core` scans passed | **Verified** |
| `DPC-UXR-REQ-012` | `UX-013` | Reports view must provide empty-data chart explanations and display semantic `<h1>` on both authorized and RBAC-restricted (`Executive Reports Restricted`) states. | Live Chromium Owner & Telecaller checks + screenshot `12` | **Verified** |
| `DPC-UXR-REQ-013` | `UX-014` | Compliance Caller Identity preview must render a resilient brand mark fallback with `0` broken `<img>` elements (`naturalWidth === 0`). | Live Chromium check: `brokenImgCount=0`; screenshot `11` | **Verified** |
| `DPC-UXR-REQ-014` | `UX-016` | Calls and WhatsApp workspaces must honestly present CRM logging / queue-only boundaries without claiming live SIP/Meta connectivity. | `frontend-ux-hardening.test.ts` check 8 + live inspection of `/calls` & `/whatsapp` | **Verified** |
| `DPC-UXR-REQ-015` | `UX-017` | Every pre-auth and authenticated route must expose a clear semantic `<h1>` page landmark. | Live Chromium `h1` verified across Login, Forgot, Dashboard, Leads, Pipeline, Loans, Calls, WhatsApp, Compliance, Reports, Settings, Leaderboard, Support | **Verified** |
| `DPC-UXR-REQ-016` | `UX-018`, `UX-019` | Shared reusable UI primitives (`Tabs`, `SideSheet`, `FormField`, `StatusChip`, `PermissionGuardUI`, `ChartFrame`, `SavedViewSelector`, `PageToolbar`) must be exported cleanly and pass strict TypeScript checks. | `tsc --noEmit` (0 errors) + `vite build` | **Verified** |
| `DPC-UXR-REQ-017` | `UX-020` | Pre-auth Login/SignUp/Forgot experience must support Light & Dark Mode toggle (`#btn-auth-theme-toggle`) with WCAG AA compliance and programmatic error binding. | Live Chromium check: `preDarkClass=true`, `dark axe violations=0`; screenshot `02` | **Verified** |
| `DPC-UXR-REQ-018` | All | All existing security (`39/39`), loan products (`16/16`), dashboard (`14/14`), browser acceptance (`18/18`), and session (`6/6`) suites must pass with zero regressions. | Executed & verified on 2026-12-12 (`106/106` tests passing) | **Verified** |
| `DPC-UXR-REQ-019` | `DPC-UXR-018` | Global compact UI density system (`compact` default, `comfortable`, `spacious`) via semantic CSS tokens with zero CSS `zoom`/`scale` hacks and persisted user preference. | Verified across all 3 densities, 10 viewports, and 31 `axe-core` scans (`0` violations) | **Verified** |
| `DPC-UXR-REQ-020` | `DPC-UXR-019`, `DPC-UXR-019-A` | Grok Business-style minimalist 3-region animated collapsible sidebar (`220px`/`228px` <-> `64px`), `0px` horizontal icon shift, staggered `motion/react` transitions with `prefers-reduced-motion`, portal tooltips, anchored bottom user profile + portal account menu (zero desktop duplication), and strictly scoped scrollbar-free navigation (desktop & mobile drawer) preserving wheel/touch/keyboard scrolling and main-content scrollbars. | Verified via Chromium (`0px` shift, `0px` gutter, `31` `axe-core` scans `0` violations, 12 screenshots in `sidebar-verification/`, `DPC-UXR-019-SIDEBAR-REPORT.md`) | **Verified** |
