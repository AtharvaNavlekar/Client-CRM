# DPC-UXR Visual Regression & Before/After Verification Report

**Baseline Evidence:** `dialpulse-ui-audit/` (389 pre-fix PNG screenshots, 43 `axe-core` JSON logs)  
**Post-Fix Evidence:** `docs/frontend/redevelopment/screenshots/` (19 fresh Chromium captures on 2026-12-12)

---

## Visual Diff & Defect Closure Summary

| Area | Baseline Visual Defect | Post-Fix Visual Verification | Screenshot Artifact |
| :--- | :--- | :--- | :--- |
| **Pre-Auth Login (Light & Dark)** | Pre-auth locked to light theme; no theme switch (`UX-020`) | Crisp Dark sage-charcoal `#101513`/`#171D1B` card with `#btn-auth-theme-toggle` sun/moon toggle & WCAG AA contrast | `01-login-desktop-light.png`, `02-login-desktop-dark.png` |
| **Owner Dashboard Scroll** | Nested scroll container caused blank white void below fold (`UX-005`) | Continuous `#main-content` scroll (`scrollHeight=2199`, `scrolledTo=600`) revealing Pipeline Intelligence, Callbacks, and Team Performance cleanly | `03-dashboard-owner-desktop-light.png`, `04-dashboard-owner-scrolled-light.png` |
| **Owner Dashboard Dark Mode** | Generic slate contrast gaps (`UX-012`) | Harmonized `#101513` / `#171D1B` / `#00695C` / `#7FD1C2` hierarchy with `0` contrast violations | `14-dashboard-owner-desktop-dark.png` |
| **Account Security Modal & Settings Tab** | Blank white dialog / blank tab body (`UX-004`) | Renders complete `Session & Account Security` card (account, role, TOTP policy status, encrypted session transport) in both TopBar modal & Settings `#tab-security` | `06-account-security-modal-desktop-light.png`, `13-settings-security-desktop-light.png` |
| **Add Lead Modal** | `Escape` did not dismiss cleanly (`UX-001`) | Clean M3 modal with `Escape` / backdrop close + inline dirty confirmation banner | `05-add-lead-modal-desktop-light.png` |
| **Leads Directory (Desktop & Mobile)** | Cluttered filter row, missing `<h1>`, mobile WCAG 2.5.3 label mismatch (`UX-002`, `UX-006`, `UX-007`, `UX-017`) | Semantic `<h1>` ("Leads"), 5 Saved View tabs with live counts, progressive desktop `Filters` toggle, full-width mobile search toolbar above action buttons | `07-leads-desktop-light.png`, `15-leads-desktop-dark.png`, `16-leads-mobile-light.png` |
| **Sales Pipeline (Desktop & Mobile)** | Cluttered Kanban cards & missing mobile stage selector (`UX-008`, `UX-009`) | Scannable 5-data-point cards on desktop; 7-button mobile stage selector strip (`All`, `New`, `Contacted`, `Follow-up`, ...) and full-width wrapped search bar on `390x844` | `08-pipeline-desktop-light.png`, `17-pipeline-mobile-light.png` |
| **Compliance -> Caller Identity** | Broken caller logo `<img>` (`naturalWidth === 0`, `DP-UI-0375`, `UX-014`) | Crisp `#00695C` DialPulse waveform SVG brand mark with truthful `"Carrier CNAM not connected"` chip (`0` broken `<img>` elements) | `11-compliance-caller-id-desktop-light.png` |
| **Settings IA** | Flat 6-tab bar mixing personal & workspace config (`UX-011`) | Hierarchical `Personal` (`Account Security`, `Assignment & Theme`) vs `Workspace` (`Pipeline Stages`, `Custom Fields`, `Role Permissions`, `Audit Trail`) left sidebar on desktop | `13-settings-security-desktop-light.png` |
| **Calls, Reports, Loan Products & Telecaller Dashboard** | Missing `<h1>`, unfocusable tables, missing chart empty states (`UX-003`, `UX-013`, `UX-016`, `UX-017`) | Clean semantic `<h1>`, focusable tables, honest CRM logging boundaries, and Telecaller `SELF`-scoped dashboard & RBAC report gate | `09-loan-products-desktop-light.png`, `10-calls-desktop-light.png`, `12-reports-desktop-light.png`, `19-dashboard-telecaller-desktop-light.png` |

> **Visual QA Catch During Verification:** Direct screenshot inspection of `16-leads-mobile-light.png` and `17-pipeline-mobile-light.png` caught `flex-1` (`flex-basis: 0%`) toolbar squeezing on `390x844` mobile in both Leads and Pipeline filter bars. Both were corrected (`basis-full` on mobile) and re-captured cleanly.
