# Spec 006 — Importação de Notas Fiscais em Lote (Multi-Arquivo PDF/XML)

## 1. Contexto & Objetivo

Atualmente, a tela `/notas/nova` e o endpoint `POST /api/v1/notas/importar-pdf` permitem o envio de apenas **1 arquivo por vez** (PDF DANFE ou XML NF-e). Na operação diária do hospital e dos fornecedores, é comum receber dezenas de notas fiscais de uma só vez ao fim de um dia cirúrgico ou fechamento semanal.

**Objetivo:** Permitir a seleção e o envio simultâneo de múltiplos arquivos (`.pdf` e `.xml`) na mesma operação, com processamento isolado por arquivo, detecção automática de duplicidades, suporte ao OCR (Tesseract) para PDFs escaneados e relatório consolidado de sucesso/erro por arquivo.

### Escopo IN
- Novo endpoint `POST /api/v1/notas/importar-lote` no backend NestJS (`apps/api`) aceitando até 20 arquivos `.pdf`/`.xml` por requisição (`multipart/form-data`).
- Controle de concorrência interna no servidor (`MAX_CONCURRENCY = 2`) para proteger CPU/RAM da VPS quando o lote contiver múltiplos PDFs digitalizados que acionem `pdftoppm` + `tesseract`.
- Suporte a seleção múltipla (`multiple`) e drag-and-drop diretamente na área de upload já existente em `/notas/nova` (**sem seletor/abas de modo**):
  - **1 arquivo selecionado:** mantém o fluxo atual de pré-preenchimento do formulário individual.
  - **2 ou mais arquivos selecionados:** exibe automaticamente a fila de arquivos na mesma área com botão para importar todos via lote, status individual, remoção pré-envio, reenvio de falhas e links diretos para as notas criadas.
- Idempotência de lote via header `Idempotency-Key` e deduplicação automática por `chaveAcesso` ou `(fornecedorId, serieNfe, numeroNfe)`.

### Escopo OUT
- Fila assíncrona em background com Redis/BullMQ (lotes de até 20 arquivos são processados na mesma requisição HTTP com concorrência limitada).
- Importação em lote via planilhas `.xlsx`/`.csv`.
- Edição em massa de campos após a importação do lote.

---

## 2. Modelos de Domínio & Persistência

Não há alteração de schema nem criação de novas tabelas; a feature reutiliza integralmente as tabelas existentes no PostgreSQL (`apps/api/prisma/schema.prisma`):

- `notas_fiscais` (`NotaFiscal`): armazena cada nota criada com sucesso a partir de um arquivo do lote.
  - Índices utilizados na deduplicação: `@@index([chaveAcesso])` e `@@index([fornecedorId, serieNfe, numeroNfe])`.
  - Campos criptografados: `paciente` (`TEXT`, AES-256-GCM), `atendimento_codigo` (`TEXT`, AES-256-GCM).
- `empresas` (`Empresa`): resolução automática do fornecedor pelo CNPJ do emitente (`cnpj`, `UNIQUE`, `VARCHAR(14)`) ou criação quando `ADMIN` envia nota válida com CNPJ inédito.
- `auditoria` (`Auditoria`): registro de trilha para cada nota criada no lote (`acao = 'CRIAR_NOTA'`, `entidade = 'NotaFiscal'`, `detalhe` contendo `{ origem: 'importacao_lote', arquivo, ... }`, `ip_hash` com HMAC).
- `idempotencia_registros` (`IdempotenciaRegistro`): chave composta `(usuario_id, rota, chave)` para `POST /api/v1/notas/importar-lote`, garantindo resposta idempotente em retries de rede.
- **Estratégia de migração:** zero-downtime (`0` migrations necessárias).

---

## 3. Contratos de API & Interfaces

### 3.1 Endpoint `POST /api/v1/notas/importar-lote`

- **Auth / RBAC:** `JwtAuthGuard` + `RolesGuard` (`ADMIN` ou `FORNECEDOR` autenticado e ativo).
- **Headers:**
  - `Authorization: Bearer <token>` (obrigatório)
  - `Content-Type: multipart/form-data` (obrigatório)
  - `Idempotency-Key: <uuid>` (opcional, recomendado — reaproveitado pelo cliente em retries)
- **Payload Request (`multipart/form-data`):**
  - `files`: array de arquivos (`1` a `20` itens; formatos `.pdf` ou `.xml`; máximo `10 MB` por arquivo; máximo `50 MB` no somatório do lote).
  - `fornecedorId` (opcional, `UUID`): usado apenas quando `user.perfil === 'ADMIN'` e o arquivo não tiver CNPJ de emitente cadastrado; ignorado para `FORNECEDOR`.
  - `classificacaoNota` (opcional, `'REPASSE' | 'VENDA'`): aplicado como padrão às notas criadas no lote caso informado.
- **Responses:**
  - `200 OK`:
    ```json
    {
      "total": 3,
      "importadas": 2,
      "duplicadas": 1,
      "erros": 0,
      "resultados": [
        {
          "arquivo": "danfe-001.pdf",
          "status": "IMPORTADA",
          "notaId": "uuid",
          "numeroNfe": "114380",
          "serieNfe": "1",
          "valorTotal": "7488.00",
          "mensagem": "Nota importada com sucesso."
        },
        {
          "arquivo": "danfe-001-copia.pdf",
          "status": "DUPLICADA",
          "notaId": "uuid-existente",
          "numeroNfe": "114380",
          "serieNfe": "1",
          "mensagem": "Nota fiscal já cadastrada para este fornecedor."
        }
      ]
    }
    ```
  - `400 Bad Request`: nenhum arquivo enviado, mais de 20 arquivos no lote ou `fornecedorId`/`classificacaoNota` inválido.
  - `401 Unauthorized`: token ausente/inválido.
  - `403 Forbidden`: usuário inativo ou `FORNECEDOR` sem `empresaId` vinculada.
  - `413 Payload Too Large`: arquivo individual > 10 MB ou soma do lote > 50 MB.
  - `429 Too Many Requests`: rate limit excedido.

### 3.2 Contratos Frontend (`apps/web`)

- `apiUploadBatchPdf(files: File[], options?: { fornecedorId?: string; classificacaoNota?: 'REPASSE' | 'VENDA'; idempotencyKey?: string }): Promise<BatchImportResponse>` em `apps/web/src/lib/api.ts`.
- Componente `BatchUploadPanel` em `apps/web/src/components/notas/BatchUploadPanel.tsx` integrado diretamente na área de upload de `apps/web/src/app/notas/nova/page.tsx` sempre que 2 ou mais arquivos forem selecionados (sem seletor de modo).

---

## 4. Regras de Negócio & Invariantes

1. **Isolamento por arquivo:** Cada arquivo do lote é processado em seu próprio escopo transacional (`importPdf(..., { autoImport: true })`). A falha de parse, validação ou duplicidade de um arquivo **nunca** faz rollback das notas já persistidas dos outros arquivos do lote.
2. **Concorrência limitada no servidor:** O lote processa no máximo `2` arquivos em paralelo no backend (`MAX_CONCURRENCY = 2`) para evitar picos de memória/CPU quando múltiplos PDFs acionam `pdftoppm` + `tesseract`.
3. **Deduplicação intra-lote e inter-lote:** Se dois arquivos do mesmo lote representarem a mesma NF-e (`chaveAcesso` idêntica ou mesmo `(fornecedorId, serieNfe, numeroNfe)`), o primeiro é persistido (`IMPORTADA`) e o segundo é classificado como `DUPLICADA`, apontando o `notaId` existente.
4. **Regra de perfil (`ADMIN` vs `FORNECEDOR`):**
   - `FORNECEDOR`: todas as notas do lote são obrigatoriamente vinculadas a `user.empresaId`; qualquer `fornecedorId` enviado no payload é ignorado.
   - `ADMIN`: resolve o fornecedor pelo CNPJ do emitente extraído do arquivo ou utiliza `fornecedorId` opcional quando o fornecedor não puder ser resolvido automaticamente.
5. **Preservação do fluxo individual:** O modo individual existente em `/notas/nova` e o endpoint `POST /api/v1/notas/importar-pdf` permanecem 100% retrocompatíveis.

---

## 5. Conformidade LGPD & Segurança (Zero-Trust)

- **Dados Pessoais / Sensíveis (PII/PHI):** `paciente` e `atendimentoCodigo` eventualmente extraídos de cada PDF/XML são cifrados com AES-256-GCM antes da persistência em `notas_fiscais` e **nunca** são retornados nas mensagens de erro, resumo do lote ou registros de `auditoria`.
- **Base legal:** Execução de contrato / obrigação regulatória e fiscal (Art. 7º, II e V da LGPD).
- **Validação de entrada e upload:**
  - Validação de assinatura binária por arquivo (`%PDF-` ou XML `<nfeProc`/`<NFe`/`<?xml`), rejeitando arquivos falsos/executáveis com `ERRO_PARSE` sem interromper os demais itens.
  - Sanitização do nome de arquivo com `path.basename(file.originalname).slice(0, 255)` antes de qualquer uso ou retorno.
  - Limites rígidos contra DoS: máximo `20` arquivos/lote, `10 MB`/arquivo, `50 MB`/lote e `MAX_OCR_PAGES = 10` por PDF.
- **Anti-BOLA/IDOR:** `FORNECEDOR` não pode importar notas em nome de outra empresa; `ADMIN` tem acesso auditado via `Auditoria` com `ipHash`.

---

## 6. Edge Cases & Modos de Falha

- **Lote vazio (`0` arquivos) ou acima de `20` arquivos:** Backend rejeita imediatamente com `400 Bad Request` antes de iniciar qualquer parser; Frontend bloqueia seleção acima de 20 arquivos exibindo aviso claro.
- **Arquivo individual inválido ou protegido por senha no meio de lote válido:** Item recebe `status: "ERRO"`, mensagem amigável sem stacktrace/PII, e os demais arquivos válidos do lote são importados normalmente (`HTTP 200`).
- **Lote misto (XML + PDF nativo + PDF escaneado com Tesseract):** Cada arquivo segue seu detector (`isXmlFile` vs `extractPdfTextWithLayout` + fallback OCR) de forma transparente.
- **Arquivos duplicados selecionados no frontend:** A UI deduplica na fila por `(name, size, lastModified)` antes do envio e permite remover itens individuais antes de clicar em enviar.
- **Reenvio após falha parcial:** A UI oferece botão para limpar os importados e manter/reenviar apenas os arquivos que falharam.

---

## 7. Critérios de Aceite & Matriz TDD (Gherkin)

- **AC-01 — Importação de lote misto válido (API)**
  - **Dado** um usuário autenticado (`ADMIN` ou `FORNECEDOR`)
  - **Quando** envia `POST /api/v1/notas/importar-lote` com 2 XMLs/PDFs válidos distintos
  - **Então** retorna `200 OK` com `total: 2`, `importadas: 2`, `duplicadas: 0`, `erros: 0` e os 2 `notaId` criados.
  - **Teste alvo:** `apps/api/test/notas-batch.spec.ts`

- **AC-02 — Isolamento de falhas e deduplicação no mesmo lote (API)**
  - **Dado** um lote contendo 1 arquivo válido, 1 duplicata do mesmo arquivo e 1 arquivo corrompido
  - **Quando** envia `POST /api/v1/notas/importar-lote`
  - **Então** retorna `200 OK` com `importadas: 1`, `duplicadas: 1`, `erros: 1`, sem vazar dados de paciente na mensagem de erro.
  - **Teste alvo:** `apps/api/test/notas-batch.spec.ts`

- **AC-03 — Limites defensivos e RBAC anti-BOLA (API)**
  - **Dado** um lote com 21 arquivos ou um usuário `FORNECEDOR` tentando informar outro `fornecedorId`
  - **Quando** envia `POST /api/v1/notas/importar-lote`
  - **Então** lote > 20 retorna `400 Bad Request`, e para `FORNECEDOR` a nota é obrigatoriamente vinculada à sua própria `empresaId`.
  - **Teste alvo:** `apps/api/test/notas-batch.spec.ts`

- **AC-04 — Idempotência do lote (API)**
  - **Dado** uma requisição `POST /api/v1/notas/importar-lote` com `Idempotency-Key` já processado
  - **Quando** o cliente reenvia a mesma requisição com a mesma chave
  - **Então** retorna o mesmo payload em cache sem duplicar registros no banco.
  - **Teste alvo:** `apps/api/test/notas-batch.spec.ts`

- **AC-05 — Seleção múltipla unificada e envio em lote na UI (`/notas/nova`)**
  - **Dado** o usuário na página `/notas/nova` (sem seletor de modo)
  - **Quando** seleciona múltiplos arquivos `.pdf`/`.xml` na área de upload, remove um item da fila e clica em **Importar Notas**
  - **Então** o frontend chama `apiUploadBatchPdf`, exibe o status individual de cada arquivo (`Importada`, `Duplicada`, `Erro`) e links para `/notas/[id]`.
  - **Teste alvo:** `apps/web/test/batch-upload.spec.tsx`
