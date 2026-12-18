-- Limpeza segura dos registros criados no reteste de 16/12/2026 (Seção 7 do Checklist v3)
BEGIN;

DELETE FROM public.loads
WHERE load_code IN (
  'RETESTE2-MUSE-1612-FALTA-COLETA',
  'RETESTE2-MUSE-1612-FELIZ',
  'RETESTE2-MUSE-1612-FELIZ-OK',
  'RETESTE2-MUSE-1612-FALTA-TRANSPORTE',
  'RETESTE2-MUSE-1612-VALID'
);

DELETE FROM public.products
WHERE client_sku = 'RETESTE2-MUSE-1612-DESC';

DELETE FROM public.clients
WHERE code = 'RT1612';

COMMIT;
