# DPC-UXR Missing UI States Audit & Resolution

A primary goal of `DPC-UXR` was eliminating silent blank states, ambiguous zero-data visuals, and inconsistent error/permission fallbacks across every major module.

| Module / Component | Loading State | Empty / Zero-Data State | Error / Recovery State | Permission Restricted State |
| :--- | :--- | :--- | :--- | :--- |
| **Account Security** (`AccountSecurity.tsx`) | Animated skeleton card (`account-security-loading`) | Truthful Session & Account Security overview (`account-security-unavailable`) when MFA policy/keys are inactive | Inline rose alert + Retry button (`account-security-error`) | Role-aware MFA requirement badge (`Required` / `Optional` / `Not enabled`) |
| **Dashboard** (`DashboardView.tsx`) | `M3Skeleton` KPI & chart placeholders | Explicit `"Insufficient prior-period data"`, `"No upcoming callbacks scheduled"`, `"Targets not configured"` | Inline error notice with refresh trigger | Role-tailored compositions for Owner, CTO, IT Admin, TL Head, TL, Telecaller |
| **Leads Directory** (`LeadsListView.tsx`) | List skeleton rows | Empty filter state with `"Reset all filters"` CTA & Saved View counts (`0` shown cleanly) | Toast / inline banner on failed mutation | RBAC-gated CSV Import/Export, Bulk Delete, and Assignee filters |
| **Add Lead Modal** (`AddLeadModal.tsx`) | Submit spinner (`Saving...`) | Pristine validated form with `noValidate` | Field-level `aria-invalid` + `aria-describedby` errors + form-level `role="alert"` + inline dirty-discard confirmation | Rep assignment filtered by actor RBAC scope |
| **Pipeline Kanban** (`KanbanBoard.tsx`) | Skeleton columns | Per-stage `"No leads in this stage"` empty drop zone | Error banner on stage move failure | Stage transitions and delete actions gated by RBAC |
| **Loan Products** (`LoanProductsView.tsx`, `LoanProductDetailPanel.tsx`) | Catalog & revision history pulse skeletons | `"No loan products match filters"` + `"No eligibility rules / documents / revisions found"` | Inline error alert with reload | Read-only tables for non-admin roles; create/edit controls only for `canManage` |
| **Calls** (`CallsView.tsx`) | Table loading state | `"No call logs recorded yet"` with Quick Log CTA | Inline form error handling | Scoped to actor RBAC visibility (`SELF`/`TEAM`/`COMPANY`); honest CRM logging boundary |
| **WhatsApp / Messages** (`WhatsAppView.tsx`) | Conversation list loading | `"Select a lead conversation"` + empty thread prompt | Inline send failure banner (including DND / Opt-out 403) | Explicit `"CRM Queue Only"` status; DND & channel preference blocks surfaced cleanly |
| **Reports** (`ReportsView.tsx`) | Metric & chart loading | Explicit empty-data explanations on Rep Call Activity & Pipeline Growth charts | Error state with retry | Full semantic `<h1>` `"Executive Reports Restricted"` screen for `telecaller` role |
| **Compliance** (`TrustComplianceView.tsx`) | Rules loading state | Resilient inline SVG monogram brand mark when caller logo is absent (`UX-014`); truthful `0 logged calls` connect rate | Inline error banner falling back to defaults on rules fetch failure | `canManageRules` gates rule mutations |
| **Settings** (`SettingsView.tsx`) | Workspace config loading | Empty custom fields & audit search zero-results states | Inline save error alerts | Role-filtered user creation dropdown & server-enforced RBAC policy updates |
| **Platform Control Plane** (`PlatformDashboardView.tsx`) | Tab content loading | Empty tenant / invoice states | Inline error notice | Full `"Access restricted"` `<h1>` screen for non-platform users |
| **Shared Primitives** (`src/components/ui/`) | `LoadingState.tsx` | `EmptyState.tsx` | `ErrorState.tsx` | `PermissionGuardUI.tsx` |
