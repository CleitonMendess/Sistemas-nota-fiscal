# 06 — Segurança e LGPD (Zero-Trust)

> Versão 2.0 · 2026-12-08 · Status: ✅ Atualizado conforme implementação e `.specs/003-sistema-notas-opme-completo/SPEC.md`

---

## 1. Autenticação e Gestão de Sessão

| Item | Implementação Real |
|---|---|
| Access Token | JWT Bearer (armazenado em memória no cliente), expiração curta |
| Refresh Token | Token opaco em cookie `HttpOnly; SameSite=Strict; Secure` (em produção), path restrito a `/api/v1/auth` |
| Rotação e Detecção de Reuso | Tabela `sessoes_autenticacao` com `family_id` e `token_hash` (SHA-256). Reuso de token revogado invalida toda a família |
| Hash de senha | `bcrypt` |
| Rate limit | `LoginRateLimiterService` na API + middleware `opmenfe-login-limit` no Traefik (5 req/min, burst 5) |
| Revalidação de status | `JwtAuthGuard` valida usuário ativo e empresa ativa |

---

## 2. Autorização (RBAC & Anti-IDOR)

- **Perfis:** `ADMIN` (hospital), `ADMIN` com `isGestor = true` (Gestor OPME — conferência final), `FORNECEDOR` (restrito ao próprio `empresaId`).
- **Isolamento Multi-Tenant:** Toda query de `FORNECEDOR` força `fornecedorId = user.empresaId`. Tentativa de acesso a nota de outro fornecedor retorna `404 Not Found` para evitar enumeração de IDs (anti-BOLA/IDOR).

---

## 3. Proteção de Dados Pessoais e Sensíveis (LGPD)

| Classificação | Campos | Proteção Aplicada |
|---|---|---|
| **PHI (Saúde — Art. 11º)** | `paciente`, `atendimento_codigo` | Cifrados em repouso com **AES-256-GCM** (`PhiCryptoService`) e chaves versionadas (`PHI_ENCRYPTION_KEYS`) |
| **PHI (Saúde — Art. 11º)** | `convenio`, `numero_guia`, `data_cirurgia` | Acesso restrito por RBAC; nome do paciente **omitido** dos relatórios XLSX/PDF |
| **PII (Pessoal — Art. 7º)** | `usuarios.nome`, `usuarios.email`, `cirurgiao` | Validação estrita e acesso autenticado |
| **Trilha de Auditoria** | `auditoria.ip_hash` | IP do cliente armazenado exclusivamente como hash com `AUDIT_IP_PEPPER` |

---

## 4. Hardening de Infraestrutura & Transporte

- **API (`main.ts`):** `helmet()`, `cookieParser()`, `CORS` restrito a origens configuradas, validação estrita com `ZodValidationPipe` (`.strict()` rejeita campos extras).
- **Rede & Proxy (`docker-compose.deploy.yml`):** `opme-db` e `opme-api` isolados na rede `internal` sem portas publicadas no host; apenas `opme-web` conecta à rede `traefik_proxy` com TLS e `secure-headers@file`.
