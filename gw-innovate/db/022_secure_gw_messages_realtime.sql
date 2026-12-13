BEGIN;

ALTER TABLE public.gw_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_messages
  FROM PUBLIC, anon, authenticated, service_role;

-- Client subscriptions use anon keys and do not establish a Supabase-authenticated
-- participant identity. With client table grants revoked, do not publish message
-- rows to client Realtime subscribers.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_catalog.pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'gw_messages'
  ) THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime DROP TABLE public.gw_messages';
  END IF;
END;
$$;

COMMIT;
