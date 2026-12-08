import 'dotenv/config';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module';
import { LoginRateLimiter } from '../src/auth/login-rate-limiter.service';
import { configureApp } from '../src/main';
import { PrismaService } from '../src/prisma/prisma.service';
import { addDaysIso, currentMonthSaoPaulo, todaySaoPaulo } from '@opme/shared';

describe('OPME API Integration Tests', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let rateLimiter: LoginRateLimiter;
  let adminToken: string;
  let fornecedorAToken: string;
  let fornecedorBToken: string;
  let fornecedorAId: string;
  let fornecedorBId: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    prisma = app.get(PrismaService);
    rateLimiter = app.get(LoginRateLimiter);
    rateLimiter.clearAll();

    // Login com usuários do seed
    const adminRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ana.opme@redemedical.com.br', senha: 'Admin@1234' })
      .expect(201);
    adminToken = adminRes.body.token;

    const fornARes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'carlos@medsupply.com.br', senha: 'Fornecedor@123' })
      .expect(201);
    fornecedorAToken = fornARes.body.token;
    fornecedorAId = fornARes.body.usuario.empresaId;

    const fornBRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'fernanda@ortobrasil.com.br', senha: 'Fornecedor@123' })
      .expect(201);
    fornecedorBToken = fornBRes.body.token;
    fornecedorBId = fornBRes.body.usuario.empresaId;
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health returns 200 ok', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', db: 'up' });
  });

  it('enforces RBAC: FORNECEDOR gets 403 on admin routes', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/empresas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/dashboard/resumo')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .expect(403);
  });

  it('handles refresh token rotation and revokes family on reuse', async () => {
    const agent = request.agent(app.getHttpServer());
    const loginRes = await agent
      .post('/api/v1/auth/login')
      .send({ email: 'carlos@medsupply.com.br', senha: 'Fornecedor@123' })
      .expect(201);
    expect(loginRes.headers['set-cookie']).toBeDefined();
    const firstCookie = loginRes.headers['set-cookie'][0];

    // Rotate once
    const refresh1 = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie)
      .expect(201);
    expect(refresh1.body.token).toBeTruthy();
    const secondCookie = refresh1.headers['set-cookie'][0];

    // Reuse revoked firstCookie -> 401 and revokes entire family
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', firstCookie)
      .expect(401);

    // Second cookie is now also revoked!
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', secondCookie)
      .expect(401);
  });

  it('full OPME invoice lifecycle: create, idempotency, isolation (404), encryption, reject, atomic reenvio, approve, pay, immutability', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const uniqueNfe = String(Math.floor(100000 + Math.random() * 899999));
    const idemKey = randomUUID();

    const payload = {
      hospitalLocal: 'Rede Medical — Centro Cirúrgico',
      paciente: 'Paciente Teste Integração',
      atendimentoCodigo: 'AT-TEST-9901',
      convenio: 'Unimed',
      numeroGuia: 'GUIA-INT-001',
      dataCirurgia: addDaysIso(hoje, -3),
      cirurgiao: 'Dr. Teste Cirurgião',
      tipoNota: 'VENDA_DIRETA',
      serieNfe: '1',
      numeroNfe: uniqueNfe,
      dataEmissao: addDaysIso(hoje, -2),
      valorTotal: '5500.00',
      vencimento: addDaysIso(hoje, 15),
      mesReferencia: mes,
      observacoes: 'Material OPME teste',
    };

    // 1. Create note as Fornecedor A
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', idemKey)
      .send(payload)
      .expect(201);

    const notaId = createRes.body.id as string;
    expect(createRes.body.statusPagamento).toBe('PENDENTE');
    expect(createRes.body.versao).toBe(1);
    expect(createRes.body.fornecedorId).toBe(fornecedorAId);

    // 2. Idempotency replay with same key & body returns same result
    const replayRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', idemKey)
      .send(payload)
      .expect(201);
    expect(replayRes.body.id).toBe(notaId);

    // 3. Idempotency conflict with same key & different body -> 409
    await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', idemKey)
      .send({ ...payload, valorTotal: '6000.00' })
      .expect(409);

    // 4. Verify PHI is encrypted in Postgres (INV-29)
    const rawRow = await prisma.notaFiscal.findUniqueOrThrow({ where: { id: notaId } });
    expect(rawRow.paciente).not.toContain('Paciente Teste');
    expect(rawRow.atendimentoCodigo).not.toContain('AT-TEST-9901');

    // 5. Tenant isolation: Fornecedor B gets 404 on detail and never sees note in list
    await request(app.getHttpServer())
      .get(`/api/v1/notas/${notaId}`)
      .set('Authorization', `Bearer ${fornecedorBToken}`)
      .expect(404);

    const listB = await request(app.getHttpServer())
      .get(`/api/v1/notas?fornecedorId=${fornecedorAId}&busca=${uniqueNfe}`)
      .set('Authorization', `Bearer ${fornecedorBToken}`)
      .expect(200);
    expect(listB.body.data).toHaveLength(0);

    // 6. List filters by paciente (decrypted in-memory) and detail decrypts paciente + atendimento
    const listA = await request(app.getHttpServer())
      .get(`/api/v1/notas?paciente=${encodeURIComponent('Integracao')}&busca=${uniqueNfe}`)
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .expect(200);
    expect(listA.body.data).toHaveLength(1);
    expect(listA.body.data[0].paciente).toBe('Paciente Teste Integração');

    const detailA = await request(app.getHttpServer())
      .get(`/api/v1/notas/${notaId}`)
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .expect(200);
    expect(detailA.body.paciente).toBe('Paciente Teste Integração');
    expect(detailA.body.atendimentoCodigo).toBe('AT-TEST-9901');

    // 7. ADMIN rejects without motivo -> 422
    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"1"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'REJEITADA' })
      .expect(422);

    // 8. ADMIN rejects with motivo -> 200 (versao 2)
    const rejectRes = await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"1"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'REJEITADA', motivo: 'Guia divergente' })
      .expect(200);
    expect(rejectRes.body.statusPagamento).toBe('REJEITADA');
    expect(rejectRes.body.versao).toBe(2);

    // 9. Reenvio without changes -> 422 NO_CHANGES
    await request(app.getHttpServer())
      .post(`/api/v1/notas/${notaId}/reenvio`)
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('If-Match', '"2"')
      .set('Idempotency-Key', randomUUID())
      .send(payload)
      .expect(422);

    // 10. Reenvio with corrected guia -> 200 PENDENTE (versao 3)
    const reenvioRes = await request(app.getHttpServer())
      .post(`/api/v1/notas/${notaId}/reenvio`)
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('If-Match', '"2"')
      .set('Idempotency-Key', randomUUID())
      .send({ ...payload, numeroGuia: 'GUIA-INT-002-CORRIGIDA' })
      .expect(200);
    expect(reenvioRes.body.statusPagamento).toBe('PENDENTE');
    expect(reenvioRes.body.versao).toBe(3);

    // 11. Stale If-Match -> 409 VERSION_CONFLICT
    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"2"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'APRAZADA', dataPrevisaoPagamento: hoje })
      .expect(409);

    // 12. Aprazar (aprovar p/ pgto) -> Liquidar -> Immutability check
    const approveRes = await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"3"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'APRAZADA', dataPrevisaoPagamento: hoje })
      .expect(200);
    expect(approveRes.body.versao).toBe(4);

    const payRes = await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"4"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'PAGA', dataPagamento: hoje })
      .expect(200);
    expect(payRes.body.statusPagamento).toBe('PAGA');
    expect(payRes.body.versao).toBe(5);

    // Cannot edit or change status of PAGA note -> 409
    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"5"')
      .send({ observacoes: 'Tentativa ilegal' })
      .expect(409);

    // History endpoint returns sanitized audit trail without PHI
    const histRes = await request(app.getHttpServer())
      .get(`/api/v1/notas/${notaId}/historico`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(histRes.body.data.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(histRes.body.data)).not.toContain('Paciente Teste');

    // Cleanup test note + audit rows created in this test
    await prisma.auditoria.deleteMany({ where: { entidadeId: notaId } });
    await prisma.notaFiscal.delete({ where: { id: notaId } });
  });

  it('ADMIN can launch a note on behalf of an active supplier (OPME operational workflow)', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const uniqueNfe = String(Math.floor(100000 + Math.random() * 899999));

    const res = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        fornecedorId: fornecedorBId,
        hospitalLocal: 'Rede Medical — Central',
        paciente: 'Paciente Lançamento OPME',
        atendimentoCodigo: 'AT-OPME-555',
        convenio: 'Bradesco Saúde',
        dataCirurgia: addDaysIso(hoje, -1),
        cirurgiao: 'Dr. Plantonista',
        tipoNota: 'REMESSA',
        serieNfe: '1',
        numeroNfe: uniqueNfe,
        dataEmissao: hoje,
        valorTotal: '3200.00',
        vencimento: addDaysIso(hoje, 10),
        mesReferencia: mes,
      })
      .expect(201);

    expect(res.body.fornecedorId).toBe(fornecedorBId);

    await prisma.auditoria.deleteMany({ where: { entidadeId: res.body.id } });
    await prisma.notaFiscal.delete({ where: { id: res.body.id } });
  });

  it('Dashboard resumo returns accurate financial KPIs and overdue alerts', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/dashboard/resumo')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(res.body).toHaveProperty('aPagar.valor');
    expect(res.body).toHaveProperty('pago.valor');
    expect(res.body).toHaveProperty('contagemPorStatus.APRAZADA');
    expect(res.body).toHaveProperty('contagemPorStatus.EM_ANALISE_GLOSA');
    expect(res.body).toHaveProperty('aguardandoConferenciaGestor');
    expect(res.body).toHaveProperty('alertasVencimento.vencidas.quantidade');
    expect(res.body).toHaveProperty('alertasVencimento.vencendo7Dias.quantidade');
  });

  it('supports APRAZADA, EM_ANALISE_GLOSA and Gestor final approval ("Conferido por")', async () => {
    const gestorLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'gestor.opme@redemedical.com.br', senha: 'Gestor@1234' })
      .expect(201);
    expect(gestorLogin.body.usuario.isGestor).toBe(true);
    const gestorToken = gestorLogin.body.token as string;

    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const uniqueNfe = String(Math.floor(100000 + Math.random() * 899999));

    const created = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        hospitalLocal: 'Rede Medical — Central',
        paciente: 'Paciente Teste Gestor',
        atendimentoCodigo: 'AT-GESTOR-01',
        convenio: 'SulAmérica',
        dataCirurgia: addDaysIso(hoje, -2),
        cirurgiao: 'Dr. Gestor Teste',
        tipoNota: 'VENDA_DIRETA',
        serieNfe: '1',
        numeroNfe: uniqueNfe,
        dataEmissao: addDaysIso(hoje, -1),
        valorTotal: '9100.00',
        vencimento: addDaysIso(hoje, 15),
        mesReferencia: mes,
      })
      .expect(201);
    const notaId = created.body.id as string;

    // 1. Admin marca como EM_ANALISE_GLOSA
    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"1"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'EM_ANALISE_GLOSA', motivo: 'Divergência de 1 parafuso na folha de sala' })
      .expect(200);

    // 2. Admin marca como APRAZADA (sem dataPrevisaoPagamento -> 422)
    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"2"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'APRAZADA' })
      .expect(422);

    // Admin marca como APRAZADA com data prevista válida -> 200 (versao 3)
    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"2"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'APRAZADA', dataPrevisaoPagamento: addDaysIso(hoje, 10) })
      .expect(200);

    // 3. Admin comum (não gestor) tenta dar aval final -> 403 GESTOR_REQUIRED
    await request(app.getHttpServer())
      .post(`/api/v1/notas/${notaId}/conferir`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ observacao: 'Tentativa sem ser gestor' })
      .expect(403);

    // 4. Gestor dá aval final na nota APRAZADA -> 200
    const conf1 = await request(app.getHttpServer())
      .post(`/api/v1/notas/${notaId}/conferir`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ observacao: 'Data confirmada com tesouraria.' })
      .expect(200);
    expect(conf1.body.conferidoPor.nome).toBeTruthy();

    // 4b. Fornecedor NÃO vê previsão de pagamento nem conferência interna!
    const fornView = await request(app.getHttpServer())
      .get(`/api/v1/notas/${notaId}`)
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .expect(200);
    expect(fornView.body.statusPagamento).toBe('APRAZADA');
    expect(fornView.body.dataPrevisaoPagamento).toBeNull();
    expect(fornView.body.conferidoPor).toBeNull();

    // 5. Admin marca como PAGA -> limpa conferência anterior para novo aval
    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"3"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'PAGA', dataPagamento: hoje })
      .expect(200);

    const detailAfterPay = await request(app.getHttpServer())
      .get(`/api/v1/notas/${notaId}`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .expect(200);
    expect(detailAfterPay.body.conferidoPor).toBeNull();

    // 6. Gestor dá aval final mesmo em nota PAGA -> 200
    const conf2 = await request(app.getHttpServer())
      .post(`/api/v1/notas/${notaId}/conferir`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ observacao: 'Pagamento confirmado no extrato bancário.' })
      .expect(200);
    expect(conf2.body.conferidoPor.nome).toBeTruthy();

    await prisma.auditoria.deleteMany({ where: { entidadeId: notaId } });
    await prisma.notaFiscal.delete({ where: { id: notaId } });
  });

  it('registra, expõe e remove a glosa do material (flag de relatório)', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        hospitalLocal: 'Rede Medical — Central',
        tipoNota: 'VENDA_DIRETA',
        serieNfe: '1',
        numeroNfe: String(Math.floor(100000 + Math.random() * 899999)),
        dataEmissao: hoje,
        valorTotal: '12400.00',
        vencimento: hoje,
        mesReferencia: mes,
      })
      .expect(201);
    const notaId = createRes.body.id as string;

    // Sem glosa: flag false, valor nulo e final igual ao total
    const inicial = await request(app.getHttpServer())
      .get(`/api/v1/notas/${notaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(inicial.body.analisadaComGlosa).toBe(false);
    expect(inicial.body.valorGlosa).toBeNull();
    expect(inicial.body.valorFinal).toBe('12400.00');

    // Valor maior que a nota -> 422
    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/glosa`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"1"')
      .send({ analisadaComGlosa: true, valorGlosa: '12400.01' })
      .expect(422);

    // FORNECEDOR não escreve -> 403
    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/glosa`)
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('If-Match', '"1"')
      .send({ analisadaComGlosa: true, valorGlosa: '1500.00' })
      .expect(403);

    // ADMIN registra glosa -> 200, versao incrementada
    const glosado = await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/glosa`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"1"')
      .send({ analisadaComGlosa: true, valorGlosa: '1500.00' })
      .expect(200);
    expect(glosado.body).toMatchObject({
      analisadaComGlosa: true,
      valorGlosa: '1500.00',
      valorFinal: '10900.00',
      versao: 2,
    });

    // Listagem expõe os três valores para ADMIN
    const listaAdmin = await request(app.getHttpServer())
      .get('/api/v1/notas?limit=100')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const itemAdmin = listaAdmin.body.data.find((n: { id: string }) => n.id === notaId);
    expect(itemAdmin.valorGlosa).toBe('1500.00');
    expect(itemAdmin.valorFinal).toBe('10900.00');

    const listaForn = await request(app.getHttpServer())
      .get('/api/v1/notas?limit=100')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .expect(200);
    // Glosa é controle interno: fornecedor não vê o flag nem o valor
    const itemForn = listaForn.body.data.find((n: { id: string }) => n.id === notaId);
    expect(itemForn.analisadaComGlosa).toBe(false);
    expect(itemForn.valorGlosa).toBeNull();
    expect(itemForn.valorFinal).toBe('12400.00');

    // Concorrência: If-Match obsoleto -> 409
    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/glosa`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"1"')
      .send({ analisadaComGlosa: true, valorGlosa: '2000.00' })
      .expect(409);

    // Remover flag -> limpa valor e final volta ao total
    const removido = await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/glosa`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"2"')
      .send({ analisadaComGlosa: false })
      .expect(200);
    expect(removido.body).toMatchObject({
      analisadaComGlosa: false,
      valorGlosa: null,
      valorFinal: '12400.00',
      versao: 3,
    });

    await prisma.notaFiscal.delete({ where: { id: notaId } });
  });

  it('bloqueia glosa em nota paga', async () => {
    const paga = await prisma.notaFiscal.findFirst({
      where: { statusPagamento: 'PAGA' },
      select: { id: true, versao: true },
    });
    expect(paga).toBeTruthy();
    if (!paga) return;

    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${paga.id}/glosa`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', `"${paga.versao}"`)
      .send({ analisadaComGlosa: true, valorGlosa: '10.00' })
      .expect(409);
  });

  it('FORNECEDOR cannot edit an existing PENDENTE nota (403)', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', randomUUID())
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

    await prisma.notaFiscal.delete({ where: { id: notaId } });
  });

  it('FORNECEDOR can add observations to own nota and list them (ADMIN sees too)', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', randomUUID())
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

    const adminList = await request(app.getHttpServer())
      .get(`/api/v1/notas/${notaId}/observacoes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminList.body.data).toHaveLength(1);

    await prisma.notaFiscal.delete({ where: { id: notaId } });
  });

  it('FORNECEDOR cannot add observation to another supplier nota (404)', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorBToken}`)
      .set('Idempotency-Key', randomUUID())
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

    await prisma.notaFiscal.delete({ where: { id: notaBId } });
  });

  it('ADMIN receives notification when FORNECEDOR adds observation', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', randomUUID())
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
    const obsNotif = list.body.data.find(
      (x: { origemTipo: string; origemNotaId: string; mensagem: string }) =>
        x.origemTipo === 'COMENTARIO_NOTA' && x.origemNotaId === notaId,
    );
    expect(obsNotif).toBeDefined();
    expect(obsNotif.mensagem).toContain('Carlos Eduardo Souza');
    expect(list.body.meta.naoLidas).toBeGreaterThanOrEqual(1);

    // Fornecedor acessa suas próprias notificações; como ele é o autor do
    // comentário, a notificação não vai para ele mesmo.
    const fornList = await request(app.getHttpServer())
      .get('/api/v1/notificacoes')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .expect(200);
    expect(fornList.body.data.some((x: { mensagem: string }) =>
      x.mensagem.includes('Carlos Eduardo Souza'),
    )).toBe(false);

    await prisma.notaFiscal.delete({ where: { id: notaId } });
  });

  it('ADMIN receives NEW_NOTA notification when FORNECEDOR creates a nota', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        hospitalLocal: 'Rede Medical — Central',
        tipoNota: 'VENDA_DIRETA',
        serieNfe: '1',
        numeroNfe: String(Math.floor(100000 + Math.random() * 899999)),
        dataEmissao: hoje,
        valorTotal: '100.00',
        vencimento: hoje,
        mesReferencia: mes,
        observacoes: 'Material OPME para conferência',
      })
      .expect(201);
    const notaId = createRes.body.id;

    const list = await request(app.getHttpServer())
      .get('/api/v1/notificacoes')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    const novaNota = list.body.data.find(
      (x: { origemTipo: string; origemNotaId: string }) =>
        x.origemTipo === 'NOVA_NOTA' && x.origemNotaId === notaId,
    );
    expect(novaNota).toBeDefined();
    expect(novaNota.preview).toBe('Material OPME para conferência');

    await prisma.notaFiscal.delete({ where: { id: notaId } });
  });

  it('AC-01: blocks glosa, status, conferir and observacoes on soft-deleted nota (404)', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const gestorLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'gestor.opme@redemedical.com.br', senha: 'Gestor@1234' })
      .expect(201);
    const gestorToken = gestorLogin.body.token as string;

    const createRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        hospitalLocal: 'Rede Medical — Central',
        tipoNota: 'VENDA_DIRETA',
        serieNfe: '1',
        numeroNfe: String(Math.floor(100000 + Math.random() * 899999)),
        dataEmissao: hoje,
        valorTotal: '500.00',
        vencimento: hoje,
        mesReferencia: mes,
      })
      .expect(201);
    const notaId = createRes.body.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/notas/${notaId}/excluir`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        confirmado: true,
        motivoTipo: 'ARQUIVO_ERRADO',
        motivoDetalhe: 'Arquivo enviado incorretamente para teste',
      })
      .expect(200);

    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/glosa`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"2"')
      .send({ analisadaComGlosa: true, valorGlosa: '50.00' })
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"2"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'APRAZADA', dataPrevisaoPagamento: hoje })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/v1/notas/${notaId}/conferir`)
      .set('Authorization', `Bearer ${gestorToken}`)
      .send({ observacao: 'Tentativa pós-exclusão' })
      .expect(404);

    await request(app.getHttpServer())
      .post(`/api/v1/notas/${notaId}/observacoes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ texto: 'Comentário em nota excluída' })
      .expect(404);

    await request(app.getHttpServer())
      .get(`/api/v1/notas/${notaId}/observacoes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    await prisma.notaFiscal.delete({ where: { id: notaId } });
  });

  it('AC-02: allows reissuing nota with same numero/serie and chaveAcesso after soft delete', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const numeroNfe = String(Math.floor(100000 + Math.random() * 899999));
    const chaveAcesso = `35261200000000000155001${numeroNfe.padStart(9, '0')}100000000001`.slice(0, 44);

    const firstRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        hospitalLocal: 'Rede Medical — Central',
        tipoNota: 'VENDA_DIRETA',
        serieNfe: '1',
        numeroNfe,
        chaveAcesso,
        dataEmissao: hoje,
        valorTotal: '800.00',
        vencimento: hoje,
        mesReferencia: mes,
      })
      .expect(201);
    const firstId = firstRes.body.id as string;

    await request(app.getHttpServer())
      .post(`/api/v1/notas/${firstId}/excluir`)
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .send({
        confirmado: true,
        motivoTipo: 'DADOS_INCORRETOS',
        motivoDetalhe: 'Correção de dados antes da conferência',
      })
      .expect(200);

    const secondRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        hospitalLocal: 'Rede Medical — Central',
        tipoNota: 'VENDA_DIRETA',
        serieNfe: '1',
        numeroNfe,
        chaveAcesso,
        dataEmissao: hoje,
        valorTotal: '850.00',
        vencimento: hoje,
        mesReferencia: mes,
      })
      .expect(201);
    const secondId = secondRes.body.id as string;
    expect(secondId).not.toBe(firstId);

    await prisma.notaFiscal.deleteMany({ where: { id: { in: [firstId, secondId] } } });
  });

  it('AC-03: dashboard resumo computes real aguardandoConferenciaGestor count', async () => {
    const hoje = todaySaoPaulo();
    const mes = currentMonthSaoPaulo();
    const createRes = await request(app.getHttpServer())
      .post('/api/v1/notas')
      .set('Authorization', `Bearer ${fornecedorAToken}`)
      .set('Idempotency-Key', randomUUID())
      .send({
        hospitalLocal: 'Rede Medical — Central',
        tipoNota: 'VENDA_DIRETA',
        serieNfe: '1',
        numeroNfe: String(Math.floor(100000 + Math.random() * 899999)),
        dataEmissao: hoje,
        valorTotal: '900.00',
        vencimento: hoje,
        mesReferencia: mes,
      })
      .expect(201);
    const notaId = createRes.body.id as string;

    await request(app.getHttpServer())
      .patch(`/api/v1/notas/${notaId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('If-Match', '"1"')
      .set('Idempotency-Key', randomUUID())
      .send({ status: 'APRAZADA', dataPrevisaoPagamento: hoje })
      .expect(200);

    const dash = await request(app.getHttpServer())
      .get(`/api/v1/dashboard/resumo?mesReferencia=${mes}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(dash.body.aguardandoConferenciaGestor).toBeGreaterThanOrEqual(1);

    await prisma.notaFiscal.delete({ where: { id: notaId } });
  });
});
