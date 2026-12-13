# DP-UX-RBAC-001 — GitHub Synchronization Inventory & External CI Gate Checklist

**Target Repository:** `https://github.com/AtharvaNavlekar/Client-CRM`  
**Base GitHub Commit Referenced:** `2ee4003471ad69d78d66a204f6f881996d11811e`  
**Target Branch:** `feat/dp-ux-rbac-001`  
**Local Container Git Status:** **No `.git` repository or GitHub write credentials exist inside this sandbox environment (`/app/applet`).** Changes cannot be committed or pushed directly from this runtime and must be synchronized from the exported workspace into a local Git clone on branch `feat/dp-ux-rbac-001`.

---

## 1. Dependency & Lockfile Verification

- `package.json` vs `bun.lock`: Verified via `bun install --frozen-lockfile --dry-run` (**PASS — 0 lockfile drift**, 412 resolved packages).
- Dependency vulnerability scan: Verified via `bun audit --audit-level=high` (**PASS — 0 vulnerabilities found across 412 packages**).
- Note: `package.json` lists `"vite": "6.4.5"` in both `dependencies` and `devDependencies` (pre-existing); do not regenerate `bun.lock` unnecessarily during sync so `--frozen-lockfile` remains reproducible in GitHub Actions.

---

## 2. Complete Changed & Created File Inventory

### A. Backend Authorization, RBAC & Field Masking
| File | Status | Purpose |
| :--- | :--- | :--- |
| `server/security/rbacMatrix.ts` | Created | Authoritative 7-layer `EffectiveAccessProfile` resolver, delegation ceiling enforcement (`enforceRoleDelegationOnPolicyUpdate`), and server-side field masking (`applyLeadFieldPermissions`, `applyCallFieldPermissions`, `applyMessageFieldPermissions`). |
| `server/seed/defaultRolePermissions.ts` | Modified | Canonical least-privilege default permissions for all 9 roles (`owner`, `cto`, `it`, `tl_head`, `tl`, `telecaller`, `platform_admin`, `platform_support`, `platform_security`). |
| `server/policy.ts` | Modified | Enforces `canManageLoanProducts` commercial boundary (`owner` or delegated commercial `EDIT` + `MANAGE_POLICY`), role delegation ceilings, and fail-closed scopes. |
| `server/services/tenantConfigService.ts` | Modified | Enforces delegation ceilings on `PUT /api/settings/roles` and prevents non-owner privilege escalation or Owner tampering. |
| `server.ts` | Modified | Returns `effectiveAccess` on `/api/auth/login` and `/api/auth/me`; enforces server-side masking on `GET /api/leads`, `GET /api/leads/:id`, `GET /api/leads/:id/activity`, `GET /api/calls`, `GET /api/messages`, and `GET /api/dashboard/summary`; blocks PII search oracle on masked fields; enforces telecaller deal-value edit block; blocks IT from commercial `/api/reports`; restricts `/api/platform/tenants/:id/suspend` and `reactivate` exclusively to `platform_admin`. |

### B. Frontend Architecture, Role Workspaces & Navigation
| File | Status | Purpose |
| :--- | :--- | :--- |
| `src/types.ts` | Modified | Added `EffectiveAccessProfile`, `GranularCapability`, `FieldAccessLevel`, and `LeadFieldPermissions`. |
| `src/services/api.ts` | Modified | Persists and returns `effectiveAccess` from `/api/auth/login` and `/api/auth/me`. |
| `src/context/AuthContext.tsx` | Modified | Exposes `effectiveAccess`, `hasModule()`, `hasCapability()`, and `fieldAccess()` helpers via `usePolicy()`. |
| `src/utils/navigation.ts` | Modified | Role-specific default landing routes, permission-driven primary/contextual navigation guards, and role-oriented module labels. |
| `src/App.tsx` | Modified | Direct URL authorization guard with `Access restricted` screen, contextual route fallback, and role-aware TopBar/Sidebar/BottomNavBar wiring. |
| `src/components/layout/Sidebar.tsx` | Modified | Permission-driven primary navigation filtered strictly by backend `EffectiveAccessProfile`, scrollbar-free desktop & mobile drawer. |
| `src/components/layout/BottomNavBar.tsx` | Modified | Role-driven mobile bottom navigation (hides commercial `Add` FAB for CTO, IT, and Platform roles). |
| `src/components/layout/TopBar.tsx` | Modified | Role-aware global search and `+ Add Lead` visibility (hidden for non-commercial roles). |
| `src/components/layout/AccountMenuPanel.tsx` | Modified | Contextual Help & Support entry gated by `hasModule('support')`, accessible `menuitem` Sign Out, and density quick switcher. |
| `src/components/auth/AccountSecurity.tsx` | Modified | Added `data-testid="mfa-setup-secret"` and structured `<ul data-testid="mfa-recovery-codes"><li>` list for clean recovery-code copying and reliable CI MFA verification. |
| `src/components/dashboard/DashboardView.tsx` | Modified | Dedicated role-specific workspaces (`My Work` for Telecaller, `Team Overview` for TL, `Managed Teams Overview` for Manager, `Executive Overview` for Owner, `System Overview` for CTO, `IT Operations Overview` for IT) with plain business scope labels. |
| `src/components/platform/PlatformDashboardView.tsx` | Modified | Role-isolated views for `platform_admin`, `platform_support`, and `platform_security` (hides Billing/Features/Suspend/Impersonate where unauthorized). |
| `src/components/settings/SettingsView.tsx` | Modified | Role-gated tabs, delegation-filtered Add User dropdown with plain business labels, honest confirmation/audit disclosure, and live role-matrix editing. |
| `src/components/leads/LeadsListView.tsx` | Modified | Capability-gated create/import/export/bulk-edit controls and Layer 5 masked-field display. |
| `src/components/leads/LeadProfileView.tsx` | Modified | Layer 5 read-only/masked field indicators and telecaller deal-value edit lock. |

### C. Automated Tests & CI Fixtures
| File | Status | Purpose |
| :--- | :--- | :--- |
| `tests/fixtures/browser-ui.ts` | Modified | Repaired 6 stale pre-redesign UI selectors for desktop account menu, `menuitem` Sign Out, and `AccountSecurity` MFA enrollment while preserving all security, CSP, cross-tab logout, recovery-code revocation, and ZAP DAST assertions. |
| `tests/rbac-workspace-verification.test.ts` | Created | 17 end-to-end API + Chromium checks across all 9 roles covering PII masking across 6 endpoints, live permission revocation, delegation ceilings, financial policy restrictions, platform isolation, direct URL denial, mobile viewports, cross-tab logout parity, and 18 verification screenshots. |
| `tests/browser-ux-acceptance.test.ts` | Modified | Aligned Team Lead / Telecaller workflow assertions with simplified RBAC navigation (18/18 passing, 31 axe-core DOM scans, 0 violations). |

### D. Documentation & Sanitized Verification Evidence
| File | Status | Purpose |
| :--- | :--- | :--- |
| `docs/DP-UX-RBAC-001-IMPLEMENTATION.md` | Created | Architecture and rollout summary for `DP-UX-RBAC-001`. |
| `docs/ROLE-PERMISSION-MATRIX.md` | Created | Complete 9-role capability, scope, field-masking, and delegation matrix. |
| `docs/ROLE-WORKSPACE-ARCHITECTURE.md` | Created | Role-by-role landing page and workspace widget architecture. |
| `docs/NAVIGATION-ARCHITECTURE.md` | Created | Desktop and mobile navigation map for all 9 roles. |
| `docs/UI-UX-DESIGN-SYSTEM.md` | Created | Material Design 3 tokens, density system, and scrollbar-free layout rules. |
| `docs/FEATURE-TRUTH-REGISTER.md` | Created | Honest register of real vs. simulated vs. unsupported capabilities. |
| `docs/REQUIREMENT-TRACEABILITY.md` | Created | End-to-end requirement-to-code-and-test traceability matrix. |
| `docs/SECURITY-ACCEPTANCE-EVIDENCE.md` | Created / Updated | Reconciled test results, regression repair record, and external CI gate status. |
| `docs/GITHUB-SYNC-INVENTORY.md` | Created | This synchronization inventory and branch rollout checklist. |
| `docs/rbac-verification/*.png` (18 files) | Created (synthetic seed data only) | Desktop (`1280x900`) and mobile (`390x844`) screenshots for all 9 canonical roles using synthetic development fixtures (zero real customer PII). |

### E. Database Migrations
- No schema DDL changes or new SQL migration files were required for `DP-UX-RBAC-001`. Existing PostgreSQL RLS policies and `tenant_settings.settings` JSONB policy storage remain fully compatible with zero downtime.

---

## 3. Synchronization Procedure (Run Locally Outside Sandbox)

```bash
git clone https://github.com/AtharvaNavlekar/Client-CRM.git
cd Client-CRM
git checkout -b feat/dp-ux-rbac-001 2ee4003471ad69d78d66a204f6f881996d11811e

# Copy the changed/created files listed in Section 2 from the exported workspace
bun install --frozen-lockfile
bun run lint
bun run build
bun run security:audit

git status
git add server/ server.ts src/ tests/ docs/
git commit -m "feat(rbac): complete DP-UX-RBAC-001 enterprise role workspaces, field masking & CI browser-ui regression repair"
git push -u origin feat/dp-ux-rbac-001
```

Open a Pull Request against `main` and wait for **all** external GitHub Actions gates below to pass before merging.

---

## 4. External GitHub Actions CI Gates Required Before Merge

The following gates **cannot run inside the local PGlite sandbox** and MUST pass on GitHub Actions against real infrastructure before final release sign-off:

1. **Core Regression on PostgreSQL 16 (`core-regression` job in `.github/workflows/ci.yml`)**:
   - `tests/tenant-integrity.test.ts`
   - `tests/tenant-rls.test.ts` (live PostgreSQL Row-Level Security enforcement)
   - `tests/tenant-runtime.test.ts` with `DP_BROWSER_E2E=true` (production role separation, `pg_blocking_pids` concurrent HTTP permission revocation, and Chromium production HTTPS/CSP/MFA lifecycle via repaired `tests/fixtures/browser-ui.ts`)
   - `tests/mfa.test.ts` (full 4/4 including PostgreSQL session revocation subtest)
   - `tests/api-security.test.ts`, `tests/communications-security.test.ts`, `tests/hardening-security.test.ts`, `tests/request-receipts.test.ts`, `tests/auth-and-compliance.test.ts`, `tests/lead-profile.test.ts`, `tests/regression-fixes.test.ts`
2. **OWASP ZAP Passive DAST Baseline (`DP_ZAP_BASELINE=true`)**: Must report `high=0` and triage any medium/low findings.
3. **Redis & BullMQ Worker Integration (`redis-integration` job)**: `tests/redis-jobs-integration.test.ts` and `security-tests/run-all.ts` with `SECURITY_TEST_REQUIRE_REDIS=true`.
4. **Supply-Chain Security & Secret History Scan (`security-scan` / `security:scan --history`)**: Full Git history scan (`git ls-files`) and `bun audit --audit-level=high`.
5. **GitHub CodeQL Static Analysis**: Zero unresolved security alerts on `feat/dp-ux-rbac-001`.
6. **Manual Accessibility & Assistive Technology Audit**: Screen reader (NVDA/VoiceOver), keyboard-only cognitive/focus review, and manual review of the 28 axe-core `incomplete` instances before claiming WCAG 2.2 AA certification.
