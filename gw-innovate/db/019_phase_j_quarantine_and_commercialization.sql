BEGIN;

-- Keep legacy non-Idea attachments released. Any existing Innovation Idea case
-- files enter quarantine and cannot be listed or downloaded until a scanner and
-- release control are institutionally approved.
ALTER TABLE public.gw_attachment
  ADD COLUMN IF NOT EXISTS scan_status text;
UPDATE public.gw_attachment
SET scan_status = CASE
  WHEN resource_type = 'case' AND resource_qualifier = 'innovation-incubation' THEN 'quarantined'
  ELSE 'released'
END
WHERE scan_status IS NULL;
ALTER TABLE public.gw_attachment
  ALTER COLUMN scan_status SET DEFAULT 'released',
  ALTER COLUMN scan_status SET NOT NULL;
ALTER TABLE public.gw_attachment
  DROP CONSTRAINT IF EXISTS gw_attachment_scan_status_check,
  ADD CONSTRAINT gw_attachment_scan_status_check
    CHECK (scan_status IN ('quarantined', 'released', 'rejected'));
CREATE INDEX IF NOT EXISTS gw_attachment_resource_scan_idx
  ON public.gw_attachment(resource_type, resource_key, resource_qualifier, scan_status, created_at DESC);

-- Preserve the existing idea -> validating -> prototype -> launched progression,
-- with an explicit terminal commercialized status for end-to-end verification.
ALTER TABLE public.gw_startup_business
  DROP CONSTRAINT IF EXISTS gw_startup_business_status_check,
  ADD CONSTRAINT gw_startup_business_status_check
    CHECK (status IN ('idea', 'validating', 'prototype', 'launched', 'commercialized'));

COMMIT;
