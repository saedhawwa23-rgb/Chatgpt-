# GW INNOVATE security posture

Last verified: 2026-12-02 against Supabase project `nplzikliinnukqldnnal`.

## Database access boundary

The 14 protected tables are `gw_person`, `gw_role`, `gw_person_role`, `gw_project`, `gw_idea`, `gw_requisition`, `gw_audit_event`, `gw_outbox_event`, `gw_record`, `gw_notification`, `gw_scheduled_escalation`, `gw_integration_cursor`, `gw_scheduled_job`, and `gw_job_execution`.

Migration `005_backend_only_grants.sql` revokes all table privileges from `PUBLIC`, `anon`, `authenticated`, and `service_role`. It also removes default table and sequence grants for future public objects created by `postgres`. The migration is mounted by Compose after migrations 001–004. RLS is enabled on all 14 tables; there are intentionally no client policies.

Live SQL checks confirmed that `PUBLIC`, `anon`, `authenticated`, and `service_role` have no table privileges across SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, or TRIGGER for these tables. Direct Supabase REST tests with the project's publishable key attempted GET and synthetic POST on each table. All 28 requests returned HTTP 401 with PostgreSQL permission code `42501`; no rows were returned and no synthetic records were written.

The Supabase security linter currently reports 14 informational `RLS Enabled No Policy` findings, one for each GW table. This is the intended deny-by-default configuration: the application roles also lack database grants, and no client policy is present. The live REST denials and SQL grants checks are the evidence for the access boundary; do not add permissive policies merely to silence this informational lint. [4]

The tables are owned by `postgres`. That role has CRUD access and `BYPASSRLS`, and RLS is not forced. This is the current server-side backend connection and must remain secret, server-only, and unavailable to browser or Android builds. Database RLS therefore does not constrain this owner connection. Request authentication and institutional role checks remain enforced in the Express API; database grants provide the separate barrier against direct public/client access. Do not add permissive authenticated-user policies without an explicitly reviewed architecture change.

The web source contains no Supabase database client or server credential. The live check found no public Storage buckets. The previous exposure review found no Storage policies or custom public functions. Recheck Storage, functions, and grants whenever new Supabase objects are added.

## Residual default-privilege risk

Live inspection shows broader defaults for future public objects created by `supabase_admin`: tables default to `postgres`, `anon`, `authenticated`, and `service_role` privileges; sequences also default to those roles, and functions default to EXECUTE for them. The current `postgres` migration role cannot alter defaults owned by `supabase_admin` because it lacks membership in that role. Migration 005 only hardens objects created by `postgres`. Create future application tables using the controlled `postgres` migration role and audit grants after schema changes; do not assume migration 005 governs objects created by `supabase_admin`.

## Worker safety

The worker uses PostgreSQL as the durable queue and Upstash Redis only for temporary distributed locks. `gw_scheduled_job.idempotency_key` is unique. A job's effect, successful completion, and successful attempt history are committed in one database transaction. Failed job state and failed attempt history are also finalized atomically. A unique `(job_id, attempt)` index prevents duplicate history entries for one attempt. The worker must not send real notifications during synthetic verification.

The opt-in live harness scopes every worker poll and terminal stale-job sweep to explicitly inserted synthetic job UUIDs. GitHub Actions exposes the four runtime repository secrets only on that workflow's live integration step; checkout, installs, unit tests, typechecks, and builds receive no runtime secrets. The harness suppresses exception detail, uses synthetic identities and notification rows, and reports only non-secret status and the retained synthetic failure job ID. GitHub requires a `workflow_dispatch` workflow to exist on the default branch; this workflow is currently confined to the implementation branch and cannot be manually triggered until a separately approved default-branch change makes it available. No such change is included here.

## Backups and recovery

The target Supabase organization reports the Free plan. Supabase's current documentation says automatic daily database backups and PITR are not included on Free; restore execution was not tested because no isolated restore target was available. Treat managed backup/PITR coverage and restoration readiness as **unverified/unavailable on the current plan**, not as a completed recovery control. A separately maintained export/backup process and an isolated restore drill remain necessary before production reliance. [1] [2] [3]

## References

[1]: https://supabase.com/docs/guides/platform/backups "Supabase Database Backups documentation"
[2]: https://supabase.com/docs/guides/platform/manage-your-usage/point-in-time-recovery "Supabase Point-in-Time Recovery documentation"
[3]: https://supabase.com/pricing "Supabase pricing and plan comparison"
[4]: https://supabase.com/docs/guides/database/database-linter?lint=0008_rls_enabled_no_policy "Supabase RLS Enabled No Policy linter"
