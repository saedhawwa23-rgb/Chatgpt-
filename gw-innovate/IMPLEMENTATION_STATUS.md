# GW INNOVATE implementation status

## Current feature-branch snapshot

This branch carries the typed-intake implementation from the unmerged prior work and adds a dedicated Expo/React Native client at `android-app/`. The API exposes all 15 server-defined systems, schema-validated case create/edit/submit operations, append-only case history, authorized cross-system links, server-provided role availability, and authenticated notifications. The web client consumes these APIs; the mobile client includes login, dynamic forms, case/project screens, history, links, account settings, and a polling inbox. The mobile API origin is institution-supplied rather than hard-coded.

On this branch, backend tests passed **23/23**, backend typecheck/build passed, web typecheck/build passed, and the mobile TypeScript check and Expo lint passed. The Expo SDK compatibility check passed. The initial mobile audit found three moderate Expo-tooling advisories; instead of downgrading Expo, a narrowly scoped override pins `@expo/fingerprint`'s `minimatch` to patched version `11.0.8`. The resulting mobile audit reports **0 vulnerabilities** while retaining Expo SDK 58.

`.github/workflows/android-build.yml` generates the Android project with Expo and runs `assembleRelease` on GitHub Actions, then uploads the APK artifact. No APK or successful Action run is claimed until that workflow actually succeeds. No local Gradle or Android build was run. PR #4 and its stopped review remain untouched; this feature branch is not merged or deployed.

The 15 systems are **not represented as fully operational end-to-end institutional workflows**. Typed intake, drafts, submission, history and case links are implemented, but advanced approval/assignment/escalation transitions return HTTP 409 until approved policies and responsible authorities are configured. This constraint is deliberate and uses `[INSTITUTIONAL CONFIRMATION REQUIRED]`; backend-only PostgreSQL access remains in place, with no MongoDB or Supabase Auth. Backup/restore and live-worker verification are not asserted by this snapshot.

This increment continues the existing vertical slice on `implementation/gw-innovate-complete-platform`. It does not replace the USMAN AND UMAR Android application, modify `main`, merge PR #3, or deploy.

## Implemented and verified

The backend uses a PostgreSQL connection pool and repository abstraction in production. Authentication uses email/password verification with scrypt hashes and signed, expiring bearer tokens; the old `x-gw-user` development header is rejected. Server-side role checks gate institutional modules and procurement approval transitions.

The API provides a generic record workflow across the 15 institutional modules, project-accountability and innovation/idea coverage, an authenticated role-checked single-record read by key, an audited sequential 12-stage procurement state machine, optimistic version checks, and notifications. Domain-specific acceptance criteria and forms remain outside this generic workflow.

Migration `005_backend_only_grants.sql` applies backend-only deny-by-default grants for the 14 GW tables, removes default table/sequence grants for future `postgres`-owned public objects, and adds a unique `(job_id, attempt)` execution-history index. `gw_scheduled_job.idempotency_key` is already unique in migration 003. Compose mounts migration 005, which has been applied to the live Supabase project.

Live verification confirmed that all 14 tables have RLS enabled with no client policies. `PUBLIC`, `anon`, `authenticated`, and `service_role` have no table privileges, while the backend's `postgres` role has CRUD access and `BYPASSRLS`. Direct REST GET and synthetic POST attempts were denied for every table (28/28, HTTP 401, PostgreSQL permission code `42501`). The web client contains no direct Supabase data client or database secret. Supabase's 14 informational `RLS Enabled No Policy` lint findings match this intentional deny-by-default design.

The polling worker now supports injected dependencies for deterministic tests, Redis lock cleanup, atomic job-effect/completion/history commits, atomic failure/history finalization, bounded retries, unique attempt history, and stale-running lease recovery. Its optional `jobIdAllowlist` scopes both stale-job cleanup and normal polling; production startup leaves it unset. Unit tests assert both query scopes. The opt-in live harness uses this scope for every synthetic worker run.

Backend regression tests passed **13/13**. Backend typecheck/build and frontend typecheck/build passed. Application tests cover bearer auth, record persistence and bounded key reads, project and idea modules, role denial, procurement, and audit evidence. Live SQL checks covered database ownership, RLS and grants. See `backend/tests/README.md` and `SECURITY.md`.

## Verification not completed

The sandbox did not have runtime database, Upstash, or JWT variables mounted, and GitHub secret values were not accessible to this environment. `backend/tests/live.integration.ts` and `npm run test:live` were added for authenticated Express login, synthetic project-accountability CRUD and role denial, Upstash connectivity, and allowlisted worker success/idempotency, retry/terminal-history retention, and stale-running recovery. The live tests have not run; these behaviors remain **unverified**. The earlier Upstash PONG and synthetic set/get/delete check does not verify the worker.

`.github/workflows/test.yml` is manual-only, permits `main` and the implementation branch, runs normal backend/frontend tests and builds first, and passes repository secrets only to the final live-test step. GitHub requires `workflow_dispatch` workflow files to exist on the default branch before they can be manually dispatched. PR #3 is authorized for merge, after which the workflow can be triggered against `main` with `confirm_live_synthetic_checks=true`.

The organization is on the Supabase Free plan. Automatic daily backups and PITR are not included. No isolated restoration target was available, so restore execution is **unverified**. The `supabase_admin` role's broader default grants are a residual risk: future tables, sequences, and functions created under that role receive grants to client/service roles, and `postgres` cannot alter those defaults. See `SECURITY.md` and `INTEGRATION_STATUS.md`.

## Remaining risks and blockers

Before relying on the live worker, trigger the workflow on `main` with `confirm_live_synthetic_checks=true`. Review the successful API/worker assertions and retained terminal-failure job identifier. Successful synthetic artifacts are cleaned up; no external notifications are sent.

Backend dependency installation reports four audit findings: one moderate (`@vitest/mocker`), one high (`zod`), and two critical (`tinypool`, `vitest`). `npm audit` indicates fixes require major-version upgrades. Review and remediate these separately without weakening tests. Do not interpret local in-memory tests or Supabase metadata checks as the new live integration test.

Domain-specific project/idea workflows, institutional forms and procurement rules, identity-provider choice, notification provider, retention policy, and named approvers still require institutional decisions. Email/push delivery and external ERP/OpenProject/Leihs adapters are not verified complete.

The existing repository's Android implementation is on separate feature branches and was not copied or changed. No merge or deployment was performed. A verified APK requires a separately approved Android integration boundary and source.


## 2026-12-03 continuation evidence

- Phase 0: restored `feature/gw-innovate-expo-mobile-platform` at expected starting HEAD `ea1ec0d572ff7968d495900d1323a5c9f796bfd9`; the working tree was clean before this continuation. The stale-JWT fix was **missing** at inspection; the fail-closed workflow policy file was **missing** at inspection.
- Phase 1: **Complete (tested)** in commit `6c8a95608401829686cff1ef2c505d67dd8a40b9`. API authentication now verifies the bearer token identity, reloads the active person, and replaces JWT role/identity claims with current database values before authorization. Regression coverage proves both privilege downgrade and role revocation deny access. `npm test`: 35/35 passed, exit 0; `npm run typecheck`: exit 0; `npm run build`: exit 0.
- Policy foundation: **Partial** in commit `5a48e92bd7477aa7ac6800f74a0ccf77c20c1c60`. `workflowPolicy.ts` validates configured roles, transitions, deadlines and escalation roles and fails closed for inactive, missing, unconfigured, or unauthorized transitions. Unit tests: 11 passed, included in the 35/35 backend result. Migration `007_domain_workflow_configuration.sql` is written but **not applied**. Admin policy CRUD, persistence-backed policy loading, and production transition execution remain unfinished and require institutional confirmation.
- CI: `reusable-checks.yml` now covers backend, web, and mobile checks; `android-build.yml` calls it before the APK job. Web typecheck/build and mobile TypeScript/lint/Expo config/audit all passed locally with exit 0. Native Android release compilation is **UNVERIFIED** because no Android SDK tools are installed in this sandbox.
- Current branch remains unmerged and undeployed. No live database migration, live worker run, backup restore, or Android release build is claimed by this continuation.
