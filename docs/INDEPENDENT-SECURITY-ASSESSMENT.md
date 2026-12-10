# DP-SEC-001 — independent assessment handoff

Status: NOT independently approved. This repository is public; do not publish raw SARIF, scan payloads, proof-of-concept details, credentials, recovery codes or customer records. Share detailed evidence via an owner-approved private channel. No independent assessor has been engaged or signed this report.

## Automated assessment increment

- Existing CI at 0719de4 / run 48380139231 passed all three mandatory jobs, including H03 preview isolation regression; this is the tested parent, not proof of new scanner success.
- CodeQL JavaScript/TypeScript security-extended, pinned official action commit 819595899d1cfe1cc8699600736abce75d59edb3; scan source without running app or repository-supplied code as build; read-only job token, no raw SARIF upload; gate high/critical and unclassified findings. Source: https://github.com/github/codeql-action and https://docs.github.com/en/code-security/reference/code-scanning/workflow-configuration-options.
- ZAP passive baseline, pinned official 20261203-weekly image digest sha256:291e3fde81b6f4d6ee840e1d01d92bbe28eb153a263183c34b2caa6981651e3d. Scan only ephemeral loopback HTTPS production-mode synthetic fixture using restricted PostgreSQL roles. No login credentials are supplied to scanner. Bounded crawl/passive analysis, no active exploitation; no report publication. High/failed or missing scans fail the core job; medium/low must be triaged privately. Source: https://www.zaproxy.org/docs/docker/baseline-scan/ and https://github.com/zaproxy/zaproxy/pkgs/container/zaproxy/versions.
- Existing authenticated HTTP security harness, RLS, Chromium MFA, Redis and backup tests remain required. All four jobs (three original plus CodeQL) must pass on the exact candidate; scanner setup is not a passing assessment. Both scanners are automated internal evidence, not independent certification.

## Independent penetration test rules of engagement (unsigned)

Owner and separate qualified reviewer must agree exact commit/image, staging service and resource identities, test window, authorized source IPs/accounts, emergency contact/stop conditions and data handling. Use synthetic tenant A/B fixtures, same-team/other-team users, tenant owner and separately authorized platform staff; no real customer data. Scope only authorized isolated staging, never production or unrelated provider systems. No destructive writes, denial of service, persistence, live provider calls, credential theft, or third-party target testing. Rate and time budgets approved before testing. Record findings privately.

Reviewer coverage: authentication/session rotation, remember-me, MFA/recovery and CSRF; tenant/object/role boundaries including reports, nested relations and jobs; schema/input/mass assignment, injection and safe rendering; cache/replay/atomicity/queue recovery; AI/provider boundary; environment identities, DB/Redis roles and private network; TLS/security headers; supply chain, recovery and deployment controls. Verify denied writes leave persisted state unchanged; test role changes and tenant suspension under concurrency. Record test ID, scope, expected/actual, severity, exact candidate and sanitized proof. Review existing open findings in SECURITY-ACCEPTANCE-EVIDENCE.md including SEC-22, resource isolation and idempotency. No claim of complete coverage from automated scanner success.

## Independent reviewer decision (unsigned)

Candidate SHA/image: pending.
SAST and DAST run links / private full report: pending.
Independent reviewer name, organization and independence declaration: pending.
Approved staging scope and owner authorization: pending.
Penetration test report, severity triage and retest evidence: pending.
Remaining risks and remediation owners: pending.
Reviewer decision (approve/reject), date, signature: pending.
Founder acceptance and deployment permission: separate, pending.

No approval unless independently evidenced. No live target was tested. DP-SEC-001 remains open.


### Scanner verification and parser repair

At 9faffff / CI 48452887495, all three existing jobs passed, including passive ZAP: 0 high, 3 medium, 3 low, 5 informational findings. CodeQL analysis completed in run 48452887565 but its gate rejected the report (`Missing rules/results`). The next revision supports rule descriptors stored in SARIF tool extensions, still requires an actual results array, checks invocation failures, and includes synthetic parser regressions. It preserves the high/critical and unclassified gate; uses numeric security severity instead of confusing an error-level result with a high security score. ZAP and CodeQL emit only rule identifiers and counts to support triage, not raw reports, locations, payloads or credentials. Fresh exact-revision results and triage remain required. No independent approval.


At 70d3b3a, all three original jobs passed (CI 48457297205), including session persistence migration and rotations. CodeQL gate correctly parsed 103 rule descriptors and reported 14 high-classified findings in four rule families (run 48457297258). No dismissals or waivers. ZAP remains 0 high, 3 medium, 3 low, 5 informational. Temporary encrypted reviewer-only location evidence uses a fresh public key; the private key remains outside Git and CI. Public output contains only ciphertext or sanitized rule identifiers, never raw findings. Remove the temporary recipient configuration after triage. No independent sign-off.
