# DialPulse Client CRM — Provisional User Research & Usability Plan (DP-UX-007)

> **CRITICAL EVIDENCE NOTICE:** No live customer interviews, usability tests, or field observations have been conducted in this engineering cycle. Every persona, workflow model, and usability target below is an **unvalidated provisional hypothesis** derived solely from the repository's RBAC schema (`src/types.ts`) and CRM domain modules. Do **not** cite these hypotheses as empirical user research until validated with real DialPulse users.

---

## 1. Provisional Role Personas (7 Approved Organizational Roles — Unvalidated Hypotheses)

| # | Role (`UserRole`) | Scope | Provisional Primary Goals (Hypothesis) | Key Friction Risks (Hypothesis) | Primary Routes |
|---|---|---|---|---|---|
| 1 | **Telecaller** (`telecaller`) | `SELF` | Rapidly work assigned leads, log call outcomes & callbacks, send 1-to-1 follow-up messages without hitting DND/frequency blocks. | Cluttered tables on smaller screens; losing table filters after viewing a lead; unclear call compliance errors. | `/leads`, `/calls`, `/messages` |
| 2 | **Team Lead** (`tl`) | `TEAM` | Reassign stalled leads within branch team, monitor overdue callbacks, coach reps using live activity rankings. | Slow bulk reassignment; inability to distinguish real rep activity vs stale data; Kanban drag friction on trackpads. | `/dashboard`, `/pipeline`, `/leaderboard`, `/leads` |
| 3 | **TL Head** (`tl_head`) | `ALL_TEAMS` | Compare conversion rates across multiple branch teams, spot stage bottlenecks, review team calling reports. | Cross-team filtering clarity; slow initial page loads when switching to chart-heavy reports. | `/dashboard`, `/reports`, `/leaderboard`, `/pipeline` |
| 4 | **IT Administrator** (`it`) | `SYSTEM` | Provision user accounts, inspect audit logs for policy changes, assist with support tickets & MFA setup. | Missing audit export fields; unclear permission error explanations when actions require approval. | `/settings`, `/activity`, `/support` |
| 5 | **Owner / Founder** (`owner`) | `COMPANY` | Monitor organization-wide pipeline value, configure automotive loan products, enforce compliance caps & RBAC policies. | Misleading simulated integration badges causing false operational confidence; configuring loan products safely. | `/dashboard`, `/loan-products`, `/compliance`, `/settings` |
| 6 | **CTO** (`cto`) | `COMPANY` | Govern security posture, review immutable audit trails, oversee compliance rules & technical rollout readiness. | Distinguishing active backend controls from unconfigured third-party integrations; CSV export safety. | `/activity`, `/compliance`, `/settings`, `/loan-products` |
| 7 | **Platform Staff** (`platform_admin`, `platform_support`, `platform_security`) | `PLATFORM` | Manage tenant lifecycle (suspend/reactivate), audit billing status, initiate time-boxed audited support impersonation sessions. | Accidental tenant actions via bare `window.prompt`/`confirm`; unclear impersonation state visibility. | `/platform`, `/activity` |

---

## 2. Core Workflow Diagrams (Hypothesis Maps)

### Workflow A — High-Velocity Telecaller Lead-to-Callback Loop
```
[/leads] --(Press "/" to search or filter stage)--> [Select Lead Row]
   --> [LeadProfileView] --(Click Call)--> [CallConsoleModal]
   --> [Save Disposition + Callback Reminder] --> [POST /api/calls persists + updates lead]
   --> [Return to /leads or /calls with updated live callback badge]
```

### Workflow B — Team Lead Pipeline Intervention (Keyboard & Touch)
```
[/dashboard] --(Click bottleneck stage)--> [/leads filtered by stage] OR [/pipeline]
   --> [Change stage via keyboard MaterialDropdown OR bulk select + reassign]
   --> [Verify updated rank on /leaderboard]
```

### Workflow C — Audited Platform Support Impersonation
```
[/platform] --(Click Impersonate Tenant)--> [Accessible Dialog: Enter Audit Reason]
   --> [POST /api/platform/impersonate] --> [High-contrast ImpersonationBanner active]
   --> [Inspect tenant /leads or /settings] --> [Click Exit Impersonation]
```

---

## 3. Discovery Interview Guide (Ready for External Field Execution)
1. **Daily Cadence:** *"Walk me through the first 15 minutes of your shift inside the CRM. Which screen do you open first and why?"*
2. **Trust & Clarity:** *"Have you ever seen a status badge or metric in the CRM that you weren't sure you could trust? What made you doubt it?"*
3. **Keyboard & Speed:** *"When moving through 30+ leads in a row, where do you lose the most time — filtering, logging calls, or switching screens?"*
4. **Compliance Friction:** *"When a call or message is blocked by quiet hours or frequency caps, what information do you need to decide the next step?"*
5. **Automotive Finance Products (`DP-CRM-002-A`):** *"How do you currently check loan tenure, LTV, and eligibility rules while speaking to a buyer?"*

---

## 4. Moderated Usability Test Script & Target Benchmarks (Unvalidated Targets)
Run with **5–8 participants across at least 3 roles** (`telecaller`, `tl`, `owner`/`platform_admin`) after external QA sign-off:

| Task ID | Task Prompt | Success Criterion | Target Time (Hypothesis) |
|---|---|---|---|
| UT-01 | Find a lead by name using keyboard only (`/` shortcut) and open their profile | Completed without mouse; profile loads | <= 20s |
| UT-02 | Move a lead from `New` to `Follow-up` in `/pipeline` without dragging | Uses keyboard stage dropdown; persists after reload | <= 25s |
| UT-03 | Log a call outcome with a callback reminder and confirm sidebar badge updates | Call saved to `/api/calls`; reminder visible | <= 45s |
| UT-04 | Open `/compliance`, inspect quiet hours, and export a JSON compliance snapshot | Real JSON downloaded; no simulated prompts | <= 35s |
| UT-05 | Navigate `/leads` -> `/loan-products` -> Browser Back -> Reload page | URL updates accurately; reload stays on `/leads` | <= 15s |
