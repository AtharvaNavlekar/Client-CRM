# DPC-UXR Metric Dictionary & Truthful Data Semantics

All dashboard, pipeline, compliance, and report metrics follow strict non-fabrication and exact-unit accounting rules (`DP-UX-015` + `DPC-UXR`).

| Metric Name | Location | Formula / Source | Unit / Format | Zero / Missing History Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **Open Pipeline Value** | Dashboard, Pipeline | Sum of `estimatedValue` across active leads (`stage` not in `Won`, `Lost`) within actor RBAC scope | Compact INR (`₹3.95 Cr`, `₹85.00 L`) with exact underlying value | `₹0` with `0 active · excl. Won/Lost` |
| **Follow-ups Due** | Dashboard, Leads Saved View | Count of authorized leads with scheduled `followUpDate` due overdue or today | Integer (`tabular-nums`) | `0` + honest note (`No reminders set` vs `N in Follow-up stage`) |
| **Leads Created** | Dashboard | Count of authorized leads created inside active tenant-timezone period window | Integer (`tabular-nums`) | `0`; comparison shows `Insufficient prior-period data` if prior window empty |
| **Calls Completed** | Dashboard, Calls | Count of logged CRM call records within active period; never conflated with Won deals | Integer + `connected · talk time` | `0` (`0 connected · 0s talk time`) |
| **Messages** | Dashboard, WhatsApp | Count of CRM message queue entries (`outbound` / `inbound`) | Integer (`0 out · 0 in`) | `0`; explicitly labeled `CRM Queue Only` |
| **Won Value (Est.)** | Dashboard, Pipeline | Sum of `estimatedValue` for leads in `Won` stage inside active period | Compact INR (`₹85.00 L`) | `₹0` (`0 won opportunities`) |
| **Workspace Call Connect Rate** | Compliance | `(connectedCalls / totalLoggedCalls) * 100` computed strictly from workspace call logs | Percentage or `—` | Displays `—` and `"0 logged calls"` (never fabricated `%`) |
| **Leads Capped (Fatigue Guard)** | Compliance | Count of workspace leads with `fatigueStatus === 'capped'` against configured `maxCallsPerWindow` | Integer | `0 at contact limit` |
| **Quiet Hours Status** | Compliance | Evaluated from tenant `Asia/Kolkata` timezone against saved quiet window | `Calling Window Open` / `Quiet Hours Active` | Reflects live saved backend compliance rule |
| **Rep Call Activity & Pipeline Growth Charts** | Reports | Aggregated authorized call counts per rep and stage distribution | Recharts Bar/Area + accessible fallback | Displays clear empty-data explanation when zero records exist (`UX-013`) |

**Automated Verification:** Pure unit & API tests in `tests/dashboard-remediation.test.ts` (U1–U4, API1–API4) verify period bounds, INR formatting, zero-baseline comparison honesty, and strict non-conflation of Calls vs Won metrics.
