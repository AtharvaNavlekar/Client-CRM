# DialPulse Client CRM — User Acceptance Testing (UAT) Execution Workbook

- **Workstream:** `DP-UX` & `DP-CRM-002-A` Pre-Release Governance
- **Target Build / Baseline Commit:** `4decb15117142b3786d6a936fc2b2979bc0a6a33` (+ `DP-UX-013` security/accessibility consistency updates pending CI confirmation)
- **Status:** `PENDING HUMAN EXECUTION` — Do not mark pass or sign off until real business stakeholders execute these workflows against a staging environment seeded with synthetic data.

---

## 1. UAT Entry Criteria & Synthetic Test Environment

Before starting UAT sessions, confirm:
1. Staging deployment runs production build (`npm run build && npm start`) backed by external PostgreSQL 16 + Redis 7 + BullMQ worker.
2. Staging database is seeded exclusively with synthetic tenant records (`tenant-apex` and a secondary isolation tenant `tenant-beta`).
3. Synthetic test accounts are provisioned across all 5 operational roles (`telecaller`, `tl`, `tl_head`, `it`/`cto`, `owner`) plus `platform_admin` for `/platform` isolation checks.
4. No live carrier SIP trunks or Meta WhatsApp Cloud API credentials are attached (`UX-REQ-035` excluded/deferred pending PO decision).

---

## 2. End-to-End Business UAT Test Matrix

| UAT ID | Role | Workflow Area | Execution Steps | Expected Business Outcome | Actual Result | Pass/Fail | Evidence Ref | Tester & Date |
|---|---|---|---|---|---|---|---|---|
| UAT-001 | Telecaller | Login, Search & Lead Detail | Sign in -> verify `/leads` loads -> press `/` -> search synthetic lead -> open Lead Profile -> return to `/leads`. | Fast keyboard lookup, profile displays complete timeline, filters/list remain responsive. | *(Pending)* | `[ ] PASS / [ ] FAIL` | | |
| UAT-002 | Telecaller | Call Logger & Quiet Hours Guard | Open Call Console from lead -> verify `"DialPulse Call Logger (Simulated Audio)"` header -> end call -> attempt disposition save (and test during quiet hours or DND lead). | Allowed calls persist to `/api/calls` and update callback badge; DND/quiet-hours blocks show clear inline alert without data loss. | *(Pending)* | `[ ] PASS / [ ] FAIL` | | |
| UAT-003 | Telecaller | RBAC & Export Privacy Boundaries | Open `/leads` overflow menu (`#btn-more-actions`), navigate to `/reports` and `/platform`. | `Export Filtered CSV` and `Import Leads CSV` are hidden; `/reports` shows clean restricted state with zero role-switch buttons; `/platform` shows `Access restricted`. | *(Pending)* | `[ ] PASS / [ ] FAIL` | | |
| UAT-004 | Team Leader | Dashboard -> Filtered Leads & Bulk Reassign | Open `/dashboard` -> click stage bottleneck -> verify `/leads` applies stage filter -> select 2 leads -> bulk reassign to team rep. | Stage filter transfers cleanly; bulk update persists across reload; audit trail records action. | *(Pending)* | `[ ] PASS / [ ] FAIL` | | |
| UAT-005 | Team Leader | Kanban Keyboard Movement & Leaderboard | Open `/pipeline` -> move lead stage using keyboard dropdown (no mouse drag) -> open `/leaderboard` -> verify live rep counts & sanitized CSV export. | Stage updates persist after reload; leaderboard reflects live DB records (zero placeholder figures); exported CSV opens safely in Excel/Sheets. | *(Pending)* | `[ ] PASS / [ ] FAIL` | | |
| UAT-006 | TL Head | Reports, Deep Links & Browser History | Open `/reports` -> inspect charts -> open `/loan-products` -> press Back -> press Forward -> hard reload page. | URL stays synchronized (`/reports`, `/loan-products`); reload preserves deep-linked route; charts render cleanly in Light & Dark themes. | *(Pending)* | `[ ] PASS / [ ] FAIL` | | |
| UAT-007 | Administrator | Settings, Support SLA & Activity Audit | Open `/settings` (inspect all 5 tabs + dynamic team names) -> open `/support` (create synthetic ticket + reply) -> open `/activity` (filter + export CSV). | Dynamic team names match DB; ticket creation updates sidebar open-ticket counter; audit CSV neutralizes formula characters (`=`, `+`, `-`, `@`). | *(Pending)* | `[ ] PASS / [ ] FAIL` | | |
| UAT-008 | Owner | Automotive Loan Products (`DP-CRM-002-A`) | Open `/loan-products` -> create synthetic product -> configure eligibility, document checklist & workflow stages -> activate -> inspect immutable policy revisions -> deactivate. | All 11 loan-product workflows persist accurately in minor currency units; active/inactive visibility rules apply cleanly to Telecaller accounts. | *(Pending)* | `[ ] PASS / [ ] FAIL` | | |
| UAT-009 | Owner | Compliance Rules & Truthful Carrier State | Open `/compliance` -> update frequency cap & save -> reload to confirm persistence -> inspect CNAM status -> export JSON policy snapshot. | Rules persist via `/api/compliance/rules`; UI honestly displays `"Carrier CNAM not connected"`; JSON snapshot contains aggregate policy/metrics only (zero lead PII). | *(Pending)* | `[ ] PASS / [ ] FAIL` | | |
| UAT-010 | Owner / Platform | Tenant Isolation, MFA & Session Expiry | Verify Owner MFA enforcement -> verify `/platform` tenant isolation & audited impersonation banner -> test clean logout & expired session prompt. | MFA setup blocks workspace until satisfied; impersonation banner clearly visible; logout/expiry clears state and returns cleanly to login. | *(Pending)* | `[ ] PASS / [ ] FAIL` | | |

---

## 3. UAT Defect Log (Populate During Execution)

| Defect ID | Linked UAT ID | Severity (`S1`–`S4`) | Summary | Owner | Status |
|---|---|---|---|---|---|
| *(None logged yet — UAT pending)* | | | | | |

---

## 4. UAT Sign-Off Summary

- **UAT Executed:** `NO (Pending human stakeholder execution)`
- **Total Passed / Failed / Blocked:** `0 / 0 / 0 (of 10)`
- **Business Stakeholder Approver:** `____________________` | **Date:** `__________` | **Decision:** `PENDING`
