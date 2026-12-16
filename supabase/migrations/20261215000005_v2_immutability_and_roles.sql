-- CCargo Conferência — v2 Immutability of Expected Paper Items, Receiving Notes & Operator-Client Binding (Idempotent)

-- =========================================================
-- 1. LOADS: RECEIVING & ORIGIN NOTES (US-V2-05)
-- =========================================================

ALTER TABLE public.loads
  ADD COLUMN IF NOT EXISTS receiving_notes text,
  ADD COLUMN IF NOT EXISTS origin_notes text;

-- =========================================================
-- 2. PROFILES: CLIENT BINDING FOR ORIGIN OPERATORS (US-V2-08)
-- =========================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_client_id
  ON public.profiles (client_id);

CREATE OR REPLACE FUNCTION private.operator_client_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT client_id
  FROM public.profiles
  WHERE id = (SELECT auth.uid())
    AND active = true
    AND role = 'conferente_origem'
  LIMIT 1;
$$;

-- Protect client_id alongside role, active & approval_status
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
       OR NEW.approval_status IS DISTINCT FROM OLD.approval_status
       OR NEW.client_id IS DISTINCT FROM OLD.client_id THEN
      RAISE EXCEPTION 'Permissão negada: apenas supervisores ou administradores podem alterar perfil, aprovação ou cliente vinculado.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- Enforce client isolation for conferente_origem on loads
DROP POLICY IF EXISTS "loads_select_operator" ON public.loads;
CREATE POLICY "loads_select_operator" ON public.loads
  FOR SELECT TO authenticated
  USING (
    private.is_active_operator()
    AND (
      private.operator_client_id() IS NULL
      OR client_id = private.operator_client_id()
    )
  );

DROP POLICY IF EXISTS "loads_insert_operator" ON public.loads;
CREATE POLICY "loads_insert_operator" ON public.loads
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_active_operator()
    AND (
      private.operator_client_id() IS NULL
      OR client_id = private.operator_client_id()
    )
  );

DROP POLICY IF EXISTS "loads_update_operator" ON public.loads;
CREATE POLICY "loads_update_operator" ON public.loads
  FOR UPDATE TO authenticated
  USING (
    private.is_active_operator()
    AND (
      private.operator_client_id() IS NULL
      OR client_id = private.operator_client_id()
    )
  )
  WITH CHECK (
    private.is_active_operator()
    AND (
      private.operator_client_id() IS NULL
      OR client_id = private.operator_client_id()
    )
  );

-- =========================================================
-- 3. IMMUTABILITY TRIGGER ON load_expected_items (US-V2-01)
-- =========================================================

CREATE OR REPLACE FUNCTION private.protect_expected_items_immutability()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  parent_status text;
BEGIN
  -- Allow migrations / service role
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  SELECT status INTO parent_status
  FROM public.loads
  WHERE id = OLD.load_id;

  -- Allow ON DELETE CASCADE when parent load is being deleted
  IF parent_status IS NULL THEN
    RETURN OLD;
  END IF;

  IF parent_status <> 'draft' THEN
    RAISE EXCEPTION 'A quantidade esperada (papel/nota) é imutável após a criação da carga e não pode ser sobrescrita pela bipagem.';
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_expected_items_immutability ON public.load_expected_items;
CREATE TRIGGER trg_protect_expected_items_immutability
  BEFORE UPDATE OR DELETE ON public.load_expected_items
  FOR EACH ROW
  EXECUTE FUNCTION private.protect_expected_items_immutability();
