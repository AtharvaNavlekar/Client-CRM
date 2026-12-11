# DialPulse Client CRM — Release Governance & Sign-Off Record (`DP-UX`)

- **Release Candidate Baseline Commit (CI Verified):** `4decb15117142b3786d6a936fc2b2979bc0a6a33`
- **Pending Follow-Up Commit (DP-UX-013 Consistency Fixes & Governance Docs):** *(Insert pushed SHA once synchronized to GitHub)*
- **CI Evidence (Baseline Commit):** CI Run [`48620066168`](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48620066168) (`success`) · SAST Run [`48620066258`](https://github.com/AtharvaNavlekar/Client-CRM/actions/runs/48620066258) (`success`)
- **Current Release Decision:** **`HOLD — PENDING MANDATORY EXTERNAL GATES & STAKEHOLDER SIGN-OFF`**

---

## 1. Mandatory Release Gate Checklist

| Gate ID | Release Gate | Status | Evidence Reference |
|---|---|---|---|
| `RG-01` | Frozen Bun `1.4.5` lockfile (`bun install --frozen-lockfile`) & `bun audit --audit-level=high` (`0` high/critical) | **PASSED** (Local + CI `48620066168`) | `ACCEPTANCE-EVIDENCE.md` |
| `RG-02` | TypeScript strict typecheck (`npm run lint`) & zero-warning production build (`npm run build`) | **PASSED** (Local `DP-UX-013` + CI `48620066168`) | `PERFORMANCE-BASELINE.md` |
| `RG-03` | `DP-SEC-001` security harness (`39/39`), `DP-CRM-002-A` loan products (`16/16`), `DP-HOTFIX-001` preview compatibility | **PASSED** (Local `DP-UX-013` + CI `48620066168`) | `ACCEPTANCE-EVIDENCE.md` |
| `RG-04` | External PostgreSQL 16 (all 18 canonical suites), Redis 7 / BullMQ (`R01–R19` + fail-closed `R20`), CodeQL SAST & OWASP ZAP passive scan | **PASSED on `4decb15117` — Re-run Required on Pushed `DP-UX-013` Commit** | CI `48620066168`, SAST `48620066258` |
| `RG-05` | Real Chromium E2E (`18/18`), rendered DOM `axe-core` (`31` scans, `36` unique rules, `837` pass instances, `0` violations), 10-viewport Light/Dark reflow (`0` overflow) | **PASSED** (Local `DP-UX-013`) | `tests/browser-ux-acceptance.test.ts` |
| `RG-06` | `UX-REQ-034` — Human Manual Assistive Technology QA (NVDA, VoiceOver, TalkBack, keyboard-only, 200% zoom, 320px reflow, WCAG 1.4.12 text spacing + 24 `incomplete` items) | **PENDING HUMAN EXECUTION** | `MANUAL-QA-CHECKLIST.md` |
| `RG-07` | `UX-REQ-028` — Moderated Real-User Usability Research (`>= 8` participants across 5 roles) & Business UAT | **PENDING HUMAN EXECUTION** | `USER-RESEARCH.md`, `USER-ACCEPTANCE-TESTING.md` |
| `RG-08` | `UX-REQ-035` — Product Owner Written Decision on External Carrier SIP/CNAM & Meta WhatsApp Cloud API Scope Exclusion | **PENDING PO APPROVAL** | `SCOPE-EXCLUSION-RECORD.md` |

---

## 2. Formal Stakeholder Approvals (All Pending — Do Not Pre-Sign)

| Role | Scope of Sign-Off | Reviewer Name | Decision | Date | Evidence / Ticket Ref |
|---|---|---|---|---|---|
| **Engineering Lead** | Code quality, `DP-UX-013` CI run green on final SHA, rollback readiness | *(Pending)* | `PENDING` | *(YYYY-MM-DD)* | *(Final CI Run ID)* |
| **Security Lead** | `DP-SEC-001`, CodeQL SARIF gate, OWASP ZAP triage disposition, CSV export RBAC/formula safety | *(Pending)* | `PENDING` | *(YYYY-MM-DD)* | *(Final SAST + ZAP Ref)* |
| **QA & Accessibility Lead** | Completion of all 13 categories in `MANUAL-QA-CHECKLIST.md` (`UX-REQ-034`) with `0` open `S1` defects | *(Pending)* | `PENDING` | *(YYYY-MM-DD)* | *(Manual QA Evidence Pack)* |
| **UX Research / UAT Lead** | Completion of moderated sessions (`UX-REQ-028`) & business UAT (`USER-ACCEPTANCE-TESTING.md`) | *(Pending)* | `PENDING` | *(YYYY-MM-DD)* | *(SUS & Synthesis Report)* |
| **Product Owner** | Business acceptance of `34` frontend requirements & formal decision on `UX-REQ-035` exclusion | *(Pending)* | `PENDING` | *(YYYY-MM-DD)* | `SCOPE-EXCLUSION-RECORD.md` |
| **Release Manager** | Final go/no-go production deployment authorization (only after `RG-01`–`RG-08` pass) | *(Pending)* | `PENDING` | *(YYYY-MM-DD)* | *(Release Ticket ID)* |

---

## 3. Release Governance Rules
- Production deployment is **prohibited** while any of `RG-04` (final commit CI), `RG-06`, `RG-07`, or `RG-08` remains `PENDING`.
- No automated check may be used to override a failed human accessibility, usability, or security review.
- Any post-approval hotfix touching authentication, RBAC, compliance, exports, or UI focus management requires re-execution of `npm run lint`, `npm run build`, `npm run test:browser:ux`, `npm run test:security`, and remote CI before release.
