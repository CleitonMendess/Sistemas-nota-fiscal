# SPEC: Sistema Completo de Gestão de Notas Fiscais OPME (`003-sistema-notas-opme-completo`)

- **Status:** `IMPLEMENTED`
- **Data:** `2026-12-08`
- **Arquitetura Alvo:** `Fullstack` (Monorepo pnpm: `apps/api` NestJS + Prisma + PostgreSQL 16; `apps/web` Next.js App Router + Tailwind; `packages/shared` Zod + Máquina de Estados; `infra/` Docker + Traefik)
- **Relação com Specs Anteriores:** Consolida e substitui como visão sistêmica atual as evoluções posteriores a `.specs/001-gestao-notas-opme/SPEC.md` e `.specs/002-glosa-material-relatorio/SPEC.md` (Gestor OPME, Aprazamento, Em Análise/Glosa, Upload/Parser DANFE PDF, Campos Clínicos Opcionais, Classificação Opcional, Observações, Notificações, Preferências de UI, Soft Delete e Relatórios XLSX/PDF).

## 1. Contexto & Objetivo

- **Problema:** O faturamento de Órteses, Próteses e Materiais Especiais (OPME) da Rede Medical envolve múltiplos fornecedores, conferência clínica/administrativa, aprazamento de pagamento, análise de glosas de material, controle de DANFEs em PDF e rastreabilidade para auditoria e conformidade LGPD. Processos manuais por e-mail/planilhas causam extravio, glosas sem controle financeiro e exposição indevida de dados de pacientes (PHI).
- **Escopo IN:**
  - Autenticação JWT (Access Token em memória + Refresh Token HttpOnly `SameSite=Strict` com rotação por `family_id` e detecção de reuso) + Rate Limiting no login.
  - Controle de acesso RBAC (`ADMIN`, `ADMIN` com flag `isGestor`, `FORNECEDOR`) e isolamento multi-tenant estrito por `empresaId`.
  - Gestão de Empresas (`HOSPITAL` único e `FORNECEDOR`es) e Usuários (ativação/inativação lógica e preferências de UI).
  - Emissão, edição (em `PENDENTE`), reenvio atômico (de `REJEITADA` para `PENDENTE`), conferência final pelo Gestor OPME (`POST /notas/:id/conferir`), exclusão lógica (`POST /notas/:id/excluir`) e máquina de estados completa (`PENDENTE`, `APROVADA` legado, `APRAZADA`, `EM_ANALISE_GLOSA`, `PAGA`, `REJEITADA`).
  - Importação e extração automática de metadados de DANFE PDF (`POST /notas/importar-pdf`) + download autenticado (`GET /notas/:id/pdf`).
  - Controle de Glosa do Material (`PATCH /notas/:id/glosa`) com cálculo derivado `valorFinal = valorTotal - valorGlosa` e exportação de relatórios XLSX/PDF sem exposição de nome de paciente.
  - Thread de Observações (`NotaObservacao`), Notificações internas (`Notificacao`), Painel Financeiro (`GET /dashboard/resumo`) e Auditoria append-only (`Auditoria`) + Idempotência (`IdempotenciaRegistro`).
- **Escopo OUT:** Integração direta bidirecional com ERP externo / SEFAZ em tempo real, emissão fiscal de NF-e, pagamento bancário automático (CNAB/PIX), 2FA/MFA, exclusão física de registros financeiros ou auditoria.

## 2. Modelos de Domínio & Persistência

> Banco PostgreSQL 16 gerenciado por Prisma (`apps/api/prisma/schema.prisma`). Colunas em `snake_case`, IDs `UUID v4`, valores monetários `DECIMAL(12,2)`, datas de negócio `DATE` e timestamps `TIMESTAMP`.

### 2.1 Enums de Domínio
- `TipoEmpresa`: `HOSPITAL | FORNECEDOR`
- `Perfil`: `ADMIN | FORNECEDOR`
- `TipoNota`: `VENDA_DIRETA | REMESSA`
- `ClassificacaoNota`: `REPASSE | VENDA`
- `StatusPagamento`: `PENDENTE | APROVADA | APRAZADA | EM_ANALISE_GLOSA | PAGA | REJEITADA`

### 2.2 Tabelas e Campos

| Entidade (`@@map`) | Campo | Tipo | Constraints / Índices | PII / LGPD |
| :--- | :--- | :--- | :--- | :--- |
| `Empresa` (`empresas`) | `id` | `UUID` | `PK` | `Public` |
| `Empresa` (`empresas`) | `razao_social` | `VARCHAR(200)` | `NOT NULL` | `Public` |
| `Empresa` (`empresas`) | `cnpj` | `VARCHAR(14)` | `NOT NULL`, `UNIQUE`, dígitos verificadores validados | `Public` |
| `Empresa` (`empresas`) | `tipo` | `TipoEmpresa` | `NOT NULL`, índice parcial único `WHERE tipo = 'HOSPITAL'` | `Public` |
| `Empresa` (`empresas`) | `status_ativo` | `BOOLEAN` | `NOT NULL DEFAULT true` | `Public` |
| `Empresa` (`empresas`) | `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT now()` | `Public` |
| `Usuario` (`usuarios`) | `id` | `UUID` | `PK` | `Public` |
| `Usuario` (`usuarios`) | `nome` | `VARCHAR(150)` | `NOT NULL` | `PII` |
| `Usuario` (`usuarios`) | `email` | `VARCHAR(255)` | `NOT NULL`, `UNIQUE` (normalizado `trim().toLowerCase()`) | `PII` |
| `Usuario` (`usuarios`) | `senha_hash` | `VARCHAR(100)` | `NOT NULL` (bcrypt) | `Public` (hash) |
| `Usuario` (`usuarios`) | `perfil` | `Perfil` | `NOT NULL` | `Public` |
| `Usuario` (`usuarios`) | `is_gestor` | `BOOLEAN` | `NOT NULL DEFAULT false` (apenas `ADMIN`) | `Public` |
| `Usuario` (`usuarios`) | `ativo` | `BOOLEAN` | `NOT NULL DEFAULT true` | `Public` |
| `Usuario` (`usuarios`) | `preferencias_ui` | `JSONB` | `NULL` | `Public` |
| `Usuario` (`usuarios`) | `empresa_id` | `UUID` | `NULL` (obrigatório p/ `FORNECEDOR`, `NULL` p/ `ADMIN`), `FK -> empresas.id ON DELETE RESTRICT` | `Public` |
| `Usuario` (`usuarios`) | `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT now()` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `id` | `UUID` | `PK` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `fornecedor_id` | `UUID` | `NOT NULL`, `FK -> empresas.id ON DELETE RESTRICT` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `hospital_local` | `VARCHAR(150)` | `NOT NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `paciente` | `TEXT` | `NULL` (cifrado `AES-256-GCM`) | `PHI` |
| `NotaFiscal` (`notas_fiscais`) | `atendimento_codigo` | `TEXT` | `NULL` (cifrado `AES-256-GCM`) | `PHI` |
| `NotaFiscal` (`notas_fiscais`) | `convenio` | `VARCHAR(100)` | `NULL` | `PHI` |
| `NotaFiscal` (`notas_fiscais`) | `numero_guia` | `VARCHAR(50)` | `NULL` | `PHI` |
| `NotaFiscal` (`notas_fiscais`) | `data_cirurgia` | `DATE` | `NULL` | `PHI` |
| `NotaFiscal` (`notas_fiscais`) | `cirurgiao` | `VARCHAR(150)` | `NULL` | `PII` |
| `NotaFiscal` (`notas_fiscais`) | `tipo_nota` | `TipoNota` | `NOT NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `classificacao_nota` | `ClassificacaoNota` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `serie_nfe` | `VARCHAR(3)` | `NOT NULL`, `UNIQUE(fornecedor_id, serie_nfe, numero_nfe)` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `numero_nfe` | `VARCHAR(20)` | `NOT NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `chave_acesso` | `VARCHAR(44)` | `NULL`, `UNIQUE` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `data_emissao` | `DATE` | `NOT NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `valor_total` | `DECIMAL(12,2)` | `NOT NULL`, `CHECK (> 0)` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `vencimento` | `DATE` | `NOT NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `mes_referencia` | `VARCHAR(7)` | `NOT NULL` (`AAAA-MM`) | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `status_pagamento` | `StatusPagamento` | `NOT NULL DEFAULT 'PENDENTE'` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `motivo_rejeicao` | `VARCHAR(500)` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `motivo_glosa` | `VARCHAR(500)` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `analisada_com_glosa` | `BOOLEAN` | `NOT NULL DEFAULT false` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `valor_glosa` | `DECIMAL(12,2)` | `NULL`, `CHECK` pareado com `analisada_com_glosa` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `data_previsao_pagamento` | `DATE` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `data_pagamento` | `DATE` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `observacoes` | `VARCHAR(500)` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `pdf_storage_key` | `VARCHAR(200)` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `pdf_original_name` | `VARCHAR(255)` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `conferido_por_id` | `UUID` | `NULL`, `FK -> usuarios.id ON DELETE RESTRICT` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `conferido_em` | `TIMESTAMP` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `conferido_observacao` | `VARCHAR(500)` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `excluida_em` | `TIMESTAMP` | `NULL` (soft delete) | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `excluida_por_id` | `UUID` | `NULL`, `FK -> usuarios.id ON DELETE RESTRICT` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `motivo_exclusao_tipo` | `VARCHAR(50)` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `motivo_exclusao_detalhe` | `VARCHAR(500)` | `NULL` | `Public` |
| `NotaFiscal` (`notas_fiscais`) | `versao` | `INT` | `NOT NULL DEFAULT 1` (locking otimista via `If-Match`) | `Public` |
| `NotaObservacao` (`nota_observacoes`) | `id`, `nota_id`, `autor_id`, `texto`, `created_at` | `UUID`, `UUID`, `UUID`, `VARCHAR(1000)`, `TIMESTAMP` | `FK nota ON DELETE CASCADE`, `FK autor ON DELETE RESTRICT` | `Public` |
| `Notificacao` (`notificacoes`) | `id`, `destinatario_id`, `origem_tipo`, `origem_nota_id`, `mensagem`, `preview`, `link`, `lida_em`, `created_at` | `UUID`, `UUID`, `VARCHAR(50)`, `UUID?`, `VARCHAR(300)`, `VARCHAR(200)?`, `VARCHAR(300)`, `TIMESTAMP?`, `TIMESTAMP` | `@@index([destinatarioId, lidaEm])` | `Public` |
| `Auditoria` (`auditoria`) | `id`, `usuario_id`, `empresa_id`, `acao`, `entidade`, `entidade_id`, `detalhe`, `ip_hash`, `created_at` | `UUID`, `UUID`, `UUID?`, `VARCHAR(50)`, `VARCHAR(50)`, `TEXT`, `JSONB`, `VARCHAR(64)`, `TIMESTAMP` | Append-only, `@@index([entidade, entidadeId])`, `@@index([empresaId])` | `PII` (hash IP) |
| `SessaoAutenticacao` (`sessoes_autenticacao`) | `id`, `usuario_id`, `family_id`, `token_hash`, `expires_at`, `absolute_expires_at`, `revoked_at`, `created_at` | `UUID`, `UUID`, `TEXT`, `VARCHAR(64) UNIQUE`, `TIMESTAMP`, `TIMESTAMP`, `TIMESTAMP?`, `TIMESTAMP` | `@@index([usuarioId, familyId])` | `Public` |
| `IdempotenciaRegistro` (`idempotencia_registros`) | `id`, `usuario_id`, `rota`, `chave`, `request_hash`, `response_status`, `response_json`, `created_at`, `expires_at` | `UUID`, `TEXT`, `VARCHAR(120)`, `VARCHAR(36)`, `VARCHAR(64)`, `INT`, `JSONB`, `TIMESTAMP`, `TIMESTAMP` | `@@unique([usuarioId, rota, chave])` | `Public` |

- **Índices Compostos e Simples em `notas_fiscais`:** `[statusPagamento]`, `[mesReferencia]`, `[fornecedorId, statusPagamento]`, `[vencimento]`, `[dataCirurgia]`, `[dataEmissao]`, `[conferidoPorId]`, `[excluidaEm]`.
- **Migração:** Evolução aditiva via `prisma migrate deploy` com migrations SQL versionadas em `apps/api/prisma/migrations/` (20261201000000 até 20261204133416).

## 3. Contratos de API & Interfaces

Prefixo global: `/api/v1`. Erros padronizados pelo `AllExceptionsFilter`: `{ "code": "<ERROR_CODE>", "message": "<mensagem>", "detail"?: [...] }`.

### 3.1 Autenticação (`/api/v1/auth`)
- `POST /api/v1/auth/login` (Público, rate-limited): Request `{ "email": string, "senha": string }` -> `201 Created` `{ "token": string, "expiresIn": number, "usuario": {...} }` + cookie `rt` HttpOnly `SameSite=Strict`; `401` credenciais inválidas; `429` rate limit (`Retry-After`).
- `POST /api/v1/auth/refresh` (Cookie `rt`): `201 Created` novo access token e rotação do cookie `rt`; `401` token ausente/expirado/reutilizado (revoga família).
- `POST /api/v1/auth/logout` (Cookie `rt`): `204 No Content` revoga sessão e limpa cookie.
- `GET /api/v1/auth/me` (`Bearer` autenticado): `200 OK` perfil completo + `preferenciasUi`.
- `PATCH /api/v1/auth/preferencias` (`Bearer` + `Perfil.ADMIN`): `200 OK` atualiza `preferenciasUi` (`homeColumnsOrder`, `homeHiddenColumns`, `homeDefaultSortBy`, `homeDefaultOrder`, `avatarId`).

### 3.2 Empresas & Usuários (`/api/v1/empresas`, `/api/v1/usuarios`)
- `GET /api/v1/empresas`, `POST /api/v1/empresas`, `PATCH /api/v1/empresas/:id/status` (`Bearer` + `Perfil.ADMIN`): CRUD e ativação/inativação lógica; `409` CNPJ duplicado ou segundo hospital.
- `GET /api/v1/usuarios`, `POST /api/v1/usuarios`, `PATCH /api/v1/usuarios/:id/status` (`Bearer` + `Perfil.ADMIN`): `422` se `FORNECEDOR` sem `empresaId` ou `isGestor=true`; `409` e-mail duplicado.

### 3.3 Notas Fiscais OPME (`/api/v1/notas`)
- `POST /api/v1/notas/importar-pdf` (`Bearer`, multipart `file` <= 10MB): extrai campos da DANFE PDF e opcionalmente realiza `autoImport`; `400/422` arquivo inválido.
- `POST /api/v1/notas` (`Bearer`, Header `Idempotency-Key` UUID v4): Request `createNotaSchema` -> `201 Created` (ou replay idempotente); `409` duplicidade `(fornecedorId, serieNfe, numeroNfe)` ou `chaveAcesso`.
- `GET /api/v1/notas` (`Bearer`): paginação (`page`, `limit` <= 100), filtros (`status`, `mesReferencia`, `tipo`, `fornecedorId`, `paciente`, `dataEmissaoInicio/Fim`, `dataCirurgiaInicio/Fim`, `vencimentoStatus`, `conferida`, `busca`, `sortBy`, `order`). `FORNECEDOR` enxerga apenas sua empresa; notas com `excluidaEm != null` são omitidas.
- `GET /api/v1/notas/:id`, `GET /api/v1/notas/:id/pdf`, `GET /api/v1/notas/:id/historico`, `GET /api/v1/notas/:id/historico-operacional` (`Bearer`): `404` se inexistente, excluída ou de outro fornecedor (anti-IDOR).
- `GET /api/v1/notas/:id/observacoes` e `POST /api/v1/notas/:id/observacoes` (`Bearer`): thread colaborativa com geração de `Notificacao`.
- `PATCH /api/v1/notas/:id` (`Bearer`, Header `If-Match` obrigatório): edição de campos enquanto `PENDENTE`; `409` conflito de `versao`.
- `POST /api/v1/notas/:id/reenvio` (`Bearer`, Headers `If-Match` + `Idempotency-Key`): transição atômica `REJEITADA -> PENDENTE` com dados corrigidos.
- `PATCH /api/v1/notas/:id/glosa` (`Bearer` + `Perfil.ADMIN`, Header `If-Match`): define `analisadaComGlosa` e `valorGlosa`; `409` conflito de versão; `422` glosa maior que `valorTotal`.
- `PATCH /api/v1/notas/:id/status` (`Bearer` + `Perfil.ADMIN`, Headers `If-Match` + `Idempotency-Key`): transições para `APRAZADA` (exige `dataPrevisaoPagamento >= hoje`), `EM_ANALISE_GLOSA`, `REJEITADA` (exige `motivo`) ou `PAGA` (exige `dataPagamento <= hoje`).
- `POST /api/v1/notas/:id/conferir` (`Bearer` + `Perfil.ADMIN` com `isGestor=true`): registra `conferidoPorId`, `conferidoEm`, `conferidoObservacao`; `403` se não for Gestor OPME; `409` se status não conferível (`PENDENTE` ou `REJEITADA`).
- `POST /api/v1/notas/:id/excluir` (`Bearer`): soft delete (`confirmado: true`, `motivoTipo`, `motivoDetalhe`); `400` se `PAGA`; `403` se `FORNECEDOR` tentando excluir nota != `PENDENTE`.

### 3.4 Dashboard, Notificações & Saúde
- `GET /api/v1/dashboard/resumo` (`Bearer` + `Perfil.ADMIN`): totalizadores financeiros, contagens por status e resumo por fornecedor.
- `GET /api/v1/notificacoes`, `GET /api/v1/notificacoes/nao-lidas`, `POST /api/v1/notificacoes/:id/lida` (`Bearer`): notificações do usuário autenticado.
- `GET /api/v1/health` (Público): `200 OK` status de saúde da API e banco.

## 4. Regras de Negócio & Invariantes

- `INV-01` (Máquina de Estados `packages/shared/src/state-machine.ts`):
  - `PENDENTE -> APRAZADA | EM_ANALISE_GLOSA | REJEITADA` (`ADMIN`)
  - `APROVADA (legado) -> APRAZADA | EM_ANALISE_GLOSA | PAGA | REJEITADA` (`ADMIN`)
  - `APRAZADA -> APRAZADA (reaprazamento) | EM_ANALISE_GLOSA | PAGA | REJEITADA` (`ADMIN`)
  - `EM_ANALISE_GLOSA -> APRAZADA | PAGA | REJEITADA` (`ADMIN`)
  - `REJEITADA -> PENDENTE` (exclusivamente via `POST /notas/:id/reenvio`)
  - `PAGA` é estado terminal imutável (`NOTA_PAGA_IMUTAVEL`).
- `INV-02` (Conferência do Gestor): Apenas `ADMIN` com `isGestor = true` pode conferir notas em status `APROVADA`, `APRAZADA`, `EM_ANALISE_GLOSA` ou `PAGA`.
- `INV-03` (Glosa e Valor Final): `valorFinal` é sempre derivado (`valorTotal - valorGlosa` quando `analisadaComGlosa = true`, senão `valorTotal`), com `0 < valorGlosa <= valorTotal`.
- `INV-04` (Atomicidade & Concorrência): Mutações de status, reenvio, conferência e exclusão rodam em `prisma.$transaction`, incrementam `versao` e validam `If-Match` contra `versao` atual.
- `INV-05` (Soft Delete): Notas `PAGA` nunca podem ser excluídas (`CANNOT_DELETE_PAID`); `FORNECEDOR` só exclui notas `PENDENTE`; exclusão marca notificações pendentes da nota como lidas e grava `Auditoria`.

## 5. Conformidade LGPD & Segurança (Zero-Trust)

- **Dados Pessoais / Sensíveis (PII/PHI):** `usuarios.nome` e `usuarios.email` (`PII`); `notas_fiscais.cirurgiao` (`PII`); `notas_fiscais.paciente`, `atendimento_codigo`, `convenio`, `numero_guia`, `data_cirurgia` (`PHI` — dados de saúde, Art. 11º LGPD).
- **Base Legal (LGPD Art. 7º/11º):** Execução de contrato / obrigação legal fiscal e tutela da saúde com acesso restrito por necessidade operacional.
- **Criptografia & Mascaramento:** `paciente` e `atendimento_codigo` são cifrados em repouso com `AES-256-GCM` (`PhiCryptoService`) com chave versionada (`PHI_ENCRYPTION_KEYS`). IPs em `Auditoria` são armazenados como HMAC/hash (`ip_hash` com `AUDIT_IP_PEPPER`). Relatórios exportados (XLSX/PDF) omitem explicitamente o nome do paciente.
- **Mitigação OWASP:**
  - **Anti-BOLA/IDOR:** `FORNECEDOR` filtrado por `fornecedorId === actor.empresaId` em toda leitura/mutação; respostas `404` evitam enumeração.
  - **XSS/Injection:** Prisma parametrizado, Zod `.strict()`, `helmet()`, CSP/headers seguros via Traefik.
  - **Brute Force:** `LoginRateLimiterService` na API + middleware `opmenfe-login-limit` no Traefik (5 req/min).
  - **Token Theft:** Refresh token opaco em cookie `HttpOnly; SameSite=Strict; Secure` com rotação e revogação de família em caso de reuso.

## 6. Edge Cases & Modos de Falha

- `EC-01` (Concorrência / Optimistic Locking): Dois admins alteram status/glosa da mesma nota simultaneamente -> segundo request com `If-Match` obsoleto recebe `409 CONFLICT` sem sobrescrever estado.
- `EC-02` (Retry Idempotente): Falha de rede após `POST /notas` ou `PATCH /notas/:id/status` com mesmo `Idempotency-Key` -> API retorna resposta cacheada em `idempotencia_registros`; mesmo key com payload diferente retorna `409`.
- `EC-03` (PDF DANFE Inválido / Corrompido): Upload > 10MB, MIME não-PDF ou PDF sem chave/campos legíveis -> retorna erro estruturado `400/422` sem persistir registro órfão.
- `EC-04` (Reuso de Refresh Token): Cookie `rt` já rotacionado é reapresentado -> `AuthService` revoga toda a `family_id` e retorna `401`.

## 7. Critérios de Aceite & Matriz TDD (Gherkin)

### `AC-01`: Fluxo Completo de Notas OPME, Máquina de Estados e RBAC
- **Test Target:** `apps/api/test/api.integration.spec.ts`
- **Given** um usuário `FORNECEDOR` autenticado e uma empresa `FORNECEDOR` ativa
- **When** ele cria uma nota (`POST /api/v1/notas` com `Idempotency-Key`), um `ADMIN` apraza (`PATCH /api/v1/notas/:id/status`) e depois liquida (`PAGA`) e um `ADMIN` com `isGestor=true` confere (`POST /api/v1/notas/:id/conferir`)
- **Then** as transições respeitam a máquina de estados, a nota `PAGA` torna-se imutável, o `versao` é incrementado e todos os eventos são registrados em `auditoria`.

### `AC-02`: Criptografia PHI em Repouso e Regras da Máquina de Estados
- **Test Target:** `apps/api/test/crypto.spec.ts`, `packages/shared/src/shared.spec.ts`
- **Given** dados sensíveis de paciente (`paciente`, `atendimentoCodigo`) e transições de status
- **When** o `PhiCryptoService` cifra/decifra e `canTransitionStatus` avalia transições permitidas e proibidas
- **Then** o ciphertext contém versão/IV/authTag válidos em `AES-256-GCM` e transições a partir de `PAGA` ou por `FORNECEDOR` são bloqueadas.

### `AC-03`: Parser DANFE PDF e Relatórios sem Nome de Paciente
- **Test Target:** `apps/api/test/danfe-parser.spec.ts`, `apps/web/test/reports.spec.ts`
- **Given** um PDF de DANFE válido e notas com `analisadaComGlosa = true` e `valorGlosa` definido
- **When** o parser extrai os dados fiscais e o gerador de relatórios exporta XLSX/PDF
- **Then** chave de acesso/número/série/valor são extraídos corretamente e o relatório exibe Valor da Nota, Valor da Glosa e Valor Final omitindo o campo Paciente.
