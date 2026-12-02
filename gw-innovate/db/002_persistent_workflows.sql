ALTER TABLE gw_person ADD COLUMN IF NOT EXISTS email text UNIQUE;
ALTER TABLE gw_person ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE gw_person ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true;
ALTER TABLE gw_person ADD COLUMN IF NOT EXISTS approval_level integer NOT NULL DEFAULT 0 CHECK (approval_level BETWEEN 0 AND 3);

CREATE TABLE IF NOT EXISTS gw_record (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module text NOT NULL,
  record_key text NOT NULL,
  payload jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1,
  created_by uuid REFERENCES gw_person(id),
  updated_by uuid REFERENCES gw_person(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (module, record_key)
);
CREATE INDEX IF NOT EXISTS gw_record_module_idx ON gw_record(module);

CREATE TABLE IF NOT EXISTS gw_notification (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_person_id uuid NOT NULL REFERENCES gw_person(id),
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  entity_type text,
  entity_id text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gw_scheduled_escalation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  due_at timestamptz NOT NULL,
  escalation_level integer NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','cancelled')),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gw_integration_cursor (
  source_system text PRIMARY KEY,
  cursor_value text,
  last_success_at timestamptz,
  last_error text
);

INSERT INTO gw_role (code, name) VALUES
 ('first_dean','First Dean'),('second_leader','Second Leader'),('third_dean','Third Dean')
ON CONFLICT (code) DO NOTHING;
