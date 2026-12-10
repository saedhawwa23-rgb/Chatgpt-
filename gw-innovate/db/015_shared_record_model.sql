BEGIN;

CREATE TABLE public.gw_shared_record (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_kind text NOT NULL CHECK (record_kind IN ('project','idea','request','task','contract','procurement')),
  system_slug text NOT NULL CHECK (system_slug IN (
    'leadership-governance','project-accountability','finance-administration','procurement-management',
    'supplier-market-intelligence','technology-department','innovation-incubation','student-teacher-network',
    'research-laboratories','project-resource-management','contracts-partnerships','startup-business-hub',
    'industry-opportunities','communication-reporting','analytics-transparency'
  )),
  entity_key text NOT NULL CHECK (length(entity_key) BETWEEN 1 AND 160),
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 200),
  owner_person_id uuid NOT NULL REFERENCES public.gw_person(id) ON DELETE RESTRICT,
  responsible_department text CHECK (responsible_department IS NULL OR length(responsible_department) BETWEEN 1 AND 160),
  status text NOT NULL CHECK (length(status) BETWEEN 1 AND 80),
  next_action text NOT NULL CHECK (length(next_action) BETWEEN 1 AND 500),
  deadline_at timestamptz,
  delay_reason text CHECK (delay_reason IS NULL OR length(delay_reason) <= 2000),
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(evidence_refs) = 'array'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid NOT NULL REFERENCES public.gw_person(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (system_slug, record_kind, entity_key)
);

CREATE TABLE public.gw_shared_record_handoff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_shared_record_id uuid NOT NULL REFERENCES public.gw_shared_record(id) ON DELETE RESTRICT,
  target_shared_record_id uuid NOT NULL REFERENCES public.gw_shared_record(id) ON DELETE RESTRICT,
  relationship text NOT NULL CHECK (length(relationship) BETWEEN 3 AND 80),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 160) UNIQUE,
  requested_by uuid NOT NULL REFERENCES public.gw_person(id) ON DELETE RESTRICT,
  action_required boolean NOT NULL DEFAULT false,
  recipient_person_id uuid REFERENCES public.gw_person(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('transferred','action-required')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source_shared_record_id <> target_shared_record_id),
  CHECK ((action_required AND recipient_person_id IS NOT NULL AND status = 'action-required') OR
         (NOT action_required AND recipient_person_id IS NULL AND status = 'transferred')),
  UNIQUE (source_shared_record_id, target_shared_record_id)
);

CREATE INDEX gw_shared_record_system_updated_idx ON public.gw_shared_record(system_slug, updated_at DESC);
CREATE INDEX gw_shared_record_owner_updated_idx ON public.gw_shared_record(owner_person_id, updated_at DESC);
CREATE INDEX gw_shared_record_deadline_idx ON public.gw_shared_record(deadline_at) WHERE deadline_at IS NOT NULL;
CREATE INDEX gw_shared_handoff_target_idx ON public.gw_shared_record_handoff(target_shared_record_id, created_at DESC);

ALTER TABLE public.gw_shared_record ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_shared_record_handoff ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_shared_record, public.gw_shared_record_handoff
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.reject_gw_shared_handoff_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'GW shared record handoffs are append-only';
END;
$$;
REVOKE ALL ON FUNCTION public.reject_gw_shared_handoff_mutation() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER gw_shared_handoff_no_update_delete
  BEFORE UPDATE OR DELETE ON public.gw_shared_record_handoff
  FOR EACH ROW EXECUTE FUNCTION public.reject_gw_shared_handoff_mutation();
CREATE TRIGGER gw_shared_handoff_no_truncate
  BEFORE TRUNCATE ON public.gw_shared_record_handoff
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_gw_shared_handoff_mutation();

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
