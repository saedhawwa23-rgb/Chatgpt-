BEGIN;

-- Session 7 records remain on the trusted PostgreSQL path. There are no client
-- policies; access is mediated by the custom-JWT backend and server-side roles.
ALTER TABLE public.gw_person
  ADD COLUMN IF NOT EXISTS department text;
ALTER TABLE public.gw_person
  DROP CONSTRAINT IF EXISTS gw_person_department_nonblank_check;
ALTER TABLE public.gw_person
  ADD CONSTRAINT gw_person_department_nonblank_check
  CHECK (department IS NULL OR length(trim(department)) BETWEEN 1 AND 160);

CREATE TABLE public.gw_opportunity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_key text NOT NULL UNIQUE CHECK (length(opportunity_key) BETWEEN 3 AND 120),
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 200),
  category text NOT NULL CHECK (category IN ('internship','scholarship','competition','grant')),
  description text NOT NULL CHECK (length(description) BETWEEN 3 AND 5000),
  deadline date NOT NULL,
  posted_by uuid NOT NULL REFERENCES public.gw_person(id) ON DELETE RESTRICT,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gw_opportunity_deadline_idx ON public.gw_opportunity(deadline, created_at DESC);

CREATE TABLE public.gw_opportunity_application (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_key text NOT NULL UNIQUE CHECK (length(application_key) BETWEEN 3 AND 120),
  opportunity_id uuid NOT NULL REFERENCES public.gw_opportunity(id) ON DELETE RESTRICT,
  opportunity_key text NOT NULL REFERENCES public.gw_opportunity(opportunity_key) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES public.gw_person(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','under_review','accepted','rejected')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  decided_by uuid REFERENCES public.gw_person(id) ON DELETE RESTRICT,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (opportunity_id, student_id)
);
CREATE INDEX gw_opportunity_application_student_idx ON public.gw_opportunity_application(student_id, created_at DESC);
CREATE INDEX gw_opportunity_application_review_idx ON public.gw_opportunity_application(opportunity_id, status, created_at DESC);

CREATE TABLE public.gw_announcement (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  announcement_key text NOT NULL UNIQUE CHECK (length(announcement_key) BETWEEN 3 AND 120),
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 200),
  body text NOT NULL CHECK (length(body) BETWEEN 3 AND 10000),
  target_audience text NOT NULL CHECK (target_audience IN ('institution','department')),
  department text,
  posted_by uuid NOT NULL REFERENCES public.gw_person(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((target_audience = 'institution' AND department IS NULL) OR
         (target_audience = 'department' AND department IS NOT NULL AND length(trim(department)) BETWEEN 1 AND 160))
);
CREATE INDEX gw_announcement_department_created_idx ON public.gw_announcement(lower(trim(department)), created_at DESC) WHERE target_audience = 'department';
CREATE INDEX gw_announcement_institution_created_idx ON public.gw_announcement(created_at DESC) WHERE target_audience = 'institution';

ALTER TABLE public.gw_opportunity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_opportunity_application ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_announcement ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_opportunity, public.gw_opportunity_application, public.gw_announcement
  FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL PRIVILEGES ON FUNCTIONS FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
