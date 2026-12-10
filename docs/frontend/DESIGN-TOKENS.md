# DialPulse Client CRM — Design Tokens Specification (DP-UX-003)

Single source of truth: `src/index.css` (`@theme`, `:root`, and `.dark`).
All contrast ratios below are verified programmatically in `tests/frontend-ux-hardening.test.ts` (Tests #5 and #6).

---

## 1. Light Mode Semantic Tokens (`:root`)

| Token | Hex | Paired Surface | WCAG Ratio | Requirement |
|---|---|---|---|---|
| `--md-sys-color-primary` | `#00695C` | `#FFFFFF` (`surface`) | **6.47:1** | >= 4.5:1 AA |
| `--md-sys-color-on-primary` | `#FFFFFF` | `#00695C` (`primary`) | **6.47:1** | >= 4.5:1 AA |
| `--md-sys-color-on-primary-container` | `#00201B` | `#CCE8E1` (`primary-container`) | **12.83:1** | >= 4.5:1 AA |
| `--md-sys-color-on-surface` | `#0F172A` | `#FFFFFF` (`surface`) | **17.85:1** | >= 4.5:1 AA |
| `--md-sys-color-on-surface-variant` | `#475569` | `#FFFFFF` (`surface`) | **7.58:1** | >= 4.5:1 AA |
| `--md-sys-color-error` | `#BA1A1A` | `#FFFFFF` (`surface`) | **6.41:1** | >= 4.5:1 AA |
| `--md-sys-color-on-error-container` | `#410002` | `#FFDAD6` (`error-container`) | **13.52:1** | >= 4.5:1 AA |
| `--md-sys-color-success` | `#047857` | `#FFFFFF` (`surface`) | **5.48:1** | >= 4.5:1 AA |
| `--md-sys-color-on-success-container` | `#064E3B` | `#D1FAE5` (`success-container`) | **9.13:1** | >= 4.5:1 AA |
| `--md-sys-color-warning` | `#B45309` | `#FFFFFF` (`surface`) | **5.02:1** | >= 4.5:1 AA |
| `--md-sys-color-on-warning-container` | `#78350F` | `#FEF3C7` (`warning-container`) | **8.44:1** | >= 4.5:1 AA |
| `--md-sys-color-info` | `#0369A1` | `#FFFFFF` (`surface`) | **5.93:1** | >= 4.5:1 AA |
| `--md-sys-color-on-info-container` | `#0C4A6E` | `#E0F2FE` (`info-container`) | **8.39:1** | >= 4.5:1 AA |
| `--md-sys-color-outline` | `#64748B` | `#FFFFFF` (`surface`) | **4.76:1** | >= 3.0:1 UI |

---

## 2. Dark Mode Semantic Tokens (`.dark`)

| Token | Hex | Paired Surface | WCAG Ratio | Requirement |
|---|---|---|---|---|
| `--md-sys-color-primary` | `#80D5C4` | `#111514` (`surface`) | **11.12:1** | >= 4.5:1 AA |
| `--md-sys-color-on-primary` | `#003830` | `#80D5C4` (`primary`) | **8.55:1** | >= 4.5:1 AA |
| `--md-sys-color-on-primary-container` | `#A3F2E4` | `#004F46` (`primary-container`) | **7.73:1** | >= 4.5:1 AA |
| `--md-sys-color-on-surface` | `#F1F5F9` | `#111514` (`surface`) | **16.71:1** | >= 4.5:1 AA |
| `--md-sys-color-on-surface-variant` | `#94A3B8` | `#111514` (`surface`) | **7.32:1** | >= 4.5:1 AA |
| `--md-sys-color-error` | `#FFB4AB` | `#111514` (`surface`) | **10.74:1** | >= 4.5:1 AA |
| `--md-sys-color-on-error-container` | `#FFDAD6` | `#93000A` (`error-container`) | **6.65:1** | >= 4.5:1 AA |
| `--md-sys-color-success` | `#34D399` | `#111514` (`surface`) | **9.87:1** | >= 4.5:1 AA |
| `--md-sys-color-on-success-container` | `#A7F3D0` | `#064E3B` (`success-container`) | **8.49:1** | >= 4.5:1 AA |
| `--md-sys-color-warning` | `#FCD34D` | `#111514` (`surface`) | **13.15:1** | >= 4.5:1 AA |
| `--md-sys-color-on-warning-container` | `#FEF3C7` | `#451A03` (`warning-container`) | **13.38:1** | >= 4.5:1 AA |
| `--md-sys-color-info` | `#38BDF8` | `#111514` (`surface`) | **9.34:1** | >= 4.5:1 AA |
| `--md-sys-color-on-info-container` | `#E0F2FE` | `#082F49` (`info-container`) | **12.90:1** | >= 4.5:1 AA |
| `--md-sys-color-outline` | `#7E8FA6` | `#111514` (`surface`) | **5.74:1** | >= 3.0:1 UI |

---

## 3. Motion, Focus & Layout Tokens
- `--md-sys-motion-duration-fast: 150ms`
- `--md-sys-motion-duration-medium: 250ms`
- `--md-sys-focus-ring-width: 2px`
- `--md-sys-focus-ring-offset: 2px`
- `:focus-visible { scroll-margin-top: 5rem; scroll-margin-bottom: 5rem; }` (prevents sticky `TopBar` / `BottomNavBar` from obscuring focused controls under WCAG 2.4.11).
