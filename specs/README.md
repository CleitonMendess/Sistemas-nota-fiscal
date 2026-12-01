# 🧭 SDD — Spec-Driven Development

> **Regra do projeto:** documentação primeiro, código depois. Nada entra em desenvolvimento sem
> especificação, plano e tarefa associada.

## Fluxo do processo

```
constitution.md ──► 001/spec.md ──► 001/plan.md ──► 001/tasks.md ──► implementação
 (princípios)        (o quê +          (como)          (ordem de       (marcar T-xxx
                     critérios)                          execução)       com FR/US citados)
```

- Toda mudança de escopo **refaz o caminho**: requisito (docs/02) → spec → plan → task → código.
- Perguntas abertas (`Q-`) são resolvidas com o negócio antes do desenvolvimento; respostas por
  padrão já estão aplicadas e marcadas.
- Concluída uma tarefa, ela é marcada em `tasks.md` citando os FR/US que atende.

## Arquivos

| Arquivo | Conteúdo | Status |
|---------|----------|--------|
| `constitution.md` | 6 princípios obrigatórios (integridade financeira, segurança, LGPD, YAGNI, testes, dados como contrato) | ✅ Ratificada |
| `001-gestao-notas-opme/spec.md` | Visão, atores, matriz de permissões, FR, máquina de estados, US-01…US-07 com critérios de aceite, NFR, perguntas abertas | ✅ Aprovada |
| `001-gestao-notas-opme/plan.md` | Stack, arquitetura, schema Prisma, contrato da API, módulos, frontend, testes, riscos técnicos | ✅ Aprovado |
| `001-gestao-notas-opme/tasks.md` | T-001…T-065 em 7 fases com dependências | ⬜ Pronto para execução |

## Documentação complementar (docs/)

Requisitos detalhados, UX, modelo de dados, contrato de API, segurança/LGPD, plano de testes,
riscos/roadmap e ADRs: ver [`docs/README.md`](../docs/README.md).

## Critério de "pronto" da Fase 1

A Definition of Done está em [`001-gestao-notas-opme/spec.md` §8](001-gestao-notas-opme/spec.md):
todas as US com testes, matriz de permissões coberta, máquina de estados bloqueada por testes,
migração sobe do zero e README atualizado.
