# DialPulse Client CRM — Role-Based Workspace Architecture

Every canonical role enters a purpose-built workspace tailored to its real operational responsibilities, eliminating generic dashboards and irrelevant clutter.

## 1. Tenant Role Workspaces (`/dashboard`)

### 1.1 Telecaller (`telecaller`) — "My Work"
- **Primary Focus**: Immediate calling execution and personal follow-up completion.
- **Key Sections**:
  - **Next-Best-Call Queue**: Actionable priority list of overdue callbacks, due-today reminders, and uncontacted assigned leads with direct `Call` and `Open lead` actions.
  - **Personal Performance**: `SELF`-scoped pipeline snapshot, calls completed, messages, and won deals.
  - **My Queue & Compliance Summary**: Inline collapsible **Active Loan Products Reference** (live data from `GET /api/loan-products`) so reps can verify eligibility, rates, and tenures without leaving their calling queue.
- **Hidden / Restricted**: Reports, Audit Trail, System Settings, Compliance Rules, bulk export/import, lead reassignment, deal value editing.

### 1.2 Team Leader (`tl`) — "Team Overview"
- **Primary Focus**: Branch team coaching, daily pipeline hygiene, and lead balancing.
- **Key Sections**: Team-scoped Action Center, pipeline breakdown (Bars/Table toggle), callbacks workload, and Team Performance comparison.
- **Hidden / Restricted**: System Settings, Audit Trail, Compliance Rules, Loan Product editing, cross-team leads.

### 1.3 Manager (`tl_head`) — "Managed Teams Overview"
- **Primary Focus**: Multi-team throughput, cross-team capacity balancing, and exception management.
- **Key Sections**: `ALL_TEAMS`-scoped Action Center, consolidated pipeline exposure, Team Performance & Leaderboard, and supervised Reports.
- **Hidden / Restricted**: System Settings, Audit Trail, Compliance Rules, Loan Product editing.

### 1.4 Owner (`owner`) — "Executive Overview"
- **Primary Focus**: Company-wide pipeline exposure, conversion health, financial product catalog governance, and organizational controls.
- **Key Sections**: Company-wide Action Center, Business Performance KPIs, Pipeline Intelligence, Governance Readiness, and honest High-Impact Control disclosure.

### 1.5 CTO (`cto`) — "System Overview"
- **Primary Focus**: Technical architecture, security posture, workspace configuration, outreach governance, and audit oversight.
- **Zero Commercial Clutter**: Sales pipeline value, revenue KPIs, and commercial lead creation/search are deliberately excluded under default least-privilege policy.
- **Key Sections**:
  - **Workspace Configuration & Governance Readiness**: Verified counts for Pipeline Stages, Custom Fields, Users & Teams, Compliance Quiet Hours/Caps, and Audit Events.
  - **System & Integration Status**: Honest runtime status for Application & Tenant API (`Operational`), Customer Data Protection Layer 5 (`Masked for technical role`), Voice Telephony Connector (`Simulated logger`), WhatsApp/SMS & Carrier CNAM (`Not connected`), and Dual-Control Approval Queue (`Not yet implemented`).
  - **Technical Queue & Quick Actions**: Open technical support tickets, System Settings, Audit Trail, Governance Rules, and Least-Privilege Boundary disclosure.

### 1.6 IT Administrator (`it`) — "IT Operations Overview"
- **Primary Focus**: Employee account provisioning, technical support triage, and operational audit review.
- **Settings Simplification**: Clicking `Users & Access` opens Settings directly on the Employee Directory & Provisioning view — `Pipeline Stages`, `Custom Fields`, and the `Role Policy Matrix` are completely hidden and server-enforced (`403`).

## 2. Platform Staff Workspaces (`/platform`)

### 2.1 Platform Admin (`platform_admin`) — "Platform Control Plane"
- Full 5-tab control plane (`Tenants`, `Security (SOC)`, `Impersonation`, `Billing`, `Features`) plus audited tenant impersonation and lifecycle suspend/reactivate controls.

### 2.2 Platform Support (`platform_support`) — "Platform Support Directory"
- Strictly focused on the `Tenants` directory and audited `Impersonate` support access. `Security (SOC)`, `Billing`, `Features`, and `Suspend/Activate` mutations are hidden in UI and rejected with HTTP `403` on the backend.

### 2.3 Platform Security (`platform_security`) — "Platform Security Operations"
- Defaults directly to the `Security (SOC)` tab with access to read-only `Tenants` posture and `Impersonation` history. `Billing`, `Features`, `Suspend/Activate`, and `Impersonate` controls are strictly removed and blocked (`403`).
