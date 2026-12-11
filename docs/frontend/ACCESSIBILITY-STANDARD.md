# DialPulse Client CRM — WCAG 2.2 AA Accessibility Standard (`DP-UX-001`–`DP-UX-013`)

## 1. Target Conformance & Honesty Policy
DialPulse Client CRM targets **WCAG 2.2 Level AA** across all core workflows in Light and Dark modes.

- **Automated Verification Achieved (`DP-UX-013`):** Real headless Chromium `axe-core` auditing (`tests/browser-ux-acceptance.test.ts`) executed **`31` distinct rendered DOM scans** across Login, all 13 authenticated tenant routes (Light & Dark), open dialogs (`AddLeadModal`, `CallConsoleModal`, `SupportCreateTicket`), and Mobile Navigation Drawer (`390x844`):
  - **Unique WCAG 2.2 AA rules passing:** `36`
  - **Total rule pass instances across 31 scans:** `837`
  - **Violations:** `0` critical, `0` serious, `0` moderate, `0` minor (including `DP-UX-013` remediation of 2 serious empty-state contrast violations in `SupportView.tsx` and accessible menu semantics on `#btn-more-actions` in `LeadsListView.tsx`)
  - **Incomplete (needs human manual review):** `24` instances across `3` unique rules (`aria-prohibited-attr`, `aria-valid-attr-value`, `color-contrast`)
  - **Inapplicable rule instances:** `1,147`
- **Automated Limits:** Automated scanning verifies only a subset of WCAG 2.2 AA requirements and explicitly flags `24` `incomplete` items requiring human inspection. **Full WCAG 2.2 AA conformance cannot be claimed until the executable 13-category manual test matrix in `docs/frontend/MANUAL-QA-CHECKLIST.md` (`UX-REQ-034`) is completed and signed off by human reviewers.**

---

## 2. Implemented WCAG 2.2 AA Controls

### Perceivable
- **1.4.3 Contrast (Minimum) & 1.4.11 Non-text Contrast:** All light and dark semantic text tokens meet `>= 4.5:1` and outline tokens meet `>= 3.0:1` (verified mathematically in `tests/frontend-ux-hardening.test.ts` #5–#6 and across 31 rendered DOM scans). Avatar palettes (`src/utils/avatarColors.ts`), badges, empty states (`SupportView.tsx`), secondary dark-mode text, and login brand typography were hardened to eliminate all automated contrast violations.
- **1.4.1 Use of Color:** Status badges, compliance caps, error messages, and active navigation states pair color with explicit text labels, icons, or structural indicators.
- **1.3.1 Info & Relationships:** Semantic landmarks (`<header>`, `<aside>`, `<nav>`, `<main id="main-content">`), `<button>` controls for interactive rows and sortable table columns (`aria-sort`), `<label htmlFor>`/`aria-label`/`aria-describedby` bindings on all form inputs (`TrustComplianceView`, `SettingsView`, `DashboardView`, `CallConsoleModal`, `AddLeadModal`, `SupportView`, `LeadsListView`), `role="menu"`/`aria-expanded` on `#btn-more-actions`, and `role="tablist"`/`role="tab"`/`aria-selected` on `SettingsView`.

### Operable
- **2.1.1 Keyboard & 2.1.2 No Keyboard Trap:** `useModalFocusTrap` manages stacked modals (`activeModalStack`), traps `Tab`/`Shift+Tab`, dismisses only the topmost layer on `Escape`, and restores trigger focus on close. `MaterialDropdown` supports `ArrowDown`, `ArrowUp`, `Home`, `End`, `Enter`, `Space`, and `Escape`. Global `/` shortcut focuses TopBar search.
- **2.4.1 Bypass Blocks & 2.4.2 Page Titled:** `.skip-to-main` link jumps to `<main id="main-content" tabIndex={-1}>`; `document.title` updates on every route transition.
- **2.4.11 Focus Not Obscured (Minimum):** `:focus-visible` applies `scroll-margin-top: 5rem; scroll-margin-bottom: 5rem;`.
- **2.5.3 Label in Name:** `#btn-user-role-dropdown` and Sidebar collapse toggle preserve visible text cleanly (`0` `label-content-name-mismatch` findings).
- **2.5.7 Dragging Movements & 2.5.8 Target Size (Minimum):** Kanban `LeadCard` exposes a visible keyboard stage dropdown on desktop and mobile; interactive mobile/toolbar/modal targets enforce `>= 44px` hit areas.

### Understandable & Robust
- **3.3.1 Error Identification & 4.1.3 Status Messages:** Auth, form, and compliance errors (including `CallConsoleModal` quiet-hours HTTP 403 rejections) use `role="alert" aria-live="assertive"`; route changes and non-blocking updates use `role="status" aria-live="polite"`.
- **4.1.2 Name, Role, Value & 2.3.3 Animation:** Unique `useId()` IDs prevent duplicate DOM IDs; `CallConsoleModal` Mute/Hold toggles expose `aria-pressed`; `@media (prefers-reduced-motion: reduce)` and `motion-safe:`/`motion-reduce:` honor OS reduced-motion preferences.

---

## 3. Executable Manual Assistive Technology QA (`UX-REQ-034`)

To avoid duplication, the complete **13-category executable manual accessibility test matrix** — covering Windows NVDA, Apple VoiceOver (macOS & iOS), Android TalkBack, keyboard-only navigation, 200% zoom, 320px reflow, WCAG 1.4.12 text spacing, focus visibility, dialog focus containment, screen reader announcements, accessible authentication/MFA, charts & data tables, and mobile navigation (with Test Case ID, WCAG criterion, preconditions, execution steps, expected result, actual result, pass/fail, evidence reference, and reviewer sign-off fields) — is maintained in **`docs/frontend/MANUAL-QA-CHECKLIST.md`**.
