# DialPulse Client CRM — Authoritative Role & Permission Matrix

All permissions below are defined server-side in `server/seed/defaultRolePermissions.ts`, resolved into `EffectiveAccessProfile` by `server/security/rbacMatrix.ts`, enforced on Express routes in `server.ts`, and mirrored in client navigation via `src/context/AuthContext.tsx` and `src/utils/navigation.ts`.

## 1. Canonical 9-Role Baseline Matrix (Least-Privilege Defaults)

| Role ID | Business Label | Default Scope | Default Actions | Loan Products | Reports API | Audit Logs | Sensitive Customer PII (`phone`/`email`/`notes`/`value`) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `owner` | Owner | `COMPANY` | `VIEW`, `EDIT`, `REASSIGN`, `EXPORT`*, `DELETE`*, `MANAGE_USERS`, `MANAGE_POLICY`, `MANAGE_COMPLIANCE_RULES` | Full Management (`canManage = true`) | Company-wide | Tenant Audit | Full visibility & edit |
| `cto` | CTO | `SYSTEM` | `VIEW`, `MANAGE_USERS`, `MANAGE_POLICY`, `MANAGE_COMPLIANCE_RULES` | Read-only (403 on write unless delegated `EDIT`) | System summary / contextual | Tenant Audit | **Server-masked & redacted** (`phone` masked, `value` stripped, `notes` redacted) |
| `it` | IT Admin | `SYSTEM` | `VIEW`, `MANAGE_USERS` | Read-only (403 on write) | **Denied (403)** | Tenant Audit | **Server-masked & redacted** |
| `tl_head` | Manager | `ALL_TEAMS` | `VIEW`, `EDIT`, `REASSIGN`, `EXPORT`* | Read-only (403 on write) | Managed teams | **Denied (403)** | Full visibility within managed teams |
| `tl` | Team Leader | `TEAM` | `VIEW`, `EDIT`, `REASSIGN` | Read-only (403 on write) | Own team | **Denied (403)** | Full visibility within own team |
| `telecaller` | Telecaller | `SELF` | `VIEW`, `EDIT` | Active catalog read-only | Own records only (API); hidden in UI | **Denied (403)** | Visible for own leads; **Deal `value` read-only** (`403 FIELD_EDIT_FORBIDDEN` on mutation) |
| `platform_admin` | Platform Admin | `PLATFORM` | `PLATFORM_TENANTS_MANAGE`, `PLATFORM_SECURITY_VIEW`, `PLATFORM_IMPERSONATE`, `PLATFORM_BILLING_MANAGE`, `PLATFORM_FEATURES_MANAGE`, `PLATFORM_AUDIT_VIEW` | Denied without impersonation (403) | Denied without impersonation (403) | Global Audit | Denied without explicit audited impersonation |
| `platform_support` | Platform Support | `PLATFORM` | `PLATFORM_TENANTS_VIEW`, `PLATFORM_IMPERSONATE` | Denied without impersonation (403) | Denied without impersonation (403) | **Denied (403)** | Denied without explicit audited impersonation |
| `platform_security` | Platform Security | `PLATFORM` | `PLATFORM_TENANTS_VIEW`, `PLATFORM_SECURITY_VIEW`, `PLATFORM_AUDIT_VIEW` | Denied (403) | Denied (403) | Global Audit & SOC | Permanently isolated (cannot impersonate — `403`) |

\* Marked high-impact actions (`EXPORT`, `DELETE`) enforce explicit re-confirmation and immutable audit logging (`approvals.mode = "confirmation_and_audit_only"`). Multi-person dual-control approval queues are not implemented in this release.

## 2. Delegation Ceiling Rules (`enforceRoleDelegationOnPolicyUpdate`)
- **Owner (`owner`)**: May modify tenant role policies for all 6 tenant roles; cannot grant platform roles, `PLATFORM` scope, or platform actions (blocked with HTTP `403`).
- **CTO (`cto`)**:
  - Cannot modify the `owner` role row (`403 FORBIDDEN_ROLE_MODIFICATION`).
  - Cannot grant any action to any role that `cto` does not currently possess (e.g., cannot grant `DELETE`, `EXPORT`, `EDIT`, or `REASSIGN` to self or others under default policy — `403 FORBIDDEN_PRIVILEGE_ESCALATION`).
- **IT Admin (`it`), Manager (`tl_head`), Team Leader (`tl`), Telecaller (`telecaller`)**: Cannot call `PUT /api/settings/roles` (`403 FORBIDDEN`).

## 3. User Provisioning Boundaries (`POST /api/users`)
- **Owner**: May provision any tenant role (`telecaller`, `tl`, `tl_head`, `it`, `cto`, `owner`).
- **CTO**: May provision all tenant roles except `owner`.
- **IT Admin**: May provision operational sales roles (`telecaller`, `tl`, `tl_head`).
- All non-admin roles (`tl_head`, `tl`, `telecaller`) are blocked with HTTP `403`.
