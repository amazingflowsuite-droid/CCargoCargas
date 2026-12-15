-- CCargo Conferência — P0/P1 Governance, Audit Trail, Approval Workflow & Triage (Idempotent)

-- =========================================================
-- 1. LOADS: CANCELLED STATUS, PAPER AUDIT & REOPEN METADATA
-- =========================================================

ALTER TABLE public.loads
  DROP CONSTRAINT IF EXISTS loads_status_check;

ALTER TABLE public.loads
  ADD CONSTRAINT loads_status_check
  CHECK (status IN (
    'draft',
    'origin_checking',
    'in_transit',
    'dest_checking',
    'completed',
    'divergent',
    'cancelled'
  ));

ALTER TABLE public.loads
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancel_reason text,
  ADD COLUMN IF NOT EXISTS paper_checked_at timestamptz,
  ADD COLUMN IF NOT EXISTS paper_checked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS paper_shortcut_used boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reopened_at timestamptz,
  ADD COLUMN IF NOT EXISTS reopened_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reopen_reason text,
  ADD COLUMN IF NOT EXISTS pallet_seals jsonb NOT NULL DEFAULT '{}'::jsonb;

-- =========================================================
-- 2. LOAD AUDIT LOGS (3.3)
-- =========================================================

CREATE TABLE IF NOT EXISTS public.load_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  load_id uuid NOT NULL REFERENCES public.loads(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  event_type text NOT NULL,
  description text NOT NULL,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_load_audit_logs_load_created
  ON public.load_audit_logs (load_id, created_at DESC);

ALTER TABLE public.load_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_logs_select_operator" ON public.load_audit_logs;
CREATE POLICY "audit_logs_select_operator" ON public.load_audit_logs
  FOR SELECT TO authenticated
  USING (private.is_active_operator());

DROP POLICY IF EXISTS "audit_logs_insert_own" ON public.load_audit_logs;
CREATE POLICY "audit_logs_insert_own" ON public.load_audit_logs
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_active_operator()
    AND (actor_id = (SELECT auth.uid()) OR actor_id IS NULL)
  );

-- =========================================================
-- 3. PROFILES: PENDING APPROVAL WORKFLOW (3.4)
-- =========================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('pending', 'approved', 'rejected')),
  ADD COLUMN IF NOT EXISTS email text;

-- Update handle_new_user so first user is approved admin, subsequent users start pending_approval (active = false)
CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  is_first boolean;
BEGIN
  SELECT NOT EXISTS (SELECT 1 FROM public.profiles) INTO is_first;

  INSERT INTO public.profiles (id, full_name, email, role, active, approval_status)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', split_part(NEW.email, '@', 1)),
    NEW.email,
    CASE WHEN is_first THEN 'admin' ELSE 'conferente_origem' END,
    is_first,
    CASE WHEN is_first THEN 'approved' ELSE 'pending' END
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- Protect approval_status alongside role & active
CREATE OR REPLACE FUNCTION private.protect_profile_privilege_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT private.is_supervisor() THEN
    IF NEW.role IS DISTINCT FROM OLD.role
       OR NEW.active IS DISTINCT FROM OLD.active
       OR NEW.approval_status IS DISTINCT FROM OLD.approval_status THEN
      RAISE EXCEPTION 'Permissão negada: apenas supervisores ou administradores podem alterar perfil ou aprovação.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP POLICY IF EXISTS "profiles_select_active" ON public.profiles;
CREATE POLICY "profiles_select_active" ON public.profiles
  FOR SELECT TO authenticated
  USING (
    private.is_supervisor()
    OR private.is_active_operator()
    OR id = (SELECT auth.uid())
  );

-- =========================================================
-- 4. CATALOG GOVERNANCE: SOFT DELETE & PENDING REVIEW (3.6, 3.8)
-- =========================================================

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS pending_review boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_products_active_client
  ON public.products (client_id, active);

-- =========================================================
-- 5. DIVERGENCES TRIAGE QUEUE (3.5)
-- =========================================================

ALTER TABLE public.divergences
  ADD COLUMN IF NOT EXISTS triage_status text NOT NULL DEFAULT 'open'
    CHECK (triage_status IN ('open', 'in_progress', 'resolved')),
  ADD COLUMN IF NOT EXISTS assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

UPDATE public.divergences
SET triage_status = 'resolved'
WHERE resolved = true AND triage_status <> 'resolved';

-- =========================================================
-- 6. PERFORMANCE ADVISOR FIXES (DUPLICATE & FK INDEXES)
-- =========================================================

DROP INDEX IF EXISTS public.idx_product_barcodes_lookup;

CREATE INDEX IF NOT EXISTS idx_divergences_product_id ON public.divergences (product_id);
CREATE INDEX IF NOT EXISTS idx_divergences_reported_by ON public.divergences (reported_by);
CREATE INDEX IF NOT EXISTS idx_divergences_resolved_by ON public.divergences (resolved_by);
CREATE INDEX IF NOT EXISTS idx_loads_created_by ON public.loads (created_by);
CREATE INDEX IF NOT EXISTS idx_scan_events_product_id ON public.scan_events (product_id);
