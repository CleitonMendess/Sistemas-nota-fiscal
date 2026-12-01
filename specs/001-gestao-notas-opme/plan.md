# Plano Técnico — 001: Gestão de Notas Fiscais OPME

> **Status:** Draft · **Spec de referência:** `spec.md` · **Base:** `README.md`
> Stack alinhada à "Stack Tecnológica Sugerida" do README. Desvios exigem atualização deste plano.

---

## 1. Decisões de Stack

| Camada | Escolha | Justificativa |
|--------|---------|---------------|
| Frontend | **Next.js 14+ (React, App Router) + TypeScript** | SPA com proteção de rotas por perfil; TypeScript reduz erro em domínio financeiro. |
| Estilização | **Tailwind CSS** | Protótipos da Rede Medical: interfaces limpas; produtividade alta. |
| Backend | **Node.js + NestJS** (alternativa: Express + camadas manuais) | Módulos, Guards (RBAC) e Pipes (validação) nativos casam com os requisitos FR-5/FR-15. |
| Banco | **PostgreSQL 16** | Relacional, consistência em finanças, tipos `NUMERIC`. |
| ORM | **Prisma** + **Prisma Migrate** | Migrações versionadas (Constituição Art. V.3), tipagem end-to-end. |
| Auth | **JWT (Bearer)** com `@nestjs/jwt` — payload: `sub`, `perfil`, `empresa_id` | Conforme README; verificação de `ativo` a cada request (US-07). |
| Validação | **Zod** (ou `class-validator` no NestJS) | Schemas compartilhados frontend/backend. |
| Testes | **Vitest/Jest** (unit) + **Supertest** (API) | Cobertura obrigatória nas regras da Constituição Art. V. |
| Infra local | **Docker Compose** (Postgres + API + Web) | Atende "Como rodar o projeto localmente" do README sem instalar Postgres. |

**Monorepo escolhido:** `pnpm` workspaces → `apps/web`, `apps/api`, `packages/shared` (schemas Zod e tipos).

---

## 2. Arquitetura

```
┌──────────────┐   HTTPS/JSON    ┌───────────────────┐   Prisma   ┌────────────┐
│  Next.js web │ ──────────────► │  NestJS API       │ ─────────► │ PostgreSQL │
│  (port 3000) │   Bearer JWT    │  (port 3333)      │            │  (5432)    │
└──────────────┘                 │  AuthModule       │            └────────────┘
                                 │  EmpresasModule   │
        Guards: JwtAuthGuard →   │  UsuariosModule   │
        RolesGuard (ADMIN/       │  NotasModule      │
        FORNECEDOR)              │  DashboardModule  │
                                 │  AuditoriaModule  │
                                 └───────────────────┘
```

**Camadas dentro de cada módulo:** Controller → Guard/Interceptor → Service (regras de negócio) → Repository (Prisma). Regras de negócio nunca vivem no controller.

---

## 3. Modelo de Dados (Prisma)

```prisma
enum TipoEmpresa   { HOSPITAL FORNECEDOR }
enum Perfil        { ADMIN FORNECEDOR }
enum TipoNota      { VENDA_DIRETA REMESSA }
enum StatusPagamento { PENDENTE APROVADA PAGA REJEITADA }

model Empresa {
  id          String      @id @default(uuid())
  razaoSocial String      @map("razao_social")
  cnpj        String      @unique // normalizado: 14 dígitos
  tipo        TipoEmpresa
  statusAtivo Boolean     @default(true) @map("status_ativo")
  criadoEm    DateTime    @default(now()) @map("created_at")
  usuarios    Usuario[]
  notas       NotaFiscal[] @relation("NotasDoFornecedor")

  @@map("empresas")
}

model Usuario {
  id        String   @id @default(uuid())
  nome      String
  email     String   @unique
  senhaHash String   @map("senha_hash")
  perfil    Perfil
  ativo     Boolean  @default(true)
  empresa   Empresa? @relation(fields: [empresaId], references: [id])
  empresaId String?  @map("empresa_id")
  criadoEm  DateTime @default(now()) @map("created_at")

  @@map("usuarios")
}

model NotaFiscal {
  id               String          @id @default(uuid())
  fornecedor       Empresa         @relation("NotasDoFornecedor", fields: [fornecedorId], references: [id])
  fornecedorId     String          @map("fornecedor_id")
  hospitalLocal    String          @map("hospital_local")
  paciente         String
  atendimentoCodigo String         @map("atendimento_codigo")
  convenio         String
  dataCirurgia     DateTime        @map("data_cirurgia") @db.Date
  cirurgiao        String
  tipoNota         TipoNota        @map("tipo_nota")
  numeroNfe        String          @map("numero_nfe")
  dataEmissao      DateTime        @map("data_emissao") @db.Date
  valorTotal       Decimal         @map("valor_total") @db.Decimal(12, 2)
  vencimento       DateTime        @db.Date
  mesReferencia    String          @map("mes_referencia") // "AAAA-MM"
  statusPagamento  StatusPagamento @default(PENDENTE) @map("status_pagamento")
  motivoRejeicao   String?         @map("motivo_rejeicao") // Q1 da spec
  criadoEm         DateTime        @default(now()) @map("created_at")
  atualizadoEm     DateTime        @updatedAt @map("updated_at")

  @@unique([fornecedorId, numeroNfe]) // FR-11: NFe única por fornecedor
  @@index([statusPagamento])
  @@index([mesReferencia])
  @@index([fornecedorId, statusPagamento])
  @@map("notas_fiscais")
}

model Auditoria {
  id        String   @id @default(uuid())
  usuarioId String   @map("usuario_id")
  acao      String   // "STATUS_ALTERADO", "EMPRESA_CRIADA", ...
  entidade  String   // "NotaFiscal", "Empresa"...
  entidadeId String  @map("entidade_id")
  detalhe   Json     // { de: "PENDENTE", para: "APROVADA", ... }
  criadoEm  DateTime @default(now()) @map("created_at")

  @@index([entidade, entidadeId])
  @@map("auditoria")
}
```

Diferenças em relação ao README (registradas e aprovadas pela spec): acréscimo de `Auditoria` (NFR-3), `motivo_rejeicao` (Q1), `ativo` em `Usuario` (FR-4), unicidade `(fornecedor, numero_nfe)` (FR-11).

---

## 4. Contrato da API

Base: `http://localhost:3333/api` · Auth: header `Authorization: Bearer <jwt>` · Erros padronizados:

```json
{ "statusCode": 422, "message": ["valor_total deve ser maior que 0"], "error": "Unprocessable Entity" }
```

| Método | Rota | Papel | Descrição | Sucesso |
|--------|------|-------|-----------|---------|
| POST | `/auth/login` | público | Autentica, retorna `{ token, usuario { nome, perfil } }` | 200 |
| GET | `/empresas` | ADMIN | Lista com `?tipo=&status=&page=` | 200 |
| POST | `/empresas` | ADMIN | Cadastra empresa | 201 |
| PATCH | `/empresas/:id/status` | ADMIN | Ativa/inativa | 200 |
| GET | `/usuarios` | ADMIN | Lista usuários | 200 |
| POST | `/usuarios` | ADMIN | Cadastra usuário | 201 |
| PATCH | `/usuarios/:id/status` | ADMIN | Ativa/inativa | 200 |
| POST | `/notas` | FORNECEDOR | Cria nota (status inicial PENDENTE) | 201 |
| GET | `/notas` | ambos | Lista: ADMIN vê todas; FORNECEDOR forçado ao próprio `empresa_id` | 200 |
| GET | `/notas/:id` | ambos | Detalhe; FORNECEDOR recebe 404 de nota de terceiro (US-05) | 200 |
| PATCH | `/notas/:id` | dono (enquanto PENDENTE) / ADMIN | Edição restrita — FR-14 | 200 |
| PATCH | `/notas/:id/status` | ADMIN | `{ status, motivo? }` — valida máquina de estados | 200 / 409 |
| GET | `/dashboard/resumo` | ADMIN | `{ aPagar, pago, contagemPorStatus, mes }` | 200 |

**Códigos de erro previstos:** 401 (não autenticado/inativo), 403 (sem permissão), 404 (não existe ou é de terceiro), 409 (conflito: CNPJ/e-mail duplicado, transição de estado inválida, nota paga imutável), 422 (validação de payload).

---

## 5. Implementação por Módulo

### 5.1 Auth (`AuthModule`)
- `POST /auth/login`: busca usuário por e-mail → confere `ativo` → `bcrypt.compare` → emite JWT (8h).
- `JwtAuthGuard` decodifica o token e **revalida** `ativo` no banco por request (barato com índice em PK) — garante US-07.
- `RolesGuard` decorado por rota: `@Roles(Perfil.ADMIN)`.

### 5.2 Empresas / Usuários
- CNPJ: normalização (`replace(/\D/g, '')`) + validação de dígitos verificadores em schema Zod; unicidade no banco retorna 409.
- Inativação de empresa bloqueia login dos usuários (join) e criação de novas notas (checagem no `NotasService.create`).

### 5.3 Notas (coração do sistema)
- `NotasService.create`: usa `empresa_id` **do token** (nunca do corpo) → valida empresa ativa → valida regras FR-11 → cria PENDENTE.
- `NotasService.updateStatus`: tabela de transições válidas em memória (fonte única da máquina de estados, espelho da seção 4 da spec); transição inválida → 409; PAGA → sempre 409; grava `Auditoria`.
- Escopo de fornecedor aplicado **obrigatoriamente** no service, via `WHERE fornecedorId = token.empresaId` — o filtro nunca vem da query quando o papel é FORNECEDOR (US-05).

### 5.4 Dashboard
- Duas queries agregadas (`groupBy statusPagamento`, somando `valorTotal`) filtradas por `mesReferencia`; sem N+1.

---

## 6. Frontend (Next.js)

| Rota | Tela | Papel |
|------|------|-------|
| `/login` | Login | público |
| `/dashboard` | Painel financeiro (cards + tabela de pendentes) | ADMIN |
| `/empresas`, `/empresas/nova` | Listagem e cadastro de empresas | ADMIN |
| `/usuarios`, `/usuarios/nova` | Listagem e cadastro de usuários | ADMIN |
| `/notas` | Listagem com filtros e ações de status | ADMIN (todas) / FORNECEDOR (próprias) |
| `/notas/nova` | Formulário de emissão | FORNECEDOR |
| `/notas/[id]` | Detalhe + timeline de status | ambos (escopado) |

- Middleware de rotas por perfil + fallback 403 amigável.
- Cliente HTTP com interceptor: injeta Bearer e trata 401 → redirect `/login`.
- Máscara de CNPJ/moeda no formulário; validação com os mesmos schemas Zod de `packages/shared`.

---

## 7. Estratégia de Testes

| Camada | O quê |
|--------|-------|
| Unit | Validador de CNPJ, máquina de estados (todas as transições válidas e inválidas), agregações do dashboard. |
| API (Supertest) | Cada endpoint: sucesso + 401 + 403 + payload inválido (Constituição Art. V.2); isolamento entre empresas do US-05. |
| E2E (fim da Fase 1) | Fluxo felizes: login → criar nota → aprovar → pagar; e fornecedor B tentando ver nota de fornecedor A. |

---

## 8. Riscos e Mitigações

| Risco | Impacto | Mitigação |
|-------|---------|-----------|
| Vazamento de dados entre fornecedores | Crítico | Escopo imposto no service + teste automatizado dedicado + code review checklist. |
| Float em dinheiro | Alto | `Decimal(12,2)` no Prisma; revisão bloqueia `Float`. |
| Mudança de status via API fora da máquina de estados | Alto | Tabela de transições única + 409 + testes. |
| Dados de paciente em logs (LGPD) | Alto | Interceptor que sanitiza payloads de log. |
| Escopo crescendo (itens de nota, upload) | Médio | Seções 1.2 da spec (fora de escopo) e Q2 (Fase 2). |
