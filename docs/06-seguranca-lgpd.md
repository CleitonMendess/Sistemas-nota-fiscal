# 06 — Segurança e LGPD

> Versão 1.0 · 2026-12-01 · Status: ✅ Aprovado
> Princípios-base: Constituição Art. II (segurança por padrão) e Art. III (LGPD).

---

## 1. Autenticação

| Item | Decisão |
|------|---------|
| Método | JWT Bearer, assinado HS256, exp 8h (FR-5) |
| Payload | `sub` (usuário), `perfil`, `empresaId` — nada de dados sensíveis |
| Hash de senha | bcrypt, cost ≥ 10 (FR-2); política mínima: 8 caracteres (recomendado 10+ com letras/números) |
| Login | Erro genérico "Credenciais inválidas" (não revela se e-mail existe) — US-01 |
| Rate limit | 5 tentativas/min por IP+e-mail; 429 com `Retry-After` |
| Revogação | Stateless + revalidação: `JwtAuthGuard` confere `usuario.ativo` e `empresa.statusAtivo` **a cada request** (RN-12, RN-11) |
| Logout | Descarte do token no cliente (sem blacklist na Fase 1; exp 8h limita janela) |

## 2. Autorização (RBAC)

- **Camadas:** UI esconde ações → Guard verifica papel na rota → Service verifica escopo/estado do recurso (defesa em profundidade).
- **Regras invioláveis:**
  - Fornecedor: escopo sempre `WHERE fornecedorId = token.empresaId`; parâmetros de query **nunca** ampliam escopo (RN-13).
  - Recurso de terceiro → 404, não 403 (RN-14).
  - Ações de status → ADMIN apenas (tabela de transições valida também o *estado*).
- **Testes obrigatórios** para cada endpoint: 200 ok, 401 sem token, 403 papel errado, payload inválido (Constituição Art. V.2).

## 3. Modelo de ameaças (resumido)

| Ameaça | Vetor | Mitigação |
|--------|-------|-----------|
| Acesso cruzado entre fornecedores | Manipular query/body/IDs | Escopo no service + testes de isolamento (T-037) |
| Escalação de papel | Payload/body com `perfil: ADMIN` | Papel/empresa vindos **só do token**; validação de enums |
| Força bruta no login | Tentativas repetidas | Rate limit + erro genérico + bcrypt lento |
| Injeção SQL | Inputs | Prisma com queries parametrizadas; sem SQL cru sem revisão |
| XSS | Conteúdo do usuário na UI | React escapa por padrão; sem `dangerouslySetInnerHTML` |
| CSRF | Requisições forjadas | Auth por header (não cookie de sessão) → CSRF não se aplica na Fase 1 |
| Fuga de dados em logs | Logging ingênuo | Sanitizador de logs (T-060): sem `paciente`, senhas, tokens |
| Nota paga alterada | Chamada direta à API | Máquina de estados no service + 409 (RN-02) |
| Enumeração de IDs UUID | Acesso direto a `/notas/:id` | 404 uniforme + escopo por token |

## 4. Transporte e headers

- HTTPS obrigatório fora do ambiente local; HSTS em produção.
- Helmet: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`.
- CORS: apenas a origem do frontend (`http://localhost:3000` em dev; domínio próprio em prod).
- Secrets (JWT_SECRET, DATABASE_URL) fora do código: `.env` local + cofre/variáveis em prod; `.env` no `.gitignore`.

## 5. LGPD — Lei 13.709/2018

### 5.1 Inventário de dados pessoais

| Dado | Titular | Sensível? | Finalidade | Base legal | Retenção | Acesso |
|------|---------|:---:|------------|------------|----------|--------|
| Nome, e-mail, hash de senha | Usuário | Não | Autenticação e contato | Execução de contrato | Enquanto vínculo + apagamento no desligamento | ADMIN, próprio usuário |
| CNPJ, razão social | Empresa | Não | Cadastro comercial | Execução de contrato | 5 anos (fiscal) | ADMIN + fornecedor (próprio) |
| **Nome do paciente, código de atendimento** | Paciente | **Sim (saúde)** | Vincular nota à cirurgia para conferência financeira | Legítimo interesse do hospital como controlador; sistema atua na operação | 5 anos (fiscal) | Somente autenticados com permissão (ADMIN + fornecedor dono da nota) |
| Nome do cirurgião | Cirurgião | Não | Conferência clínico-financeira | Execução de contrato | 5 anos | Autenticados com permissão |
| Valores, status | Empresa | Não | Gestão financeira | Execução de contrato | 5 anos | Conforme matriz de permissões |

### 5.2 Medidas técnicas (obrigatórias)

1. Dado sensível (`paciente`) nunca em: logs, mensagens de erro, URLs, analytics.
2. Exibição do paciente somente em telas autenticadas; máscara parcial na listagem (ex.: `J***o`) é opcional e configurável.
3. Toda exportação futura (Fase 2) exigirá autenticação + registro em auditoria.
4. Minimização: apenas os campos necessários ao fluxo financeiro são coletados.

### 5.3 Direitos do titular

- O hospital (controlador) responde aos direitos de acesso/correção/eliminação; o sistema fornece a trilha de onde o dado está (tabelas + auditoria).
- Usuário desligado: conta **inativada** (RN-16), mantendo integridade da trilha financeira.

### 5.4 Incidentes

Plano mínimo: detectar (logs/alertas) → conter (revogar credenciais, bloquear acesso) → comunicar (ANPD + titulares quando aplicável, em até 2 dias úteis internamente) → registrar em auditoria → revisar causa raiz.

## 6. Checklist de segurança por release

- [ ] 100% das rotas protegidas com Guard + teste 401/403
- [ ] Teste de isolamento cross-empresa verde (T-037)
- [ ] Sanitização de logs verificada (sem paciente/senha/token)
- [ ] Dependências sem vulnerabilidades críticas (`npm audit`)
- [ ] Rate limit ativo no login
- [ ] Secrets fora do repositório
- [ ] Backup/restauração testado (antes do go-live)
