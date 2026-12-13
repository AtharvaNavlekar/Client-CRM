# DP-UX-RBAC-001 — Enterprise CRM Simplification, Role-Based Workspace & Information Architecture

## 1. Executive Summary
DialPulse Client CRM has been re-architected into a role-oriented, least-privilege enterprise sales operations platform across all **9 canonical roles** (`owner`, `cto`, `it`, `tl_head`, `tl`, `telecaller`, `platform_admin`, `platform_support`, `platform_security`). Every role now enters a tailored workspace driven by a single server-authoritative 7-layer authorization profile (`EffectiveAccessProfile`), unified across backend APIs, route guards, desktop sidebar navigation, mobile bottom navigation, top bar actions, and field-level data protection.

## 2. Preserved Foundations
All established security, financial, compliance, and UX foundations remain intact and verified:
- **DP-SEC-001 Security Hardening**: PostgreSQL Row-Level Security (RLS), tenant isolation, JWT + session family revocation, MFA, CSRF/CORS/Helmet CSP, Draft-8 rate limiting, fail-closed Redis job queues, atomic critical audit rollbacks.
- **DP-CRM-002-A Loan Product Precision**: Exact BIGINT minor-unit currency handling, strict allowlist validation, immutable policy revisions, and owner/commercial-delegated publishing controls.
- **DP-UX-015 Dashboard Decision Architecture**: Timezone-aware period windows, truthful INR compact formatting, honest period comparisons without fabricated trends, accessible pipeline bars/table toggle.
- **DPC-UXR-018 Global Compact Density**: Default compact desktop density (`compact`, `comfortable`, `spacious`) persisted as a non-sensitive display preference.
- **DPC-UXR-019 Scrollbar-Free Animated Sidebar**: Smooth Grok Business-style collapsible sidebar with zero vertical or horizontal scrollbars in expanded and collapsed states.

## 3. Architectural Changes Delivered
### 3.1 Layered 7-Layer Backend Authorization (`server/security/rbacMatrix.ts`, `server/seed/defaultRolePermissions.ts`, `server/policy.ts`, `server/services/tenantConfigService.ts`, `server.ts`)
1. **Layer 1 & 2 — Module & Navigation Access**: Server computes `primaryNavModules`, `allowedModules`, and `defaultModule` per authenticated role and tenant policy.
2. **Layer 3 — Granular Capabilities**: 21 explicit capability flags (`view`, `create`, `edit`, `delete`, `reassign`, `export`, `import`, `configure`, `publish`, `manageUsers`, `manageCompliance`, `viewAudit`, `viewReports`, `manageTenantRoles`, `useCommunication`, `managePlatform`, `impersonateTenant`, `viewPlatformSecurity`, `approve: false`, `reject: false`, `viewMaskedPii`).
3. **Layer 4 — Data Scope**: Enforced server-side across `SELF`, `TEAM`, `ALL_TEAMS`, `SYSTEM`, `COMPANY`, and `PLATFORM`.
4. **Layer 5 — Field-Level PII & Commercial Protection**:
   - `applyLeadFieldPermissions()` masks `phone` (`+91 ••••••1234`), masks `email`, redacts `notes` (`[Restricted — commercial access required]`), strips `value`, and restricts PII search (`phone`/`email`/`notes`) for non-commercial technical roles (`cto`, `it`) unless explicitly delegated commercial `EDIT`.
   - `PUT /api/leads/:id` blocks deal `value` mutations by `telecaller` with HTTP `403 FIELD_EDIT_FORBIDDEN`.
5. **Layer 6 — Honest High-Impact Controls**: `effectiveAccess.approvals.mode` explicitly reports `'confirmation_and_audit_only'`; independent dual-control approval queues are honestly marked as not implemented.
6. **Layer 7 — Delegation Ceiling**: `enforceRoleDelegationOnPolicyUpdate()` prevents `cto` from altering `owner` permissions (`403 FORBIDDEN_ROLE_MODIFICATION`) or granting any permission `cto` does not hold (`403 FORBIDDEN_PRIVILEGE_ESCALATION`), and blocks `it` and non-admin roles entirely.
7. **Loan Products Governance Tightening**: `canManageLoanProducts()` restricts financial catalog writes to `owner` or explicitly delegated `MANAGE_POLICY + EDIT` roles; default `cto`, `it`, `tl_head`, `tl`, `telecaller`, and `platform_*` receive HTTP `403`.

### 3.2 Unified Permission-Driven Navigation & Routing (`src/utils/navigation.ts`, `src/context/AuthContext.tsx`, `src/App.tsx`, `Sidebar.tsx`, `BottomNavBar.tsx`, `TopBar.tsx`, `AccountMenuPanel.tsx`)
- Single route and navigation source of truth driven by server-returned `effectiveAccess`.
- Every tenant role lands on their role-specific `/dashboard` workspace; platform staff land on `/platform`.
- Unauthorized deep links render a unified `Access restricted` screen with a safe `Go to My Workspace` action and zero hidden view mounting.
- Mobile bottom navigation (`BottomNavBar.tsx`) dynamically renders only authorized items — technical (`cto`, `it`) and platform roles never see Quick Add Lead, Calls, or Messages actions.

### 3.3 Role-Specific Workspaces (`DashboardView.tsx`, `PlatformDashboardView.tsx`, `SettingsView.tsx`, `LeadProfileView.tsx`, `LeadsListView.tsx`)
- **Telecaller (`My Work`)**: Next-Best-Call Queue, personal pipeline/follow-ups, and inline collapsible Active Loan Products Reference.
- **Team Leader (`Team Overview`) & Manager (`Managed Teams Overview`)**: Scope-filtered workload, exception queue, team performance, and reporting without administrative settings clutter.
- **Owner (`Executive Overview`)**: Company-wide KPIs, pipeline exposure, governance readiness, and honest high-impact confirmation disclosure.
- **CTO (`System Overview`) & IT Admin (`IT Operations Overview`)**: Dedicated technical governance workspace with Configuration Readiness, honest System & Integration Status, Technical Queue, and zero commercial sales/INR revenue clutter.
- **Platform Admin / Support / Security**: Strict tab and action separation inside `PlatformDashboardView.tsx`.
- **Business-Language Role Policy Admin (`SettingsView.tsx`)**: Capability-gated tabs (IT Admin lands directly on Users & Access without Pipeline/Fields/Policy Matrix), delegation ceiling locks, Effective Access Preview, and instant `refreshPermissions()` synchronization on save.

## 4. Environment & Repository Notes
- Workspace runtime contains no `.git` directory; therefore no git commit SHA, branch name, or pull request metadata is fabricated in this document.
- All automated verification suites executed against the live local PostgreSQL + Vite/Express server on `http://127.0.0.1:3000`.
