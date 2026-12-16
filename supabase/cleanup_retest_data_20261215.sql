-- Limpeza segura dos 6 registros criados no reteste de 14-15/12/2026 (Seção 6 do Checklist v2)
BEGIN;

DELETE FROM public.loads
WHERE id IN (
  '1c481a05-c0d2-4652-a03f-b71ea32df509',
  'a9c241f1-ff45-45bf-9981-6ea1a823c49d',
  '0ce6ef6d-bc27-426a-bc42-df9b30531216',
  '34717949-e038-4248-add9-26c31e9c3f25',
  '92f442ea-56d6-4a3b-9842-e607a6745051'
);

DELETE FROM public.products
WHERE client_sku = 'RETESTE-MUSE-1412-DESC';

DELETE FROM public.clients
WHERE code = 'RT1412';

COMMIT;
