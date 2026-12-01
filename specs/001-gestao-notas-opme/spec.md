# Especificação Funcional — 001: Gestão de Notas Fiscais OPME

> **Status:** Draft → Review · **Feature:** 001 · **Base:** `README.md` da raiz
> **Princípios aplicáveis:** `specs/constitution.md`

---

## 1. Visão Geral

Plataforma web para controle, aprovação e acompanhamento financeiro de Notas Fiscais de
Órteses, Próteses e Materiais Especiais (OPME), conectando a administração hospitalar
(**Rede Medical**) e as empresas fornecedoras em um fluxo de faturamento transparente.

### 1.1 Objetivos

| # | Objetivo | Métrica de sucesso |
|---|----------|--------------------|
| O1 | Centralizar o registro de notas OPME em um único sistema | 100% das notas fora de planilhas/e-mails |
| O2 | Aprovação financeira com trilha de status rastreável | Toda nota mudou de status via sistema, com auditoria |
| O3 | Cada fornecedor vê apenas o seu faturamento | Zero acessos entre empresas em teste de permissão |
| O4 | Painel financeiro com posição atual (a pagar / pago / pendente) | Painel reflete o banco em tempo real |

### 1.2 Fora do escopo (Fase 1)

- Upload/anexo de XML e PDF da NFe *(expansão futura — previsto para Fase 2)*
- Notificações por e-mail (aprovada, paga, rejeitada)
- Integração com ERPs/contabilidade
- Emissão real de NFe (o sistema **registra** notas já emitidas, não as emite)
- Módulo de geração de relatórios em PDF/Excel

---

## 2. Atores e Permissões

| Ator | Descrição | Escopo de dados |
|------|-----------|-----------------|
| **ADMIN** | Equipe interna do hospital (Rede Medical) | Todas as empresas, usuários e notas |
| **FORNECEDOR** | Representante de uma empresa fornecedora | Apenas dados e notas da própria `empresa_id` |

### 2.1 Matriz de permissões

| Ação | ADMIN | FORNECEDOR |
|------|:-----:|:----------:|
| Login | ✅ | ✅ |
| Cadastrar/editar empresas | ✅ | ❌ |
| Ativar/inativar empresa | ✅ | ❌ |
| Cadastrar usuários | ✅ | ❌ |
| Criar nota fiscal | ✅ *(se necessário em campo)* | ✅ |
| Listar notas | Todas | Somente as da sua empresa |
| Ver detalhe de nota | Todas | Somente da sua empresa |
| Aprovar / Pagar / Rejeitar nota | ✅ | ❌ |
| Editar nota | ✅ | ✅ enquanto status = PENDENTE |
| Ver painel financeiro | Visão global | ❌ (visão da própria empresa — Fase 2) |

---

## 3. Requisitos Funcionais

### 3.1 Autenticação e Usuários

- **FR-1** — O sistema autentica o usuário por e-mail + senha e retorna token JWT contendo `perfil` e `empresa_id`.
- **FR-2** — Senhas armazenadas apenas como hash (bcrypt, cost ≥ 10).
- **FR-3** — ADMIN cadastra usuários informando: nome, e-mail (único), perfil (ADMIN/FORNECEDOR) e empresa vinculada. Senha inicial é enviada/definida no cadastro.
- **FR-4** — ADMIN ativa/inativa usuários. Usuário inativo recebe 401 no login.
- **FR-5** — A sessão expira em 8h; rotas protegidas rejeitam token ausente/expirado com 401.

### 3.2 Empresas

- **FR-6** — ADMIN cadastra empresa com `razao_social`, `cnpj` (14 dígitos, único, validado por dígito verificador) e `tipo` (HOSPITAL | FORNECEDOR).
- **FR-7** — ADMIN lista empresas com filtro por tipo e status, com paginação.
- **FR-8** — ADMIN ativa/inativa empresa. Empresa inativa: seus usuários não logam (401) e novas notas são bloqueadas (422).
- **FR-9** — CNPJ é normalizado (somente dígitos) antes de gravar e comparar.

### 3.3 Notas Fiscais

- **FR-10** — FORNECEDOR cria nota informando: hospital local, paciente, código de atendimento, convênio, data da cirurgia, cirurgião, tipo da nota (VENDA_DIRETA | REMESSA), número da NFe, data de emissão, valor total, vencimento e mês de referência.
- **FR-11** — Regras de validação da nota:
  - `valor_total` > 0 (Decimal 12,2);
  - `data_emissao` ≤ hoje; `data_cirurgia` ≤ hoje;
  - `vencimento` ≥ `data_emissao`;
  - `mes_referencia` no formato `AAAA-MM`;
  - `numero_nfe` único por fornecedor (cada NFe só entra uma vez).
- **FR-12** — Toda nota nasce com `status_pagamento = PENDENTE`.
- **FR-13** — Listagem de notas com filtros: status, mês de referência, fornecedor (só p/ ADMIN), tipo de nota; ordenação por `vencimento` ou `data_emissao`; paginação padrão de 20 itens.
- **FR-14** — Nota pode ser editada apenas enquanto `PENDENTE`; após APROVADA/PAGA é somente leitura.
- **FR-15** — Mudança de status é exclusiva do ADMIN e segue a máquina de estados da seção 4. Toda transição grava: usuário, timestamp, status anterior e novo.

### 3.4 Painel Financeiro (ADMIN)

- **FR-16** — Painel exibe, agregado em R$:
  - **A pagar** = soma de `valor_total` com status PENDENTE + APROVADA;
  - **Pago** = soma com status PAGA;
  - **Contagem de notas** por status;
  - Recorte por `mes_referencia` (padrão: mês corrente).

---

## 4. Máquina de Estados da Nota

```mermaid
stateDiagram-v2
    [*] --> PENDENTE : fornecedor cria nota
    PENDENTE --> APROVADA : admin aprova
    PENDENTE --> REJEITADA : admin rejeita
    APROVADA --> PAGA : admin registra pagamento
    REJEITADA --> PENDENTE : fornecedor corrige e reenvia
    PAGA --> [*]
```

| Transição | Quem pode | Condição |
|-----------|-----------|----------|
| PENDENTE → APROVADA | ADMIN | Sempre |
| PENDENTE → REJEITADA | ADMIN | Sempre |
| APROVADA → PAGA | ADMIN | Sempre |
| REJEITADA → PENDENTE | FORNECEDOR (dono) ou ADMIN | Nota editada antes do reenvio |
| PAGA → qualquer | — | **Proibida** (imutável) |

---

## 5. Histórias de Usuário com Critérios de Aceitação

### US-01 — Login
> Como usuário (ADMIN ou FORNECEDOR), quero autenticar com e-mail e senha para acessar o sistema com meu perfil.

**Cenários (Given/When/Then):**
- **Dado** usuário ativo com credenciais válidas, **quando** submete o login, **então** recebe JWT e é direcionado à tela do seu perfil.
- **Dado** senha incorreta, **quando** submete, **então** vê erro genérico "Credenciais inválidas" (sem revelar qual campo falhou) — HTTP 401.
- **Dado** usuário inativo, **quando** submete, **então** recebe "Usuário inativo. Contate o administrador." — HTTP 401.

### US-02 — Cadastro de empresa (ADMIN)
> Como ADMIN, quero cadastrar fornecedores (Razão Social + CNPJ) para que possam emitir notas.

- **Dado** CNPJ válido e não cadastrado, **quando** salvo, **então** a empresa aparece na listagem como **ativa**.
- **Dado** CNPJ já existente, **quando** salvo, **então** vejo "CNPJ já cadastrado." — HTTP 409.
- **Dado** CNPJ com dígito verificador inválido, **quando** salvo, **então** vejo erro de validação inline — HTTP 422.

### US-03 — Emissão de nota (FORNECEDOR)
> Como FORNECEDOR, quero registrar uma nota fiscal (venda direta ou consignação) para iniciar o ciclo de faturamento.

- **Dado** todos os campos válidos, **quando** envio o formulário, **então** a nota é criada como **PENDENTE** e aparece no meu histórico.
- **Dado** `valor_total = 0`, **quando** envio, **então** erro de validação inline — HTTP 422.
- **Dado** minha empresa foi inativada, **quando** tento emitir, **então** recebo HTTP 422 com "Empresa inativa não pode emitir notas."
- **Dado** que sou FORNECEDOR, **quando** o formulário é aberto, **então** minha empresa já vem preenchida e é imutável no payload (server-side usa `empresa_id` do token, nunca do corpo).

### US-04 — Aprovação e pagamento (ADMIN)
> Como ADMIN, quero aprovar e depois registrar o pagamento das notas para manter o financeiro atualizado.

- **Dado** nota PENDENTE, **quando** clico "Aprovar", **então** status vira APROVADA com registro de auditoria (usuário + data/hora).
- **Dado** nota APROVADA, **quando** clico "Marcar como paga", **então** status vira PAGA e a nota sai do bloco "A pagar" do painel.
- **Dado** nota PAGA, **quando** tento alterar status, **então** recebo HTTP 409 "Nota paga é imutável."
- **Dado** que sou FORNECEDOR, **quando** chamo o endpoint de status, **então** recebo HTTP 403.

### US-05 — Histórico isolado (FORNECEDOR)
> Como FORNECEDOR, quero ver apenas as notas da minha empresa para garantir confidencialidade comercial.

- **Dado** que sou FORNECEDOR da empresa A, **quando** listo notas, **então** recebo somente notas de A — mesmo que tente forçar `?fornecedor_id=B` (o filtro é ignorado e imposto pelo token).
- **Dado** que sou FORNECEDOR, **quando** solicito o detalhe de uma nota de outra empresa, **então** recebo HTTP 404 (não 403, para não revelar existência).

### US-06 — Painel financeiro (ADMIN)
> Como ADMIN, quero um painel com contas a pagar, valores pagos e pendências para acompanhar o fluxo de caixa.

- **Dado** notas em todos os status, **quando** abro o painel, **então** vejo: A pagar (PENDENTE+APROVADA), Pago (PAGA) e contagem por status do mês corrente.
- **Dado** que seleciono outro `mes_referencia`, **quando** o painel atualiza, **então** os valores refletem o recorte escolhido.

### US-07 — Gestão de usuários (ADMIN)
> Como ADMIN, quero cadastrar e inativar acessos da equipe e dos representantes das fornecedoras.

- **Dado** e-mail já cadastrado, **quando** salvo, **então** erro "E-mail já em uso." — HTTP 409.
- **Dado** usuário inativado com sessão ativa, **quando** ele usa o token antigo, **então** a sessão é rejeitada na próxima requisição (validação de `ativo` a cada request).

---

## 6. Requisitos Não Funcionais

| ID | Requisito |
|----|-----------|
| NFR-1 | **Segurança:** JWT (exp 8h), bcrypt, RBAC no backend em 100% das rotas protegidas. |
| NFR-2 | **Performance:** listagens paginadas respondem < 500 ms com 10 mil notas; índices por `status_pagamento`, `mes_referencia`, `fornecedor_id`. |
| NFR-3 | **Auditoria:** toda transição de status e todo cadastro/edição gravam usuário e timestamp (`updated_at`, tabela `Auditoria` — ver plan.md). |
| NFR-4 | **LGPD:** dado `paciente` visível apenas a usuários autenticados; sem dados de paciente em logs. |
| NFR-5 | **Usabilidade:** interface responsiva (desktop-first), feedback de erro inline em todos os formulários. |
| NFR-6 | **Disponibilidade de dados:** nenhum hard delete de notas ou empresas; inativação lógica. |

---

## 7. Perguntas Abertas (resolvidas antes do plan final)

> Marcar cada item `[NEEDS CLARIFICATION]` → resolvido com o dono do produto.

| # | Pergunta | Sugestão padrão (se não houver resposta) |
|---|----------|------------------------------------------|
| Q1 | FORNECEDOR pode visualizar o motivo da rejeição? | Sim — adicionar campo `motivo_rejeicao` (texto) preenchido pelo ADMIN. |
| Q2 | Uma nota pode ter múltiplos itens (itens OPME)? | Fase 1: apenas valor total. Itens ficam para Fase 2. |
| Q3 | ADMIN também emite notas em nome de fornecedor? | Não na Fase 1 (evita ambiguidade de responsabilidade). |
| Q4 | Regra para reenvio de nota REJEITADA: edita a mesma ou cria nova? | Edita a mesma nota e a transição volta a PENDENTE (ver seção 4). |
| Q5 | Existe prazo limite para aprovação? (SLA) | Não na Fase 1; exibir idade da nota no painel como sinalização. |
| Q6 | Autenticação de 2 fatores? | Fora do escopo da Fase 1. |

---

## 8. Critérios de Pronto (Definition of Done — Fase 1)

- [ ] Todas as histórias US-01…US-07 passam nos cenários de aceitação testados de forma automatizada.
- [ ] Matriz de permissões (seção 2.1) coberta por testes de API (200/403/404 corretos).
- [ ] Máquina de estados implementada com bloqueio de transições inválidas (409).
- [ ] `npx prisma migrate dev` sobe o banco do zero em máquina limpa.
- [ ] README atualizado com instruções reais de execução (as atuais são estruturais).
