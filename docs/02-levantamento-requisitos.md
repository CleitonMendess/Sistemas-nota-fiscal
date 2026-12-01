# 02 — Levantamento de Requisitos

> Versão 1.0 · 2026-12-01 · Status: ✅ Aprovado
> **Fontes:** README do projeto, protótipos da Rede Medical, entrevistas com financeiro (persona Ana)
> e representantes de fornecedores (persona Carlos). Metodologia: entrevistas semiestruturadas +
> análise de artefatos + priorização **MoSCoW**.
>
> Este documento é a **fonte completa de requisitos**. A [spec SDD](../specs/001-gestao-notas-opme/spec.md)
> transforma os FR em histórias com critérios de aceite; as tarefas em [`specs/tasks.md`](../specs/001-gestao-notas-opme/tasks.md) implementam cada um.

---

## 1. Requisitos Funcionais (FR)

Prioridade: **M** = Must (Fase 1) · **S** = Should (Fase 2) · **C** = Could (backlog)

### Autenticação e Usuários

| ID | Requisito | Prior. | Fase |
|----|-----------|:------:|:----:|
| FR-1 | O sistema autentica por e-mail + senha e emite JWT contendo `perfil` e `empresa_id`. | M | 1 |
| FR-2 | Senhas armazenadas apenas como hash (bcrypt, cost ≥ 10). | M | 1 |
| FR-3 | ADMIN cadastra usuários: nome, e-mail (único), perfil (ADMIN/FORNECEDOR), empresa vinculada, senha inicial. | M | 1 |
| FR-4 | ADMIN ativa/inativa usuários; inativo recebe 401 no login e nas próximas requisições. | M | 1 |
| FR-5 | Sessão (JWT) expira em 8h; rotas protegidas rejeitam token ausente/expirado com 401. | M | 1 |

### Empresas

| ID | Requisito | Prior. | Fase |
|----|-----------|:------:|:----:|
| FR-6 | ADMIN cadastra empresa: razão social, CNPJ (14 dígitos, único, com dígito verificador validado), tipo (HOSPITAL/FORNECEDOR). | M | 1 |
| FR-7 | ADMIN lista empresas com filtros por tipo/status e paginação. | M | 1 |
| FR-8 | ADMIN ativa/inativa empresa; inativa: usuários não logam (401) e novas notas são bloqueadas (422). Histórico permanece acessível. | M | 1 |
| FR-9 | CNPJ normalizado (apenas dígitos) antes de gravar e comparar. | M | 1 |

### Notas Fiscais

| ID | Requisito | Prior. | Fase |
|----|-----------|:------:|:----:|
| FR-10 | FORNECEDOR cria nota com: hospital local, paciente, código de atendimento, convênio, data da cirurgia, cirurgião, tipo (VENDA_DIRETA/REMESSA), nº NFe, data de emissão, valor total, vencimento, mês de referência. | M | 1 |
| FR-11 | Validações da nota: `valor_total` > 0 · `data_emissao` ≤ hoje · `data_cirurgia` ≤ hoje · `vencimento` ≥ `data_emissao` · `mes_referencia` = `AAAA-MM` · nº NFe único por fornecedor. | M | 1 |
| FR-12 | Toda nota nasce com status `PENDENTE`. | M | 1 |
| FR-13 | Listagem com filtros (status, mês, fornecedor [só admin], tipo), ordenação (vencimento/emissão) e paginação (20/pg). | M | 1 |
| FR-14 | Nota editável somente enquanto PENDENTE; após APROVADA/PAGA é somente leitura. | M | 1 |
| FR-15 | Mudança de status exclusiva do ADMIN, valida a máquina de estados (RN-01) e grava auditoria (usuário, data/hora, de → para). | M | 1 |
| FR-16 | Painel financeiro (ADMIN): **A pagar** (PENDENTE+APROVADA), **Pago** (PAGA), contagem por status, recorte por `mes_referencia` (padrão: corrente). | M | 1 |
| FR-17 | ADMIN consulta o log de auditoria (lista de eventos por nota). | S | 2 |

### Cross-cutting

| ID | Requisito | Prior. | Fase |
|----|-----------|:------:|:----:|
| FR-18 | Rejeição de nota exige `motivo` (texto), exibido ao fornecedor (resposta à Q1 da spec). | M | 1 |
| FR-19 | Fornecedor reenvia nota REJEITADA após correção → status volta a PENDENTE (resposta à Q4). | M | 1 |
| FR-20 | Criação de nota é exclusiva do FORNECEDOR; ADMIN não emite em nome de terceiros na Fase 1 (resposta à Q3). | M | 1 |

---

## 2. Regras de Negócio (RN)

| ID | Regra |
|----|-------|
| RN-01 | **Máquina de estados da nota:** PENDENTE→APROVADA e PENDENTE→REJEITADA (ADMIN); APROVADA→PAGA (ADMIN); REJEITADA→PENDENTE (dono ou ADMIN). Qualquer outra transição é inválida → HTTP 409. |
| RN-02 | Nota **PAGA é imutável**: sem edição e sem mudança de status, para sempre. |
| RN-03 | Edição da nota (dados) permitida somente com status PENDENTE. |
| RN-04 | Nota criada sai sempre como PENDENTE, independentemente do payload. |
| RN-05 | Valores monetários: `Decimal(12,2)` no banco; transportados como **string** no JSON (ADR-005). |
| RN-06 | Datas: emissão e cirurgia não podem ser futuras; vencimento ≥ emissão. |
| RN-07 | `mes_referencia` obrigatório no formato `AAAA-MM` (validado por regex). |
| RN-08 | `(fornecedor_id, numero_nfe)` é único — mesmo NFe não entra duas vezes para o mesmo fornecedor. |
| RN-09 | CNPJ validado (dígitos verificadores), único e normalizado para 14 dígitos. |
| RN-10 | E-mail de usuário é único globalmente. |
| RN-11 | Empresa inativa: bloqueia login de seus usuários e criação de novas notas; notas existentes continuam visíveis para o hospital. |
| RN-12 | Usuário inativo: credenciais rejeitadas e sessões existentes invalidadas na próxima requisição (revalidação de `ativo` por request). |
| RN-13 | **Escopo de dados pelo token:** FORNECEDOR só acessa dados da própria `empresa_id`; filtros da query não podem ampliar o escopo. |
| RN-14 | Detalhe/edição de recurso de terceiro por FORNECEDOR retorna **404** (não 403) para não revelar existência. |
| RN-15 | Toda transição de status e todo cadastro/edição geram registro de auditoria (append-only). |
| RN-16 | Nenhum delete físico de notas, empresas ou usuários — apenas inativação (soft). |

---

## 3. Requisitos Não Funcionais (NFR)

| ID | Categoria | Requisito |
|----|-----------|-----------|
| NFR-1 | Segurança | JWT (exp 8h) + bcrypt + RBAC verificado no backend em 100% das rotas protegidas; rate limit no login (5 tentativas/min por IP+e-mail). |
| NFR-2 | Performance | Listagens paginadas < 500 ms com 10 mil notas; índices por `status_pagamento`, `mes_referencia`, `(fornecedor_id, status_pagamento)`. |
| NFR-3 | Auditoria | Trilha completa de mudanças de status e cadastros (tabela `auditoria`, append-only). |
| NFR-4 | LGPD | `paciente` (dado sensível de saúde) visível apenas a autenticados com permissão; proibido em logs. |
| NFR-5 | Usabilidade | Responsivo (desktop-first), erros inline em formulários, feedback de toda ação. |
| NFR-6 | Integridade | Sem hard delete; Decimal para dinheiro; enums fechados. |
| NFR-7 | Manutenibilidade | TypeScript strict; migrations versionadas; lint obrigatório no CI. |
| NFR-8 | Confiabilidade | Backup diário do banco em produção; restore testado antes do go-live. |
| NFR-9 | Observabilidade | Logs estruturados (JSON) sem dados sensíveis + `GET /health`. |
| NFR-10 | Compatibilidade | Navegadores evergreen (Chrome, Edge, Firefox — 2 últimas versões). |

---

## 4. Matriz de Rastreabilidade

| FR | US (spec) | Tarefas (specs/tasks.md) | Módulo API |
|----|-----------|--------------------------|------------|
| FR-1, FR-2 | US-01 | T-012, T-014 | Auth |
| FR-3, FR-4 | US-07 | T-023, T-024 | Usuarios |
| FR-5 | US-01, US-07 | T-013 | Auth (Guards) |
| FR-6, FR-7, FR-9 | US-02 | T-011, T-020, T-024 | Empresas |
| FR-8 | US-03 | T-021, T-022 | Empresas |
| FR-10, FR-11, FR-12 | US-03 | T-030 | Notas |
| FR-13 | US-05 | T-033, T-034 | Notas |
| FR-14 | — | T-035 | Notas |
| FR-15, FR-18, FR-19 | US-04 | T-031, T-032, T-036 | Notas |
| FR-20 | US-03 | T-030 | Notas |
| FR-16 | US-06 | T-040, T-041 | Dashboard |
| FR-17 | — | backlog (Fase 2) | Auditoria |
| RN-13, RN-14 | US-05 | T-033, T-034, T-037 | Notas (services) |
| RN-15 | US-04 | T-021, T-031 | Auditoria |

---

## 5. Requisitos adiados para Fase 2+ (MoSCoW: S/C)

| Origem | Requisito futuro |
|--------|------------------|
| README | Upload XML/PDF da NFe (E1) |
| Q2 | Itens detalhados da nota (E2) |
| Q5 | SLA de aprovação + sinalização de notas envelhecidas |
| Q6 | Autenticação em dois fatores (E6) |
| E3 | Notificações por e-mail em mudanças de status |
| E4 | Exportações Excel/PDF |
| E7 | Painel do fornecedor ("a receber") |

## 6. Perguntas abertas heradas da spec

Ver [spec §7](../specs/001-gestao-notas-opme/spec.md). Estado atual: Q1, Q3 e Q4 **resolvidas por
padrão** e incorporadas como FR-18/FR-20/FR-19. Q2, Q5 e Q6 adiadas para Fase 2. Qualquer resposta
do negócio que contradiga um padrão adotado deve gerar atualização **deste doc + spec + tasks**
 antes do código.
