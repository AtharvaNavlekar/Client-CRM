# DialPulse Client CRM — Frontend Architecture (DP-UX-004)

## 1. Technology Stack & Constraints
- **Framework:** React 19 + TypeScript (`~5.8.2`), bundled with Vite 6 (`vite.config.ts`).
- **Styling:** Tailwind CSS v4 (`@import "tailwindcss";`) with Material Design 3 semantic custom properties defined in `src/index.css` (single source of truth for light and dark themes).
- **Icons & Visualization:** `lucide-react` icons, `recharts` charts (lazy-loaded inside `ReportsView`).
- **Backend Integration:** Express API (`server.ts` / `dist/server.cjs`) serving JSON endpoints under `/api/*`, health endpoints under `/health/*`, and SPA fallback HTML for client routes in both Vite dev (`appType: 'spa'`) and production (`mountProductionUi`).
- **Dependency Integrity:** Zero new packages added during `DP-UX`; `bun.lock` remains untouched and frozen.

---

## 2. Application Shell & Security Layering

```
App (src/App.tsx)
 ├─ ThemeProvider (light / dark class toggle on <html>)
 ├─ AuthProvider (in-memory access token + HttpOnly refresh cookie + RBAC policy)
 └─ SessionWorkspace (keyed by [userId, sessionId, mfaSetupOnly] to guarantee clean state wipe on identity switch)
     └─ AppContent
         ├─ DevToolsWarningOverlay (opaque lock screen; sets inert + aria-hidden on workspace)
         ├─ Skip Navigation Link (<a href="#main-content" className="skip-to-main">)
         ├─ Polite Route Announcer (<div role="status" aria-live="polite" className="sr-only">)
         ├─ Sidebar (desktop collapsible rail + mobile focus-trapped drawer)
         ├─ Viewport Column
         │   ├─ AutomationWarningBanner
         │   ├─ TopBar (tenant context, "/" global search, permission-gated actions, theme toggle, user menu)
         │   ├─ AccountSecurity (MFA enrollment/verification controls)
         │   ├─ ImpersonationBanner (high-contrast assertive alert during platform support sessions)
         │   ├─ Action Error Alert (role="alert" aria-live="assertive")
         │   ├─ <main id="main-content" tabIndex={-1}>
         │   │   ├─ LeadProfileView (contextual detail view)
         │   │   ├─ NotFoundView / AccessRestrictedView
         │   │   └─ <Suspense fallback={<LoadingState />}> -> Active Route Module
         │   └─ BottomNavBar (mobile/tablet <1024px)
         └─ Global Modals (AddLeadModal, BulkImportModal, CallConsoleModal)
```

---

## 3. URL Routing Architecture (`src/utils/navigation.ts`)

Client navigation synchronizes React state with the HTML5 History API (`pushState`, `replaceState`, `popstate`) without adding third-party router dependencies:

| Route Path | View ID | Module Loading | Access Policy |
|---|---|---|---|
| `/leads` (default tenant root `/`) | `leads` | Eager (`LeadsListView`) | Authenticated tenant / impersonated session |
| `/dashboard` | `dashboard` | Lazy (`DashboardView`) | Authenticated |
| `/getting-started` | `home` | Lazy (`GettingStartedView`) | Authenticated |
| `/pipeline` | `pipeline` | Lazy (`KanbanBoard`) | Authenticated |
| `/calls` | `calls` | Lazy (`CallsView`) | Authenticated |
| `/messages` (alias `/whatsapp`) | `whatsapp` | Lazy (`WhatsAppView`) | Authenticated |
| `/loan-products` | `loan-products` | Lazy (`LoanProductsView`) | Authenticated |
| `/reports` | `reports` | Lazy (`ReportsView`) | Authenticated |
| `/leaderboard` | `leaderboard` | Lazy (`LeaderboardView`) | Authenticated |
| `/support` | `support` | Lazy (`SupportView`) | Authenticated |
| `/compliance` | `compliance` | Lazy (`TrustComplianceView`) | Authenticated (rule edits gated by `MANAGE_COMPLIANCE_RULES`) |
| `/activity` | `activity` | Lazy (`ActivityLogsView`) | Authenticated |
| `/settings` | `settings` | Lazy (`SettingsView`) | Authenticated (policy edits gated server-side by `MANAGE_POLICY` / `MANAGE_USERS`) |
| `/platform` (default platform root `/`) | `platform` | Lazy (`PlatformDashboardView`) | `securityContext.isPlatformStaff === true` |

### Security & Privacy Invariants for Routing
1. **No PII in URLs:** `normalizeRoutePath()` strips query strings and hashes; lead phone numbers, emails, loan amounts, and auth tokens are never placed in URL paths or query parameters.
2. **Server-Authoritative RBAC:** `canAccessView()` provides UI-level route gating only; every `/api/*` endpoint enforces tenant isolation, PostgreSQL RLS, and role permissions independently.
3. **Graceful Recovery:** Unknown paths render an accessible `Page not found` state with a one-click return button instead of blank screens or silent redirects.

---

## 4. State Management & Data Flow
- **Workspace Core Entities (`leads`, `calls`, `messages`, `pipelineStages`, `customFields`, `openTicketsCount`):** Fetched in parallel via `api.*` inside `AppContent.loadCrmData()` and passed down cleanly to views so counts (`Sidebar` badges, `Dashboard`, `Leaderboard`, `GettingStarted`, `Compliance`) remain consistent from a single live data fetch.
- **Debounced Global Search:** `TopBar` input updates immediately for responsive typing while `debouncedSearchQuery` (200ms) filters `LeadsListView` without redundant renders.
- **Optimistic Concurrency:** Single-lead edits pass `version` / `updatedAt` to `PUT /api/leads/:id` and rollback + refresh cleanly on HTTP `409 Conflict`.
