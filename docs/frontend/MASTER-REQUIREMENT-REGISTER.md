# DialPulse Client CRM — Frontend Master Requirement Register (DP-UX)

**Status Legend:**
- `Verified (Automated)` — Implemented in code and independently verified by automated TypeScript, unit/contract, security, production build, and/or real Chromium Playwright + `axe-core` + 10-viewport responsive checks.
- `Implemented — Pending External Acceptance` — Implemented or documented; requires human manual QA (NVDA/VoiceOver/200% zoom/text spacing) or real end-user research outside automated execution to close.
- `Proposed Scope Exclusion (PO Approval Required)` — Requires external third-party carrier SIP/CNAM or Meta Cloud API credentials; kept in the 35-requirement denominator and flagged as a proposed scope exclusion requiring Product Owner approval.

| Req ID | Phase | Requirement | Status | Verification Reference |
|---|---|---|---|---|
| UX-REQ-001 | DP-UX-000 | Audit existing frontend architecture, design system, accessibility, and truthful UI gaps | Verified (Automated) | `FRONTEND-AUDIT.md` (updated for `DP-UX-012`) |
| UX-REQ-002 | DP-UX-001 | Nested-safe modal focus trap with Escape topmost dismissal & ref-counted scroll lock | Verified (Automated) | `src/utils/useModalFocusTrap.ts`, `frontend-ux-hardening.test.ts`, `browser-ux-acceptance.test.ts` (B2, B4, B5) |
| UX-REQ-003 | DP-UX-001 | Accessible `Dialog` with unique `useId()` ARIA labels, `tabIndex={-1}`, 44px close target | Verified (Automated) | `src/components/ui/Dialog.tsx`, `frontend-ux-hardening.test.ts`, `browser-ux-acceptance.test.ts` (B5) |
| UX-REQ-004 | DP-UX-001 | Accessible `BottomSheet` and `LeadPreferencePortalModal` with focus trap & keyboard controls | Verified (Automated) | `BottomSheet.tsx`, `LeadPreferencePortalModal.tsx`, `frontend-ux-hardening.test.ts` |
| UX-REQ-005 | DP-UX-001 | Desktop + mobile keyboard alternative to Kanban drag-and-drop (WCAG 2.5.7) | Verified (Automated) | `src/components/pipeline/LeadCard.tsx`, `browser-ux-acceptance.test.ts` (B3) |
| UX-REQ-006 | DP-UX-001 | Light theme semantic tokens & rendered views meet WCAG 2.2 AA contrast (>=4.5:1 text, >=3.0:1 UI) | Verified (Automated) | `src/index.css`, `frontend-ux-hardening.test.ts` #5, `browser-ux-acceptance.test.ts` (A1, C1 — 0 violations) |
| UX-REQ-007 | DP-UX-001 | Dark theme semantic tokens & rendered views meet WCAG 2.2 AA contrast (>=4.5:1 text, >=3.0:1 UI) | Verified (Automated) | `src/index.css`, `frontend-ux-hardening.test.ts` #6, `browser-ux-acceptance.test.ts` (C2 — 0 violations) |
| UX-REQ-008 | DP-UX-001 | Skip-to-main link, `#main-content` focus landmark, focus-not-obscured scroll margins | Verified (Automated) | `src/App.tsx`, `src/index.css`, `frontend-ux-hardening.test.ts` #9/#11 |
| UX-REQ-009 | DP-UX-001 | ARIA combobox/listbox (`aria-activedescendant`, `aria-controls`, Home/End) on `MaterialDropdown` | Verified (Automated) | `MaterialDropdown.tsx`, `browser-ux-acceptance.test.ts` (B3) |
| UX-REQ-010 | DP-UX-001 | Semantic `<button>` rows, `aria-sort` headers, labeled pagination & form controls across modules | Verified (Automated) | `LeadsListView.tsx`, `DashboardView.tsx`, `TrustComplianceView.tsx`, `SettingsView.tsx`, `browser-ux-acceptance.test.ts` (C1, C2) |
| UX-REQ-011 | DP-UX-001 | Mobile sidebar drawer traps focus, exposes `role="dialog" aria-modal="true"`, and opens cleanly without TopBar overlap at 390px | Verified (Automated) | `Sidebar.tsx`, `TopBar.tsx`, `Button.tsx`, `browser-ux-acceptance.test.ts` (C3) |
| UX-REQ-012 | DP-UX-001 | Reduced-motion CSS and `motion-safe` / `motion-reduce` utilities | Verified (Automated) | `src/index.css`, `LoadingState.tsx`, `frontend-ux-hardening.test.ts` #11 |
| UX-REQ-013 | DP-UX-002 | Eliminate all `window.alert`, `window.confirm`, `window.prompt` calls across `src/` | Verified (Automated) | `PlatformDashboardView.tsx`, `SettingsView.tsx`, `frontend-ux-hardening.test.ts` #7 |
| UX-REQ-014 | DP-UX-002 | Replace simulated Getting Started toggles, `#DP-89201`, fake QR, and local fields with live readiness checklist | Verified (Automated) | `GettingStartedView.tsx`, `frontend-ux-hardening.test.ts` #8 |
| UX-REQ-015 | DP-UX-002 | Replace hardcoded `MOCK_LEADERBOARD` with live calculations from workspace records + sanitized CSV export | Verified (Automated) | `LeaderboardView.tsx`, `frontend-ux-hardening.test.ts` #8 |
| UX-REQ-016 | DP-UX-002 | Remove fake `"Live Engine Active"`, `"Meta Cloud API Connected"`, `"0 Violations"` from Dashboard; wire live compliance rules | Verified (Automated) | `DashboardView.tsx`, `frontend-ux-hardening.test.ts` #8 |
| UX-REQ-017 | DP-UX-002 | Wire live `api.getComplianceRules()` / `updateComplianceRules()`, live compliance metrics, and real JSON snapshot export | Verified (Automated) | `TrustComplianceView.tsx`, `browser-ux-acceptance.test.ts` (B6) |
| UX-REQ-018 | DP-UX-002 | Replace fake bulk WhatsApp broadcast `setTimeout` with truthful notice + 1-to-1 Messages link | Verified (Automated) | `LeadsListView.tsx`, `frontend-ux-hardening.test.ts` #8 |
| UX-REQ-019 | DP-UX-002 | Replace hardcoded `openTicketsCount={1}` with real open ticket count from `/api/tickets` | Verified (Automated) | `App.tsx`, `SupportView.tsx`, `frontend-ux-hardening.test.ts` #9 |
| UX-REQ-020 | DP-UX-002 | Remove hardcoded `"DialPulse Realty · Production"`, fake Sidebar badges, and demo role-switch buttons in Reports | Verified (Automated) | `TopBar.tsx`, `Sidebar.tsx`, `ReportsView.tsx`, `browser-ux-acceptance.test.ts` (A4) |
| UX-REQ-021 | DP-UX-002 | Clarify simulated audio/transport states in `CallConsoleModal` and `WhatsAppView`; remove legacy `"TeleCRM 2.0"` copy | Verified (Automated) | `CallConsoleModal.tsx`, `WhatsAppView.tsx`, `SettingsView.tsx`, `browser-ux-acceptance.test.ts` (B4, B6) |
| UX-REQ-022 | DP-UX-002 | Fix `ActivityLogsView` CSV export fields and neutralize spreadsheet formula injection | Verified (Automated) | `ActivityLogsView.tsx`, `frontend-ux-hardening.test.ts` |
| UX-REQ-023 | DP-UX-003 | Preserve Material Design 3 + `#00695C` primary teal + Roboto / Plus Jakarta Sans / JetBrains Mono tokens | Verified (Automated) | `src/index.css`, `Button.tsx`, `avatarColors.ts` |
| UX-REQ-024 | DP-UX-004 | History API URL routing across all 14 canonical CRM routes (`popstate`, refresh, deep link, Not Found, RBAC guard, API non-interception) | Verified (Automated) | `src/utils/navigation.ts`, `src/App.tsx`, `tests/production-ui.test.ts`, `browser-ux-acceptance.test.ts` (A5) |
| UX-REQ-025 | DP-UX-004 | Working `/` global search shortcut + permission-gated TopBar actions + unified mobile nav `"Messages"` label | Verified (Automated) | `TopBar.tsx`, `BottomNavBar.tsx`, `browser-ux-acceptance.test.ts` (B1, D1) |
| UX-REQ-026 | DP-UX-005 | Dynamic team name resolution in Settings + working stage/search handoff from Dashboard & TopBar to Leads | Verified (Automated) | `SettingsView.tsx`, `App.tsx`, `LeadsListView.tsx`, `browser-ux-acceptance.test.ts` (B2) |
| UX-REQ-027 | DP-UX-006 | Plain-language error/loading copy and standardized UX writing guidelines | Verified (Automated) | `ErrorState.tsx`, `LoadingState.tsx`, `UX-WRITING-GUIDELINES.md` |
| UX-REQ-028 | DP-UX-007 | Evidence-based provisional personas (7 roles), interview guides, workflow diagrams, usability scripts | Implemented — Pending External Acceptance | `USER-RESEARCH.md` (unvalidated hypotheses; requires real user sessions) |
| UX-REQ-029 | DP-UX-008 | Route-level & modal `React.lazy` splitting, Vite vendor/chart `manualChunks`, 200ms debounced search & real Chromium CDP lab profiling | Verified (Automated) | `vite.config.ts`, `src/App.tsx`, `PERFORMANCE-BASELINE.md` (main `index.js`: `47.83 kB` gzip; prod lab `LCP=568ms`, `CLS=0.0017`, `TBT=30ms`) |
| UX-REQ-030 | DP-UX-009 | Complete reconciled 14-document frontend engineering suite under `docs/frontend/` | Verified (Automated) | `docs/frontend/*` (reconciled for `DP-UX-012`) |
| UX-REQ-031 | DP-UX-010 | Automated frontend UX, accessibility, contrast, routing & integrity suites registered in `package.json` & `.github/workflows/ci.yml` | Verified (Automated) | `tests/frontend-ux-hardening.test.ts`, `tests/browser-ux-acceptance.test.ts`, `.github/workflows/ci.yml` |
| UX-REQ-032 | DP-UX-011 | Preserve all DP-SEC-001 security tests (39/39), DP-CRM-002-A tests (16/16), DP-HOTFIX-001 preview, and frozen `bun.lock` (`bun audit` 0 high/critical) | Verified (Automated) | `ACCEPTANCE-EVIDENCE.md` |
| UX-REQ-033 | DP-UX-012 | Real Chromium Playwright E2E + rendered DOM `axe-core` WCAG 2.2 AA audit across light/dark modes, modals, mobile drawer & 10 viewports (320px–2560px) | Verified (Automated) | `tests/browser-ux-acceptance.test.ts` (18/18 PASS, 811 axe passes, `0` critical/serious/moderate/minor violations, `0` overflow across 10 viewports) |
| UX-REQ-034 | DP-UX-012 | Manual human assistive technology verification (NVDA, VoiceOver, TalkBack, keyboard-only, 200% zoom, text spacing) | Implemented — Pending External Acceptance | Manual QA procedures in `ACCESSIBILITY-STANDARD.md` & `ACCEPTANCE-EVIDENCE.md` |
| UX-REQ-035 | Future | Live Meta WhatsApp Cloud API webhook & carrier SIP/CNAM trunk integrations | Proposed Scope Exclusion (PO Approval Required) | Out of scope for frontend hardening; requires carrier/Meta production credentials & PO sign-off |

---

## Summary Register Totals (Preserved 35-Requirement Denominator)
- **Total Registered Requirements:** `35`
- **Verified (Automated — including Real Chromium E2E, `axe-core`, 10-Viewport & CDP Lab):** `32`
- **Implemented — Pending External / Manual Acceptance:** `2` (`UX-REQ-028`, `UX-REQ-034`)
- **Proposed Scope Exclusion (PO Approval Required):** `1` (`UX-REQ-035`)
