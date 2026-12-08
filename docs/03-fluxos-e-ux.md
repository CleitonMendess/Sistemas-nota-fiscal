# 03 — Fluxos de Uso e UX

> Versão 2.0 · 2026-12-08 · Status: ✅ Atualizado conforme `apps/web/src/app/` e `.specs/003-sistema-notas-opme-completo/SPEC.md`

---

## 1. Mapa de Navegação por Perfil

```text
PÚBLICO
└── /login ──► (JWT + Cookie rt)
                │
        ┌───────┴────────────┐
        ▼ ADMIN / GESTOR     ▼ FORNECEDOR
   /dashboard            /notas         (listagem própria)
   /notas                /notas/nova    (emissão / PDF DANFE)
   /notas/nova           /notas/[id]    (detalhe / reenvio / obs)
   /notas/[id]           /perfil        (dados da conta)
   /empresas
   /usuarios
   /perfil
```

- **Notificações no `AppShell`:** Sino de notificações com polling/atualização de não lidas (`GET /notificacoes/nao-lidas`) e deep-link direto para `/notas/[id]`.
- **Preferências de Tabela (`ADMIN`):** Ordem e visibilidade de colunas, ordenação padrão e avatar persistidos via `PATCH /auth/preferencias`.

---

## 2. Fluxos Principais e Diagramas

Os diagramas detalhados de sequência e máquina de estados encontram-se em [`docs/10-arquitetura-e-diagramas.md`](./10-arquitetura-e-diagramas.md):
- **Ciclo de vida da nota & Máquina de estados:** `PENDENTE -> APRAZADA / EM_ANALISE_GLOSA / REJEITADA -> PAGA` (imutável), com reenvio atômico de `REJEITADA -> PENDENTE` e conferência final exclusiva do Gestor OPME (`isGestor = true`).
- **Importação de DANFE PDF:** Upload no frontend (`POST /notas/importar-pdf`) preenche automaticamente chave de acesso, série, número, data de emissão e valor total.
- **Glosa de Material & Relatórios:** `ADMIN` informa `analisadaComGlosa` e `valorGlosa` no detalhe da nota; o gerador de relatórios (`apps/web/src/lib/reports.ts`) exporta XLSX e PDF exibindo **Valor da Nota**, **Valor da Glosa** e **Valor Final**, omitindo o nome do paciente (LGPD).
- **Exclusão Lógica (Soft Delete):** Modal exige confirmação explícita + categoria de motivo (`INCLUSAO_DUPLICADA`, `ARQUIVO_ERRADO`, `FORNECEDOR_ERRADO`, `DADOS_INCORRETOS`, `OUTRO`) + descrição detalhada (`>= 5` caracteres).
