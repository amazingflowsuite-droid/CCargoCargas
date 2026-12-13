# CCargo — Conferência e Separação de Cargas

Aplicação web (PWA Mobile-first + Painel Operacional) para controle de expedição na origem, triagem de cargas misturadas e conferência de descarga por código de barras.

## Stack
- **Next.js 15** (App Router, TypeScript, Server Actions)
- **Tailwind CSS**
- **Supabase** (PostgreSQL, Auth SSR, Row Level Security, Storage)
- **Gemini Vision API** (OCR opcional para foto de *Pallet List*)

## Configuração Local

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Copie `.env.example` para `.env.local` e preencha as variáveis:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `GEMINI_API_KEY` *(opcional, para leitura automática de foto da Pallet List)*
3. Execute as migrations em `supabase/migrations/` no SQL Editor do Supabase em ordem:
   - `20261212000001_initial_schema.sql`
   - `20261213000002_security_and_reconciliation.sql`
4. Inicie o servidor:
   ```bash
   npm run dev
   ```

## Deploy na Vercel

Importe o repositório na Vercel e configure as mesmas variáveis de ambiente (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` e opcionalmente `GEMINI_API_KEY`) em **Project Settings → Environment Variables**.
