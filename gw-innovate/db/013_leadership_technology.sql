BEGIN;

CREATE TABLE public.gw_governance_decision (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_key text NOT NULL UNIQUE,
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 200),
  decision_type text NOT NULL CHECK (decision_type IN ('policy', 'approval', 'escalation')),
  description text NOT NULL CHECK (length(description) BETWEEN 3 AND 5000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'archived')),
  created_by uuid NOT NULL REFERENCES public.gw_person(id),
  activated_by uuid REFERENCES public.gw_person(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz,
  archived_at timestamptz
);

CREATE TABLE public.gw_technology_review (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idea_case_id uuid NOT NULL UNIQUE REFERENCES public.gw_domain_case(id) ON DELETE RESTRICT,
  idea_case_key text NOT NULL,
  submitted_by uuid NOT NULL REFERENCES public.gw_person(id),
  reviewer_id uuid REFERENCES public.gw_person(id),
  decision text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'technically_feasible', 'needs_revision')),
  comments text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX gw_governance_decision_status_idx ON public.gw_governance_decision(status, created_at DESC);
CREATE INDEX gw_technology_review_decision_idx ON public.gw_technology_review(decision, created_at DESC);

ALTER TABLE public.gw_governance_decision ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_technology_review ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_governance_decision, public.gw_technology_review
  FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
