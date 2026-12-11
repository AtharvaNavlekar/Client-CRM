# DialPulse Client CRM — Formal Scope Exclusion Record (`UX-REQ-035`)

- **Record ID:** `DP-UX-EXC-001`
- **Requirement ID:** `UX-REQ-035`
- **Status:** `PROPOSED — PENDING PRODUCT OWNER APPROVAL`
- **Historical Denominator Policy:** The original `DP-UX` requirement register retains **35 total registered requirements** for full historical traceability. If Product Owner approval is granted below, the approved `DP-UX` frontend delivery scope will be reported separately as **34 requirements**, while `UX-REQ-035` remains recorded as an approved exclusion and is **never counted as implemented or verified**.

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
| Live carrier SIP/CNAM trunks, telephony media, Meta WhatsApp Cloud API transport, provider credential vaults, external webhook ingestion & reconciliation | **DialPulse Integration Service** (External Provider Integration Workstream) | **Proposed Exclusion from `DP-UX` (`UX-REQ-035`)** |
| Authorized API consumption of CRM/integration endpoints (`/api/calls`, `/api/messages`, `/api/compliance/rules`), accessible communication UIs (`CallConsoleModal`, `WhatsAppView`, `TrustComplianceView`), **truthful status presentation** (`"DialPulse Call Logger (Simulated Audio)"`, `"Carrier CNAM not connected"`, simulated/sandbox queue notices), and accessible error handling (`role="alert"` for quiet hours, DND, frequency caps, and backend failures) | **DialPulse Client CRM** (`DP-UX` Frontend Hardening Workstream) | **Retained & Verified (`UX-REQ-017`, `UX-REQ-018`, `UX-REQ-021`)** |

---

## 3. Rationale & Risk Mitigation

- **Dependency Rationale:** Live SIP/CNAM and Meta Cloud API verification requires production telecom contracts, Indian TRAI DLT entity/header registrations, Meta Business verification, and dedicated backend integration infrastructure owned by the DialPulse Integration Service — none of which exist in the Client CRM repository or CI environment.
- **User-Trust Mitigation Already Implemented:** Rather than simulating live provider connectivity, `DP-UX-002` and `DP-UX-012` removed every misleading badge (`"Live Engine Active"`, `"Meta Cloud API Connected"`, `"CNAM Registered"`, `"Zero Silent Drops"`, fake bulk broadcast timers) and replaced them with explicit, verified disclosures and real backend compliance enforcement (`QUIET_HOURS`, `LEAD_OPTED_OUT`, `LEAD_BLOCKED`, `CHANNEL_RESTRICTED`).
- **Contract Readiness:** Client CRM communication components already invoke authenticated `/api/*` endpoints and surface structured backend error responses, ensuring clean integration once the DialPulse Integration Service exposes live carrier/Meta adapters.

---

## 4. Requirement Accounting Impact (Preserving 35-Requirement Traceability)

| Accounting View | Total | Implemented | Verified (Automated) | Pending Manual QA / Research | Proposed Exclusion |
|---|---:|---:|---:|---:|---:|
| **Original Full Register (Historical Denominator)** | **35** | **34** | **32** | **2** (`UX-REQ-028`, `UX-REQ-034`) | **1** (`UX-REQ-035` — Pending PO) |
| **Approved Frontend Scope (Only If PO Approves Exclusion)** | **34** | **34** | **32** | **2** (`UX-REQ-028`, `UX-REQ-034`) | *(1 tracked separately in Exclusion Log)* |

---

## 5. Product Owner Decision & Sign-Off

| Field | Value |
|---|---|
| **Proposed By** | DialPulse Client CRM Engineering (`DP-UX-013`) |
| **Decision Required From** | Product Owner |
| **Decision** | `[ ] APPROVED (Exclude UX-REQ-035 to DialPulse Integration Service)`  `[ ] REJECTED (Retain in DP-UX scope)`  `[x] PENDING` |
| **Product Owner Name** | *(Pending)* |
| **Date** | *(Pending)* |
| **Target Follow-On Workstream / Ticket** | *(To be assigned by Product Owner upon approval)* |
| **Notes / Conditions** | *(Pending)* |
