# SPEC: Filtros de Notas (UX/Design) e Ordenação Padrão por Data de Cirurgia (`013-filtros-notas-fornecedor-ux`)

- **Status:** `READY_FOR_REVIEW`
- **Data:** `2026-12-21`
- **Arquitetura Alvo:** `Frontend (Next.js App Router + Tailwind CSS)` + verificação de contrato da `API` (`GET /api/v1/notas`)

## 1. Contexto & Objetivo
- **Problema:**
  1. Na tela `/notas`, o painel de filtros está visualmente desalinhado com o restante do tema (superfícies escuras fixas em contraste brusco com tabela clara/editorial), sem sombras sutis nas legendas/campos, sem `htmlFor`/`id` explícitos e com legendas longas.
  2. O campo **Referência** usa `<input type="month" />`, que exibe o placeholder nativo feio `------- de ----` em navegadores Chromium/Edge em português e varia no Safari/iOS.
  3. Embora o estado inicial já use `sortBy='dataCirurgia'`, **não há indicação visual clara** para o fornecedor de que a visualização padrão é por **Data da Cirurgia (mais recentes primeiro)**, nem restauração explícita dessa ordenação ao limpar filtros ou ao entrar pela primeira vez no perfil `FORNECEDOR`.
- **Escopo IN:**
  - Garantir ordenação padrão explícita por `dataCirurgia` (`desc`, com `nulls: 'last'` já implementado na API) no carregamento inicial e ao clicar em **Limpar** para `FORNECEDOR` (mantendo ordenação alternável por coluna na tabela).
  - Extrair um componente dedicado, responsivo e acessível: `apps/web/src/components/notas/NotasFiltersBar.tsx` + utilitário de opções de mês (`apps/web/src/lib/month-options.ts`).
  - Substituir `<input type="month" />` de **Referência** por um `<select>` estilizado com opções amigáveis (ex.: `Todos os meses`, `Dez/2026`, `Nov/2026`, ..., últimos 18 meses + próximos 3 meses), eliminando totalmente o placeholder `------- de ----`.
  - Redesenhar os cards de filtro com:
    - Legendas curtas, claras e com sombra sutil (`drop-shadow-[0_1px_1px_rgba(0,0,0,0.06)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]`) ou etiqueta flutuante limpa em cima de cada campo;
    - Caixas de texto/selects com borda suave, cantos arredondados (`rounded-lg`), `shadow-xs` / `shadow-sm`, anel de foco acessível (`focus-visible:ring-2 focus-visible:ring-[#2A6F68]/40`), altura uniforme (`h-9`), ícones sutis (`Calendar`, `Search`, `SlidersHorizontal`) e suporte consistente aos modos **claro e escuro**;
    - Faixa de **filtros ativos** (chips removíveis individualmente com `×`), sempre exibindo o chip informativo de ordenação padrão **`Cirurgia: mais recentes`** para reforçar que esse é o recorte padrão do fornecedor;
    - Botão **Limpar** desabilitado visualmente quando não há filtros ativos (ou sempre pronto para restaurar `dataCirurgia desc`).
  - Atualizar o título/subtítulo e o alinhamento com a tabela de `/notas` (mantendo o botão de Relatórios oculto para `FORNECEDOR`).
- **Escopo OUT:**
  - Não altera schema Prisma nem cria migrations.
  - Não altera permissões/RBAC ou lógica de negócios de glosa/pagamento.
  - Não altera endpoints de escrita (`POST`, `PATCH`, `DELETE`).
  - Não altera a visualização da página `/notas/[id]`.

## 2. Modelos de Domínio & Persistência
Nenhuma alteração de banco de dados. Os filtros reutilizam os campos já indexados em `notas_fiscais`:

| Entidade | Campo | Tipo | Constraints / Índices | PII / LGPD |
| :--- | :--- | :--- | :--- | :--- |
| `NotaFiscal` | `data_cirurgia` | `Date?` | `@@index([dataCirurgia])` | `Public` |
| `NotaFiscal` | `data_emissao` | `Date` | `@@index([dataEmissao])` | `Public` |
| `NotaFiscal` | `mes_referencia` | `VarChar(7)` | `@@index([mesReferencia])` | `Public` |
| `NotaFiscal` | `status_pagamento` | `StatusPagamento` | `@@index([statusPagamento])` | `Public` |
| `NotaFiscal` | `fornecedor_id` | `UUID` | `@@index([fornecedorId, statusPagamento])` | `Public` |

- **Índices Compostos:** existentes e suficientes para o volume atual.
- **Migração:** `NONE` (somente camada de apresentação e parâmetros de query já suportados).

## 3. Contratos de API & Interfaces
### `GET /api/v1/notas` (contrato já existente)
- **Auth / RBAC:** `JwtAuthGuard` — `FORNECEDOR` recebe apenas notas do próprio `fornecedorId` (anti-BOLA garantido no backend).
- **Query Params relevantes:**
  - `sortBy`: `'dataCirurgia' | 'dataEmissao' | 'vencimento' | 'valorTotal'` (padrão no frontend: `'dataCirurgia'`)
  - `order`: `'asc' | 'desc'` (padrão no frontend: `'desc'`)
  - `mesReferencia`: `YYYY-MM` (opcional; enviado apenas quando selecionado no `<select>`)
  - `dataCirurgiaInicio` / `dataCirurgiaFim`: `YYYY-MM-DD` (opcional)
  - `dataEmissaoInicio` / `dataEmissaoFim`: `YYYY-MM-DD` (opcional)
  - `status`, `tipo`, `paciente`, `busca`, `fornecedorId` (ADMIN only)
- **Responses:**
  - `200 OK`: `{ data: NotaItem[], meta: { page, total, totalPages } }`
  - `401 Unauthorized`: `{ code: "TOKEN_INVALID" }`

### Interface do novo componente `NotasFiltersBar.tsx`
```ts
export interface NotasFiltersValues {
  fornecedorId: string;
  tipo: string;
  paciente: string;
  busca: string;
  status: string;
  mesReferencia: string;
  dataEmissaoInicio: string;
  dataEmissaoFim: string;
  dataCirurgiaInicio: string;
  dataCirurgiaFim: string;
  sortBy: 'dataEmissao' | 'dataCirurgia' | 'vencimento' | 'valorTotal';
  order: 'asc' | 'desc';
}
```
- **Legendas curtas padronizadas (máx. 2 palavras):**
  - `Fornecedor` (ADMIN) / `Tipo` (FORNECEDOR)
  - `Paciente`
  - `Busca` (placeholder: `NF-e, guia, convênio...`)
  - `Status`
  - `Referência` (`<select>` sem `------- de ----`)
  - `Cirurgia de` / `Cirurgia até`
  - `Emissão de` / `Emissão até`

## 4. Regras de Negócio & Invariantes
- `INV-01`: Ao abrir `/notas` sem parâmetros de ordenação na URL, a tela DEVE consultar a API com `sortBy=dataCirurgia&order=desc` (notas com `dataCirurgia` nula permanecem ao final, `nulls: 'last'`).
- `INV-02`: Ao clicar em **Limpar**, todos os filtros de texto/status/data são zerados **e** a ordenação retorna para `dataCirurgia` (`desc`).
- `INV-03`: O campo **Referência** NÃO pode renderizar `<input type="month" />` nativo; deve usar `<select>` controlado com valores `YYYY-MM` e rótulos em português (`Dez/2026`, etc.), com opção inicial `""` → `Todos os meses`.
- `INV-04`: O usuário `FORNECEDOR` continua sem acesso ao botão/painel de Relatórios e sem seletor de `Fornecedor`.
- `INV-05`: Todo campo de filtro deve possuir `label` associado via `htmlFor`/`id`, foco visível (`focus-visible:ring-2`), contraste WCAG 2.2 AA (≥ 4.5:1) e legenda curta com sombra sutil (`drop-shadow`).
- `INV-06`: Se a URL contiver `?mesReferencia=YYYY-MM` fora da janela padrão gerada, essa opção deve ser injetada dinamicamente no `<select>` para não perder o valor selecionado.

## 5. Conformidade LGPD & Segurança (Zero-Trust)
- **Dados Pessoais / Sensíveis (PII/PHI):** O campo `paciente` é tratado apenas como critério de busca em memória/estado React e enviado via query string sobre HTTPS (`GET /api/v1/notas`); não é gravado em `localStorage`, `sessionStorage` nem exibido em logs.
- **Base Legal (LGPD Art. 7º/11º):** Execução de contrato / tutela da saúde (mesma base já vigente no módulo de notas).
- **Mascaramento de Logs & Criptografia:** Sem alteração no backend; criptografia AES-256-GCM de `paciente` e `atendimentoCodigo` permanece inalterada.
- **Mitigação OWASP (BOLA/IDOR, Injection, XSS, CSRF, Rate Limit):** `FORNECEDOR` nunca envia `fornecedorId` e o backend continua impondo escopo por `usuario.empresaId`; labels e chips usam renderização React segura (sem `dangerouslySetInnerHTML`).

## 6. Edge Cases & Modos de Falha
- `EC-01` (Valor de `mesReferencia` vindo da URL fora da lista padrão): incluir a opção dinâmica `YYYY-MM` formatada no `<select>`.
- `EC-02` (Datas invertidas `Início > Fim`): exibir alerta discreto e não quebrar a listagem.
- `EC-03` (Mobile / Safari iOS `375px`): grid empilhado (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4` / `lg:grid-cols-5`) sem overflow horizontal; inputs com `text-sm sm:text-xs` ou altura confortável (`min-h-[38px]`) evitando zoom indesejado no iOS.
- `EC-04` (Notas sem `dataCirurgia`): exibidas ao final da ordenação `dataCirurgia desc`, sem erro de formatação.
- `EC-05` (Todos os filtros vazios): estado neutro exibindo apenas o chip de ordenação padrão (`Cirurgia ↓ mais recentes`) e botão `Limpar` discreto.

## 7. Critérios de Aceite & Matriz TDD (Gherkin)
### `AC-01`: Ordenação padrão por data de cirurgia para fornecedor
- **Test Target:** `apps/web/test/notas-filters.spec.ts`
- **Given** um usuário `FORNECEDOR` acessando `/notas` pela primeira vez
- **When** a tela inicializa ou o usuário clica em `Limpar`
- **Then** a query enviada para `/notas` usa `sortBy=dataCirurgia` e `order=desc`
- **And** o chip visual de ordenação padrão `Cirurgia · mais recentes` é exibido.

### `AC-02`: Seletor de Referência sem placeholder nativo `------- de ----`
- **Test Target:** `apps/web/test/notas-filters.spec.ts`
- **Given** o painel de filtros renderizado em `/notas`
- **When** o usuário inspeciona o campo `Referência`
- **Then** ele é um `<select>` com opção padrão `Todos os meses` e opções `YYYY-MM` formatadas em português (`Dez/2026`, `Nov/2026`, ...)
- **And** se houver um `mesReferencia` válido fora da janela padrão (ex.: vindo da URL), ele aparece selecionado na lista.

### `AC-03`: Design aprimorado, legendas curtas com sombra e acessibilidade WCAG
- **Test Target:** `apps/web/test/notas-filters.spec.ts`
- **Given** o componente `NotasFiltersBar`
- **When** renderizado para `FORNECEDOR` e `ADMIN`
- **Then** todos os campos possuem `label` curto vinculado via `htmlFor`/`id`, estilo responsivo claro/escuro com sombra suave na legenda e nos inputs, e nenhum jargão técnico.

### `AC-04`: Remoção individual de filtros via chips
- **Test Target:** `apps/web/test/notas-filters.spec.ts`
- **Given** filtros ativos (`status`, `mesReferencia`, `dataCirurgiaInicio`, `busca`)
- **When** o usuário clica no `×` de um chip específico
- **Then** apenas aquele filtro é limpo e a página volta para `1`.
