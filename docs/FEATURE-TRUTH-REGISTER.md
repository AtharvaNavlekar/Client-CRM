# DialPulse Client CRM — Feature Truth Register

This register explicitly distinguishes **fully implemented, server-verified production capabilities** from **simulated/sandboxed connectors** and **features not yet implemented**. No simulated or unbuilt capability is misrepresented as live in the UI.

| Capability / Module | Current Status | Truthful UI Disclosure & Technical Reality |
| --- | --- | --- |
| Multi-Tenant CRM Leads, Pipeline, Notes, Callbacks & Custom Fields | **Implemented (Live DB)** | Persisted in PostgreSQL with RLS tenant isolation, optimistic concurrency (`version`), and audit logging. |
| 7-Layer RBAC, 9 Canonical Roles, PII Masking & Delegation Ceiling | **Implemented (Live DB + API + UI)** | Server-computed `EffectiveAccessProfile`, Layer 5 backend PII masking/redaction, telecaller deal-value read-only enforcement, and CTO delegation ceiling. |
| Loan Products Catalog & Financial Precision (`DP-CRM-002-A`) | **Implemented (Live DB)** | Exact BIGINT minor-unit storage, immutable policy revisions, owner/delegated write protection (`403` for non-authorized roles), and Telecaller active-only catalog access. |
| Dashboard Decision Engine (`DP-UX-015`) | **Implemented (Live DB)** | Real tenant-timezone period windows, exact INR compact formatting, and honest `"Insufficient prior-period data"` disclosures when prior history is absent. |
| Authentication, MFA, Session Family Revocation & Rate Limiting | **Implemented (Live DB)** | Real JWT + DB-persisted session families, TOTP MFA flows, logout revocation, and Draft-8 rate limiting. |
| Call Console & Call Logging | **Simulated Audio / Live DB Log** | Call records, durations, outcomes, and callbacks persist to PostgreSQL and enforce server-side compliance guards (opt-out/DND/blocked/channel); audio/telephony is explicitly labeled **Simulated Audio Logger** (no live SIP/PSTN trunk connected). |
| WhatsApp / SMS Messaging | **Local Sandbox / Queue** | Persists message history in PostgreSQL and enforces outreach compliance; explicitly disclosed as **Simulated / Sandbox** (no external WhatsApp Business API or SMS gateway connected). |
| Carrier CNAM / Telecom Attestation | **Not Connected** | Explicitly labeled **Carrier CNAM not connected** in Compliance & Technical System Status views. |
| Automated Round-Robin Lead Assignment | **Not Implemented (`501`)** | `PUT /api/settings/auto-assignment` truthfully returns HTTP `501 AUTO_ASSIGNMENT_UNSUPPORTED`; Settings explicitly states **Manual Assignment Active**. |
| Multi-Person Dual-Control Approval Queues | **Not Implemented** | `effectiveAccess.approvals.mode = "confirmation_and_audit_only"`. High-impact actions (`EXPORT`, `DELETE`) enforce explicit re-confirmation and immutable audit logging, and UI explicitly states dual-control approval queues are not enabled in this release. |
| Background CSV Import / Bulk Jobs (`Redis` + `BullMQ`) | **Implemented (Fail-Closed without Redis)** | Processor logic is fully implemented and verified against PostgreSQL; when Redis is unavailable in local dev, HTTP endpoints fail closed with `503 JOB_QUEUE_UNAVAILABLE`. |
