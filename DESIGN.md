---
version: "1.0"
name: CCargo Operational Suite (ThoughtStream / Postum Adapted)
description: Identidade visual unificada da suíte CCargo Transportes (compartilhada entre CCargo Prospecção/Clientes e CCargo Conferência de Cargas).
colors:
  primary: "#0F172A"
  primary-hover: "#1E293B"
  accent: "#0D9488"
  accent-hover: "#0F766E"
  accent-surface: "#F0FDFA"
  accent-border: "#99F6E4"
  secondary: "#78716C"
  bg: "#FAFAF9"
  surface: "#F5F5F4"
  surface-raised: "#EFEDEB"
  card: "#FFFFFF"
  text-primary: "#1C1917"
  text-secondary: "#57534E"
  text-tertiary: "#A8A29E"
  border-subtle: "#E7E5E4"
  border-medium: "#D6D3D1"
  border-strong: "#78716C"
  status-active: "#059669"
  status-active-bg: "#ECFDF5"
  status-active-border: "#A7F3D0"
  status-warning: "#D97706"
  status-warning-bg: "#FEF3C7"
  status-warning-border: "#FDE68A"
  status-critical: "#DC2626"
  status-critical-bg: "#FEF2F2"
  status-critical-border: "#FECACA"
  status-transit: "#0369A1"
  status-transit-bg: "#F0F9FF"
  status-transit-border: "#BAE6FD"
typography:
  heading-display:
    fontFamily: Libre Baskerville
    fontSize: 24px
    fontWeight: 700
    lineHeight: 1.25
  heading-section:
    fontFamily: Inter
    fontSize: 18px
    fontWeight: 700
    lineHeight: 1.35
  body-md:
    fontFamily: Inter
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  label-micro:
    fontFamily: Inter
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: 0.06em
  code-barcode:
    fontFamily: Source Code Pro
    fontSize: 14px
    fontWeight: 600
    lineHeight: 1.4
rounded:
  sm: 4px
  md: 6px
  lg: 8px
  full: 9999px
spacing:
  2xs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 24px
  xl: 32px
components:
  navbar:
    backgroundColor: "{colors.bg}"
    height: 64px
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.card}"
    rounded: "{rounded.md}"
    padding: 12px
  button-accent:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.card}"
    rounded: "{rounded.md}"
    padding: 12px
  card-operational:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.lg}"
    padding: 20px
---

# CCargo Conferência — Design System Specification

## Overview

O sistema **CCargo Conferência de Cargas** compartilha a mesma identidade visual oficial do sistema irmão **CCargo Clientes (Prospecção Comercial)**, combinando sobriedade corporativa, superfícies claras aquecidas (`#FAFAF9`) que preservam o contraste do logotipo oficial `/logo-ccargo.webp` em fundos claros e alta legibilidade ergonômica para uso em celular com leitor de código de barras nas docas.

- **Design Read:** Aplicativo operacional B2B de logística e conferência de doca para conferentes e supervisores da CCargo, com linguagem limpa, editorial-industrial e guiada por tarefa, alinhada à suíte CCargo.
- **Dials:** `DESIGN_VARIANCE: 5` | `MOTION_INTENSITY: 3` | `VISUAL_DENSITY: 5`.

## Colors

- **Brand & Actions:** `primary` (`#0F172A` Slate 900) ancora botões principais de sistema (com ícones internos em `#0D9488`), enquanto `accent` (`#0D9488` Teal 600) destaca a etapa ativa, indicadores de leitura pronta e confirmações operacionais.
- **Surfaces:** O fundo global (`#FAFAF9`) e a `Navbar` translúcida (`#FAFAF9/95` com `backdrop-blur-md` e borda `#E7E5E4`) garantem leitura nítida do logotipo oficial `CCargo Transportes` sem inversões artificiais. Cartões operacionais usam `#FFFFFF` com borda `#E7E5E4`.
- **Semantic Status:**
  - `status-active` (`#059669` / fundo `#ECFDF5`): Carga conciliada, bip válido ou aprovação visual concluída.
  - `status-warning` (`#D97706` / fundo `#FEF3C7`): Coleta em andamento, sobra ou leitor fora de foco.
  - `status-critical` (`#DC2626` / fundo `#FEF2F2`): Falta de mercadoria, código inválido ou divergência aberta.
  - `status-transit` (`#0369A1` / fundo `#F0F9FF`): Carga liberada na origem e aguardando descarga no destino.

## Typography

- **Títulos Institucionais (Login / Cabeçalhos de Página):** `Libre Baskerville` (`700`), mantendo continuidade direta com o título *"Prospecção Comercial"* do `CCargoClientes` (aqui *"Conferência de Cargas"*).
- **Interface & Rótulos de Formulário:** `Inter` (`400`, `600`, `700`), utilizando micro-labels em caixa alta (`11px`–`12px`, `tracking-wider`, cor `#57534E`) nos campos de entrada.
- **Códigos de Barras, SKUs, Placas e Quantidades:** `Source Code Pro` (`font-mono`), garantindo alinhamento tabular em contadores (`166 / 166 cx`) e códigos `DUN-14`.

## Layout

1. **Top Navbar Global (`h-16`):** Fixa no topo (`sticky top-0 z-40`), exibindo `<CCargoLogo subtitleText="Conferência" secondaryText="Controle de Cargas" />` à esquerda, atalhos principais ao centro/direita (`Painel`, `Separar Caixa`, `Catálogo`), identificação nominal do operador logado com badge de perfil e botão `Sair`.
2. **Dashboard Guiado em 2 Etapas Operacionais:**
   - **Bloco 1 — Na Origem (Saída do Cliente):** CTA primário amplo *"Iniciar Nova Coleta no Cliente"* + lista imediata de coletas em bipagem no momento.
   - **Bloco 2 — No Destino (Chegada / Descarga):** Fila destacada de caminhões `Em Trânsito` / `Em Descarga` exibindo resumo de volumes e botão direto *"Conferir Chegada"*.
   - **Bloco 3 — Alertas & Histórico Recente:** Cargas com divergência pendente de supervisão e cargas concluídas.
3. **Rodapé Institucional:** Padronizado com o `CCargoClientes` (`bg-[#F5F5F4] border-t border-[#E7E5E4]`).

## Elevation & Depth

- `shadow-subtle` (`0 1px 3px rgba(0,0,0,0.05)`) para cartões de carga e linhas de conferência.
- `shadow-floating` (`0 10px 25px -5px rgba(0,0,0,0.08)`) reservado ao card de Login e modais de confirmação de segurança (ex.: trava do *"Está Tudo Certo"*).

## Shapes

- Cantos suavizados e sóbrios: `4px` (`sm`) para tags/badges de SKU e status, `6px` (`md`) para botões e inputs, `8px` (`lg`) para cartões principais e painéis.

## Components

- **`CCargoLogo`:** Reutiliza `/logo-ccargo.webp` com divisor vertical `#D6D3D1` e subtítulo em `#0D9488`.
- **Inputs com Ícone Interno (Padrão Login CCargo):** Campo `bg-[#FAFAF9] focus:bg-white border-[#D6D3D1]` com ícone `lucide-react` posicionado à esquerda (`pl-10`) e anel de foco `.focus-ring`.
- **Modal / Trava de Confirmação Visual:** Confirmação explícita exibindo total de produtos e caixas antes de gravar aprovação visual sem bipagem (`visual_ok`).

## Do's and Don'ts

- **Do:** Usar sempre fundo claro (`#FAFAF9` ou `#FFFFFF`) atrás do logotipo oficial `/logo-ccargo.webp`.
- **Do:** Priorizar botões com altura mínima de `44px` nas telas de doca (Origem e Destino) para operação fácil com uma mão no celular.
- **Don't:** Nunca usar gradientes roxos, cabeçalhos escuros pesados que escondam o logo da CCargo ou tabelas administrativas sem hierarquia de etapa.
- **Don't:** Nunca permitir aprovação visual da carga inteira sem passo explícito de confirmação com resumo de volumes.
