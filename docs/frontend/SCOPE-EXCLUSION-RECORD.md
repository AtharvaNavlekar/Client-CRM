# DialPulse Client CRM — Formal Scope Exclusion Record (`UX-REQ-035`)

- **Record ID:** `DP-UX-EXC-001`
- **Requirement ID:** `UX-REQ-035`
- **Status:** `APPROVED BY PRODUCT OWNER (2026-12-11)`
- **Historical Denominator Policy:** The original `DP-UX` requirement register retains all **35 historical requirements** for full traceability. With Product Owner approval granted on `2026-12-11`, the approved Client CRM frontend delivery scope is reported separately as **34 requirements**, while `UX-REQ-035` is recorded as an **Approved Scope Exclusion** and is **never counted as implemented or verified**.

---

## 1. Proposed Excluded Capabilities (`UX-REQ-035`)

This exclusion applies exclusively to external telecom and third-party messaging provider infrastructure outside the Client CRM frontend and tenant-workspace application boundary:

1. **Live Carrier SIP / CNAM Integration:** Direct SIP trunk registration, telecom carrier signaling, STIR/SHAKEN attestation, and live Calling Name (CNAM) registry synchronization.
2. **Live Telephony Infrastructure:** Media servers, PSTN/VoIP call bridging, real-time audio codecs, carrier failover routing, and telecom recording storage.
3. **Meta WhatsApp Cloud API Provisioning:** Live WhatsApp Business Account (WABA) onboarding, Meta Graph API template approval pipelines, and live business-initiated broadcast dispatch.
4. **Production Provider Credentials Management:** Issuing, rotating, and vaulting live third-party carrier/Meta API tokens, webhook signing secrets, and telecom compliance certificates.
5. **External Webhook Delivery & Reconciliation:** Inbound carrier CDR (Call Detail Record) ingestion, Meta delivery/read receipt webhook verification, retry dead-letter queues, and provider billing reconciliation.

---

## 2. Architectural Ownership Boundary

To avoid duplicating external provider infrastructure inside Client CRM and preserve clean security boundaries:

| Responsibility | Owner | Scope Status |
|---|---|---|
| Live carrier SIP/CNAM integration, telephony infrastructure, Meta WhatsApp Cloud API, provider credential management & external webhook reconciliation | **DialPulse Integration Service / Workspace Development Backlog** (Transferred via `DP-UX-EXC-001`) | **Approved Scope Exclusion from `DP-UX` (`UX-REQ-035`)** |
| Authorized API consumption of CRM/integration endpoints (`/api/calls`, `/api/messages`, `/api/compliance/rules`), communication interfaces (`CallConsoleModal`, `WhatsAppView`, `TrustComplianceView`), permission enforcement, **truthful status presentation** (`"DialPulse Call Logger (Simulated Audio)"`, `"Carrier CNAM not connected"`, simulated/sandbox queue notices), and error handling (`role="alert"` for quiet hours, DND, frequency caps, and backend failures) | **DialPulse Client CRM** (`DP-UX` Frontend Hardening Workstream) | **Retained & Verified (`UX-REQ-017`, `UX-REQ-018`, `UX-REQ-021`, `UX-REQ-022`)** |

---

## 3. Rationale & Risk Mitigation

- **Dependency Rationale:** Live SIP/CNAM and Meta Cloud API verification requires production telecom contracts, Indian TRAI DLT entity/header registrations, Meta Business verification, and dedicated backend integration infrastructure owned by the DialPulse Integration Service — none of which exist in the Client CRM repository or CI environment.
- **User-Trust Mitigation Already Implemented:** Rather than simulating live provider connectivity, `DP-UX-002` and `DP-UX-012` removed every misleading badge (`"Live Engine Active"`, `"Meta Cloud API Connected"`, `"CNAM Registered"`, `"Zero Silent Drops"`, fake bulk broadcast timers) and replaced them with explicit, verified disclosures and real backend compliance enforcement (`QUIET_HOURS`, `LEAD_OPTED_OUT`, `LEAD_BLOCKED`, `CHANNEL_RESTRICTED`).
- **Contract Readiness:** Client CRM communication components already invoke authenticated `/api/*` endpoints and surface structured backend error responses, ensuring clean integration once the DialPulse Integration Service exposes live carrier/Meta adapters.

---

## 4. Requirement Accounting Impact (Preserving 35-Requirement Traceability)

| Accounting View | Total | Implemented | Verified (Automated) | Pending Human Acceptance | Approved Exclusion |
|---|---:|---:|---:|---:|---:|
| **Original Full Register (Historical Denominator)** | **35** | **34** | **32** | **2** (`UX-REQ-028`, `UX-REQ-034`) | **1** (`UX-REQ-035` — `DP-UX-EXC-001`) |
| **Approved Frontend Delivery Scope (Reported Separately)** | **34** | **34** | **32** | **2** (`UX-REQ-028`, `UX-REQ-034`) | *(Excluded item tracked separately; never counted as implemented or verified)* |

---

## 5. Product Owner Decision & Sign-Off

| Field | Value |
|---|---|
| **Proposed By** | DialPulse Client CRM Engineering (`DP-UX-013`) |
| **Decision Authority** | Product Owner of DialPulse |
| **Decision** | `[x] APPROVED (Exclude UX-REQ-035 to DialPulse Integration Service / Workspace Development Backlog)`  `[ ] REJECTED`  `[ ] PENDING` |
| **Product Owner** | Product Owner of DialPulse (`atharvanavlekar@gmail.com`) |
| **Date** | `2026-12-11` |
| **Target Follow-On Backlog** | **DialPulse Integration Service / Workspace Development Backlog** |
| **Non-Waiver Conditions** | Formal approval of `DP-UX-EXC-001` does **NOT** waive `UX-REQ-028` (real user research & UAT), `UX-REQ-034` (human manual accessibility QA), remote CI verification, security acceptance, or production release gates. |
