BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE public.gw_supplier (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 160),
  contact_info jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(contact_info) = 'object'),
  verification_status text NOT NULL DEFAULT 'pending' CHECK (verification_status IN ('pending','verified','rejected')),
  delivery_capacity text NOT NULL CHECK (length(delivery_capacity) BETWEEN 1 AND 240),
  verified_by uuid REFERENCES public.gw_person(id),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gw_market_price (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_name text NOT NULL CHECK (length(product_name) BETWEEN 2 AND 160),
  unit text NOT NULL CHECK (length(unit) BETWEEN 1 AND 40),
  price numeric(14,2) NOT NULL CHECK (price >= 0),
  price_date date NOT NULL,
  supplier_id uuid NOT NULL REFERENCES public.gw_supplier(id),
  created_by uuid NOT NULL REFERENCES public.gw_person(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gw_lab_equipment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_name text NOT NULL CHECK (length(equipment_name) BETWEEN 2 AND 160),
  status text NOT NULL DEFAULT 'available' CHECK (status IN ('available','booked','maintenance')),
  location text NOT NULL CHECK (length(location) BETWEEN 1 AND 160),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.gw_lab_booking (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id uuid NOT NULL REFERENCES public.gw_lab_equipment(id),
  booked_by uuid NOT NULL REFERENCES public.gw_person(id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','in_use','completed','cancelled')),
  purpose text NOT NULL CHECK (length(purpose) BETWEEN 3 AND 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
ALTER TABLE public.gw_lab_booking ADD CONSTRAINT gw_lab_booking_no_overlap
  EXCLUDE USING gist (equipment_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
  WHERE (status IN ('booked','in_use'));
CREATE TABLE public.gw_testing_record (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.gw_lab_booking(id),
  researcher_id uuid NOT NULL REFERENCES public.gw_person(id),
  outcome text NOT NULL CHECK (length(outcome) BETWEEN 3 AND 4000),
  results jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(results) = 'object'),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gw_market_price_lookup_idx ON public.gw_market_price(supplier_id, product_name, price_date DESC);
CREATE INDEX gw_lab_booking_calendar_idx ON public.gw_lab_booking(equipment_id, starts_at, ends_at);

ALTER TABLE public.gw_supplier ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_market_price ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_lab_equipment ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_lab_booking ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.gw_testing_record ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.gw_supplier, public.gw_market_price, public.gw_lab_equipment, public.gw_lab_booking, public.gw_testing_record
  FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
