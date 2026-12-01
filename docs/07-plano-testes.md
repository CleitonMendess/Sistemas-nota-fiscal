# 07 — Plano de Testes

> Versão 1.0 · 2026-12-01 · Status: ✅ Aprovado
> Regra da Constituição (Art. V): regra de negócio sem teste automatizado = tarefa não concluída.

---

## 1. Estratégia (pirâmide)

| Nível | Ferramenta | O quê | Onde roda |
|-------|-----------|-------|-----------|
| Unitário | Vitest/Jest | CNPJ, máquina de estados, validações Zod, agregações do dashboard | A cada commit (CI) |
| API (integração) | Supertest | Cada endpoint: sucesso + 401 + 403 + payload inválido; isolamento entre empresas | CI com Postgres (Docker) |
| E2E (smoke) | Playwright | Fluxos felizes principais | Pré-release |
| Manual (UAT) | Roteiro §4 | Validação do negócio antes do go-live | Release |

**Metas de cobertura:** 100% das regras RN-01…RN-16 cobertas por teste; cobertura de linhas nos services ≥ 90%; e2e dos 3 fluxos críticos.

## 2. Casos de teste (CT) por história

### US-01 — Login
| ID | Caso | Esperado |
|----|------|----------|
| CT-001 | Login válido (ADMIN e FORNECEDOR) | 200 + JWT + redirect por perfil |
| CT-002 | Senha incorreta | 401 "Credenciais inválidas" (genérico) |
| CT-003 | Usuário inativo | 401 "Usuário inativo..." |
| CT-004 | Token expirado em rota protegida | 401 → redirect /login |
| CT-005 | Campos vazios / e-mail inválido | 422 inline |
| CT-006 | 6ª tentativa de login no minuto | 429 |

### US-02 — Empresas
| ID | Caso | Esperado |
|----|------|----------|
| CT-010 | Criar empresa válida | 201, aparece ativa na listagem |
| CT-011 | CNPJ duplicado | 409 "CNPJ já cadastrado." |
| CT-012 | CNPJ com dígito inválido | 422 inline |
| CT-013 | CNPJ mascarado ("12.345.678/0001-90") | Normalizado para 14 dígitos (FR-9) |
| CT-014 | FORNECEDOR tenta criar/listar empresas | 403 |
| CT-015 | Filtros + paginação | `meta` correta |

### US-03 — Emissão de nota
| ID | Caso | Esperado |
|----|------|----------|
| CT-020 | Nota válida (VENDA_DIRETA e REMESSA) | 201, status PENDENTE |
| CT-021 | valor_total = 0 | 422 |
| CT-022 | vencimento < data_emissao | 422 |
| CT-023 | data_cirurgia futura | 422 |
| CT-024 | mes_referencia "12/2026" | 422 (exige AAAA-MM) |
| CT-025 | numeroNfe repetido do mesmo fornecedor | 409 |
| CT-026 | numeroNfe repetido de **outro** fornecedor | 201 (unicidade é por fornecedor — RN-08) |
| CT-027 | Fornecedor de empresa inativa | 422 "Empresa inativa não pode emitir notas." |
| CT-028 | ADMIN tenta criar nota | 403 (FR-20) |
| CT-029 | `fornecedorId` de terceiro no body | Ignorado — usa token (RN-13) |

### US-04 — Aprovação/pagamento
| ID | Caso | Esperado |
|----|------|----------|
| CT-030 | Aprovar PENDENTE | 200 APROVADA + auditoria |
| CT-031 | Pagar APROVADA | 200 PAGA + auditoria |
| CT-032 | Rejeitar com motivo | 200 REJEITADA + motivo salvo |
| CT-033 | Rejeitar sem motivo | 422 (FR-18) |
| CT-034 | Pagar nota PENDENTE (pulando aprovação) | 409 (RN-01) |
| CT-035 | Alterar nota PAGA | 409 "Nota paga é imutável." |
| CT-036 | FORNECEDOR tenta mudar status | 403 |
| CT-037 | Reenvio de REJEITADA pelo dono | 200 PENDENTE (FR-19) |
| CT-038 | Editar nota APROVADA | 409 (RN-03) |

### US-05 — Isolamento de escopo
| ID | Caso | Esperado |
|----|------|----------|
| CT-040 | Lista do fornecedor A | Só notas de A |
| CT-041 | A tenta `?fornecedorId=B` | Ignorado — continua só A |
| CT-042 | A abre detalhe de nota de B | 404 (não 403) |
| CT-043 | A tenta editar nota de B | 404 |

### US-06 — Dashboard
| ID | Caso | Esperado |
|----|------|----------|
| CT-050 | Fixture com todos os status | aPagar = PENDENTE+APROVADA; pago = PAGA |
| CT-051 | Recorte por mesReferencia | Só notas da competência |
| CT-052 | Mês sem notas | Zeros (sem erro) |
| CT-053 | FORNECEDOR no endpoint | 403 |

### US-07 — Usuários
| ID | Caso | Esperado |
|----|------|----------|
| CT-060 | Criar usuário FORNECEDOR vinculado à empresa | 201 |
| CT-061 | E-mail duplicado | 409 |
| CT-062 | Inativar usuário com sessão ativa | Próximo request do token → 401 (RN-12) |
| CT-063 | ADMIN tenta inativar a si próprio | 422 |
| CT-064 | Senha com menos de 8 caracteres | 422 |

## 3. Dados de teste (seed — T-063)

- 1 hospital (Rede Medical), 2 fornecedores (MedSupply ativa, OrtoBrasil **inativa**).
- Usuários: 1 ADMIN (Ana), 1 FORNECEDOR por empresa.
- ~20 notas distribuídas em todos os status, 2 meses de referência, incluindo 1 nota REJEITADA com motivo e 1 PAGA (para testar imutabilidade).

## 4. Roteiro de UAT (validação manual com o negócio)

1. Ana cadastra fornecedor + usuário do fornecedor.
2. Carlos loga, emite nota (venda direta) e outra (consignação).
3. Ana aprova uma, rejeita outra com motivo.
4. Carlos vê a rejeitada, corrige e reenvia.
5. Ana aprova e marca como paga; painel reflete os totais.
6. Ana inativa a OrtoBrasil → tentativa de login dela falha.
7. Conferir trilha: cada mudança tem quem/quando.

## 5. Pipeline CI (estágios)

```
lint → typecheck → unit → integração (Postgres em Docker) → build → e2e smoke (pré-release)
```

Critério de merge: todos os estágios verdes + tarefa T-xxx associada + FR/RN citados no PR.
