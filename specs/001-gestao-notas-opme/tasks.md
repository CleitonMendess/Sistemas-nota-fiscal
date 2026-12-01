# Tarefas — 001: Gestão de Notas Fiscais OPME

> **Como usar:** as tarefas são executadas em ordem de fase. Cada tarefa só pode ser marcada como concluída se cumprir a Constituição (`specs/constitution.md`) e citar os FR/US que atende. `[P]` = paralelizável.

---

## Fase 0 — Fundações

- [ ] **T-001** Inicializar monorepo pnpm (`apps/web`, `apps/api`, `packages/shared`) com TypeScript, ESLint e Prettier. *Ref: plan §1*
- [ ] **T-002** Criar `docker-compose.yml` com PostgreSQL 16 e volumes locais. *Ref: plan §1*
- [ ] **T-003** Configurar Prisma: conexão via `DATABASE_URL`, script `migrate` e `studio` no `apps/api`. *Ref: plan §3*
- [ ] **T-004** `[P]` Padronizar resposta de erro da API (`statusCode/message/error`) e utilitário de exceção HTTP. *Ref: plan §4*
- [ ] **T-005** `[P]` Health check `GET /api/health` retornando 200 (usado pelo CI e docker).

## Fase 1 — Dados e Autenticação

- [ ] **T-010** Modelagem Prisma completa (`Empresa`, `Usuario`, `NotaFiscal`, `Auditoria`) + migração inicial. **DoD:** `migrate dev` roda em banco vazio. *Ref: plan §3, Const. Art. VI*
- [ ] **T-011** `[P]` Validador de CNPJ (normalização + dígitos verificadores) em `packages/shared` com testes unitários (válidos, inválidos, mascarados). *Ref: FR-9*
- [ ] **T-012** Módulo de Auth: `POST /auth/login` com bcrypt, emissão de JWT (8h) e erros 401 genéricos. *Ref: FR-1, FR-2, US-01*
- [ ] **T-013** `JwtAuthGuard` com revalidação de `ativo` por request + `RolesGuard` (`@Roles(Perfil)`). *Ref: FR-5, US-07*
- [ ] **T-014** Testes de API do login: credenciais válidas, senha errada, usuário inativo, payload inválido. *Ref: US-01, Const. Art. V*

## Fase 2 — Empresas e Usuários (Admin)

- [ ] **T-020** CRUD de Empresas: listagem paginada com filtros (`tipo`, `status`), cadastro com validação de CNPJ e 409 de duplicidade. *Ref: FR-6, FR-7, US-02*
- [ ] **T-021** `PATCH /empresas/:id/status` (ativar/inativar) com registro em `Auditoria`. *Ref: FR-8, NFR-3*
- [ ] **T-022** Regra de empresa inativa: bloqueio de login (401) e bloqueio de criação de notas (422). *Ref: FR-8, US-03*
- [ ] **T-023** CRUD de Usuários: listagem, cadastro (e-mail único → 409), ativar/inativar. *Ref: FR-3, FR-4, US-07*
- [ ] **T-024** Testes: duplicidade de CNPJ/e-mail, permissões (FORNECEDOR recebe 403 em todas as rotas Admin). *Ref: Const. Art. V*

## Fase 3 — Notas Fiscais (núcleo)

- [ ] **T-030** `POST /notas`: criação pelo FORNECEDOR usando `empresa_id` do token; validações FR-11 (valor > 0, datas, `mes_referencia` AAAA-MM, NFe única por fornecedor); status inicial PENDENTE. *Ref: FR-10…FR-12, US-03*
- [ ] **T-031** Tabela de transições válidas + `PATCH /notas/:id/status` com 409 em transição inválida, 409 se PAGA e gravação em `Auditoria` (`{ de, para, usuario }`). *Ref: FR-15, seção 4 da spec*
- [ ] **T-032** Testes unitários da máquina de estados: todas as transições válidas e todas as inválidas. *Ref: Const. Art. V.1*
- [ ] **T-033** `GET /notas` com filtros (status, mês, fornecedor p/ ADMIN, tipo) + paginação; escopo FORNECEDOR imposto no service (ignora `fornecedor_id` da query). *Ref: FR-13, US-05*
- [ ] **T-034** `GET /notas/:id` com retorno 404 (não 403) para nota de terceiro quando FORNECEDOR. *Ref: US-05*
- [ ] **T-035** `PATCH /notas/:id` (edição) permitida apenas com status PENDENTE; 409 caso contrário. *Ref: FR-14*
- [ ] **T-036** `motivo_rejeicao` preenchido na transição → REJEITADA e exibido ao fornecedor; transição REJEITADA → PENDENTE pelo dono. *Ref: Q1, seção 4*
- [ ] **T-037** Testes de isolamento entre empresas (fornecedor A não lê/vê lista/altera da empresa B). *Ref: US-05, Const. Art. II.3*

## Fase 4 — Painel Financeiro

- [ ] **T-040** `GET /dashboard/resumo` com agregações por `mesReferencia`: a pagar (PENDENTE+APROVADA), pago (PAGA), contagem por status. *Ref: FR-16, US-06*
- [ ] **T-041** Testes das agregações com fixture cobrindo todos os status e mudança de mês. *Ref: US-06*

## Fase 5 — Frontend

- [ ] **T-050** `[P]` Setup Next.js + Tailwind; layout base, tema Rede Medical, cliente HTTP com Bearer e tratamento de 401. *Ref: plan §6*
- [ ] **T-051** Tela `/login` com redirecionamento por perfil. *Ref: US-01*
- [ ] **T-052** Middleware de proteção de rotas por perfil + tela 403 amigável. *Ref: matriz §2.1*
- [ ] **T-053** `[P]` Tela `/empresas` + formulário de cadastro (máscara CNPJ, erros inline). *Ref: US-02*
- [ ] **T-054** `[P]` Tela `/usuarios` + formulário de cadastro. *Ref: US-07*
- [ ] **T-055** Tela `/notas` com filtros, paginação e ações de status (Aprovar/Rejeitar/Pagar — visíveis só para ADMIN). *Ref: US-04, US-05*
- [ ] **T-056** Tela `/notas/nova` com validação Zod compartilhada e campo empresa imutável. *Ref: US-03*
- [ ] **T-057** Tela `/notas/[id]` com detalhe, `motivo_rejeicao` e timeline de status. *Ref: US-04, Q1*
- [ ] **T-058** Tela `/dashboard` com cards financeiros e seletor de `mes_referencia`. *Ref: US-06*

## Fase 6 — Endurecimento e Encerramento

- [ ] **T-060** Sanitização de logs (remover `paciente`, senhas, tokens). *Ref: NFR-4, Const. Art. III*
- [ ] **T-061** Índices e revisão de performance (EXPLAIN nas listagens com seed de 10 mil notas). *Ref: NFR-2*
- [ ] **T-062** E2E dos fluxos felizes + teste de vazamento entre empresas. *Ref: plan §7*
- [ ] **T-063** Seed de desenvolvimento (1 hospital, 2 fornecedores, usuários demo, notas em todos os status). *Ref: DoD*
- [ ] **T-064** Atualizar o `README.md` real (como rodar com Docker, variáveis de ambiente, contas de teste). *Ref: DoD §8*
- [ ] **T-065** Revisão final contra a Definition of Done da spec; marcar perguntas abertas Q1–Q6 como resolvidas/adiadas.

---

## Resumo de dependências

```
Fase 0 ─► Fase 1 ─► Fase 2 ─► Fase 3 ─► Fase 4 ─► Fase 5 ─► Fase 6
                     └────────── T-050 a T-054 podem rodar em paralelo com Fase 2–4 `[P]`
```
