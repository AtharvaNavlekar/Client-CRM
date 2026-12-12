# DPC-UXR Role Experience Matrix

All role boundaries are enforced server-side via RBAC middleware and tenant isolation (`DP-SEC-001`) and mirrored truthfully in frontend navigation, dashboard composition, and restricted-view guards.

| Role | View Scope | Dashboard Composition (`DP-UX-015` + `DPC-UXR`) | Leads & Pipeline Access | Loan Products | Reports & Analytics | Settings & Security | Platform Control Plane |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`owner`** | `COMPANY` | Executive Operations Dashboard (company-wide pipeline exposure, Requires Attention, Team Performance) | Full workspace leads, bulk edit, import/export, delete | Full catalog & policy revision management | Full Executive Reports & Analytics | Full Personal + Workspace Settings (RBAC, Stages, Fields, Audit) | Denied (`Access restricted`) |
| **`cto`** | `COMPANY` | Executive & Systems Operations Dashboard | Full workspace leads & pipeline | Full catalog & policy revision management | Full Executive Reports | Full Personal + Workspace Settings (cannot promote `owner`) | Denied (`Access restricted`) |
| **`it`** | `SYSTEM` | Workspace Governance & Compliance Health Dashboard | Workspace operational leads per policy | Catalog management per policy | System & Operational Reports | Personal Security + Workspace User/Field/Audit Config | Denied (`Access restricted`) |
| **`tl_head`** | `ALL_TEAMS` | Cross-Team Sales Supervision Dashboard | Supervised teams' leads & reassignment | Read-only catalog & policy detail | Team & Cross-Team Reports | Personal Account Security + Appearance | Denied (`Access restricted`) |
| **`tl`** | `TEAM` | Branch Team Lead Coaching & Queue Dashboard | Assigned branch team leads & callbacks | Read-only catalog & policy detail | Branch Team Reports | Personal Account Security + Appearance | Denied (`Access restricted`) |
| **`telecaller`** | `SELF` | Personal Daily Queue, Callbacks & Conversion Dashboard (`19-dashboard-telecaller-desktop-light.png`) | Own assigned leads only; cannot delete or bulk-import | Read-only catalog & policy detail | **Restricted** (`Executive Reports Restricted` `<h1>`) | Personal Account Security (`TopBar` modal + `#tab-security`) | Denied (`Access restricted`) |
| **`platform_admin` / `platform_support`** | Platform | Platform Control Plane (`/platform`) | Only during audited tenant impersonation | Only during audited tenant impersonation | Platform tenant telemetry | Platform governance | **Authorized** (`/platform` tenants, invoices, flags) |

**Verification:** Verified live across Owner (`rahul@telecrm.in`), Telecaller (`amit@telecrm.in`), TL, and CTO personas via `tests/dashboard-remediation.test.ts` (API3, UI5), `tests/browser-ux-acceptance.test.ts`, `npm run test:security` (39/39), and DPC-UXR live Chromium verification.
