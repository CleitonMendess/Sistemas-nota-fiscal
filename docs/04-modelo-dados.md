# 04 — Modelo de Dados

> Versão 2.0 · 2026-12-08 · Status: ✅ Atualizado conforme `schema.prisma` e `.specs/003-sistema-notas-opme-completo/SPEC.md`
> Fonte da verdade do schema: [`apps/api/prisma/schema.prisma`](../apps/api/prisma/schema.prisma). Convenções: `snake_case` no banco (via `@map`), UUID v4 para IDs, `DECIMAL(12,2)` para dinheiro, `DATE` para datas de negócio e UTC para timestamps.

---

## 1. Diagrama Entidade-Relacionamento

Consulte o diagrama ER completo em [`docs/10-arquitetura-e-diagramas.md`](./10-arquitetura-e-diagramas.md#2-diagrama-entidade-relacionamento-modelo-de-dados).

---

## 2. Enums de Domínio

| Enum | Valores | Uso |
|---|---|---|
| `TipoEmpresa` | `HOSPITAL`, `FORNECEDOR` | Classificação da empresa (único hospital via índice parcial) |
| `Perfil` | `ADMIN`, `FORNECEDOR` | Papel RBAC do usuário |
| `TipoNota` | `VENDA_DIRETA`, `REMESSA` | Natureza comercial da nota OPME |
| `ClassificacaoNota` | `REPASSE`, `VENDA` | Classificação opcional da nota |
| `StatusPagamento` | `PENDENTE`, `APROVADA` *(legado)*, `APRAZADA`, `EM_ANALISE_GLOSA`, `PAGA`, `REJEITADA` | Máquina de estados do faturamento |

---

## 3. Dicionário de Tabelas

### 3.1 `empresas` (`Empresa`)
- `id` (`UUID`, PK), `razao_social` (`VARCHAR(200)`), `cnpj` (`VARCHAR(14)` UNIQUE), `tipo` (`TipoEmpresa`), `status_ativo` (`BOOLEAN` default `true`), `created_at` (`TIMESTAMP`).
- Índice parcial único: apenas uma empresa com `tipo = 'HOSPITAL'`.

### 3.2 `usuarios` (`Usuario`)
- `id` (`UUID`, PK), `nome` (`VARCHAR(150)`, PII), `email` (`VARCHAR(255)` UNIQUE, PII), `senha_hash` (`VARCHAR(100)` bcrypt), `perfil` (`Perfil`), `is_gestor` (`BOOLEAN` default `false`), `ativo` (`BOOLEAN` default `true`), `preferencias_ui` (`JSONB` nullable), `empresa_id` (`UUID` nullable, `FK -> empresas.id ON DELETE RESTRICT`), `created_at` (`TIMESTAMP`).

### 3.3 `notas_fiscais` (`NotaFiscal`)
- **Identificação e vínculo:** `id` (`UUID` PK), `fornecedor_id` (`UUID` FK), `hospital_local` (`VARCHAR(150)`), `tipo_nota` (`TipoNota`), `classificacao_nota` (`ClassificacaoNota?`), `serie_nfe` (`VARCHAR(3)`), `numero_nfe` (`VARCHAR(20)`), `chave_acesso` (`VARCHAR(44)?` UNIQUE).
- **Dados clínicos/PHI (opcionais para compra de estoque):** `paciente` (`TEXT?`, cifrado `AES-256-GCM`), `atendimento_codigo` (`TEXT?`, cifrado `AES-256-GCM`), `convenio` (`VARCHAR(100)?`), `numero_guia` (`VARCHAR(50)?`), `data_cirurgia` (`DATE?`), `cirurgiao` (`VARCHAR(150)?`, PII).
- **Financeiro e Status:** `data_emissao` (`DATE`), `valor_total` (`DECIMAL(12,2)`), `vencimento` (`DATE`), `mes_referencia` (`VARCHAR(7)`), `status_pagamento` (`StatusPagamento` default `PENDENTE`), `motivo_rejeicao` (`VARCHAR(500)?`), `motivo_glosa` (`VARCHAR(500)?`), `analisada_com_glosa` (`BOOLEAN` default `false`), `valor_glosa` (`DECIMAL(12,2)?`), `data_previsao_pagamento` (`DATE?`), `data_pagamento` (`DATE?`), `observacoes` (`VARCHAR(500)?`).
- **Anexo DANFE:** `pdf_storage_key` (`VARCHAR(200)?`), `pdf_original_name` (`VARCHAR(255)?`).
- **Conferência Gestor & Soft Delete & Concorrência:** `conferido_por_id` (`UUID?` FK), `conferido_em` (`TIMESTAMP?`), `conferido_observacao` (`VARCHAR(500)?`), `excluida_em` (`TIMESTAMP?`), `excluida_por_id` (`UUID?` FK), `motivo_exclusao_tipo` (`VARCHAR(50)?`), `motivo_exclusao_detalhe` (`VARCHAR(500)?`), `versao` (`INT` default `1`).
- **Constraints:** Índices únicos parciais `WHERE excluida_em IS NULL` em `(fornecedor_id, serie_nfe, numero_nfe)` e `chave_acesso` (permitindo reemissão após soft delete); `CHECK` pareado entre `analisada_com_glosa` e `valor_glosa` (`0 < valor_glosa <= valor_total`).
- **Índices:** `[statusPagamento]`, `[mesReferencia]`, `[fornecedorId, statusPagamento]`, `[vencimento]`, `[dataCirurgia]`, `[dataEmissao]`, `[conferidoPorId]`, `[excluidaEm]`.

### 3.4 `nota_observacoes` (`NotaObservacao`)
- `id` (`UUID` PK), `nota_id` (`UUID` FK `ON DELETE CASCADE`), `autor_id` (`UUID` FK `ON DELETE RESTRICT`), `texto` (`VARCHAR(1000)`), `created_at` (`TIMESTAMP`). Índice em `[notaId]`.

### 3.5 `notificacoes` (`Notificacao`)
- `id` (`UUID` PK), `destinatario_id` (`UUID` FK `ON DELETE CASCADE`), `origem_tipo` (`VARCHAR(50)`), `origem_nota_id` (`UUID?` FK `ON DELETE CASCADE`), `mensagem` (`VARCHAR(300)`), `preview` (`VARCHAR(200)?`), `link` (`VARCHAR(300)`), `lida_em` (`TIMESTAMP?`), `created_at` (`TIMESTAMP`). Índice `[destinatarioId, lidaEm]`.

### 3.6 `auditoria` (`Auditoria`)
- Append-only: `id`, `usuario_id`, `empresa_id?`, `acao`, `entidade`, `entidade_id`, `detalhe` (`JSONB`), `ip_hash` (`VARCHAR(64)`), `created_at`. Índices `[entidade, entidadeId]`, `[empresaId]`.

### 3.7 `sessoes_autenticacao` (`SessaoAutenticacao`) & `idempotencia_registros` (`IdempotenciaRegistro`)
- `sessoes_autenticacao`: controla Refresh Tokens (`token_hash` UNIQUE, `family_id`, `expires_at`, `absolute_expires_at`, `revoked_at`).
- `idempotencia_registros`: garante idempotência (`UNIQUE(usuario_id, rota, chave)`, `request_hash`, `response_status`, `response_json`, `expires_at`).
