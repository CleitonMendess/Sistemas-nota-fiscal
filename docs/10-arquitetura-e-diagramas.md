# 10 — Arquitetura e Diagramas do Sistema (Padrão SDD)

> Documento normativo de visualização arquitetural derivado de [`.specs/003-sistema-notas-opme-completo/SPEC.md`](../.specs/003-sistema-notas-opme-completo/SPEC.md). Todos os diagramas refletem exatamente o código implementado em `apps/api`, `apps/web`, `packages/shared` e `docker-compose.deploy.yml`.

---

## 1. Arquitetura de Containers e Rede (Produção VPS)

```mermaid
flowchart TB
    User["Usuário (Admin / Gestor OPME / Fornecedor)"] -->|"HTTPS :443 (/opmenfe)"| Traefik["Traefik Reverse Proxy\n(TLS DuckDNS + Secure Headers + Rate Limit Login 5 req/min)"]

    subgraph DockerHost["Docker Network: traefik_proxy & internal"]
        Traefik -->|"HTTP :3000"| Web["opme-web\nNext.js App Router + Tailwind\n(apps/web)"]
        Web -->|"Proxy interno /api/v1 -> :3333"| Api["opme-api\nNestJS + Helmet + Zod + Prisma\n(apps/api)"]
        Api -->|"TCP :5432 (rede internal)"| Db[("opme-db\nPostgreSQL 16-alpine\nVolume: opme_postgres_data")]
        Api -->|"Leitura / Escrita PDF"| Uploads[("Volume: opme_uploads_data\n/app/apps/api/uploads")]
    end

    subgraph SharedPkg["Monorepo Shared (Build-time)"]
        Shared["@opme/shared\n(Zod Schemas + State Machine + Enums + CNPJ)"]
    end

    Shared -.-> Web
    Shared -.-> Api
```

---

## 2. Diagrama Entidade-Relacionamento (Modelo de Dados)

```mermaid
erDiagram
    Empresa ||--o{ Usuario : "possui"
    Empresa ||--o{ NotaFiscal : "emite (fornecedorId)"
    Empresa ||--o{ Auditoria : "escopo"
    Usuario ||--o{ SessaoAutenticacao : "autentica"
    Usuario ||--o{ Auditoria : "executa"
    Usuario ||--o{ NotaFiscal : "confere (conferidoPorId)"
    Usuario ||--o{ NotaFiscal : "exclui (excluidaPorId)"
    Usuario ||--o{ NotaObservacao : "escreve"
    Usuario ||--o{ Notificacao : "recebe"
    NotaFiscal ||--o{ NotaObservacao : "contem"
    NotaFiscal ||--o{ Notificacao : "origina"

    Empresa {
        uuid id PK
        string razao_social
        string cnpj UK
        enum tipo "HOSPITAL | FORNECEDOR"
        boolean status_ativo
    }

    Usuario {
        uuid id PK
        string nome
        string email UK
        string senha_hash
        enum perfil "ADMIN | FORNECEDOR"
        boolean is_gestor
        boolean ativo
        jsonb preferencias_ui
        uuid empresa_id FK
    }

    NotaFiscal {
        uuid id PK
        uuid fornecedor_id FK
        string hospital_local
        text paciente "AES-256-GCM (PHI)"
        text atendimento_codigo "AES-256-GCM (PHI)"
        string convenio
        string numero_guia
        date data_cirurgia
        string cirurgiao
        enum tipo_nota "VENDA_DIRETA | REMESSA"
        enum classificacao_nota "REPASSE | VENDA"
        string serie_nfe
        string numero_nfe
        string chave_acesso UK
        decimal valor_total
        enum status_pagamento
        boolean analisada_com_glosa
        decimal valor_glosa
        date data_previsao_pagamento
        date data_pagamento
        string pdf_storage_key
        uuid conferido_por_id FK
        timestamp excluida_em
        int versao
    }

    NotaObservacao {
        uuid id PK
        uuid nota_id FK
        uuid autor_id FK
        string texto
        timestamp created_at
    }

    Notificacao {
        uuid id PK
        uuid destinatario_id FK
        string origem_tipo
        uuid origem_nota_id FK
        string mensagem
        string preview
        string link
        timestamp lida_em
    }

    Auditoria {
        uuid id PK
        uuid usuario_id FK
        uuid empresa_id FK
        string acao
        string entidade
        string entidade_id
        jsonb detalhe
        string ip_hash
        timestamp created_at
    }

    SessaoAutenticacao {
        uuid id PK
        uuid usuario_id FK
        string family_id
        string token_hash UK
        timestamp expires_at
        timestamp absolute_expires_at
        timestamp revoked_at
    }

    IdempotenciaRegistro {
        uuid id PK
        string usuario_id
        string rota
        string chave
        string request_hash
        int response_status
        jsonb response_json
        timestamp expires_at
    }
```

---

## 3. Máquina de Estados da Nota Fiscal OPME

Fonte única de verdade: [`packages/shared/src/state-machine.ts`](../packages/shared/src/state-machine.ts).

```mermaid
stateDiagram-v2
    [*] --> PENDENTE: "POST /notas (Fornecedor ou Admin)"

    PENDENTE --> APRAZADA: "ADMIN (dataPrevisaoPagamento >= hoje)"
    PENDENTE --> EM_ANALISE_GLOSA: "ADMIN"
    PENDENTE --> REJEITADA: "ADMIN (motivo obrigatorio)"

    APROVADA --> APRAZADA: "ADMIN (legado)"
    APROVADA --> EM_ANALISE_GLOSA: "ADMIN (legado)"
    APROVADA --> PAGA: "ADMIN (legado)"
    APROVADA --> REJEITADA: "ADMIN (legado)"

    APRAZADA --> APRAZADA: "ADMIN (reaprazamento)"
    APRAZADA --> EM_ANALISE_GLOSA: "ADMIN"
    APRAZADA --> PAGA: "ADMIN (dataPagamento <= hoje)"
    APRAZADA --> REJEITADA: "ADMIN (motivo obrigatorio)"

    EM_ANALISE_GLOSA --> APRAZADA: "ADMIN"
    EM_ANALISE_GLOSA --> PAGA: "ADMIN (dataPagamento <= hoje)"
    EM_ANALISE_GLOSA --> REJEITADA: "ADMIN (motivo obrigatorio)"

    REJEITADA --> PENDENTE: "POST /notas/:id/reenvio (correcao atomica)"

    PAGA --> [*]: "Estado Terminal Imutavel (conferencia Gestor permitida)"
```

> **Regras complementares:**
> - **Soft Delete (`POST /notas/:id/excluir`):** Permitido para `ADMIN` (exceto `PAGA`) e para `FORNECEDOR` apenas quando `PENDENTE`.
> - **Conferência do Gestor (`POST /notas/:id/conferir`):** Exclusivo de `ADMIN` com `isGestor = true` em notas `APROVADA`, `APRAZADA`, `EM_ANALISE_GLOSA` ou `PAGA`.

---

## 4. Fluxo de Autenticação, Refresh Token Rotation e Rate Limit

```mermaid
sequenceDiagram
    actor U as Usuário
    participant T as Traefik
    participant A as opme-api (AuthController)
    participant R as LoginRateLimiterService
    participant DB as PostgreSQL (SessaoAutenticacao)

    U->>T: POST /opmenfe/api/v1/auth/login (email, senha)
    T->>T: Rate limit (5 req/min por IP)
    T->>A: Encaminha requisição
    A->>R: Verifica janela de tentativas por IP/e-mail
    alt Muitas tentativas
        A-->>U: 429 Too Many Requests + Header Retry-After
    else Credenciais válidas
        A->>DB: Cria SessaoAutenticacao (familyId, tokenHash)
        A->>DB: Registra Auditoria (LOGIN_SUCESSO, ip_hash)
        A-->>U: 201 Created { token (JWT), expiresIn, usuario } + Cookie rt (HttpOnly, SameSite=Strict)
    end

    Note over U,DB: Renovação de Sessão
    U->>A: POST /api/v1/auth/refresh (Cookie rt)
    A->>DB: Busca SessaoAutenticacao por sha256(rt)
    alt Token já revogado (detecção de reuso)
        A->>DB: Revoga toda a familyId
        A-->>U: 401 Unauthorized (limpa cookie rt)
    else Sessão válida
        A->>DB: Revoga token atual e cria novo na mesma familyId
        A-->>U: 201 Created { novo token } + novo Cookie rt
    end
```

---

## 5. Fluxo Ponta a Ponta: Importação DANFE, Emissão, Glosa e Conferência

```mermaid
sequenceDiagram
    actor F as Fornecedor
    actor A as Admin OPME
    actor G as Gestor OPME
    participant API as opme-api (NotasService)
    participant Crypto as PhiCryptoService (AES-256-GCM)
    participant DB as PostgreSQL

    F->>API: POST /notas/importar-pdf (DANFE PDF <= 10MB)
    API->>API: DanfePdfParserService extrai chave, serie, numero, valor
    API-->>F: Metadados extraídos + pdfStorageKey

    F->>API: POST /notas (Header Idempotency-Key)
    API->>Crypto: Cifra paciente e atendimentoCodigo
    API->>DB: Transação: cria NotaFiscal (PENDENTE) + Auditoria
    API-->>F: 201 Created (versao=1)

    A->>API: PATCH /notas/:id/status (APRAZADA, If-Match: 1, Idempotency-Key)
    API->>DB: Valida versao=1 -> atualiza para APRAZADA (versao=2) + Notificacao + Auditoria
    API-->>A: 200 OK

    opt Análise de Glosa de Material
        A->>API: PATCH /notas/:id/glosa (analisadaComGlosa=true, valorGlosa, If-Match: 2)
        API->>DB: Atualiza flag e valorGlosa (versao=3)
        API-->>A: 200 OK (valorFinal = valorTotal - valorGlosa)
    end

    A->>API: PATCH /notas/:id/status (PAGA, dataPagamento, If-Match: 3)
    API->>DB: Atualiza para PAGA (versao=4) + Notificacao + Auditoria
    API-->>A: 200 OK

    G->>API: POST /notas/:id/conferir (observacao)
    API->>DB: Registra conferidoPorId, conferidoEm + Auditoria (NOTA_CONFERIDA_GESTOR)
    API-->>G: 200 OK
```

---

## 6. Pipeline de Spec-Driven Development (SDD) e DAG

```mermaid
flowchart LR
    S["1. SPEC.md + dag.json\n(.specs/<slug>/)"] --> G{"2. Gate 0\nsdd_gate.py"}
    G -->|"Erro de schema / ciclo / colisao"| S
    G -->|"Exit Code 0"| R["3. TDD-Red\n(05-qa-test-engineer)"]
    R --> B1["4a. Build Backend\n(03-backend-dev)"]
    R --> B2["4b. Build Frontend\n(02-frontend-dev)"]
    B1 --> GR["5. TDD-Green\n(pnpm test / vitest)"]
    B2 --> GR
    GR --> SEC["6. Auditoria Zero-Trust & LGPD\n(04-sec-lgpd-auditor)"]
    SEC --> OPS["7. Ops / Docker / Release\n(06-devops-vps-git)"]
```
