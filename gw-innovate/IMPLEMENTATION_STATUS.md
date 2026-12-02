# GW INNOVATE implementation status

This branch extends the existing vertical slice without replacing the USMAN AND UMAR Android application or merging PR #3.

## Verified in this increment

The backend now uses a PostgreSQL connection pool and repository abstraction in production. In-memory storage is only available through an explicit test adapter. Authentication uses email/password verification with scrypt hashes and signed, expiring bearer tokens. The old `x-gw-user` development header is rejected.

The API now exposes persistent record workflows for all 15 institutional modules, server-side role checks, explicit `first_dean`, `second_leader`, and `third_dean` approval roles, append-only audit evidence hashes, notifications, optimistic version checks, and a sequential 12-stage procurement state machine:

`request → specification → budget-check → approval-3 → approval-2 → approval-1 → tender → evaluation → award → purchase-order → receipt → closure`

The implementation includes PostgreSQL migrations `001_initial`, `002_persistent_workflows.sql`, and `003_background_jobs.sql`, local Compose mounting for all migrations, and tests for bearer authentication, repository persistence, dean approval boundaries, procurement transitions, optimistic concurrency, and audit evidence.

The connected Supabase project has been verified healthy and the three migrations were applied and inspected live. Upstash Redis connectivity was verified with a synthetic PONG and set/get/delete round trip. The polling worker uses Supabase as the durable job source and Upstash for distributed locks and temporary coordination. A disposable live PostgreSQL/worker harness was attempted through the IPv4 pooler but was blocked by Supavisor rejecting the tenant/user identity; no live persistence or worker success is claimed.

## Verification commands

From `gw-innovate/backend`:

```bash
npm install
npm test
npm run typecheck
npm run build
```

For real persistence verification, start PostgreSQL with `docker compose -f ../docker-compose.yml up -d postgres`, set `DATABASE_URL`, apply the migrations, then run the API and integration tests. The current environment must have Docker/PostgreSQL available before that result can be claimed.

## Remaining work and blockers

The API has a functional generic record workflow for each official system, but domain-specific acceptance criteria, institutional forms, local procurement rules, tax/accounting configuration, IdP/SSO choice, notification provider, retention policy, and named approvers still require institutional decisions. The live worker job execution, email/push delivery, external ERP/OpenProject/Leihs adapters, backup/restore drill, security scan, full browser end-to-end suite, and Android client/integration are not yet verified complete. Supabase currently reports a critical RLS-disabled finding for all public GW tables; policy design must be approved before enabling RLS. The live database retry is **BLOCKED** by the Supavisor tenant/user connection error described in `INTEGRATION_STATUS.md`.

The existing repository’s Android implementation lives on separate feature branches and is intentionally not copied into this branch. A verified APK cannot be produced from this branch until the owner selects the Android integration boundary and supplies or approves the client source to integrate.
