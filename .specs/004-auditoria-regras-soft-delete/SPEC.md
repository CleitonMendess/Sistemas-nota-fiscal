# SPEC: Correção de Integridade Soft Delete, Índices Parciais e Métricas (`004-auditoria-regras-soft-delete`)

- **Status:** `IMPLEMENTED`
- **Data:** `2026-12-08`
- **Arquitetura Alvo:** `Backend` (`apps/api`, `apps/api/prisma`)
- **Origem:** Achados da auditoria de regras de negócio, segurança, LGPD e performance sobre [`.specs/003-sistema-notas-opme-completo/SPEC.md`](../003-sistema-notas-opme-completo/SPEC.md).

## 1. Contexto & Objetivo

- **Problema:** A auditoria técnica do backend identificou quatro lacunas de integridade de domínio e observabilidade:
  1. Os métodos `updateGlosa`, `updateStatus`, `conferirGestor`, `addObservacao` e `listObservacoes` em `NotasService` não verificam `nota.excluidaEm`, permitindo mutações, conferência de gestor e geração de notificações em notas já excluídas logicamente.
  2. Os índices únicos `(fornecedor_id, serie_nfe, numero_nfe)` e `chave_acesso` em `notas_fiscais` não são parciais (`WHERE excluida_em IS NULL`), impedindo o recadastro legítimo de uma NF-e após soft delete (ex.: exclusão por `ARQUIVO_ERRADO` ou `FORNECEDOR_ERRADO`).
  3. `DashboardService.resumo` retorna `aguardandoConferenciaGestor: 0` fixo em vez da contagem real de notas elegíveis à conferência do gestor.
  4. `LoginRateLimiter` acumula chaves expiradas no `Map` em memória sem expurgo periódico.
- **Escopo IN:**
  - Guard de `excluidaEm` em `NotasService` (`updateGlosa`, `updateStatus`, `conferirGestor`, `addObservacao`, `listObservacoes`).
  - Migração SQL aditiva/substitutiva convertendo os índices únicos de `notas_fiscais` em índices únicos parciais (`WHERE "excluida_em" IS NULL`) e ajuste na checagem de duplicidade de `NotasService.create`.
  - Cálculo real de `aguardandoConferenciaGestor` em `DashboardService.resumo`.
  - Expurgo de buckets expirados em `LoginRateLimiter`.
  - Testes automatizados cobrindo todos os cenários de regressão.
- **Escopo OUT:** Alteração de UI no frontend, mudança de criptografia PHI (`AES-256-GCM`) ou criação de blind index para busca por nome de paciente.

## 2. Modelos de Domínio & Persistência

### 2.1 Índices Únicos Parciais em `notas_fiscais`

| Entidade | Índice | Definição SQL | Objetivo |
| :--- | :--- | :--- | :--- |
| `NotaFiscal` (`notas_fiscais`) | `notas_fiscais_fornecedor_id_serie_nfe_numero_nfe_active_key` | `CREATE UNIQUE INDEX ... ON "notas_fiscais" ("fornecedor_id", "serie_nfe", "numero_nfe") WHERE "excluida_em" IS NULL` | Impedir duplicidade apenas entre notas ativas |
| `NotaFiscal` (`notas_fiscais`) | `notas_fiscais_chave_acesso_active_key` | `CREATE UNIQUE INDEX ... ON "notas_fiscais" ("chave_acesso") WHERE "excluida_em" IS NULL AND "chave_acesso" IS NOT NULL` | Permitir reemissão após soft delete |

- **Migração:** Nova migration Prisma em `apps/api/prisma/migrations/` com `DROP INDEX` dos índices globais anteriores (`notas_fiscais_fornecedor_id_serie_nfe_numero_nfe_key` e `notas_fiscais_chave_acesso_key`) e `CREATE UNIQUE INDEX ... WHERE "excluida_em" IS NULL`. Zero perda de dados e compatível com deploy zero-downtime.
- **PII / LGPD:** Nenhuma nova coluna pessoal ou sensível adicionada (`PII: NONE` de alteração).

## 3. Contratos de API & Interfaces

Não há criação de novos endpoints; os contratos existentes são endurecidos para respeitar o estado `excluidaEm`:

### 3.1 Mutações e Leituras em Notas Excluídas
- `PATCH /api/v1/notas/:id/glosa` (`ADMIN`, Header `If-Match`)
- `PATCH /api/v1/notas/:id/status` (`ADMIN`, Headers `If-Match`, `Idempotency-Key`)
- `POST /api/v1/notas/:id/conferir` (`ADMIN` + `isGestor=true`)
- `POST /api/v1/notas/:id/observacoes` (`Autenticado`)
- `GET /api/v1/notas/:id/observacoes` (`Autenticado`)
- **Resposta quando `excluidaEm != null`:**
  - `404 Not Found`: `{ "code": "NOT_FOUND", "message": "Nota fiscal não encontrada." }`

### 3.2 Emissão após Soft Delete
- `POST /api/v1/notas` (`Autenticado`, Header `Idempotency-Key`)
  - `201 Created`: quando existir apenas registro anterior com `excluidaEm != null` para o mesmo `(fornecedorId, serieNfe, numeroNfe)` ou `chaveAcesso`.
  - `409 Conflict`: `{ "code": "NFE_DUPLICADA" }` ou `{ "code": "CHAVE_ACESSO_DUPLICADA" }` apenas se existir nota **ativa** (`excluidaEm IS NULL`).

### 3.3 Métrica de Conferência no Dashboard
- `GET /api/v1/dashboard/resumo` (`ADMIN`)
  - `200 OK`: campo `aguardandoConferenciaGestor` (`number >= 0`) reflete exatamente a contagem de notas com `excluidaEm: null`, `conferidoPorId: null`, `statusPagamento IN ('APROVADA', 'APRAZADA', 'EM_ANALISE_GLOSA', 'PAGA')` dentro dos filtros aplicados (`baseWhere`).

## 4. Regras de Negócio & Invariantes

- `INV-COR-01` (Imutabilidade Pós-Exclusão): Nenhuma nota com `excluidaEm != null` pode sofrer alteração de status, alteração de glosa, conferência de gestor, inclusão de observação ou listagem de observações.
- `INV-COR-02` (Unicidade Restrita a Notas Ativas): A unicidade de `(fornecedorId, serieNfe, numeroNfe)` e `chaveAcesso` aplica-se exclusivamente a notas com `excluidaEm IS NULL`.
- `INV-COR-03` (Consistência do `updateMany`): Nos métodos que usam `updateMany` com `versao: expectedVersion`, o filtro `where` deve incluir `excluidaEm: null` dentro da mesma operação atômica, eliminando race condition entre exclusão simultânea e mutação.
- `INV-COR-04` (Acurácia do Dashboard): `aguardandoConferenciaGestor` deve respeitar os mesmos filtros dinâmicos (`baseWhere`) dos demais cards do painel.
- `INV-COR-05` (Memória Limitada no Rate Limiter): `LoginRateLimiter` deve remover buckets expirados periodicamente (ex.: quando `buckets.size` ultrapassar limiar ou durante `check`/`recordFailure`) sem alterar a janela de 5 tentativas / 60s.

## 5. Conformidade LGPD & Segurança (Zero-Trust)

- **Dados Pessoais / Sensíveis (PII/PHI):** `PII: NONE` adicional. Mantém integralmente a cifragem `AES-256-GCM` de `paciente` e `atendimento_codigo` e o mascaramento de IP (`ip_hash`) em `Auditoria`.
- **Anti-BOLA / IDOR:** Notas excluídas retornam `404 NOT_FOUND` uniformemente (sem distinguir se o ID nunca existiu, pertence a outro fornecedor ou foi excluído).
- **Disponibilidade (Anti-DoS em Memória):** O expurgo de buckets expirados em `LoginRateLimiter` previne crescimento não-limitado de heap sob ataques distribuídos de força bruta.

## 6. Edge Cases & Modos de Falha

- `EC-01` (Corrida Exclusão vs. Status/Glosa): Um usuário executa `POST /notas/:id/excluir` enquanto um `ADMIN` envia `PATCH /notas/:id/status` com `If-Match` válido -> o `updateMany` com `where: { id, versao: expectedVersion, excluidaEm: null }` falha atomicamente e retorna `409 VERSION_CONFLICT` ou `404 NOT_FOUND` sem corromper o registro excluído.
- `EC-02` (Reemissão com Mesma Chave/Número): Fornecedor exclui nota `PENDENTE` por `ARQUIVO_ERRADO` e reemite com a mesma `chaveAcesso` e `(fornecedorId, serieNfe, numeroNfe)` -> criação sucede (`201`) e nova nota nasce com `versao = 1` e `statusPagamento = PENDENTE`.
- `EC-03` (Dashboard sem Notas Conferíveis): Quando todas as notas estão `PENDENTE`, `REJEITADA` ou já conferidas -> `aguardandoConferenciaGestor` retorna `0`.

## 7. Critérios de Aceite & Matriz TDD (Gherkin)

### `AC-01`: Bloqueio de Mutações e Observações em Nota Excluída
- **Test Target:** `apps/api/test/api.integration.spec.ts`
- **Given** uma nota fiscal criada e posteriormente excluída via `POST /api/v1/notas/:id/excluir`
- **When** um `ADMIN` ou `Gestor` tenta chamar `PATCH /notas/:id/glosa`, `PATCH /notas/:id/status`, `POST /notas/:id/conferir`, `POST /notas/:id/observacoes` ou `GET /notas/:id/observacoes`
- **Then** todas as requisições retornam `404 NOT_FOUND` e nenhuma notificação ou registro de auditoria novo é criado.

### `AC-02`: Reemissão Permitida Após Soft Delete
- **Test Target:** `apps/api/test/api.integration.spec.ts`
- **Given** uma nota `PENDENTE` com `chaveAcesso` e `(fornecedorId, serieNfe, numeroNfe)` que foi excluída logicamente
- **When** o fornecedor ou `ADMIN` cria uma nova nota (`POST /api/v1/notas`) com o mesmo número/série e mesma `chaveAcesso`
- **Then** a API retorna `201 Created` e a nova nota fica ativa (`excluidaEm = null`) enquanto o histórico da nota excluída permanece preservado.

### `AC-03`: Contagem Real de `aguardandoConferenciaGestor` no Dashboard
- **Test Target:** `apps/api/test/api.integration.spec.ts`
- **Given** notas ativas nos status `APRAZADA` (sem `conferidoPorId`) e `PAGA` (com `conferidoPorId` preenchido)
- **When** o `ADMIN` consulta `GET /api/v1/dashboard/resumo`
- **Then** o campo `aguardandoConferenciaGestor` retorna exatamente a quantidade de notas elegíveis ainda não conferidas pelo gestor.

### `AC-04`: Expurgo de Buckets Expirados no `LoginRateLimiter`
- **Test Target:** `apps/api/test/rate-limiter.spec.ts`
- **Given** múltiplos registros de falha no `LoginRateLimiter` cuja janela de 60s já expirou
- **When** uma nova checagem ou falha é registrada após o vencimento da janela
- **Then** os buckets expirados são removidos da memória mantendo o limite de 5 tentativas para chaves ativas.
