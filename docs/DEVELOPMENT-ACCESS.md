# DialPulse Client CRM — Development & AI Studio Preview Access Guide (`DP-HOTFIX-002`)

This guide documents development and Google AI Studio preview authentication, synthetic test accounts, secure password configuration, and production safety boundaries for manual frontend UI/UX acceptance testing (`UX-REQ-028`, `UX-REQ-034`, and UAT).

---

## 1. Synthetic Development Test Accounts

The following synthetic accounts are automatically provisioned by `server/db/provisionDev.ts` **exclusively in isolated local development and verified AI Studio preview environments** (`local_development`, `ai_studio_dev_preview`, `ai_studio_shared_preview`). Provisioning is **strictly disabled** in `production`, `staging`, and whenever `SKIP_DEV_PROVISIONING=true`.

| Role | Name | Email | Tenant / Scope | Default Landing Route |
|---|---|---|---|---|
| **Owner** | Rahul Sharma | `rahul@telecrm.in` | `tenant-apex` (Active, Company Scope) | `/leads` |
| **CTO** | Vikas Nair | `vikas@telecrm.in` | `tenant-apex` (Active, Company Scope) | `/leads` |
| **IT Administrator** | Karan Patel | `karan@telecrm.in` | `tenant-apex` (Active, Company Scope) | `/leads` |
| **Team Leader Head** | Ananya Roy | `ananya@telecrm.in` | `tenant-apex` (Active, Multi-Team Scope) | `/leads` |
| **Team Leader** | Priya Iyer | `priya@telecrm.in` | `tenant-apex` (Active, Mumbai Team Scope) | `/leads` |
| **Telecaller** | Amit Verma | `amit@telecrm.in` | `tenant-apex` (Active, Self Scope) | `/leads` |
| **Platform Administrator** | Alex Rivera | `admin@platform.internal` | Global Platform Staff (`isPlatformStaff=true`) | `/platform` |

---

## 2. Securely Configuring the Development Password

1. **AI Studio Preview (Recommended):**
   - Open **Settings → Secrets** in AI Studio and add `DIALPULSE_DEV_DEMO_PASSWORD` with a strong non-production test password (up to 72 UTF-8 bytes; never reuse a production or personal credential).
   - Restart the dev server. On startup in an isolated development or preview runtime, `provisionDevelopmentData()` detects the explicitly configured `DIALPULSE_DEV_DEMO_PASSWORD` and invokes `recoverSyntheticDevPasswords()` to synchronize **only** the synthetic accounts defined in `server/seed/development.ts` (`INITIAL_USERS`, matching both exact `id` and exact `email`).
2. **Local Development (`.env`):**
   - Copy `.env.example` to `.env` (never commit `.env` to Git) and set:
     ```bash
     DIALPULSE_DEV_DEMO_PASSWORD=<your-local-dev-password>
     ```
   - Start or restart the server (`bun run dev`).
3. **Fallback when unset (isolated dev/preview only):**
   - If `DIALPULSE_DEV_DEMO_PASSWORD` is unset in an isolated local development or AI Studio preview runtime, synthetic test accounts default to the legacy test fixture password (`password123`) so automated CI and fresh preview sandboxes can authenticate immediately without committing secrets.
   - To force re-synchronization of synthetic accounts in a persistent local PGlite/PostgreSQL database back to the active dev password, set `DIALPULSE_DEV_RECOVER_SYNTHETIC_PASSWORDS=true` for a single dev restart, then remove it.
4. **Strict Safety Guarantee:**
   - `recoverSyntheticDevPasswords()` and `provisionDevelopmentData()` **refuse to execute** in `production`, `staging`, or when `SKIP_DEV_PROVISIONING=true`.
   - Recovery matches **both** exact synthetic `id` and exact synthetic `email` from `INITIAL_USERS`, guaranteeing real customer accounts, invited users, and production administrators are never modified.

---

## 3. AI Studio Preview Proxy, CSRF & Session Cookie Behavior (`DP-HOTFIX-002`)

Google AI Studio's managed preview container proxies external HTTPS traffic (`https://ais-dev-*.run.app` and `https://ais-pre-*.run.app`) through an internal Nginx reverse proxy that rewrites `Host` to `localhost:3000` while preserving the external preview host in `X-Forwarded-Host` and HTTPS transport in `X-Forwarded-Proto: https`.

- **Fail-Closed Auth CSRF Guard (`server/middleware/authCsrf.ts`):**
  - Arbitrary `X-Forwarded-Host` values are **never** trusted.
  - Inside a server-classified AI Studio preview (`isAiStudioPreview(env) === true`) over HTTPS (`req.secure === true`), `resolveVerifiedPreviewOriginForRequest()` accepts a proxied `X-Forwarded-Host` **only** when `Host` is local loopback (`localhost` / `127.0.0.1` / `[::1]`) **and** `X-Forwarded-Host` strictly matches a platform-trusted origin from `APP_URL` or `SHARED_APP_URL`.
  - Cross-origin requests, parent iframe origins (`https://aistudio.google.com`, `https://ai.studio`), sibling preview origins, spoofed `X-Forwarded-Host` headers, mismatched `Referer` headers, and non-JSON login/refresh posts remain rejected with `HTTP 403 CSRF_REJECTED`.
- **Iframe Session Persistence (`server/security/runtimeEnvironment.ts`):**
  - Refresh cookies (`refreshToken`, `Path=/api/auth`, `HttpOnly`) emit `SameSite=None; Secure; Partitioned` **only** on verified HTTPS AI Studio preview origins so authenticated sessions survive page refresh inside AI Studio's cross-site preview iframe.
  - Strict production, staging, and local plain-HTTP development always enforce `SameSite=Strict`.
- **MFA Behavior in Development vs. Production:**
  - In isolated `development` / `test` previews (when `REQUIRE_PRIVILEGED_MFA` is not `'true'`), unenrolled synthetic accounts can sign in with email + password while MFA enrollment remains optional if `MFA_ENCRYPTION_KEY` (64-char hex) is configured.
  - Enrolled accounts always require a valid 6-digit TOTP code or single-use recovery code.
  - In `production` and `staging` (and whenever `REQUIRE_PRIVILEGED_MFA=true`), privileged roles (`owner`, `cto`, `it`, `platform_admin`, `platform_support`, `platform_security`) strictly require MFA enrollment before full API access.
- **Rate Limiting Note During Manual QA:**
  - Account-level failed login throttling (`login_account_failed`) limits failed attempts to 8 per 15-minute window per email. Wait for the reset window or restart the dev server (in-memory dev store only) if testing repeated invalid-password scenarios.
