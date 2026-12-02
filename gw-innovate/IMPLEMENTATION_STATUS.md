# GW INNOVATE implementation status

This increment continues the existing vertical slice on `implementation/gw-innovate-complete-platform`. It does not replace the USMAN AND UMAR Android application, modify `main`, merge PR #3, or deploy.

## Implemented and verified

The backend uses a PostgreSQL connection pool and repository abstraction in production. Authentication uses email/password verification with scrypt hashes and signed, expiring bearer tokens; the old `x-gw-user` development header is rejected. Server-side role checks gate institutional modules and procurement approval transitions.

The API provides a generic record workflow across the 15 institutional modules, project-accountability and innovation/idea coverage, an audited sequential 12-stage procurement state machine, optimistic version checks, and notifications. Domain-specific acceptance criteria and forms remain outside this generic workflow.

Migration `005_backend_only_grants.sql` applies backend-only deny-by-default grants for the 14 GW tables, removes default table/sequence grants for future `postgres`-owned public objects, and adds a unique `(job_id, attempt)` execution-history index. `gw_scheduled_job.idempotency_key` is already unique in migration 003. Compose mounts migration 005, which has been applied to the live Supabase project.

Live verification confirmed that all 14 tables have RLS enabled with no client policies. `PUBLIC`, `anon`, `authenticated`, and `service_role` have no table privileges, while the backend's `postgres` role has CRUD access and `BYPASSRLS`. Direct REST GET and synthetic POST attempts were denied for every table (28/28, HTTP 401, PostgreSQL permission code `42501`). The web client contains no direct Supabase data client or database secret. Supabase's 14 informational `RLS Enabled No Policy` lint findings match this intentional deny-by-default design.

The polling worker now supports injected dependencies for deterministic tests, Redis lock cleanup, atomic job-effect/completion/history commits, atomic failure/history finalization, bounded retries, unique attempt history, and stale-running lease recovery. The unit suite covers duplicate claim prevention and synthetic notification failures without sending notifications.

Backend regression tests passed **11/11**. Backend typecheck/build and frontend typecheck/build passed. Application tests cover bearer auth, record persistence, project and idea modules, role denial, procurement, and audit evidence. Live SQL checks covered database ownership, RLS and grants. See `backend/tests/README.md` and `SECURITY.md`.

## Verification not completed

The sandbox did not have runtime database, Upstash, or JWT variables mounted, and no saved-secret store was available in this environment. The authenticated Express login plus live record operation and the existing worker against live Supabase/Upstash therefore remain **unverified**. The earlier Upstash PONG and synthetic set/get/delete check is noted in `INTEGRATION_STATUS.md`; it does not verify the worker.

The organization is on the Supabase Free plan. Automatic daily backups and PITR are not included. No isolated restoration target was available, so restore execution is **unverified**. The `supabase_admin` role's broader default grants are a residual risk: future tables, sequences, and functions created under that role receive grants to client/service roles, and `postgres` cannot alter those defaults. See `SECURITY.md` and `INTEGRATION_STATUS.md`.

## Remaining risks and blockers

Before relying on the live worker, provision the approved database, Upstash, and JWT credentials to the runtime through an appropriate secure environment and run a bounded end-to-end test with synthetic jobs. Verify success, duplicate/idempotent handling, retry and retained terminal-failure behavior, and restart recovery. Clean up successful synthetic artifacts. Do not deliver real notifications.

Backend dependency installation reports four audit findings: one moderate (`@vitest/mocker`), one high (`zod`), and two critical (`tinypool`, `vitest`). `npm audit` indicates fixes require major-version upgrades. Review and remediate these separately without weakening tests. No dedicated live database integration test was available in the repository; do not interpret the local in-memory tests or Supabase metadata checks as that test.

Domain-specific project/idea workflows, institutional forms and procurement rules, identity-provider choice, notification provider, retention policy, and named approvers still require institutional decisions. Email/push delivery and external ERP/OpenProject/Leihs adapters are not verified complete.

The existing repository's Android implementation is on separate feature branches and was not copied or changed. No merge or deployment was performed. A verified APK requires a separately approved Android integration boundary and source.
