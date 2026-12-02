# Tarefas — 001: Gestão de Notas Fiscais OPME

> **Status:** ✅ Pronto para execução (dados **sintéticos** apenas)
> **Execução real:** controlada por `.specs/001-gestao-notas-opme/dag.json` (tarefas, `depends_on`, arquivos por tarefa, critérios `AC-`). Este arquivo é a **visão humana de leitura** do DAG; divergência entre os dois é bug.
>
> Executar: `python3 ~/.agents/skills/spec-driven-development/scripts/sdd_gate.py .specs/001-gestao-notas-opme` (deve retornar `exit 0`). Rodar `lgpd_sec_scan` antes de qualquer diff de código.

## DAG: arquivos

| Arquivo | Papel |
|---------|-------|
| [`.specs/001-gestao-notas-opme/SPEC.md`](../../.specs/001-gestao-notas-opme/SPEC.md) | Spec normativa (seções 1–7, AC-01…AC-42) |
| [`.specs/001-gestao-notas-opme/dag.json`](../../.specs/001-gestao-notas-opme/dag.json) | Grafo de execução (validação determinística) |
| [`.specs/001-gestao-notas-opme/plan.md`](plan.md) | Plano técnico derivado |

## Visão por Fase

### Fase 0 — Fundações
- T-001 monorepo pnpm (apps/api, apps/web, packages/shared) + env example
- T-002 docker-compose (Postgres 16 + API + Web)
- T-003 Prisma (cliente, migrate/deploy/studio)
- T-004 padrão de erro `{code,message,fields}`
- T-005 `GET /api/v1/health`

### Fase 1 — Dados e Autenticação
- T-010 schema Prisma completo + migração com CHECKs/índice único de hospital
- T-011 validadores shared (CNPJ, e-mail, normalização)
- T-012 login (bcrypt, JWT 15min, refresh cookie, rate limit, auditoria LOGIN)
- T-013 JwtAuthGuard + RolesGuard + revogação por request + logout
- T-014 validação CTs de login
- T-015 rotação de refresh (família) + limpeza de sessões

### Fase 2 — Empresas e Usuários (Admin)
- T-020 CRUD Empresas (CNPJ, single hospital, filtros/paginação)
- T-021 status de empresa + revogação de famílias + bloqueio de inativar hospital
- T-022 bloqueio de empresa inativa (login/refresh e emissão/reenvio)
- T-023 CRUD Usuários (e-mail único, papel-empresa)
- T-024 CTs de duplicidade e 403 em rotas admin
- T-025 inativação de usuário (self/last admin, revoga famílias)
- T-026 CTs de usuários
- T-027 Idempotency-Key (persistência e reuso)
- T-028 CTs de idempotência/retry

### Fase 3 — Notas Fiscais (núcleo)
- T-030 `POST /notas` (token, empresa ativa/tipo, INV-06/07/08, PENDENTE, versao 1)
- T-032 (tdd-red) testes unitários da máquina de estados
- T-031 `PATCH /notas/:id/status` (transições, dataPagamento, motivo, versao, transação)
- T-033 `GET /notas` (filtros, paginação, escopo imposto, máscara)
- T-034 `GET /notas/:id` (404 terceiro, descriptografia, `NOTA_SENSIVEL_ACESSADA`)
- T-035 `PATCH /notas/:id` parcial com If-Match
- T-036 `POST /notas/:id/reenvio` atômico
- T-037 CTs de isolamento, concorrência e idempotência do núcleo
- T-038 (tdd-red) testes de criptografia
- T-039 criptografia AES-256-GCM com envelope de chave

### Fase 4 — Painel Financeiro
- T-040 `GET /dashboard/resumo` (uma query groupBy)
- T-041 CTs de agregações e mês vazio

### Fase 5 — Frontend
- T-050 setup Next.js/Tailwind + cliente HTTP (Bearer em memória, refresh, 401)
- T-051 `/login`
- T-052 guard de rotas por perfil + 403 amigável
- T-053 `/empresas` + cadastro + inativar com efeito cascata
- T-054 `/usuarios` + cadastro + ativar/inativar
- T-055 `/notas` + filtros + ações de status
- T-056 `/notas/nova` (Zod compartilhado, Idempotency-Key)
- T-057 `/notas/[id]` (detalhe, edição, reenvio; sem timeline)
- T-058 `/dashboard`

### Fase 6 — Endurecimento e Encerramento
- T-060 sanitização de logs + headers/CORS + scanner LGPD
- T-061 performance p95 < 500 ms (seed 10 mil)
- T-062 E2E Playwright (fluxos críticos + vazamento)
- T-063 seed de dev (1 hospital, 2 fornecedores, usuários, ~20 notas + script 10k)
- T-064 CI pipeline + backup/restore documentado
- T-065 revisão final + checklist de segurança + GATE-LGPD-01
- T-066 README real + gate de produção

## Regras

- Cada tarefa é executada a partir do `dag.json`; arquivos em `owned_files` são exclusivos da tarefa.
- Toda mutação de nota usa transação única + `If-Match` + `Idempotency-Key`.
- Nenhuma tarefa grava, exporta ou exibe dado real enquanto o `GATE-LGPD-01` estiver aberto.