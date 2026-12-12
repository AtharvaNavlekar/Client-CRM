# DialPulse Client CRM — Executable Manual Accessibility QA Matrix (`UX-REQ-034`)

- **Requirement ID:** `UX-REQ-034`
- **Target Standard:** WCAG 2.2 Level AA (Light & Dark Themes)
- **Status:** `PENDING HUMAN EXECUTION` — Automated `axe-core` checks (`31` scans, `36` unique passing rules, `835` pass instances, `0` violations, `24` incomplete items needing human review) are complete after `DP-UX-015`, but **manual assistive technology verification has NOT been executed yet**.
- **Governance Rule:** Do **not** mark any test case `PASS` without genuine human execution on the listed screen reader, OS, browser, or viewport. Every row must record actual observations, evidence reference (screenshot/video/transcript ID), and reviewer name/date.

---

## 1. Test Environment Registration (Fill Before Execution)

| Platform / Assistive Tech | OS Version | Browser Version | AT Version | Reviewer Name | Execution Date |
|---|---|---|---|---|---|
| Windows + NVDA | *(Fill)* | *(Firefox / Chrome)* | *(NVDA version)* | *(Fill)* | *(YYYY-MM-DD)* |
| macOS + VoiceOver | *(Fill)* | *(Safari)* | *(macOS VoiceOver)* | *(Fill)* | *(YYYY-MM-DD)* |
| iOS + VoiceOver | *(Fill)* | *(iOS Safari)* | *(iOS VoiceOver)* | *(Fill)* | *(YYYY-MM-DD)* |
| Android + TalkBack | *(Fill)* | *(Chrome Android)* | *(TalkBack version)* | *(Fill)* | *(YYYY-MM-DD)* |
| Desktop Keyboard / Zoom / Spacing | *(Fill)* | *(Chrome / Firefox)* | *(N/A)* | *(Fill)* | *(YYYY-MM-DD)* |

---

## 2. Executable Manual Accessibility Test Matrix (13 Mandatory Categories)

### Category 1 — Windows NVDA

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-NVDA-01` |
| **Relevant WCAG Criterion** | 1.3.1 Info & Relationships, 2.4.1 Bypass Blocks, 4.1.2 Name, Role, Value, 4.1.3 Status Messages |
| **Preconditions** | Windows 10/11 with NVDA running in Firefox or Chrome; staging CRM at `/` (logged out) in Light mode. |
| **Execution Steps** | 1. Press `Tab` once from top of page to reach skip link (once logged in) and press `Enter`. 2. On login screen, submit invalid password and listen for announcement. 3. Sign in as Team Lead (`priya@telecrm.in` synthetic staging). 4. Press NVDA `D` key to cycle landmarks (`banner`, `navigation`, `main`). 5. Navigate from `/leads` -> `/loan-products` -> `/settings` via Sidebar and listen for route/title announcements. 6. Cycle all 5 tabs on `/settings`. |
| **Expected Result** | Skip link jumps focus to `#main-content`; invalid login error is announced immediately via `role="alert"`; landmarks are distinct and meaningful; route transitions announce updated page name via polite live region; `/settings` tabs announce role `"tab"` and selected state (`selected` / `not selected`). |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(NVDA speech log / video ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 2 — Apple VoiceOver (macOS & iOS)

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-VO-01` |
| **Relevant WCAG Criterion** | 1.3.1 Info & Relationships, 2.4.6 Headings & Labels, 2.5.3 Label in Name, 4.1.2 Name, Role, Value |
| **Preconditions** | macOS Safari with VoiceOver enabled (`Cmd+F5`) AND iOS Safari (`390x844` class device) with VoiceOver enabled; signed in as Team Lead or Owner. |
| **Execution Steps** | 1. On macOS, open VoiceOver Rotor (`VO+U`) on `/dashboard`, `/leads`, `/compliance`, and `/loan-products` and inspect Headings, Form Controls, and Landmarks lists. 2. Activate `#btn-user-role-dropdown` (`VO+Space`), navigate to `Sign Out`, and verify announcement matches visible label. 3. On iOS Safari, swipe through TopBar to `#btn-open-sidebar`, open mobile drawer, swipe through nav items, and close drawer. |
| **Expected Result** | Rotor shows logical heading order (`H1` -> `H2` -> `H3`) and zero unlabeled `"button"` or `"edit text"` entries; `#btn-user-role-dropdown` and `Sign Out` announce cleanly without label mismatch; iOS drawer opens without TopBar overlap and confines swipe cursor inside drawer while open. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(VoiceOver screen capture ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 3 — Android TalkBack

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-TB-01` |
| **Relevant WCAG Criterion** | 2.1.1 Keyboard/Touch Access, 2.5.7 Dragging Movements, 2.5.8 Target Size (Minimum), 4.1.2 Name, Role, Value |
| **Preconditions** | Android device with TalkBack enabled in Chrome; signed in as Team Lead; test both Light and Dark themes. |
| **Execution Steps** | 1. Use linear right-swipe through `/leads` cards and `BottomNavBar` (`Leads`, `Dashboard`, `Add`, `Calls`, `Messages`). 2. Open `/pipeline` and move a lead to a new stage using the visible stage dropdown (no drag gesture). 3. Open a Lead Profile or Mobile Filter `BottomSheet`, swipe across all controls, and dismiss. |
| **Expected Result** | Every bottom-nav tab and action button is easily targeted (`>= 44px` hit area) with clear spoken label (`"Messages"`, not `"Chat"`); Kanban stage dropdown works cleanly via TalkBack double-tap; `BottomSheet` traps TalkBack focus until dismissed and restores focus cleanly. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(Android screen recording ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 4 — Keyboard-Only Navigation (End-to-End Without Pointer)

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-KB-01` |
| **Relevant WCAG Criterion** | 2.1.1 Keyboard, 2.1.2 No Keyboard Trap, 2.4.3 Focus Order, 2.5.7 Dragging Movements |
| **Preconditions** | Desktop browser (`1280x900`); mouse/trackpad disconnected or untouched; signed in as Team Lead. |
| **Execution Steps** | 1. Tab to Skip link -> press `Enter`. 2. Press `/` -> verify `#topbar-search-input` focuses -> open User Account Menu (`#btn-user-account-menu`) -> disable `"/" Lead search shortcut` (`#btn-toggle-slash-shortcut`, WCAG 2.1.4) -> verify `/` no longer steals focus -> re-enable. 3. Toggle compact sidebar (`#btn-toggle-sidebar-compact`) and verify accessible tooltips/labels. 4. Tab to Add Lead -> open modal -> create synthetic lead via keyboard. 5. Navigate to `/pipeline` -> focus Kanban stage dropdown -> press `Enter`, `ArrowDown`, `Enter`. 6. Navigate to `/settings` -> move across all 6 tabs (including `Account Security`). 7. Open `#btn-user-account-menu` -> activate `Sign Out`. |
| **Expected Result** | Entire CRM workflow completes using only `Tab`, `Shift+Tab`, `Enter`, `Space`, `Arrow` keys, `/`, and `Escape`; tab order follows visual reading order; zero unintended keyboard traps. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(Keyboard walkthrough recording ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 5 — 200% Text & Browser Zoom

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-ZOOM-01` |
| **Relevant WCAG Criterion** | 1.4.4 Resize Text |
| **Preconditions** | Desktop browser at `1280x720`; zoom set to **200%** (`Ctrl/Cmd + +`) AND browser default font size increased to 200% in browser settings. |
| **Execution Steps** | 1. Inspect `/`, `/leads`, `/dashboard`, `/pipeline`, `/loan-products`, `/compliance`, `/support`, and `/settings` at 200% zoom in Light & Dark modes. 2. Open Add Lead modal and Support Create Ticket modal at 200% zoom and scroll to Submit/Cancel buttons. |
| **Expected Result** | Zero clipped or overlapping text/buttons; all modal headers, inputs, and Submit/Cancel footer buttons remain reachable via vertical scroll without horizontal loss of content or functionality. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(200% zoom screenshots ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 6 — 320px Reflow

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-REFLOW-01` |
| **Relevant WCAG Criterion** | 1.4.10 Reflow |
| **Preconditions** | Browser viewport set to `320px x 568px` (or `1280px` desktop zoomed to 400%); tested in Light & Dark themes. |
| **Execution Steps** | 1. Visit `/`, `/leads`, `/dashboard`, `/calls`, `/messages`, `/loan-products`, `/compliance`, and `/settings`. 2. Open TopBar mobile menu (`#btn-open-sidebar`) and Lead Filter sheet. 3. Inspect page-level horizontal scrolling vs intentional data-table/Kanban inner scroll containers. |
| **Expected Result** | Zero unintended document-level horizontal scrollbar; primary text, forms, and action buttons wrap cleanly inside `320px` width without overlapping `#btn-open-sidebar` or truncating critical labels. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(320px screenshots ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 7 — WCAG 1.4.12 Text Spacing Override

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-SPACE-01` |
| **Relevant WCAG Criterion** | 1.4.12 Text Spacing |
| **Preconditions** | Apply user stylesheet / bookmarklet forcing `line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important;` and paragraph bottom margin `2em !important`. |
| **Execution Steps** | 1. Inspect `/`, `/leads`, `/pipeline`, `/loan-products`, `/compliance`, `/settings`, and open `AddLeadModal` & `CallConsoleModal`. 2. Verify all buttons, badges, labels, error alerts, and table headers remain legible. |
| **Expected Result** | Zero loss of content or functionality; no clipped button labels, overlapping form fields, or unreadable truncated status badges. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(Text-spacing screenshots ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 8 — Focus Visibility & Focus Not Obscured

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-FOCUS-01` |
| **Relevant WCAG Criterion** | 2.4.7 Focus Visible, 2.4.11 Focus Not Obscured (Minimum), 1.4.11 Non-text Contrast |
| **Preconditions** | Desktop (`1280x900`) and Mobile (`390x844`) viewports in both Light and Dark themes. |
| **Execution Steps** | 1. Tab continuously down `/leads`, `/dashboard`, `/compliance`, and `/settings`, then `Shift+Tab` back up. 2. Observe every focused element near the sticky TopBar and mobile `BottomNavBar`. 3. Verify focus ring contrast against Light (`#F8FAF9` / `#FFFFFF`) and Dark (`#111514` / `#161A19`) backgrounds (also inspect the 24 `axe-core` `incomplete` contrast items on subtle gradients/overlays). |
| **Expected Result** | Every interactive control displays a clear, high-contrast `:focus-visible` indicator (`>= 3:1`); `scroll-margin-top`/`bottom` prevents sticky headers or bottom bars from covering the focused control. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(Focus screenshots / recording ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 9 — Dialog & Nested Modal Focus Containment

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-MODAL-01` |
| **Relevant WCAG Criterion** | 2.1.2 No Keyboard Trap, 2.4.3 Focus Order, 4.1.2 Name, Role, Value |
| **Preconditions** | Signed in as Team Lead / Owner on desktop (`1280x900`). |
| **Execution Steps** | 1. Open `AddLeadModal`, press `Tab` repeatedly past the last control, and `Shift+Tab` before the first control. Press `Escape`. 2. Repeat for `CallConsoleModal`, `SupportCreateTicket` (`Dialog`), `BulkImportModal`, and `LeadPreferencePortalModal`. 3. Where a stacked modal/confirmation opens over a parent drawer/profile, press `Escape` once and verify only the topmost dialog closes while body scroll remains locked until all dialogs close. |
| **Expected Result** | Focus cycles strictly inside each open dialog; `Escape` dismisses only the topmost layer; focus returns to the triggering button upon close; background scroll remains locked cleanly while any dialog is open. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(Modal focus test video ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 10 — Screen Reader Live Announcements & Error Alerts

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-SR-01` |
| **Relevant WCAG Criterion** | 3.3.1 Error Identification, 3.3.3 Error Suggestion, 4.1.3 Status Messages |
| **Preconditions** | NVDA or VoiceOver active; signed in as Team Lead. |
| **Execution Steps** | 1. Trigger a Call Console compliance rejection (e.g., quiet hours or DND lead) and listen for the inline `role="alert"` banner. 2. Trigger a form validation error on `AddLeadModal` or `LoanProductFormModal`. 3. Export compliance JSON snapshot on `/compliance` and listen for status feedback. 4. Switch routes via Sidebar and listen for polite route announcement. |
| **Expected Result** | Compliance/validation errors are announced assertively without disorienting focus jumps; non-blocking confirmations and route transitions are announced politely without interrupting ongoing speech. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(Screen reader speech transcript ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 11 — Accessible Authentication & MFA Flow

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-AUTH-01` |
| **Relevant WCAG Criterion** | 3.3.8 Accessible Authentication (Minimum), 1.3.5 Identify Input Purpose, 3.3.1 Error Identification |
| **Preconditions** | Logged out at `/` with password manager extension or clipboard copy/paste enabled; test Owner account with MFA setup/challenge enabled. |
| **Execution Steps** | 1. Verify email and password fields accept paste (`Ctrl/Cmd+V`) and browser/password-manager autofill (`autocomplete`). 2. Verify no cognitive-function puzzle (CAPTCHA/transcribed distortion) blocks login. 3. On Owner MFA challenge/setup, verify TOTP code input supports paste from an authenticator app and exposes clear label + error alert on invalid 6-digit code. 4. Confirm `Sign out` button is keyboard-reachable during `mfaSetupOnly`. |
| **Expected Result** | Paste and autofill work unrestricted on email, password, and MFA TOTP code; error messages clearly identify invalid credentials or expired/invalid MFA codes without exposing secrets. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(Auth/MFA walkthrough recording ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 12 — Charts & Data Tables Accessibility

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-DATA-01` |
| **Relevant WCAG Criterion** | 1.1.1 Non-text Content, 1.3.1 Info & Relationships, 1.4.1 Use of Color, 1.4.3 Contrast (Minimum) |
| **Preconditions** | Signed in as TL Head or Owner; NVDA or VoiceOver active; test Light and Dark themes. |
| **Execution Steps** | 1. On `/dashboard`, verify Pipeline Intelligence `Bars / Table` switcher + `sr-only` semantic stage table, Activity Trend `Chart / Table` toggle, Callback Schedule tabs, and Team Performance table with screen reader and in grayscale/high-contrast (`forced-colors`) mode. 2. On `/leads`, inspect table headers (`<th scope>` / sortable `<button>` + `aria-sort`), row selection checkboxes, and pagination buttons (`Previous page`, `Page N`, `Next page`). 3. On `/reports`, inspect Recharts visualizations and surrounding KPI summaries/tables without relying solely on hover tooltips or color. 4. On `/loan-products` and `/activity`, verify numeric columns, status badges, and CSV export notices do not rely on color alone. |
| **Expected Result** | Table headers, sort direction, and pagination controls are announced accurately; `/reports` metrics are understandable via text summaries/labels without relying solely on chart hover tooltips or color; all status indicators pair color with text/icon labels. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(Table & chart AT review ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

### Category 13 — Mobile Navigation & Responsive Touch Ergonomics

| Field | Detail |
|---|---|
| **Test Case ID** | `MQA-MOB-01` |
| **Relevant WCAG Criterion** | 1.3.4 Orientation, 2.4.5 Multiple Ways, 2.5.8 Target Size (Minimum), 4.1.2 Name, Role, Value |
| **Preconditions** | Real mobile device (iOS and Android, `360px–390px` width) in both Portrait and Landscape orientations, Light and Dark modes. |
| **Execution Steps** | 1. Tap `#btn-open-sidebar` in TopBar; verify mobile navigation drawer opens cleanly with backdrop and closes on backdrop tap or close button. 2. Navigate across all 5 `BottomNavBar` tabs and verify active tab state (`aria-current="page"`) and consistent `"Messages"` label. 3. Rotate device between Portrait and Landscape on `/leads`, `/pipeline`, `/messages`, and `/loan-products`. |
| **Expected Result** | Zero orientation lock; zero button overlap on TopBar; all mobile touch targets meet `>= 44px`; active navigation state is clear visually and programmatically in Portrait and Landscape. |
| **Actual Result** | *(Pending human execution)* |
| **Pass/Fail** | `[ ] PASS  [ ] FAIL  [ ] BLOCKED` |
| **Evidence Reference** | *(Mobile device test photos/video ID)* |
| **Reviewer Details** | Name: `__________` · Date: `__________` |

---

## 3. Manual Accessibility QA Sign-Off (`UX-REQ-034`)

- **Execution Status:** `PENDING (0 of 13 manual test cases executed by human QA)`
- **Automated `incomplete` Items Requiring Human Verification During Above Tests:** `24` instances across `3` unique `axe-core` rules (`aria-prohibited-attr`, `aria-valid-attr-value`, `color-contrast`) — verify during `MQA-FOCUS-01`, `MQA-DATA-01`, and `MQA-NVDA-01`.
- **Accessibility QA Reviewer:** `____________________` | **Date:** `__________` | **Overall Result:** `PENDING`
