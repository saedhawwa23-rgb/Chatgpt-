BEGIN;

-- Realtime is a read projection. Conversation writes remain server-authoritative through gw_record.
ALTER TABLE public.gw_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_messages FROM PUBLIC, anon, authenticated, service_role;

-- Supabase clients may subscribe only to messages in conversations where the
-- JWT subject is a recorded participant. Custom-JWT backend callers do not use
-- this table directly. current_setting also keeps CI PostgreSQL portable.
DROP POLICY IF EXISTS gw_messages_participant_select ON public.gw_messages;
CREATE POLICY gw_messages_participant_select
  ON public.gw_messages
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.gw_conversation c
      JOIN public.gw_conversation_participant cp ON cp.conversation_id = c.id
      WHERE c.conversation_key = gw_messages.conversation_key
        AND cp.person_id::text = current_setting('request.jwt.claim.sub', true)
    )
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.gw_messages';
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END IF;
END $$;

COMMIT;
