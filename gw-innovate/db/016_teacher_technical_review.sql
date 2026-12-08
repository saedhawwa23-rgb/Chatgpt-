BEGIN;
ALTER TABLE public.gw_technology_review
  ADD COLUMN assigned_reviewer_id uuid REFERENCES public.gw_person(id),
  ADD COLUMN assigned_at timestamptz,
  ADD COLUMN feasibility_assessment text,
  ADD COLUMN recommendation text CHECK (recommendation IN ('approval','rejection','revision')),
  ADD COLUMN decision_reason text,
  ADD COLUMN required_materials jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(required_materials) = 'array'),
  ADD COLUMN required_laboratories jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(required_laboratories) = 'array'),
  ADD COLUMN technical_support jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(technical_support) = 'array');
CREATE INDEX gw_technology_review_assignment_idx ON public.gw_technology_review(assigned_reviewer_id, decision, created_at DESC);
REVOKE ALL PRIVILEGES ON TABLE public.gw_technology_review FROM PUBLIC, anon, authenticated, service_role;
COMMIT;
