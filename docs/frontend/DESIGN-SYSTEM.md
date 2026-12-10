# DialPulse Client CRM — Material Design 3 Design System (DP-UX-003)

## 1. Visual Identity Preservation
DialPulse Client CRM uses a clean, enterprise **Material Design 3** visual language anchored in high-clarity telemetry and dense operational workflows:
- **Brand Primary:** `#00695C` (Deep Emerald Teal) in light mode; `#80D5C4` (Luminous Mint Teal) in dark mode.
- **Typography Stack:**
  - **Headings (`--font-heading`):** `Plus Jakarta Sans`, sans-serif (confident geometric hierarchy).
  - **Body & UI (`--font-body`):** `Roboto`, sans-serif (high legibility at 12px–14px enterprise table densities).
  - **Data & Telephony (`--font-mono`):** `JetBrains Mono`, monospace with `tabular-nums` for phone numbers, loan APRs, timers, and audit IDs.
- **Surface Philosophy:** Crisp neutral surfaces (`#F8FAF9` canvas / `#FFFFFF` cards in light mode; `#111514` canvas / `#161A19` cards in dark mode) with subtle hairline borders (`#E2E8F0` / `#334155`) instead of heavy drop shadows.

---

## 2. Core Principles
1. **Truthful States Over Decoration:** Badges, dots, and indicators represent real backend or database state only. Decorative pulsing indicators on static content are prohibited.
2. **WCAG 2.2 AA By Default:** Every semantic foreground/background pair is mathematically verified at `>= 4.5:1` for normal text and `>= 3.0:1` for UI outlines and focus rings across both light and dark modes.
3. **Dense Yet Touchable:** Data-heavy tables remain scannable on desktop while enforcing `>= 44px` hit areas on mobile controls, dialog close buttons, and primary navigation targets.
4. **Consistent Shape Hierarchy:**
   - Full pill (`rounded-full`): Primary CTAs, active sidebar rail items, search inputs, status chips.
   - Medium-large (`rounded-2xl` / `16px`): Cards, panels, alert banners.
   - Extra-large (`rounded-[28px]`): Modal dialogs (`Dialog.tsx`, `CallConsoleModal.tsx`).
5. **Respect User Motion Preferences:** All spin, pulse, and entrance animations use `motion-safe:` or are disabled under `@media (prefers-reduced-motion: reduce)`.

---

## 3. Elevation & Z-Index Scale
Defined as tokens in `src/index.css`:
- `--z-base: 0` — Primary page flow.
- `--z-sticky: 20` — Sticky table headers and inner toolbars.
- `--z-header: 30` — Persistent `TopBar` and `BottomNavBar`.
- `--z-drawer: 40` — Mobile navigation backdrop and slide-over drawer (`z-40`/`z-50`).
- `--z-modal: 50` — `Dialog`, `BottomSheet`, `AddLeadModal`, `CallConsoleModal`.
- `--z-toast: 60` — Transient feedback banners and security overlays.
