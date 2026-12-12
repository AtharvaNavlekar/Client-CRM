# DPC-UXR Enterprise Design System Specification

**Brand Anchor:** DialPulse Material Design 3 Enterprise Operations System  
**Primary Brand Color:** `#00695C` (preserved across all Light & Dark tokens)  
**Typography Stack:** `Plus Jakarta Sans` (headings/display), `Roboto` / `Inter` (UI body), `JetBrains Mono` (tabular metrics, IDs, audit payloads)

---

## 1. Semantic Surface, Text & Border Tokens (`src/index.css`)

| Semantic Token | Light Mode Value | Dark Mode Value | WCAG AA Verification |
| :--- | :--- | :--- | :--- |
| `--md-sys-color-background` | `#F7F9F8` | `#101513` | Calm neutral-sage canvas |
| `--md-sys-color-surface` | `#FFFFFF` | `#171D1B` | Elevated card & sheet surface |
| `--md-sys-color-surface-container` | `#F1F5F3` | `#202825` | Secondary container / toolbar surface |
| `--md-sys-color-on-surface` | `#18211F` | `#F1F5F3` | Primary text (`> 13:1` contrast) |
| `--md-sys-color-on-surface-variant` | `#52605C` | `#AFBBB7` | Secondary text (`>= 4.5:1` verified) |
| `--md-sys-color-outline` | `#6B7A75` | `#8A9994` | Interactive borders (`>= 3.0:1` verified) |
| `--md-sys-color-outline-variant` | `#D8E0DD` | `#34403C` | Hairline dividers & card strokes |
| `--md-sys-color-primary` | `#00695C` | `#7FD1C2` | Brand accent (`>= 4.5:1` on surface) |
| `--md-sys-color-primary-container` | `#E7F2EF` | `#143731` | Active navigation & tonal surfaces |

Automated token contrast ratios are continuously verified by `tests/frontend-ux-hardening.test.ts` (Checks 5 & 6) and live `axe-core` WCAG 2.2 AA scans (`0` contrast violations across Light & Dark).

---

## 2. Elevation, Density & Spatial Rules

- **Layout Rhythm:** `24px` outer desktop padding, `16px` mobile padding, `16px–20px` section gaps, `16px–20px` card border radius (`rounded-2xl`).
- **Tabular Numerals:** All currency (`₹`), durations, counts, and timestamps apply `tabular-nums` for vertical column alignment.
- **Zero-Pill Restraint:** Navigation items, status chips, and metrics avoid decorative pill clutter; chips carry clear semantic meaning (`success`, `warning`, `danger`, `info`, `neutral`).
- **Touch Target Minimums:** Interactive controls enforce `min-h-[44px] min-w-[44px]` on mobile (`<640px`) and `min-h-[40px]` on desktop.
- **Focus Visibility & Motion Safety:** Every interactive control and focusable scroll region renders a `2px` `#00695C` focus ring; `prefers-reduced-motion` is respected globally in `src/index.css`.
