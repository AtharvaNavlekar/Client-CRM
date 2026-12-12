# DPC-UXR Accessibility Evidence Report (WCAG 2.2 AA)

**Standard Target:** WCAG 2.0 A/AA, WCAG 2.1 A/AA, WCAG 2.2 AA (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`)  
**Engine:** `axe-core` v4.14.1 executed live in headless Chromium via Playwright  
**Verification Date:** 2026-12-12

---

## 1. Automated `axe-core` Verification Summary

| Metric | Baseline Audit (`dialpulse-ui-audit/`) | Post-DPC-UXR Live Chromium Audit |
| :--- | :---: | :---: |
| Total Live `axe-core` Scans Executed | 43 baseline scans | **22 targeted post-fix scans** (+ 18 scans in `browser-ux-acceptance.test.ts` + UI6 in `dashboard-remediation.test.ts`) |
| Total WCAG 2.2 AA Violations | **16** (`UX-002` `label-content-name-mismatch`, `UX-003` `scrollable-region-focusable`) | **0 Violations** |
| Total `axe-core` Rule Passes (DPC-UXR Run) | N/A | **597 rule passes** (plus 811+ in `browser-ux-acceptance.test.ts`) |
| `label-content-name-mismatch` (WCAG 2.5.3) | Failed on mobile `/leads` | **0 violations** |
| `scrollable-region-focusable` (WCAG 2.1.1) | Failed on 15+ mobile/desktop containers | **0 violations** |
| Color Contrast Violations (Light & Dark, Pre-Auth & App) | Pre-auth dark missing | **0 violations** |

---

## 2. Per-Route Live `axe-core` Scan Breakdown (`live-verification-results.json`)

| Route | Viewport | Theme | Violations | Rule Passes |
| :--- | :--- | :--- | :---: | :---: |
| `/login` | `1440x900` | Light | **0** | 25+ |
| `/login` | `1440x900` | Dark | **0** | 25+ |
| `/dashboard` | `1440x900` | Light | **0** | 28+ |
| `/dashboard` | `1440x900` | Dark | **0** | 28+ |
| `/leads` | `1440x900` | Light | **0** | 28+ |
| `/leads` | `1440x900` | Dark | **0** | 28+ |
| `/pipeline` | `1440x900` | Light | **0** | 27+ |
| `/loan-products` | `1440x900` | Light | **0** | 27+ |
| `/calls` | `1440x900` | Light | **0** | 26+ |
| `/whatsapp` | `1440x900` | Light | **0** | 26+ |
| `/compliance` (Caller Identity) | `1440x900` | Light | **0** | 27+ |
| `/reports` | `1440x900` | Light | **0** | 27+ |
| `/settings` (`#tab-security`) | `1440x900` | Light | **0** | 28+ |
| `/leaderboard` | `1440x900` | Light | **0** | 26+ |
| `/support` | `1440x900` | Light | **0** | 26+ |
| `/dashboard` | `390x844` | Light | **0** | 28+ |
| `/leads` | `390x844` | Light | **0** | 28+ |
| `/pipeline` | `390x844` | Light | **0** | 27+ |
| `/loan-products` | `390x844` | Light | **0** | 27+ |
| `/calls` | `390x844` | Light | **0** | 26+ |
| `/reports` | `390x844` | Light | **0** | 27+ |
| `/settings` | `390x844` | Light | **0** | 28+ |

---

## 3. Keyboard, Landmark & Motion Compliance

- **Skip Link & Main Landmark:** Verified skip-to-main link targeting `<main id="main-content">`.
- **Single-Character Shortcut Control (WCAG 2.1.4):** Global `/` search shortcut can be toggled off via User Account Menu (`#btn-toggle-slash-shortcut`) and persists in `localStorage` (verified in `dashboard-remediation.test.ts` UI3).
- **Modal Dismissal & Focus Management:** `AddLeadModal` and TopBar Account Security modal support `Escape`, backdrop click, focus trapping, and non-blocking inline dirty confirmation.
- **Heading Landmarks (`UX-017`):** Every view exposes a semantic `<h1>`.

---

## 4. Truthful Manual Assistive-Technology Gate (`UX-REQ-034`)

Automated `axe-core` audits cannot replace human assistive-technology testing. The following remain **`Human verification pending`** prior to production sign-off:
- Manual screen-reader walkthrough with **NVDA** (Windows), **JAWS** (Windows), **VoiceOver** (macOS/iOS), and **TalkBack** (Android).
- Real-device switch/voice control verification and moderated human usability sessions (`UX-REQ-028`).
