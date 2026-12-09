# Security policy

DialPulse Client CRM is under development. Do not use real customer or financial data until an authorized release and security review are complete.

Report suspected vulnerabilities privately to the repository owner through an established private contact channel or GitHub private vulnerability reporting if enabled. Do not post credentials, customer data, exploit details or sensitive evidence in public issues. No private reporting address is currently documented here.

Engineering requirements: [AGENTS.md](AGENTS.md), [DP-SEC-001 controls](docs/SECURITY-CHECKLIST.md), [release checklist](docs/RELEASE-CHECKLIST.md). Preserve existing authorization, tenant boundaries, session revocation and audit trails. Security findings require reproducible evidence, scope, severity, remediation and regression verification. An exposed credential must be revoked/rotated, not merely removed from the current tree. Do not perform disruptive tests against production.

The existing CI suites cover specific regression cases; passing them does not establish the absence of vulnerabilities or compliance.
