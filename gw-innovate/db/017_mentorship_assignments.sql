-- Phase E: canonical mentorship lifecycle schema. Policy defaults require institutional confirmation.
ALTER TABLE public.gw_mentorship_request ALTER COLUMN innovation_idea_key DROP NOT NULL;
ALTER TABLE public.gw_mentorship_request
  ADD COLUMN IF NOT EXISTS project_key text,
  ADD COLUMN IF NOT EXISTS due_at timestamptz,
  ADD COLUMN IF NOT EXISTS resolved_at timestamptz,
  ADD COLUMN IF NOT EXISTS responsible_leader_id uuid REFERENCES public.gw_person(id),
  ADD COLUMN IF NOT EXISTS escalation_notified_at timestamptz;
ALTER TABLE public.gw_mentorship_request ADD CONSTRAINT gw_mentorship_request_target_ck CHECK (innovation_idea_key IS NOT NULL OR project_key IS NOT NULL);

CREATE TABLE IF NOT EXISTS public.gw_mentorship_assignment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE REFERENCES public.gw_mentorship_request(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.gw_person(id),
  teacher_id uuid NOT NULL REFERENCES public.gw_person(id),
  innovation_idea_key text,
  project_key text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','closed')),
  progress_percent integer NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
  progress_summary text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, teacher_id, innovation_idea_key, project_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS gw_one_active_mentorship_per_idea
  ON public.gw_mentorship_assignment (innovation_idea_key) WHERE status = 'active' AND innovation_idea_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS gw_one_active_mentorship_per_project
  ON public.gw_mentorship_assignment (project_key) WHERE status = 'active' AND project_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.gw_mentorship_meeting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.gw_mentorship_assignment(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  notes text NOT NULL,
  logged_by uuid NOT NULL REFERENCES public.gw_person(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.gw_mentorship_objective (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.gw_mentorship_assignment(id) ON DELETE CASCADE,
  title text NOT NULL,
  due_at timestamptz,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','complete','cancelled')),
  created_by uuid NOT NULL REFERENCES public.gw_person(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.gw_mentorship_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_mentorship_meeting ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_mentorship_objective ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.gw_mentorship_assignment, public.gw_mentorship_meeting, public.gw_mentorship_objective FROM PUBLIC, anon, authenticated, service_role;
