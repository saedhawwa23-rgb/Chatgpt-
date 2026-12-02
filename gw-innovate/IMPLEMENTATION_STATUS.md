# GW INNOVATE implementation status

This branch extends the existing vertical slice without replacing the USMAN AND UMAR Android application or merging PR #3.

## Verified in this increment

The backend now uses a PostgreSQL connection pool and repository abstraction in production. In-memory storage is only available through an explicit test adapter. Authentication uses email/password verification with scrypt hashes and signed, expiring bearer tokens. The old `x-gw-user` development header is rejected.

The API now exposes persistent record workflows for all 15 institutional modules, server-side role checks, explicit `first_dean`, `second_leader`, and `third_dean` approval roles, append-only audit evidence hashes, notifications, optimistic version checks, and a sequential 12-stage procurement state machine:

`request → specification → budget-check → approval-3 → approval-2 → approval-1 → tender → evaluation → award → purchase-order → receipt → closure`

The implementation includes PostgreSQL migrations `001_initial.sql`, `002_persistent_workflows.sql`, `003_background_jobs.sql`, and `004_enable_rls.sql`, local Compose mounting for all migrations, and tests for bearer authentication, repository persistence, dean approval boundaries, procurement transitions, optimistic concurrency, and audit evidence.

The new Supabase project `nplzikliinnukqldnnal` is healthy. Migrations `initial`, `persistent_workflows`, `background_jobs`, and `enable_rls` were applied successfully and inspected live. RLS is enabled on all 14 GW tables with no client policies, providing deny-by-default direct client access. Upstash Redis connectivity was previously verified with a synthetic PONG and set/get/delete round trip. The polling worker uses Supabase as the durable job source and Upstash for distributed locks and temporary coordination.

## Verification commands

From `gw-innovate/backend`:

```bash
npm install
npm test
npm run typecheck
npm run build
```

## Remaining work and blockers

The live PostgreSQL persistence and worker harness is **BLOCKED** until the actual database password replaces the literal `[YOUR-DATABASE-PASSWORD]` placeholder in the supplied connection string. The password must be injected only into the runtime environment and must not be committed or exposed to the frontend or Android client.

The API has a functional generic record workflow for each official system, but domain-specific acceptance criteria, institutional forms, local procurement rules, tax/accounting configuration, IdP/SSO choice, notification provider, retention policy, and named approvers still require institutional decisions. Email/push delivery, external ERP/OpenProject/Leihs adapters, backup/restore drill, security scan, full browser end-to-end suite, and Android client/integration are not yet verified complete.

RLS is implemented with a backend-only deny-by-default baseline. The production database role, whether RLS should be forced for the owner, and any future authenticated-user policies remain **INSTITUTIONAL CONFIRMATION REQUIRED**.

The existing repository’s Android implementation lives on separate feature branches and is intentionally not copied into this branch. A verified APK cannot be produced from this branch until the owner selects the Android integration boundary and supplies or approves the client source to integrate.
