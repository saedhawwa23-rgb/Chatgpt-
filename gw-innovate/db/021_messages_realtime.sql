BEGIN;

-- Realtime projection for the persisted communication-message records.
-- The application remains authoritative over authorization and message writes;
-- this table only supplies a stable Postgres change stream for configured clients.
CREATE TABLE IF NOT EXISTS public.gw_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_key text NOT NULL UNIQUE,
  conversation_key text NOT NULL,
  sender_id uuid NOT NULL REFERENCES public.gw_person(id),
  text text NOT NULL DEFAULT '',
  attachment_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  sent_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (length(text) <= 10000),
  CHECK (jsonb_typeof(attachment_ids) = 'array')
);

CREATE INDEX IF NOT EXISTS gw_messages_conversation_sent_idx
  ON public.gw_messages(conversation_key, sent_at, id);

ALTER TABLE public.gw_messages REPLICA IDENTITY FULL;

CREATE OR REPLACE FUNCTION public.sync_communication_message_to_realtime()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.module = 'communication-message' THEN
    INSERT INTO public.gw_messages(message_key, conversation_key, sender_id, text, attachment_ids, sent_at)
    VALUES (
      NEW.record_key,
      NEW.payload->>'conversationKey',
      (NEW.payload->>'senderId')::uuid,
      COALESCE(NEW.payload->>'text', ''),
      COALESCE(NEW.payload->'attachmentIds', '[]'::jsonb),
      COALESCE((NEW.payload->>'sentAt')::timestamptz, NEW.created_at)
    )
    ON CONFLICT (message_key) DO UPDATE SET
      conversation_key = EXCLUDED.conversation_key,
      sender_id = EXCLUDED.sender_id,
      text = EXCLUDED.text,
      attachment_ids = EXCLUDED.attachment_ids,
      sent_at = EXCLUDED.sent_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS gw_record_communication_message_realtime ON public.gw_record;
CREATE TRIGGER gw_record_communication_message_realtime
AFTER INSERT OR UPDATE OF module, record_key, payload ON public.gw_record
FOR EACH ROW EXECUTE FUNCTION public.sync_communication_message_to_realtime();

-- Supabase projects provide the supabase_realtime publication. Vanilla PostgreSQL
-- CI does not, so the migration is intentionally no-op there.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication WHERE pubname = 'supabase_realtime') THEN
    EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.gw_messages';
  END IF;
EXCEPTION WHEN duplicate_object THEN
  NULL;
END $$;

COMMIT;
