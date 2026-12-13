-- CCargo Conferência — Security Hardening, Admin Bootstrap & Divergence Resolution (Idempotent)
-- Fixes BLOCKING-01 (RLS privilege escalation + 1st user bootstrap), IMPORTANT-04 & US-12

-- 1. Bootstrap first registered user as 'admin', subsequent users as 'conferente_origem'
CREATE OR REPLACE FUNCTION private.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  assigned_role text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles) THEN
    assigned_role := 'admin';
  ELSE
    assigned_role := 'conferente_origem';
  END IF;

  INSERT INTO public.profiles (id, full_name, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data ->> 'full_name', split_part(NEW.email, '@', 1)),
    assigned_role
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

-- If a user already registered before this migration and no admin/supervisor exists yet,
-- promote the earliest user to 'admin' so the system is never locked out.
UPDATE public.profiles
SET role = 'admin'
WHERE id = (
  SELECT id FROM public.profiles ORDER BY created_at ASC LIMIT 1
)
AND NOT EXISTS (
  SELECT 1 FROM public.profiles WHERE role IN ('admin', 'supervisor')
);

-- 2. Block non-supervisors from escalating their own role or active status
CREATE OR REPLACE FUNCTION private.protect_profile_privilege_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  -- Allow service_role / SQL editor migrations where auth.uid() is null
  IF (SELECT auth.uid()) IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT private.is_supervisor() THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.active IS DISTINCT FROM OLD.active THEN
      RAISE EXCEPTION 'Permissão negada: apenas supervisores ou administradores podem alterar perfil ou status ativo.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_privilege_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_privilege_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION private.protect_profile_privilege_columns();

-- 3. Add divergence resolution audit fields (US-12) and idempotent recompute policy (IMPORTANT-04)
ALTER TABLE public.divergences
  ADD COLUMN IF NOT EXISTS resolution_note text,
  ADD COLUMN IF NOT EXISTS resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS resolved_at timestamptz;

DROP POLICY IF EXISTS "divergences_delete_unresolved_operator" ON public.divergences;
CREATE POLICY "divergences_delete_unresolved_operator" ON public.divergences
  FOR DELETE TO authenticated
  USING (private.is_active_operator() AND resolved = false);
