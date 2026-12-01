# 📚 Documentação — Sistema de Gestão de Notas Fiscais OPME (Rede Medical)

> **Regra de ouro:** documentação primeiro, código depois. Nenhuma funcionalidade entra em
> desenvolvimento sem estar coberta por um requisito (FR/RN) e uma tarefa (T-xxx).

---

## Como navegar (ordem de leitura)

| # | Documento | O que contém | Para quem | Status |
|---|-----------|--------------|-----------|--------|
| 01 | [Visão Geral do Produto](01-visao-geral-produto.md) | Problema, solução, personas, escopo, glossário | Todos | ✅ Aprovado |
| 02 | [Levantamento de Requisitos](02-levantamento-requisitos.md) | Requisitos funcionais (FR), regras de negócio (RN), não funcionais (NFR), rastreabilidade | Produto + Dev | ✅ Aprovado |
| 03 | [Fluxos e UX](03-fluxos-e-ux.md) | Fluxos de uso, wireframes, navegação, componentes | Dev + Design | ✅ Aprovado |
| 04 | [Modelo de Dados](04-modelo-dados.md) | MER, dicionário de dados, índices, integridade | Dev | ✅ Aprovado |
| 05 | [Contrato da API](05-contrato-api.md) | Endpoints, payloads, erros, versionamento | Dev | ✅ Aprovado |
| 06 | [Segurança e LGPD](06-seguranca-lgpd.md) | Autenticação, autorização, ameaças, LGPD | Dev + Segurança | ✅ Aprovado |
| 07 | [Plano de Testes](07-plano-testes.md) | Casos de teste (CT), cobertura, CI | QA + Dev | ✅ Aprovado |
| 08 | [Riscos e Roadmap](08-riscos-roadmap.md) | Matriz de riscos, marcos de entrega, métricas | Gestão | ✅ Aprovado |
| 09 | [Decisões Arquiteturais (ADRs)](09-adrs.md) | Registro das decisões técnicas e por quê | Dev | ✅ Aprovado |

## Documentação SDD (specs/)

O processo de **Spec-Driven Development** vive em `specs/`:

| Arquivo | Papel |
|---------|-------|
| [`specs/constitution.md`](../specs/constitution.md) | Princípios obrigatórios que governam tudo |
| [`specs/001-gestao-notas-opme/spec.md`](../specs/001-gestao-notas-opme/spec.md) | Especificação funcional da Fase 1 (histórias + critérios de aceite) |
| [`specs/001-gestao-notas-opme/plan.md`](../specs/001-gestao-notas-opme/plan.md) | Plano técnico (stack, arquitetura, schema, contrato) |
| [`specs/001-gestao-notas-opme/tasks.md`](../specs/001-gestao-notas-opme/tasks.md) | Backlog de tarefas em fases (T-xxx) |

## Convenções de identificadores

| Prefixo | Significado | Onde nasce |
|---------|-------------|------------|
| `FR-` | Requisito funcional | doc 02 e spec |
| `RN-` | Regra de negócio | doc 02 |
| `NFR-` | Requisito não funcional | doc 02 e spec |
| `US-` | História de usuário (com critérios de aceite) | spec |
| `CT-` | Caso de teste | doc 07 |
| `T-` | Tarefa de implementação | specs/tasks.md |
| `ADR-` | Decisão arquitetural | doc 09 |
| `Q-` | Pergunta aberta ao negócio | spec §7 |

## Fluxo de mudança (change control)

```
Nova necessidade → atualiza doc 02 (requisito) → atualiza spec (US/critério)
                → atualiza plan (se técnico)    → adiciona task (T-xxx)
                → só então: código
```

Toda alteração de escopo passa por esse caminho. O `README.md` da raiz continua sendo apenas o guia rápido de execução.
