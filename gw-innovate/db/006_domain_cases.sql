BEGIN;

CREATE TABLE public.gw_domain_case (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  system_slug text NOT NULL CHECK (system_slug IN (
    'leadership-governance', 'project-accountability', 'finance-administration',
    'procurement-management', 'supplier-market-intelligence', 'technology-department',
    'innovation-incubation', 'student-teacher-network', 'research-laboratories',
    'project-resource-management', 'contracts-partnerships', 'startup-business-hub',
    'industry-opportunities', 'communication-reporting', 'analytics-transparency'
  )),
  case_key text NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 160),
  state text NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'submitted')),
  data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(data) = 'object'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  owner_person_id uuid NOT NULL REFERENCES public.gw_person(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (system_slug, case_key)
);

CREATE TABLE public.gw_domain_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES public.gw_domain_case(id) ON DELETE RESTRICT,
  version integer NOT NULL CHECK (version > 0),
  event_type text NOT NULL,
  actor_person_id uuid NOT NULL REFERENCES public.gw_person(id),
  from_state text,
  to_state text,
  reason text,
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, version)
);

CREATE TABLE public.gw_domain_case_link (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_case_id uuid NOT NULL REFERENCES public.gw_domain_case(id) ON DELETE RESTRICT,
  target_case_id uuid NOT NULL REFERENCES public.gw_domain_case(id) ON DELETE RESTRICT,
  relationship text NOT NULL CHECK (length(relationship) BETWEEN 3 AND 80),
  actor_person_id uuid NOT NULL REFERENCES public.gw_person(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source_case_id <> target_case_id),
  UNIQUE (source_case_id, target_case_id, relationship)
);

CREATE INDEX gw_domain_case_system_updated_idx ON public.gw_domain_case(system_slug, updated_at DESC);
CREATE INDEX gw_domain_case_owner_updated_idx ON public.gw_domain_case(owner_person_id, updated_at DESC);
CREATE INDEX gw_domain_event_case_version_idx ON public.gw_domain_event(case_id, version ASC);
CREATE INDEX gw_domain_case_link_source_idx ON public.gw_domain_case_link(source_case_id, created_at DESC);
CREATE INDEX gw_domain_case_link_target_idx ON public.gw_domain_case_link(target_case_id, created_at DESC);

ALTER TABLE public.gw_domain_case ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_domain_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_domain_case_link ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.gw_domain_case, public.gw_domain_event, public.gw_domain_case_link
  FROM PUBLIC, anon, authenticated, service_role;

-- Append-only evidence and relationship history; application writes go through the trusted backend.
CREATE OR REPLACE FUNCTION public.reject_gw_domain_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'GW domain evidence is append-only';
END;
$$;
REVOKE ALL ON FUNCTION public.reject_gw_domain_event_mutation() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER gw_domain_event_no_update_delete
  BEFORE UPDATE OR DELETE ON public.gw_domain_event
  FOR EACH ROW EXECUTE FUNCTION public.reject_gw_domain_event_mutation();
CREATE TRIGGER gw_domain_event_no_truncate
  BEFORE TRUNCATE ON public.gw_domain_event
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_gw_domain_event_mutation();
CREATE TRIGGER gw_domain_case_link_no_update_delete
  BEFORE UPDATE OR DELETE ON public.gw_domain_case_link
  FOR EACH ROW EXECUTE FUNCTION public.reject_gw_domain_event_mutation();
CREATE TRIGGER gw_domain_case_link_no_truncate
  BEFORE TRUNCATE ON public.gw_domain_case_link
  FOR EACH STATEMENT EXECUTE FUNCTION public.reject_gw_domain_event_mutation();

-- Domain changes use the existing PostgreSQL outbox within the same transaction.
-- Future public objects created by postgres remain backend-only, including functions.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
