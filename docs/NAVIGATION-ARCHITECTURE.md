# DialPulse Client CRM — Permission-Driven Navigation & Routing Architecture

## 1. Single Source of Truth
Navigation visibility, default landing paths, route authorization guards, document titles, and mobile bottom bars all derive from one authoritative source:
1. **Backend resolution**: `server/security/rbacMatrix.ts` computes `EffectiveAccessProfile` on `/api/auth/login` and `/api/auth/me`.
2. **Frontend consumption**: `src/context/AuthContext.tsx` exposes `effectiveAccess`, `hasModule()`, `hasCapability()`, and `getFieldAccess()`.
3. **Unified routing table**: `src/utils/navigation.ts` maps `primaryNavModules` and `allowedModules` to desktop sidebar items, mobile bottom nav items, and History API routes.

## 2. Desktop Primary Sidebar Matrix (DPC-UXR-019 Scrollbar-Free)

| Role | Default Route | Primary Sidebar Items (Count) | Contextual / Account Menu Access |
| --- | --- | --- | --- |
| `telecaller` | `/dashboard` | `My Work`, `My Customers`, `Calls`, `Messages` (**4**) | Loan Products (inline on My Work + `/loan-products`), Help & Support (Account Menu) |
| `tl` | `/dashboard` | `Overview`, `Leads`, `Pipeline`, `Calls`, `Messages`, `Loan Products`, `Reports` (**7**) | Leaderboard, Help & Support (Account Menu) |
| `tl_head` | `/dashboard` | `Overview`, `Leads`, `Pipeline`, `Loan Products`, `Team Performance`, `Reports` (**6**) | Calls, Messages, Help & Support (Account Menu) |
| `owner` | `/dashboard` | `Overview`, `Customers`, `Pipeline`, `Loan Products`, `Reports`, `Governance`, `Audit`, `Settings` (**8**) | Calls, Messages, Leaderboard, Help & Support |
| `cto` | `/dashboard` | `System Overview`, `Governance`, `Technical Support`, `Audit`, `System Settings` (**5**) | Reports (contextual system overview only) |
| `it` | `/dashboard` | `System Overview`, `Technical Support`, `Audit`, `Users & Access` (**4**) | Account Security & Display Density |
| `platform_admin` | `/platform` | `Platform Control`, `Audit` (**2**) | — |
| `platform_support` | `/platform` | `Platform Support` (**1**) | — |
| `platform_security` | `/platform` | `Platform Security`, `Audit` (**2**) | — |

## 3. Mobile Bottom Navigation (`390x844`)
`getMobileBottomNavItems()` ensures mobile navigation strictly mirrors each role's actual permissions:
- **Sales Roles (`telecaller`, `tl`, `tl_head`, `owner`)**: Up to 4 primary routes + center `+ Add Lead` button ONLY when `capabilities.create` is true.
- **CTO (`cto`)**: `Overview`, `Governance`, `Support`, `Audit`, `Settings` — **zero** commercial Add Lead/Calls/Messages controls.
- **IT Admin (`it`)**: `Overview`, `Support`, `Audit`, `Settings` — **zero** commercial or policy controls.
- **Platform Staff**: Strictly `Platform` (and `Audit` for Admin/Security) — **zero** tenant CRM actions.

## 4. Direct URL Protection & Fail-Closed Behavior
- Direct navigation to any unauthorized route (e.g., Telecaller visiting `/reports` or `/settings`, CTO visiting `/leads`, IT visiting `/reports`, Platform Staff visiting `/leads`, Tenant User visiting `/platform`) fails closed in `App.tsx` via `canAccessView()`.
- Unauthorized views are never mounted; the user sees an accessible `Access restricted` panel with a `Go to My Workspace` recovery button returning to `getDefaultViewForAccess()`.
- Unknown routes render an accessible `Page not found` view with `Go to Workspace Home` and zero infinite redirects.
