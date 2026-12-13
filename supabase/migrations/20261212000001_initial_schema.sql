-- CCargo Conferência de Cargas — Initial Schema & RLS (Idempotent)
-- Follows Supabase Postgres Best Practices

CREATE SCHEMA IF NOT EXISTS private;

-- =========================================================
-- 1. TABLES
-- =========================================================

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT 'Operador',
  role text NOT NULL DEFAULT 'conferente_origem'
    CHECK (role IN ('admin', 'supervisor', 'conferente_origem', 'conferente_destino')),
  unit_name text,
  badge_code text UNIQUE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Ensure columns exist even if a starter profiles table existed previously
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS full_name text NOT NULL DEFAULT 'Operador',
  ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'conferente_origem',
  ADD COLUMN IF NOT EXISTS unit_name text,
  ADD COLUMN IF NOT EXISTS badge_code text,
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.products (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  client_sku text NOT NULL,
  name text NOT NULL,
  unit_measure text NOT NULL DEFAULT 'CX',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, client_sku)
);

CREATE TABLE IF NOT EXISTS public.product_barcodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  barcode text NOT NULL,
  barcode_type text NOT NULL DEFAULT 'dun14'
    CHECK (barcode_type IN ('dun14', 'ean13', 'internal', 'other')),
  is_primary boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, barcode)
);

CREATE TABLE IF NOT EXISTS public.loads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE RESTRICT,
  load_code text NOT NULL,
  origin_name text NOT NULL,
  destination_name text NOT NULL,
  vehicle_plate text,
  driver_name text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'origin_checking', 'in_transit', 'dest_checking', 'completed', 'divergent')),
  manifest_photo_url text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  dispatched_at timestamptz,
  received_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.load_expected_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  load_id uuid NOT NULL REFERENCES public.loads(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  pallet_code text,
  expected_qty integer NOT NULL CHECK (expected_qty >= 0),
  source text NOT NULL DEFAULT 'manual'
    CHECK (source IN ('ocr', 'manual', 'free_scan')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.scan_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  load_id uuid NOT NULL REFERENCES public.loads(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('origin', 'destination')),
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  raw_barcode text NOT NULL,
  pallet_code text,
  qty integer NOT NULL DEFAULT 1 CHECK (qty > 0),
  scan_mode text NOT NULL DEFAULT 'box' CHECK (scan_mode IN ('box', 'pallet_bulk')),
  status text NOT NULL CHECK (status IN ('matched', 'unexpected', 'unknown_barcode', 'reverted')),
  scanned_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  scanned_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.divergences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  load_id uuid NOT NULL REFERENCES public.loads(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('origin', 'destination')),
  product_id uuid REFERENCES public.products(id) ON DELETE SET NULL,
  raw_barcode text,
  divergence_type text NOT NULL CHECK (divergence_type IN ('missing', 'excess', 'unexpected_item')),
  expected_qty integer NOT NULL DEFAULT 0,
  scanned_qty integer NOT NULL DEFAULT 0,
  diff_qty integer NOT NULL,
  reason text NOT NULL,
  photo_url text,
  resolved boolean NOT NULL DEFAULT false,
  reported_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- =========================================================
-- 2. INDEXES
-- =========================================================

CREATE INDEX IF NOT EXISTS idx_products_client_id ON public.products (client_id);
CREATE INDEX IF NOT EXISTS idx_product_barcodes_product_id ON public.product_barcodes (product_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_product_barcodes_lookup ON public.product_barcodes (client_id, barcode);
CREATE INDEX IF NOT EXISTS idx_loads_client_id ON public.loads (client_id);
CREATE INDEX IF NOT EXISTS idx_loads_status_created ON public.loads (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_load_expected_load_id ON public.load_expected_items (load_id);
CREATE INDEX IF NOT EXISTS idx_load_expected_product_id ON public.load_expected_items (product_id);
CREATE INDEX IF NOT EXISTS idx_scan_events_load_stage ON public.scan_events (load_id, stage) WHERE status <> 'reverted';
CREATE INDEX IF NOT EXISTS idx_scan_events_scanned_by ON public.scan_events (scanned_by);
CREATE INDEX IF NOT EXISTS idx_divergences_load_id ON public.divergences (load_id);

-- =========================================================
-- 3. PRIVATE AUTH HELPERS & TRIGGER
-- =========================================================

CREATE OR REPLACE FUNCTION private.is_active_operator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND active = true
  );
$$;

CREATE OR REPLACE FUNCTION private.is_supervisor()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND active = true
      AND role IN ('admin', 'supervisor')
  );
$$;

CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', split_part(NEW.email, '@', 1)),
    'conferente_origem'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION private.handle_new_user();

-- =========================================================
-- 4. ROW LEVEL SECURITY (RLS)
-- =========================================================

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_barcodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.load_expected_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scan_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.divergences ENABLE ROW LEVEL SECURITY;

-- profiles
DROP POLICY IF EXISTS "profiles_select_active" ON public.profiles;
CREATE POLICY "profiles_select_active" ON public.profiles
  FOR SELECT TO authenticated
  USING (private.is_active_operator() OR id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "profiles_update_self_or_supervisor" ON public.profiles;
CREATE POLICY "profiles_update_self_or_supervisor" ON public.profiles
  FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()) OR private.is_supervisor())
  WITH CHECK (id = (SELECT auth.uid()) OR private.is_supervisor());

-- clients
DROP POLICY IF EXISTS "clients_select_operator" ON public.clients;
CREATE POLICY "clients_select_operator" ON public.clients
  FOR SELECT TO authenticated
  USING (private.is_active_operator());

DROP POLICY IF EXISTS "clients_manage_supervisor" ON public.clients;
CREATE POLICY "clients_manage_supervisor" ON public.clients
  FOR ALL TO authenticated
  USING (private.is_supervisor())
  WITH CHECK (private.is_supervisor());

-- products
DROP POLICY IF EXISTS "products_select_operator" ON public.products;
CREATE POLICY "products_select_operator" ON public.products
  FOR SELECT TO authenticated
  USING (private.is_active_operator());

DROP POLICY IF EXISTS "products_insert_operator" ON public.products;
CREATE POLICY "products_insert_operator" ON public.products
  FOR INSERT TO authenticated
  WITH CHECK (private.is_active_operator());

DROP POLICY IF EXISTS "products_update_delete_supervisor" ON public.products;
CREATE POLICY "products_update_delete_supervisor" ON public.products
  FOR UPDATE TO authenticated
  USING (private.is_supervisor())
  WITH CHECK (private.is_supervisor());

DROP POLICY IF EXISTS "products_delete_supervisor" ON public.products;
CREATE POLICY "products_delete_supervisor" ON public.products
  FOR DELETE TO authenticated
  USING (private.is_supervisor());

-- product_barcodes
DROP POLICY IF EXISTS "barcodes_select_operator" ON public.product_barcodes;
CREATE POLICY "barcodes_select_operator" ON public.product_barcodes
  FOR SELECT TO authenticated
  USING (private.is_active_operator());

DROP POLICY IF EXISTS "barcodes_insert_operator" ON public.product_barcodes;
CREATE POLICY "barcodes_insert_operator" ON public.product_barcodes
  FOR INSERT TO authenticated
  WITH CHECK (private.is_active_operator());

DROP POLICY IF EXISTS "barcodes_delete_supervisor" ON public.product_barcodes;
CREATE POLICY "barcodes_delete_supervisor" ON public.product_barcodes
  FOR DELETE TO authenticated
  USING (private.is_supervisor());

-- loads
DROP POLICY IF EXISTS "loads_select_operator" ON public.loads;
CREATE POLICY "loads_select_operator" ON public.loads
  FOR SELECT TO authenticated
  USING (private.is_active_operator());

DROP POLICY IF EXISTS "loads_insert_operator" ON public.loads;
CREATE POLICY "loads_insert_operator" ON public.loads
  FOR INSERT TO authenticated
  WITH CHECK (private.is_active_operator());

DROP POLICY IF EXISTS "loads_update_operator" ON public.loads;
CREATE POLICY "loads_update_operator" ON public.loads
  FOR UPDATE TO authenticated
  USING (private.is_active_operator())
  WITH CHECK (private.is_active_operator());

DROP POLICY IF EXISTS "loads_delete_supervisor" ON public.loads;
CREATE POLICY "loads_delete_supervisor" ON public.loads
  FOR DELETE TO authenticated
  USING (private.is_supervisor());

-- load_expected_items
DROP POLICY IF EXISTS "expected_items_select_operator" ON public.load_expected_items;
CREATE POLICY "expected_items_select_operator" ON public.load_expected_items
  FOR SELECT TO authenticated
  USING (private.is_active_operator());

DROP POLICY IF EXISTS "expected_items_insert_operator" ON public.load_expected_items;
CREATE POLICY "expected_items_insert_operator" ON public.load_expected_items
  FOR INSERT TO authenticated
  WITH CHECK (private.is_active_operator());

DROP POLICY IF EXISTS "expected_items_update_operator" ON public.load_expected_items;
CREATE POLICY "expected_items_update_operator" ON public.load_expected_items
  FOR UPDATE TO authenticated
  USING (private.is_active_operator())
  WITH CHECK (private.is_active_operator());

DROP POLICY IF EXISTS "expected_items_delete_operator" ON public.load_expected_items;
CREATE POLICY "expected_items_delete_operator" ON public.load_expected_items
  FOR DELETE TO authenticated
  USING (private.is_active_operator());

-- scan_events
DROP POLICY IF EXISTS "scan_events_select_operator" ON public.scan_events;
CREATE POLICY "scan_events_select_operator" ON public.scan_events
  FOR SELECT TO authenticated
  USING (private.is_active_operator());

DROP POLICY IF EXISTS "scan_events_insert_own" ON public.scan_events;
CREATE POLICY "scan_events_insert_own" ON public.scan_events
  FOR INSERT TO authenticated
  WITH CHECK (private.is_active_operator() AND scanned_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS "scan_events_update_own_or_supervisor" ON public.scan_events;
CREATE POLICY "scan_events_update_own_or_supervisor" ON public.scan_events
  FOR UPDATE TO authenticated
  USING (scanned_by = (SELECT auth.uid()) OR private.is_supervisor())
  WITH CHECK (scanned_by = (SELECT auth.uid()) OR private.is_supervisor());

-- divergences
DROP POLICY IF EXISTS "divergences_select_operator" ON public.divergences;
CREATE POLICY "divergences_select_operator" ON public.divergences
  FOR SELECT TO authenticated
  USING (private.is_active_operator());

DROP POLICY IF EXISTS "divergences_insert_own" ON public.divergences;
CREATE POLICY "divergences_insert_own" ON public.divergences
  FOR INSERT TO authenticated
  WITH CHECK (private.is_active_operator() AND reported_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS "divergences_update_supervisor" ON public.divergences;
CREATE POLICY "divergences_update_supervisor" ON public.divergences
  FOR UPDATE TO authenticated
  USING (private.is_supervisor())
  WITH CHECK (private.is_supervisor());

-- =========================================================
-- 5. STORAGE BUCKETS
-- =========================================================

INSERT INTO storage.buckets (id, name, public)
VALUES
  ('manifest-photos', 'manifest-photos', false),
  ('divergence-photos', 'divergence-photos', false)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "storage_ccargo_select" ON storage.objects;
CREATE POLICY "storage_ccargo_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('manifest-photos', 'divergence-photos') AND private.is_active_operator());

DROP POLICY IF EXISTS "storage_ccargo_insert" ON storage.objects;
CREATE POLICY "storage_ccargo_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('manifest-photos', 'divergence-photos') AND private.is_active_operator());

DROP POLICY IF EXISTS "storage_ccargo_update" ON storage.objects;
CREATE POLICY "storage_ccargo_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id IN ('manifest-photos', 'divergence-photos') AND private.is_active_operator());
