-- CCargo Conferência — v4 Honest Status, No-Paper Authorization, Pending Barcode Links & Supervisor Calls (Idempotent)
-- Reversibility: All columns and the supervisor_calls table can be dropped without affecting existing data.

-- =========================================================
-- 1. LOADS: NO-PAPER EXCEPTION AUTHORIZATION (3.1 v4)
-- =========================================================

ALTER TABLE public.loads
  ADD COLUMN IF NOT EXISTS no_paper_exception boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS no_paper_authorized_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS no_paper_authorized_name text,
  ADD COLUMN IF NOT EXISTS no_paper_reason text;

-- Backfill existing shortcut loads so they are marked as no_paper_exception
UPDATE public.loads
SET no_paper_exception = true
WHERE paper_shortcut_used = true
  AND no_paper_exception = false;

-- =========================================================
-- 2. PRODUCT_BARCODES: PENDING SUPERVISOR APPROVAL (3.2 v4)
-- =========================================================

ALTER TABLE public.product_barcodes
  ADD COLUMN IF NOT EXISTS pending_approval boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS linked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS linked_load_id uuid REFERENCES public.loads(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS linked_scan_event_id uuid REFERENCES public.scan_events(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_product_barcodes_pending
  ON public.product_barcodes (pending_approval)
  WHERE pending_approval = true;

-- =========================================================
-- 3. SUPERVISOR CALLS QUEUE (3.2 v4)
-- =========================================================

CREATE TABLE IF NOT EXISTS public.supervisor_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  load_id uuid NOT NULL REFERENCES public.loads(id) ON DELETE CASCADE,
  scan_event_id uuid REFERENCES public.scan_events(id) ON DELETE SET NULL,
  raw_barcode text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('origin', 'destination')),
  called_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  called_by_name text NOT NULL,
  resolved boolean NOT NULL DEFAULT false,
  resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_supervisor_calls_open
  ON public.supervisor_calls (resolved, created_at ASC)
  WHERE resolved = false;

ALTER TABLE public.supervisor_calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "supervisor_calls_select_operator" ON public.supervisor_calls;
CREATE POLICY "supervisor_calls_select_operator" ON public.supervisor_calls
  FOR SELECT TO authenticated
  USING (private.is_active_operator());

DROP POLICY IF EXISTS "supervisor_calls_insert_operator" ON public.supervisor_calls;
CREATE POLICY "supervisor_calls_insert_operator" ON public.supervisor_calls
  FOR INSERT TO authenticated
  WITH CHECK (
    private.is_active_operator()
    AND (called_by = (SELECT auth.uid()) OR called_by IS NULL)
  );

DROP POLICY IF EXISTS "supervisor_calls_update_supervisor" ON public.supervisor_calls;
CREATE POLICY "supervisor_calls_update_supervisor" ON public.supervisor_calls
  FOR UPDATE TO authenticated
  USING (private.is_supervisor())
  WITH CHECK (private.is_supervisor());
