-- CCargo Conferência — Visual Approval ("Tudo Certo"), Paper Check & Pallet Lookup Index (Idempotent)
-- Supports US-15, US-16, US-17 & US-18

-- 1. Allow 'visual_ok' in scan_events.scan_mode
ALTER TABLE public.scan_events
  DROP CONSTRAINT IF EXISTS scan_events_scan_mode_check;

ALTER TABLE public.scan_events
  ADD CONSTRAINT scan_events_scan_mode_check
  CHECK (scan_mode IN ('box', 'pallet_bulk', 'visual_ok'));

-- 2. Allow 'paper_check' in load_expected_items.source
ALTER TABLE public.load_expected_items
  DROP CONSTRAINT IF EXISTS load_expected_items_source_check;

ALTER TABLE public.load_expected_items
  ADD CONSTRAINT load_expected_items_source_check
  CHECK (source IN ('ocr', 'manual', 'free_scan', 'paper_check'));

-- 3. Partial index for fast pallet location lookup (US-18)
CREATE INDEX IF NOT EXISTS idx_scan_events_load_pallet
  ON public.scan_events (load_id, pallet_code)
  WHERE pallet_code IS NOT NULL AND status <> 'reverted';
