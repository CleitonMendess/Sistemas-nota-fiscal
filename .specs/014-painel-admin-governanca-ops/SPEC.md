# SPEC: Painel Administrativo de Governança, Auditoria, Usuários, Banco e Operações Seguras (`014-painel-admin-governanca-ops`)

- **Status:** `READY_FOR_REVIEW`
- **Data:** `2026-12-21`
- **Arquitetura Alvo:** `Fullstack (NestJS + Prisma + Next.js App Router) & Infra (VPS Hardened Deploy)`

## 1. Contexto & Objetivo
- **Problema:**
  Administradores gestores (`ADMIN` com `isGestor = true`) não possuem um painel centralizado no sistema para:
  1. Consultar logs operacionais e a trilha completa de auditoria filtrada por qual usuário executou cada alteração;
  2. Inspecionar registros/métricas de saúde e volume do banco de dados e acionar rotinas seguras de limpeza/higienização;
  3. Gerenciar ciclo completo de usuários na aba de configurações (editar dados/perfil/empresa, redefinir senha, alternar visualização como fornecedor de forma auditada e apagar/anonimizar usuários sem quebrar FKs fiscais);
  4. Reiniciar graciosamente o serviço de aplicação ou acionar deploy rápido apenas para alterações não sensíveis, sem expor `docker.sock`, chaves SSH ou execução de shell arbitrário.
- **Escopo IN:**
  - Nova área `/admin` (exclusiva para `ADMIN` com `isGestor = true`) organizada em 4 abas:
    1. **Auditoria & Logs**: histórico paginado e filtrável por usuário autor (`usuarioId`), entidade, ação, empresa e período + buffer circular em memória dos últimos eventos operacionais/erros sanitizados da API.
    2. **Banco de Dados**: inventário em tempo real de registros por tabela, tamanho do banco PostgreSQL, volume de PDFs em disco, resumo de alterações por usuário e 4 rotinas granulares de limpeza com confirmação por senha atual + frase de segurança.
    3. **Usuários, Sessões Ativas & Presença Online**: indicadores em tempo real de **usuários online** (atividade nos últimos 5 min), **usuários ativos vs. inativos**, **sessões autenticadas abertas** (com opção de encerrar/derrubar sessões remotamente), edição de usuário, redefinição de senha com revogação imediata de sessões, exclusão segura (deleção física se sem vínculos ou anonimização LGPD se houver histórico fiscal/auditoria) e modo "Visualizar como Fornecedor" (token curto de 15 min, somente para contas `FORNECEDOR`, com banner fixo de retorno e auditoria).
    4. **Operações & Deploy Seguro**: limpeza de caches + reinício gracioso do container via `SIGTERM` (recuperado automaticamente pelo `restart: unless-stopped` do Docker, sem `docker.sock`) e gatilho `workflow_dispatch` para `infra/deploy-fast.sh` restrito exclusivamente a mudanças não sensíveis.
  - Script `infra/deploy-fast.sh` e suporte a `mode=fast-non-sensitive` em `.github/workflows/deploy.yml`, bloqueando execução rápida caso existam alterações em caminhos sensíveis (`prisma/`, `auth/`, `infra/`, `docker-compose*.yml`, `package.json`, `pnpm-lock.yaml`).
- **Escopo OUT:**
  - Proibido montar `/var/run/docker.sock` ou chaves SSH dentro de containers da aplicação.
  - Proibido console SQL livre ou execução de comandos shell enviados pelo navegador.
  - Proibido apagar ou editar registros da tabela `auditoria` (trilha append-only imutável).
  - Proibido impersonar outro usuário `ADMIN`.

## 2. Modelos de Domínio & Persistência
O módulo reutiliza as tabelas existentes e adiciona índices de leitura para consultas administrativas por autor e data em `auditoria`, além de campo opcional `removidoEm` em `Usuario` para suportar exclusão lógica/anonimização LGPD quando existirem vínculos históricos (`onDelete: Restrict`).

| Entidade | Campo | Tipo | Constraints / Índices | PII / LGPD |
| :--- | :--- | :--- | :--- | :--- |
| `Usuario` | `removido_em` | `DateTime?` | `NULL`, default `null`, `@@index([removidoEm])` | `Internal` |
| `Usuario` | `ultimo_acesso_em` | `DateTime?` | `NULL`, default `null`, `@@index([ultimoAcessoEm])` | `Internal` |
| `SessaoAutenticacao` | `ultimo_uso_em` | `DateTime?` | `NULL`, default `now()` | `Internal` |
| `Auditoria` | `usuario_id` | `UUID` | Novo `@@index([usuarioId, criadoEm(sort: Desc)])` | `Pseudonymized Actor` |
| `Auditoria` | `criado_em` | `DateTime` | Novo `@@index([criadoEm(sort: Desc)])` | `Public` |

- **Índices Compostos:** `auditoria_usuario_id_created_at_idx`, `auditoria_created_at_idx`, `usuarios_ultimo_acesso_em_idx`.
- **Heartbeat sem Write-Amplification:** `JwtAuthGuard` atualiza `usuarios.ultimo_acesso_em` em background no máximo **1 vez a cada 60 segundos por usuário** (debounce em memória `Map<usuarioId, epochMs>`), evitando escrita em toda requisição GET.
- **Migração Zero-Downtime:** Migração aditiva (`ALTER TABLE usuarios ADD COLUMN removido_em TIMESTAMP(3)` + `CREATE INDEX`). Nenhuma coluna existente sofre lock destrutivo ou mudança de tipo.

## 3. Contratos de API & Interfaces
Todos os endpoints abaixo exigem `JwtAuthGuard` + `RolesGuard` (`Perfil.ADMIN`) + `GestorGuard` (`user.isGestor === true`) e header `X-Requested-With: XMLHttpRequest` nas mutações.

### 3.1 `GET /api/v1/admin/auditoria`
- **Auth / RBAC:** `ADMIN` + `isGestor: true`
- **Query Params:** `page` (default `1`), `limit` (default `25`, máx `100`), `usuarioId?` (UUID), `empresaId?` (UUID), `acao?` (string), `entidade?` (`NotaFiscal | Usuario | Empresa | Sistema | Auth`), `dataInicio?` (`YYYY-MM-DD`), `dataFim?` (`YYYY-MM-DD`).
- **Responses:**
  - `200 OK`:
    ```json
    {
      "data": [
        {
          "id": "uuid",
          "acao": "STATUS_ALTERADO",
          "entidade": "NotaFiscal",
          "entidadeId": "uuid",
          "detalhe": { "de": "PENDENTE", "para": "PAGA" },
          "ipHashCurto": "a91f4c2e10b3",
          "criadoEm": "2026-12-21T14:00:00.000Z",
          "usuario": { "id": "uuid", "nome": "Administrador OPME", "emailMascarado": "a***@admin.com", "perfil": "ADMIN" },
          "empresa": { "id": "uuid", "razaoSocial": "SERPROTEC PROTESES LTDA" }
        }
      ],
      "meta": { "page": 1, "limit": 25, "total": 120, "totalPages": 5 },
      "resumoPorUsuario": [
        { "usuarioId": "uuid", "nome": "Administrador OPME", "perfil": "ADMIN", "totalAcoes": 98 }
      ]
    }
    ```
  - `401/403`: `{ "code": "FORBIDDEN_GESTOR_REQUIRED", "message": "Acesso restrito a gestores administradores." }`

### 3.2 `GET /api/v1/admin/logs`
- **Auth / RBAC:** `ADMIN` + `isGestor: true`
- **Query Params:** `level?` (`INFO | WARN | ERROR`), `limit?` (máx `200`).
- **Responses:** `200 OK` com eventos do ring-buffer estruturado em memória (máx 500 entradas, zero headers/cookies/PII).

### 3.3 `GET /api/v1/admin/db/overview`
- **Auth / RBAC:** `ADMIN` + `isGestor: true`
- **Responses:**
  - `200 OK`:
    ```json
    {
      "databaseSizeBytes": 18432000,
      "uploads": { "arquivos": 313, "totalBytes": 17340120 },
      "tabelas": {
        "empresas": 1,
        "usuariosAtivos": 2,
        "usuariosInativosOuRemovidos": 0,
        "notasAtivas": 313,
        "notasExcluidasSoft": 0,
        "notaObservacoes": 1,
        "notificacoesNaoLidas": 1,
        "notificacoesLidas": 0,
        "auditoria": 412,
        "sessoesAtivas": 2,
        "sessoesExpiradasOuRevogadas": 15,
        "idempotenciaExpirados": 7
      }
    }
    ```

### 3.4 `POST /api/v1/admin/db/cleanup`
- **Auth / RBAC:** `ADMIN` + `isGestor: true`
- **Idempotência:** Header `Idempotency-Key` (UUID v4 obrigatório)
- **Request JSON:**
  ```json
  {
    "operacao": "EXPIRED_SESSIONS_AND_IDEMPOTENCY | READ_NOTIFICATIONS_30D | PURGE_SOFT_DELETED_NOTAS | RESET_OPERATIONAL_NOTAS",
    "senhaAtualAdmin": "string (min 8)",
    "fraseConfirmacao": "CONFIRMAR LIMPEZA | LIMPAR TODAS AS NOTAS"
  }
  ```
- **Responses:**
  - `200 OK`: `{ "operacao": "...", "removidos": { "sessoes": 15, "idempotencia": 7 }, "executadoEm": "..." }`
  - `400/422`: `{ "code": "CONFIRMATION_MISMATCH" }`
  - `401`: `{ "code": "INVALID_ADMIN_PASSWORD" }`
  - `429`: Rate limit estrito (`3 req / 5 min` por gestor).

### 3.5 Gestão Completa de Usuários, Presença Online & Troca Auditada de Visão
- `GET /api/v1/admin/usuarios/presenca` — Retorna contadores consolidados (`onlineAgora`, `ativosTotal`, `inativosTotal`, `sessoesAbertasTotal`) e lista de usuários com `statusPresenca: 'ONLINE' | 'RECENTE_24H' | 'OFFLINE'`, `ultimoAcessoEm`, `sessoesAtivasCount`, `perfil`, `empresa`. Considera `ONLINE` quando `ultimoAcessoEm >= now() - 5 min` e `ativo === true`.
- `POST /api/v1/admin/sessoes/revogar/:usuarioId` — Revoga todas as `sessoes_autenticacao` ativas de um usuário (`revokedAt = now()`), limpa cache de presença e grava `ADMIN_SESSOES_REVOGADAS` em `auditoria` (proibido revogar a própria sessão por esta rota).
- `PATCH /api/v1/usuarios/:id` — Atualiza `nome`, `email`, `perfil`, `empresaId`, `isGestor`, `ativo`, `novaSenha?` (custo bcrypt `12`; revoga todas as `sessoes_autenticacao` do usuário alvo quando `novaSenha`, `perfil`, `empresaId` ou `ativo=false` mudarem).
- `DELETE /api/v1/usuarios/:id` — Body `{ "senhaAtualAdmin": "...", "motivo": "..." }`:
  - `200 OK`: `{ "modo": "HARD_DELETED" | "ANONYMIZED_LGPD", "usuarioId": "uuid" }`
  - `409 Conflict`: `{ "code": "SELF_DELETE_FORBIDDEN" | "LAST_GESTOR_PROTECTED" }`
- `POST /api/v1/admin/impersonate/:usuarioId` — Body `{ "senhaAtualAdmin": "...", "motivo": "..." }`:
  - Emite JWT de curta duração (`expiresIn: 900` segundos = 15 min) com claim `{ sub: target.id, perfil: 'FORNECEDOR', empresaId: target.empresaId, impersonatedBy: admin.id }` **sem** sobrescrever o cookie `rt` do administrador (permitindo retorno instantâneo à sessão admin).
  - `403 Forbidden`: se `target.perfil !== 'FORNECEDOR'` ou `!target.ativo`.

### 3.6 Operações & Deploy Não Sensível
- `POST /api/v1/admin/ops/restart-app` — Header `Idempotency-Key`, Body `{ "senhaAtualAdmin": "...", "modo": "CLEAR_CACHE_ONLY" | "GRACEFUL_RESTART" }`:
  - Registra `SISTEMA_REINICIO_SOLICITADO` na `auditoria`, responde `202 Accepted` e agenda `process.kill(process.pid, 'SIGTERM')` após `750ms` (quando `GRACEFUL_RESTART`).
- `POST /api/v1/admin/ops/deploy-non-sensitive` — Header `Idempotency-Key`, Body `{ "senhaAtualAdmin": "...", "motivo": "..." }`:
  - Valida rate-limit (`1 req / 3 min`), registra `SISTEMA_DEPLOY_RAPIDO_SOLICITADO` na `auditoria` e faz chamada HTTPS fixa `POST https://api.github.com/repos/<owner>/<repo>/actions/workflows/deploy.yml/dispatches` com `{ "ref": "main", "inputs": { "mode": "fast-non-sensitive" } }`.
  - `503 Service Unavailable`: `{ "code": "DEPLOY_DISPATCH_NOT_CONFIGURED" }` caso `GITHUB_DEPLOY_DISPATCH_TOKEN` não esteja configurado na VPS.

## 4. Regras de Negócio & Invariantes
- `INV-01` (Proteção do último Gestor): Nenhuma operação pode remover, desativar ou retirar `isGestor` ou `perfil=ADMIN` do último administrador gestor ativo do sistema.
- `INV-02` (Proibição de Auto-Sabotagem): Um administrador não pode apagar a própria conta nem desativar a si mesmo.
- `INV-03` (Imutabilidade da Auditoria): A tabela `auditoria` é estritamente append-only; todas as ações do painel `/admin` gravam registro em `auditoria` dentro da mesma transação Prisma.
- `INV-04` (Re-autenticação Step-Up): Toda ação destrutiva ou privilegiada (`cleanup`, `DELETE usuario`, `reset senha`, `impersonate`, `restart-app`, `deploy-non-sensitive`) exige validação síncrona de `bcrypt.compare(senhaAtualAdmin, actor.senhaHash)`.
- `INV-05` (Integridade Referencial na Exclusão de Usuário):
  - Se o usuário alvo possui `0` registros em `auditoria`, `notasConferidas`, `notasExcluidas` e `observacoes`, executa deleção física (`DELETE`).
  - Caso contrário, executa anonimização LGPD transacional: `ativo = false`, `removidoEm = now()`, `nome = "Usuário Removido"`, `email = "removed+<id>@anon.opme.local"`, `senhaHash = "!<random-64-hex>"`, `preferenciasUi = null`, revogando todas as sessões e apagando notificações pendentes.
- `INV-06` (Fronteira de Deploy Não Sensível): `infra/deploy-fast.sh` compara o commit anterior implantado (`.last_deployed_sha`) com `HEAD`. Se houver qualquer arquivo modificado fora de `apps/web/**`, `packages/shared/src/**` (apenas tipos/labels compatíveis) ou `docs/**` — especificamente qualquer alteração em `apps/api/prisma/**`, `apps/api/src/auth/**`, `infra/**`, `docker-compose*.yml`, `.github/**`, `package.json`, `pnpm-lock.yaml` — o script recusa o modo rápido com erro explícito e exige o deploy completo com backup (`infra/deploy.sh`).

## 5. Conformidade LGPD & Segurança (Zero-Trust)
- **Dados Pessoais / Sensíveis (PII/PHI):**
  - E-mails de usuários na trilha global de auditoria são mascarados por padrão (`c***@dominio.com`), exibindo nome e perfil.
  - Nenhum campo PHI (`paciente`, `atendimentoCodigo`) jamais entra em `auditoria.detalhe` nem no ring-buffer de `/admin/logs` (`ALLOWED_DETALHE_KEYS` mantido como allowlist estrita).
  - Endereços IP continuam armazenados apenas como HMAC-SHA256 com `AUDIT_IP_PEPPER` e truncados para 12 hex chars na listagem de UI (`ipHashCurto`).
- **Base Legal (LGPD Art. 7º, II e IX; Art. 37º; Art. 46º):** Cumprimento de obrigação legal/regulatória de registro de operações e segurança da informação.
- **Mascaramento de Logs & Criptografia:**
  - `GITHUB_DEPLOY_DISPATCH_TOKEN` vive exclusivamente em `.env.production` (`chmod 600`), escopo fine-grained mínimo (`Actions: Read and write` somente neste repositório), nunca retornado em nenhuma resposta HTTP nem logado.
- **Mitigação OWASP:**
  - **API1/A01 (BOLA/BFLA):** `GestorGuard` no controller inteiro `/api/v1/admin/*` + bloqueio de impersonação de `ADMIN`.
  - **A03 (Injection):** Zero `child_process.exec` com input do usuário; queries de tamanho do banco usam `prisma.$queryRaw` com template literal estático sem parâmetros interpolados.
  - **A07 (Identification & Auth Failures):** Step-up password check + rate-limit dedicado por gestor + revogação imediata de sessões ao editar credenciais/permissões.
  - **Container Hardening:** Sem `docker.sock`, sem SSH dentro do container, sem elevação de privilégios Linux.

## 6. Edge Cases & Modos de Falha
- `EC-01` (Duplo clique em limpeza ou deploy): bloqueado via `Idempotency-Key` + lock atômico em memória na API durante execução.
- `EC-02` (Exclusão de PDFs no `PURGE_SOFT_DELETED_NOTAS` ou `RESET_OPERATIONAL_NOTAS`): deleção de arquivos no disco ocorre somente **após** o `COMMIT` da transação no banco, ignorando `ENOENT` e validando `path.basename(key)` contra path traversal.
- `EC-03` (Sessão impersonada expirando após 15 min): o frontend detecta `impersonatedBy` expirado e restaura automaticamente a sessão `ADMIN` via refresh cookie `rt` original sem deslogar o gestor.
- `EC-04` (`GITHUB_DEPLOY_DISPATCH_TOKEN` ausente em ambiente local): UI exibe status `"Deploy remoto não configurado neste ambiente"` de forma amigável, sem erro 500.
- `EC-05` (`GRACEFUL_RESTART` em ambiente dev local `nest start --watch`): limpa caches sem derrubar o watcher quando `NODE_ENV !== 'production'`, ou sinaliza reinício apenas em produção.

## 7. Critérios de Aceite & Matriz TDD (Gherkin)
### `AC-01`: Bloqueio RBAC estrito para não-gestores e fornecedores
- **Test Target:** `apps/api/test/admin-panel.spec.ts`
- **Given** um usuário autenticado com perfil `FORNECEDOR` ou `ADMIN` com `isGestor = false`
- **When** tenta acessar qualquer rota `/api/v1/admin/*` ou `DELETE /api/v1/usuarios/:id`
- **Then** recebe `403 Forbidden` e nenhuma mutação ocorre.

### `AC-02`: Consulta de auditoria filtrada por usuário autor e sem vazamento de PII/PHI
- **Test Target:** `apps/api/test/admin-panel.spec.ts`
- **Given** múltiplos eventos registrados em `auditoria` por diferentes usuários
- **When** o gestor consulta `GET /api/v1/admin/auditoria?usuarioId=<id>`
- **Then** recebe apenas ações daquele usuário + `resumoPorUsuario`, com e-mail mascarado, `ipHashCurto` e nenhum campo PHI/token em `detalhe`.

### `AC-03`: Exclusão segura de usuário (Hard Delete vs. Anonimização LGPD) e proteção do último gestor
- **Test Target:** `apps/api/test/admin-panel.spec.ts`
- **Given** um usuário sem vínculos e outro usuário com registros em `auditoria`
- **When** o gestor executa `DELETE /api/v1/usuarios/:id` com `senhaAtualAdmin` válida
- **Then** o primeiro é removido fisicamente (`HARD_DELETED`), o segundo é anonimizado e desativado com sessões revogadas (`ANONYMIZED_LGPD`), e tentativas de auto-exclusão ou remoção do último gestor retornam `409 Conflict`.

### `AC-04`: Impersonação restrita a FORNECEDOR e auditada
- **Test Target:** `apps/api/test/admin-panel.spec.ts`
- **Given** um gestor autenticado informando `senhaAtualAdmin` correta
- **When** chama `POST /api/v1/admin/impersonate/:fornecedorUserId`
- **Then** recebe JWT de 15 minutos com `impersonatedBy`, grava `ADMIN_IMPERSONATION_STARTED` em `auditoria`, e chamadas equivalentes contra um alvo `ADMIN` retornam `403 Forbidden`.

### `AC-05`: Inventário e limpeza granular do banco preservando auditoria imutável
- **Test Target:** `apps/api/test/admin-panel.spec.ts`
- **Given** sessões expiradas, registros de idempotência vencidos e notas em soft-delete
- **When** o gestor executa `POST /api/v1/admin/db/cleanup` com `senhaAtualAdmin` e `fraseConfirmacao` válidas
- **Then** apenas os registros do escopo selecionado são limpos, `auditoria` permanece 100% preservada + acrescida do evento `ADMIN_DB_CLEANUP`, e senha incorreta retorna `401`.

### `AC-06`: Guardrail do script `deploy-fast.sh` bloqueando mudanças sensíveis
- **Test Target:** `apps/api/test/deploy-fast-guard.spec.ts`
- **Given** uma lista de arquivos alterados entre `.last_deployed_sha` e `HEAD`
- **When** a lista contém qualquer arquivo em `apps/api/prisma/`, `apps/api/src/auth/`, `infra/` ou `docker-compose.deploy.yml`
- **Then** a validação de escopo não sensível rejeita o deploy rápido exigindo `infra/deploy.sh` completo.

### `AC-07`: Interface `/admin` com 4 abas, presença online, banner de visualização como fornecedor e zero jargão técnico indevido
- **Test Target:** `apps/web/test/admin-ui.spec.ts`
- **Given** o painel `/admin` no frontend
- **When** renderizado para gestor administrador
- **Then** apresenta as abas `Auditoria & Logs`, `Banco de Dados`, `Usuários & Sessões` (com badges `Online`, `Ativo`, `Inativo` e botão `Encerrar sessões`) e `Operações`, modais de confirmação com senha + frase de segurança, e banner global para encerrar visualização como fornecedor.

### `AC-08`: Monitoramento de usuários online/ativos e revogação remota de sessões
- **Test Target:** `apps/api/test/admin-panel.spec.ts`
- **Given** usuários autenticados com atividade nos últimos 5 minutos e sessões abertas em `sessoes_autenticacao`
- **When** o gestor consulta `GET /api/v1/admin/usuarios/presenca` e aciona `POST /api/v1/admin/sessoes/revogar/:usuarioId`
- **Then** a listagem classifica corretamente `ONLINE`, `RECENTE_24H` e `OFFLINE` (com throttle de escrita de 60s), e após a revogação o refresh token do alvo passa a falhar com `401` e `ADMIN_SESSOES_REVOGADAS` fica registrado em `auditoria`.
