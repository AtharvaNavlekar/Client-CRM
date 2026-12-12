# DPC-UXR Responsive Architecture Specification

DialPulse Client CRM is engineered for zero horizontal page overflow across 10 responsive breakpoints (verified from `320px` mobile to `1920px` desktop in `tests/dashboard-remediation.test.ts` UI6 and `tests/browser-ux-acceptance.test.ts`).

---

## 1. Breakpoint & Shell Behavior

| Viewport Tier | Breakpoint | Navigation Pattern | Scroll Architecture | Touch Targets |
| :--- | :--- | :--- | :--- | :--- |
| **Mobile** | `< 768px` (tested at `320px`, `360px`, `390x844`, `414px`) | Slide-over drawer + 5-item bottom navigation bar (`Leads`, `Dashboard`, `+`, `Calls`, `Messages`) | Single `#main-content` scroll for document views; internal list scroll for split panes | `>= 44x44px` on all TopBar & primary controls (`UX-010`) |
| **Tablet** | `768px – 1023px` (tested at `768px`, `834px`) | Collapsible sidebar drawer + responsive grid stacking (`grid-cols-1 sm:grid-cols-2`) | Single `#main-content` scroll | `>= 44px` on touch controls |
| **Laptop / Desktop** | `>= 1024px` (tested at `1024px`, `1280px`, `1440x900`, `1920px`) | Expanded left sidebar by default (`Compact sidebar` persisted in `localStorage`) | Single `#main-content` scroll (`overflow-y-auto`) eliminating nested dashboard scroll void (`UX-005`) | `>= 40x40px` desktop action controls |

---

## 2. Module-Specific Responsive Patterns

- **Leads Directory (`/leads`):** Mobile renders touch-friendly lead cards with one-tap `View`, `Call`, and `WhatsApp` actions plus a clean wrapped toolbar and bottom-sheet/drawer filter panel (`Filters` button passes WCAG 2.5.3). Desktop renders a high-density tabular view with Saved Views and progressive `#btn-toggle-desktop-filters` disclosure.
- **Sales Pipeline (`/pipeline`):** Mobile renders a dedicated horizontal stage-jump tab bar (`Filter pipeline stage on mobile`, `UX-009`) above snap-aligned columns and wraps search/filter controls cleanly. Desktop renders multi-column Kanban + Table toggle with keyboard stage selector (`Move {name} to stage`).
- **Settings (`/settings`):** Desktop (`lg:`) uses a `248px` sticky left sidebar grouping **Personal** vs **Workspace** items (`UX-011`). Mobile/tablet collapses the same `role="tablist"` into a horizontally scrollable, keyboard-focusable (`tabIndex={0}`) strip.
- **Tables & Horizontal Strips (`UX-003`):** Every horizontal table or tab strip across Dashboard, Leads, Lead Profile, Pipeline, Loan Products, Calls, WhatsApp, Compliance, Reports, Settings, Activity Logs, Bulk Import, and Platform Control Plane is keyboard-focusable (`tabIndex={0}`) with `role="region"` and visible focus rings.
