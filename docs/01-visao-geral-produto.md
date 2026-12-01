# 01 — Visão Geral do Produto

> Versão 1.0 · 2026-12-01 · Status: ✅ Aprovado
> Refere-se à Fase 1 (MVP). Expansões futuras listadas em §7.

---

## 1. Contexto e Problema

O hospital **Rede Medical** adquire Órteses, Próteses e Materiais Especiais (OPME) de diversas
empresas fornecedoras. O faturamento dessas cirurgias é complexo:

- Cada cirurgia gera uma nota fiscal emitida pelo **fornecedor**, que pode ser de
  **venda direta** ou **remessa em consignação**.
- Hoje esse controle acontece de forma **descentralizada**: planilhas, e-mails, WhatsApp e
  papéis físicos.
- Consequências: notas extraviadas, pagamentos atrasados ou duplicados, ausência de histórico
  rastreável, disputas comerciais sem base documental e retrabalho manual do setor financeiro.

## 2. Solução Proposta

Uma plataforma web com **dois módulos**:

1. **Admin (hospital):** cadastra fornecedores e usuários, acompanha o painel financeiro e
   conduz o ciclo de aprovação das notas (**Pendente → Aprovada → Paga**, com rejeição registrada).
2. **Fornecedor:** emite suas notas fiscais no sistema (com todos os dados da cirurgia e da NFe)
   e acompanha **apenas** o status das suas próprias notas.

O sistema **não emite NFe** — ele **registra e controla** notas fiscais já emitidas nos portais
fiscais, funcionando como camada de gestão financeira/aprovação.

## 3. Objetivos e Métricas de Sucesso

| # | Objetivo | Métrica |
|---|----------|---------|
| O1 | Centralizar 100% das notas OPME no sistema | Nenhuma nota controlada fora da plataforma após go-live |
| O2 | Ciclo de aprovação rastreável | 100% das mudanças de status com auditoria (quem/quando) |
| O3 | Confidencialidade entre fornecedores | 0 acessos cross-empresa em testes de permissão |
| O4 | Visibilidade financeira | Tempo para responder "quanto temos a pagar?" < 1 minuto |

## 4. Personas

### 🧑‍💼 Ana — Analista Financeira do Hospital (ADMIN)
- **Contexto:** recebe notas de vários fornecedores, precisa aprovar e programar pagamentos.
- **Necessidades:** ver tudo em um painel, filtrar por mês/status/fornecedor, aprovar ou rejeitar
  com justificativa, saber exatamente quanto está "a pagar" e o que já foi pago.
- **Dor hoje:** soma manual de planilhas; medo de pagar nota duplicada ou que o fornecedor nem
  deveria ter emitido.

### 🧑‍🔧 Carlos — Representante Comercial do Fornecedor (FORNECEDOR)
- **Contexto:** emite dezenas de notas por mês para cirurgias em diferentes hospitais.
- **Necessidades:** registrar a nota rapidamente (dados da cirurgia + NFe + valores), acompanhar
  quando será paga, corrigir notas rejeitadas.
- **Dor hoje:** não sabe em que pé está o pagamento; descobre atraso cobrando por telefone.

### 🧑‍💻 Marcos — Analista de TI do Hospital (stakeholder secundário)
- **Necessidades:** cadastrar/desativar acessos, implantar com baixa fricção (Docker), garantir
  que dados de pacientes estejam protegidos (LGPD).

## 5. Escopo Macro

**Dentro (Fase 1):** autenticação com perfis · gestão de empresas (ativar/inativar) · gestão de
usuários · emissão de notas pelo fornecedor · listagem com filtros e escopo por empresa ·
aprovação/pagamento/rejeição pelo admin · painel financeiro · auditoria de transições.

**Fora (Fase 1):** anexos XML/PDF · notificações por e-mail · itens detalhados da nota ·
integração com ERP · emissão real de NFe · exportações PDF/Excel · 2FA.
*(Ver §7 e spec §1.2.)*

## 6. Glossário

| Termo | Significado |
|-------|-------------|
| **OPME** | Órteses, Próteses e Materiais Especiais — dispositivos médicos de alto custo. |
| **NFe / NF-e** | Nota Fiscal Eletrônica — documento fiscal emitido pelo fornecedor (o sistema só registra número/valor/data). |
| **Venda direta** | Fornecedor vende e fatura diretamente ao hospital. |
| **Remessa em consignação** | Material depositado no hospital; faturamento ocorre após o consumo em cirurgia. |
| **Convênio** | Operadora de saúde (plano) que remunera o hospital pelo atendimento. |
| **Atendimento** | Número interno do hospital que identifica a internação/cirurgia do paciente. |
| **Mês de referência** | Competência financeira da nota, formato `AAAA-MM` (base para o painel). |
| **A pagar** | Soma das notas PENDENTE + APROVADA (comprometido, ainda não pago). |
| **Empresa inativa** | Fornecedor desativado pelo hospital: não loga e não emite novas notas; histórico permanece. |

## 7. Expansões Futuras (backlog de produto)

| # | Expansão | Gatilho para priorizar |
|---|----------|------------------------|
| E1 | Upload XML/PDF da NFe | Fornecedores anexarem comprovativo; auditoria fiscal |
| E2 | Itens da nota (lista de OPME por nota) | Controle por material/lote |
| E3 | Notificações por e-mail (status) | Reduzir cobranças telefônicas |
| E4 | Exportações (Excel/PDF) | Fechamento contábil |
| E5 | Múltiplos hospitais/unidades (entidade Hospital separada) | Rede crescer |
| E6 | 2FA e SSO | Política de segurança corporativa |
| E7 | Painel do fornecedor (visão própria: a receber) | Demanda dos fornecedores |

## 8. Premissas e Restrições

- **Premissas:** cada fornecedor possui no mínimo 1 usuário cadastrado pelo ADMIN; notas são
  digitadas manualmente na Fase 1; hospital é único no cadastro inicial.
- **Restrições:** dados de paciente = dado pessoal sensível (LGPD) → restrições de acesso e log;
  valores monetários exigem precisão decimal exata; throughput inicial baixo (dezenas de
  notas/dia) — simplicidade acima de otimizações prematuras.
