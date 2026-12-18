# Spec 007 — Central de Ajuda, Tutorial Interativo e Ajuda Contextual

## 1. Contexto & Objetivo

Usuários novos (`FORNECEDOR` e `ADMIN`) frequentemente têm dúvidas sobre como enviar notas fiscais (1 arquivo vs vários arquivos em lote), quais formatos são aceitos (XML NF-e, PDF DANFE nativo e PDF escaneado via OCR), o significado de cada status (`PENDENTE`, `APRAZADA`, `EM_ANALISE_GLOSA`, `PAGA`, `REJEITADA`) e como corrigir uma nota rejeitada.

**Objetivo:** Disponibilizar uma **Central de Ajuda (`/ajuda`)**, **Ajuda Contextual por Tela** no `AppShell` e um **Tour Guiado Interativo (Onboarding)** adaptado ao perfil do usuário (`ADMIN` vs `FORNECEDOR`), reduzindo erros operacionais e chamados de suporte.

### Escopo IN
- Catálogo estruturado e versionado de guias, passo a passo, fluxograma de status e FAQ em `apps/web/src/lib/help-content.ts`, filtrado por perfil (`ADMIN` | `FORNECEDOR`).
- Nova página `/ajuda` (`apps/web/src/app/ajuda/page.tsx`) acessível pelo menu principal do `AppShell`, contendo:
  - Busca instantânea por palavra-chave nos tópicos e FAQ.
  - Guias passo a passo visuais (Envio individual/em lote, Leitura de PDF/XML/OCR, Status da nota, Reenvio de rejeitadas, e para `ADMIN`: Empresas, Usuários, Conferência e Glosa).
  - Diagrama visual de status da nota (cards/fluxo com cores idênticas às badges do sistema).
  - FAQ em acordeão acessível (`button` + `aria-expanded` + navegação por teclado).
  - Botão para reabrir o Tour Guiado Interativo.
- Painel rápido de **Ajuda Contextual** (`apps/web/src/components/ajuda/ContextualHelpDrawer.tsx`) acionado por botão `?` no `AppShell`, exibindo automaticamente as dicas da rota atual (`/dashboard`, `/notas`, `/notas/nova`, `/notas/[id]`, `/empresas`, `/usuarios`, `/perfil`) + link para `/ajuda`.
- **Tour Guiado Interativo** (`apps/web/src/components/ajuda/OnboardingTour.tsx`) exibido no primeiro acesso ao `/dashboard` (4 passos para `FORNECEDOR`, 5 passos para `ADMIN`), com navegação `Anterior`/`Próximo`/`Pular`/`Concluir`, atalhos de teclado (`Escape`, setas) e persistência de conclusão por usuário.

### Escopo OUT
- Chat ao vivo, abertura de tickets ou envio de e-mails de suporte.
- CMS administrativo ou tabela de artigos no PostgreSQL.
- Hospedagem de vídeos externos (YouTube/Vimeo).

---

## 2. Modelos de Domínio & Persistência

Nenhuma alteração de schema ou migration é necessária (`0` migrations):

- **Persistência no Cliente (primária, imediata):** chave `opme_tutorial_v1_<userId>` em `localStorage` armazenando `{ completed: boolean, skipped: boolean, updatedAt: string }`.
- **Persistência Opcional no Servidor:** reaproveita o campo existente `usuarios.preferencias_ui` (`JSONB`, `NULL`) caso o usuário já tenha sincronização de preferências via `/perfil` (`PATCH /api/v1/auth/preferencias` se existente, ou fallback silencioso para `localStorage` sem quebrar a experiência).
- **Conteúdo de Ajuda:** tipado estaticamente em `apps/web/src/lib/help-content.ts` (zero consultas extras ao banco).

---

## 3. Contratos de API & Interfaces

Não há criação de novos endpoints obrigatórios na API; os contratos são interfaces TypeScript no frontend (`apps/web`):

```ts
export type HelpRoleScope = 'ALL' | 'ADMIN' | 'FORNECEDOR';

export interface HelpStep {
  title: string;
  description: string;
  tip?: string;
}

export interface HelpGuide {
  id: string;
  title: string;
  summary: string;
  category: 'envio' | 'status' | 'gestao' | 'seguranca';
  roles: HelpRoleScope;
  steps: HelpStep[];
}

export interface HelpFaqItem {
  id: string;
  question: string;
  answer: string;
  roles: HelpRoleScope;
  tags: string[];
}

export interface ContextualHelpEntry {
  routePrefix: string;
  title: string;
  tips: string[];
  relatedGuideId?: string;
}

export interface TourStep {
  id: string;
  title: string;
  description: string;
  targetRoute: string;
  ctaLabel?: string;
  roles: HelpRoleScope;
}
```

- **Rota Frontend:** `/ajuda` (autenticada via `AppShell`, acessível a `ADMIN` e `FORNECEDOR`).
- **Acessibilidade (WCAG 2.2 AA):**
  - Drawer contextual e modal do Tour com `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, foco inicial controlado e fechamento via `Escape`.
  - Acordeões do FAQ com `aria-expanded` e `aria-controls`.
  - Contraste mínimo 4.5:1 no tema escuro (`#18191B` / `#F3F4F6` / `#D1D5DB`).

---

## 4. Regras de Negócio & Invariantes

1. **Filtragem estrita por perfil:**
   - Usuários `FORNECEDOR` visualizam apenas guias, FAQs e passos de tour com `roles: 'ALL' | 'FORNECEDOR'`.
   - Usuários `ADMIN` visualizam todos os itens (`ALL`, `ADMIN` e `FORNECEDOR` quando marcado como `ALL`).
2. **Ajuda contextual automática por rota:**
   - O `ContextualHelpDrawer` resolve a rota atual (`usePathname()`) fazendo match do prefixo mais específico (ex.: `/notas/nova` antes de `/notas`; `/notas/[id]` quando houver segmento de ID).
3. **Exibição não invasiva do Tour Guiado:**
   - O Tour abre automaticamente **apenas** quando `opme_tutorial_v1_<userId>` não existe no `localStorage`.
   - Clicar em **Pular** ou **Concluir** grava imediatamente o estado e impede nova abertura automática até o usuário clicar explicitamente em **Refazer Tour Guiado** em `/ajuda`.
4. **Busca tolerante a acentos:**
   - A busca em `/ajuda` normaliza texto (`NFD` + remoção de diacríticos + lowercase), encontrando "glosa", "rejeitada", "lote", "ocr", "pdf", "cirurgiao", etc.

---

## 5. Conformidade LGPD & Segurança (Zero-Trust)

- **PII: NONE** — Nenhum dado pessoal real (nome de paciente, CPF, atendimento, CNPJ real de cliente) pode constar nos textos, exemplos ou ilustrações de `help-content.ts` ou nos componentes de ajuda. Todos os exemplos devem usar nomes claramente fictícios (ex.: `"Paciente Exemplo"`).
- **Segurança de Conteúdo:** Todo o conteúdo de ajuda é renderizado como JSX/texto puro React (proibido `dangerouslySetInnerHTML`), eliminando risco de XSS.
- **Anti-vazamento de privilégios na UI:** Documentação de ações exclusivas de `ADMIN` (cadastro de empresas, usuários, exclusão lógica e registro de glosa) não é exibida para `FORNECEDOR`.
- **Base legal / Transparência:** A seção de segurança da Central de Ajuda explica de forma clara a proteção LGPD (cifragem e auditoria de acesso aos dados clínicos).

---

## 6. Edge Cases & Modos de Falha

- **Navegação em modo privado / `localStorage` indisponível:** Leitura e escrita em `localStorage` devem ser encapsuladas em `try/catch`; se indisponível, o estado do tour permanece em memória durante a sessão sem lançar exceção.
- **Busca sem resultados em `/ajuda`:** Exibir estado vazio amigável com botão **Limpar busca** e sugestão de termos comuns (`lote`, `OCR`, `rejeitada`, `PDF`).
- **Mobile / Safari iOS:** Drawer contextual ocupa até `100vw` com scroll interno suave (`max-h-[85vh] overflow-y-auto`) e botões com área de toque mínima de `36px`.
- **Rota desconhecida ou sub-rota nova:** `ContextualHelpDrawer` cai em um fallback genérico com orientações gerais e link direto para `/ajuda`.

---

## 7. Critérios de Aceite & Matriz TDD (Gherkin)

- **AC-01 — Filtragem de conteúdo por perfil (Unit)**
  - **Dado** o catálogo `help-content.ts` com itens `ALL`, `ADMIN` e `FORNECEDOR`
  - **Quando** `getHelpGuidesForRole('FORNECEDOR')` e `getTourStepsForRole('FORNECEDOR')` são chamados
  - **Então** nenhum item exclusivo de `ADMIN` é retornado.
  - **Teste alvo:** `apps/web/test/help-content.spec.ts`

- **AC-02 — Busca normalizada sem acentos (Unit)**
  - **Dado** o catálogo de guias e FAQ
  - **Quando** `searchHelpContent('rejeicao', 'ADMIN')` ou `searchHelpContent('lote', 'FORNECEDOR')` é executado
  - **Então** retorna os guias e perguntas correspondentes mesmo sem acento ou diferença de maiúsculas/minúsculas.
  - **Teste alvo:** `apps/web/test/help-content.spec.ts`

- **AC-03 — Resolução de ajuda contextual por rota (Unit)**
  - **Dado** as rotas `/notas/nova`, `/notas/1234-uuid`, `/notas` e `/rota-inexistente`
  - **Quando** `getContextualHelpForRoute(pathname, role)` é chamado
  - **Então** retorna a ajuda específica de cada tela e fallback seguro para rota desconhecida.
  - **Teste alvo:** `apps/web/test/help-content.spec.ts`

- **AC-04 — Central de Ajuda (`/ajuda`) e Menu no `AppShell` (Build + UI)**
  - **Dado** um usuário autenticado (`ADMIN` ou `FORNECEDOR`)
  - **Quando** acessa `/ajuda` pelo menu do `AppShell` ou pelo botão de Ajuda Contextual
  - **Então** visualiza guias passo a passo, diagrama de status, busca instantânea, FAQ expansível e botão para reiniciar o tour guiado.
  - **Teste alvo:** `apps/web/src/app/ajuda/page.tsx` (`tsc --noEmit` + `next build`)

- **AC-05 — Tour Guiado Interativo no primeiro acesso (UI)**
  - **Dado** um usuário que ainda não concluiu o tour (`localStorage` vazio)
  - **Quando** acessa `/dashboard` e conclui ou pula o tour
  - **Então** o estado é salvo em `opme_tutorial_v1_<userId>` e o tour não abre automaticamente nos acessos seguintes, podendo ser reaberto em `/ajuda`.
  - **Teste alvo:** `apps/web/src/components/ajuda/OnboardingTour.tsx` (`tsc --noEmit` + `next build`)
