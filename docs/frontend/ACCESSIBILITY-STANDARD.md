# DialPulse Client CRM — WCAG 2.2 AA Accessibility Standard (DP-UX-001 & DP-UX-012)

## 1. Target Conformance & Honesty Policy
DialPulse Client CRM targets **WCAG 2.2 Level AA** across all core workflows in Light and Dark modes.

- **Automated Verification Achieved (DP-UX-012):** Real headless Chromium `axe-core` scans across the Login view, all 13 authenticated tenant routes (Light & Dark), open modals (`AddLeadModal`, `CallConsoleModal`, `SupportCreateTicket`), and Mobile Navigation Drawer (`390x844`) recorded **`811` rule passes and `0` critical, `0` serious, `0` moderate, and `0` minor violations**, alongside mathematical CSS token contrast checks (`tests/frontend-ux-hardening.test.ts`) and 10-viewport reflow checks (`320px`–`2560px`).
- **Automated Limits:** Automated `axe-core` and Playwright checks typically catch only a subset of WCAG success criteria (~30–50%). **Full WCAG 2.2 AA conformance cannot be claimed until the human assistive-technology and manual accessibility procedures in Section 3 are executed and signed off (`UX-REQ-034`).**

---

## 2. Implemented WCAG 2.2 AA Controls

### Perceivable
- **1.4.3 Contrast (Minimum) & 1.4.11 Non-text Contrast:** All light and dark semantic text tokens meet `>= 4.5:1` and outline tokens meet `>= 3.0:1` (verified mathematically in `tests/frontend-ux-hardening.test.ts` and against rendered pixels/DOM in `tests/browser-ux-acceptance.test.ts`). Avatar palettes (`src/utils/avatarColors.ts`), badges, secondary text in dark mode, and login brand typography were hardened to eliminate all 60 rendered `axe-core` defects.
- **1.4.1 Use of Color:** Status badges, compliance caps, error messages, and active navigation states pair color with explicit text labels, icons, or structural indicators.
- **1.3.1 Info & Relationships:** Semantic landmarks (`<header>`, `<aside>`, `<nav>`, `<main id="main-content">`), `<button>` controls for interactive rows and sortable table columns (`aria-sort`), `<label htmlFor>`/`aria-label`/`aria-describedby` bindings on all form inputs (including `TrustComplianceView`, `SettingsView`, `DashboardView`, `CallConsoleModal`, `AddLeadModal`, and `LeadsListView` pagination), and `role="tablist"` / `role="tab"` / `aria-selected` on tabbed interfaces (`SettingsView`).

### Operable
- **2.1.1 Keyboard & 2.1.2 No Keyboard Trap:**
  - `useModalFocusTrap` manages stacked modals (`activeModalStack`), traps `Tab`/`Shift+Tab` inside open dialogs/drawers/sheets, dismisses only the topmost layer on `Escape`, and restores focus to the triggering element on close.
  - `MaterialDropdown` supports `ArrowDown`, `ArrowUp`, `Home`, `End`, `Enter`, `Space`, and `Escape`.
  - Global `/` shortcut focuses the TopBar search input when focus is outside form fields.
- **2.4.1 Bypass Blocks:** `.skip-to-main` skip link jumps directly to `<main id="main-content" tabIndex={-1}>`.
- **2.4.2 Page Titled:** `document.title` updates dynamically on every route change (`"<Page> · DialPulse Client CRM"`).
- **2.4.11 Focus Not Obscured (Minimum):** `:focus-visible` applies `scroll-margin-top: 5rem; scroll-margin-bottom: 5rem;` so sticky header/bottom bars do not cover focused elements.
- **2.5.3 Label in Name:** Accessible names on `#btn-user-role-dropdown` and the Sidebar collapse toggle preserve visible label text cleanly (`0` `label-content-name-mismatch` findings).
- **2.5.7 Dragging Movements:** Kanban `LeadCard` exposes a visible, keyboard-accessible stage dropdown (`Move <Lead> to stage`) on desktop and mobile — drag-and-drop is never the sole mechanism.
- **2.5.8 Target Size (Minimum):** Mobile controls, modal close buttons, navigation links, and toolbar icon buttons enforce `>= 44px` hit areas.

### Understandable & Robust
- **3.3.1 Error Identification & 4.1.3 Status Messages:** Form, authentication, and compliance errors (including `CallConsoleModal` quiet-hours HTTP 403 rejections) use `role="alert" aria-live="assertive"`; route changes and non-blocking updates use `role="status" aria-live="polite"`.
- **4.1.2 Name, Role, Value:** Unique `useId()` IDs prevent duplicate DOM ID collisions; `MaterialDropdown` exposes `aria-controls` and `aria-activedescendant`; `CallConsoleModal` Mute/Hold toggles expose `aria-pressed`; `LeadPreferencePortalModal` toggles checkboxes via native `<input onChange>` for Space key support.
- **2.3.3 Animation from Interactions:** `@media (prefers-reduced-motion: reduce)` and `motion-safe:` / `motion-reduce:` respect OS reduced-motion preferences.

---

## 3. Manual Assistive Technology & Accessibility QA Procedures (`UX-REQ-034`)

Before marking `UX-REQ-034` as Verified and signing off production release, a human QA engineer or accessibility specialist must execute and record pass/fail evidence for all 6 checklists below in both Light and Dark themes.

### 3.1 NVDA + Firefox / Chrome (Windows 11)
1. **Login & Landmarks:** Navigate to `/`. Press `Tab` once -> confirm `"Skip to main content"` is spoken and visible. Press `D` (landmark navigation) -> confirm `<main>` landmark is announced. Submit invalid credentials -> confirm inline `role="alert"` error is announced immediately without moving focus unexpectedly.
2. **Route & Title Announcements:** Sign in as Team Lead and switch between `/leads`, `/pipeline`, `/loan-products`, `/compliance`, and `/settings`. Confirm NVDA announces updated page title and `aria-live="polite"` route status.
3. **Dialogs & Focus Return:** Open **Add Lead** (`#btn-add-lead`), cycle `Tab` / `Shift+Tab` to confirm focus remains trapped, press `Escape`, and verify NVDA announces focus returning to `#btn-add-lead`. Repeat for **Call Console** (including Mute/Hold `pressed`/`not pressed` state) and **Support Create Ticket**.
4. **Tabs, Dropdowns & Tables:** On `/settings`, verify `role="tab"` announces selected state (`1 of 5`, etc.) and updates panels cleanly. On `/leads`, verify sortable column headers announce ascending/descending `aria-sort` and pagination buttons announce `"Previous page"`, `"Page N"`, `"Next page"`.

### 3.2 VoiceOver + Safari (macOS) & iOS Safari
1. **Rotor & Headings:** Open the VoiceOver Rotor (`VO+U`) on `/dashboard`, `/leads`, `/compliance`, and `/loan-products`. Verify logical heading hierarchy (`H1` -> `H2` -> `H3`), form controls all carry descriptive labels (zero unlabeled `"edit text"` or `"button"` announcements), and landmark names are clear.
2. **Account Menu & Sign Out:** Activate `#btn-user-role-dropdown` (`VO+Space`), verify popover dialog is announced, navigate to `Sign Out`, activate, and confirm clean return to login screen.
3. **iOS Touch & Mobile Drawer (`390x844`):** On iOS VoiceOver, swipe through the TopBar to confirm `#btn-open-sidebar` opens the mobile navigation drawer without overlap, swipe through `BottomNavBar` items (`Leads`, `Pipeline`, `Calls`, `Messages`, `More`), and verify every control has comfortable touch targets (`>= 44px`).

### 3.3 TalkBack + Chrome (Android)
1. **Explore-by-Touch & Linear Swipe:** Swipe sequentially through `/leads`, `/pipeline` (including Kanban stage `<select>` control without drag gestures), and `/messages` in Light and Dark mode.
2. **Modals & Bottom Sheets:** Open a lead detail view / `BottomSheet` and confirm TalkBack swipe focus stays confined to the active overlay and does not read obscured background content.

### 3.4 Keyboard-Only End-to-End CRM Flow (No Mouse / Trackpad)
1. Complete the entire workflow using only `Tab`, `Shift+Tab`, `Enter`, `Space`, `Arrow` keys, `/`, and `Escape`:
   - Sign in -> Skip link -> Press `/` to focus global search -> Filter leads -> Open Add Lead -> Submit new lead -> Switch to `/pipeline` -> Change lead stage via keyboard dropdown -> Open Call Console -> Toggle Mute/Hold -> Save or dismiss -> Open `/settings` -> Navigate all 5 tabs -> Open User menu -> Sign Out.
2. Verify visible `:focus-visible` outlines remain clearly visible and never hidden beneath sticky TopBar or BottomNavBar headers (WCAG 2.4.11).

### 3.5 200% Browser Zoom & 320px Reflow (WCAG 1.4.4 & 1.4.10)
1. Set desktop browser viewport to `1280x720` and zoom to **200%** (`Ctrl/Cmd + +`) across `/`, `/leads`, `/pipeline`, `/dashboard`, `/loan-products`, `/compliance`, and `/settings`.
2. Confirm zero clipped buttons, zero overlapping text labels, zero trapped modals whose Save/Cancel actions scroll off-screen unreachably, and zero unintended horizontal page scrollbars (excluding intentional inner data-table / Kanban horizontal scroll regions).

### 3.6 WCAG 1.4.12 Text Spacing Override
1. Apply the WCAG 1.4.12 bookmarklet/user stylesheet (`line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important;`, paragraph spacing `2em`) across `/`, `/leads`, `/pipeline`, `/loan-products`, and `/settings`.
2. Verify no text truncation hides essential labels, badges, validation messages, or button text, and no containers overlap neighboring interactive controls.
