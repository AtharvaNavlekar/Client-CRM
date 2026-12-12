# DPC-UXR Blocked Screens & Verification Boundaries

This document truthfully records every screen, flow, or environment capability that is **not** blocked in automated Chromium testing vs. areas that remain intentionally blocked or require external services / human execution.

---

## 1. Previously Blocked / Broken Screens — Now Unblocked

| Screen / Flow | Historical Blocker | Resolution in DPC-UXR | Current State |
| :--- | :--- | :--- | :--- |
| TopBar Account Security Modal | Returned `null` when MFA unavailable (`UX-004`) | Renders truthful Session & Account Security overview or full TOTP enrollment UI | **Unblocked & Verified** |
| Settings -> Account Security Tab (`#tab-security`) | Rendered blank white card (`UX-004`) | Same unified `AccountSecurity` component with loading, error+retry, and policy overview | **Unblocked & Verified** |
| Compliance -> Caller Identity Logo Preview | Broken `<img>` asset (`/assets/...`, `UX-014`) | Safe URL check + inline `#00695C` DialPulse SVG monogram fallback | **Unblocked & Verified** |
| Pre-Auth Dark Mode (`/login`, SignUp, Forgot) | No pre-auth theme toggle (`UX-020`) | Added `#btn-auth-theme-toggle` + full Dark Mode surface styling | **Unblocked & Verified** |
| `AddLeadModal` Keyboard Escape | Failed immediate pristine dismissal / dirty protection (`UX-001`) | Added pristine `Escape` close + inline dirty confirmation banner | **Unblocked & Verified** |

---

## 2. Intentionally Scoped / Externally Dependent Screens (Non-Defects)

| Area | Reason for Boundary | Truthful UI Behavior | Owner |
| :--- | :--- | :--- | :--- |
| Live Carrier SIP / CNAM Attestation (`/compliance`, `/calls`) | Excluded under PO approval `DP-UX-EXC-001` (`UX-REQ-035`) | Displays `"Carrier CNAM not connected"` and CRM Call Logging Mode boundaries | DialPulse Integration Service |
| Live Meta WhatsApp Cloud API Delivery (`/whatsapp`) | Excluded under PO approval `DP-UX-EXC-001` (`UX-REQ-035`) | Displays `"CRM Queue Only"` status and records internal CRM queue entries | DialPulse Integration Service |
| TOTP Enrollment in Unconfigured Dev Preview | `MFA_ENCRYPTION_KEY` not set in ephemeral dev preview | Displays truthful `"Not enabled on this environment / role"` Session & Account Security summary instead of blank UI | Environment / Ops Config |
| Background Bulk Export/Import Job Execution (Local Container without Redis) | Local preview container does not run a live Redis daemon | Fails closed cleanly with HTTP `503 JOB_QUEUE_UNAVAILABLE`; live BullMQ queue execution verified in CI `redis-integration` job | Infrastructure / CI |
| Cross-Browser Firefox & WebKit Visual Runs | Only Chromium headless shell is installed in the AI Studio preview container | Chromium verified across Desktop + Mobile; Firefox/WebKit require CI or QA workstation run | QA Release Gate |
| Human Assistive Technology & Usability Sessions (`UX-REQ-028`, `UX-REQ-034`) | Cannot be simulated or fabricated by automation | Marked `Human verification pending` in all registers | Product & Accessibility QA |
