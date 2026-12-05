BEGIN;

-- Keep the existing System 12 startup table as the authoritative store, but
-- attach every startup to the UUID of its actual Innovation Idea case.
ALTER TABLE public.gw_startup_business
  ADD COLUMN innovation_idea_id uuid,
  ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK (version > 0);

UPDATE public.gw_startup_business AS startup
SET innovation_idea_id = idea.id
FROM public.gw_domain_case AS idea
WHERE idea.system_slug = 'innovation-incubation'
  AND idea.case_key = startup.innovation_idea_key;

-- Migrate profiles written by the previous generic gw_record implementation.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.gw_record AS record
    WHERE record.module = 'startup-business'
      AND (
        NOT EXISTS (
          SELECT 1 FROM public.gw_domain_case AS idea
          WHERE idea.system_slug = 'innovation-incubation'
            AND idea.case_key = record.payload->>'innovationIdeaKey'
        )
        OR NOT EXISTS (
          SELECT 1 FROM public.gw_person AS founder
          WHERE founder.id::text = record.payload->>'founderId'
        )
      )
  ) THEN
    RAISE EXCEPTION 'Cannot migrate startup records without a valid founder and Innovation Idea';
  END IF;
END $$;

INSERT INTO public.gw_startup_business (
  startup_key, business_name, founder_id, innovation_idea_key,
  innovation_idea_id, status, created_at, updated_at, version
)
SELECT
  record.record_key,
  record.payload->>'businessName',
  (record.payload->>'founderId')::uuid,
  idea.case_key,
  idea.id,
  COALESCE(record.payload->>'status', 'idea'),
  record.created_at,
  record.updated_at,
  GREATEST(record.version, 1)
FROM public.gw_record AS record
JOIN public.gw_domain_case AS idea
  ON idea.system_slug = 'innovation-incubation'
 AND idea.case_key = record.payload->>'innovationIdeaKey'
WHERE record.module = 'startup-business'
  AND NOT EXISTS (
    SELECT 1 FROM public.gw_startup_business AS startup
    WHERE startup.startup_key = record.record_key
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.gw_startup_business WHERE innovation_idea_id IS NULL) THEN
    RAISE EXCEPTION 'Every startup must link to an Innovation Idea before migration 011 can complete';
  END IF;
END $$;

ALTER TABLE public.gw_startup_business
  ALTER COLUMN innovation_idea_id SET NOT NULL,
  ADD CONSTRAINT gw_startup_business_innovation_idea_fk
    FOREIGN KEY (innovation_idea_id) REFERENCES public.gw_domain_case(id) ON DELETE RESTRICT;

CREATE INDEX gw_startup_business_founder_created_idx
  ON public.gw_startup_business(founder_id, created_at DESC);
CREATE INDEX gw_startup_business_idea_idx
  ON public.gw_startup_business(innovation_idea_id);

ALTER TABLE public.gw_startup_business ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_startup_business
  FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
