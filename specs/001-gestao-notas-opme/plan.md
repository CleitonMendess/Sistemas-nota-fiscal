# Plano Técnico — 001: Gestão de Notas Fiscais OPME

> **Status:** ✅ Aprovado para desenvolvimento (dados **sintéticos** apenas)
> **Fonte normativa:** [`.specs/001-gestao-notas-opme/SPEC.md`](../../.specs/001-gestao-notas-opme/SPEC.md)
>
> Este plano deriva do SPEC; divergência entre os dois é bug de documentação. Execução controlada por `.specs/001-gestao-notas-opme/dag.json`.

**Goal:** entregar a Fase 1 do sistema de gestão de notas fiscais OPME com núcleo financeiro íntegro (estados, auditoria, concorrência, idempotência), RBAC Zero-Trust e LGPD em dados sintéticos até o GATE-LGPD-01.

**Stack:** pnpm workspaces · Next.js 14+ (App Router, TypeScript strict, Tailwind) · NestJS · PostgreSQL 16 · Prisma Migrate · Zod (packages/shared) · Vitest/Supertest/Playwright.

## 1. Arquitetura

```
apps/web (3000) ──Bearer access (memória)──► apps/api (3333, /api/v1) ──Prisma──► PostgreSQL (5432)
        │            POST /api/v1/auth/refresh (cookie HttpOnly)                  │
        └──────────► Refresh rotativo SameSite=Strict, 8h absolutas ◄────────────┘
```

- **Camadas:** Controller → Guard/Interceptor → Service (regras de negócio) → Repository (Prisma). Regras de negócio nunca vivem no controller.
- **Criptografia em repouso:** `AES-256-GCM` em `paciente` e `atendimento_codigo`; envelope `keyVersion`; chaves via env/KMS com rotação (nunca hardcoded). Não há busca por esses campos na Fase 1 (sem blind index).
- **Concorrência:** campo `versao` em `NotaFiscal`, `If-Match` obrigatório nas mutações; transição usa `UPDATE ... WHERE id AND status_esperado AND versao`.
- **Idempotência:** tabela `idempotencia_registros`; reuso com mesmo corpo reenvia resposta original; com corpo diferente → `409`.

## 2. Modelo de Dados (Prisma)

```prisma
enum TipoEmpresa      { HOSPITAL FORNECEDOR }
enum Perfil           { ADMIN FORNECEDOR }
enum TipoNota         { VENDA_DIRETA REMESSA }
enum StatusPagamento  { PENDENTE APROVADA PAGA REJEITADA }

model Empresa {
  id          String      @id @default(uuid())
  razaoSocial String      @map("razao_social") @db.VarChar(200)
  cnpj        String      @unique @map("cnpj") @db.VarChar(14)
  tipo        TipoEmpresa
  statusAtivo Boolean     @default(true) @map("status_ativo")
  criadoEm    DateTime    @default(now()) @map("created_at")
  usuarios    Usuario[]
  notas       NotaFiscal[] @relation("NotasDoFornecedor")
  auditorias  Auditoria[] @relation("AuditoriasDaEmpresa")

  @@map("empresas")
}

model Usuario {
  id        String   @id @default(uuid())
  nome      String   @map("nome") @db.VarChar(150)
  email     String   @unique @map("email") @db.VarChar(255) // normalizado trim().toLowerCase()
  senhaHash String   @map("senha_hash") @db.VarChar(100)
  perfil    Perfil
  ativo     Boolean  @default(true)
  empresa   Empresa? @relation(fields: [empresaId], references: [id], onDelete: Restrict)
  empresaId String?  @map("empresa_id")
  criadoEm  DateTime @default(now()) @map("created_at")
  auditorias  Auditoria[] @relation("AuditoriasDoUsuario")
  sessoes     SessaoAutenticacao[]

  @@map("usuarios")
}

model NotaFiscal {
  id               String          @id @default(uuid())
  fornecedor       Empresa         @relation("NotasDoFornecedor", fields: [fornecedorId], references: [id], onDelete: Restrict)
  fornecedorId     String          @map("fornecedor_id")
  hospitalLocal    String          @map("hospital_local") @db.VarChar(150)
  paciente         String          // TEXT — cifrado AES-256-GCM no serviço
  atendimentoCodigo String         @map("atendimento_codigo") // TEXT — cifrado
  convenio         String          @map("convenio") @db.VarChar(100)
  dataCirurgia     DateTime        @map("data_cirurgia") @db.Date
  cirurgiao        String          @map("cirurgiao") @db.VarChar(150)
  tipoNota         TipoNota        @map("tipo_nota")
  serieNfe         String          @map("serie_nfe") @db.VarChar(3)
  numeroNfe        String          @map("numero_nfe") @db.VarChar(20)
  dataEmissao      DateTime        @map("data_emissao") @db.Date
  valorTotal       Decimal         @map("valor_total") @db.Decimal(12, 2)
  vencimento       DateTime        @map("vencimento") @db.Date
  mesReferencia    String          @map("mes_referencia") @db.VarChar(7)
  statusPagamento  StatusPagamento @default(PENDENTE) @map("status_pagamento")
  motivoRejeicao   String?         @map("motivo_rejeicao") @db.VarChar(500)
  dataPagamento    DateTime?       @map("data_pagamento") @db.Date
  versao           Int             @default(1)
  criadoEm         DateTime        @default(now()) @map("created_at")
  atualizadoEm     DateTime        @updatedAt @map("updated_at")

  @@unique([fornecedorId, serieNfe, numeroNfe])
  @@index([statusPagamento])
  @@index([mesReferencia])
  @@index([fornecedorId, statusPagamento])
  @@map("notas_fiscais")
}

model Auditoria {
  id          String  @id @default(uuid())
  usuario     Usuario @relation("AuditoriasDoUsuario", fields: [usuarioId], references: [id], onDelete: Restrict)
  usuarioId   String  @map("usuario_id")
  empresa     Empresa? @relation("AuditoriasDaEmpresa", fields: [empresaId], references: [id], onDelete: Restrict)
  empresaId   String? @map("empresa_id")
  acao        String  @map("acao") @db.VarChar(50)
  entidade    String  @map("entidade") @db.VarChar(50)
  entidadeId  String  @map("entidade_id")
  detalhe     Json    @map("detalhe") // whitelist de metadados (INV-34)
  ipHash      String  @map("ip_hash") @db.VarChar(64)
  criadoEm    DateTime @default(now()) @map("created_at")

  @@index([entidade, entidadeId])
  @@index([empresaId])
  @@map("auditoria")
}

model SessaoAutenticacao {
  id                 String   @id @default(uuid())
  usuario            Usuario  @relation(fields: [usuarioId], references: [id], onDelete: Restrict)
  usuarioId          String   @map("usuario_id")
  familyId           String   @map("family_id")
  tokenHash          String   @unique @map("token_hash") @db.VarChar(64)
  expiresAt          DateTime @map("expires_at")
  absoluteExpiresAt  DateTime @map("absolute_expires_at")
  revokedAt          DateTime? @map("revoked_at")
  criadoEm           DateTime @default(now()) @map("created_at")

  @@index([usuarioId, familyId])
  @@index([absoluteExpiresAt])
  @@map("sessoes_autenticacao")
}

model IdempotenciaRegistro {
  id             String  @id @default(uuid())
  usuarioId      String  @map("usuario_id")
  rota           String  @map("rota") @db.VarChar(120)
  chave          String  @map("chave") @db.VarChar(36)
  requestHash    String  @map("request_hash") @db.VarChar(64)
  responseStatus Int     @map("response_status")
  responseJson   Json    @map("response_json")
  criadoEm       DateTime @default(now()) @map("created_at")
  expiresAt      DateTime @map("expires_at")

  @@unique([usuarioId, rota, chave])
  @@index([expiresAt])
  @@map("idempotencia_registros")
}
```

> **Migração:** `prisma migrate dev --create-only` adiciona via raw SQL: `CHECK (valor_total > 0)`, `CHECK (mes_referencia ~ '^\d{4}-(0[1-9]|1[0-2])$')`, `CHECK ((status_pagamento = 'REJEITADA') = (motivo_rejeicao IS NOT NULL))`, `CHECK ((status_pagamento = 'PAGA') = (data_pagamento IS NOT NULL))`, `CHECK (serie_nfe ~ '^(0|[1-9]\d{0,2})$')`, índice único parcial `empresas_one_hospital ON (tipo) WHERE tipo = 'HOSPITAL'`. Migrações versionadas e nunca editadas após aplicadas.

## 3. Contrato da API

Base: `http://localhost:3333/api/v1`. Convenções, payloads, erros e transições: **seção 3 do SPEC normativo** (não duplicado aqui para evitar divergência).

| Método | Rota | Papel | Sucesso |
|--------|------|-------|---------|
| POST | `/auth/login` | público | 201 (access + cookie `rt`) |
| POST | `/auth/refresh` | cookie `rt` | 201 |
| POST | `/auth/logout` | autenticado/cookie | 204 |
| GET | `/empresas` | ADMIN | 200 |
| POST | `/empresas` | ADMIN | 201 |
| PATCH | `/empresas/:id/status` | ADMIN | 200 |
| GET | `/usuarios` | ADMIN | 200 |
| POST | `/usuarios` | ADMIN | 201 |
| PATCH | `/usuarios/:id/status` | ADMIN | 200 |
| POST | `/notas` | FORNECEDOR | 201 |
| GET | `/notas` | ambos (escopo) | 200 |
| GET | `/notas/:id` | ambos (escopo) | 200 |
| PATCH | `/notas/:id` | dono/ADMIN (PENDENTE) | 200 |
| POST | `/notas/:id/reenvio` | dono/ADMIN | 200 |
| PATCH | `/notas/:id/status` | ADMIN (exceto reenvio) | 200 |
| GET | `/dashboard/resumo` | ADMIN | 200 |
| GET | `/health` | público | 200 |

## 4. Implementação por Módulo

- **AuthModule:** login com bcrypt cost ≥ 10, access JWT HS256 (15 min, secret ≥ 256 bits, `alg` fixo) em memória; refresh opaco (256 bits) em cookie `HttpOnly Secure SameSite=Strict Path=/api/v1/auth`; rotação por request; reuso revoga a família; logout revoga; revalidação de `ativo` (usuário e empresa) por request; rate limit 5/min por IP+e-mail com `Retry-After`; auditoria `LOGIN`/`REFRESH`/`LOGOUT` com `ip_hash`.
- **EmpresasModule:** CNPJ normalizado + dígitos verificadores; único hospital; inativar hospital bloqueado; inativação revoga famílias da empresa e bloqueia login/refresh/emissão/reenvio; auditoria em criar/ativar/inativar.
- **UsuariosModule:** e-mail normalizado/único; senha 8–72 bytes; vínculo papel-empresa (ADMIN sem `empresaId`; FORNECEDOR com empresa FORNECEDOR); nunca inativar a si próprio nem o último ADMIN ativo; auditoria.
- **NotasModule (núcleo):** `create` usa `empresaId` do token, valida empresa ativa e `tipo = FORNECEDOR`, valida INV-06/07/08, cria PENDENTE `versao 1`, criptografa PHI, grava auditoria e idempotência na mesma transação. Máquina de estados em tabela em memória (espelho da seção 3 do SPEC); `status` e `reenvio` atômicos com `If-Match`; `dataPagamento` exigida em PAGA; motivo exigido em REJEITADA e limpo no reenvio (preservado no `detalhe`); `paciente` mascarado na listagem; detalhe autorizado gera `NOTA_SENSIVEL_ACESSADA`.
- **DashboardModule:** uma query `groupBy(statusPagamento)` com `_sum(valorTotal)` e `_count`, filtrada por `mesReferencia`; sem N+1 e sem snapshot inconsistente.

## 5. Frontend (Next.js)

| Rota | Tela | Papel |
|------|------|-------|
| `/login` | Login | público |
| `/dashboard` | Painel financeiro | ADMIN |
| `/empresas`, `/empresas/nova` | Listagem e cadastro | ADMIN |
| `/usuarios`, `/usuarios/nova` | Listagem e cadastro | ADMIN |
| `/notas` | Listagem com filtros e ações | ADMIN/FORNECEDOR |
| `/notas/nova` | Emissão | FORNECEDOR |
| `/notas/[id]` | Detalhe + edição/reenvio | ambos (escopado) |

- Access token em memória (não persiste em localStorage); `refresh` via cookie (`credentials: 'include'` na rota `/api/v1/auth/refresh`); guard de rotas por perfil no cliente — **segurança apenas na API** (middleware não valida sessão).
- Máscaras CNPJ/moeda/data; validação com os mesmos schemas Zod de `packages/shared`; erros inline por `fields`; `If-Match`/`Idempotency-Key` enviados nas mutações.
- **Sem timeline e sem "idade da nota" na Fase 1** (FR-17/Fase 2).

## 6. Estratégia de Testes

| Camada | O quê |
|--------|-------|
| Unit | CNPJ, normalização, máquina de estados (todas as células), `camposAlterados`, agregações, rotação de refresh |
| API (Supertest) | Sucesso + 401/403/404/409/422 por endpoint; isolamento entre empresas; concorrência e idempotência; auditoria sem PHI; criptografia no banco |
| E2E (Playwright) | Fluxos felizes; reenvio; vazamento entre fornecedores; sem timeline |
| Perf | seed 10 mil notas, p95 < 500 ms (pré-release) |

Cobertura: RN-01…RN-16, INV-01…INV-34 e AC-01…AC-42 conforme matriz do SPEC. Pipeline CI: lint → typecheck → unit → integração (Postgres Docker) → build → e2e (pré-release) → `lgpd_sec_scan`.

## 7. Riscos e Mitigações

| Risco | Impacto | Mitigação |
|-------|---------|-----------|
| Vazamento entre fornecedores | Crítico | INV-13/14 + testes de isolamento + auditoria de acesso sensível |
| Corrida em transições | Alto | `versao`/`If-Match` + `UPDATE ... WHERE status` + transação |
| Duplicidade por retry | Alto | `Idempotency-Key` obrigatória e persistida |
| PHI em repouso/logs | Alto | AES-256-GCM, whitelist de metadados, sanitizador, scanner |
| Escopo crescendo | Médio | change control docs → SPEC → DAG |
| GATE-LGPD-01 aberto | Alto | sem dado real e sem go-live até validação DPO/jurídico |