# Guia Completo — Regras de Negócio, Fluxo de Telas e Tutorial Operacional (OPME NF-e)

> **Sistema:** OPME NF-e — Controle de Notas Fiscais de Materiais OPME  
> **Ambiente de Produção:** `https://jpsys.duckdns.org/opmenfe`  
> **Stack:** Next.js 15 (Frontend) · NestJS + Prisma + PostgreSQL 16 (Backend) · Tesseract OCR + Poppler (Leitura de DANFEs)

---

## 1. Visão Geral

O **OPME NF-e** centraliza o recebimento, a conferência, a auditoria e o controle de pagamento de Notas Fiscais Eletrônicas (NF-e / DANFE) de materiais OPME enviados por fornecedores ao hospital.

O sistema cobre todo o ciclo de vida da nota:
1. **Cadastro** de empresas (fornecedores/hospitais) e usuários.
2. **Entrada de Notas** por upload de **XML NF-e** ou **PDF DANFE** — tanto **individualmente** quanto **em lote (até 20 arquivos simultâneos)**, com suporte automático a **OCR via Tesseract** para PDFs digitalizados.
3. **Conferência, Aprazamento, Glosa e Liquidação** com máquina de estados estrita, controle de versão (`If-Match`) e trilha de auditoria.
4. **Conformidade LGPD** com cifragem de dados sensíveis (`paciente` e `atendimentoCodigo` em AES-256-GCM) e registro de acessos.

---

## 2. Perfis de Acesso e Permissões (RBAC)

Existem dois perfis principais (`Perfil`) e uma flag adicional de governança (`isGestor`):

| Funcionalidade / Tela | `ADMIN` | `ADMIN` + `isGestor` | `FORNECEDOR` |
| --- | :---: | :---: | :---: |
| Acessar `/dashboard` | Todos os dados | Todos os dados | Apenas sua empresa |
| Listar e abrir notas (`/notas`, `/notas/[id]`) | Todas | Todas | Apenas notas da própria empresa |
| Enviar nota individual ou em lote (`/notas/nova`) | Sim (qualquer fornecedor ou auto-detectado por CNPJ) | Sim | Sim (sempre vinculada à própria `empresaId`) |
| Reenviar nota `REJEITADA` (`POST /notas/:id/reenvio`) | Sim | Sim | Sim (apenas da própria empresa) |
| Alterar status (`APRAZADA`, `EM_ANALISE_GLOSA`, `PAGA`, `REJEITADA`) | Sim | Sim | Não |
| Registrar/editar glosa (`PATCH /notas/:id/glosa`) | Sim | Sim | Não |
| Conferir nota (`POST /notas/:id/conferir`) | Não (requer `isGestor`) | Sim | Não |
| Excluir nota (soft-delete com motivo) | Sim | Sim | Não |
| Gerenciar Empresas (`/empresas`) | Sim | Sim | Não |
| Gerenciar Usuários (`/usuarios`) | Sim | Sim | Não |
| Editar próprio perfil e senha (`/perfil`) | Sim | Sim | Sim |

### Regras de Segurança e LGPD
- **Isolamento por Empresa (Anti-BOLA/IDOR):** Um usuário `FORNECEDOR` nunca visualiza, baixa PDF ou importa notas em nome de outra empresa. Qualquer `fornecedorId` enviado no corpo da requisição é ignorado para `FORNECEDOR`.
- **Proteção de Dados Sensíveis (PHI/LGPD):**
  - Os campos `paciente` e `atendimentoCodigo` são cifrados no servidor com **AES-256-GCM** antes de serem gravados no PostgreSQL.
  - Em listagens e prévias, o nome do paciente é mascarado (ex.: `João da Silva` → `J**o d* S***a`).
  - Todo acesso a detalhes clínicos da nota e toda operação crítica gera registro na tabela `auditoria` com `ip_hash` (HMAC-SHA256 com pepper secreto).
  - Mensagens de erro e logs nunca expõem dados pessoais do paciente.

---

## 3. Mapa de Telas e Navegação

```mermaid
flowchart TD
    LOGIN["/login — Autenticação JWT"] --> DASH["/dashboard — Indicadores e Resumo"]
    DASH --> NOTAS["/notas — Listagem e Filtros"]
    DASH --> NOVA["/notas/nova — Importar 1 ou Várias Notas (PDF/XML)"]
    DASH --> EMP["/empresas — Fornecedores e Hospitais (ADMIN)"]
    DASH --> USR["/usuarios — Gestão de Usuários (ADMIN)"]
    DASH --> PERF["/perfil — Conta, Senha e Preferências"]

    NOTAS --> NOVA
    NOTAS --> DETALHE["/notas/[id] — Detalhe, Itens, PDF, Status e Auditoria"]
    NOVA -->|"1 arquivo salvo"| DETALHE
    NOVA -->|"Lote (2 a 20 arquivos)"| NOTAS
    NOVA -->|"Link direto por item importado"| DETALHE
```

| Rota | Descrição | Quem acessa |
| --- | --- | --- |
| `/login` | Autenticação por e-mail e senha (JWT em memória + refresh cookie HttpOnly) | Público |
| `/dashboard` | Visão gerencial: totais pendentes, aprazados, pagos, em análise de glosa e alertas | `ADMIN` e `FORNECEDOR` |
| `/notas` | Tabela de notas com filtros por status, fornecedor, busca textual e paginação | `ADMIN` e `FORNECEDOR` |
| `/notas/nova` | Envio unificado de 1 arquivo (formulário) ou múltiplos arquivos (fila de lote) | `ADMIN` e `FORNECEDOR` |
| `/notas/[id]` | Visão completa da nota: dados da cirurgia, dados fiscais, itens OPME, PDF, observações, histórico e ações de status | `ADMIN` e `FORNECEDOR` |
| `/empresas` | Cadastro, listagem e ativação/inativação de fornecedores e hospitais | `ADMIN` |
| `/usuarios` | Cadastro, listagem e ativação/inativação de usuários e gestores | `ADMIN` |
| `/perfil` | Dados da conta logada, alteração de senha e preferências de interface | `ADMIN` e `FORNECEDOR` |

---

## 4. Tutorial Passo a Passo

### 4.1 Primeiro Acesso e Login (`/login`)
1. Acesse `https://jpsys.duckdns.org/opmenfe/login`.
2. Informe **E-mail** e **Senha** cadastrados.
3. Após autenticar, o sistema redireciona para `/dashboard`.
4. Para alterar sua senha, acesse `/perfil` pelo menu superior/lateral.

---

### 4.2 Cadastro de Empresas (`/empresas` — Apenas `ADMIN`)
1. Acesse **Empresas** no menu (`/empresas`).
2. Clique em **Nova Empresa**.
3. Preencha:
   - **Razão Social** (até 200 caracteres).
   - **CNPJ** (14 dígitos válidos — o sistema valida os dígitos verificadores e impede duplicidade).
   - **Tipo:** `FORNECEDOR` (emissor de NF-e OPME) ou `HOSPITAL` (unidade destinatária).
4. **Regra de Inativação:** Empresas inativadas (`statusAtivo = false`) não podem receber novas notas fiscais (`EMPRESA_INATIVA`, HTTP 422), mas preservam todo o histórico já cadastrado.
5. **Auto-cadastro na Importação:** Quando um `ADMIN` importa um XML/PDF cujo CNPJ emitente é válido e ainda não está cadastrado, o sistema cria automaticamente o fornecedor em `empresas` e registra `EMPRESA_CRIADA` na auditoria.

---

### 4.3 Cadastro de Usuários (`/usuarios` — Apenas `ADMIN`)
1. Acesse **Usuários** no menu (`/usuarios`).
2. Clique em **Novo Usuário** e informe **Nome**, **E-mail**, **Senha inicial** e **Perfil**:
   - **`ADMIN`:** acesso global. Marque **Gestor (`isGestor`)** caso o usuário possa realizar a **Conferência** oficial das notas.
   - **`FORNECEDOR`:** obrigatório vincular a uma **Empresa** ativa do tipo `FORNECEDOR`.
3. Usuários desativados (`ativo = false`) perdem acesso imediatamente.

---

### 4.4 Envio de Notas Fiscais — Individual e em Lote (`/notas/nova`)

A tela `/notas/nova` possui **fluxo unificado** (sem seletor de modo): basta clicar em **Importar NF-e (XML / PDF)** e escolher **1 arquivo** ou **vários arquivos de uma vez** (até **20 arquivos** por envio).

```mermaid
flowchart LR
    SELECT["Selecionar arquivo(s) PDF / XML"] --> QTD{"Quantos arquivos?"}
    QTD -->|"1 arquivo"| SINGLE["POST /notas/importar-pdf"]
    SINGLE --> FORM["Pré-preenche formulário em /notas/nova"]
    FORM --> SAVE["Revisar e clicar em Salvar Nota Fiscal"]
    SAVE --> CREATED1["Nota criada → /notas/[id]"]

    QTD -->|"2 a 20 arquivos"| QUEUE["Exibe Fila de Envio (BatchUploadPanel)"]
    QUEUE --> OPT["Opcional: Fornecedor padrão / Classificação / Remover itens"]
    OPT --> SEND["Clicar em Importar N Nota(s)"]
    SEND --> BATCH["POST /notas/importar-lote (concorrência máx. 2)"]
    BATCH --> RES["Relatório por arquivo: Importada · Duplicada · Erro"]
    RES -->|"Link Abrir"| CREATED2["/notas/[id]"]
    RES -->|"Se houver erros"| RETRY["Botão Manter apenas erros para reenviar"]
```

#### Fluxo A — Envio de 1 Arquivo (Individual)
1. Clique em **Importar NF-e (XML / PDF)** e selecione 1 arquivo `.xml` ou `.pdf`.
2. O backend extrai automaticamente os dados fiscais, clínicos e itens OPME.
3. Os campos fiscais extraídos ficam bloqueados contra alteração indevida; você pode complementar informações opcionais (como **Classificação**: `Repasse` ou `Venda`) e clicar em **Salvar Nota Fiscal**.

#### Fluxo B — Envio de Vários Arquivos (Em Lote)
1. Clique em **Importar NF-e (XML / PDF)** e selecione de **2 a 20 arquivos** (`.pdf` e/ou `.xml` misturados).
2. A fila é exibida automaticamente na tela com nome e tamanho de cada arquivo:
   - Use **Adicionar mais** para incluir outros arquivos (até o limite de 20).
   - Use o ícone de lixeira para remover algum arquivo antes de enviar.
   - Opcionalmente, defina **Fornecedor padrão** (apenas `ADMIN`, caso algum arquivo não tenha CNPJ legível) e **Classificação padrão** (`Repasse` ou `Venda`).
3. Clique em **Importar N Nota(s)**.
4. Cada arquivo é processado de forma isolada — **se 1 arquivo falhar ou estiver duplicado, os demais são importados normalmente**.
5. Ao concluir, o painel mostra o resumo (**Total**, **Importadas**, **Duplicadas**, **Erros**) com badge individual por linha e link **Abrir** direto para cada nota criada.
6. Se algum arquivo falhou, clique em **Manter apenas erros** para tentar novamente após correção.

#### Como o Motor de Leitura Extrai os Dados (XML + PDF + Tesseract OCR)
```mermaid
flowchart TD
    FILE["Arquivo recebido"] --> CHECK{"É XML NF-e?"}
    CHECK -->|"Sim (<?xml / <nfeProc / <NFe)"| XML["Parser XML estruturado (infNFe + det/prod)"]
    CHECK -->|"Não (%PDF-)"| P1["1. pdf-parse (texto nativo)"]
    P1 --> N1{"Texto suficiente e sem corrupção?"}
    N1 -->|"Sim"| PARSE["Extração de campos fiscais, clínicos e itens"]
    N1 -->|"Não"| P2["2. pdfjs-dist (layout por coordenadas X/Y)"]
    P2 --> N2{"Texto legível?"}
    N2 -->|"Sim"| PARSE
    N2 -->|"Não"| P3["3. Tesseract OCR (pdftoppm 300 DPI + idioma por, máx. 10 págs)"]
    P3 --> PARSE
```

- **Limpeza inteligente de campos:**
  - **Cirurgião:** remove prefixos de conselho (`CRO-477-`, `CRM-TO-1234-`) e une quebras de linha preservando o nome completo (incluindo `DR.`/`DRA.`).
  - **Paciente:** remove códigos de atendimento colados no início e dados bancários no fim.
  - **Itens OPME:** filtra dados clínicos/bancários e endereços de entrega (`Municipio:`, `UF:`, `País: Brasil`, `DIRETOR SUL`, `BB Ag.:`, `Bradesco`, `Santander`) para não contaminar a descrição dos materiais; faz fallback automático para leitura por coordenadas visuais caso a ordem do fluxo PDF esteja embaralhada.

---

### 4.5 Detalhe e Gestão da Nota Fiscal (`/notas/[id]`)

Ao abrir uma nota em `/notas/[id]`, as informações ficam organizadas em blocos:

1. **Dados da Cirurgia & Paciente (Acesso Auditado · LGPD):**
   - Exibe **Paciente**, **Hospital / Unidade** e, quando preenchidos, **Convênio**, **Cirurgião** e **Data da Cirurgia**.
2. **Dados Fiscais & Financeiros:**
   - Exibe **Valor Total**, **Valor Final a Pagar** (para `ADMIN`), **Tipo de Nota** (`Venda Direta` ou `Remessa em Consignação`), **Data de Emissão**, **Vencimento**, **Chave de Acesso NF-e**, **Materiais OPME / Observações** e, quando preenchidos, **Classificação** (`Repasse` / `Venda`) e **Data da Liquidação**.
3. **Itens & Quantidades da Conta:**
   - Lista cada material OPME com descrição limpa, selo **ANVISA** (quando presente), quantidade/unidade e valores unitário e total.
4. **Visualização do PDF / XML:**
   - Botão para abrir o documento original anexado (`GET /api/v1/notas/:id/pdf`).
5. **Observações e Histórico Operacional:**
   - Linha do tempo de comentários (`POST /notas/:id/observacoes`) e auditoria completa de mudanças de status e conferência.
6. **Ações Operacionais (conforme perfil e status):**
   - **Conferir Nota** (`ADMIN` com `isGestor`): registra conferência formal com data e observação.
   - **Alterar Status** (`ADMIN`): aprazar, enviar para análise de glosa, rejeitar (com motivo obrigatório) ou marcar como **Paga** (com data de liquidação).
   - **Registrar Glosa** (`ADMIN`): informa valor e motivo de glosa recalculando o valor final a pagar.
   - **Reenviar Nota Rejeitada** (`FORNECEDOR` ou `ADMIN`): corrige os dados e retorna a nota de `REJEITADA` para `PENDENTE`.
   - **Excluir Nota** (`ADMIN`): executa **exclusão lógica (soft-delete)** exigindo tipo e detalhe do motivo (nunca apaga o registro fisicamente do banco).

---

## 5. Máquina de Estados e Regras de Negócio

### 5.1 Fluxo de Status da Nota Fiscal (`StatusPagamento`)

```mermaid
stateDiagram-v2
    [*] --> PENDENTE: Criação / Importação (PDF ou XML)

    PENDENTE --> APRAZADA: ADMIN define previsão de pagamento
    PENDENTE --> EM_ANALISE_GLOSA: ADMIN abre análise de glosa
    PENDENTE --> REJEITADA: ADMIN rejeita (motivo obrigatório)

    APROVADA --> APRAZADA: ADMIN
    APROVADA --> EM_ANALISE_GLOSA: ADMIN
    APROVADA --> PAGA: ADMIN liquida nota

    APRAZADA --> EM_ANALISE_GLOSA: ADMIN
    APRAZADA --> PAGA: ADMIN liquida nota
    APRAZADA --> REJEITADA: ADMIN rejeita

    EM_ANALISE_GLOSA --> APRAZADA: ADMIN aprova após análise
    EM_ANALISE_GLOSA --> PAGA: ADMIN liquida nota
    EM_ANALISE_GLOSA --> REJEITADA: ADMIN rejeita

    REJEITADA --> PENDENTE: Reenvio com correção (POST /notas/:id/reenvio)

    PAGA --> [*]: Estado terminal e imutável
```

### 5.2 Regras e Invariantes Invioláveis

| Regra | Comportamento do Sistema | Código de Erro |
| --- | --- | --- |
| **Nota Paga é Imutável** | Nenhuma transição ou edição é permitida após `statusPagamento = PAGA`. | `NOTA_PAGA_IMUTAVEL` (409/422) |
| **Reenvio Obrigatório** | Nota `REJEITADA` só volta para `PENDENTE` via `POST /notas/:id/reenvio` (nunca via `PATCH /status`). | `USE_REENVIO` (422) |
| **Deduplicação de NF-e** | Bloqueia cadastro duplicado para o mesmo `(fornecedorId, serieNfe, numeroNfe)` (entre notas não excluídas). | `NFE_DUPLICADA` (409) |
| **Controle de Concorrência Otimista** | Mutações em nota existente exigem `If-Match: "<versao>"` evitando sobrescrita simultânea. | `VERSION_CONFLICT` (412) |
| **Idempotência de Criação/Lote** | Header `Idempotency-Key` (UUID v4) garante que retries de rede retornem a mesma resposta sem duplicar registros. | `IDEMPOTENCY_KEY_REUSED` (409) |
| **Limites de Upload** | Máximo `10 MB` por arquivo, `20` arquivos e `50 MB` totais por lote, `10` páginas de OCR por PDF. | `BATCH_LIMIT_EXCEEDED` (400) / `BATCH_TOO_LARGE` (413) |
| **Soft-Delete Auditado** | Exclusão marca `excluidaEm`, `excluidaPorId`, `motivoExclusaoTipo` e `motivoExclusaoDetalhe`, mantendo rastro legal. | — |

---

## 6. Dashboard e Notificações

- **`/dashboard`:** Consolida os indicadores financeiros e operacionais em tempo real (notas pendentes, aprazadas, em análise de glosa, pagas e vencimentos próximos), respeitando o escopo do perfil (`ADMIN` vê tudo; `FORNECEDOR` vê apenas sua empresa).
- **Notificações:** Eventos relevantes (nova nota, rejeição, observação, mudança de status) geram notificações vinculadas à nota (`notificacoes`) com link direto para `/notas/[id]`.

---

## 7. Referência Rápida da API (`/api/v1`)

| Método | Endpoint | Finalidade |
| --- | --- | --- |
| `POST` | `/auth/login` · `/auth/refresh` · `/auth/logout` | Autenticação e renovação de sessão |
| `GET` | `/health` | Healthcheck da API e banco PostgreSQL |
| `GET` | `/dashboard` | Indicadores consolidados |
| `POST` | `/notas/importar-pdf` | Leitura e importação de 1 arquivo PDF/XML |
| `POST` | `/notas/importar-lote` | Importação em lote de 1 a 20 arquivos PDF/XML |
| `GET` / `POST` | `/notas` | Listagem paginada / criação manual de nota |
| `GET` / `PATCH` | `/notas/:id` | Detalhes da nota (com itens) / atualização |
| `GET` | `/notas/:id/pdf` | Download/visualização do arquivo original |
| `PATCH` | `/notas/:id/status` | Transição de status (`ADMIN`) |
| `PATCH` | `/notas/:id/glosa` | Registro de glosa (`ADMIN`) |
| `POST` | `/notas/:id/conferir` | Conferência formal (`ADMIN` + `isGestor`) |
| `POST` | `/notas/:id/reenvio` | Reenvio de nota `REJEITADA` |
| `POST` | `/notas/:id/excluir` | Exclusão lógica com motivo (`ADMIN`) |
| `GET` / `POST` | `/notas/:id/observacoes` | Lista e criação de observações da nota |
| `GET` | `/notas/:id/historico` · `/historico-operacional` | Trilha de auditoria e eventos da nota |
| `GET` / `POST` / `PATCH` | `/empresas` · `/empresas/:id/status` | Gestão de empresas (`ADMIN`) |
| `GET` / `POST` / `PATCH` | `/usuarios` · `/usuarios/:id/status` | Gestão de usuários (`ADMIN`) |
