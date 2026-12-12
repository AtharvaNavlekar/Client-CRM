# DialPulse Client CRM — Moderated Usability Testing & User Research Package (`UX-REQ-028`)

- **Requirement ID:** `UX-REQ-028`
- **Status:** `Implemented — Pending External Acceptance` (Ready for execution; **0 live sessions conducted to date**)
- **Data Rule:** Use **synthetic CRM staging records only** during all sessions. Never expose real customer PII, phone numbers, or production credentials during usability testing.
- **Integrity Policy:** Do **not** fabricate participants, session notes, task timings, System Usability Scale (SUS) scores, or acceptance signatures. `UX-REQ-028` remains **Pending** until real moderated sessions are executed and reviewed.

---

## 1. Participant Recruitment Criteria

Target **8–10 real DialPulse stakeholders** outside the core engineering team across all five operational roles:

| Role Group | Target Count | Inclusion Criteria | Environment & Device Mix |
|---|---:|---|---|
| **Telecaller** (`telecaller`) | 2–3 | Active outbound/inbound sales rep using CRM daily for lead calling, disposition logging, and follow-ups (`>= 1` month tenure). | 1 desktop (`1280px+`), 1–2 mobile (`360px–390px`) |
| **Team Leader** (`tl`) | 2 | Manages 5–15 reps, monitors callbacks, reassigns stalled leads, reviews branch leaderboard. | Desktop (`1280px–1440px`) + tablet (`768px`) |
| **Team Leader Head** (`tl_head`) | 1–2 | Oversees multiple branch teams, reviews cross-team funnel conversion and executive reports. | Desktop (`1440px+`) |
| **Administrator** (`it` / `cto`) | 1–2 | Manages user provisioning, role permissions, compliance caps, support escalations, and audit log exports. | Desktop (`1280px–1920px`) |
| **Business Owner** (`owner`) | 1–2 | Configures automotive loan products (`DP-CRM-002-A`), oversees organization-wide pipeline health and compliance risk. | Desktop (`1440px`) + mobile (`390px`) |

**Exclusion Criteria:** Engineers, designers, or QA personnel who built or directly authored `DP-UX` specifications.

---

## 2. Role-Specific Workflow Scenarios (Synthetic Data Only)

Prepare a clean staging tenant seeded with synthetic Indian automotive-finance leads (e.g., `QA Synthetic Buyer 01`–`20`, synthetic `+91 90000 00001` numbers, synthetic loan products `AUTO-NEW-01` and `AUTO-USED-02`).

### 2.1 Telecaller Workflow (`telecaller`)
- **T-TC-01 (Rapid Lead Lookup):** Press `/` from `/leads`, search for `"QA Synthetic Buyer 04"`, and open their detail profile.
- **T-TC-02 (Call Logging & Callback):** Launch Call Console for an assigned lead, observe the `"DialPulse Call Logger (Simulated Audio)"` banner, log a disposition (`Interested — Callback Requested`) with a follow-up reminder, or interpret an inline quiet-hours compliance alert accurately if triggered.
- **T-TC-03 (1-to-1 Follow-up Message & RBAC Boundary):** Navigate to `/messages` (mobile bottom nav or desktop sidebar), identify the simulated delivery queue disclosure, and verify that restricted bulk CSV export/import and executive reports are clearly bounded without broken controls.

### 2.2 Team Leader Workflow (`tl`)
- **T-TL-01 (Dashboard Action Center & Bottleneck Triage):** Open `/dashboard`, switch the reporting period (`This month` -> `Last 30 days`), inspect `Requires Attention`, click a pipeline stage bar or `Open Pipeline` KPI to open filtered `/leads`, and bulk-reassign 2 leads within the team.
- **T-TL-02 (Keyboard Kanban Movement):** Open `/pipeline`, move a lead from `New` to `Follow-up` using the card's stage selector without pointer drag-and-drop, and reload the page to confirm persistence.
- **T-TL-03 (Live Rep Coaching):** Open `/leaderboard`, filter by `Week`, inspect a rep's call/follow-up breakdown, and export the sanitized leaderboard CSV.

### 2.3 Team Leader Head Workflow (`tl_head`)
- **T-TH-01 (Cross-Team Dashboard, Reporting & Deep Linking):** Open `/dashboard` (verifying `ALL_TEAMS` scope and Team Performance table), open `/reports`, copy the URL `/reports`, open `/loan-products`, use Browser Back, and reload to confirm URL state persistence.
- **T-TH-02 (Cross-Team Pipeline Audit):** Switch between `/pipeline` and `/leads`, apply Stage + Assignee filters, and verify clear feedback when clearing all filters.

### 2.4 Administrator Workflow (`it` / `cto`)
- **T-AD-01 (Systems Dashboard Readiness & Role Settings):** Open `/dashboard` to inspect the above-the-fold `Workspace Configuration & Governance Readiness` strip, jump into `/settings`, navigate all 6 configuration tabs (including `Account Security`), inspect role permission toggles, and verify dynamic team names load accurately.
- **T-AD-02 (Audit Trail & Support SLA):** Open `/activity`, filter approval-gated/export events, export filtered audit CSV, then open `/support` and create a synthetic support ticket using the modal dialog.
- **T-AD-03 (Compliance Policy Governance):** Open `/compliance`, inspect quiet hours and frequency caps, verify the honest `"Carrier CNAM not connected"` notice, and export the JSON compliance policy snapshot.

### 2.5 Business Owner Workflow (`owner`)
- **T-OW-01 (MFA / Account Security & Shortcut Controls):** Sign in as Owner, open the User Account Menu to launch the `Account security (MFA)` dialog (or inspect `/settings` -> `Account Security`), toggle the `/` search shortcut preference, and confirm clear guidance when MFA setup is enforced.
- **T-OW-02 (Automotive Finance Loan Product Management):** Open `/loan-products`, inspect an existing product's eligibility rules, document checklist, workflow stages, and revision history, then create and activate a synthetic loan product (`QA-EV-2026`).
- **T-OW-03 (Executive Command Center & Theme Comfort):** Inspect `/dashboard` KPIs (confirming `Open Pipeline` Snapshot vs `Won Value (Est.)` period distinction and honest metric disclosures), toggle Light and Dark themes, and test Sidebar compact mode persistence.

---

## 3. Standardized Moderator Script

1. **Welcome & Informed Consent (3 min):**
   > *"Thank you for joining today. We are evaluating DialPulse Client CRM to find places where the interface is confusing, slow, or unclear. We are testing the software, not you — there are no wrong answers. All records in this environment are synthetic test data. May we record your screen and audio for internal product improvement?"*
2. **Think-Aloud Instruction (2 min):**
   > *"As you work through each task, please share what you expect to happen before you click, what stands out, and anything that feels unclear or misleading — especially around status badges, errors, or integration labels."*
3. **Warm-Up Context (3 min):**
   > *"Briefly describe your daily role and the top three tasks you perform most often in a CRM."*
4. **Task Execution (25–30 min):**
   - Present one scenario card at a time matching the participant's role.
   - Do **not** lead or hint unless the participant is stuck for `> 90 seconds` (if assisted, mark task as `Completed with Assistance`, never `Unassisted Success`).
   - Record start time, end time, clicks/backtracks, errors, and verbatim quotes.
5. **Debrief & SUS Survey (10 min):**
   - Administer the 10-item System Usability Scale (Section 6) immediately after tasks.
   - Ask structured debrief questions (Section 7).
   - Thank participant and stop recording.

---

## 4. Task Completion Criteria

| Outcome Code | Definition |
|---|---|
| `S` — **Unassisted Success** | Participant completes the task end-to-end with zero moderator hints and verifies the expected result. |
| `A` — **Completed with Assistance** | Participant completes the task after receiving a neutral moderator prompt or hint (`> 90s` stall or explicit request for help). |
| `F` — **Failure / Abandoned** | Participant cannot complete the task, reaches the wrong outcome believing it succeeded, or abandons the task. |
| `N/A` — **Not Applicable** | Task excluded because it is outside the participant's RBAC role. |

**Provisional Acceptance Targets (Unvalidated — To Be Confirmed Post-Research):**
- Unassisted completion rate `>= 85%` across core role tasks.
- Zero `Critical (S1)` task-blocking usability defects remaining unresolved.
- Mean System Usability Scale (SUS) score `>= 72` (above industry benchmark `68`).

---

## 5. Task Timing & Error Recording Sheets (Blank Templates — Pending Execution)

### 5.1 Task Timing Sheet

| Participant ID | Role | Device / Viewport | Theme | Task ID | Start (mm:ss) | End (mm:ss) | Elapsed (s) | Outcome (`S`/`A`/`F`) | Assistance Given? |
|---|---|---|---|---|---|---|---:|---|---|
| *(Pending)* | | | | | | | | | |

### 5.2 Error & Friction Recording Sheet

| Error ID | Participant ID | Task ID | Route / Component | Error Type (`Navigation` / `Labeling` / `Validation` / `RBAC` / `A11y` / `Trust`) | Severity (`S1`–`S4`) | Observed Behavior & Verbatim Quote |
|---|---|---|---|---|---|---|
| *(Pending)* | | | | | | |

---

## 6. System Usability Scale (SUS) Questionnaire

Administer on a 1 (`Strongly Disagree`) to 5 (`Strongly Agree`) Likert scale after task completion. Scoring formula: sum `(score - 1)` for odd items (1, 3, 5, 7, 9) plus `(5 - score)` for even items (2, 4, 6, 8, 10), then multiply total by `2.5` (range `0–100`).

1. I think that I would like to use this CRM frequently. `[ 1 | 2 | 3 | 4 | 5 ]`
2. I found the CRM unnecessarily complex. `[ 1 | 2 | 3 | 4 | 5 ]`
3. I thought the CRM was easy to use. `[ 1 | 2 | 3 | 4 | 5 ]`
4. I think that I would need the support of a technical person to be able to use this CRM. `[ 1 | 2 | 3 | 4 | 5 ]`
5. I found the various functions in this CRM were well integrated. `[ 1 | 2 | 3 | 4 | 5 ]`
6. I thought there was too much inconsistency in this CRM. `[ 1 | 2 | 3 | 4 | 5 ]`
7. I would imagine that most people would learn to use this CRM very quickly. `[ 1 | 2 | 3 | 4 | 5 ]`
8. I found the CRM very cumbersome to use. `[ 1 | 2 | 3 | 4 | 5 ]`
9. I felt very confident using the CRM. `[ 1 | 2 | 3 | 4 | 5 ]`
10. I needed to learn a lot of things before I could get going with this CRM. `[ 1 | 2 | 3 | 4 | 5 ]`

**Recorded Mean SUS Score:** `PENDING — No live sessions conducted yet`

---

## 7. Participant Feedback Form

- **Participant ID / Role / Session Date:** `____________________`
- **Q1. Clarity & Trust:** Did every status badge (Simulated Audio, Carrier CNAM Not Connected, Queue status, RBAC restrictions) make sense and feel trustworthy? `[ Yes / Partially / No ]` — Notes: `____________________`
- **Q2. Top Friction Point:** What single screen or action slowed you down the most? `____________________`
- **Q3. Most Helpful Feature:** What worked smoothly or saved you time? `____________________`
- **Q4. Mobile / Keyboard Comfort:** Rate comfort on your assigned device/input method (`1–5`): `[ 1 | 2 | 3 | 4 | 5 ]`
- **Q5. Automotive Finance Workflow (`DP-CRM-002-A`):** Is the Loan Products structure clear for quoting eligibility, tenure, LTV, and required documents? `____________________`

---

## 8. Research Synthesis & Severity Classification Templates

### 8.1 Findings Severity Classification
- **`S1` — Critical (Release Blocker):** Prevents task completion, causes data loss, creates compliance/RBAC confusion, or misleads users into thinking an unconfigured external action succeeded.
- **`S2` — Major (High Priority):** Causes significant delay, repeated errors, or requires moderator assistance to recover.
- **`S3` — Moderate (Scheduled Fix):** Causes minor hesitation or visual friction, but participant recovers independently.
- **`S4` — Minor / Cosmetic:** Polish opportunity or copy preference with negligible workflow impact.

### 8.2 Research Synthesis Summary Template (Populate After Sessions)

| Metric | Target | Observed Result | Status |
|---|---|---|---|
| Total Real Participants Completed | `>= 8` across 5 roles | `0 (Pending)` | Pending |
| Unassisted Task Completion Rate | `>= 85%` | `Pending` | Pending |
| Mean SUS Score | `>= 72` | `Pending` | Pending |
| Open `S1` Critical Usability Defects | `0` | `Pending` | Pending |
| Open `S2` Major Usability Defects | Triaged with owner & target date | `Pending` | Pending |

### 8.3 Product Improvement Recommendations Template

| Rec ID | Linked Findings | Severity | Affected Module / Route | Proposed UX / Product Change | Owner | Target Milestone | Disposition |
|---|---|---|---|---|---|---|---|
| *(Pending real research)* | | | | | | | |

---

## 9. Research Acceptance Sign-Off (`UX-REQ-028`)

| Role | Name | Date | Decision | Evidence Link |
|---|---|---|---|---|
| UX Research Lead / Moderator | *(Pending)* | *(Pending)* | `PENDING` | *(Session recordings & synthesis folder)* |
| Product Owner | *(Pending)* | *(Pending)* | `PENDING` | *(Reviewed recommendations & SUS summary)* |
