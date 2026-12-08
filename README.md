<div align="center">

# 🏥 Sistema de Gestão de Notas Fiscais OPME

### Rede Medical

Plataforma web para **controle, aprovação e acompanhamento financeiro** de Notas Fiscais de Órteses, Próteses e Materiais Especiais (OPME), conectando a administração hospitalar e os fornecedores em um fluxo de faturamento transparente e seguro.

![Status](https://img.shields.io/badge/status-em%20desenvolvimento-yellow)
![Node](https://img.shields.io/badge/node-%3E%3D18-339933?logo=node.js&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)
![Tailwind](https://img.shields.io/badge/Tailwind-06B6D4?logo=tailwindcss&logoColor=white)

</div>

---

## 📑 Índice

- [Visão geral](#-visão-geral)
- [Documentação](#-documentação-ler-antes-de-desenvolver)
- [Funcionalidades](#-funcionalidades)
- [Perfis e permissões](#-perfis-e-permissões)
- [Arquitetura](#-arquitetura)
- [Fluxos do sistema](#-fluxos-do-sistema)
- [Stack tecnológica](#-stack-tecnológica)
- [Modelo de dados](#️-modelo-de-dados)
- [API](#️-api)
- [Estrutura de pastas](#-estrutura-de-pastas)
- [Como rodar localmente](#️-como-rodar-localmente)
- [Variáveis de ambiente](#-variáveis-de-ambiente)
- [Scripts úteis](#-scripts-úteis)
- [Segurança e LGPD](#-segurança-e-lgpd)
- [Testes](#-testes)
- [Roadmap](#️-roadmap)
- [Contribuindo](#-contribuindo)
- [Licença](#-licença)

---

## 🎯 Visão geral

No fluxo de OPME, o hospital compra e utiliza materiais de fornecedores em cirurgias, seja por **venda direta** ou por **remessa em consignação**. Hoje o acompanhamento das notas costuma ser feito por e-mail e planilhas, o que gera retrabalho, glosas e falta de visibilidade sobre o que foi aprovado e pago.

Este sistema centraliza o processo:

| Problema | Solução |
|---|---|
| Notas espalhadas em e-mail e planilhas | Cadastro único, com histórico por nota |
| Fornecedor sem visibilidade do pagamento | Painel próprio com status em tempo real |
| Hospital sem visão financeira consolidada | Painel com contas a pagar, pagas e pendentes |
| Acesso indevido a dados de outros fornecedores | Isolamento por empresa e controle de perfis (RBAC) |

---

## 📚 Documentação (ler antes de desenvolver)

- **SDD (Spec-Driven Development — Fonte Normativa):** [`.specs/003-sistema-notas-opme-completo/SPEC.md`](.specs/003-sistema-notas-opme-completo/SPEC.md) e [`dag.json`](.specs/003-sistema-notas-opme-completo/dag.json)
- **Diagramas de Arquitetura e Fluxos (Mermaid):** [`docs/10-arquitetura-e-diagramas.md`](docs/10-arquitetura-e-diagramas.md)
- **Documentação completa:** [`docs/README.md`](docs/README.md) — Visão do produto · Requisitos · Fluxos e UX · Modelo de dados · Contrato da API · Segurança e LGPD · Plano de testes · Riscos e roadmap · ADRs · Diagramas SDD

---

## 🚀 Funcionalidades

### 🛡️ Módulo Admin (Hospital)

- **Gestão de Empresas:** cadastro, ativação e inativação de fornecedores (Razão Social e CNPJ).
- **Gestão de Usuários:** controle de acesso para equipe interna e representantes dos fornecedores.
- **Painel Financeiro:** visão geral de contas a pagar, valores pagos e notas pendentes.
- **Aprovação de Notas:** mudança de status das notas enviadas (`Pendente ➔ Aprovada ➔ Paga`), com opção de rejeição.

### 🏢 Módulo Fornecedor

- **Emissão de Notas:** formulário dedicado para registro de notas de faturamento direto ou remessa em consignação.
- **Histórico Próprio:** acompanhamento do status de pagamento exclusivamente das suas próprias notas.
- **Anexo de Documentos:** upload do arquivo XML/PDF da NF-e *(expansão futura)*.

---

## 🔐 Perfis e permissões

```mermaid
flowchart LR
    subgraph Perfis
        A[👤 ADMIN<br/>Hospital]
        F[👤 FORNECEDOR<br/>Empresa parceira]
    end

    A --> A1[Gerir empresas]
    A --> A2[Gerir usuários]
    A --> A3[Ver todas as notas]
    A --> A4[Aprovar / Rejeitar / Pagar]
    A --> A5[Painel financeiro]

    F --> F1[Emitir notas]
    F --> F2[Ver apenas as próprias notas]
    F --> F3[Anexar XML/PDF - futuro]
```

| Ação | ADMIN | FORNECEDOR |
|---|:---:|:---:|
| Login | ✅ | ✅ |
| Listar / cadastrar empresas | ✅ | ❌ |
| Gerenciar usuários | ✅ | ❌ |
| Criar nota fiscal | ❌ | ✅ |
| Listar notas | ✅ todas | ✅ só as suas |
| Alterar status da nota | ✅ | ❌ |
| Painel financeiro | ✅ | ❌ |

---

## 🧱 Arquitetura

```mermaid
flowchart TB
    subgraph Cliente
        U1[Admin - Hospital]
        U2[Fornecedor]
    end

    subgraph Frontend["Frontend (Next.js + Tailwind)"]
        UI[Páginas e componentes]
        AUTHFE[Guarda de rotas por perfil]
    end

    subgraph Backend["Backend (Node.js + Express/NestJS)"]
        MW[Middleware JWT + RBAC]
        CTRL[Controllers]
        SVC[Services / Regras de negócio]
        ORM[Prisma ORM]
    end

    DB[(PostgreSQL)]
    FS[(Storage de PDFs DANFE<br/>opme_uploads_data)]

    U1 --> UI
    U2 --> UI
    UI --> AUTHFE
    AUTHFE -->|HTTPS / JSON| MW
    MW --> CTRL
    CTRL --> SVC
    SVC --> ORM
    ORM --> DB
    SVC -.-> FS
```

---

## 🔄 Fluxos do sistema

### Ciclo de vida da nota fiscal

```mermaid
stateDiagram-v2
    [*] --> PENDENTE: Fornecedor/Admin emite a nota
    PENDENTE --> APRAZADA: Admin apraza pagamento
    PENDENTE --> EM_ANALISE_GLOSA: Admin envia p/ análise de glosa
    PENDENTE --> REJEITADA: Admin rejeita (com motivo)
    APRAZADA --> APRAZADA: Admin reapraza
    APRAZADA --> EM_ANALISE_GLOSA: Admin envia p/ análise de glosa
    APRAZADA --> PAGA: Admin liquida (PAGA)
    APRAZADA --> REJEITADA: Admin rejeita
    EM_ANALISE_GLOSA --> APRAZADA: Admin apraza após análise
    EM_ANALISE_GLOSA --> PAGA: Admin liquida (PAGA)
    EM_ANALISE_GLOSA --> REJEITADA: Admin rejeita
    REJEITADA --> PENDENTE: Reenvio atômico com correção
    PAGA --> [*]: Imutável (conferência Gestor OPME permitida)
```

### Autenticação

```mermaid
sequenceDiagram
    actor U as Usuário
    participant FE as Frontend
    participant API as API
    participant DB as PostgreSQL

    U->>FE: Informa e-mail e senha
    FE->>API: POST /auth/login
    API->>DB: Busca usuário por e-mail
    DB-->>API: Usuário + senha_hash
    API->>API: Valida senha (hash)
    alt Credenciais válidas
        API-->>FE: 200 + token JWT (perfil, empresa_id)
        FE->>FE: Armazena token e redireciona por perfil
    else Credenciais inválidas
        API-->>FE: 401 Unauthorized
    end
```

### Emissão e aprovação de uma nota

```mermaid
sequenceDiagram
    actor F as Fornecedor
    actor A as Admin (Hospital)
    participant API as API
    participant DB as PostgreSQL

    F->>API: POST /notas (JWT FORNECEDOR)
    API->>API: Valida perfil e payload
    API->>DB: Insere nota (status PENDENTE, fornecedor_id do token)
    DB-->>API: Nota criada
    API-->>F: 201 Created

    A->>API: GET /notas (JWT ADMIN)
    API->>DB: Busca todas as notas
    API-->>A: Lista completa

    A->>API: PATCH /notas/:id/status {APROVADA}
    API->>DB: Atualiza status
    API-->>A: 200 OK

    A->>API: PATCH /notas/:id/status {PAGA}
    API->>DB: Atualiza status
    API-->>A: 200 OK

    F->>API: GET /notas (JWT FORNECEDOR)
    API->>DB: Busca notas WHERE fornecedor_id = empresa do token
    API-->>F: Apenas as notas do fornecedor (status PAGA)
```

### Visão geral da jornada

```mermaid
journey
    title Jornada de uma nota fiscal OPME
    section Fornecedor
      Realiza login: 5: Fornecedor
      Emite a nota (venda direta ou remessa): 4: Fornecedor
      Acompanha o status: 5: Fornecedor
    section Hospital
      Revisa a nota recebida: 4: Admin
      Aprova ou rejeita: 4: Admin
      Registra o pagamento: 5: Admin
```

---

## 💻 Stack tecnológica

| Camada | Tecnologia | Motivo |
|---|---|---|
| Frontend | **React.js com Next.js** (alternativa: Vue.js) | Performance, rotas e SSR |
| Estilização | **Tailwind CSS** (alternativa: Material-UI) | Interfaces limpas e responsivas |
| Backend | **Node.js com Express ou NestJS** (alternativa: Python + FastAPI) | Ecossistema maduro e produtividade |
| Banco de dados | **PostgreSQL** | Relacional, ideal para sistemas financeiros |
| ORM | **Prisma ORM** | Comunicação tipada entre Node.js e PostgreSQL |
| Autenticação | **JWT** | Controle de rotas Admin vs Fornecedor |

> A stack é uma **sugestão**. Decisões definitivas ficam registradas nos ADRs em [`docs/`](docs/README.md).

---

## 🗄️ Modelo de dados

```mermaid
erDiagram
    EMPRESAS ||--o{ USUARIOS : possui
    EMPRESAS ||--o{ NOTAS_FISCAIS : emite

    EMPRESAS {
        uuid id PK
        string razao_social
        string cnpj UK
        enum tipo "HOSPITAL | FORNECEDOR"
        boolean status_ativo
        timestamp created_at
    }

    USUARIOS {
        uuid id PK
        string nome
        string email UK
        string senha_hash
        enum perfil "ADMIN | FORNECEDOR"
        uuid empresa_id FK
    }

    NOTAS_FISCAIS {
        uuid id PK
        uuid fornecedor_id FK
        string hospital_local
        string paciente
        string atendimento_codigo
        string convenio
        date data_cirurgia
        string cirurgiao
        enum tipo_nota "VENDA_DIRETA | REMESSA"
        string numero_nfe
        date data_emissao
        decimal valor_total
        date vencimento
        string mes_referencia
        enum status_pagamento "PENDENTE | APROVADA | PAGA | REJEITADA"
    }
```

### 1. Tabela `Empresas`
Armazena os hospitais e os fornecedores.

| Campo | Tipo | Observação |
|---|---|---|
| `id` | UUID | Primary Key |
| `razao_social` | String | |
| `cnpj` | String | Unique |
| `tipo` | Enum | `HOSPITAL`, `FORNECEDOR` |
| `status_ativo` | Boolean | |
| `created_at` | Timestamp | |

### 2. Tabela `Usuarios`
Acessos ao sistema.

| Campo | Tipo | Observação |
|---|---|---|
| `id` | UUID | Primary Key |
| `nome` | String | |
| `email` | String | Unique |
| `senha_hash` | String | Nunca armazenar senha em texto puro |
| `perfil` | Enum | `ADMIN`, `FORNECEDOR` |
| `empresa_id` | UUID | Foreign Key ➔ `Empresas` |

### 3. Tabela `NotasFiscais`
O coração do sistema.

| Campo | Tipo | Observação |
|---|---|---|
| `id` | UUID | Primary Key |
| `fornecedor_id` | UUID | Foreign Key ➔ `Empresas` |
| `hospital_local` | String | |
| `paciente` | String | Dado pessoal (ver [LGPD](#-segurança-e-lgpd)) |
| `atendimento_codigo` | String | |
| `convenio` | String | |
| `data_cirurgia` | Date | |
| `cirurgiao` | String | |
| `tipo_nota` | Enum | `VENDA_DIRETA`, `REMESSA` |
| `numero_nfe` | String | |
| `data_emissao` | Date | |
| `valor_total` | Decimal | Usar `Decimal`, não `Float`, para valores monetários |
| `vencimento` | Date | |
| `mes_referencia` | String | |
| `status_pagamento` | Enum | `PENDENTE`, `APROVADA`, `PAGA`, `REJEITADA` |

---

## 🛣️ API

Base URL local: `http://localhost:3333`

> Todas as rotas, exceto `/auth/login`, exigem o header `Authorization: Bearer <token>`.

| Módulo | Método | Rota | Descrição | Acesso |
|---|---|---|---|---|
| Auth | `POST` | `/auth/login` | Autentica usuário e retorna o token JWT | Público |
| Empresas | `GET` | `/empresas` | Lista todas as empresas | Admin |
| Empresas | `POST` | `/empresas` | Cadastra nova empresa | Admin |
| Notas | `POST` | `/notas` | Cria uma nova nota fiscal | Fornecedor |
| Notas | `GET` | `/notas` | Lista notas (Admin vê todas; Fornecedor vê só as suas) | Admin / Fornecedor |
| Notas | `PATCH` | `/notas/:id/status` | Atualiza o status da nota (aprovada, paga, rejeitada) | Admin |

### Exemplos

**Login**

```http
POST /auth/login
Content-Type: application/json

{
  "email": "fornecedor@empresa.com",
  "senha": "********"
}
```

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "usuario": { "id": "uuid", "nome": "Maria", "perfil": "FORNECEDOR" }
}
```

**Criar nota**

```http
POST /notas
Authorization: Bearer <token>
Content-Type: application/json

{
  "hospital_local": "Hospital Central",
  "paciente": "Nome do Paciente",
  "atendimento_codigo": "ATD-00123",
  "convenio": "Convênio X",
  "data_cirurgia": "2026-11-20",
  "cirurgiao": "Dr. Fulano",
  "tipo_nota": "VENDA_DIRETA",
  "numero_nfe": "000123456",
  "data_emissao": "2026-11-25",
  "valor_total": 12850.90,
  "vencimento": "2026-12-25",
  "mes_referencia": "2026-11"
}
```

**Atualizar status**

```http
PATCH /notas/7c1f.../status
Authorization: Bearer <token>
Content-Type: application/json

{ "status_pagamento": "APROVADA" }
```

### Códigos de resposta

| Código | Significado |
|---|---|
| `200` / `201` | Sucesso / Criado |
| `400` | Payload inválido |
| `401` | Não autenticado |
| `403` | Sem permissão para o perfil |
| `404` | Recurso não encontrado |
| `409` | Conflito (ex.: CNPJ ou e-mail já cadastrado) |

---

## 📁 Estrutura de pastas

> Estrutura sugerida; ajuste conforme o plano técnico em `specs/`.

```
Sistemas-nota-fiscal/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── migrations/
│   ├── src/
│   │   ├── modules/
│   │   │   ├── auth/
│   │   │   ├── empresas/
│   │   │   ├── usuarios/
│   │   │   └── notas/
│   │   ├── middlewares/      # JWT, RBAC, tratamento de erros
│   │   ├── config/
│   │   └── server.ts
│   ├── .env.example
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── app/              # rotas (Admin / Fornecedor)
│   │   ├── components/
│   │   ├── services/         # chamadas à API
│   │   └── hooks/
│   ├── .env.example
│   └── package.json
├── docs/                     # documentação completa
├── specs/                    # Spec-Driven Development
├── docker-compose.yml
└── README.md
```

---

## ⚙️ Como rodar localmente

### Pré-requisitos

- [Node.js](https://nodejs.org/) v18+
- [PostgreSQL](https://www.postgresql.org/) (ou Docker para rodar o banco em container)
- [Git](https://git-scm.com/)

### Passo a passo

**1. Clone o repositório**

```bash
git clone https://github.com/seu-usuario/opme-sys.git
cd opme-sys
```

**2. Suba o banco (opção com Docker)**

```bash
docker run --name opme-db \
  -e POSTGRES_USER=user \
  -e POSTGRES_PASSWORD=password \
  -e POSTGRES_DB=opme \
  -p 5432:5432 -d postgres:16
```

**3. Configure o Backend**

```bash
cd backend
npm install
cp .env.example .env        # edite com a URL do banco e o segredo JWT
npx prisma migrate dev      # cria as tabelas no banco
npm run dev                 # inicia o servidor na porta 3333
```

**4. Configure o Frontend**

```bash
cd ../frontend
npm install
cp .env.example .env        # aponte para a URL da API
npm run dev                 # inicia a interface na porta 3000
```

**5. Acesse**

| Serviço | URL |
|---|---|
| Frontend | http://localhost:3000 |
| API | http://localhost:3333 |

---

## 🔑 Variáveis de ambiente

**`backend/.env`**

```env
DATABASE_URL="postgresql://user:password@localhost:5432/opme"
JWT_SECRET="troque-por-um-segredo-longo-e-aleatorio"
JWT_EXPIRES_IN="8h"
PORT=3333
```

**`frontend/.env`**

```env
NEXT_PUBLIC_API_URL="http://localhost:3333"
```

> ⚠️ Nunca faça commit do arquivo `.env`. Mantenha apenas o `.env.example` versionado.

---

## 🧰 Scripts úteis

| Comando | Onde | O que faz |
|---|---|---|
| `npm run dev` | backend / frontend | Inicia em modo desenvolvimento |
| `npm run build` | backend / frontend | Gera build de produção |
| `npm test` | backend / frontend | Executa os testes |
| `npx prisma migrate dev` | backend | Cria/aplica migrations |
| `npx prisma studio` | backend | Interface visual do banco |

---

## 🔒 Segurança e LGPD

O sistema manipula dados pessoais (nome do paciente, código de atendimento) e financeiros. Diretrizes:

- **Senhas:** armazenadas apenas como hash (bcrypt/argon2).
- **JWT:** expiração curta, segredo forte e validação em toda rota protegida.
- **RBAC:** o perfil e a empresa vêm **do token**, nunca do corpo da requisição. O fornecedor só enxerga notas do próprio `fornecedor_id`.
- **Validação:** todo payload validado no backend (ex.: Zod ou class-validator).
- **Transporte:** HTTPS obrigatório em produção; CORS restrito ao domínio do frontend.
- **Dados pessoais:** coletar o mínimo necessário, definir prazo de retenção e evitar dados do paciente em logs.
- **Auditoria:** registrar quem alterou o status de cada nota e quando *(ver roadmap)*.

Detalhes completos em [`docs/`](docs/README.md) (Segurança e LGPD).

---

## 🧪 Testes

| Nível | Foco | Sugestão de ferramenta |
|---|---|---|
| Unitário | Regras de negócio e transições de status | Jest / Vitest |
| Integração | Rotas da API + banco | Supertest + banco de teste |
| E2E | Fluxos: login, emitir nota, aprovar, pagar | Playwright / Cypress |

Casos críticos a cobrir:

- Fornecedor **não** acessa notas de outro fornecedor.
- Fornecedor **não** altera status de nota.
- Transições de status inválidas são bloqueadas (ex.: `PENDENTE ➔ PAGA`).
- CNPJ e e-mail duplicados retornam `409`.

---

## 🗺️ Roadmap

```mermaid
gantt
    title Roadmap sugerido
    dateFormat  YYYY-MM-DD
    axisFormat  %b/%y

    section MVP
    Autenticação e perfis (JWT/RBAC)     :a1, 2026-12-01, 14d
    Gestão de empresas e usuários        :a2, after a1, 14d
    Emissão e listagem de notas          :a3, after a2, 14d
    Aprovação e fluxo de status          :a4, after a3, 10d
    Painel financeiro                    :a5, after a4, 10d

    section Expansão
    Upload de XML/PDF da NF-e            :b1, after a5, 14d
    Histórico e auditoria de status      :b2, after b1, 10d
    Notificações por e-mail              :b3, after b2, 10d
    Relatórios e exportação (CSV/PDF)    :b4, after b3, 14d
```

> As datas são ilustrativas; ajuste conforme o planejamento real.

**Checklist**

- [x] Documentação e especificação (SDD)
- [ ] Autenticação JWT com perfis Admin/Fornecedor
- [ ] CRUD de empresas e usuários
- [ ] Emissão de notas (venda direta e remessa)
- [ ] Aprovação e pagamento de notas
- [ ] Painel financeiro
- [ ] Upload de XML/PDF da NF-e
- [ ] Histórico de alterações (auditoria)
- [ ] Notificações por e-mail
- [ ] Relatórios exportáveis

---

## 🤝 Contribuindo

1. Leia o [`specs/README.md`](specs/README.md) e o [`docs/README.md`](docs/README.md).
2. Crie uma branch a partir da principal: `git checkout -b feat/minha-feature`
3. Siga o padrão de commits ([Conventional Commits](https://www.conventionalcommits.org/pt-br/)): `feat:`, `fix:`, `docs:`, `refactor:`, `test:`
4. Garanta que os testes passam: `npm test`
5. Abra um Pull Request descrevendo o que mudou e por quê.

---

## 📄 Licença

Defina a licença do projeto (ex.: MIT) e adicione o arquivo `LICENSE` na raiz.
