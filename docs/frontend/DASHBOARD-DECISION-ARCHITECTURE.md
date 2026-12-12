# DialPulse Client CRM — Enterprise Dashboard Decision Architecture (`DP-UX-015`)

## 1. Decision-First Visual Hierarchy (Sections A–G)

The remediated `/dashboard` workspace replaces the prior uniform card stack with a single-scroll operational command center ordered by decision urgency:

1. **Section A — Compact Workspace Header:** Role-tailored title, tenant & RBAC scope (`SELF` / `TEAM` / `ALL_TEAMS` / `COMPANY`), tenant IANA timezone (`Asia/Kolkata`), global **8-period reporting selector** (`Today`, `Yesterday`, `Last 7 days`, `Last 30 days`, `This month`, `Previous month`, `This quarter`, `Custom range` with `<= 366d` validation), and a single consolidated **Refresh** button with last-successful-sync timestamp and inline retry error banner.
2. **Section B — Requires Attention (Action Center):** Deterministic exception queue prioritized `Critical -> High -> Medium` across real authorized records:
   - Overdue follow-ups (`overdue_followup`)
   - High-priority & SLA-breached support tickets (`ticket_urgent`)
   - Follow-ups due today (`due_today_followup`)
   - Unassigned active leads (`unassigned_lead`)
   - New leads awaiting first contact (`new_uncontacted`)
   - Compliance exceptions — opted-out, 30-day paused, or capped leads (`compliance_exception`, with `Call` CTA suppressed to honor outreach policy)
3. **Section C — Business Performance (Hairline 6-KPI Strip):** 3×2 responsive hairline grid on `1024px–1535px` (`2xl`: 6×1) explicitly separating **Snapshot** indicators (`Open Pipeline`, `Follow-Ups Due`) from **Period-Bound** output (`Leads Created`, `Calls Completed`, `Messages`, `Won Value (Est.)`).
4. **Section D — Pipeline Intelligence:** Tenant-configured `pipelineStages` reconciled 100% against `totalLeads`, separating `Active`, `Won`, and `Lost` stages, exposing clickable stage drill-downs to filtered `/leads`, a `Bars / Table` view switcher, and an always-present `sr-only` semantic table.
5. **Section E — Operational Workload · Callback Schedule:** Tabbed `Overdue / Today / Upcoming` schedule queue with direct `Call` and `Open lead` actions and honest empty states.
6. **Section F — Role-Specific Operational Module:**
   - **`owner`:** Team Performance Breakdown table + Workspace Configuration & Governance Readiness.
   - **`cto` & `it`:** Workspace Configuration & Governance Readiness elevated **above the fold** (directly beneath Section A) with instant links to Settings, Loan Products, Compliance, and Audit Trail, plus Team Performance visibility.
   - **`tl_head`:** Cross-Team (`ALL_TEAMS`) Action Center, Pipeline Intelligence, and Team Performance table across all managed teams.
   - **`tl`:** Team-scoped (`TEAM`) Action Center, Pipeline Intelligence, and Team Performance table for assigned team members.
   - **`telecaller`:** Personal Sales Workspace (`SELF`) replacing Team Performance with `#dashboard-personal-focus` (personal queue readiness & quick links), hiding admin/report sections cleanly.
7. **Section G — Activity Trend & Honest Financial Disclosures:** Daily/weekly activity trend chart with semantic table toggle, role-gated quick navigation, and explicit disclosures confirming that recognized revenue, disbursed loan principal, and sales quotas are not stored in Client CRM.

---

## 2. Backend Authorization & Data Flow (`GET /api/dashboard/summary`)

- Protected by the full `DP-SEC-001` middleware chain: `knownPrefixes` allowlist (`/api/dashboard`), `authenticateToken`, `enforceTenantScope`, `verifyTenantActive`, `rateLimiters.authenticatedApi`, `enforceImpersonationForRawData` (blocking non-impersonating `platform_admin` with `403`), and `can(context, 'leads:read')`.
- Strict query parameter allowlist (`assertAllowedKeys`: `period`, `startDate`, `endDate`) rejecting extra parameters, malformed calendar dates, inverted custom ranges, and spans exceeding `366` days with `400 VALIDATION_ERROR`.
- Strictly parameterized Drizzle ORM queries scoped per RBAC tier (`SELF`, `TEAM`, `ALL_TEAMS`, `COMPANY`, `SYSTEM`), `ticketScope(req)` for tickets, `visibleLeadIds` for messages, and `isTenantAdmin` gating for `recentAuditEventsCount`.
- Emits `Cache-Control: no-store` on all responses.

---

## 3. Navigation, Security & Keyboard Shortcut Architecture

- **Navigation (`UX-DASH-003`):** Expanded `w-64` (`256px`) desktop sidebar default at `1024px+`, user-persisted compact mode (`dialpulse_sidebar_compact` in `localStorage`) with tooltips and WCAG 2.5.3 aligned `aria-label`, organized into 5 genuine categories (`Workspace`, `Lead Management`, `Communication`, `Operations`, `Administration` + `Platform` for platform staff). Restricted routes (`Reports`, `Activity & Audit`, `Settings`) are omitted from sidebar rendering for roles without access while retaining server and route-guard enforcement on direct URL navigation.
- **Account Security Placement (`UX-DASH-007`):** Routine MFA status/enrollment moved out of the full-width top strip into `#btn-open-account-security` (User Account Menu modal) and `/settings` -> `#tab-security` (`Account Security` tab). Mandatory `mfaSetupOnly` full-screen gating, security lockouts, and impersonation banners remain completely unchanged.
- **Configurable `/` Search Shortcut (`UX-DASH-016`, WCAG 2.1.4):** TopBar search is clearly scoped to `"Search leads"`. Pressing `/` focuses `#topbar-search-input` while ignoring editable inputs/modals, and users can disable/re-enable the single-character shortcut anytime via `#btn-toggle-slash-shortcut` in the User Account Menu (persisted in `localStorage`).
