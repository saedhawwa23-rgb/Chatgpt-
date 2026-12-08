BEGIN;

-- Extend the existing private PostgreSQL attachment pipeline for participant-protected chat files.
ALTER TABLE public.gw_attachment DROP CONSTRAINT gw_attachment_resource_type_check;
ALTER TABLE public.gw_attachment ADD CONSTRAINT gw_attachment_resource_type_check
  CHECK (resource_type IN ('case','record','startup','conversation'));
DO $$
DECLARE constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.gw_attachment'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%resource_type%'
      AND pg_get_constraintdef(oid) LIKE '%resource_qualifier%'
  LOOP
    EXECUTE format('ALTER TABLE public.gw_attachment DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;
ALTER TABLE public.gw_attachment ADD CONSTRAINT gw_attachment_resource_scope_check
  CHECK (
    (resource_type = 'case' AND resource_qualifier IS NOT NULL) OR
    (resource_type = 'record' AND resource_qualifier IS NOT NULL) OR
    (resource_type = 'startup' AND resource_qualifier IS NULL) OR
    (resource_type = 'conversation' AND resource_qualifier = 'communication-conversation')
  );

COMMIT;
