# Client CRM — architecture and module ownership

The codebase is a modular monolith. Preserve public contracts and test coverage when extracting handlers.

| Location | Responsibility |
|---|---|
| src/components, src/context, src/services | UI and memory-bound browser sessions |
| server.ts | Express composition and remaining inline HTTP handlers |
| server/middleware, server/security | Request, identity, authorization and transaction boundaries |
| server/services, server/repositories | Domain policy and persistence |
| server/db | PostgreSQL schema, migrations, pools and RLS |
| server/jobs | BullMQ transport and scoped workers |
| server/infrastructure | Logging, Redis and metrics |
| tests, security-tests | Synthetic regression and security verification |
| scripts | Explicit maintenance commands |
| docs, BRAIN | Operational requirements and historical design |
| scratch | Historical one-off repair scripts; not runtime |

Browser -> API -> live session/role -> tenant transaction -> RLS. Queue -> durable job binding -> live tenant/actor -> scoped worker. Control DB cannot read raw customer tables. External AI is opt-in and has no tools or write authority. Maintenance privileges are separate.

Run `bun run arch:map` for an ignored local static import index. Review unresolved imports; TypeScript preprocessing/resolution excludes historical scratch scripts and does not capture every dynamic dependency. Understand Anything remains optional until its installation, license, supported environment and data handling are approved. Do not upload source or customer data to external models. No unreviewed installation or runtime dependency.

Historical repair scripts require usage review before deletion/movement. Avoid unverified bulk restructuring. Current architecture and release gates are the source of truth, not old prototype screenshots.

The architecture gate resolves TypeScript imports and tracked literal asset references (including CSS). Unresolved local references now fail CI. It excludes historical one-off scripts; it is not a complete call graph or security certification.

Customer financial profiling (`DP-CRM-002-B01` through `DP-CRM-002-B04`, `DP-CRM-002-B04-H01`, and `DP-CRM-002-B04-H02`, see `docs/DP-CRM-002-B02.md`, `docs/DP-CRM-002-B03.md`, `docs/DP-CRM-002-B04.md`, `docs/DP-CRM-002-B04-H01.md`, `docs/DP-CRM-002-B04-H02.md`, and `docs/FINANCIAL-OBLIGATION-RECONCILIATION-RUNBOOK.md`) stays strictly within the modular monolith (`server/routes/financialProfiling.ts`, `server/repositories/financialProfilingRepository.ts`, `server/services/financialObligationReconciliationService.ts`, `server/security/reconciliationAuthority.ts`, `server/security/financialProfilingValidation.ts`, `server/security/financialProfilingAuth.ts`, `scripts/reconcile-financial-obligations.ts`, and additive migrations `0009`–`0013`), executing inside `tenantRoute` or verified maintenance RLS transactions with PostgreSQL RLS on all 28 tenant-protected tables.
