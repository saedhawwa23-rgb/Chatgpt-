BEGIN;

CREATE TABLE public.gw_network_profile (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL UNIQUE REFERENCES public.gw_person(id),
  skills text[] NOT NULL DEFAULT '{}',
  department text NOT NULL CHECK (length(department) BETWEEN 1 AND 160),
  expertise text NOT NULL CHECK (length(expertise) BETWEEN 1 AND 500),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gw_mentorship_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.gw_person(id),
  teacher_id uuid NOT NULL REFERENCES public.gw_person(id),
  innovation_idea_key text NOT NULL,
  message text NOT NULL CHECK (length(message) BETWEEN 3 AND 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gw_material_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_key text NOT NULL UNIQUE,
  project_key text NOT NULL,
  requester_id uuid NOT NULL REFERENCES public.gw_person(id),
  materials jsonb NOT NULL CHECK (jsonb_typeof(materials) = 'array'),
  justification text NOT NULL CHECK (length(justification) BETWEEN 3 AND 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','linked-to-procurement')),
  procurement_key text,
  approved_by uuid REFERENCES public.gw_person(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gw_mentorship_teacher_status_idx ON public.gw_mentorship_request(teacher_id, status, created_at DESC);
CREATE INDEX gw_material_request_project_status_idx ON public.gw_material_request(project_key, status, created_at DESC);

ALTER TABLE public.gw_network_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_mentorship_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_material_request ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_network_profile, public.gw_mentorship_request, public.gw_material_request
  FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
