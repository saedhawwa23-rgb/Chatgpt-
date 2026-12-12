BEGIN;

ALTER TABLE public.gw_domain_case
  DROP CONSTRAINT IF EXISTS gw_domain_case_state_check;
ALTER TABLE public.gw_domain_case
  ADD CONSTRAINT gw_domain_case_state_check CHECK (state IN ('draft', 'submitted', 'under_review', 'revision_requested', 'technically_approved', 'technically_rejected'));
ALTER TABLE public.gw_domain_case
  ADD COLUMN IF NOT EXISTS review_cycle integer NOT NULL DEFAULT 0 CHECK (review_cycle >= 0),
  ADD COLUMN IF NOT EXISTS submission_idempotency_key uuid;
CREATE UNIQUE INDEX IF NOT EXISTS gw_domain_case_submission_idempotency_idx
  ON public.gw_domain_case(owner_person_id, submission_idempotency_key)
  WHERE submission_idempotency_key IS NOT NULL;

ALTER TABLE public.gw_technology_review
  DROP CONSTRAINT IF EXISTS gw_technology_review_decision_check;
ALTER TABLE public.gw_technology_review
  ADD CONSTRAINT gw_technology_review_decision_check CHECK (decision IN ('pending', 'technically_feasible', 'needs_revision', 'technically_rejected'));
ALTER TABLE public.gw_technology_review
  ADD CONSTRAINT gw_technology_review_decision_reason_check
  CHECK (decision = 'pending' OR (decision_reason IS NOT NULL AND length(trim(decision_reason)) >= 3));

ALTER TABLE public.gw_domain_case ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_technology_review ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_domain_case, public.gw_technology_review FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
