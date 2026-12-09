# MFA recovery operations

## With an unused recovery code

Use password and one recovery code. The server creates a setup-only session, revokes existing sessions, and requires a replacement authenticator. It never grants business access to a recovery-code session. Confirm the new authenticator, store the replacement recovery set offline, and sign in again. Replacement invalidates the old set. Report unexpected recovery or enrollment to the security administrator.

## If every factor is lost

There is no email-only, support-agent, or password-only bypass. Stop active account access through the approved identity incident process. Open a restricted incident ticket; independently verify the employee with authoritative HR/organization records and a previously established contact channel, never a number or email supplied by the claimant. Require two authorized reviewers, including the tenant identity owner (platform security for global staff), neither of whom is the requester. Review fraud signals and audit history, notify the pre-established contact, and record case ID, approvals and timestamps without passwords, factor keys or recovery codes. If verification fails, deny the request.

A separately reviewed privileged maintenance procedure must revoke the old sessions and retire the affected credentials before restoring access with mandatory fresh MFA. Do not grant access by editing the MFA flag or bypassing verification, and do not provide maintenance DB credentials to support staff. If the approved procedure is not available, keep the account disabled and escalate. No automated all-factors-lost reset or identity-verification service is shipped here; actual staffing, incident notification, identity proofing and a tested maintenance recovery runbook remain release requirements.

## Credential exposure and rotation

Review the high-confidence history scan for all reachable refs, repository visibility/access, provider logs and any externally exposed clones. A clean scan is not proof of no exposure. Revoke exposed values at the issuing provider, generate replacements through the secret manager, update dependent services, invalidate affected sessions where appropriate, and verify old credentials fail. Use the documented offline MFA key rotation and encrypted backup workflow with rollback rehearsal. Never rewrite shared Git history or rotate live credentials without explicit owner authorization. Record evidence and independent review before release.
