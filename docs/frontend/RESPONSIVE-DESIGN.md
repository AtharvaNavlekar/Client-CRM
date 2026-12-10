# DialPulse Client CRM — Responsive Design Architecture (DP-UX-008)

## 1. Breakpoint Matrix
Aligned with Tailwind CSS v4 breakpoints and `src/utils/useBreakpoint.ts`:

| Breakpoint | Viewport Width | Navigation Chrome | Primary Layout Pattern |
|---|---|---|---|
| **Mobile (xs/sm)** | `320px – 639px` | TopBar (compact) + Slide-over Focus-Trapped Sidebar Drawer + Fixed `BottomNavBar` (5 items) | Single-column card lists (`LeadCardList`), mobile filter `BottomSheet`, `min-h-[44px]` touch targets, `env(safe-area-inset-bottom)` padding. |
| **Tablet (md)** | `640px – 1023px` | TopBar + Slide-over Sidebar Drawer + `BottomNavBar` | 2-column stat grids, scrollable wide tables with `min-w-[...]` inside `overflow-x-auto`, full dialog widths capped at `max-h-[92dvh]`. |
| **Small Desktop (lg)** | `1024px – 1279px` | Persistent Sidebar (auto-collapses to `w-20` icon rail on initial load for maximum canvas width) + TopBar (`Import CSV` visible) | Multi-column tables, horizontal Kanban columns, split Messages inbox. |
| **Wide Desktop (xl+)** | `>= 1280px` | Persistent Expanded Sidebar (`w-64`, user-collapsible) + Full TopBar (workspace pill + `Quick Call` + `Import CSV` + `Add Lead`) | 4-column KPI grids, full table density, spacious detail drawers. |

---

## 2. Mobile Ergonomics & Safe Reflow Rules
- **Dynamic Viewport Height:** Root shell uses `h-[100dvh]` rather than `100vh` to avoid iOS/Android mobile browser address-bar clipping.
- **No Horizontal Page Overflow:** Outer shell locks `overflow-hidden` with inner scrollable panes (`min-h-0 overflow-y-auto`), while dense data tables scroll horizontally inside contained `overflow-x-auto` cards.
- **Sticky Focus Protection:** `:focus-visible { scroll-margin-top: 5rem; scroll-margin-bottom: 5rem; }` guarantees keyboard-focused inputs are never hidden beneath the sticky `TopBar` or mobile `BottomNavBar`.
- **Touch Target Discipline:** Interactive controls in `TopBar`, `Sidebar`, `BottomNavBar`, `Dialog`, `BottomSheet`, `CallConsoleModal`, and mobile cards maintain `>= 44px` minimum height/width on mobile viewports.
