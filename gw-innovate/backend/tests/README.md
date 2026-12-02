# Backend regression and live integration tests

From `gw-innovate/backend`, run the deterministic regression suite and static/build checks with:

```bash
npm test
npm run typecheck
npm run build
```

`app.test.ts` covers bearer authentication, rejection of the development identity header, authenticated record persistence, bounded single-record reads by key, project and idea module operations, module-role denial, the 12-stage procurement approval sequence, and audit evidence. These tests use the explicit in-memory `TestRepository`; they are not a substitute for a production database integration test.

`worker.test.ts` exercises Redis-lock exclusion, duplicate-claim idempotency, atomic notification/completion/history transactions, stale-running job recovery, retained failed attempts across bounded retries, rollback when a notification effect fails, and the optional UUID allowlist on both worker polling queries. It uses a deterministic fake PostgreSQL pool and Redis client and sends no real notifications.

## Opt-in live integration test

`npm run test:live` runs `live.integration.ts` and requires runtime-only `DATABASE_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, and `GW_JWT_SECRET`, plus `GW_LIVE_TEST_CONFIRM=I_CONFIRM_SYNTHETIC_GW_TEST`. It verifies the server-side database role and connectivity, a synthetic Upstash set/get probe, synthetic teacher authentication, project-accountability record create/read, finance-module role denial, and allowlisted worker cases for successful database-only notification processing, duplicate/idempotency behavior, retry and terminal failure-history retention, and stale-running recovery. It does not invoke an external notification provider.

The harness cleans successful synthetic jobs and execution history, synthetic notifications/records/audits/person-role/person rows, and the Redis probe key. It retains the terminal synthetic failure job for inspection and prints its identifier. Failures suppress exception details to avoid logging runtime configuration. The harness uses random run IDs; do not delete unrelated records. Review any cleanup warning before rerunning.

The repository workflow `.github/workflows/test.yml` runs backend and frontend unit/typecheck/build checks before its final live step. It is manual-only, restricted to `implementation/gw-innovate-complete-platform`, and exposes repository secrets only to that live step. Set `confirm_live_synthetic_checks=true` to opt in. GitHub requires a `workflow_dispatch` workflow to exist on the default branch before it can be triggered; this file is currently on the implementation branch only. It therefore awaits an explicitly approved default-branch change before the user can run it. No workflow run has yet verified live API or worker behavior.

Never place database, Redis, or JWT credentials in test source, fixtures, shell history, logs, frontend assets, or Git. See `../../INTEGRATION_STATUS.md` for the live security results and backup/PITR limitation, and `../../SECURITY.md` for access boundaries and residual risks.
