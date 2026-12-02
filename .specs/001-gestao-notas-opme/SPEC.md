# SPEC: Gestão de Notas Fiscais OPME (`001-gestao-notas-opme`)

- **Status:** `APPROVED_FOR_DEVELOPMENT` — **somente dados sintéticos até o GATE-LGPD-01** (validação do DPO/jurídico). Sem dado real e sem go-live enquanto o gate estiver aberto.
- **Data:** `2026-12-01`
- **Arquitetura Alvo:** `Fullstack`
- **Fonte normativa única:** este arquivo. `docs/` e `specs/001-gestao-notas-opme/*` são derivações; divergência entre eles e este SPEC é bug de documentação.

## 1. Contexto & Objetivo

- **Problema:** faturamento OPME da Rede Medical é controlado por planilhas, e-mail e WhatsApp; há notas extraviadas, pagamentos atrasados ou duplicados e ausência de trilha rastreável.
- **Escopo IN (Fase 1):** autenticação com perfis ADMIN/FORNECEDOR, gestão de empresas e usuários (inativação lógica), emissão de notas pelo fornecedor, listagem com filtros/paginação, aprovação/rejeição/pagamento pelo ADMIN, reenvio atômico de nota rejeitada, painel financeiro, auditoria append-only, idempotência e controle de concorrência em mutações financeiras.
- **Escopo OUT (Fase 1):** upload XML/PDF, notificações por e-mail, itens da nota, integração com ERP, emissão real de NFe, exportações Excel/PDF, 2FA, consulta de auditoria pelo ADMIN (FR-17 → Fase 2), timeline e "idade da nota" na UI, painel do fornecedor "a receber".

## 2. Modelos de Domínio & Persistência

> Colunas em `snake_case` (via `@map`). IDs UUID v4. Datas UTC. Dinheiro `DECIMAL(12,2)`. `PII/LGPD`: `Public` = não pessoal; `PII` = pessoal não sensível; `PHI` = dado pessoal sensível (saúde).

### 2.1 `empresas`

| Campo | Tipo | Constraints / Índices | PII/LGPD |
| :--- | :--- | :--- | :--- |
| `id` | UUID | `PK` | Public |
| `razao_social` | `VARCHAR(200)` | `NOT NULL` | Public |
| `cnpj` | `VARCHAR(14)` | `NOT NULL`, `UNIQUE`, dígitos verificadores validados | Public |
| `tipo` | `ENUM(HOSPITAL, FORNECEDOR)` | `NOT NULL` | Public |
| `status_ativo` | `BOOLEAN` | `NOT NULL DEFAULT true` | Public |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT now()` | Public |

- **Índices:** único parcial `empresas_one_hospital ON (tipo) WHERE tipo = 'HOSPITAL'` — só pode existir **um** hospital.
- **Migração:** raw SQL via `prisma migrate dev --create-only` para o índice parcial e `CHECK`s.

### 2.2 `usuarios`

| Campo | Tipo | Constraints / Índices | PII/LGPD |
| :--- | :--- | :--- | :--- |
| `id` | UUID | `PK` | Public |
| `nome` | `VARCHAR(150)` | `NOT NULL` | PII |
| `email` | `VARCHAR(255)` | `NOT NULL`, `UNIQUE` (normalizado `trim().toLowerCase()`), índice único | PII |
| `senha_hash` | `VARCHAR(100)` | `NOT NULL` (bcrypt cost ≥ 10) | Public (hash) |
| `perfil` | `ENUM(ADMIN, FORNECEDOR)` | `NOT NULL` | Public |
| `ativo` | `BOOLEAN` | `NOT NULL DEFAULT true` | Public |
| `empresa_id` | `UUID` | `NULL` para ADMIN do hospital; obrigatório para FORNECEDOR; `FK → empresas.id ON DELETE RESTRICT` | Public |
| `created_at` | `TIMESTAMP` | `NOT NULL DEFAULT now()` | Public |

- **Invariante de vínculo:** usuário `FORNECEDOR` só pode ser vinculado a empresa `tipo = FORNECEDOR`; usuário `ADMIN` nunca recebe `empresa_id`.

### 2.3 `notas_fiscais`

| Campo | Tipo | Constraints / Índices | PII/LGPD |
| :--- | :--- | :--- | :--- |
| `id` | UUID | `PK` | Public |
| `fornecedor_id` | UUID | `NOT NULL`, `FK → empresas.id ON DELETE RESTRICT`, empresa deve ser `tipo = FORNECEDOR` e ativa | Public |
| `hospital_local` | `VARCHAR(150)` | `NOT NULL` | Public |
| `paciente` | `TEXT` | `NOT NULL` — **armazenado criptografado** `AES-256-GCM` | PHI |
| `atendimento_codigo` | `TEXT` | `NOT NULL` — **armazenado criptografado** `AES-256-GCM` | PHI |
| `convenio` | `VARCHAR(100)` | `NOT NULL` | PHI |
| `data_cirurgia` | `DATE` | `NOT NULL`, `≤ hoje` | PHI |
| `cirurgiao` | `VARCHAR(150)` | `NOT NULL` | PII |
| `tipo_nota` | `ENUM(VENDA_DIRETA, REMESSA)` | `NOT NULL` | Public |
| `serie_nfe` | `VARCHAR(3)` | `NOT NULL`, regex `^(0|[1-9]\d{0,2})$` | Public |
| `numero_nfe` | `VARCHAR(20)` | `NOT NULL`, `trim()` | Public |
| `data_emissao` | `DATE` | `NOT NULL`, `≤ hoje` | Public |
| `valor_total` | `DECIMAL(12,2)` | `NOT NULL`, `CHECK (valor_total > 0)` | Public |
| `vencimento` | `DATE` | `NOT NULL`, `≥ data_emissao` | Public |
| `mes_referencia` | `VARCHAR(7)` | `NOT NULL`, `CHECK (mes_referencia ~ '^\d{4}-(0[1-9]|1[0-2])$')` | Public |
| `status_pagamento` | `ENUM(PENDENTE, APROVADA, PAGA, REJEITADA)` | `NOT NULL DEFAULT PENDENTE` | Public |
| `motivo_rejeicao` | `VARCHAR(500)` | `NULL`; `CHECK ((status = 'REJEITADA') = (motivo_rejeicao IS NOT NULL))`; limpo no reenvio | PII |
| `data_pagamento` | `DATE` | `NULL`; `CHECK ((status = 'PAGA') = (data_pagamento IS NOT NULL))`; `≥ data_emissao` e `≤ hoje`; não futura | Public |
| `versao` | `INT` | `NOT NULL DEFAULT 1`, incrementado a cada mutação | Public |
| `created_at` / `updated_at` | `TIMESTAMP` | `NOT NULL` | Public |

- **Índices:** `(fornecedor_id, serie_nfe, numero_nfe)` UNIQUE (RN/INV-08); `(status_pagamento)`; `(mes_referencia)`; `(fornecedor_id, status_pagamento)`.
- **Criptografia:** `paciente` e `atendimento_codigo` criptografados no serviço; o banco nunca contém texto claro desses campos. Não há busca por paciente/atendimento na Fase 1 (sem blind index).

### 2.4 `auditoria` (append-only — nunca UPDATE/DELETE)

| Campo | Tipo | Descrição |
| :--- | :--- | :--- |
| `id` | UUID | PK |
| `usuario_id` | UUID | `NOT NULL`, `FK → usuarios.id ON DELETE RESTRICT` |
| `empresa_id` | UUID | `NULL`, `FK → empresas.id ON DELETE RESTRICT` (tenant do ator/recursos) |
| `acao` | `VARCHAR(50)` | `LOGIN`, `REFRESH`, `LOGOUT`, `NOTA_CRIADA`, `NOTA_EDITADA`, `NOTA_REENVIADA`, `STATUS_ALTERADO`, `EMPRESA_CRIADA`, `EMPRESA_INATIVADA`, `EMPRESA_ATIVADA`, `USUARIO_CRIADO`, `USUARIO_INATIVADO`, `USUARIO_ATIVADO`, `NOTA_SENSIVEL_ACESSADA` |
| `entidade` | `VARCHAR(50)` | `NotaFiscal`, `Empresa`, `Usuario`, `SessaoAutenticacao` |
| `entidade_id` | UUID | Alvo |
| `detalhe` | `JSONB` | **Whitelist de metadados, nunca payload bruto**: `{ de, para, motivoRejeicao, camposAlterados: [...], camposSensiveisAcessados: [...] }` — sem valores de campos PHI/PII |
| `ip_hash` | `VARCHAR(64)` | HMAC-SHA256 do IP com pepper; nunca IP em claro |
| `created_at` | `TIMESTAMP` | UTC |

- **Índices:** `(entidade, entidade_id)`; `(empresa_id)`.

### 2.5 `sessoes_autenticacao`

| Campo | Tipo | Descrição |
| :--- | :--- | :--- |
| `id` | UUID | PK |
| `usuario_id` | UUID | `NOT NULL`, `FK → usuarios.id ON DELETE RESTRICT` |
| `family_id` | UUID | Família de sessão; rotação mantém a família |
| `token_hash` | `VARCHAR(64)` | SHA-256 do refresh token (opaco, 256 bits aleatórios) |
| `expires_at` | `TIMESTAMP` | Janela da sessão atual |
| `absolute_expires_at` | `TIMESTAMP` | 8h a partir do login — sessão não desliza além disso |
| `revoked_at` | `TIMESTAMP` | `NULL` se ativa |
| `created_at` | `TIMESTAMP` | UTC |

- **Índices:** `(token_hash)` UNIQUE; `(usuario_id, family_id)`; `(absolute_expires_at)` para limpeza.

### 2.6 `idempotencia_registros`

| Campo | Tipo | Descrição |
| :--- | :--- | :--- |
| `id` | UUID | PK |
| `usuario_id` | UUID | `NOT NULL`, `FK → usuarios.id` |
| `rota` | `VARCHAR(120)` | ex.: `POST /notas` |
| `chave` | `VARCHAR(36)` | `Idempotency-Key` (UUID v4) |
| `request_hash` | `VARCHAR(64)` | SHA-256 do corpo canônico |
| `response_status` | `SMALLINT` | Status HTTP da resposta original |
| `response_json` | `JSONB` | Resposta original (sem PHI em claro) |
| `created_at` / `expires_at` | `TIMESTAMP` | Expira em 24h; job de limpeza |

- **Índice:** `(usuario_id, rota, chave)` UNIQUE; `(expires_at)`.

## 3. Contratos de API & Interfaces

- **Base:** `http://localhost:3333/api/v1`. Auth em `Authorization: Bearer <access>` exceto login/refresh/logout/health.
- **Padrão de erro (único):**
```json
{
  "code": "VALIDATION_ERROR",
  "message": "Dados inválidos",
  "fields": [{ "field": "valorTotal", "code": "GT_0", "message": "valor_total deve ser maior que 0" }]
}
```
- **Códigos:** `400` malformado · `401` não autenticado/inativo/expirado · `403` papel errado · `404` inexistente ou de terceiro (INV-14) · `409` duplicidade/transição inválida/concorrência/`Idempotency-Key` reutilizada · `422` validação · `429` rate limit.
- **Paginação:** `?page=1&limit=20` (`limit` 1–100, default 20), resposta `{ data, meta: { page, limit, total, totalPages } }`.
- **Concorrência:** mutações de nota exigem `If-Match: "<versao>"`; resposta traz `versao` incrementada.
- **Idempotência:** header `Idempotency-Key: <uuid v4>` obrigatório em `POST /notas`, `POST /notas/:id/reenvio` e `PATCH /notas/:id/status`. Reuso da chave com mesmo hash → reenvia resposta original; com hash diferente → `409 IDEMPOTENCY_KEY_REUSED`.
- **Datas:** strings ISO `YYYY-MM-DD`. "Hoje" e "mês corrente" calculados em `America/Sao_Paulo`.
- **Dinheiro:** string com 2 casas (`"12400.00"`).

### `POST /auth/login` — público
- **Request:** `{ "email", "senha" }` · **201:** `{ "token": "<access>", "expiresIn": 900, "usuario": { id, nome, perfil, empresaId } }` + cookie `rt` (refresh, `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/api/v1/auth`, 8h absoluta).
- **Erros:** `401` credenciais inválidas (genérico) · `401` usuário/empresa inativo ("Acesso indisponível.") · `422` campos · `429` rate limit (5/min por IP+e-mail, `Retry-After`).
- **Auditoria:** `LOGIN` (ip_hash).

### `POST /auth/refresh` — cookie `rt`
- **201:** novo access + rotação do refresh (novo cookie, nova linha na mesma família). Reuso de token revogado revoga toda a família → `401`.
- **Erros:** `401` cookie ausente/expirado/família revogada; revalida `usuario.ativo` e `empresa.status_ativo`.

### `POST /auth/logout` — autenticado (access) ou cookie
- **204:** revoga família e apaga cookie. Auditoria `LOGOUT`.

### `GET /empresas` — ADMIN
- **Query:** `?tipo=&status=ativo|inativo&page=&limit=` → `200`. **Erros:** `403`.

### `POST /empresas` — ADMIN
- **Request:** `{ "razaoSocial", "cnpj", "tipo" }` → `201` (`statusAtivo: true`). **Erros:** `409` CNPJ duplicado; `422` dígito verificador/campos; `409` segundo hospital (`CONFLICT`).

### `PATCH /empresas/:id/status` — ADMIN
- **Request:** `{ "statusAtivo": bool }` → `200` + auditoria. **Bloqueios:** `422` inativar o único hospital; `422` inativar hospital. **Erros:** `403`, `404`.

### `GET /usuarios` — ADMIN
- **Query:** `?perfil=&empresaId=&status=&page=&limit=` → `200`. **Erros:** `403`.

### `POST /usuarios` — ADMIN
- **Request:** `{ "nome", "email", "senha", "perfil", "empresaId?" }` → `201` (sem senha na resposta). **Validações:** email normalizado/único (`409`); senha 8–72 bytes; `FORNECEDOR` exige `empresaId` de empresa `FORNECEDOR`; `ADMIN` não aceita `empresaId`. Auditoria `USUARIO_CRIADO`.

### `PATCH /usuarios/:id/status` — ADMIN
- **Request:** `{ "ativo": bool }` → `200` + auditoria. **Bloqueio:** `422` inativar a si próprio ou revogar o último ADMIN ativo (revoga famílias da sessão do usuário desativado).

### `POST /notas` — FORNECEDOR (FR-20)
- **Idempotency:** obrigatória. `fornecedorId` do body é ignorado (INV-13). Valida empresa ativa e `tipo = FORNECEDOR`.
- **Request:**
```json
{
  "hospitalLocal": "Rede Medical — Unidade Central",
  "paciente": "João da Silva",
  "atendimentoCodigo": "AT-2026-004312",
  "convenio": "Unimed",
  "dataCirurgia": "2026-11-20",
  "cirurgiao": "Dra. Marina Alves",
  "tipoNota": "VENDA_DIRETA",
  "serieNfe": "1",
  "numeroNfe": "12345",
  "dataEmissao": "2026-11-25",
  "valorTotal": "12400.00",
  "vencimento": "2026-12-05",
  "mesReferencia": "2026-12"
}
```
- **201:** `{ id, statusPagamento: "PENDENTE", versao: 1, fornecedorId, criadoEm }` · **409** NFe duplicada `(fornecedor, série, número)` · `422` regras INV-06/07, empresa inativa. Auditoria `NOTA_CRIADA` (sem valores PHI).

### `GET /notas` — ADMIN (todas) e FORNECEDOR (escopo imposto)
- **Query:** `?status=&mesReferencia=&tipo=&fornecedorId=&page=&limit=&sortBy=vencimento|dataEmissao&order=asc|desc`. Para FORNECEDOR, `fornecedorId` é ignorado. Resposta com `paciente` mascarado (`J***o`) em listagem (INV-27).

### `GET /notas/:id`
- **200** detalhe completo (paciente/atendimento descriptografados; máscara opcional configurável) + `versao`. **404** de terceiro. Auditoria `NOTA_SENSIVEL_ACESSADA` (metadados apenas) quando FORNECEDOR ou ADMIN.

### `PATCH /notas/:id` — dono enquanto PENDENTE ou ADMIN (enquanto PENDENTE)
- **Request:** PATCH parcial de qualquer campo editável; **exige `If-Match`**. **200** com nova `versao`. **Erros:** `409` status ≠ PENDENTE (`NOTA_EDITAVEL_SOMENTE_PENDENTE`) ou `If-Match` obsoleto; `404` terceiro. Auditoria `NOTA_EDITADA` com `camposAlterados`.

### `POST /notas/:id/reenvio` — dono (FORNECEDOR) ou ADMIN (dono = `fornecedorId = token.empresaId`)
- **Request:** corpo **completo** dos campos editáveis + `If-Match` + `Idempotency-Key`.
- **Pré-condições:** nota `REJEITADA`; pelo menos um campo editável difere do estado atual (INV-19); empresa ativa.
- **Transação única:** valida → atualiza dados → `motivo_rejeicao = NULL` → `status = PENDENTE` → `versao+1` → auditoria `NOTA_REENVIADA` (preserva o motivo anterior em `detalhe`).
- **200** `{ id, statusPagamento: "PENDENTE", versao }`. **Erros:** `404`/`403` (dono e papel), `409` estado inválido/`If-Match`, `422` sem mudança/motivo persistente/validações, `409` chave de idempotência reutilizada.

### `PATCH /notas/:id/status` — ADMIN (exceto reenvio pelo dono)
- **Idempotency + If-Match obrigatórios.**
```json
{ "status": "APROVADA" }
{ "status": "REJEITADA", "motivo": "Valor divergente do orçamento aprovado." }
{ "status": "PAGA", "dataPagamento": "2026-12-20" }
```
- **200** `{ id, statusPagamento, versao, dataPagamento? }`. **Erros:** `403` (FORNECEDOR exceto reenvio), `409` transição inválida/nota PAGA/`If-Match`, `422` motivo ausente em REJEITADA, `dataPagamento` ausente/futura/< emissão em PAGA.

### Tabela de transições válidas (fonte única)

| De \ Para | APROVADA | REJEITADA | PAGA | PENDENTE |
| :--- | :---: | :---: | :---: | :---: |
| PENDENTE (ADMIN) | ✅ | ✅ | ❌ | — |
| APROVADA (ADMIN) | — | ❌ | ✅ | ❌ |
| REJEITADA (dono ou ADMIN, via reenvio) | — | — | ❌ | ✅ |
| PAGA | ❌ | ❌ | ❌ | ❌ |

### `GET /dashboard/resumo` — ADMIN
- **Query:** `?mesReferencia=` (default: mês corrente). **200**:
```json
{
  "mesReferencia": "2026-12",
  "aPagar": { "valor": "182340.50", "quantidade": 16 },
  "pago": { "valor": "97200.00", "quantidade": 8 },
  "contagemPorStatus": { "PENDENTE": 12, "APROVADA": 4, "PAGA": 8, "REJEITADA": 2 }
}
```
- **Erros:** `403`. Uma única query `groupBy(status)` com `_sum(valorTotal)` e `_count` para consistência.

### `GET /health` — público
- **200** `{ "status": "ok", "db": "up" }` (sem expor detalhes).

## 4. Regras de Negócio & Invariantes

- `INV-01` Máquina de estados conforme tabela acima; transição inválida → `409`.
- `INV-02` Nota `PAGA` é imutável, para sempre.
- `INV-03` Edição de dados somente com status `PENDENTE`.
- `INV-04` Toda nota nasce `PENDENTE`, independente do payload.
- `INV-05` Dinheiro `DECIMAL(12,2)` no banco e string no JSON.
- `INV-06` `data_emissao` e `data_cirurgia` ≤ hoje; `vencimento` ≥ `data_emissao`; `data_pagamento` ≤ hoje e ≥ `data_emissao`.
- `INV-07` `mes_referencia` = `AAAA-MM` (regex).
- `INV-08` `(fornecedor_id, serie_nfe, numero_nfe)` único; série em `^(0|[1-9]\d{0,2})$`.
- `INV-09` CNPJ validado por dígitos verificadores, normalizado para 14 dígitos e único.
- `INV-10` E-mail único e normalizado (`trim().toLowerCase()`).
- `INV-11` Empresa inativa: bloqueia login/refresh dos seus usuários e criação/reenvio de notas (`422`); histórico continua visível para o hospital.
- `INV-12` Usuário inativo: credenciais rejeitadas e sessões revogadas; access ainda válido é rejeitado na revalidação por request.
- `INV-13` Escopo pelo token: FORNECEDOR só acessa dados da própria `empresa_id`; query/body nunca ampliam escopo.
- `INV-14` Recurso de terceiro → `404` (não `403`).
- `INV-15` Auditoria append-only de login/refresh/logout, toda mutação e acesso a detalhe sensível; nenhum UPDATE/DELETE.
- `INV-16` Sem delete físico; apenas inativação.
- `INV-17` Criação de nota é exclusiva do FORNECEDOR.
- `INV-18` Rejeição exige motivo 1–500 caracteres; motivo limpo no reenvio e preservado no `detalhe` da auditoria.
- `INV-19` Reenvio exige pelo menos uma alteração real (comparação canônica) — sem "reenvio sem mudança".
- `INV-20` Toda mutação de nota é atômica (dados + status + `versao` + auditoria + idempotência) em uma transação; transição usa `UPDATE ... WHERE id AND status_esperado AND versao` ou equivalente.
- `INV-21` `Idempotency-Key` obrigatória nas mutações críticas e validada por `(usuario_id, rota, chave)`.
- `INV-22` Vínculo papel–empresa: ADMIN sem `empresa_id`; FORNECEDOR obrigatório com empresa `FORNECEDOR`.
- `INV-23` Exatamente um hospital ativo; hospital nunca é inativado; nunca deixar o sistema sem ADMIN ativo (nem o próprio ator se inativa).
- `INV-24` `serie_nfe` canônica (sem zeros à esquerda) e `numero_nfe` com `trim`.
- `INV-25` `data_pagamento` obrigatória e somente quando `PAGA`.
- `INV-26` `versao` inicia em 1 e incrementa a cada mutação; `If-Match` obsoleto → `409`.
- `INV-27` Listagens exibem `paciente` mascarado; detalhe autorizado mostra valor real.
- `INV-28` Acesso a detalhe sensível gera `NOTA_SENSIVEL_ACESSADA` com metadados (sem valores PHI/PII).
- `INV-29` `paciente` e `atendimento_codigo` criptografados em repouso (`AES-256-GCM`, chaves rotativas fora do código).
- `INV-30` Access `JWT` de 15 min; refresh opaco rotativo com expiração absoluta de 8h; reuso de refresh revoga a família.
- `INV-31` "Hoje", "mês corrente" e validações de data usam `America/Sao_Paulo` (armazenamento UTC).
- `INV-32` Senha 8–72 bytes; bcrypt cost ≥ 10; nunca em log/erro.
- `INV-33` Paginação: `limit` 1–100; `sortBy` apenas campos permitidos; valores inválidos → `422`.
- `INV-34` `Auditoria.detalhe` usa apenas whitelist de metadados; nunca valores de `paciente`, `atendimento_codigo`, senha, token.

## 5. Conformidade LGPD & Segurança (Zero-Trust)

- **Dados pessoais/sensíveis (PII/PHI):**
  | Dado | Classificação | Finalidade | Base legal | Retenção |
  | :--- | :--- | :--- | :--- | :--- |
  | Nome, e-mail, hash de senha (usuário) | PII | Autenticação e contato | Execução de contrato | Enquanto vínculo; conta inativada (INV-16) |
  | CNPJ, razão social | Não pessoal | Cadastro comercial | Execução de contrato | ≥ 5 anos (fiscal, provisório) |
  | **Paciente, atendimento, convênio, data de cirurgia** | **PHI (saúde)** | Conferência financeira da nota | **`GATE-LGPD-01` — pendente de validação do DPO/jurídico (Art. 11 LGPD)** | **`GATE-LGPD-01`** |
  | Cirurgião | PII | Conferência clínico-financeira | Execução de contrato | 5 anos (provisório) |
  | Valores, status, série/NFe | Não pessoal | Gestão financeira | Execução de contrato | ≥ 5 anos (fiscal, provisório) |
- **GATE-LGPD-01 (bloqueia dado real e go-live):** validação documental do Art. 11, prazos de retenção e rotina de anonimização/expurgo; decisão de manter ou reduzir campos PHI coletados (minimização); contrato de operação com fornecedores; nomeação de DPO/encaninho.
- **Criptografia em repouso:** `AES-256-GCM` para `paciente` e `atendimento_codigo`; chaves com versão/rotação via env/KMS, nunca hardcoded; backups criptografados com retenção definida no GATE-LGPD-01.
- **Em trânsito:** TLS 1.2+ obrigatório fora do local; HSTS em produção; Helmet; CORS apenas origem exata do frontend (`http://localhost:3000` dev).
- **Auth/sessão:** access JWT HS256 com chave ≥ 256 bits e `alg` fixo, 15 min; refresh opaco `HttpOnly Secure SameSite=Strict Path=/api/v1/auth`, rotação por request e detecção de reuso (revoga família); `logout` revoga família; `ativo` do usuário e da empresa revalidados a cada request (INV-11/12).
- **CSRF:** como o refresh é por cookie em rota dedicada com `SameSite=Strict` + validação de `Origin` no servidor + header `X-Requested-With`, e o access não usa cookie, não há superfície CSRF nas rotas de negócio.
- **Logs:** proibidos em claro: PHI/PII, `paciente`, `atendimento_codigo`, CNPJ completo, e-mail completo, senha, tokens, cookies, headers `Authorization`/`Set-Cookie`; IP só como `ip_hash`.
- **OWASP:** anti-BOLA/IDOR (INV-13/14 + testes de isolamento); injeção (Prisma parametrizado); XSS (React sem `dangerouslySetInnerHTML`); rate limit no login com `Retry-After`.
- **Retenção de registros de auditoria:** provisória ≥ 5 anos, revisada no GATE-LGPD-01; anonimização irreversível após prazo (a definir).

## 6. Edge Cases & Modos de Falha

- `EC-01` (Concorrência/estado): duas transições simultâneas sobre a mesma nota → apenas uma vence; a outra recebe `409 CONFLICT` (INV-20).
- `EC-02` (Duplicidade/retry): cliente reenviar `POST /notas` após timeout → mesma chave reusa resposta original; chave reutilizada com corpo diferente → `409` (INV-21).
- `EC-03` (Reenvio sem alteração): corpo idêntico ao estado atual → `422 NO_CHANGES`.
- `EC-04` (Inativação em cascata): usuário/empresa inativos → login/refresh `401`, criação/reenvio `422`; nota PENDENTE/APROVADA de fornecedor inativo permanece visível ao ADMIN.
- `EC-05` (Pagamento retroativo): `dataPagamento` no passado mas ≥ `data_emissao` é aceito; a agregação do painel permanece por `mes_referencia`, não por data de pagamento.
- `EC-06` (Fuso horário): "hoje" calculado em `America/Sao_Paulo`; nota emitida às 23h de 30/11 no fuso usa 30/11, mesmo em UTC já sendo 01/12.
- `EC-07` (Limites): `limit > 100`, `sortBy` desconhecido, `page=0` → `422`; corpo com campos extras → `422` (strict).
- `EC-08` (Reuso de refresh): atacante reusa token revogado → família inteira revogada → usuário precisa relogar (INV-30).
- `EC-09` (Rotação de chaves): troca da chave de criptografia sem perder dados (envelope com `keyVersion`; decriptação usa versão do registro; job de re-criptografia).
- `EC-10` (Dashboard sem notas): mês sem notas retorna zeros, sem erro.
- `EC-11` (Falha de serviço externo): não há serviços externos na Fase 1; timeouts de banco → `503 SERVICE_UNAVAILABLE` genérico, sem retry automático em mutações (cliente reusa `Idempotency-Key`).
- `EC-12` (Segundo hospital): `POST /empresas` com `tipo=HOSPITAL` quando já existe → `409 SINGLE_HOSPITAL`.
- `EC-13` (Último ADMIN): inativar o último ADMIN ativo → `422 LAST_ADMIN`.
- `EC-14` (Email): `ana@x.com` e `ANA@X.COM` colidem (`409`) — normalização antes do unique.
- `EC-15` (Criptografia): nenhuma busca/filtro por `paciente`/`atendimento` na Fase 1 — evita blind index; falha de chave → `500` genérico e alerta.
- `EC-16` (Retenção): job de limpeza de `idempotencia_registros` expirados; auditoria/notas nunca expurgadas sem política validada no GATE-LGPD-01.

## 7. Critérios de Aceite & Matriz TDD (Gherkin)

> `Test Target` = arquivo de teste alvo. Cenários em `Dado / Quando / Então`.

- `AC-01` Login: **Dado** usuário ativo com credenciais válidas, **quando** submete `POST /auth/login`, **então** recebe `201` com access e cookie `rt`. — `apps/api/test/auth/login.spec.ts`
- `AC-02` Login senha inválida: **Dado** senha incorreta, **quando** submete, **então** recebe `401` genérico. — `apps/api/test/auth/login.spec.ts`
- `AC-03` Login usuário/empresa inativo: **Dado** usuário ou empresa inativa, **quando** submete, **então** recebe `401` "Acesso indisponível.". — `apps/api/test/auth/login.spec.ts`
- `AC-04` Rate limit: **Dado** 5 falhas no minuto, **quando** há a 6ª tentativa, **então** recebe `429` com `Retry-After`. — `apps/api/test/auth/rate-limit.spec.ts`
- `AC-05` Refresh rotativo: **Dado** sessão ativa, **quando** chama `POST /auth/refresh`, **então** recebe novo access e novo refresh; o antigo fica revogado. — `apps/api/test/auth/refresh.spec.ts`
- `AC-06` Reuso de refresh: **Dado** refresh revogado reutilizado, **quando** chama refresh, **então** toda a família é revogada e recebe `401`. — `apps/api/test/auth/refresh.spec.ts`
- `AC-07` Logout: **Dado** sessão ativa, **quando** chama `POST /auth/logout`, **então** a família é revogada e o cookie é apagado. — `apps/api/test/auth/logout.spec.ts`
- `AC-08` Criar empresa: **Dado** CNPJ válido e não cadastrado, **quando** ADMIN envia `POST /empresas`, **então** recebe `201` ativa. — `apps/api/test/empresas/crud.spec.ts`
- `AC-09` CNPJ duplicado/inválido: **Dado** CNPJ duplicado ou com DV inválido, **quando** envia, **então** recebe `409`/`422`. — `apps/api/test/empresas/crud.spec.ts`
- `AC-10` Segundo hospital: **Dado** hospital existente, **quando** cria outro HOSPITAL, **então** recebe `409 SINGLE_HOSPITAL`. — `apps/api/test/empresas/crud.spec.ts`
- `AC-11` Inativar empresa: **Dado** empresa ativa, **quando** ADMIN inativa, **então** usuários recebem `401` e criação de notas `422`. — `apps/api/test/empresas/inativacao.spec.ts`
- `AC-12` Inativar hospital/último ADMIN: **Dado** hospital ou último ADMIN ativo, **quando** tenta inativar, **então** recebe `422`. — `apps/api/test/usuarios/inativacao.spec.ts`
- `AC-13` Criar usuário: **Dado** dados válidos, **quando** ADMIN cria, **então** recebe `201` sem senha; FORNECEDOR exige empresa `FORNECEDOR`, ADMIN não aceita `empresaId`. — `apps/api/test/usuarios/crud.spec.ts`
- `AC-14` E-mail duplicado: **Dado** e-mail já existente em outra caixa, **quando** cria, **então** recebe `409`. — `apps/api/test/usuarios/crud.spec.ts`
- `AC-15` Criar nota: **Dado** campos válidos, **quando** FORNECEDOR envia `POST /notas` com `Idempotency-Key`, **então** recebe `201` `PENDENTE`, `versao 1`. — `apps/api/test/notas/create.spec.ts`
- `AC-16` Validações da nota: **Dado** valor ≤ 0, datas futuras, vencimento < emissão, mês inválido, **quando** envia, **então** recebe `422` por campo. — `apps/api/test/notas/create.spec.ts`
- `AC-17` NFe duplicada: **Dado** mesmo fornecedor, série e número, **quando** envia, **então** recebe `409`; outra série/número aceito. — `apps/api/test/notas/create.spec.ts`
- `AC-18` ADMIN não cria: **Dado** papel ADMIN, **quando** chama `POST /notas`, **então** recebe `403` (FR-20). — `apps/api/test/notas/create.spec.ts`
- `AC-19` Empresa inativa: **Dado** fornecedor inativo, **quando** cria, **então** recebe `422`. — `apps/api/test/notas/create.spec.ts`
- `AC-20` Idempotência: **Dado** mesma chave reenviada com mesmo corpo, **quando** chama, **então** reusa a resposta original; corpo diferente → `409`. — `apps/api/test/notas/idempotencia.spec.ts`
- `AC-21` Lista com escopo: **Dado** fornecedor A, **quando** lista com `?fornecedorId=B`, **então** recebe só notas de A (filtro ignorado). — `apps/api/test/notas/escopo.spec.ts`
- `AC-22` Detalhe de terceiro: **Dado** fornecedor A, **quando** abre nota de B, **então** recebe `404`. — `apps/api/test/notas/escopo.spec.ts`
- `AC-23` Edição PENDENTE: **Dado** nota PENDENTE com `If-Match`, **quando** dono edita, **então** recebe `200` com `versao` incrementada e auditoria com `camposAlterados`. — `apps/api/test/notas/edit.spec.ts`
- `AC-24` Edição fora de PENDENTE: **Dado** nota APROVADA/PAGA, **quando** edita, **então** recebe `409`. — `apps/api/test/notas/edit.spec.ts`
- `AC-25` Concorrência: **Dado** duas mutações simultâneas com o mesmo `If-Match`, **quando** ambas chegam, **então** uma vence e a outra recebe `409`; auditoria registra apenas a vencedora. — `apps/api/test/notas/concorrencia.spec.ts`
- `AC-26` Aprovar/Rejeitar: **Dado** nota PENDENTE, **quando** ADMIN aprova ou rejeita (motivo obrigatório), **então** recebe `200`; rejeição sem motivo → `422`. — `apps/api/test/notas/status.spec.ts`
- `AC-27` Pagar: **Dado** nota APROVADA, **quando** ADMIN marca PAGA com `dataPagamento` válida, **então** recebe `200`; `dataPagamento` ausente/futura/< emissão → `422`. — `apps/api/test/notas/status.spec.ts`
- `AC-28` PAGA imutável: **Dado** nota PAGA, **quando** altera dados/status, **então** recebe `409`. — `apps/api/test/notas/status.spec.ts`
- `AC-29` Transição inválida: **Dado** APROVADA, **quando** tenta REJEITAR, **então** recebe `409`; FORNECEDOR em status → `403`. — `apps/api/test/notas/status.spec.ts`
- `AC-30` Reenvio atômico: **Dado** nota REJEITADA, **quando** dono envia reenvio completo com alteração, **então** recebe `200` `PENDENTE`, motivo limpo, auditoria `NOTA_REENVIADA` preserva motivo anterior. — `apps/api/test/notas/reenvio.spec.ts`
- `AC-31` Reenvio sem mudança: **Dado** corpo idêntico ao estado atual, **quando** envia reenvio, **então** recebe `422 NO_CHANGES`. — `apps/api/test/notas/reenvio.spec.ts`
- `AC-32` Reenvio de terceiro/estado errado: **Dado** nota de outro fornecedor ou nota não REJEITADA, **quando** envia reenvio, **então** recebe `404`/`409`. — `apps/api/test/notas/reenvio.spec.ts`
- `AC-33` Auditoria: **Dado** qualquer mutação, **quando** persiste, **então** grava `usuario_id`, `empresa_id`, `acao`, `detalhe` de metadados e `ip_hash`; sem valores PHI/PII; append-only. — `apps/api/test/auditoria/auditoria.spec.ts`
- `AC-34` Acesso sensível: **Dado** usuário autenticado, **quando** lê detalhe, **então** registra `NOTA_SENSIVEL_ACESSADA` sem valores; listagem devolve paciente mascarado. — `apps/api/test/auditoria/auditoria.spec.ts`
- `AC-35` Criptografia: **Dado** nota com paciente/atendimento, **quando** inspeciona o banco, **então** os campos estão cifrados e a leitura via API devolve texto claro. — `apps/api/test/crypto/crypto.spec.ts`
- `AC-36` Dashboard: **Dado** notas em todos os status, **quando** abre resumo do mês, **então** `aPagar = PENDENTE+APROVADA`, `pago = PAGA`, contagens corretas; mês vazio → zeros. — `apps/api/test/dashboard/resumo.spec.ts`
- `AC-37` Painel FORNECEDOR: **Dado** papel FORNECEDOR, **quando** chama dashboard, **então** recebe `403`. — `apps/api/test/dashboard/resumo.spec.ts`
- `AC-38` E2E fluxo crítico: **Dado** Carlos e Ana logados, **quando** Carlos emite → Ana aprova e paga → Carlos reenvia uma rejeitada, **então** o painel e o histórico refletem os totais. — `apps/web/e2e/fluxo-critico.spec.ts`
- `AC-39` E2E vazamento: **Dado** fornecedor B logado, **quando** tenta abrir nota do fornecedor A, **então** vê `404` e nenhum dado sensível. — `apps/web/e2e/isolamento.spec.ts`
- `AC-40` Migração do zero: **Dado** banco vazio, **quando** roda `npx prisma migrate deploy`, **então** schema sobe com índices e CHECKs; `GET /health` = 200. — CI `migrate` stage
- `AC-41` Performance: **Dado** seed de 10 mil notas, **quando** mede listagens paginadas, **então** p95 < 500 ms. — `scripts/perf/listagens.ts`
- `AC-42` LGPD gate: **Dado** `GATE-LGPD-01` aberto, **quando** há dado real ou go-live, **então** o release é bloqueado pelo pipeline. — `scripts/gates/check-lgpd-gate.ts`