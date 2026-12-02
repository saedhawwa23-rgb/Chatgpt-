-- GW INNOVATE backend-only RLS baseline.
-- No client policies are created intentionally: browser/API clients cannot
-- access these tables directly. The trusted backend uses its server-side
-- PostgreSQL connection and remains the sole application data path.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'gw_person',
    'gw_role',
    'gw_person_role',
    'gw_project',
    'gw_idea',
    'gw_requisition',
    'gw_audit_event',
    'gw_outbox_event',
    'gw_record',
    'gw_notification',
    'gw_scheduled_escalation',
    'gw_integration_cursor',
    'gw_scheduled_job',
    'gw_job_execution'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
  END LOOP;
END
$$;
