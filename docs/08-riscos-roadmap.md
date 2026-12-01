# 08 — Riscos e Roadmap

> Versão 1.0 · 2026-12-01 · Status: ✅ Aprovado

---

## 1. Matriz de riscos

Prob. (1-3) × Impacto (1-3) = Risco (3-9). Dono = responsável por monitorar.

| ID | Risco | P | I | R | Mitigação | Contingência | Dono |
|----|-------|:-:|:-:|:-:|-----------|--------------|------|
| R1 | Vazamento de dados entre fornecedores | 2 | 3 | 6 | Escopo imposto no service (RN-13) + CT-040…043 | Correção imediata P0 + revisão de todas as rotas | Tech lead |
| R2 | Erro de arredondamento/valor (float) | 2 | 3 | 6 | DECIMAL(12,2) + valores como string (RN-05, ADR-005) | Correção + reprocessamento das notas afetadas | Dev |
| R3 | Mudança de status fora da máquina de estados | 2 | 3 | 6 | Tabela única de transições + 409 (RN-01) + testes | Bloquear endpoint e corrigir | Dev |
| R4 | Escopo crescendo (itens, upload, notificações) | 3 | 2 | 6 | Doc 01 §7 separa "expansões futuras"; change control (docs/README) | Renegociar fase | Produto |
| R5 | Baixa adoção (voltarem às planilhas) | 2 | 3 | 6 | UAT com Ana/Carlos (doc 07 §4) + seed real + treinamento | Acompanhamento dedicado nas 2 primeiras semanas | Produto |
| R6 | Migração de dados históricos de planilhas | 3 | 2 | 6 | Escopo Fase 1: histórico entra **novo**; importação vira E4/Fase 2 | Carga manual assistida | Produto |
| R7 | Dados de paciente expostos (LGPD) | 1 | 3 | 3 | Sanitização de logs (T-060) + checklist doc 06 | Protocolo de incidentes (doc 06 §5.4) | Tech lead |
| R8 | Bus factor (equipe pequena) | 2 | 2 | 4 | Documentação completa + ADRs + monorepo padronizado | Pairing/revisão cruzada | Gestão |
| R9 | Divergência API ↔ documentação | 2 | 2 | 4 | Testes de contrato (doc 07 §1) + doc 05 como referência | Corrigir e adicionar teste quebrando antes | Dev |
| R10 | Performance com crescimento de notas | 1 | 2 | 2 | Paginação + índices (NFR-2) desde o início | Revisar EXPLAIN / adicionar índices | Dev |

## 2. Roadmap (marcos, sem datas rígidas)

> Durações em semanas de referência para 1–2 devs. Cada marco tem **gate de aceite** — não avança sem cumprir.

### M0 — Fundação (semana 1)
- Fase 0 das tasks (T-001…T-005): monorepo, Docker, Prisma, health check, padrão de erros.
- **Gate:** `docker compose up` sobe API + banco; `GET /health` = 200.

### M1 — Acesso e cadastros (semanas 1–2)
- Fase 1 + Fase 2 das tasks: auth (T-010…T-014), empresas e usuários (T-020…T-024).
- **Gate:** US-01, US-02 e US-07 passam nos CTs; fornecedor recebe 403 nas rotas admin.

### M2 — Notas e painel (semanas 3–4)
- Fase 3 + Fase 4: CRUD/status de notas (T-030…T-037) + dashboard (T-040, T-041).
- **Gate:** máquina de estados 100% testada; isolamento cross-empresa (T-037) verde; US-03…US-06 aceitos.

### M3 — Frontend completo (semanas 4–6)
- Fase 5: telas (T-050…T-058) integradas à API real.
- **Gate:** fluxo completo navegável por ambos os perfis; 403/404 tratados na UI.

### M4 — Endurecimento e go-live (semana 6–7)
- Fase 6: T-060…T-065 + UAT (roteiro doc 07 §4) + treinamento.
- **Gate:** Definition of Done da spec §8 completa; checklist de segurança (doc 06 §6) fechado.

```mermaid
gantt
    title Roadmap Fase 1
    section Marcos
    M0 Fundação            :m0, 2026-12-07, 7d
    M1 Acesso e cadastros  :m1, after m0, 10d
    M2 Notas e painel      :m2, after m1, 14d
    M3 Frontend            :m3, after m2, 12d
    M4 Endurecimento/UAT   :m4, after m3, 10d
```

## 3. Métricas pós-go-live

| Métrica | Meta |
|---------|------|
| Notas cadastradas no sistema vs. total faturado | ≥ 95% em 60 dias |
| Tempo médio entre emissão e aprovação | Painel mostra idade da nota (Q5) |
| Notas rejeitadas | Indicador de qualidade da digitação do fornecedor |
| Incidentes de acesso cruzado | **0 tolerância** |
| Login por semana por fornecedor | Sinal de adoção |

## 4. Fase 2 (pré-planejada, não detalhada)

Anexos XML/PDF (E1) · itens da nota (E2) · notificações por e-mail (E3) · exportações (E4) ·
consulta de auditoria pelo ADMIN (FR-17) · painel do fornecedor (E7). Cada item entra como nova
feature SDD (`specs/002-...`) com spec → plan → tasks próprios.
