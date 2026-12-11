# DialPulse Client CRM — Frontend Performance Baseline (`DP-UX-008`, `DP-UX-012` & `DP-UX-013`)

## 1. Implemented Optimizations
1. **Route-Level & Heavy Modal Code Splitting (`React.lazy` + `Suspense`):**
   - `LeadsListView` remains eagerly bundled for immediate workspace entry; all 13 secondary route modules (`DashboardView`, `ReportsView`, `LoanProductsView`, `TrustComplianceView`, `SettingsView`, `KanbanBoard`, `ActivityLogsView`, `LeaderboardView`, `PlatformDashboardView`, `WhatsAppView`, `GettingStartedView`, `SupportView`, `CallsView`) and 4 heavy overlays (`LeadProfileView`, `BulkImportModal`, `CallConsoleModal`, `AddLeadModal`) are lazy-loaded on demand.
2. **Vite Vendor & Chart Chunk Isolation (`vite.config.ts` `rollupOptions.output.manualChunks`):**
   - `vendor-react` (`react`, `react-dom`, `scheduler`): long-term browser-cacheable runtime (`129.42 kB` gzip).
   - `vendor-icons` (`lucide-react`): isolated icon chunk (`8.56 kB` gzip).
   - `vendor-charts` (`recharts`, `d3-*`): isolated charting chunk (`417.98 kB` / `121.68 kB` gzip) that is **never downloaded** until a user visits `/reports`.
3. **Zero Build Warnings & Smooth Search:** Static imports replace mixed dynamic imports (`0` Vite warnings); `200ms` global search debounce + parallel `Promise.all` workspace bootstrap.

---

## 2. Measured Production Build & Honest Total Initial Route Cost (`DP-UX-013`)

Build command: `npm run build` (`vite 6.4.5` + `esbuild`) — completed in **`11.92s`** (`2,326` modules transformed, **`0` errors, `0` warnings**).

### Cold-Load Total Initial Route JS vs. Warm-Cache App Entry (`DP-UX-011` -> `DP-UX-013`)

> **Honesty Note (Task 2 Bundle Verification):** Splitting `vendor-react` and `vendor-icons` out of `index.js` dramatically shrinks the app entry chunk (`-76.8%` gzip), which benefits returning users whose browsers cache vendor chunks across deploys. For **first-time cold loads**, all 3 initial JS chunks (`index.js` + `vendor-react.js` + `vendor-icons.js`) must be downloaded together — which STILL achieves a genuine **`-10.2%` gzip (`-17.0%` raw) total initial JS reduction** while completely deferring `vendor-charts` (`121.68 kB` gzip) and 17 lazy route/modal chunks off the initial route.

| Initial Loading Metric | Pre-Split (`DP-UX-011`) | Post-Split (`DP-UX-013`) | True Delta |
|---|---:|---:|---:|
| **Cold-Load Total Initial JS (raw)** | `873.59 kB` (1 chunk) | **`724.93 kB`** (`250.84 + 430.77 + 43.32 kB`) | **`-17.0%`** (`-148.66 kB`) |
| **Cold-Load Total Initial JS (gzip)** | `207.07 kB` (1 chunk) | **`185.97 kB`** (`47.99 + 129.42 + 8.56 kB`) | **`-10.2%`** (`-21.10 kB`) |
| **Warm-Cache App-Deploy Re-download (`index.js` gzip)** | `207.07 kB` | **`47.99 kB`** (vendor chunks cached) | **`-76.8%`** (`-159.08 kB`) |
| **Deferred Charts Chunk (`vendor-charts` gzip)** | Bundled / eager | **`121.68 kB`** (loaded on `/reports` only) | Deferred off initial load |
| **Vite Chunk / Import Warnings** | `2` warnings | **`0` warnings** | Eliminated |

### Full Production Artifact Breakdown (`DP-UX-013`)
| Artifact | Raw Size | Gzip Size | Load Strategy |
|---|---:|---:|---|
| `dist/index.html` | 1.79 kB | 0.80 kB | Initial document |
| `dist/assets/index-*.css` | 158.18 kB | 25.26 kB | Initial stylesheet |
| `dist/assets/index-*.js` | **250.84 kB** | **47.99 kB** | Initial app shell + Auth + Leads |
| `dist/assets/vendor-react-*.js` | 430.77 kB | 129.42 kB | Initial vendor runtime (cacheable) |
| `dist/assets/vendor-icons-*.js` | 43.32 kB | 8.56 kB | Initial icon runtime (cacheable) |
| `dist/assets/vendor-charts-*.js` | 417.98 kB | 121.68 kB | Lazy (`/reports` only) |
| `dist/assets/LoanProductsView-*.js` | 117.67 kB | 16.80 kB | Lazy (`/loan-products`) |
| `dist/assets/TrustComplianceView-*.js` | 112.09 kB | 16.71 kB | Lazy (`/compliance`) |
| `dist/assets/LeadProfileView-*.js` | 97.46 kB | 13.00 kB | Lazy (on lead detail open) |
| `dist/assets/SettingsView-*.js` | 73.78 kB | 11.11 kB | Lazy (`/settings`) |
| `dist/assets/DashboardView-*.js` | 55.72 kB | 9.10 kB | Lazy (`/dashboard`) |
| `dist/assets/KanbanBoard-*.js` | 50.27 kB | 8.51 kB | Lazy (`/pipeline`) |
| `dist/assets/ActivityLogsView-*.js` | 35.91 kB | 5.88 kB | Lazy (`/activity`) |
| `dist/assets/LeaderboardView-*.js` | 35.41 kB | 5.87 kB | Lazy (`/leaderboard`) |
| `dist/assets/PlatformDashboardView-*.js` | 34.41 kB | 5.40 kB | Lazy (`/platform`) |
| `dist/assets/ReportsView-*.js` | 32.23 kB | 4.36 kB | Lazy (`/reports`) |
| `dist/assets/WhatsAppView-*.js` | 31.61 kB | 6.42 kB | Lazy (`/messages`) |
| `dist/assets/GettingStartedView-*.js` | 29.21 kB | 4.10 kB | Lazy (`/getting-started`) |
| `dist/assets/BulkImportModal-*.js` | 25.26 kB | 5.87 kB | Lazy (on modal open) |
| `dist/assets/SupportView-*.js` | 22.32 kB | 4.34 kB | Lazy (`/support`) |
| `dist/assets/CallConsoleModal-*.js` | 20.94 kB | 4.21 kB | Lazy (on call console open) |
| `dist/assets/CallsView-*.js` | 20.32 kB | 3.40 kB | Lazy (`/calls`) |
| `dist/assets/AddLeadModal-*.js` | 20.31 kB | 3.79 kB | Lazy (on modal open) |
| `dist/assets/Dialog-*.js` | 3.29 kB | 1.21 kB | Shared lazy UI chunk |
| `dist/server.cjs` | 507.50 kB | — | Production Express server bundle |

---

## 3. Real Chromium CDP Laboratory Measurements (Distinguished from Field RUM)

> **Lab vs. Field Boundary:** Loopback (`127.0.0.1`, desktop `1280x900`, unthrottled CPU/network) Chromium headless-shell CDP metrics are laboratory baselines — not production CrUX / real-user mobile 4G telemetry.

| Environment Profile | LCP | CLS | TBT | DCL | Load | Requests | JS Transfer | CSS Transfer | JS Heap |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Production `dist/` (gzipped loopback, `DP-UX-012`)** | **568 ms** | **0.0017** | **30 ms** | 185 ms | 186 ms | **8** (`3` JS) | **182.34 KB** | 24.96 KB | **4.14 MB** |
| **Vite Dev ESM (`DP-UX-013` unbundled loopback)** | 824 ms | **0.0000** | 69 ms | 523 ms | 527 ms | 50 | 3,600.0 KB | — | 7.83 MB |
| Laboratory Target Budget | `<= 2500 ms` | `<= 0.1` | `<= 200 ms` | — | — | — | `<= 250 KB` gzip | `<= 50 KB` gzip | — |
