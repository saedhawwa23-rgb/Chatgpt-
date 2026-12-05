BEGIN;

CREATE TABLE public.gw_contract_partnership (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_key text NOT NULL UNIQUE,
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 200),
  partner_name text NOT NULL CHECK (length(partner_name) BETWEEN 2 AND 200),
  start_date date NOT NULL,
  end_date date NOT NULL CHECK (end_date >= start_date),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','completed','terminated')),
  created_by uuid NOT NULL REFERENCES public.gw_person(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gw_contract_milestone (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  milestone_key text NOT NULL UNIQUE,
  contract_key text NOT NULL REFERENCES public.gw_contract_partnership(contract_key) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(title) BETWEEN 3 AND 200),
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','verified')),
  verified_by uuid REFERENCES public.gw_person(id),
  verified_at timestamptz
);
CREATE INDEX gw_contract_milestone_contract_idx ON public.gw_contract_milestone(contract_key, status, due_date);

CREATE TABLE public.gw_startup_business (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  startup_key text NOT NULL UNIQUE,
  business_name text NOT NULL CHECK (length(business_name) BETWEEN 2 AND 200),
  founder_id uuid NOT NULL REFERENCES public.gw_person(id),
  innovation_idea_key text NOT NULL,
  status text NOT NULL DEFAULT 'idea' CHECK (status IN ('idea','validating','prototype','launched')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gw_startup_support_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_key text NOT NULL UNIQUE,
  startup_key text NOT NULL REFERENCES public.gw_startup_business(startup_key) ON DELETE CASCADE,
  requester_id uuid NOT NULL REFERENCES public.gw_person(id),
  support_type text NOT NULL CHECK (support_type IN ('resources','mentorship','funding')),
  description text NOT NULL CHECK (length(description) BETWEEN 3 AND 1200),
  amount numeric CHECK (amount IS NULL OR amount >= 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  decided_by uuid REFERENCES public.gw_person(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gw_startup_support_startup_status_idx ON public.gw_startup_support_request(startup_key, status, created_at DESC);

ALTER TABLE public.gw_contract_partnership ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_contract_milestone ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_startup_business ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_startup_support_request ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_contract_partnership, public.gw_contract_milestone, public.gw_startup_business, public.gw_startup_support_request
  FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
