BEGIN;

ALTER TABLE public.gw_domain_case ADD COLUMN IF NOT EXISTS assigned_person_id uuid REFERENCES public.gw_person(id), ADD COLUMN IF NOT EXISTS deadline_at timestamptz;
ALTER TABLE public.gw_domain_case DROP CONSTRAINT IF EXISTS gw_domain_case_state_check;
ALTER TABLE public.gw_domain_case ADD CONSTRAINT gw_domain_case_state_check CHECK (state ~ '^[a-z][a-z0-9_-]{0,63}$');

CREATE TABLE public.gw_workflow_policy (
  system_slug text PRIMARY KEY CHECK (system_slug IN ('leadership-governance','project-accountability','finance-administration','procurement-management','supplier-market-intelligence','technology-department','innovation-incubation','student-teacher-network','research-laboratories','project-resource-management','contracts-partnerships','startup-business-hub','industry-opportunities','communication-reporting','analytics-transparency')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0), active boolean NOT NULL DEFAULT false,
  policy jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(policy) = 'object'), updated_by uuid REFERENCES public.gw_person(id), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gw_workflow_policy_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), system_slug text NOT NULL REFERENCES public.gw_workflow_policy(system_slug), version integer NOT NULL CHECK (version > 0), actor_person_id uuid NOT NULL REFERENCES public.gw_person(id), action text NOT NULL CHECK (action IN ('created','updated','activated','deactivated')), policy_snapshot jsonb NOT NULL CHECK (jsonb_typeof(policy_snapshot) = 'object'), evidence_hash text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (system_slug, version)
);
CREATE TABLE public.gw_domain_document (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES public.gw_domain_case(id) ON DELETE RESTRICT, file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 240), content_type text NOT NULL CHECK (length(content_type) BETWEEN 1 AND 160), byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760), content_hash text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'), content bytea NOT NULL, uploaded_by uuid NOT NULL REFERENCES public.gw_person(id), created_at timestamptz NOT NULL DEFAULT now(), CHECK (octet_length(content) = byte_size)
);
CREATE INDEX gw_domain_case_assignment_due_idx ON public.gw_domain_case(assigned_person_id, deadline_at) WHERE assigned_person_id IS NOT NULL AND deadline_at IS NOT NULL;
CREATE INDEX gw_domain_document_case_created_idx ON public.gw_domain_document(case_id, created_at DESC);
CREATE INDEX gw_workflow_policy_audit_system_version_idx ON public.gw_workflow_policy_audit(system_slug, version DESC);
ALTER TABLE public.gw_workflow_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_workflow_policy_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_domain_document ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_workflow_policy, public.gw_workflow_policy_audit, public.gw_domain_document FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
