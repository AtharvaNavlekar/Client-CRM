# DialPulse Client CRM — UI/UX Design System & Accessibility Architecture

## 1. Design Philosophy & Visual Tokens
DialPulse Client CRM uses a Material Design 3-aligned semantic token architecture (`src/index.css`) engineered for enterprise financial and sales operations:
- **Primary Brand Accent**: Deep Teal (`#00695C` light / `#80D5C4` dark) verified at `>= 4.5:1` WCAG 2.2 AA text contrast and `>= 3.0:1` UI outline contrast across both Light and Dark themes.
- **Typography**: Clean geometric sans (`Plus Jakarta Sans` / system sans) with `tabular-nums` on every financial KPI, metric badge, audit table, and timestamp.
- **Terminology Discipline**: Technical role/permission codes (`tl_head`, `MANAGE_POLICY`, `ALL_TEAMS`, `SELF`) are translated into plain business language in the UI (`Manager`, `Configure workspace policies`, `Managed Teams`, `Own Records`).

## 2. Global Compact Density System (`DPC-UXR-018`)
- Supports three non-sensitive user display preferences (`compact`, `comfortable`, `spacious`) controlled via CSS custom properties (`data-density` on `<html>`), defaulting to **Compact** on desktop viewports so 100% browser zoom delivers crisp, high-density operational visibility.
- Mobile touch targets remain `>= 40px–44px` across all density modes.

## 3. Scrollbar-Free Animated Sidebar (`DPC-UXR-019`)
- Collapsible desktop sidebar (`228px` expanded / `58px` collapsed) with smooth staggered Framer Motion label transitions (`prefers-reduced-motion` honored).
- Verified scrollbar-free (`scrollHeight <= clientHeight`, `overflow: hidden`) across all 9 canonical roles (1 to 8 primary items max).
- Bottom profile trigger opens an accessible portal `AccountMenuPanel` (Account Security, Help & Support when authorized, keyboard shortcut toggle, Sign Out).

## 4. Accessibility Standards (WCAG 2.2 AA)
- **Verified Automated Scans**: 31 distinct rendered DOM `axe-core` scans across all 13 authenticated routes (Light & Dark), modals, and mobile drawer/bottom nav achieved **0 violations** (`critical=0, serious=0, moderate=0, minor=0`, 858 passing rule instances).
- **Keyboard & Focus Hardening**:
  - Skip-to-main link (`href="#main-content"`), `<main id="main-content">`, `aria-live="polite"` route announcements.
  - Nested modal focus trap (`useModalFocusTrap`) with body scroll-lock ref counting and Escape handling.
  - WCAG 2.1.4 configurable `/` global search shortcut toggle persisted in user preferences.
  - Desktop keyboard stage progression on Pipeline Kanban cards without requiring drag-and-drop.
  - Verified 10-viewport responsive reflow (`320px` through `2560px`) with zero unintended horizontal overflow.
- **Pending External Sign-Off**: Automated axe-core checks cannot replace live screen-reader (NVDA/JAWS/VoiceOver) walkthroughs and moderated usability sessions with end users; those remain externally pending.
