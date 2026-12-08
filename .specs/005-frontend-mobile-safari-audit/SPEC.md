# SPEC: Auditoria Frontend, Responsividade Mobile/Notebook e Compatibilidade Safari (`005-frontend-mobile-safari-audit`)

- **Status:** `IMPLEMENTED`
- **Data:** `2026-12-08`
- **Arquitetura Alvo:** `Frontend` (`apps/web`)
- **Origem:** Auditoria técnica de UI/UX, responsividade (`375px` mobile, `768px` tablet, `1280px+` notebook), acessibilidade WCAG 2.2 AA e compatibilidade Safari/iOS Safari.

## 1. Contexto & Objetivo

- **Problema:** A auditoria do frontend identificou cinco problemas críticos de compatibilidade mobile/Safari e layout:
  1. `AppShell.tsx` não possui `min-w-0` no container `flex-1`, permitindo que tabelas largas expandam o viewport além de `100vw`; o header mobile (`lg:hidden`) omite `Registrar Nota` e `Fornecedores` e o popover de notificações (`w-80`) pode vazar em telas de `375px`.
  2. `openNotaPdf` (`apps/web/src/lib/api.ts`) chama `window.open` após `await fetch`, sendo bloqueado pelo popup blocker do Safari/iOS Safari.
  3. `openNotasReportPdf` (`apps/web/src/lib/reports.ts`) falha com `alert` quando o Safari bloqueia `window.open('', '_blank')` em vez de acionar fallback de impressão via `<iframe>` oculto.
  4. `layout.tsx` e `globals.css` não configuram `viewportFit: 'cover'`, `min-h-dvh`, `overflow-x: clip`, nem regra `font-size: 16px` em inputs mobile para evitar auto-zoom no iOS Safari.
  5. Modais em `notas/[id]/page.tsx` e `dashboard/page.tsx` sem `max-h-[90dvh] overflow-y-auto` podem cortar conteúdo em notebooks pequenos ou celulares.
- **Escopo IN:**
  - `Viewport` com `viewportFit: 'cover'` e `globals.css` adaptado para iOS Safari (prevenção de auto-zoom, `overflow-x: clip`, safe-area).
  - Drawer mobile completo no `AppShell.tsx` com `min-w-0`, `min-h-dvh`, fechamento por `Escape`, alvos touch `>= 44px` e popover de notificações responsivo.
  - Abertura síncrona / fallback seguro de PDF em `openNotaPdf` e fallback via `<iframe>` em `openNotasReportPdf` para Safari/iOS.
  - Modais e cabeçalhos flexíveis (`flex-wrap`, `max-h-[90dvh] overflow-y-auto`) nas páginas principais (`notas`, `dashboard`, `notas/[id]`).
- **Escopo OUT:** Alterações de API backend, mudança de paleta/identidade visual ou reescrita de fluxos de negócio.

## 2. Modelos de Domínio & Persistência

- `N/A` no banco de dados (alteração exclusiva de camada de apresentação `apps/web`). Nenhuma tabela ou migration é modificada.

## 3. Contratos de API & Interfaces

- Mantém integralmente os contratos REST de `/api/v1/*` definidos em `.specs/003-sistema-notas-opme-completo/SPEC.md`.
- **Contratos internos de UI (`apps/web/src/lib/api.ts`, `apps/web/src/lib/reports.ts`):**
  - `openNotaPdf(notaId: string): Promise<void>` — abre janela pré-autorizada no gesto do usuário antes do `await fetch` (com fallback `<a download>` caso bloqueado).
  - `openNotasReportPdf(notas, filtersSummary, options): void` — usa `window.open` quando permitido e fallback automático via `<iframe>` oculto + `print()` quando bloqueado pelo Safari.

## 4. Regras de Negócio & Invariantes

- `INV-FE-01` (Navegação Completa por Perfil): Em mobile (`< lg`), o drawer exibe exatamente os mesmos itens permitidos ao perfil (`ADMIN` vs `FORNECEDOR`) que a sidebar desktop.
- `INV-FE-02` (Zero Vazamento Horizontal): O container principal do `AppShell` usa `min-w-0` para conter tabelas em `overflow-x-auto` sem gerar scroll horizontal na página.
- `INV-FE-03` (Compatibilidade Safari): Abertura de PDF e impressão de relatórios funcionam mesmo com bloqueador de pop-ups assíncrono ativo no Safari/iOS.

## 5. Conformidade LGPD & Segurança (Zero-Trust)

- **Dados Pessoais / Sensíveis (PII/PHI):** Mantém omissão de `paciente` nos relatórios (`reports.ts`) e `escapeHtml` contra XSS no HTML gerado para impressão.
- **Tokens & Sessão:** Access token permanece apenas em memória (`accessTokenMemory`), sem `localStorage`/`sessionStorage`; `openNotaPdf` usa `noopener,noreferrer` quando aplicável e revoga `Blob URL` após uso.

## 6. Edge Cases & Modos de Falha

- `EC-01` (Safari bloqueia `window.open` em `openNotaPdf`): Aciona fallback de download via elemento `<a href={blobUrl} download>` para não deixar o usuário sem o PDF.
- `EC-02` (Safari bloqueia `window.open` em `openNotasReportPdf`): Cria `<iframe>` oculto com `srcdoc` / `document.write`, aciona `contentWindow.print()` e remove o iframe após a impressão.
- `EC-03` (Teclado virtual iOS Safari): Inputs e selects com `font-size: 16px` em `< 768px` evitam zoom automático da viewport ao focar formulários.

## 7. Critérios de Aceite & Matriz TDD (Gherkin)

### `AC-01`: Fallback de Impressão de Relatório no Safari (`openNotasReportPdf`)
- **Test Target:** `apps/web/test/reports.spec.ts`
- **Given** um navegador Safari onde `window.open` retorna `null`
- **When** `openNotasReportPdf` é chamado com uma lista de notas
- **Then** o gerador cria um `<iframe>` oculto com o HTML escapado (sem nome de paciente) e aciona `print()` sem lançar exceção nem depender de `alert`.

### `AC-02`: Build de Produção e Typecheck do Frontend
- **Test Target:** `apps/web/test/reports.spec.ts`
- **Given** todas as adaptações responsivas e de Safari aplicadas em `apps/web/src/`
- **When** `pnpm --filter @opme/web test`, `tsc --noEmit` e `next build` são executados
- **Then** todos os testes passam e o build de produção finaliza com exit code `0`.
