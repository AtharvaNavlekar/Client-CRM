# DPC-UXR Cross-Product Dependencies & Ownership Matrix (`DPC-UXR-014`)

This matrix defines explicit architectural boundaries between **DialPulse Client CRM** (this repository), **DialPulse Central CRM / Control Plane**, and **DialPulse Integration Service / Workspace** following Product Owner approval **`DP-UX-EXC-001`** (`UX-REQ-035`).

| Capability Area | Client CRM Ownership (This App) | Central CRM / Control Plane Ownership | DialPulse Integration Service Ownership |
| :--- | :--- | :--- | :--- |
| **Lead Management, Pipeline & Loan Products** | Full UI/UX, CRUD, Saved Views, RBAC scoping, CSV import/export, loan product eligibility & policy revision management | Tenant provisioning, subscription tier limits, global feature flags | N/A |
| **Telephony, SIP Trunks & Carrier CNAM (`UX-REQ-035`)** | Call log UI, Quick Call logger, permission enforcement, truthful `"Carrier CNAM not connected"` / CRM logging status display | Carrier billing & tenant telephony entitlement flags | Live SIP/WebRTC softphone, telecom carrier CNAM/STIR-SHAKEN attestation, DID provisioning, CDR webhooks |
| **WhatsApp Business / Meta Cloud API (`UX-REQ-035`)** | Messages workspace, template composer, DND/opt-out guardrails, explicit `"CRM Queue Only"` status display | Meta business account entitlement & quota governance | Meta Cloud API credentials, webhook verification, delivery receipts, media relay |
| **Authentication, MFA & Tenant Isolation** | Login/SignUp/Forgot UI, pre-auth Dark Mode, `AccountSecurity` TOTP enrollment/recovery UI, CSRF & session transport | Cross-tenant `platform_admin` impersonation governance, organization onboarding | External SSO / IdP federation connectors (if enabled) |
| **Background Jobs & Export Queue** | Triggers authorized `/api/leads/export` & `/api/leads/import`, handles fail-closed `503 JOB_QUEUE_UNAVAILABLE` truthfully | Redis/BullMQ cluster operations & dead-letter monitoring | External webhook retry workers & provider sync queues |
| **Compliance & Preference Portal** | Frequency caps, quiet hours, DND/opt-out enforcement, Lead Preference Portal preview, audit trail export | Cross-tenant regulatory templates & retention schedules | Carrier DND registry sync (TRAI/DLT) & external consent webhooks |
