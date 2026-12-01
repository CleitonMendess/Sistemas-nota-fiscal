# Sistemas-nota-fiscal
Sistema de nota fiscal


# Sistema de Gestão de Notas Fiscais OPME (Rede Medical)

Plataforma web para controle, aprovação e acompanhamento financeiro de Notas Fiscais de Órteses, Próteses e Materiais Especiais (OPME). O sistema conecta a administração hospitalar e as empresas fornecedoras em um fluxo de faturamento transparente e seguro.

## 📚 Documentação (ler antes de desenvolver)

* **SDD (Spec-Driven Development):** [`specs/README.md`](specs/README.md) — [Constituição](specs/constitution.md) · [Especificação 001](specs/001-gestao-notas-opme/spec.md) · [Plano técnico](specs/001-gestao-notas-opme/plan.md) · [Tarefas](specs/001-gestao-notas-opme/tasks.md)
* **Documentação completa:** [`docs/README.md`](docs/README.md) — [Visão do produto](docs/01-visao-geral-produto.md) · [Requisitos](docs/02-levantamento-requisitos.md) · [Fluxos e UX](docs/03-fluxos-e-ux.md) · [Modelo de dados](docs/04-modelo-dados.md) · [Contrato da API](docs/05-contrato-api.md) · [Segurança e LGPD](docs/06-seguranca-lgpd.md) · [Plano de testes](docs/07-plano-testes.md) · [Riscos e roadmap](docs/08-riscos-roadmap.md) · [ADRs](docs/09-adrs.md)

## 🚀 Funcionalidades

### 🛡️ Módulo Admin (Hospital)

* **Gestão de Empresas:** Cadastro, ativação e inativação de fornecedores (Razão Social e CNPJ).
* **Gestão de Usuários:** Controle de acesso para equipe interna e representantes dos fornecedores.
* **Painel Financeiro:** Visão geral de contas a pagar, valores pagos e notas pendentes.
* **Aprovação de Notas:** Mudança de status das notas enviadas (Pendente ➔ Aprovada ➔ Paga).

### 🏢 Módulo Fornecedor

* **Emissão de Notas:** Formulário dedicado para registro de notas de faturamento direto ou remessa em consignação.
* **Histórico Próprio:** Acompanhamento do status de pagamento exclusivamente das suas próprias notas.
* **Anexo de Documentos:** Upload do arquivo XML/PDF da NFe (Expansão futura).

---

## 💻 Stack Tecnológica Sugerida

Para construir este sistema com a interface moderna demonstrada nos protótipos, a seguinte stack é recomendada:

* **Frontend:** React.js (com Next.js para melhor performance) ou Vue.js.
* **Estilização:** Tailwind CSS (excelente para criar interfaces limpas e responsivas como a da *Rede Medical*) ou Material-UI.
* **Backend:** Node.js com Express ou NestJS (alternativa: Python com FastAPI).
* **Banco de Dados:** PostgreSQL (Relacional, ideal para sistemas financeiros e de faturamento).
* **ORM (Mapeamento de Dados):** Prisma ORM (facilita a comunicação entre o Node.js e o PostgreSQL).
* **Autenticação:** JWT (JSON Web Tokens) para controle de rotas Admin vs Fornecedor.

---

## 🗄️ Estrutura do Banco de Dados (Modelagem Básica)

Aqui estão as tabelas principais que você precisará criar no seu banco de dados:

### 1. Tabela `Empresas`

Armazena os hospitais e os fornecedores.

* `id` (UUID, Primary Key)
* `razao_social` (String)
* `cnpj` (String, Unique)
* `tipo` (Enum: HOSPITAL, FORNECEDOR)
* `status_ativo` (Boolean)
* `created_at` (Timestamp)

### 2. Tabela `Usuarios`

Acessos ao sistema.

* `id` (UUID, Primary Key)
* `nome` (String)
* `email` (String, Unique)
* `senha_hash` (String)
* `perfil` (Enum: ADMIN, FORNECEDOR)
* `empresa_id` (UUID, Foreign Key ➔ Empresas)

### 3. Tabela `NotasFiscais`

O coração do sistema.

* `id` (UUID, Primary Key)
* `fornecedor_id` (UUID, Foreign Key ➔ Empresas)
* `hospital_local` (String)
* `paciente` (String)
* `atendimento_codigo` (String)
* `convenio` (String)
* `data_cirurgia` (Date)
* `cirurgiao` (String)
* `tipo_nota` (Enum: VENDA_DIRETA, REMESSA)
* `numero_nfe` (String)
* `data_emissao` (Date)
* `valor_total` (Decimal/Float)
* `vencimento` (Date)
* `mes_referencia` (String)
* `status_pagamento` (Enum: PENDENTE, APROVADA, PAGA, REJEITADA)

---

## ⚙️ Como rodar o projeto localmente

**Pré-requisitos:**

* [Node.js](https://nodejs.org/) (v18+)
* [PostgreSQL](https://www.postgresql.org/) (ou Docker para rodar o banco em container)
* Git

**Passo a passo (Exemplo estrutural):**

1. **Clone o repositório:**

```bash
git clone https://github.com/seu-usuario/opme-sys.git
cd opme-sys

```

2. **Configure o Backend:**

```bash
cd backend
npm install
# Configure seu arquivo .env com a URL do banco de dados (ex: DATABASE_URL="postgresql://user:password@localhost:5432/opme")
npx prisma migrate dev # Cria as tabelas no banco
npm run dev # Inicia o servidor na porta 3333

```

3. **Configure o Frontend:**

```bash
cd ../frontend
npm install
# Configure o .env com a URL da API (ex: NEXT_PUBLIC_API_URL="http://localhost:3333")
npm run dev # Inicia a interface na porta 3000

```

---

## 🛣️ Rotas da API (Sugestão de Endpoints)

**Autenticação:**

* `POST /auth/login` - Autentica usuário e retorna o token JWT.

**Empresas:**

* `GET /empresas` - Lista todas as empresas (Apenas Admin).
* `POST /empresas` - Cadastra nova empresa (Apenas Admin).

**Notas Fiscais:**

* `POST /notas` - Cria uma nova nota fiscal (Fornecedor).
* `GET /notas` - Lista notas (Admin vê todas; Fornecedor vê apenas as suas).
* `PATCH /notas/:id/status` - Atualiza o status da nota para paga/aprovada (Apenas Admin).
