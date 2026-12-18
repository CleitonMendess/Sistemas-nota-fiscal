# Spec 008 — Auditoria e Sanitização de Linguagem Técnica na Interface (UX)

## 1. Contexto & Objetivo

A interface voltada aos usuários finais (equipe OPME do hospital e fornecedores) ainda exibe termos técnicos de infraestrutura, segurança e engenharia — como `Tesseract`, `OCR`, `AES-256-GCM`, `soft-delete`, `banco`, códigos HTTP (`403`), rotas internas (`/notas/nova`, `/notas/[id]`, `/empresas`, `/usuarios`) e nomes de enums internos (`ADMIN`, `FORNECEDOR`).

**Objetivo:** Auditar e substituir todo jargão técnico visível no frontend (`apps/web/src`) por linguagem clara, acessível e orientada ao negócio hospitalar/OPME, adicionando um teste automatizado de regressão para impedir que termos técnicos voltem à UI.

### Escopo IN
- Auditoria completa de textos visíveis ao usuário em:
  - `apps/web/src/lib/help-content.ts`
  - `apps/web/src/app/ajuda/page.tsx`
  - `apps/web/src/components/AppShell.tsx`
  - `apps/web/src/components/ajuda/ContextualHelpDrawer.tsx`
  - `apps/web/src/components/ajuda/OnboardingTour.tsx`
  - `apps/web/src/components/notas/BatchUploadPanel.tsx`
  - `apps/web/src/app/notas/nova/page.tsx` e `apps/web/src/app/notas/[id]/page.tsx` (mensagens visíveis ao usuário).
- Substituição de termos técnicos por equivalentes de negócio:
  - `Tesseract` / `OCR` / `camada de texto` → `leitura automática` / `PDF escaneado ou foto`.
  - `AES-256-GCM` / `cifrados no servidor` → `protegidos por criptografia`.
  - `soft-delete` / `banco` → `exclusão segura com registro de motivo` / `histórico do sistema`.
  - Rotas técnicas `(/notas/nova)`, `/notas/[id]`, `/empresas`, `/usuarios` → nomes dos menus (`Registrar Nota`, `detalhe da nota`, `Fornecedores`, `Usuários`).
  - Códigos HTTP (`(403)`) e enums crus (`ADMIN`, `FORNECEDOR`) em frases corridas → `Acesso restrito`, `Administrador` / `Equipe OPME`, `Fornecedor`.
- Teste automatizado de regressão (`apps/web/test/no-tech-jargon.spec.ts`) garantindo que o catálogo de ajuda e textos de orientação não contenham termos técnicos proibidos.

### Escopo OUT
- Renomeação de tipos TypeScript, enums de API, nomes de arquivos, rotas reais do Next.js ou logs internos de backend.
- Alteração de regras de negócio ou contratos REST.

---

## 2. Modelos de Domínio & Persistência

Nenhuma alteração de banco de dados ou migration (`0` migrations). Apenas ajustes de apresentação (copywriting) no frontend (`apps/web`).

---

## 3. Contratos de API & Interfaces

Sem alterações nos contratos de API (`/api/v1/*`) nem nas interfaces TypeScript de `help-content.ts`.
A busca em `apps/web/src/lib/help-content.ts` continua aceitando sinônimos informais via `tags` internas (ex.: se alguém digitar `"escaneado"` ou `"foto"`, encontra o guia de leitura automática) sem exibir jargão técnico na tela.

---

## 4. Regras de Negócio & Invariantes

1. **Lista de Termos Proibidos em Textos Visíveis da Ajuda/UI:**
   - Proibido exibir ao usuário final: `tesseract`, `ocr`, `aes-256`, `gcm`, `soft-delete`, `jwt`, `endpoint`, `payload`, `uuid`, `idempotency`, `(403)`, `(500)`, `/notas/nova`, `/notas/[id]`, `/empresas`, `/usuarios`.
2. **Clareza sem perda de precisão:**
   - As regras reais (limite de 20 arquivos, 10 MB por arquivo, 50 MB por lote, nota paga imutável, proteção LGPD) continuam explícitas em português simples.
3. **Nenhuma quebra funcional:**
   - Todos os links (`href`), filtros, badges e validações continuam operando exatamente com os mesmos valores internos.

---

## 5. Conformidade LGPD & Segurança (Zero-Trust)

- **PII: NONE** — Apenas ajuste de textos estáticos de interface.
- **Segurança por Obscuridade Positiva (Defense in Depth):** Remover nomes de bibliotecas/motores internos (`Tesseract`, `AES-256-GCM`, códigos internos e rotas) da UI reduz exposição desnecessária de detalhes de implementação (stack fingerprinting) para usuários externos.

---

## 6. Edge Cases & Modos de Falha

- **Usuários buscando por "foto" ou "escaneado" em `/ajuda`:** As sugestões de busca em `/ajuda` passam a ser `['lote', 'escaneado', 'rejeitada', 'paga', 'duplicada']`, retornando os guias e FAQs correspondentes.
- **Testes existentes (`help-content.spec.ts`):** Atualizar o teste de busca que antes buscava `'OCR'` para buscar `'escaneado'` (termo real de negócio).

---

## 7. Critérios de Aceite & Matriz TDD (Gherkin)

- **AC-01 — Zero termos técnicos no catálogo de ajuda (Unit)**
  - **Dado** todos os títulos, resumos, passos, dicas, FAQs, tour e ajuda contextual em `help-content.ts`
  - **Quando** a suíte de auditoria `no-tech-jargon.spec.ts` inspeciona todos os textos visíveis
  - **Então** nenhum termo proibido (`tesseract`, `ocr`, `aes-256`, `gcm`, `soft-delete`, `/notas/nova`, `/notas/[id]`, `/empresas`, `/usuarios`) é encontrado.
  - **Teste alvo:** `apps/web/test/no-tech-jargon.spec.ts`

- **AC-02 — Linguagem acessível nas telas principais (`/ajuda`, `AppShell`, `/notas/nova`)**
  - **Dado** um usuário navegando por `/ajuda`, `/notas/nova` ou tela de acesso restrito no `AppShell`
  - **Quando** lê instruções, sugestões de busca e mensagens de aviso
  - **Então** todos os textos usam termos do domínio OPME/NF-e sem códigos HTTP ou jargão de engenharia.
  - **Teste alvo:** `apps/web/test/no-tech-jargon.spec.ts` + `tsc --noEmit`
