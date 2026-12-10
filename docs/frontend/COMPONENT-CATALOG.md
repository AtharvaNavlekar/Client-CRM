# DialPulse Client CRM — Component Catalog (DP-UX-003)

## 1. Core UI Primitives (`src/components/ui/`)
| Component | Path | Key Accessibility & Design System Guarantees |
|---|---|---|
| `Button` | `src/components/ui/Button.tsx` | Material 3 variants (`primary`, `secondary`, `tonal`, `ghost`, `danger`), focus-visible ring, disabled state, left/right icons. |
| `Dialog` | `src/components/ui/Dialog.tsx` | Integrates `useModalFocusTrap(isOpen, onClose, initialFocusSelector)`, unique `useId()` `aria-labelledby` / `aria-describedby`, `tabIndex={-1}`, 44px close button, backdrop dismiss. |
| `Input` | `src/components/ui/Input.tsx` | Linked `<label>`, `aria-invalid`, `aria-describedby`, `role="alert"` error text, WCAG AA border & placeholder colors, `aria-hidden="true"` decorative icons. |
| `Select` | `src/components/ui/Select.tsx` | Linked `<label>`, `aria-invalid`, `aria-describedby`, `role="alert"` error text, WCAG AA contrast. |
| `SearchInput` | `src/components/ui/SearchInput.tsx` | Unique `useId()` fallback, guaranteed `aria-label`, clear button with 44px touch target, visual `/` shortcut hint. |
| `LoadingState` | `src/components/ui/LoadingState.tsx` | `role="status"`, `aria-live="polite"`, `motion-reduce:animate-none`, plain-language default (`"Loading data..."`). |
| `ErrorState` | `src/components/ui/ErrorState.tsx` | `role="alert"`, `aria-live="assertive"`, plain-language recovery copy + retry callback. |
| `Badge` / `StatusBadge` | `src/components/ui/Badge.tsx` | Semantic tone mapping (`primary`, `success`, `warning`, `error`, `info`, `neutral`) synced to M3 tokens. |
| `Card`, `StatCard`, `PageHeader`, `EmptyState` | `src/components/ui/*` | Consistent spacing, typography hierarchy, and empty-state CTAs. |

---

## 2. Shared Interactive Patterns (`src/components/common/`)
| Component | Path | Key Capabilities |
|---|---|---|
| `MaterialDropdown` | `src/components/common/MaterialDropdown.tsx` | Keyboard-navigable listbox (`ArrowUp`, `ArrowDown`, `Home`, `End`, `Enter`, `Space`, `Escape`), `useId()` listbox/option IDs, `aria-controls`, `aria-activedescendant`, `aria-expanded`. |
| `BottomSheet` | `src/components/common/BottomSheet.tsx` | Mobile slide-up dialog with `useModalFocusTrap`, `role="dialog" aria-modal="true"`, unique `useId()` title, 44px close target, ref-counted body scroll lock. |
| `ImpersonationBanner` | `src/components/common/ImpersonationBanner.tsx` | High-contrast `#B45309` amber banner with `role="alert" aria-live="assertive"`, displaying target tenant/user and one-click session exit. |
| `SecurityDeterrenceComponents` | `src/components/common/SecurityDeterrenceComponents.tsx` | Preserved DP-SEC-001 lock overlay and automation warning banner. |

---

## 3. Navigation Shell (`src/components/layout/` & `src/utils/navigation.ts`)
- **`TopBar`:** Authenticated workspace badge, working `/` search shortcut, permission-gated `Quick Call`, `Import CSV`, `Add Lead`, theme toggle, and `role="menu"` user account popover.
- **`Sidebar`:** Desktop collapsible rail + mobile focus-trapped `role="dialog"` drawer; live counts for Leads, Callbacks Due, and Open Tickets; conditional `Platform Operations` section for platform staff; `aria-current="page"`.
- **`BottomNavBar`:** Mobile/tablet (`<1024px`) navigation bar with 5 unified actions (`Leads`, `Dashboard`, `Add`, `Calls`, `Messages`) and 44px touch targets.
