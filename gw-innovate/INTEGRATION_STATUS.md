# Supabase and Upstash integration status

Last live verification: 2026-12-02. Supabase project `nplzikliinnukqldnnal` (`gw-innovate-db`) is `ACTIVE_HEALTHY` in `eu-west-1`; the organization plan is Free.

## Supabase schema and access

The project contains the 14 GW INNOVATE tables. Migrations `initial`, `persistent_workflows`, `background_jobs`, `enable_rls`, and `backend_only_grants_and_worker_idempotency` have been applied. The matching repository migration is `db/005_backend_only_grants.sql`.

RLS is enabled on all 14 tables and is not forced for the table owner. No client policies exist. Live SQL inspection confirmed that `PUBLIC`, `anon`, `authenticated`, and `service_role` have no SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, or TRIGGER privileges on these tables. The tables are owned by `postgres`; it has CRUD access and `BYPASSRLS` and is the server-side database role used by the backend. This confirms the database privilege boundary, but does not constitute a live authenticated HTTP request through the Express backend.

Direct REST verification used the project's publishable key and attempted one GET and one synthetic empty POST against every protected table. All 28 requests were denied with HTTP 401 and database code `42501`; no test data was created or read. The web source has no direct Supabase client or database secret. A live query found no public Storage buckets. The prior exposure review found no Storage policies and no custom public functions.

The Supabase security linter reports 14 informational `RLS Enabled No Policy` findings. This is intentional: all client/database role grants are revoked, and there are no permissive policies. [4]

Live default-ACL inspection shows that future public tables created by `supabase_admin` would grant table privileges to `postgres`, `anon`, `authenticated`, and `service_role`; its sequence defaults grant sequence privileges to those roles, and its function defaults grant EXECUTE. The `postgres` migration role cannot change defaults owned by `supabase_admin` because it lacks membership. Migration 005 hardens future public objects created by `postgres`, not by `supabase_admin`. Keep schema creation on the controlled role and re-audit new objects. See `SECURITY.md`.

## Upstash, API, and worker

The Upstash REST endpoint previously passed `PONG` and a synthetic set/get/delete round trip. No institutional data was involved. In this continuation the runtime variables were not available in the sandbox, so no live authenticated Express request or live worker execution was performed. The previous metadata and direct REST checks do not substitute for those application-level tests.

`backend/tests/live.integration.ts` and `backend`'s `npm run test:live` command now provide a bounded synthetic integration test. When explicitly enabled in GitHub Actions, the harness verifies a server-side PostgreSQL connection, an Upstash synthetic set/get/delete probe, synthetic teacher login, project-accountability record create/read, finance-module role denial, and allowlisted worker jobs for success/idempotency, retry and terminal-history retention, and stale-running recovery. The worker's notification side effects are database rows only; no external delivery integration is invoked. Successful jobs, synthetic notifications/records/audits, the synthetic user and the Redis probe are cleaned up. It retains the terminal synthetic failure job for audit and reports its identifier.

The manual-only workflow is `.github/workflows/test.yml`. It is restricted to `implementation/gw-innovate-complete-platform`; repository secrets are exposed only in the final live-test step, after checkout, dependency installation and builds. Set the workflow input `confirm_live_synthetic_checks` to `true`. No live run has been triggered, so authenticated API and live worker behavior remain **pending and unverified** until the user runs it and reviews its result.

**GitHub dispatch constraint:** the repository default branch is `main`, and GitHub requires a `workflow_dispatch` workflow file to exist on the default branch before it can be dispatched. This workflow is intentionally only on the implementation branch, and this task does not modify `main` or merge PR #3. Therefore, the Run workflow control will not be available yet. The user must authorize a way to place this workflow on the default branch (for example, a separate approved change) before the requested manual run can occur; do not merge or copy it to `main` without that authorization.

The repository worker uses Supabase/PostgreSQL as the durable job source and Upstash Redis for temporary `SET NX EX` locks. It does not use QStash. Worker unit tests use fake database and Redis adapters and are not live service verification. No real notifications were sent.

No credential values are stored in the repository, test source, or this document. Secret values are not printed by the live harness.

## Backups and restore

The Supabase organization is on the Free plan. Supabase documentation says automatic daily database backups and PITR are not included on Free. No separate isolated restoration target was available, and no restore was attempted; restoration is **unverified**. Do not claim native scheduled backup/PITR or successful restore coverage for this project. Maintain an independent export/backup procedure and test restoration in an isolated environment before production reliance. [1] [2] [3]

## References

[1]: https://supabase.com/docs/guides/platform/backups "Supabase Database Backups documentation"
[2]: https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery "Supabase Point-in-Time Recovery documentation"
[3]: https://supabase.com/pricing "Supabase pricing and plan comparison"
[4]: https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy "Supabase RLS Enabled No Policy linter"
