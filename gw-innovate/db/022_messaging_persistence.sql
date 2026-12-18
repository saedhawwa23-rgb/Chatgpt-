BEGIN;

-- Dedicated relational persistence projection. Writes remain server-only through gw_record.
CREATE TABLE public.gw_conversation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_key text NOT NULL UNIQUE,
  conversation_type text NOT NULL CHECK (conversation_type IN ('direct','project','department','mentorship')),
  title text NOT NULL,
  project_key text,
  idea_key text,
  created_by uuid NOT NULL REFERENCES public.gw_person(id),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);

CREATE TABLE public.gw_conversation_participant (
  conversation_id uuid NOT NULL REFERENCES public.gw_conversation(id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES public.gw_person(id),
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, person_id)
);

CREATE TABLE public.gw_persisted_message (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_key text NOT NULL UNIQUE,
  conversation_id uuid NOT NULL REFERENCES public.gw_conversation(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.gw_person(id),
  text text NOT NULL DEFAULT '',
  attachment_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(attachment_ids) = 'array'),
  idempotency_key uuid NOT NULL UNIQUE,
  sent_at timestamptz NOT NULL,
  CHECK (length(text) <= 10000)
);
CREATE INDEX gw_persisted_message_conversation_sent_idx ON public.gw_persisted_message(conversation_id, sent_at, id);
CREATE INDEX gw_conversation_participant_person_idx ON public.gw_conversation_participant(person_id, conversation_id);

ALTER TABLE public.gw_conversation ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_conversation_participant ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_persisted_message ENABLE ROW LEVEL SECURITY;
-- No client policies: all access is mediated by the authenticated backend and its server connection.
REVOKE ALL PRIVILEGES ON TABLE public.gw_conversation, public.gw_conversation_participant, public.gw_persisted_message FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.sync_gw_messaging_projection()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid uuid; participant text; ik uuid;
BEGIN
  IF NEW.module = 'communication-conversation' THEN
    INSERT INTO public.gw_conversation(conversation_key, conversation_type, title, project_key, idea_key, created_by, created_at, updated_at)
    VALUES (NEW.record_key, NEW.payload->>'type', COALESCE(NEW.payload->>'title','Conversation'), NEW.payload->>'projectKey', NEW.payload->>'ideaKey', NEW.created_by, COALESCE((NEW.payload->>'createdAt')::timestamptz,NEW.created_at), COALESCE((NEW.payload->>'updatedAt')::timestamptz,NEW.updated_at))
    ON CONFLICT (conversation_key) DO UPDATE SET conversation_type=EXCLUDED.conversation_type,title=EXCLUDED.title,project_key=EXCLUDED.project_key,idea_key=EXCLUDED.idea_key,updated_at=EXCLUDED.updated_at
    RETURNING id INTO cid;
    DELETE FROM public.gw_conversation_participant WHERE conversation_id=cid;
    FOR participant IN SELECT jsonb_array_elements_text(COALESCE(NEW.payload->'participantIds','[]'::jsonb)) LOOP
      INSERT INTO public.gw_conversation_participant(conversation_id,person_id) VALUES(cid,participant::uuid) ON CONFLICT DO NOTHING;
    END LOOP;
  ELSIF NEW.module = 'communication-message' THEN
    SELECT id INTO cid FROM public.gw_conversation WHERE conversation_key=NEW.payload->>'conversationKey';
    IF cid IS NULL THEN RAISE EXCEPTION 'message conversation projection missing'; END IF;
    ik := COALESCE(NULLIF(NEW.payload->>'idempotencyKey','')::uuid, gen_random_uuid());
    INSERT INTO public.gw_persisted_message(message_key,conversation_id,sender_id,text,attachment_ids,idempotency_key,sent_at)
    VALUES(NEW.record_key,cid,(NEW.payload->>'senderId')::uuid,COALESCE(NEW.payload->>'text',''),COALESCE(NEW.payload->'attachmentIds','[]'::jsonb),ik,COALESCE((NEW.payload->>'sentAt')::timestamptz,NEW.created_at))
    ON CONFLICT (message_key) DO UPDATE SET text=EXCLUDED.text,attachment_ids=EXCLUDED.attachment_ids,sent_at=EXCLUDED.sent_at;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER gw_record_messaging_projection
AFTER INSERT OR UPDATE OF module,record_key,payload ON public.gw_record
FOR EACH ROW WHEN (NEW.module IN ('communication-conversation','communication-message'))
EXECUTE FUNCTION public.sync_gw_messaging_projection();

-- Backfill existing record-backed messaging data in order.
DO $$
DECLARE r record; participant text; cid uuid; ik uuid;
BEGIN
  FOR r IN SELECT * FROM public.gw_record WHERE module='communication-conversation' LOOP
    INSERT INTO public.gw_conversation(conversation_key,conversation_type,title,project_key,idea_key,created_by,created_at,updated_at)
    VALUES(r.record_key,r.payload->>'type',COALESCE(r.payload->>'title','Conversation'),r.payload->>'projectKey',r.payload->>'ideaKey',r.created_by,COALESCE((r.payload->>'createdAt')::timestamptz,r.created_at),COALESCE((r.payload->>'updatedAt')::timestamptz,r.updated_at))
    ON CONFLICT(conversation_key) DO NOTHING RETURNING id INTO cid;
    IF cid IS NULL THEN SELECT id INTO cid FROM public.gw_conversation WHERE conversation_key=r.record_key; END IF;
    FOR participant IN SELECT jsonb_array_elements_text(COALESCE(r.payload->'participantIds','[]'::jsonb)) LOOP
      INSERT INTO public.gw_conversation_participant(conversation_id,person_id) VALUES(cid,participant::uuid) ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;
  FOR r IN SELECT * FROM public.gw_record WHERE module='communication-message' LOOP
    SELECT id INTO cid FROM public.gw_conversation WHERE conversation_key=r.payload->>'conversationKey';
    IF cid IS NOT NULL THEN
      ik := COALESCE(NULLIF(r.payload->>'idempotencyKey','')::uuid, gen_random_uuid());
      INSERT INTO public.gw_persisted_message(message_key,conversation_id,sender_id,text,attachment_ids,idempotency_key,sent_at)
      VALUES(r.record_key,cid,(r.payload->>'senderId')::uuid,COALESCE(r.payload->>'text',''),COALESCE(r.payload->'attachmentIds','[]'::jsonb),ik,COALESCE((r.payload->>'sentAt')::timestamptz,r.created_at))
      ON CONFLICT(message_key) DO NOTHING;
    END IF;
  END LOOP;
END $$;

COMMIT;
