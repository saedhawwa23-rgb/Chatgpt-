BEGIN;

-- Files remain in the same PostgreSQL persistence boundary as their GW INNOVATE records.
-- The API is the only writer/reader; direct client-role access remains revoked.
CREATE TABLE public.gw_attachment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_type text NOT NULL CHECK (resource_type IN ('case','record','startup')),
  resource_key text NOT NULL CHECK (length(resource_key) BETWEEN 1 AND 240),
  resource_qualifier text CHECK (resource_qualifier IS NULL OR length(resource_qualifier) BETWEEN 1 AND 120),
  file_name text NOT NULL CHECK (length(file_name) BETWEEN 1 AND 240),
  content_type text NOT NULL CHECK (length(content_type) BETWEEN 1 AND 160),
  byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 10485760),
  content_hash text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  content bytea NOT NULL,
  uploaded_by uuid NOT NULL REFERENCES public.gw_person(id),
  idempotency_key uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (octet_length(content) = byte_size),
  CHECK ((resource_type = 'case' AND resource_qualifier IS NOT NULL) OR (resource_type = 'record' AND resource_qualifier IS NOT NULL) OR (resource_type = 'startup' AND resource_qualifier IS NULL)),
  UNIQUE (uploaded_by, idempotency_key)
);

CREATE INDEX gw_attachment_parent_created_idx ON public.gw_attachment(resource_type, resource_key, resource_qualifier, created_at DESC);
ALTER TABLE public.gw_attachment ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_attachment FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
