# 04 — Modelo de Dados

> Versão 1.0 · 2026-12-01 · Status: ✅ Aprovado
> Fonte da verdade do schema: `apps/api/prisma/schema.prisma` (quando implementado). Este doc é o contrato de modelagem. Convenções: snake_case no banco (via `@map`), UUID v4 para IDs, UTC nas datas.

---

## 1. Diagrama Entidade-Relacionamento

```mermaid
erDiagram
    EMPRESA ||--o{ USUARIO : "possui acessos"
    EMPRESA ||--o{ NOTA_FISCAL : "emite (fornecedor)"
    USUARIO ||--o{ AUDITORIA : "realiza"

    EMPRESA {
        uuid id PK
        varchar razao_social
        varchar cnpj UK "14 dígitos, único"
        enum tipo "HOSPITAL | FORNECEDOR"
        boolean status_ativo "default true"
        timestamp created_at
    }
    USUARIO {
        uuid id PK
        varchar nome
        varchar email UK
        varchar senha_hash "bcrypt"
        enum perfil "ADMIN | FORNECEDOR"
        boolean ativo "default true"
        uuid empresa_id FK "null p/ ADMIN do hospital"
        timestamp created_at
    }
    NOTA_FISCAL {
        uuid id PK
        uuid fornecedor_id FK
        varchar hospital_local
        varchar paciente "dado sensível (LGPD)"
        varchar atendimento_codigo
        varchar convenio
        date data_cirurgia
        varchar cirurgiao
        enum tipo_nota "VENDA_DIRETA | REMESSA"
        varchar numero_nfe "único por fornecedor"
        date data_emissao
        decimal valor_total "12,2"
        date vencimento
        varchar mes_referencia "AAAA-MM"
        enum status_pagamento "default PENDENTE"
        varchar motivo_rejeicao "nullável"
        timestamp created_at
        timestamp updated_at
    }
    AUDITORIA {
        uuid id PK
        uuid usuario_id FK
        varchar acao
        varchar entidade
        uuid entidade_id
        json detalhe "de/para etc."
        timestamp created_at
    }
```

## 2. Dicionário de Dados

### 2.1 `empresas`

| Coluna | Tipo | Nulo | Default | Constraints | Descrição |
|--------|------|:----:|---------|-------------|-----------|
| id | UUID | ❌ | `gen_random_uuid()` | PK | Identificador |
| razao_social | VARCHAR(200) | ❌ | — | — | Nome empresarial |
| cnpj | VARCHAR(14) | ❌ | — | UNIQUE | Somente dígitos, validado (RN-09) |
| tipo | ENUM | ❌ | — | `HOSPITAL \| FORNECEDOR` | Papel da empresa |
| status_ativo | BOOLEAN | ❌ | `true` | — | Inativação lógica (RN-11, RN-16) |
| created_at | TIMESTAMP | ❌ | `now()` | — | UTC |

### 2.2 `usuarios`

| Coluna | Tipo | Nulo | Default | Constraints | Descrição |
|--------|------|:----:|---------|-------------|-----------|
| id | UUID | ❌ | UUID | PK | |
| nome | VARCHAR(150) | ❌ | — | — | |
| email | VARCHAR(255) | ❌ | — | UNIQUE (RN-10) | Login |
| senha_hash | VARCHAR(100) | ❌ | — | — | bcrypt, nunca texto puro |
| perfil | ENUM | ❌ | — | `ADMIN \| FORNECEDOR` | RBAC |
| ativo | BOOLEAN | ❌ | `true` | — | Revalidado por request (RN-12) |
| empresa_id | UUID | ✅ | NULL | FK → empresas.id | `NULL` para ADMIN do hospital; obrigatório para FORNECEDOR |
| created_at | TIMESTAMP | ❌ | `now()` | — | |

### 2.3 `notas_fiscais`

| Coluna | Tipo | Nulo | Default | Constraints | Descrição |
|--------|------|:----:|---------|-------------|-----------|
| id | UUID | ❌ | UUID | PK | |
| fornecedor_id | UUID | ❌ | — | FK → empresas.id | Empresa emissora (do token, RN-13) |
| hospital_local | VARCHAR(150) | ❌ | — | — | Unidade onde ocorreu a cirurgia |
| paciente | VARCHAR(150) | ❌ | — | — | **Dado sensível** (NFR-4); nunca em logs |
| atendimento_codigo | VARCHAR(50) | ❌ | — | — | Número do atendimento do hospital |
| convenio | VARCHAR(100) | ❌ | — | — | Operadora de saúde |
| data_cirurgia | DATE | ❌ | — | — | ≤ hoje (RN-06) |
| cirurgiao | VARCHAR(150) | ❌ | — | — | |
| tipo_nota | ENUM | ❌ | — | `VENDA_DIRETA \| REMESSA` | |
| numero_nfe | VARCHAR(20) | ❌ | — | UNIQUE (fornecedor_id, numero_nfe) (RN-08) | |
| data_emissao | DATE | ❌ | — | — | ≤ hoje; ≤ vencimento (RN-06) |
| valor_total | DECIMAL(12,2) | ❌ | — | CHECK `> 0` (RN-05) | Dinheiro: nunca float |
| vencimento | DATE | ❌ | — | — | ≥ data_emissao |
| mes_referencia | VARCHAR(7) | ❌ | — | CHECK regex `^\d{4}-(0[1-9]\|1[0-2])$` (RN-07) | Competência |
| status_pagamento | ENUM | ❌ | `PENDENTE` | `PENDENTE \| APROVADA \| PAGA \| REJEITADA` | Máquina de estados RN-01 |
| motivo_rejeicao | VARCHAR(500) | ✅ | NULL | Obrigatório quando REJEITADA (FR-18) | |
| motivo_glosa | VARCHAR(500) | ✅ | NULL | Texto do status EM_ANALISE_GLOSA | |
| analisada_com_glosa | BOOLEAN | ❌ | false | Flag de controle/relatório | Nota analisada com glosa de material |
| valor_glosa | DECIMAL(12,2) | ✅ | NULL | CHECK `> 0 AND <= valor_total`; obrigatório quando `analisada_com_glosa` | Valor descontado da nota |
| created_at / updated_at | TIMESTAMP | ❌ | now()/auto | — | UTC |

### 2.4 `auditoria` (append-only — nunca UPDATE/DELETE)

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| id | UUID | PK |
| usuario_id | UUID FK → usuarios | Quem executou |
| acao | VARCHAR(50) | `STATUS_ALTERADO`, `EMPRESA_CRIADA`, `EMPRESA_INATIVADA`, `NOTA_CRIADA`, `NOTA_EDITADA`, `USUARIO_INATIVADO`, ... |
| entidade | VARCHAR(50) | `NotaFiscal`, `Empresa`, `Usuario` |
| entidade_id | UUID | Registro alvo |
| detalhe | JSONB | Ex.: `{"de":"PENDENTE","para":"APROVADA"}` |
| created_at | TIMESTAMP | UTC |

## 3. Índices e justificativa

| Índice | Suporta |
|--------|---------|
| `empresas.cnpj` UNIQUE | Busca por CNPJ + regra de duplicidade |
| `usuarios.email` UNIQUE | Login e duplicidade |
| `notas_fiscais (fornecedor_id, numero_nfe)` UNIQUE | RN-08 |
| `notas_fiscais (status_pagamento)` | Filtro padrão das listagens e dashboard (NFR-2) |
| `notas_fiscais (mes_referencia)` | Recorte de competência do painel |
| `notas_fiscais (fornecedor_id, status_pagamento)` | Escopo do fornecedor com filtro de status |
| `auditoria (entidade, entidade_id)` | Timeline da nota (FR-17, Fase 2) |

## 4. Integridade e políticas

- **FKs** com `ON DELETE RESTRICT` — combinado com RN-16 (sem delete físico), nenhum registro órfão.
- **Transições de estado** são aplicadas no service (tabela em memória, fonte única) + `updated_at` automático.
- **Retenção:** notas e auditoria ≥ 5 anos (razão fiscal); inativações nunca removem histórico.
- **Migrações:** apenas via `prisma migrate dev/deploy`, arquivos versionados, nunca editados após aplicados (Constituição Art. V.3).
- **Seed de dev:** 1 hospital, 2 fornecedores, 3 usuários, notas em todos os status (T-063).

## 5. Decisões de modelagem (diferenças vs. README)

| Mudança | Motivo |
|---------|--------|
| + tabela `auditoria` | NFR-3 / RN-15 — exigência de trilha financeira |
| + `ativo` em `usuarios` | FR-4 — gestão de acessos |
| + `motivo_rejeicao` | FR-18 (Q1) |
| + UNIQUE `(fornecedor_id, numero_nfe)` | FR-11 / RN-08 |
| `valor_total` DECIMAL(12,2) (não Float) | Constituição Art. I.2 |


## Alterações de Schema (02/12/2026 — `20261202140000_glosa_opcional_classificacao_nota`)

- **`notas_fiscais_glosa_flag_check`:** relaxada para `CHECK ("analisada_com_glosa" = true OR "valor_glosa" IS NULL)`, permitindo marcar `analisada_com_glosa = true` sem informar `valor_glosa`.
- **`ClassificacaoNota` (`REPASSE` | `VENDA`) e coluna `notas_fiscais.classificacao_nota`:** campo opcional (nullable) exibido apenas no cadastro e detalhe da nota fiscal.
- **Auditoria operacional separada:** eventos `NOTA_INSERCAO_REGISTRO` e `NOTA_ATENDIMENTO_CLASSIFICACAO_EDITADA` gravados na tabela `auditoria` para rastrear quem inseriu a nota e quem editou atendimento ou classificação.
