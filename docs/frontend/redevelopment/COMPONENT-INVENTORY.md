# DPC-UXR Component Inventory

All shared UI primitives reside in `src/components/ui/` and are re-exported cleanly from `src/components/ui/index.ts` (verified with `tsc --noEmit` 0 errors).

## 1. Established Foundation Primitives (`src/components/ui/`)

| Component | File | Purpose |
| :--- | :--- | :--- |
| `Button` | `Button.tsx` | Primary, tonal, outlined, ghost, and danger actions with loading states |
| `Input` | `Input.tsx` | Standardized text/number input control with focus ring |
| `SearchInput` | `SearchInput.tsx` | Debounce-ready search input with clear affordance |
| `Select` | `Select.tsx` | Accessible native select wrapper |
| `Badge` / `StatusBadge` | `Badge.tsx` | Compact semantic status badge |
| `Card` | `Card.tsx` | Elevated M3 surface container |
| `StatCard` | `StatCard.tsx` | KPI summary card with tabular numeral formatting |
| `PageHeader` | `PageHeader.tsx` | Semantic `<h1>` page title header with subtitle and actions |
| `SectionHeader` | `SectionHeader.tsx` | Subsection title divider |
| `EmptyState` | `EmptyState.tsx` | Honest zero-data state with optional CTA |
| `ErrorState` | `ErrorState.tsx` | Recoverable inline error display with retry |
| `LoadingState` | `LoadingState.tsx` | Standardized skeleton / loading state |
| `Dialog` | `Dialog.tsx` | Accessible modal dialog with focus trap and `Escape` dismissal |
| `DataTable` | `DataTable.tsx` | Keyboard-focusable (`tabIndex={0} role="region"`) responsive data table |

## 2. New DPC-UXR Enterprise Primitives (`src/components/ui/`)

| Component | File | Purpose | Linked Defects |
| :--- | :--- | :--- | :--- |
| `Tabs` | `Tabs.tsx` | Accessible `role="tablist"` with keyboard-focusable horizontal scroll | `UX-003`, `UX-015` |
| `SideSheet` | `SideSheet.tsx` | Slide-over detail/filter sheet with backdrop & `Escape` dismissal | `UX-015` |
| `FormField` | `FormField.tsx` | Label + control + `aria-describedby` helper/error binding wrapper | `UX-001`, `UX-015`, `UX-018` |
| `StatusChip` | `StatusChip.tsx` | Semantic status chip with icon/dot and AA contrast pairs (`StatusChipTone`) | `UX-012`, `UX-015` |
| `PermissionGuardUI` | `PermissionGuardUI.tsx` | Standardized RBAC-restricted view/panel fallback | `UX-013`, `UX-015` |
| `ChartFrame` | `ChartFrame.tsx` | Accessible chart card with title, subtitle, empty-data fallback, and scrollable table toggle | `UX-003`, `UX-013`, `UX-015` |
| `SavedViewSelector` | `SavedViewSelector.tsx` | Reusable horizontal saved-view tab strip with counts (`role="tablist"`) | `UX-007`, `UX-015` |
| `PageToolbar` | `PageToolbar.tsx` | Standardized page header + search + progressive filter action bar | `UX-006`, `UX-015` |

## 3. Hardened Feature Modules

- **Auth & Shell:** `src/App.tsx`, `TopBar.tsx`, `AccountSecurity.tsx`, `AuthBrand.tsx`, `LoginForm.tsx`, `LoginModal.tsx`
- **Leads & Pipeline:** `LeadsListView.tsx`, `LeadProfileView.tsx`, `AddLeadModal.tsx`, `KanbanBoard.tsx`, `LeadCard.tsx`, `BulkImportModal.tsx`
- **Operational Modules:** `DashboardView.tsx`, `LoanProductsView.tsx`, `LoanProductDetailPanel.tsx`, `CallsView.tsx`, `WhatsAppView.tsx`, `ReportsView.tsx`, `TrustComplianceView.tsx`, `SettingsView.tsx`, `LeaderboardView.tsx`, `SupportView.tsx`, `ActivityLogsView.tsx`, `PlatformDashboardView.tsx`
