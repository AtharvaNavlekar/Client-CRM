# DialPulse Client CRM — UX Writing Guidelines (DP-UX-006)

## 1. Voice & Truthfulness Principles
1. **Truthful Over Promotional:** Never label a simulated, unconfigured, or local-only workflow as live, connected, verified, or guaranteed.
   - Use `"Not configured"` for integrations lacking backend credentials (e.g., Meta Lead Ads, Google Sheets, carrier CNAM).
   - Use `"Simulated Audio"` / `"Simulated Queue"` where telephony/carrier transport is simulated while CRM database logging and compliance checks are real.
2. **Plain Enterprise English:** Avoid internal jargon, hype, and legacy product names.
   - **Prohibited legacy / misleading copy:** `"TeleCRM 2.0"`, `"TeleCRM In-App Telecaller"`, `"Live Engine Active"`, `"Meta Cloud API Connected"`, `"0 Violations"`, `"Zero Silent Drops"`, `"DialPulse Realty · Production"`.
   - **Preferred copy:** `"DialPulse Client CRM"`, `"DialPulse Call Logger (Simulated Audio)"`, `"Refresh workspace data"`, `"Loading workspace view..."`, `"Unable to load workspace records. Please try again."`.
3. **Consistent Navigation Terminology:**
   - Use **`Messages`** everywhere (Sidebar, BottomNavBar, Dashboard CTAs, `/messages` URL) — never `"Chat"` in one place and `"WhatsApp"` in another.
   - Use **`Create support ticket`** / **`Add Lead`** / **`Refresh Workspace Data`** with clear verb + object labels.

---

## 2. Error, Empty & Confirmation Microcopy Patterns
- **Actionable Errors (`role="alert"`):** State what failed and what the user can do next without exposing stack traces, SQL errors, or raw HTTP status jargon.
  - *Concurrency conflict:* `"This lead was updated in another session. Refreshing the latest record."`
  - *Permission denied:* `"Your current role does not have permission to open this workspace section. Contact your administrator if you need access."`
  - *Missing route:* `"Page not found — The requested path does not match an active workspace view."`
- **Confirmations & Destructive Actions:** Never use `window.alert`, `window.confirm`, or `window.prompt`. Use accessible `Dialog` modals with an explicit title, clear explanation of impact, required audit reason where applicable (e.g., tenant suspension or impersonation), and specific action button labels (`Suspend Tenant`, `Start Impersonation`, `Confirm Reactivation`).
- **Numbers & Formatting:** Format Indian currency values (`₹`), durations (`mm:ss`), and dates consistently with `tabular-nums` so columns align cleanly during rapid scanning.
