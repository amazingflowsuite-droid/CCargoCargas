# Plano Técnico — CCargo Conferência de Cargas

## Objetivo
Construir o MVP web (PWA Mobile-first + Painel Operacional) em **Next.js + Tailwind CSS + Supabase + Vercel** para controle de expedição e descarga por código de barras, eliminando divergências entre origem e destino.

## Stack & Base
- **Frontend:** Next.js (App Router, TypeScript), Tailwind CSS (tokens de `design_system_example/`), PWA para celular com leitor Bluetooth/USB (HID) + fallback câmera (`html5-qrcode` ou `@zxing/browser`).
- **Backend / Dados:** Supabase (PostgreSQL, Auth, Storage para fotos de romaneio/avarias, RLS).
- **OCR da Pallet List:** Route Handler Next.js (`/api/ocr/pallet-list`) com visão multimodal para extrair Carga/DT, Paletes, SKUs e Quantidades da foto do papel.
- **Hospedagem:** Vercel.

## Estrutura de Arquivos Planejada
```text
src/
├── app/
│   ├── (auth)/login/page.tsx
│   ├── (dashboard)/
│   │   ├── page.tsx                  # Painel de cargas & divergências
│   │   ├── catalog/page.tsx          # Clientes & De-Para de códigos de barras
│   │   ├── loads/new/page.tsx        # Nova carga (Foto OCR / Manual / Livre)
│   │   └── loads/[id]/
│   │       ├── page.tsx              # Detalhe & comparativo Origem x Destino
│   │       └── scan/page.tsx         # Tela de bipagem ágil (Mobile/Coletor)
│   └── api/
│       └── ocr/pallet-list/route.ts  # Extração estruturada da foto da folha
├── lib/
│   ├── supabase/                     # client.ts, server.ts, middleware.ts
│   └── barcode/lookup.ts             # Resolução De-Para (cliente + código)
└── components/ui/                    # Baseado em design_system_example/ui
```

## Fases & Tarefas Executáveis

### Fase 1: Fundação & Banco de Dados (`@database-design` + `@backend-specialist`)
1. **Bootstrap Next.js + Design System:** Criar app Next.js TypeScript com Tailwind e importar tokens de `design_system_example/tailwind.config.ts` e `globals.css`. → *Verificar:* `npm run dev` sobe com fonte `Inter`/`Source Code Pro` e cores `#0F172A`/`#0D9488`.
2. **Schema Supabase & RLS:** Aplicar migrations das 8 tabelas (`profiles`, `clients`, `products`, `product_barcodes`, `loads`, `load_expected_items`, `scan_events`, `divergences`), índices e políticas RLS. → *Verificar:* `supabase db push` ou SQL Editor sem erros; RLS ativo em todas as tabelas.
3. **Auth & Perfis:** Configurar `@supabase/ssr` com login e proteção de rotas no `middleware.ts`. → *Verificar:* usuário não autenticado redireciona para `/login`.

### Fase 2: Catálogo De-Para & Entrada de Cargas (`@backend-specialist` + `@frontend-specialist`)
4. **CRUD Clientes, Produtos & Multi-Códigos:** Tela e actions para cadastrar produtos e vincular múltiplos códigos de barras (`DUN-14`, `EAN-13`, código interno) por cliente. → *Verificar:* buscar `17896336006942` ou `435` retorna o mesmo produto.
5. **Nova Carga + OCR da Pallet List:** Upload de foto para Supabase Storage + `/api/ocr/pallet-list` retornando itens pré-preenchidos para revisão (e opção "Conferência Livre"). → *Verificar:* enviar foto de Pallet List e gerar rascunho editável de `load_expected_items`.

### Fase 3: Bipagem Ágil & Conciliação (`@frontend-specialist`)
6. **Tela de Bipagem (Origem & Descarga):** Input HID sempre focado + botão de câmera fallback, **botão "Confirmar Palete Completo"** (marca todas as caixas de um palete organizado sem bipar uma a uma), feedback sonoro/vibração, botão "Desfazer último bip" e busca rápida de produto. → *Verificar:* bipar 5 caixas seguidas sem tocar na tela e confirmar 1 palete fechado em 1 clique.
7. **Comparativo & Divergências:** Cálculo em tempo real **Previsto × Embarcado (Origem) × Recebido (Destino)** destacando Faltas, Sobras e Itens não previstos, com justificativa e foto no fechamento. → *Verificar:* fechar origem com 10 e destino com 8 gera divergência `-2` automática.

### Fase 4: Verificação Final (`@test-engineer`)
8. **Build, Lint & Fluxo E2E:** Rodar `npm run lint`, `npm run build` e testar ciclo completo (Cadastro → Carga → Bipagem Origem → Bipagem Destino com divergência). → *Verificar:* zero erros de build e divergência auditável salva no Supabase.
