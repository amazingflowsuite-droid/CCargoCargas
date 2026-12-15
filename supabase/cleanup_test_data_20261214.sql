-- Script de limpeza segura dos dados de teste exploratórios (Seção 8 do Checklist)
-- Revise antes de executar no SQL Editor do Supabase (Produção).
-- Remove apenas os registros específicos criados em 14/12/2026 sem tocar em nenhum outro dado.

BEGIN;

DELETE FROM public.loads
WHERE id IN (
  '28243cce-90d1-48fc-b18a-c6fe7d38766c',
  '2705a1e0-a320-483f-b339-aac62ddca5ca'
)
AND load_code = 'TESTE-MUSE-1412';

DELETE FROM public.products
WHERE client_sku = 'TESTE-MUSE-1412'
  AND name = 'PRODUTO TESTE MUSE 14/12';

DELETE FROM public.clients
WHERE code = 'TM14'
  AND name = 'TESTE MUSE 14/12';

COMMIT;
