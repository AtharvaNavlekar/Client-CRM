# DialPulse Client CRM — Frontend Performance Baseline (DP-UX-008 & DP-UX-012)

## 1. Implemented Optimizations
1. **Route-Level & Heavy Modal Code Splitting (`React.lazy` + `Suspense`):**
   - `LeadsListView` stays eagerly available for immediate workspace entry; all 13 secondary route modules (`DashboardView`, `ReportsView`, `LoanProductsView`, `TrustComplianceView`, `SettingsView`, `KanbanBoard`, `ActivityLogsView`, `LeaderboardView`, `PlatformDashboardView`, `WhatsAppView`, `GettingStartedView`, `SupportView`, `CallsView`) are lazy-loaded on demand.
   - Heavy workspace overlays (`LeadProfileView` `97.46 kB`, `BulkImportModal` `25.23 kB`, `CallConsoleModal` `20.94 kB`, `AddLeadModal` `20.31 kB`) are lazy-loaded and mounted only when opened.
2. **Vite Vendor & Chart Chunk Isolation (`vite.config.ts` `rollupOptions.output.manualChunks`):**
   - `vendor-react` (`react`, `react-dom`, `scheduler`): long-term cacheable runtime chunk (`129.42 kB` gzip).
   - `vendor-icons` (`lucide-react`): isolated icon chunk (`8.56 kB` gzip).
   - `vendor-charts` (`recharts`, `d3-*`): isolated charting chunk (`417.98 kB` / `121.68 kB` gzip) that is **never downloaded** until a user opens `/reports`.
3. **Eliminated Mixed Dynamic/Static Import Warnings:** Replaced dynamic `await import('../../services/api')` in `BulkImportModal.tsx` with a clean static import so `vite build` completes with **0 warnings**.
4. **Global Search Debouncing & Parallel Hydration:** `200ms` search debounce in `App.tsx` + parallel `Promise.all` workspace bootstrap.

---

## 2. Measured Production Build Output (`npm run build` — Vite 6.4.5 + esbuild)

Build completed in **10.83s** (`2,326 modules transformed`, **0 errors, 0 chunk-size warnings**).

### Before vs. After Main Application Chunk (`DP-UX-011` -> `DP-UX-012`)
| Metric | Pre-Optimization (`DP-UX-011`) | Post-Optimization (`DP-UX-012`) | Delta |
|---|---:|---:|---:|
| Main app chunk `index.js` (raw) | `873.59 kB` | **`250.42 kB`** | **-71.3%** |
| Main app chunk `index.js` (gzip) | `207.07 kB` | **`47.83 kB`** | **-76.9%** |
| Vite `> 500 kB` chunk warnings | `1` warning | **`0` warnings** | Eliminated |
| Mixed static/dynamic import warnings | `1` warning | **`0` warnings** | Eliminated |

### Full Production Artifact Breakdown
| Artifact | Raw Size | Gzip Size | Load Strategy |
|---|---:|---:|---|
| `dist/index.html` | 1.79 kB | 0.80 kB | Initial document |
| `dist/assets/index-*.css` | 158.14 kB | 25.26 kB | Initial stylesheet |
| `dist/assets/index-*.js` | **250.42 kB** | **47.83 kB** | Initial app shell + Auth + Leads |
| `dist/assets/vendor-react-*.js` | 430.77 kB | 129.42 kB | Initial vendor runtime (cacheable) |
| `dist/assets/vendor-icons-*.js` | 43.32 kB | 8.56 kB | Initial icon runtime (cacheable) |
| `dist/assets/vendor-charts-*.js` | 417.98 kB | 121.68 kB | Lazy (`/reports` only) |
| `dist/assets/LoanProductsView-*.js` | 117.67 kB | 16.80 kB | Lazy (`/loan-products`) |
| `dist/assets/TrustComplianceView-*.js` | 112.09 kB | 16.72 kB | Lazy (`/compliance`) |
| `dist/assets/LeadProfileView-*.js` | 97.46 kB | 13.00 kB | Lazy (on lead detail open) |
| `dist/assets/SettingsView-*.js` | 73.78 kB | 11.11 kB | Lazy (`/settings`) |
| `dist/assets/DashboardView-*.js` | 55.72 kB | 9.10 kB | Lazy (`/dashboard`) |
| `dist/assets/KanbanBoard-*.js` | 50.27 kB | 8.51 kB | Lazy (`/pipeline`) |
| `dist/assets/ActivityLogsView-*.js` | 35.91 kB | 5.89 kB | Lazy (`/activity`) |
| `dist/assets/LeaderboardView-*.js` | 35.41 kB | 5.87 kB | Lazy (`/leaderboard`) |
| `dist/assets/PlatformDashboardView-*.js` | 34.41 kB | 5.40 kB | Lazy (`/platform`) |
| `dist/assets/ReportsView-*.js` | 32.23 kB | 4.36 kB | Lazy (`/reports`) |
| `dist/assets/WhatsAppView-*.js` | 31.61 kB | 6.42 kB | Lazy (`/messages`) |
| `dist/assets/GettingStartedView-*.js` | 29.21 kB | 4.10 kB | Lazy (`/getting-started`) |
| `dist/assets/BulkImportModal-*.js` | 25.23 kB | 5.86 kB | Lazy (on modal open) |
| `dist/assets/SupportView-*.js` | 22.18 kB | 4.31 kB | Lazy (`/support`) |
| `dist/assets/CallConsoleModal-*.js` | 20.94 kB | 4.21 kB | Lazy (on call console open) |
| `dist/assets/CallsView-*.js` | 20.32 kB | 3.41 kB | Lazy (`/calls`) |
| `dist/assets/AddLeadModal-*.js` | 20.31 kB | 3.79 kB | Lazy (on modal open) |
| `dist/assets/Dialog-*.js` | 3.29 kB | 1.21 kB | Shared lazy UI chunk |
| `dist/server.cjs` | 507.50 kB | — | Production Express server bundle |

---

## 3. Real Chromium CDP Laboratory Measurements (Distinguished from Field RUM)

> **Lab vs. Field Boundary:** The metrics below are **real Chromium headless-shell CDP laboratory measurements** collected on loopback (`127.0.0.1`, desktop `1280x900`, unthrottled CPU/network). They are NOT real-user production field telemetry (CrUX / RUM) and do not replace throttled 4G / mid-tier mobile field validation.

| Environment Profile | LCP | CLS | TBT | DCL | Load | Requests | JS Transfer | CSS Transfer | JS Heap |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Production `dist/` (gzipped loopback)** | **568 ms** | **0.0017** | **30 ms** | 185 ms | 186 ms | **8** (`3` JS) | **182.34 KB** | 24.96 KB | **4.14 MB** |
| Vite Dev ESM (`http://127.0.0.1:3000`, unbundled) | 868 ms | 0.0017 | 52 ms | 504 ms | 507 ms | 50 | 3,596.7 KB | — | 7.83 MB |
| Laboratory Target Budget | `<= 2500 ms` | `<= 0.1` | `<= 200 ms` | — | — | — | `<= 250 KB` gzip | `<= 50 KB` gzip | — |
