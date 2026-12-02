-- Backend-only security hardening for the 14 GW INNOVATE institutional tables.
-- There are intentionally no client policies; only the trusted server-side
-- PostgreSQL owner connection is expected to access the records.
-- Default-ACL changes below apply to objects created by postgres only; they do
-- not override Supabase defaults owned by supabase_admin. See SECURITY.md.
-- Live API/worker checks are opt-in via .github/workflows/test.yml; they use
-- synthetic records and never deliver external notifications.
BEGIN;

REVOKE ALL PRIVILEGES ON TABLE
  public.gw_person,
  public.gw_role,
  public.gw_person_role,
  public.gw_project,
  public.gw_idea,
  public.gw_requisition,
  public.gw_audit_event,
  public.gw_outbox_event,
  public.gw_record,
  public.gw_notification,
  public.gw_scheduled_escalation,
  public.gw_integration_cursor,
  public.gw_scheduled_job,
  public.gw_job_execution
FROM PUBLIC, anon, authenticated, service_role;

-- Future public tables created by the trusted migration role must not inherit
-- Supabase's default client grants. Fresh installations use postgres as owner.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;

-- A scheduled job can be claimed only once per attempt. This also makes
-- execution history idempotent if a worker is restarted during a claim.
CREATE UNIQUE INDEX IF NOT EXISTS gw_job_execution_job_attempt_unique_idx
  ON public.gw_job_execution(job_id, attempt);

COMMIT;
