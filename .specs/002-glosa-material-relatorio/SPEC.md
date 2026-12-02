# SPEC: Flag de Glosa do Material no Relatório (`002-glosa-material-relatorio`)

- **Status:** `IMPLEMENTED`
- **Data:** `2026-12-02`
- **Arquitetura Alvo:** `Fullstack`
- **Relação com a SPEC 001:** complementa `.specs/001-gestao-notas-opme/SPEC.md`. Não altera a máquina de estados.

## 1. Contexto & Objetivo

- **Problema:** a glosa de material é registrada apenas como texto em observações. Não há valor estruturado, nem indicação explícita de que a nota foi analisada com glosa. O relatório também expõe o nome do paciente, dado desnecessário para a conferência financeira.
- **Objetivo:** adicionar à nota o flag `analisadaComGlosa` e o valor `valorGlosa`, calcular `valorFinal = valorTotal - valorGlosa` e exibir os três valores no detalhe e nos relatórios XLSX/PDF. Remover o nome do paciente dos relatórios.
- **Natureza:** é apenas um flag de controle e relatório. **Não** é auditoria, não cria evento de auditoria, não exige idempotência e não altera o fluxo de status.
- **Escopo IN:** dois campos em `notas_fiscais`; `PATCH /notas/:id/glosa` (ADMIN); exposição dos três valores em `GET /notas` e `GET /notas/:id`; modal no detalhe; badge na listagem; relatórios XLSX/PDF com Valor da Nota, Valor da Glosa e Valor Final, sem Paciente.
- **Escopo OUT:** auditoria da glosa; idempotência; glosa por item; filtros novos; alteração do dashboard e do resumo por fornecedor; remoção do paciente da tela, da listagem ou da API; alteração da criptografia.

## 2. Modelos de Domínio & Persistência

### 2.1 `notas_fiscais` — novos campos

| Campo | Tipo | Constraints | PII/LGPD |
| :--- | :--- | :--- | :--- |
| `analisada_com_glosa` | `BOOLEAN` | `NOT NULL DEFAULT false` | Public |
| `valor_glosa` | `DECIMAL(12,2)` | `NULL`; `CHECK` abaixo | Public |

- `valor_final` é derivado em leitura, nunca persistido:
  - flag `true` → `valor_total - valor_glosa`;
  - flag `false` → `valor_total`.
- **CHECKs:**
```sql
ALTER TABLE "notas_fiscais"
  ADD CONSTRAINT "notas_fiscais_valor_glosa_check"
  CHECK ("valor_glosa" IS NULL OR ("valor_glosa" > 0 AND "valor_glosa" <= "valor_total"));

ALTER TABLE "notas_fiscais"
  ADD CONSTRAINT "notas_fiscais_glosa_flag_check"
  CHECK (
    ("analisada_com_glosa" = false AND "valor_glosa" IS NULL)
    OR ("analisada_com_glosa" = true AND "valor_glosa" IS NOT NULL)
  );
```
- **Migração:** `apps/api/prisma/migrations/20261202120000_glosa_material_analise/migration.sql`, aditiva:
```sql
ALTER TABLE "notas_fiscais"
  ADD COLUMN "analisada_com_glosa" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "valor_glosa" DECIMAL(12,2);
```
- **Backfill:** nenhum. Notas existentes ficam com `false`/`NULL` e valor final igual ao total.
- `motivo_glosa` (status EM_ANALISE_GLOSA) e `observacoes` não são reutilizados.

### 2.2 Schema Prisma
```prisma
analisadaComGlosa Boolean  @default(false) @map("analisada_com_glosa")
valorGlosa        Decimal? @map("valor_glosa") @db.Decimal(12, 2)
```

## 3. Contratos de API & Interfaces

### `PATCH /notas/:id/glosa` — ADMIN

- **Auth / RBAC:** `Bearer` + `Perfil.ADMIN`. FORNECEDOR → `403`.
- **Header:** `If-Match: "<versao>"` (controle de concorrência; sem `Idempotency-Key`).
- **Request:**
```json
{ "analisadaComGlosa": true, "valorGlosa": "1500.00" }
```
- **Request para remover:**
```json
{ "analisadaComGlosa": false }
```
- **200:**
```json
{
  "id": "uuid",
  "analisadaComGlosa": true,
  "valorGlosa": "1500.00",
  "valorFinal": "10900.00",
  "versao": 4
}
```
- **Erros:**
  - `403 FORBIDDEN`: não ADMIN;
  - `404 NOT_FOUND`: nota inexistente;
  - `409 GLOSA_NAO_PERMITIDA`: nota `PAGA` ou `REJEITADA`;
  - `409 VERSION_CONFLICT`: `If-Match` obsoleto;
  - `422 VALIDATION_ERROR`: flag true sem valor (`REQUIRED`), valor `<= 0` (`GT_0`), valor acima do total (`LTE_VALOR_TOTAL`), mais de 2 casas (`DECIMAL_2`), flag false com valor (`MUST_BE_NULL_WHEN_FLAG_FALSE`), campos extras.
- **Sem auditoria e sem idempotência.** A transação apenas atualiza os dois campos e incrementa `versao`.

### Rotas existentes

- `GET /notas` e `GET /notas/:id` passam a retornar:
```json
{ "analisadaComGlosa": true, "valorGlosa": "1500.00", "valorFinal": "10900.00" }
```
  Nota sem glosa: `valorGlosa: null` e `valorFinal` igual ao total. Visível para ADMIN e FORNECEDOR; só ADMIN escreve.
- `PATCH /notas/:id` (nota PENDENTE): se `valorTotal` ficar menor que `valorGlosa`, retornar `422 GLOSA_MAIOR_QUE_TOTAL`.
- `POST /notas/:id/reenvio`: limpa flag e `valor_glosa` (a análise anterior deixou de valer).
- O nome do paciente continua na listagem, no detalhe e na API.

### UI

- **Detalhe `/notas/[id]`:** ação ADMIN `Glosa do material` nos status `PENDENTE`, `APROVADA`, `APRAZADA` e `EM_ANALISE_GLOSA`. Modal com checkbox, campo monetário (habilitado só com o checkbox) e texto `Valor final = valor da nota − valor da glosa`. Banner `Análise com glosa` com os três valores. Card financeiro mostra Valor da Nota, Valor da Glosa e Valor Final.
- **Listagem `/notas`:** badge `Com glosa` quando o flag está ativo, ao lado do `StatusBadge`, somente para ADMIN. O FORNECEDOR não vê o badge.
- **Relatórios:** colunas Valor da Nota, Valor da Glosa e Valor Final; sem Paciente. Totais: Total Notas, Total Glosas, Total Final, Em Aberto e Pago (usando valor final). Filtro por paciente pode ser aplicado, mas o nome não aparece no arquivo; sumário exibe `Filtro de paciente aplicado (nome omitido)`.

## 4. Regras de Negócio & Invariantes

- `INV-35` Flag `true` exige `valor_glosa`; flag `false` exige `valor_glosa = NULL`.
- `INV-36` `0 < valor_glosa <= valor_total`, no máximo 2 casas.
- `INV-37` `valor_final` derivado, nunca negativo, sempre 2 casas.
- `INV-38` Glosa é controle interno: somente ADMIN lê e escreve. FORNECEDOR recebe `403` ao tentar escrever e nunca vê flag, valor ou valor final da glosa.
- `INV-39` Glosa bloqueada em nota `PAGA` e `REJEITADA` (`409`).
- `INV-40` Toda escrita incrementa `versao` e respeita `If-Match`.
- `INV-41` Alteração de `valor_total` não pode deixá-lo abaixo de `valor_glosa`.
- `INV-42` Reenvio zera flag e valor da glosa.
- `INV-43` Nenhum relatório XLSX/PDF renderiza o nome do paciente.
- `INV-44` Relatório: nota sem glosa mostra glosa `0` (XLSX) ou `—` (PDF) e valor final igual ao total.
- `INV-45` Totais do relatório usam `valorFinal`; `Total Final = Total Notas - Total Glosas`.
- `INV-46` Cálculo monetário no servidor com `Prisma.Decimal`; builders em centavos/`toFixed(2)`, sem float decisório.

## 5. Conformidade LGPD & Segurança (Zero-Trust)

- **Dados:** o nome do paciente deixa de ser exportado nos relatórios (minimização). Continua cifrado no banco e visível apenas na aplicação autorizada.
- **Base legal:** execução de contrato e gestão financeira; o tratamento de saúde segue o `GATE-LGPD-01` da SPEC 001.
- **Autorização:** leitura e escrita somente ADMIN; FORNECEDOR não recebe os campos de glosa. Nota inexistente/de terceiro segue `404`.
- **Sem PHI em auditoria:** esta feature não grava auditoria; os novos campos são financeiros, não pessoais.
- **XLSX:** neutralizar formula injection em campos textuais (prefixar `'` quando iniciar com `=`, `+`, `-`, `@`).
- **PDF:** manter `escapeHtml` em todo texto do usuário.
- **OWASP:** Prisma parametrizado, Zod estrito, sem `dangerouslySetInnerHTML`.

## 6. Edge Cases & Modos de Falha

- `EC-17` Notas existentes após migração: flag `false`, glosa `NULL`, valor final igual ao total.
- `EC-18` Flag true sem valor → `422`; nada persiste.
- `EC-19` Valor maior que a nota → `422 LTE_VALOR_TOTAL`; valor final nunca negativo.
- `EC-20` Valor zero, negativo ou com 3 casas → `422`; sem arredondamento silencioso.
- `EC-21` Flag false com valor → `422 MUST_BE_NULL_WHEN_FLAG_FALSE`.
- `EC-22` Remoção do flag limpa `valor_glosa` e incrementa `versao`.
- `EC-23` Nota `PAGA`/`REJEITADA` → `409 GLOSA_NAO_PERMITIDA`.
- `EC-24` Concorrência: `If-Match` obsoleto → `409 VERSION_CONFLICT`.
- `EC-25` Reduzir `valor_total` abaixo da glosa → `422 GLOSA_MAIOR_QUE_TOTAL`.
- `EC-26` Reenvio de nota rejeitada zera glosa.
- `EC-27` Glosa total (`valor_glosa = valor_total`) é válida; valor final `0.00`.
- `EC-28` Relatório sem glosa não quebra totais.
- `EC-29` Filtro por paciente no relatório aplica, mas o nome é omitido do arquivo e do sumário.
- `EC-30` Arredondamento em centavos evita diferença de 1 centavo.

## 7. Critérios de Aceite & Matriz TDD (Gherkin)

### `AC-43`: Registrar glosa com valor e flag
- **Test Target:** `apps/api/test/api.integration.spec.ts`
- **Dado** uma nota `APROVADA` de `12400.00` e um ADMIN,
- **Quando** envia `PATCH /notas/:id/glosa` com `If-Match`, flag `true` e `valorGlosa: "1500.00"`,
- **Então** recebe `200` com `valorGlosa: "1500.00"`, `valorFinal: "10900.00"` e `versao` incrementada.

### `AC-44`: Validar valor e flag
- **Test Target:** `packages/shared/src/shared.spec.ts`
- **Dado** o schema de glosa,
- **Quando** recebe flag true sem valor, valor `0`, negativo, acima do total, com 3 casas ou flag false com valor,
- **Então** falha com erro no campo correspondente.

### `AC-45`: Remover glosa
- **Test Target:** `apps/api/test/api.integration.spec.ts`
- **Dado** uma nota flagada,
- **Quando** o ADMIN envia `{ "analisadaComGlosa": false }`,
- **Então** recebe `200` com `valorGlosa: null` e `valorFinal` igual ao total.

### `AC-46`: Autorização e estados bloqueados
- **Test Target:** `apps/api/test/api.integration.spec.ts`
- **Dado** um FORNECEDOR ou uma nota `PAGA`/`REJEITADA`,
- **Quando** tenta escrever glosa,
- **Então** recebe `403` ou `409 GLOSA_NAO_PERMITIDA`.

### `AC-47`: Expor os valores
- **Test Target:** `apps/api/test/api.integration.spec.ts`
- **Dado** uma nota flagada,
- **Quando** ADMIN chama `GET /notas` ou `GET /notas/:id`,
- **Então** recebe `analisadaComGlosa: true`, `valorGlosa` e `valorFinal`; **e** quando o FORNECEDOR chama as mesmas rotas, **então** recebe `analisadaComGlosa: false`, `valorGlosa: null` e `valorFinal` igual ao total.

### `AC-48`: Relatório sem paciente e com valores
- **Test Target:** `apps/web/test/reports.spec.ts`
- **Dado** uma nota flagada e uma sem glosa,
- **Quando** os builders XLSX e HTML são executados com filtro por paciente,
- **Então** não há nome nem coluna Paciente; há Valor da Nota, Glosa e Valor Final; os totais fecham; o sumário diz `Filtro de paciente aplicado (nome omitido)`.

### `AC-49`: Fluxo visual
- **Test Target:** roteiro manual em `apps/web/e2e/README.md` (web sem runner E2E nesta iteração).
- **Dado** um ADMIN no detalhe,
- **Quando** marca `Analisado com glosa`, informa valor e confirma,
- **Então** o banner mostra os três valores e a listagem mostra `Com glosa`; o FORNECEDOR não vê ação, banner, badge nem valores de glosa.
