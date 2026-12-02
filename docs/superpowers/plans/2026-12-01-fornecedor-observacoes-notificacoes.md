# Fornecedor: Observações por Nota e Notificações — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restringir o perfil FORNECEDOR a registrar notas e reenviar rejeitadas (sem editar), permitir comentários/observações por nota e criar notificações de alerta para toda a equipe ADMIN quando um fornecedor adiciona observação.

**Architecture:** Duas tabelas novas no Prisma (`NotaObservacao`, `Notificacao`). Novo módulo NestJS `NotificacoesModule` com controller+service. O `NotasService` ganha métodos `addObservacao` e `listObservacoes` (com disparo de notificações para ADMINS ativos). A web ganha: seção de observações na página de detalhe, sino de notificações no `AppShell` (ADMIN) com badge e dropdown, e ocultação do botão Editar para FORNECEDOR. Backend bloqueia `PATCH /notas/:id` para FORNECEDOR com 403.

**Tech Stack:** NestJS 11, Prisma 6.19 (Postgres 16), Next.js 15 / React 19, Tailwind, zod (@opme/shared), Vitest (API).

**Spec:** Ver resumo aprovado na conversa (perguntas: manter reenviar; alerta para toda equipe ADMIN; observações = novo comentário por nota). Design em andamento no próprio plano.

## Global Constraints

- Convenção de nomes Prisma: campos `camelCase` com `@map("snake_case")`, tabelas `@@map("snake_case")` (ver `schema.prisma`).
- Migrations: criar arquivo SQL manual em `apps/api/prisma/migrations/<timestamp>_<nome>/migration.sql` e aplicar com `prisma migrate deploy` (DB via docker).
- Erros de API via `AppException(errorCode, message, HttpStatus, fields?)`; RBAC via `@Roles(Perfil.ADMIN)` no controller.
- Zod schemas em `packages/shared/src/schemas.ts`; exportar novos tipos de `packages/shared/src/index.ts`.
- Após editar `schema.prisma`, rodar `prisma generate` e rebuild `@opme/shared` (não há dist versionada — rebuild antes de rodar API/tests).
- Testes de integração da API em `apps/api/test/api.integration.spec.ts` (Vitest + supertest, login com seed).
- UI segue padrão dark `#111214`/`#18191B`, acentos `#2A6F68`/`#5EA89E`, ícones `lucide-react`.

## Review Focus

1. **FORNECEDOR não pode editar nota pendente**: `PATCH /notas/:id` retorna 403; botão "Editar" some na UI. (Task 2)
2. **FORNECEDOR não pode criar observação em nota de outra empresa**: validação de posse (404). (Task 4)
3. **Só FORNECEDOR dispara notificação**: ADMIN adicionando observação não cria notificação (apenas loga). (Task 5)
4. **Notificação só para ADMINS ativos**: usuários FORNECEDOR ou ADMIN inativos não recebem. (Task 5)
5. **Múltiplas observações do mesmo fornecedor criam múltiplas notificações** (threading). (Task 5)

---

### Task 1: Schema Prisma — tabelas `NotaObservacao` e `Notificacao`

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20261201210000_nota_observacoes_notificacoes/migration.sql`
- Modify: `apps/api/test/api.integration.spec.ts` (nada aqui nesta task)

**Interfaces:**
- Produces:
  - `NotaObservacao`: `id`, `notaId` (FK NotaFiscal), `autorId` (FK Usuario), `texto` (VarChar 1000), `criadoEm`.
  - `Notificacao`: `id`, `destinatarioId` (FK Usuario), `origemTipo` (enum `FORNECEDOR_OBSERVACAO`), `origemNotaId` (FK NotaFiscal), `mensagem` (VarChar 300), `link` (VarChar 300), `lidaEm` (DateTime?), `criadoEm`. Index em `[destinatarioId, lidaEm]`.

- [ ] **Step 1: Adicionar modelos ao `schema.prisma`**

Adicionar no final do arquivo:

```prisma
model NotaObservacao {
  id       String   @id @default(uuid())
  nota     NotaFiscal @relation("ObservacoesDaNota", fields: [notaId], references: [id], onDelete: Cascade)
  notaId   String   @map("nota_id")
  autor    Usuario  @relation("ObservacoesDoAutor", fields: [autorId], references: [id], onDelete: Restrict)
  autorId  String   @map("autor_id")
  texto    String   @map("texto") @db.VarChar(1000)
  criadoEm DateTime @default(now()) @map("created_at")

  @@index([notaId])
  @@map("nota_observacoes")
}

model Notificacao {
  id            String       @id @default(uuid())
  destinatario  Usuario      @relation("NotificacoesDoDestinatario", fields: [destinatarioId], references: [id], onDelete: Cascade)
  destinatarioId String      @map("destinatario_id")
  origemTipo    String       @map("origem_tipo") @db.VarChar(50)
  origemNota    NotaFiscal?  @relation("NotificacoesDaNota", fields: [origemNotaId], references: [id], onDelete: Cascade)
  origemNotaId  String?      @map("origem_nota_id")
  mensagem      String       @map("mensagem") @db.VarChar(300)
  link          String       @map("link") @db.VarChar(300)
  lidaEm        DateTime?    @map("lida_em")
  criadoEm      DateTime     @default(now()) @map("created_at")

  @@index([destinatarioId, lidaEm])
  @@map("notificacoes")
}
```

No modelo `NotaFiscal`, adicionar: `observacoes NotaObservacao[] @relation("ObservacoesDaNota")` e `notificacoes Notificacao[] @relation("NotificacoesDaNota")`.
No modelo `Usuario`, adicionar: `observacoes NotaObservacao[] @relation("ObservacoesDoAutor")` e `notificacoes Notificacao[] @relation("NotificacoesDoDestinatario")`.

- [ ] **Step 2: Criar migration SQL**

Criar `apps/api/prisma/migrations/20261201210000_nota_observacoes_notificacoes/migration.sql`:

```sql
-- CreateTable
CREATE TABLE "nota_observacoes" (
    "id" TEXT NOT NULL,
    "nota_id" TEXT NOT NULL,
    "autor_id" TEXT NOT NULL,
    "texto" VARCHAR(1000) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "nota_observacoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notificacoes" (
    "id" TEXT NOT NULL,
    "destinatario_id" TEXT NOT NULL,
    "origem_tipo" VARCHAR(50) NOT NULL,
    "origem_nota_id" TEXT,
    "mensagem" VARCHAR(300) NOT NULL,
    "link" VARCHAR(300) NOT NULL,
    "lida_em" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notificacoes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "nota_observacoes_nota_id_idx" ON "nota_observacoes"("nota_id");
CREATE INDEX "notificacoes_destinatario_id_lida_em_idx" ON "notificacoes"("destinatario_id", "lida_em");

-- AddForeignKey
ALTER TABLE "nota_observacoes" ADD CONSTRAINT "nota_observacoes_nota_id_fkey" FOREIGN KEY ("nota_id") REFERENCES "notas_fiscais"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "nota_observacoes" ADD CONSTRAINT "nota_observacoes_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_destinatario_id_fkey" FOREIGN KEY ("destinatario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notificacoes" ADD CONSTRAINT "notificacoes_origem_nota_id_fkey" FOREIGN KEY ("origem_nota_id") REFERENCES "notas_fiscais"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

- [ ] **Step 3: Rodar `prisma generate` e `prisma migrate deploy`**

Run:
```bash
cd apps/api && ./node_modules/.bin/prisma generate
docker exec opme_nf_postgres psql -U opme_nf -d opme_nf -c "SELECT to_regclass('public.nota_observacoes')"
# depois aplicar migration manualmente ou via prisma migrate deploy
./node_modules/.bin/prisma migrate deploy
```
Expected: client gerado; migration aplicada com sucesso.

- [ ] **Step 4: Commit**

```bash
git add apps/api/prisma/schema.prisma apps/api/prisma/migrations/20261201210000_nota_observacoes_notificacoes/migration.sql
git commit -m "feat(db): add nota_observacoes and notificacoes tables"
```

---

### Task 2: Restringir FORNECEDOR a não editar nota

**Files:**
- Modify: `apps/api/src/notas/notas.service.ts` (método `update`, ~linha 671)
- Modify: `apps/web/src/app/notas/[id]/page.tsx` (~linha 324)
- Modify: `apps/api/test/api.integration.spec.ts`

**Interfaces:**
- Consumes: `AuthUser` (auth.decorators), `AppException`, `Perfil`.
- Produces: comportamento — `PATCH /notas/:id` por FORNECEDOR → 403 `FORBIDDEN`; UI oculta botão "Editar" para FORNECEDOR.

- [ ] **Step 1: Escrever teste que falha (FORNECEDOR não pode editar)**

Adicionar ao final de `apps/api/test/api.integration.spec.ts` dentro do describe:

```ts
it('FORNECEDOR cannot edit an existing PENDENTE nota (403)', async () => {
  // cria nota como fornecedor A
  const hoje = todaySaoPaulo();
  const mes = currentMonthSaoPaulo();
  const createRes = await request(app.getHttpServer())
    .post('/api/v1/notas')
    .set('Authorization', `Bearer ${fornecedorAToken}`)
    .send({
      hospitalLocal: 'Rede Medical — Central',
      tipoNota: 'VENDA_DIRETA',
      serieNfe: '1',
      numeroNfe: String(Math.floor(100000 + Math.random() * 899999)),
      dataEmissao: hoje,
      valorTotal: '100.00',
      vencimento: hoje,
      mesReferencia: mes,
    })
    .expect(201);
  const notaId = createRes.body.id;

  await request(app.getHttpServer())
    .patch(`/api/v1/notas/${notaId}`)
    .set('Authorization', `Bearer ${fornecedorAToken}`)
    .set('If-Match', '"1"')
    .send({ observacoes: 'tentativa de edicao' })
    .expect(403);
});
```

- [ ] **Step 2: Rodar teste para ver falhar**

Run: `cd apps/api && ./node_modules/.bin/vitest run test/api.integration.spec.ts -t "cannot edit an existing PENDENTE" 2>&1 | tail -20`
Expected: FAIL — atualmente 200/edita.

- [ ] **Step 3: Implementar bloqueio no `update`**

No início de `update` (`apps/api/src/notas/notas.service.ts`), logo após carregar a nota e antes da checagem de status, adicionar:

```ts
if (actor.perfil === Perfil.FORNECEDOR) {
  throw new AppException(
    'FORBIDDEN',
    'Fornecedores não podem editar notas diretamente. Use a opção de reenvio para notas rejeitadas.',
    HttpStatus.FORBIDDEN,
  );
}
```

- [ ] **Step 4: Ocultar botão "Editar" para FORNECEDOR na UI**

Em `apps/web/src/app/notas/[id]/page.tsx`, a condição do botão "Editar" (linha ~324) muda de `nota.statusPagamento === 'PENDENTE'` para:

```tsx
{user?.perfil === 'ADMIN' && nota.statusPagamento === 'PENDENTE' && ( ... )}
```

Manter "Corrigir e Reenviar" visível para ambos (status REJEITADA).

- [ ] **Step 5: Rodar testes**

Run: `cd apps/api && ./node_modules/.bin/vitest run 2>&1 | tail -20`
Expected: novo teste passa; demais continuam passando.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/notas/notas.service.ts apps/web/src/app/notas/[id]/page.tsx apps/api/test/api.integration.spec.ts
git commit -m "feat(notas): forbid FORNECEDOR editing notas, hide Editar in UI"
```

---

### Task 3: Schemas compartilhados para observações e notificações

**Files:**
- Modify: `packages/shared/src/schemas.ts`
- Modify: `packages/shared/src/index.ts`

**Interfaces:**
- Produces:
  - `createObservacaoSchema` / `CreateObservacaoInput = { texto: string }` (trim, min 1, max 1000, strict).
  - `listObservacoesQuerySchema` (opcional, página) — manter simples: sem query.
  - `NotificacaoResumo` type (DTO) com `id`, `mensagem`, `link`, `lidaEm`, `criadoEm`, `origemTipo`.

- [ ] **Step 1: Adicionar `createObservacaoSchema` ao `schemas.ts`**

```ts
// ─── Observações de Nota ───────────────────────────────────────────────────
export const createObservacaoSchema = z
  .object({
    texto: z.string().trim().min(1, 'Observação não pode ser vazia').max(1000),
  })
  .strict();
export type CreateObservacaoInput = z.infer<typeof createObservacaoSchema>;
```

- [ ] **Step 2: Adicionar tipos de notificação (DTO)**

Em `schemas.ts`, adicionar tipo TS (sem zod de validação):

```ts
export interface NotificacaoResumo {
  id: string;
  mensagem: string;
  link: string;
  origemTipo: string;
  lidaEm: string | null;
  criadoEm: string;
}
```

- [ ] **Step 3: Exportar do `index.ts`**

`schemas.ts` já é exportado via `export * from './schemas'` em `packages/shared/src/index.ts` — sem mudança necessária.

- [ ] **Step 4: Rebuild shared e rodar typecheck**

Run:
```bash
cd packages/shared && ./node_modules/.bin/tsc -p tsconfig.json
cd ../api && ./node_modules/.bin/tsc --noEmit
cd ../web && ./node_modules/.bin/tsc --noEmit
```
Expected: sem erros.

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/schemas.ts
git commit -m "feat(shared): add observacao schema and notificacao DTO types"
```

---

### Task 4: Endpoints de observações por nota (backend)

**Files:**
- Modify: `apps/api/src/notas/notas.controller.ts`
- Modify: `apps/api/src/notas/notas.service.ts`
- Modify: `apps/api/test/api.integration.spec.ts`

**Interfaces:**
- Consumes: `CreateObservacaoInput` de `@opme/shared`.
- Produces:
  - `POST /notas/:id/observacoes` (autenticado; FORNECEDOR só da própria nota) → `{ id, texto, autor, criadoEm }` (201).
  - `GET /notas/:id/observacoes` → `{ data: ObservacaoResumo[] }` com `{ id, texto, criadoEm, autor: { id, nome, perfil } }` (autenticado, mesma regra de posse).
  - Método `NotasService.notificarAdminsFornecedorObservacao(notaId, autor, texto, ip)` — usado na Task 5; nesta task pode ficar no service.

- [ ] **Step 1: Escrever teste que falha (criar e listar observações)**

```ts
it('FORNECEDOR can add observations to own nota and list them (ADMIN sees too)', async () => {
  // cria nota como fornecedor A
  const hoje = todaySaoPaulo();
  const mes = currentMonthSaoPaulo();
  const createRes = await request(app.getHttpServer())
    .post('/api/v1/notas')
    .set('Authorization', `Bearer ${fornecedorAToken}`)
    .send({
      hospitalLocal: 'Rede Medical — Central',
      tipoNota: 'VENDA_DIRETA',
      serieNfe: '1',
      numeroNfe: String(Math.floor(100000 + Math.random() * 899999)),
      dataEmissao: hoje,
      valorTotal: '100.00',
      vencimento: hoje,
      mesReferencia: mes,
    })
    .expect(201);
  const notaId = createRes.body.id;

  const obsRes = await request(app.getHttpServer())
    .post(`/api/v1/notas/${notaId}/observacoes`)
    .set('Authorization', `Bearer ${fornecedorAToken}`)
    .send({ texto: 'Nota entregue em 3 lotes' })
    .expect(201);
  expect(obsRes.body.texto).toBe('Nota entregue em 3 lotes');

  const listRes = await request(app.getHttpServer())
    .get(`/api/v1/notas/${notaId}/observacoes`)
    .set('Authorization', `Bearer ${fornecedorAToken}`)
    .expect(200);
  expect(listRes.body.data).toHaveLength(1);
  expect(listRes.body.data[0].autor.nome).toBe('Carlos Eduardo Souza');

  // admin também vê
  const adminList = await request(app.getHttpServer())
    .get(`/api/v1/notas/${notaId}/observacoes`)
    .set('Authorization', `Bearer ${adminToken}`)
    .expect(200);
  expect(adminList.body.data).toHaveLength(1);
});

it('FORNECEDOR cannot add observation to another supplier nota (404)', async () => {
  const hoje = todaySaoPaulo();
  const mes = currentMonthSaoPaulo();
  const createRes = await request(app.getHttpServer())
    .post('/api/v1/notas')
    .set('Authorization', `Bearer ${fornecedorBToken}`)
    .send({
      hospitalLocal: 'Rede Medical — Sul',
      tipoNota: 'VENDA_DIRETA',
      serieNfe: '1',
      numeroNfe: String(Math.floor(100000 + Math.random() * 899999)),
      dataEmissao: hoje,
      valorTotal: '100.00',
      vencimento: hoje,
      mesReferencia: mes,
    })
    .expect(201);
  const notaBId = createRes.body.id;

  await request(app.getHttpServer())
    .post(`/api/v1/notas/${notaBId}/observacoes`)
    .set('Authorization', `Bearer ${fornecedorAToken}`)
    .send({ texto: 'intrusao' })
    .expect(404);
});
```

- [ ] **Step 2: Rodar testes para ver falhar**

Run: `cd apps/api && ./node_modules/.bin/vitest run test/api.integration.spec.ts -t "observ" 2>&1 | tail -20`
Expected: FAIL — endpoint 404.

- [ ] **Step 3: Implementar rotas no controller**

Em `apps/api/src/notas/notas.controller.ts`, adicionar:

```ts
@Get(':id/observacoes')
observacoes(@Param('id') id: string, @CurrentUser() user: AuthUser) {
  return this.service.listObservacoes(id, user);
}

@Post(':id/observacoes')
@HttpCode(HttpStatus.CREATED)
async addObservacao(
  @Param('id') id: string,
  @Body(new ZodValidationPipe(createObservacaoSchema)) body: CreateObservacaoInput,
  @CurrentUser() user: AuthUser,
  @Req() req: Request,
) {
  return this.service.addObservacao(id, body, user, getClientIp(req));
}
```

Importar `CreateObservacaoInput`, `createObservacaoSchema` de `@opme/shared`.

- [ ] **Step 4: Implementar `addObservacao` e `listObservacoes` no service**

Em `apps/api/src/notas/notas.service.ts`:

```ts
private assertAcessoNota(nota: { id: string; fornecedorId: string }, actor: AuthUser) {
  if (actor.perfil === Perfil.FORNECEDOR && nota.fornecedorId !== actor.empresaId) {
    throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
  }
}

async listObservacoes(id: string, actor: AuthUser) {
  const nota = await this.prisma.notaFiscal.findUnique({ where: { id }, select: { id: true, fornecedorId: true } });
  if (!nota) throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
  this.assertAcessoNota(nota, actor);

  const rows = await this.prisma.notaObservacao.findMany({
    where: { notaId: id },
    orderBy: { criadoEm: 'asc' },
    select: {
      id: true,
      texto: true,
      criadoEm: true,
      autor: { select: { id: true, nome: true, perfil: true } },
    },
  });
  return { data: rows.map((r) => ({ ...r, criadoEm: r.criadoEm.toISOString() })) };
}

async addObservacao(id: string, input: CreateObservacaoInput, actor: AuthUser, ip: string) {
  const nota = await this.prisma.notaFiscal.findUnique({ where: { id }, select: { id: true, fornecedorId: true } });
  if (!nota) throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
  this.assertAcessoNota(nota, actor);

  const obs = await this.prisma.$transaction(async (tx) => {
    const created = await tx.notaObservacao.create({
      data: { notaId: id, autorId: actor.id, texto: input.texto },
      select: { id: true, texto: true, criadoEm: true, autor: { select: { id: true, nome: true, perfil: true } } },
    });
    await this.audit.log(
      { usuarioId: actor.id, empresaId: nota.fornecedorId, acao: 'NOTA_OBSERVACAO_CRIADA', entidade: 'NotaFiscal', entidadeId: id, detalhe: { texto: input.texto }, ip },
      tx,
    );
    return created;
  });

  if (actor.perfil === Perfil.FORNECEDOR) {
    await this.notificarAdminsFornecedorObservacao(id, actor, input.texto, ip);
  }
  return { id: obs.id, texto: obs.texto, criadoEm: obs.criadoEm.toISOString(), autor: obs.autor };
}
```

Adicionar o método (implementação completa na Task 5; nesta task deixar stub que cria notificações para ADMINS ativos):

```ts
async notificarAdminsFornecedorObservacao(notaId: string, autor: AuthUser, texto: string, ip: string) {
  const admins = await this.prisma.usuario.findMany({
    where: { perfil: Perfil.ADMIN, ativo: true },
    select: { id: true },
  });
  if (admins.length === 0) return;
  const mensagem = `Novo comentário de ${autor.nome} na NF-e`;
  const link = `/notas/${notaId}`;
  await this.prisma.notificacao.createMany({
    data: admins.map((a) => ({
      destinatarioId: a.id,
      origemTipo: 'FORNECEDOR_OBSERVACAO',
      origemNotaId: notaId,
      mensagem,
      link,
    })),
  });
}
```

- [ ] **Step 5: Rodar testes**

Run: `cd apps/api && ./node_modules/.bin/vitest run 2>&1 | tail -20`
Expected: novos testes passam; demais passam.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/notas/notas.controller.ts apps/api/src/notas/notas.service.ts apps/api/test/api.integration.spec.ts
git commit -m "feat(notas): add observacoes endpoints per nota with admin notification trigger"
```

---

### Task 5: Módulo de Notificações (backend)

**Files:**
- Create: `apps/api/src/notificacoes/notificacoes.controller.ts`
- Create: `apps/api/src/notificacoes/notificacoes.service.ts`
- Create: `apps/api/src/notificacoes/notificacoes.module.ts`
- Modify: `apps/api/src/app.module.ts`
- Modify: `apps/api/src/notas/notas.service.ts` (mover `notificarAdminsFornecedorObservacao` para o novo service, se preferir — mas pode permanecer no NotasService)
- Modify: `apps/api/test/api.integration.spec.ts`

**Interfaces:**
- Produces:
  - `GET /notificacoes` (ADMIN; paginado limit=50) → `{ data: NotificacaoResumo[], meta: { naoLidas: number } }`.
  - `GET /notificacoes/nao-lidas` → `{ total: number }`.
  - `POST /notificacoes/:id/lida` → `{ ok: true }` (marca lida; 404 se não pertence ao usuário).
  - Regras: só ADMIN acessa; FORNECEDOR recebe 403 via `@Roles(Perfil.ADMIN)`.

- [ ] **Step 1: Escrever teste que falha (notificações)**

```ts
it('ADMIN receives notification when FORNECEDOR adds observation', async () => {
  const hoje = todaySaoPaulo();
  const mes = currentMonthSaoPaulo();
  const createRes = await request(app.getHttpServer())
    .post('/api/v1/notas')
    .set('Authorization', `Bearer ${fornecedorAToken}`)
    .send({
      hospitalLocal: 'Rede Medical — Central',
      tipoNota: 'VENDA_DIRETA',
      serieNfe: '1',
      numeroNfe: String(Math.floor(100000 + Math.random() * 899999)),
      dataEmissao: hoje,
      valorTotal: '100.00',
      vencimento: hoje,
      mesReferencia: mes,
    })
    .expect(201);
  const notaId = createRes.body.id;

  await request(app.getHttpServer())
    .post(`/api/v1/notas/${notaId}/observacoes`)
    .set('Authorization', `Bearer ${fornecedorAToken}`)
    .send({ texto: 'Aguardando conferência' })
    .expect(201);

  const naoLidas = await request(app.getHttpServer())
    .get('/api/v1/notificacoes/nao-lidas')
    .set('Authorization', `Bearer ${adminToken}`)
    .expect(200);
  expect(naoLidas.body.total).toBeGreaterThanOrEqual(1);

  const list = await request(app.getHttpServer())
    .get('/api/v1/notificacoes')
    .set('Authorization', `Bearer ${adminToken}`)
    .expect(200);
  expect(list.body.data[0].mensagem).toContain('Carlos Eduardo Souza');
  expect(list.body.meta.naoLidas).toBeGreaterThanOrEqual(1);

  // fornecedor não acessa notificações
  await request(app.getHttpServer())
    .get('/api/v1/notificacoes')
    .set('Authorization', `Bearer ${fornecedorAToken}`)
    .expect(403ipse / 403 ^ 403);
});
```

- [ ] **Step 2: Rodar teste para ver falhar**

Run: `cd apps/api && ./node_modules/.bin/vitest run test/api.integration.spec.ts -t "notification" 2>&1 | tail -20`
Expected: FAIL — 404.

- [ ] **Step 3: Implementar `notificacoes.service.ts`**

```ts
@Injectable()
export class NotificacoesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthUser) {
    const [rows, naoLidas] = await Promise.all([
      this.prisma.notificacao.findMany({
        where: { destinatarioId: actor.id },
        orderBy: { criadoEm: 'desc' },
        take: 50,
      }),
      this.prisma.notificacao.count({ where: { destinatarioId: actor.id, lidaEm: null } }),
    ]);
    return {
      data: rows.map((r) => ({
        id: r.id,
        mensagem: r.mensagem,
        link: r.link,
        origemTipo: r.origemTipo,
        lidaEm: r.lidaEm ? r.lidaEm.toISOString() : null,
        criadoEm: r.criadoEm.toISOString(),
      })),
      meta: { naoLidas },
    };
  }

  async naoLidas(actor: AuthUser) {
    const total = await this.prisma.notificacao.count({
      where: { destinatarioId: actor.id, lidaEm: null },
    });
    return { total };
  }

  async marcarLida(id: string, actor: AuthUser) {
    const res = await this.prisma.notificacao.updateMany({
      where: { id, destinatarioId: actor.id },
      data: { lidaEm: new Date() },
    });
    if (res.count === 0) {
      throw new AppException('NOT_FOUND', 'Notificação não encontrada.', HttpStatus.NOT_FOUND);
    }
    return { ok: true };
  }
}
```

- [ ] **Step 4: Implementar `notificacoes.controller.ts` e `module.ts`**

Controller: `@Controller('notificacoes')`, `@UseGuards(JwtAuthGuard, RolesGuard)`, `@Roles(Perfil.ADMIN)`. Rotas `GET`, `GET nao-lidas`, `POST :id/lida`.
Module: `@Module({ controllers: [NotificacoesController], providers: [NotificacoesService] })`.
Importar `NotificacoesModule` em `app.module.ts`.

- [ ] **Step 5: Rodar testes**

Run: `cd apps/api && ./node_modules/.bin/vitest run 2>&1 | tail -20`
Expected: novos testes passam.

- [ ] **Step 6: Commit**

```bash
git add apps/api/src/notificacoes apps/api/src/app.module.ts apps/api/test/api.integration.spec.ts
git commit -m "feat(notificacoes): add module with list, unread count and mark-read endpoints"
```

---

### Task 6: UI — Observações na página da nota

**Files:**
- Modify: `apps/web/src/app/notas/[id]/page.tsx`

**Interfaces:**
- Consumes: `POST /notas/:id/observacoes`, `GET /notas/:id/observacoes` (via `apiFetch`).
- Produces: seção "Observações" na página de detalhe da nota, visível a ADMIN e FORNECEDOR (do dono). Campo textarea + botão "Enviar"; lista em ordem cronológica com autor e data. Para FORNECEDOR também permite enviar; para ADMIN também (sem disparo de notificação).

- [ ] **Step 1: Adicionar estado e carregamento**

No `NotaDetailPage`, adicionar:
```ts
interface ObservacaoResumo {
  id: string;
  texto: string;
  criadoEm: string;
  autor: { id: string; nome: string; perfil: string };
}
const [observacoes, setObservacoes] = useState<ObservacaoResumo[]>([]);
const [obsTexto, setObsTexto] = useState('');
const [sendingObs, setSendingObs] = useState(false);
```
No `load()`, chamar `apiFetch<{ data: ObservacaoResumo[] }>(`/notas/${id}/observacoes`)` junto com nota e histórico.

- [ ] **Step 2: Handler `enviarObservacao`**

```ts
const enviarObservacao = async (e: React.FormEvent) => {
  e.preventDefault();
  if (!nota || !obsTexto.trim()) return;
  setSendingObs(true);
  setFeedback(null);
  try {
    await apiFetch(`/notas/${nota.id}/observacoes`, { method: 'POST', body: { texto: obsTexto.trim() } });
    setObsTexto('');
    const r = await apiFetch<{ data: ObservacaoResumo[] }>(`/notas/${nota.id}/observacoes`);
    setObservacoes(r.data);
    setFeedback({ type: 'ok', msg: 'Observação adicionada.' });
  } catch (err) {
    setFeedback({ type: 'err', msg: err instanceof ApiError ? err.message : 'Erro ao enviar observação.' });
  } finally {
    setSendingObs(false);
  }
};
```

- [ ] **Step 3: Renderizar seção "Observações"**

Após o card "Dados Fiscais & Financeiros" (dentro da coluna `lg:col-span-2`), adicionar card com título "Observações", lista (autor · data, texto) e formulário com textarea `maxLength={1000}` e botão "Enviar" (desabilitado quando vazio/enviando).

- [ ] **Step 4: Typecheck**

Run: `cd apps/web && ./node_modules/.bin/tsc --noEmit`
Expected: sem erros.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/notas/[id]/page.tsx
git commit -m "feat(web): add observacoes section on nota detail page"
```

---

### Task 7: UI — Sino de Notificações no AppShell

**Files:**
- Modify: `apps/web/src/components/AppShell.tsx`

**Interfaces:**
- Consumes: `GET /notificacoes`, `GET /notificacoes/nao-lidas`, `POST /notificacoes/:id/lida`.
- Produces: botão sino (ícone `Bell`) no cabeçalho (desktop aside + mobile header) visível somente para ADMIN; badge com número de não-lidas; dropdown com lista (mensagem, link para nota, tempo relativo) e "marcar como lida" ao clicar; fechar ao clicar fora (backdrop).

- [ ] **Step 1: Estado e carregamento no AppShell**

```ts
interface NotificacaoItem {
  id: string;
  mensagem: string;
  link: string;
  origemTipo: string;
  lidaEm: string | null;
  criadoEm: string;
}
const [notificacoes, setNotificacoes] = useState<NotificacaoItem[]>([]);
const [naoLidas, setNaoLidas] = useState(0);
const [showNotif, setShowNotif] = useState(false);
```
Adicionar `useEffect` (só se `user?.perfil === 'ADMIN'`) que carrega na primeira montagem e a cada 60s (setInterval) e ao abrir o dropdown. Poll a cada 60s.

- [ ] **Step 2: Renderizar sino no aside (desktop)**

No topo do aside, ao lado da logo ou no bloco do usuário, adicionar:

```tsx
{user?.perfil === 'ADMIN' && (
  <div className="relative">
    <button onClick={() => { setShowNotif(v => !v); carregarNotificacoes(); }} className="relative rounded-lg p-2 text-[#9CA1AA] hover:bg-[#1E2024] hover:text-[#E6E7EA]" aria-label="Notificações">
      <Bell className="h-4 w-4" />
      {naoLidas > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">{naoLidas}</span>
      )}
    </button>
    {showNotif && ( <dropdown/> )}
  </div>
)}
```

Dropdown: lista `notificacoes.map`, com item clicável que navega a `n.link` e chama `marcarLida(id)`. Rodapé com total de não-lidas. Backdrop transparente para fechar.

- [ ] **Step 3: Renderizar sino no header mobile**

No `<header>` mobile, antes dos links, adicionar o mesmo sino (compacto).

- [ ] **Step 4: Typecheck**

Run: `cd apps/web && ./node_modules/.bin/tsc --noEmit`
Expected: sem erros.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/components/AppShell.tsx
git commit -m "feat(web): add notifications bell in AppShell for ADMIN"
```

---

### Task 8: Seed e testes finais

**Files:**
- Modify: `apps/api/prisma/seed.ts`

**Interfaces:**
- Produces: seed cria uma observação de exemplo e uma notificação para o ADMIN (opcional, para demonstração).

- [ ] **Step 1: Adicionar observação e notificação ao seed**

Ao final do `main()` do seed (após criar nota), criar:
```ts
await prisma.notaObservacao.create({
  data: { notaId: <uma nota existente>, autorId: carlos.id, texto: 'Nota entregue em 2 lotes — aguardando conferência.' },
});
await prisma.notificacao.createMany({
  data: [ana.id, gestor.id].map((destinatarioId) => ({
    destinatarioId,
    origemTipo: 'FORNECEDOR_OBSERVACAO',
    origemNotaId: <mesma nota>,
    mensagem: 'Novo comentário de Carlos Eduardo Souza na NF-e',
    link: `/notas/<mesma nota>`,
  })),
});
```

- [ ] **Step 2: Rodar seed**

Run: `cd apps/api && ./node_modules/.bin/prisma db seed` (ou `tsx prisma/seed.ts`)
Expected: sem erros; tabelas populadas.

- [ ] **Step 3: Rodar toda a suíte**

Run:
```bash
cd apps/api && ./node_modules/.bin/vitest run
cd ../web && ./node_modules/.bin/tsc --noEmit
```
Expected: todos passam.

- [ ] **Step 4: Verificação manual (opcional)**

Reiniciar API (nest start --watch já recarrega). Logar como fornecedor, abrir nota, adicionar observação; logar como admin e ver sino com badge.

- [ ] **Step 5: Commit**

```bash
git add apps/api/prisma/seed.ts
git commit -m "feat(seed): add sample observacao and notifications"
```