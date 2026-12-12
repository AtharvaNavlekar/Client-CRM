# DialPulse Client CRM — Dashboard Remediation Acceptance Evidence (`DP-UX-015`)

- **Workstream:** `DP-UX-015` — Enterprise Dashboard Decision Architecture & Human UX Remediation
- **Tracking Model:** Tracked in a **separate 17-requirement remediation register (`UX-DASH-001`–`UX-DASH-017`)** alongside the preserved 35 historical / 34 approved `DP-UX` requirements + `DP-UX-EXC-001`.
- **Verification Scope Distinction:** All automated unit, live backend RBAC/validation/tenant-isolation, Chromium E2E, rendered `axe-core` WCAG 2.2 AA, 10-viewport responsive, security (`39/39`), loan products (`16/16`), TypeScript, and Vite production build checks executed and passed locally. Remote GitHub Actions CI/SAST re-verification is required upon repository synchronization outside this container, and human acceptance (`UX-REQ-028`, `UX-REQ-034`) remains **`PENDING`** (not waived).

---

## 1. Remediation Requirement Register (`UX-DASH-001`–`UX-DASH-017`)

| ID | Priority | Requirement Summary | Status | Automated Verification Reference |
|---|---|---|---|---|
| `UX-DASH-001` | P0 | Consistent 8-period reporting architecture, Snapshot vs Period separation, honest INR formatting, zero conflation of opportunity value with recognized revenue | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`U1`, `U2`, `U4`, `API1`, `API2`, `UI4`), `DASHBOARD-METRIC-DICTIONARY.md` |
| `UX-DASH-002` | P0 | Prominent `Requires Attention` Action Center from real authorized records + honest follow-up state differentiation | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`U4`, `UI4`, `UI5`), after screenshots |
| `UX-DASH-003` | P0 | Expanded `256px` desktop sidebar default (`1024px+`), persisted compact mode with tooltips/ARIA, 5 categories, permission-aware visibility | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`UI2`, `UI5`), `tests/browser-ux-acceptance.test.ts` (`A4`) |
| `UX-DASH-004` | P0 | WCAG 2.2 AA rendered `axe-core` revalidation (`0` violations), keyboard workflows, semantic table equivalents, `forced-colors` & `prefers-reduced-motion` | **Verified (Automated — Local); Human AT QA Pending (`UX-REQ-034`)** | `tests/browser-ux-acceptance.test.ts` (`31` scans, `835` passes, `0` violations), `tests/dashboard-remediation.test.ts` (`UI6`) |
| `UX-DASH-005` | P1 | Single primary `Add Lead` action per viewport/context | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`UI1`), empirical DOM audit (`addLeadButtons: 1` across 6 roles) |
| `UX-DASH-006` | P1 | Consolidated `Refresh` control with loading state, last-successful-sync timestamp, and accessible error retry | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`UI1`), `DashboardView.tsx`, `App.tsx`, `TopBar.tsx` |
| `UX-DASH-007` | P1 | Relocate routine `AccountSecurity` out of full-width top strip into Account Menu modal & Settings tab; preserve `mfaSetupOnly` gate | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`UI1`, `UI2`), `tests/browser-ux-acceptance.test.ts` (`A3`) |
| `UX-DASH-008` | P1 | Decision-oriented 7-section dashboard hierarchy (Sections A–G) | **Verified (Automated — Local)** | `DashboardView.tsx`, `DASHBOARD-DECISION-ARCHITECTURE.md`, after screenshots |
| `UX-DASH-009` | P1 | Remove misleading `"won rep revenue"` under `Calls Completed`; separate call output from won opportunity value | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`U4`, `UI1`), empirical DOM audit (`hasWonRepText: false`) |
| `UX-DASH-010` | P1 | Genuine prior-period comparisons (`insufficient_history`, `zero_prior_baseline`, `no_activity`, `comparable`) + explicit `"Targets not configured"` disclosure | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`U3`, `U4`) |
| `UX-DASH-011` | P1 | Role-specific dashboard experiences (`owner`, `cto`, `it`, `tl_head`, `tl`, `telecaller`) enforced by existing RBAC without cross-tenant leakage | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`API3`, `API4`, `UI5`), 14 after screenshots |
| `UX-DASH-012` | P1 | Single dominant content scroll region (no nested Dashboard scrollbar) & responsive density (`320px`–`2560px`) | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`UI1`, `UI6`), `tests/browser-ux-acceptance.test.ts` (`D1`) |
| `UX-DASH-013` | P2 | Tenant-configured `pipelineStages` with 100% reconciliation, Active/Won/Lost separation, Bars/Table switcher, drill-downs & `sr-only` table | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`U4`, `UI4`) |
| `UX-DASH-014` | P2 | Discoverable real interactions with zero dead clicks & accurate interactive styling | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`UI4`) |
| `UX-DASH-015` | P2 | Enterprise visual craft preserving DialPulse MD3 `#00695C`, hairline borders, `tabular-nums`, zero nested card bloat | **Verified (Automated — Local)** | Visually inspected Chromium screenshots (`owner`, `cto`, `telecaller`, `1024px`, `390px`) |
| `UX-DASH-016` | P2 | Lead-scoped TopBar search (`"Search leads"`) + WCAG 2.1.4 user-configurable `/` shortcut toggle | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`UI3`), `tests/browser-ux-acceptance.test.ts` (`B1`) |
| `UX-DASH-017` | P3 | Full Light & Dark theme contrast parity across all dashboard surfaces and data tables | **Verified (Automated — Local)** | `tests/dashboard-remediation.test.ts` (`UI6`), `tests/browser-ux-acceptance.test.ts` (`C1`, `C2`), Light & Dark screenshots |

---

## 2. Executed Local Verification Suites (All Passing)

| Verification Command / Suite | Result | Details |
|---|---|---|
| `npx tsx tests/dashboard-remediation.test.ts` | **PASS (14 / 14)** | 4 unit (`U1`–`U4`) + 4 live `/api/dashboard/summary` RBAC/validation/cross-tenant (`API1`–`API4`) + 6 live Chromium UI/WCAG/10-viewport (`UI1`–`UI6`) |
| `npx tsx tests/frontend-ux-hardening.test.ts` | **PASS (12 / 12)** | Routing, contrast tokens, zero native dialogs, truthful UI, ARIA/focus traps, CSV formula safety & RBAC |
| `npm run test:browser:ux` (`tests/browser-ux-acceptance.test.ts`) | **PASS (18 / 18)** | `31` rendered DOM `axe-core` WCAG 2.2 AA scans, `36` unique passing rules, **`835`** pass instances, **`0`** violations (`critical=0, serious=0, moderate=0, minor=0`), `24` incomplete items handed to human QA, `0` overflow across 10 viewports Light/Dark |
| Chromium CDP Lab Performance (`E1`) | **PASS** | `LCP=808ms`, `CLS=0`, `TBT=52ms`, `DCL=508ms`, `Load=513ms`, `Heap=7.82MB` (loopback Chromium) |
| `npm run test:security` (`tests/auth-and-compliance.test.ts`) | **PASS (39 / 39)** | `0` vulnerabilities across auth, tenant isolation, RBAC, CSRF, compliance, CSV injection, rate limiting, and headers |
| `npx tsx tests/loan-products.test.ts` | **PASS (16 / 16)** | Full `DP-CRM-002-A` loan products lifecycle, BIGINT round-trip, revisions, RBAC & loop-bound injection regression |
| `npx tsx tests/hardening-security.test.ts` | **PASS (11 / 11)** | Strict allowlists, AI containment, `DP-HOTFIX-001` & `DP-HOTFIX-002` preview/CSRF/partitioned cookie invariants |
| `npx tsx tests/browser-session.test.ts` | **PASS (6 / 6)** | In-memory credential rotation, refresh serialization, logout revocation, MFA start/verify handling |
| `npm run lint` (`tsc --noEmit`) | **PASS (0 errors)** | Clean strict TypeScript check across server, frontend, and test files |
| `npm run build` (`vite build`) | **PASS (0 errors)** | Clean production bundle; `bun.lock` untouched (zero new dependencies added) |

---

## 3. Remaining External & Human Release Gates

1. **Remote CI & SAST Synchronization:** Push/PR synchronization and fresh GitHub Actions CI + CodeQL SAST runs must pass on the synchronized `DP-UX-015` commit (container workspace has no remote `.git` push access).
2. **Human Acceptance (`UX-REQ-028` & `UX-REQ-034`):** Real-user moderated usability testing (`USER-RESEARCH.md`), Business UAT (`USER-ACCEPTANCE-TESTING.md`), and human assistive-technology QA (`MANUAL-QA-CHECKLIST.md`, including NVDA, VoiceOver, TalkBack, 200% zoom, WCAG 1.4.12 text spacing, and review of the 24 `axe-core` `incomplete` items) remain **`PENDING`**. Production release remains **`HOLD`**.
