-- Limpeza segura dos registros criados no reteste de 17/12/2026 (Seção 7 do Checklist v4)
BEGIN;

DELETE FROM public.product_barcodes
WHERE barcode = '888888';

DELETE FROM public.loads
WHERE load_code IN (
  'RETESTE3-MUSE-1712-VELOCIDADE',
  'RETESTE3-MUSE-1712-FALTA-TRANSPORTE',
  'RETESTE3-MUSE-1712-SOBRA',
  'RETESTE3-MUSE-1712-FELIZ',
  'RETESTE3-MUSE-1712-SEM-PAPEL',
  'RETESTE3-MUSE-1712-CANCELAR'
);

DELETE FROM public.products
WHERE client_sku = '171299'
   OR name = 'RETESTE3-MUSE-1712-PRODUTO-ERRADO';

COMMIT;
