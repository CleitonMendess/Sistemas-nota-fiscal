# Especificação Funcional — 001: Gestão de Notas Fiscais OPME

> **Status:** ✅ Aprovada para desenvolvimento (dados **sintéticos** apenas)
> **Fonte normativa (SPEC):** [`.specs/001-gestao-notas-opme/SPEC.md`](../../.specs/001-gestao-notas-opme/SPEC.md)
>
> Este arquivo é um **índice derivado**. Em caso de divergência, o SPEC normativo vence.

## 1. Visão Geral

Plataforma web para controle, aprovação e acompanhamento financeiro de Notas Fiscais OPME (Rede Medical), conectando o hospital (ADMIN) e os fornecedores (FORNECEDOR) em um fluxo de faturamento rastreável. O sistema **registra** notas já emitidas; não emite NFe.

## 2. Decisões do pacote aprovado

| # | Decisão |
|---|---------|
| P-01 | ADMIN **não** cria notas (FR-20). |
| P-02 | Reenvio de nota REJEITADA é **atômico** via `POST /notas/:id/reenvio` (corpo completo + `If-Match` + `Idempotency-Key`). |
| P-03 | Timeline e "idade da nota" ficam para a **Fase 2** (FR-17). |
| P-04 | API em `/api/v1`; JSON/JWT em `camelCase`; erros com `code/message/fields`. |
| P-05 | Transações, `versao`/`If-Match` e `Idempotency-Key` são requisitos do núcleo financeiro. |
| P-06 | Unicidade da NFe por `(fornecedor, serie_nfe, numero_nfe)`. |
| P-07 | `data_pagamento` obrigatória ao marcar PAGA. |
| P-08 | Listagem com `paciente` mascarado; detalhe autorizado com valor real. |
| P-09 | Access token 15 min + refresh rotativo (HttpOnly) de 8h absolutas. |
| P-10 | `paciente` e `atendimento_codigo` criptografados em repouso (AES-256-GCM). |
| P-11 | `GATE-LGPD-01` aberto: sem dado real e sem go-live até validação do DPO/jurídico. |

## 3. Referência de conteúdo

| Assunto | Onde |
|---------|------|
| Contexto, modelos, contratos, invariantes, LGPD, edge cases, matriz de aceite | `.specs/001-gestao-notas-opme/SPEC.md` |
| Requisitos funcionais (FR-1…FR-20), RN-01…RN-16 e NFR-1…NFR-10 | `docs/02-levantamento-requisitos.md` |
| Planos técnicos e tarefas de execução (DAG) | `.specs/001-gestao-notas-opme/dag.json` e `plan.md` |

## 4. Máquina de estados da nota

Fonte única na seção 3 e na tabela de transições do SPEC normativo.

## 5. Histórias de Usuário

US-01…US-07 mantidas nas docs (`docs/02`, `docs/07`) e cobertas pelos critérios `AC-01…AC-42` do SPEC.

## 6. Perguntas Abertas (resolvidas)

| # | Pergunta | Resolução |
|---|----------|-----------|
| Q1 | FORNECEDOR vê o motivo da rejeição? | Sim — motivo obrigatório (FR-18), limpo no reenvio e preservado na auditoria. |
| Q2 | Múltiplos itens por nota? | Não na Fase 1; Fase 2. |
| Q3 | ADMIN emite em nome de fornecedor? | Não na Fase 1 (FR-20). |
| Q4 | Reenvio edita a mesma ou cria nova? | Edita a mesma nota, atomicamente (P-02). |
| Q5 | SLA de aprovação/idade da nota? | Fase 2. |
| Q6 | 2FA? | Fase 2. |