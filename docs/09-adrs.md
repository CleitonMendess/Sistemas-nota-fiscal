# 09 — Decisões Arquiteturais (ADRs)

> Formato: contexto → decisão → consequências. Status: **Aceito** (mudanças exigem novo ADR que supra o anterior).

---

## ADR-001 — Monorepo com pnpm workspaces

**Contexto:** frontend e backend evoluem juntos; schemas de validação precisam ser compartilhados.
**Decisão:** repositório único com `apps/web`, `apps/api` e `packages/shared` (schemas Zod + tipos), gerenciado por pnpm workspaces.
**Consequências:** + tipos end-to-end e refatoração atômica; − build/CI um pouco mais complexos que dois repos.

## ADR-002 — NestJS em vez de Express puro

**Contexto:** os requisitos giram em torno de RBAC por rota, validação e máquina de estados (FR-5, FR-15).
**Decisão:** NestJS (Guards, Pipes, módulos) no backend.
**Consequências:** + estrutura pronta para guards/roles e testes; − curva de aprendizado/decoradores. Express puro exigiria construir essa camada à mão.

## ADR-003 — PostgreSQL + Prisma ORM

**Contexto:** domínio financeiro relacional (Constituição Art. VI); README sugere Prisma.
**Decisão:** PostgreSQL 16 com Prisma e migrations versionadas.
**Consequências:** + tipagem e migrations auditáveis; − dependência do schema Prisma como fonte única (mudanças passam pela spec).

## ADR-004 — JWT stateless com revalidação de `ativo` por request

**Contexto:** inativação de usuário/empresa precisa valer **imediatamente** (RN-11, RN-12), mas sem complexidade de blacklist.
**Decisão:** JWT de 8h sem estado + consulta do `ativo` no banco a cada request no `JwtAuthGuard` (1 lookup por PK — barato).
**Consequências:** + revogação efetiva sem infra extra; − 1 query a mais por request (aceitável no volume da Fase 1). Blacklist/refresh tokens ficam para Fase 2 se necessário.

## ADR-005 — Dinheiro como DECIMAL(12,2) e string no JSON

**Contexto:** float causa erros de centavos em somas financeiras (R2 do doc 08); JS não tem decimal nativo.
**Decisão:** `DECIMAL(12,2)` no Postgres; no transporte JSON, valores como **string** (`"12400.00"`); conversão para exibição só na UI.
**Consequências:** + precisão exata e auditoria confiável; − clientes precisam converter (centralizado em `packages/shared`).

## ADR-006 — Auditoria append-only em tabela dedicada

**Contexto:** NFR-3/RN-15 exigem trilha "quem/quando/de→para"; confiança exige que o log não seja editável.
**Decisão:** tabela `auditoria` sem endpoints de update/delete; escrita apenas pelos services nas ações relevantes.
**Consequências:** + trilha confiável e simples; − sem histórico de diff completo de campos (só eventos-chave) na Fase 1.

## ADR-007 — Inativação lógica (sem delete físico)

**Contexto:** integridade financeira e retenção fiscal (Constituição Art. I.4, RN-16).
**Decisão:** `statusAtivo` (empresas), `ativo` (usuários); notas nunca são apagadas — PAGA é imutável e as demais seguem a máquina de estados.
**Consequências:** + histórico íntegro; − listagens precisam filtrar status ativo onde couber.

## ADR-008 — Validação compartilhada com Zod

**Contexto:** mesmas regras (FR-11, RN-06…RN-09) devem valer na UI e na API.
**Decisão:** schemas Zod em `packages/shared`, usados pelos formulários e pelos pipes do NestJS.
**Consequências:** + uma única fonte de verdade das validações; − acoplamento entre apps (mitigado pelo monorepo).

## ADR-009 — Escopo de acesso resolvido no service (não na query da UI)

**Contexto:** US-05 — fornecedor não pode ampliar escopo por parâmetros.
**Decisão:** o `empresaId` vem **sempre** do token e é aplicado no `WHERE` dentro do service; o frontend não envia identidade.
**Consequências:** + segurança imutável independente do cliente; − levemente menos flexível para features futuras de "ver em nome de" (que exigiriam novo design de permissões).
