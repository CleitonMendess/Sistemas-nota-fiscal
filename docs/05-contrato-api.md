# 05 — Contrato da API

> Versão 1.0 · 2026-12-01 · Status: ✅ Aprovado
> Base URL local: `http://localhost:3333/api/v1` (prefixo `/v1` versionado — detalhamento do plano técnico, plan §4).
> Autenticação: header `Authorization: Bearer <jwt>` em todas as rotas exceto login e health.

---

## 1. Convenções gerais

### 1.1 Formato de erro (padrão único)

```json
{
  "statusCode": 422,
  "error": "Unprocessable Entity",
  "message": ["valor_total deve ser maior que 0", "mes_referencia deve estar no formato AAAA-MM"]
}
```

| Código | Quando |
|--------|--------|
| 400 | Requisição malformada |
| 401 | Não autenticado, token expirado ou usuário/empresa inativo |
| 403 | Autenticado, mas sem permissão para a ação |
| 404 | Recurso inexistente **ou** de terceiro (RN-14) |
| 409 | Conflito: CNPJ/e-mail duplicado, transição de estado inválida, nota paga imutável |
| 422 | Validação de payload/regra de negócio |

### 1.2 Paginação e ordenação

Query padrão: `?page=1&limit=20&sortBy=vencimento&order=asc`

```json
{
  "data": [ ... ],
  "meta": { "page": 1, "limit": 20, "total": 137, "totalPages": 7 }
}
```

### 1.3 Payload JWT

```json
{ "sub": "<usuarioId>", "perfil": "FORNECEDOR", "empresaId": "<empresaId>", "iat": 1764547200, "exp": 1764576000 }
```

---

## 2. Autenticação

### POST /auth/login — público

Request:
```json
{ "email": "carlos@medsupply.com.br", "senha": "••••••••" }
```

Response 200:
```json
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "usuario": { "id": "u1", "nome": "Carlos Souza", "perfil": "FORNECEDOR", "empresaId": "e2" }
}
```

Erros: 401 credenciais inválidas (mensagem genérica) · 401 usuário/empresa inativo ("Usuário inativo. Contate o administrador.") · 422 campos ausentes · 429 rate limit excedido (5/min).

---

## 3. Empresas (ADMIN)

### GET /empresas
Query: `?tipo=FORNECEDOR&status=ativo&page=1`
Response 200: `data: [{ id, razaoSocial, cnpj: "12345678000190", tipo, statusAtivo, criadoEm }], meta`
Erros: 403 (FORNECEDOR).

### POST /empresas
Request:
```json
{ "razaoSocial": "MedSupply Distribuidora Ltda", "cnpj": "12.345.678/0001-90", "tipo": "FORNECEDOR" }
```
Response 201: empresa criada com `statusAtivo: true`.
Erros: 409 CNPJ duplicado (`"CNPJ já cadastrado."`) · 422 dígito verificador inválido / campos.

### PATCH /empresas/:id/status
Request: `{ "statusAtivo": false }` → Response 200 (empresa atualizada + auditoria `EMPRESA_INATIVADA`).
Erros: 404 · 403.

---

## 4. Usuários (ADMIN)

### GET /usuarios — `?perfil=FORNECEDOR&empresaId=e2&page=1` → 200 paginado · 403

### POST /usuarios
```json
{ "nome": "Carlos Souza", "email": "carlos@medsupply.com.br", "senha": "s3nh4Fort3!", "perfil": "FORNECEDOR", "empresaId": "e2" }
```
→ 201 (sem retorno de senha) · 409 e-mail duplicado · 422 (senha < 8, perfil inválido, empresaId ausente para FORNECEDOR).

### PATCH /usuarios/:id/status
Request: `{ "ativo": false }` → 200 + auditoria `USUARIO_INATIVADO` · 404 · 403.
Regra: ADMIN não pode inativar a si próprio → 422.

---

## 5. Notas Fiscais

### POST /notas — apenas FORNECEDOR (FR-20)

Request:
```json
{
  "hospitalLocal": "Rede Medical — Unidade Central",
  "paciente": "João da Silva",
  "atendimentoCodigo": "AT-2026-004312",
  "convenio": "Unimed",
  "dataCirurgia": "2026-11-20",
  "cirurgiao": "Dra. Marina Alves",
  "tipoNota": "VENDA_DIRETA",
  "numeroNfe": "12345",
  "dataEmissao": "2026-11-25",
  "valorTotal": "12400.00",
  "vencimento": "2026-12-05",
  "mesReferencia": "2026-12"
}
```

Response 201:
```json
{ "id": "n1", "statusPagamento": "PENDENTE", "fornecedorId": "<do token — campo ignorado se enviado no body>", "createdAt": "..." }
```
Erros: 403 ADMIN · 422 regras FR-11 (valor ≤ 0, datas futuras, vencimento < emissão, `mes_referencia` inválido) · 409 NFe duplicada para o fornecedor · 422 empresa inativa ("Empresa inativa não pode emitir notas.").

> **Dinheiro:** `valorTotal` trafega como **string** com 2 casas (ADR-005): `"12400.00"`.

### GET /notas — ADMIN (todas) e FORNECEDOR (escopo imposto)

Query: `?status=PENDENTE&mesReferencia=2026-12&tipo=REMESSA&fornecedorId=e2&page=1&sortBy=vencimento&order=asc`
- FORNECEDOR: `fornecedorId` da query é **ignorado** — filtro sempre pelo token (RN-13).

Response 200:
```json
{
  "data": [{
    "id": "n1", "numeroNfe": "12345", "fornecedor": { "id": "e2", "razaoSocial": "MedSupply" },
    "paciente": "João da Silva", "valorTotal": "12400.00", "vencimento": "2026-12-05",
    "mesReferencia": "2026-12", "statusPagamento": "PENDENTE"
  }],
  "meta": { "page": 1, "limit": 20, "total": 42, "totalPages": 3 }
}
```

### GET /notas/:id
→ 200 detalhe completo (inclui `motivoRejeicao` quando houver) · **404** se de terceiro (RN-14).

### PATCH /notas/:id — dono (enquanto PENDENTE) ou ADMIN
Body: mesmos campos do POST (exceto `fornecedorId` e `status`). → 200 · 409 status ≠ PENDENTE · 404 terceiro.

### PATCH /notas/:id/glosa — apenas ADMIN

Registra o flag de controle e o valor da glosa do material. Não gera auditoria nem exige idempotência.
Header `If-Match: "<versao>"` obrigatório.

```json
{ "analisadaComGlosa": true, "valorGlosa": "1500.00" }
{ "analisadaComGlosa": false }
```

Response 200: `{ "id", "analisadaComGlosa", "valorGlosa", "valorFinal", "versao" }` ·
422 para valor inválido/acima do total · 403 para FORNECEDOR · 409 para nota PAGA/REJEITADA ou `If-Match` obsoleto.

`GET /notas` e `GET /notas/:id` incluem `analisadaComGlosa`, `valorGlosa` e `valorFinal` (`valorTotal - valorGlosa`) **somente para ADMIN**. Para FORNECEDOR os campos vêm como `false`, `null` e `valorTotal`: glosa é controle interno.

### PATCH /notas/:id/status — apenas ADMIN (exceto reenvio)

Request por transição:
```json
{ "status": "APROVADA" }
{ "status": "REJEITADA", "motivo": "Valor divergente do orçamento aprovado." }
{ "status": "PAGA" }
```

Response 200: `{ "id": "n1", "statusPagamento": "APROVADA", "auditoria": "ok" }`

Erros: 403 FORNECEDOR (exceto reenvio) · 409 transição inválida / nota PAGA (`"Nota paga é imutável."`) · 422 `motivo` ausente quando REJEITADA.

**Reenvio pelo dono (RN-01/FR-19):** FORNECEDOR dono de nota REJEITADA chama este endpoint com `{ "status": "PENDENTE" }` após corrigir a nota.

Tabela de transições válidas (fonte única — espelha spec §4):

| De \ Para | APROVADA | REJEITADA | PAGA | PENDENTE |
|-----------|:---:|:---:|:---:|:---:|
| PENDENTE (ADMIN) | ✅ | ✅ | ❌ | — |
| APROVADA (ADMIN) | — | ❌ | ✅ | ❌ |
| REJEITADA (dono ou ADMIN) | — | — | ❌ | ✅ |
| PAGA | ❌ | ❌ | ❌ | ❌ |

---

## 6. Dashboard (ADMIN)

### GET /dashboard/resumo
Query: `?mesReferencia=2026-12` (default: mês corrente)

Response 200:
```json
{
  "mesReferencia": "2026-12",
  "aPagar":   { "valor": "182340.50", "quantidade": 16 },
  "pago":     { "valor": "97200.00",  "quantidade": 8  },
  "contagemPorStatus": { "PENDENTE": 12, "APROVADA": 4, "PAGA": 8, "REJEITADA": 2 }
}
```
Erros: 403 FORNECEDOR (Fase 1).

---

## 7. Utilitários

- `GET /health` → 200 `{ "status": "ok", "db": "up" }` (público, usado por Docker/CI).

## 8. Controle de versão

- Breaking changes → nova versão `/v2` mantendo `/v1` até migração.
- Mudanças aditivas (campo novo opcional) não quebram contrato.
- Este documento + testes de contrato (doc 07) são a referência; qualquer divergência API↔doc é bug.


## Novos Endpoints e Regras de Contrato (02/12/2026)

- **`GET /api/v1/notas/:id/historico-operacional`** (`ADMIN` ou `FORNECEDOR` dono): retorna apenas os eventos `NOTA_INSERCAO_REGISTRO` e `NOTA_ATENDIMENTO_CLASSIFICACAO_EDITADA`, separados de `GET /api/v1/notas/:id/historico`.
- **`PATCH /api/v1/notas/:id/glosa`** (`ADMIN`, `If-Match`): aceita `{ analisadaComGlosa: true }` sem `valorGlosa`; quando `valorGlosa` é informado, continua validado `> 0` e `<= valorTotal`.
- **`GET /api/v1/notas`**: `vencimentoStatus` passa a aceitar `VENCIDAS` (`dataEmissao < hoje - 120d`), `VENCENDO_7D` (`dataEmissao` entre `hoje - 120d` e `hoje - 113d`) e `APRAZADAS_PROXIMAS` (`status = APRAZADA` com `dataPrevisaoPagamento` entre hoje e amanhã).
- **`POST /api/v1/usuarios` e `PATCH /api/v1/usuarios/:id/status`** (`ADMIN`): retornam `422 MAX_USUARIOS_FORNECEDOR` ao tentar exceder 2 usuários ativos para o mesmo CNPJ de fornecedor.
- **`POST /api/v1/notas` / `PATCH /api/v1/notas/:id` / `GET /api/v1/notas/:id`**: aceitam e retornam (apenas no detalhe) o campo opcional `classificacaoNota` (`REPASSE` | `VENDA` | `null`).
