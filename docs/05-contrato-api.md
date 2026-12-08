# 05 — Contrato da API

> Versão 2.0 · 2026-12-08 · Status: ✅ Atualizado conforme Controllers NestJS e `.specs/003-sistema-notas-opme-completo/SPEC.md`
> Base URL local: `http://localhost:3333/api/v1` | Produção: `https://jpsys.duckdns.org/opmenfe/api/v1`
> Autenticação: `Authorization: Bearer <jwt>` + Cookie `rt` (`HttpOnly; SameSite=Strict`) para refresh/logout.

---

## 1. Convenções Gerais

- **Formato de erro (`AllExceptionsFilter`):** `{ "code": "ERROR_CODE", "message": "Descrição legível", "detail"?: [...] }`
- **Headers de controle em mutações:**
  - `If-Match: <versao>` (Optimistic Locking em edição, status, reenvio e glosa — retorna `409` se divergente).
  - `Idempotency-Key: <uuid-v4>` (Criação, reenvio e mudança de status de nota).
- **Soft Delete (`excluidaEm != null`):** Notas excluídas logicamente retornam `404 Not Found` em todas as leituras e mutações (`/glosa`, `/status`, `/conferir`, `/observacoes`, `/pdf`).
- **Paginação padrão:** `?page=1&limit=20` (máximo `limit=100`).

---

## 2. Endpoints Implementados

### 2.1 Saúde & Autenticação (`/health`, `/auth`)
| Método & Path | Auth / RBAC | Descrição |
|---|---|---|
| `GET /api/v1/health` | Público | Healthcheck da API e PostgreSQL |
| `POST /api/v1/auth/login` | Público (Rate Limit) | Autentica usuário, retorna JWT + define cookie `rt` |
| `POST /api/v1/auth/refresh` | Cookie `rt` | Rotaciona refresh token por `familyId` e emite novo JWT |
| `POST /api/v1/auth/logout` | Cookie `rt` | Revoga sessão e limpa cookie `rt` (`204`) |
| `GET /api/v1/auth/me` | Autenticado | Retorna usuário logado, empresa e `preferenciasUi` |
| `PATCH /api/v1/auth/preferencias` | `ADMIN` | Atualiza preferências de tabela/avatar do usuário |

### 2.2 Empresas & Usuários (`/empresas`, `/usuarios`)
| Método & Path | Auth / RBAC | Descrição |
|---|---|---|
| `GET /api/v1/empresas` | `ADMIN` | Lista empresas com filtros (`tipo`, `status`, `busca`) e paginação |
| `POST /api/v1/empresas` | `ADMIN` | Cadastra hospital/fornecedor (valida CNPJ; `409` duplicidade) |
| `PATCH /api/v1/empresas/:id/status` | `ADMIN` | Ativa/inativa empresa logicamente |
| `GET /api/v1/usuarios` | `ADMIN` | Lista usuários (`perfil`, `empresaId`, `status`) |
| `POST /api/v1/usuarios` | `ADMIN` | Cria usuário (`ADMIN`, `ADMIN` + `isGestor`, ou `FORNECEDOR`) |
| `PATCH /api/v1/usuarios/:id/status` | `ADMIN` | Ativa/inativa usuário logicamente |

### 2.3 Notas Fiscais OPME (`/notas`)
| Método & Path | Auth / RBAC | Headers | Descrição |
|---|---|---|---|
| `POST /api/v1/notas/importar-pdf` | Autenticado | `multipart/form-data` | Extrai metadados da DANFE PDF (<= 10MB); suporta `autoImport` |
| `POST /api/v1/notas` | Autenticado | `Idempotency-Key` | Emite nota fiscal (`PENDENTE`); `FORNECEDOR` restrito à própria empresa |
| `GET /api/v1/notas` | Autenticado | — | Lista notas ativas (`excluidaEm IS NULL`) com filtros e ordenação |
| `GET /api/v1/notas/:id` | Autenticado | — | Detalhe da nota com PHI decifrado e `valorFinal` calculado |
| `GET /api/v1/notas/:id/pdf` | Autenticado | — | Download inline do PDF DANFE armazenado |
| `GET /api/v1/notas/:id/historico` | Autenticado | — | Trilha de auditoria da nota |
| `GET /api/v1/notas/:id/historico-operacional` | Autenticado | — | Linha do tempo operacional consolidada |
| `GET /api/v1/notas/:id/observacoes` | Autenticado | — | Lista comentários/observações da nota |
| `POST /api/v1/notas/:id/observacoes` | Autenticado | — | Adiciona observação e gera `Notificacao` |
| `PATCH /api/v1/notas/:id` | Autenticado | `If-Match` | Edita nota enquanto `PENDENTE` |
| `POST /api/v1/notas/:id/reenvio` | Autenticado | `If-Match`, `Idempotency-Key` | Reenvio atômico `REJEITADA -> PENDENTE` |
| `PATCH /api/v1/notas/:id/glosa` | `ADMIN` | `If-Match` | Define `analisadaComGlosa` e `valorGlosa` |
| `PATCH /api/v1/notas/:id/status` | `ADMIN` | `If-Match`, `Idempotency-Key` | Transiciona para `APRAZADA`, `EM_ANALISE_GLOSA`, `REJEITADA` ou `PAGA` |
| `POST /api/v1/notas/:id/conferir` | `ADMIN` (`isGestor`) | — | Registra conferência final do Gestor OPME |
| `POST /api/v1/notas/:id/excluir` | Autenticado | — | Soft delete com motivo estruturado (bloqueado se `PAGA`) |

### 2.4 Dashboard & Notificações (`/dashboard`, `/notificacoes`)
| Método & Path | Auth / RBAC | Descrição |
|---|---|---|
| `GET /api/v1/dashboard/resumo` | `ADMIN` | Totalizadores financeiros, contagens por status e resumo por fornecedor |
| `GET /api/v1/notificacoes` | Autenticado | Lista notificações do usuário |
| `GET /api/v1/notificacoes/nao-lidas` | Autenticado | Contador/resumo de notificações não lidas |
| `POST /api/v1/notificacoes/:id/lida` | Autenticado | Marca notificação como lida |
