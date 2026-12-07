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

The manual-only workflow is `.github/workflows/test.yml`. It permits runs on `main` and `implementation/gw-innovate-complete-platform`; repository secrets are exposed only in the final live-test step, after checkout, dependency installation and builds. Set the workflow input `confirm_live_synthetic_checks` to `true`. The workflow becomes dispatchable from `main` when this PR is merged. The live run remains **pending and unverified** until the user triggers it and reviews its result.

**GitHub dispatch constraint:** the repository default branch is `main`, and GitHub requires a `workflow_dispatch` workflow file to exist on the default branch before it can be dispatched. PR #3 includes the workflow and is authorized for merge; after it lands on `main`, select the `main` ref in Actions and dispatch it with `confirm_live_synthetic_checks=true`.

The repository worker uses Supabase/PostgreSQL as the durable job source and Upstash Redis for temporary `SET NX EX` locks. It does not use QStash. Worker unit tests use fake database and Redis adapters and are not live service verification. No real notifications were sent.

No credential values are stored in the repository, test source, or this document. Secret values are not printed by the live harness.

## Backups and restore

The Supabase organization is on the Free plan. Supabase documentation says automatic daily database backups and PITR are not included on Free. No separate isolated restoration target was available, and no restore was attempted; restoration is **unverified**. Do not claim native scheduled backup/PITR or successful restore coverage for this project. Maintain an independent export/backup procedure and test restoration in an isolated environment before production reliance. [1] [2] [3]

## References

[1]: https://supabase.com/docs/guides/platform/backups "Supabase Database Backups documentation"
[2]: https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery "Supabase Point-in-Time Recovery documentation"
[3]: https://supabase.com/pricing "Supabase pricing and plan comparison"
[4]: https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy "Supabase RLS Enabled No Policy linter"


## 2026-12-03 continuation boundary

The stale-JWT authorization fix was implemented and tested in commit `6c8a95608401829686cff1ef2c505d67dd8a40b9`; authorization uses current database roles after token identity verification. The fail-closed workflow-policy validator and unit tests were added in commit `5a48e92bd7477aa7ac6800f74a0ccf77c20c1c60`. Migration `db/007_domain_workflow_configuration.sql` adds policy, policy-audit, assignment/deadline, and document tables with deny-by-default client privileges, but it has not been applied to Supabase or any live database. No live service credentials were used in this continuation, so live API, worker, migration, backup, and restore behavior remain unverified.

## 2026-12-03 verification update — CI evidence

- **Complete (tested): CI migration path.** Runs [47178526167](https://github.com/saedhawwa23-rgb/Chatgpt-/actions/runs/47178526167) and [47178536348](https://github.com/saedhawwa23-rgb/Chatgpt-/actions/runs/47178536348) passed on commit [`c61c673`](https://github.com/saedhawwa23-rgb/Chatgpt-/commit/c61c673f9d2188c976d561d370461cf07a2eaf2). GitHub-hosted PostgreSQL applied migrations 001–007 and passed table, RLS, grant, assignment, and deadline assertions.
- **Complete (tested): Android release CI.** The same runs passed Expo prebuild and Gradle release APK compilation and uploaded `gw-innovate-android-apk-${GITHUB_SHA}`. Device/emulator testing is `UNVERIFIED`.
- **Complete (tested): cross-stack reusable checks.** Backend 36/36 tests, typecheck/build/audit; web typecheck/build/audit; mobile TypeScript/lint/Expo config/contract tests/audit all passed in CI.
- **UNVERIFIED: local service integration.** The sandbox lacks `docker`, `podman`, `psql`, `pg_dump`, `pg_restore`, `initdb`, and `postgres`, so local API/worker execution against Postgres, local backup/restore, and record/relationship/permission restoration checks were not run. No Supabase credentials were used.

## 2026-12-04 procurement and innovation CI boundary

Commit [`541e093`](https://github.com/saedhawwa23-rgb/Chatgpt-/commit/541e093d3c7bc4a04d0a1abc7895f095807b421d) adds the repository-defined Procurement Management API and client workspaces without changing live Supabase. The server owns the 12-stage sequence, role gates, required evidence, optimistic versions, and audit events; the web and mobile clients call the dedicated requisition endpoints. Innovation ideas at `Prototype Development` can create a Procurement Request through the server handoff route.

GitHub Actions run [`47354715897`](https://github.com/saedhawwa23-rgb/Chatgpt-/actions/runs/47354715897) passed the backend 38-test suite, web and mobile checks/audits, fresh PostgreSQL migrations 001–007 with RLS/grant/security assertions, and Android release compilation. This is CI evidence only: no migration was applied to the live Supabase project, no deployment was performed, and no local Postgres test was attempted.

The remaining integration boundary is institutional configuration: exact approver identities, budget thresholds, assignment/escalation timers, notification providers, external procurement/ERP adapters, and device/emulator runtime remain unverified or require institutional confirmation. Existing backup/restore and live worker limitations in this report remain unchanged.

## 2026-12-04 Session 3 boundary — Finance and Project Accountability

Session 3 adds Finance budget requests, budget decisions, expenditure records, procurement budget-check notifications, and Project Accountability task/evidence records through the existing backend repository abstraction. No new live Supabase migration was applied. The CI PostgreSQL path will validate the existing schema and security assertions; the new domain records use the established backend-only record/audit/notification boundary.

The core logic is locally tested at **41/41** backend tests. Fresh CI verification remains required after the feature commit for PostgreSQL security assertions and Android compilation. Exact institution-specific financial thresholds, approver assignments, external accounting integrations, and non-in-app notification providers remain unverified.

Session 3 CI completed successfully in run [`47363711745`](https://github.com/saedhawwa23-rgb/Chatgpt-/actions/runs/47363711745) for commit [`9519e45`](https://github.com/saedhawwa23-rgb/Chatgpt-/commit/9519e455fa2ccdbac2990dfdc84ce5b571d6e2d7). The run passed backend/web/mobile checks, fresh PostgreSQL migrations 001–007 and security assertions, and Android release compilation. No live Supabase migration occurred.


## 2026-12-07 Phase A — current-main integration correction

This entry supersedes any older schema-count, migration-pending, or feature-branch statements above where they conflict with the current repository state. Current `main` is `52bc78db659ff288da58b978c91c09c90c79a294`; CI run [47898648302](https://github.com/saedhawwa23-rgb/Chatgpt-/actions/runs/47898648302) passed on that exact commit. Its fresh PostgreSQL job applied migrations 001–014 and passed security assertions and the PostgreSQL analytics integration test. This is CI evidence, not a live migration or authenticated production integration test.

The last recorded live Supabase verification remains dated 2026-12-02. Later feature and migration changes, including attachment and registration work, do not inherit that live verification. Current live status of those later schema objects, attachment storage/bucket policies, malware scanning, and production API behavior is **UNVERIFIED** unless separately evidenced. No credentials were used and no live Supabase operation was performed in this audit.

The current main-head CI run also passed backend, web, mobile and Android release-build jobs. It does not demonstrate physical-device behavior, accessibility conformance, backup restoration, external message delivery, malware scanning, or real-time messaging. For service decisions and further scope, see [`PHASE_A_AUDIT.md`](PHASE_A_AUDIT.md). No deployment or merge was performed.
