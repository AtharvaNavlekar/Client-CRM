# DPC-UXR Canonical Route Inventory

All routes use History API navigation with zero PII in URL paths, route-level code splitting via `React.lazy`, a skip-to-main link targeting `#main-content`, and strict RBAC enforcement.

| Route Path | View Key | Component | Scroll Architecture | Semantic `<h1>` | Authorized Roles | Verification State |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/login` | Pre-auth | `LoginModal` / `LoginForm` | Document scroll | `Welcome Back` / `Request Workspace Access` / `Reset Workspace Password` | Unauthenticated | Verified (Light & Dark, 0 axe violations) |
| `/dashboard` | `dashboard` | `DashboardView` | Single `#main-content` scroll (`overflow-y-auto`) | Role-tailored Executive / Ops / Sales heading | All tenant roles (scoped by RBAC) | Verified (Owner Light/Dark, Mobile, Telecaller) |
| `/home` | `home` | `GettingStartedView` | Single `#main-content` scroll | `Getting Started` | All tenant roles | Verified via `browser-ux-acceptance.test.ts` |
| `/leads` | `leads` | `LeadsListView` | Split-pane internal scroll (`overflow-hidden` main) | `Leads` | All tenant roles (scoped by RBAC) | Verified (Desktop Light/Dark + Mobile 390px) |
| `/leads` *(detail state)* | `selectedLeadForDetail` | `LeadProfileView` | Split-pane internal scroll | `{lead.name}` | Authorized owner / team / org roles | Verified (keyboard-accessible tab strip) |
| `/pipeline` | `pipeline` | `KanbanBoard` | Single `#main-content` scroll + focusable board region | `Sales Pipeline` | All tenant roles (scoped by RBAC) | Verified (Desktop + Mobile stage selector) |
| `/loan-products` | `loan-products` | `LoanProductsView` + `LoanProductDetailPanel` | Single `#main-content` scroll + focusable detail tables | `Loan Products` | All tenant roles (read); Admin/Owner/CTO (manage) | Verified (`16/16` API/UI + axe 0 violations) |
| `/calls` | `calls` | `CallsView` | Single `#main-content` scroll + focusable log table | `Call Logs & Outreach Activity` | All tenant roles (scoped by RBAC) | Verified (Desktop + Mobile, honest logging notice) |
| `/whatsapp` | `whatsapp` | `WhatsAppView` | Split-pane internal scroll + focusable templates bar | `Messages` | All tenant roles (scoped by RBAC) | Verified (`CRM Queue Only` badge, 0 axe violations) |
| `/reports` | `reports` | `ReportsView` | Single `#main-content` scroll + focusable leaderboard | `Executive Reports & Analytics` / `Executive Reports Restricted` | `owner`, `cto`, `it`, `tl_head`, `tl` (`telecaller` sees RBAC gate) | Verified (Owner + Telecaller RBAC gate) |
| `/leaderboard` | `leaderboard` | `LeaderboardView` | Single `#main-content` scroll | `Team Leaderboard` | All tenant roles | Verified (`<h1>` + 0 axe violations) |
| `/support` | `support` | `SupportView` | Single `#main-content` scroll | `Support & SLA Desk` | All tenant roles | Verified (`<h1>` + 0 axe violations) |
| `/compliance` | `compliance` | `TrustComplianceView` | Single `#main-content` scroll + focusable tablist | `Trust & Compliance Engine` | All tenant roles (read); policy-permitted roles (edit) | Verified (Caller ID fallback SVG, 0 broken imgs) |
| `/activity` | `activity` | `ActivityLogsView` | Split-pane internal scroll + focusable JSON payload | `Activity & Audit Trail` | `owner`, `cto`, `it`, `tl_head`, `tl` | Verified via `browser-ux-acceptance.test.ts` |
| `/settings` | `settings` | `SettingsView` | Single `#main-content` scroll + hierarchical sidebar nav | `System Settings & CRM Configurations` | `owner`, `cto`, `it` (+ personal security for all) | Verified (Personal vs Workspace + `#tab-security`) |
| `/platform` | `platform` | `PlatformDashboardView` | Single `#main-content` scroll + focusable tables | `Platform Control Plane` / `Access restricted` | `platform_admin`, `platform_support` only | Verified (RBAC route guard + keyboard tables) |
| `/*` (Unknown) | Not Found | In-app Not Found view | Single `#main-content` scroll | `Page Not Found` | Any | Verified (`frontend-ux-hardening.test.ts` check 3) |
