import { HttpStatus } from '@nestjs/common';
import { Perfil } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { AppException } from '../src/common/errors/app.exception';
import { NotasService } from '../src/notas/notas.service';

function makeFile(name: string, content = '%PDF-1.4\n%%EOF', size?: number) {
  const buffer = Buffer.from(content);
  return {
    originalname: name,
    buffer,
    size: size ?? buffer.length,
  };
}

function makeService() {
  const prisma = {
    notaFiscal: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
  } as any;
  const crypto = {} as any;
  const audit = { log: vi.fn() } as any;
  const idempotency = {
    validateKey: vi.fn((k?: string) => k || 'generated-key'),
    hashBody: vi.fn(() => 'batch-hash'),
    findReplay: vi.fn().mockResolvedValue(null),
    save: vi.fn().mockResolvedValue(undefined),
  } as any;
  const pdfParser = {} as any;

  const service = new NotasService(prisma, crypto, audit, idempotency, pdfParser);
  return { service, prisma, idempotency };
}

const adminActor = {
  id: 'user-admin',
  email: 'admin@opme.local',
  nome: 'Admin',
  perfil: Perfil.ADMIN,
  isGestor: true,
  empresaId: null,
};

const fornecedorActor = {
  id: 'user-forn',
  email: 'forn@opme.local',
  nome: 'Fornecedor',
  perfil: Perfil.FORNECEDOR,
  isGestor: false,
  empresaId: 'emp-forn-1',
};

describe('NotasService.importBatch (Spec 006)', () => {
  it('AC-01: importa lote com multiplos arquivos validos e retorna resumo consolidado', async () => {
    const { service } = makeService();
    vi.spyOn(service, 'importPdf')
      .mockResolvedValueOnce({
        autoImported: true,
        fornecedorAutoCadastrado: false,
        nota: { id: 'nota-1', numeroNfe: '1001', serieNfe: '1', valorTotal: '1500.00' },
        resolvedFornecedorId: 'emp-1',
        pdfStorageKey: 'k1.pdf',
        pdfOriginalName: 'nota1.pdf',
        extracted: { numeroNfe: '1001', serieNfe: '1', valorTotal: '1500.00', tipoNota: 'VENDA_DIRETA' as any },
        capturedFields: ['numeroNfe', 'valorTotal'],
        missingRequiredFields: [],
      })
      .mockResolvedValueOnce({
        autoImported: true,
        fornecedorAutoCadastrado: false,
        nota: { id: 'nota-2', numeroNfe: '1002', serieNfe: '1', valorTotal: '2500.00' },
        resolvedFornecedorId: 'emp-1',
        pdfStorageKey: 'k2.xml',
        pdfOriginalName: 'nota2.xml',
        extracted: { numeroNfe: '1002', serieNfe: '1', valorTotal: '2500.00', tipoNota: 'VENDA_DIRETA' as any },
        capturedFields: ['numeroNfe', 'valorTotal'],
        missingRequiredFields: [],
      });

    const res = await service.importBatch(
      [makeFile('nota1.pdf'), makeFile('nota2.xml', '<?xml version="1.0"?><NFe/>')],
      {},
      adminActor,
      undefined,
      '127.0.0.1',
    );

    expect(res.total).toBe(2);
    expect(res.importadas).toBe(2);
    expect(res.duplicadas).toBe(0);
    expect(res.erros).toBe(0);
    expect(res.resultados).toHaveLength(2);
    expect(res.resultados[0]).toMatchObject({
      arquivo: 'nota1.pdf',
      status: 'IMPORTADA',
      notaId: 'nota-1',
      numeroNfe: '1001',
    });
    expect(res.resultados[1]).toMatchObject({
      arquivo: 'nota2.xml',
      status: 'IMPORTADA',
      notaId: 'nota-2',
      numeroNfe: '1002',
    });
  });

  it('AC-02: isola falhas e classifica duplicadas sem abortar o lote nem vazar PII', async () => {
    const { service } = makeService();
    vi.spyOn(service, 'importPdf')
      .mockResolvedValueOnce({
        autoImported: true,
        fornecedorAutoCadastrado: false,
        nota: { id: 'nota-1', numeroNfe: '2001', serieNfe: '1', valorTotal: '900.00' },
        resolvedFornecedorId: 'emp-1',
        pdfStorageKey: 'k1.pdf',
        pdfOriginalName: 'ok.pdf',
        extracted: { numeroNfe: '2001', serieNfe: '1', valorTotal: '900.00', tipoNota: 'VENDA_DIRETA' as any },
        capturedFields: [],
        missingRequiredFields: [],
      })
      .mockRejectedValueOnce(
        new AppException(
          'NFE_DUPLICADA',
          'NF-e série 1 nº 2001 já cadastrada para este fornecedor.',
          HttpStatus.CONFLICT,
        ),
      )
      .mockRejectedValueOnce(
        new AppException(
          'PDF_PARSE_ERROR',
          'Não foi possível ler o texto do PDF enviado.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        ),
      );

    const res = await service.importBatch(
      [makeFile('ok.pdf'), makeFile('duplicada.pdf'), makeFile('../pasta/quebrado.pdf')],
      {},
      adminActor,
      undefined,
      '127.0.0.1',
    );

    expect(res.total).toBe(3);
    expect(res.importadas).toBe(1);
    expect(res.duplicadas).toBe(1);
    expect(res.erros).toBe(1);
    expect(res.resultados[0].status).toBe('IMPORTADA');
    expect(res.resultados[1].status).toBe('DUPLICADA');
    expect(res.resultados[2]).toMatchObject({
      arquivo: 'quebrado.pdf',
      status: 'ERRO',
    });
  });

  it('AC-03: bloqueia lote vazio, acima de 20 arquivos, acima de 50 MB e aplica anti-BOLA para FORNECEDOR', async () => {
    const { service } = makeService();

    await expect(service.importBatch([], {}, adminActor, undefined, '127.0.0.1')).rejects.toThrow(
      AppException,
    );

    const twentyOne = Array.from({ length: 21 }, (_, idx) => makeFile(`n${idx}.pdf`));
    await expect(
      service.importBatch(twentyOne, {}, adminActor, undefined, '127.0.0.1'),
    ).rejects.toThrow(AppException);

    const oversized = Array.from({ length: 6 }, (_, idx) =>
      makeFile(`big${idx}.pdf`, '%PDF-1.4', 9 * 1024 * 1024),
    );
    await expect(
      service.importBatch(oversized, {}, adminActor, undefined, '127.0.0.1'),
    ).rejects.toMatchObject({ status: HttpStatus.PAYLOAD_TOO_LARGE });

    const importSpy = vi.spyOn(service, 'importPdf').mockResolvedValueOnce({
      autoImported: true,
      fornecedorAutoCadastrado: false,
      nota: { id: 'nota-f1', numeroNfe: '3001', serieNfe: '1', valorTotal: '500.00' },
      resolvedFornecedorId: 'emp-forn-1',
      pdfStorageKey: 'kf1.pdf',
      pdfOriginalName: 'f1.pdf',
      extracted: { numeroNfe: '3001', serieNfe: '1', valorTotal: '500.00', tipoNota: 'VENDA_DIRETA' as any },
      capturedFields: [],
      missingRequiredFields: [],
    });

    await service.importBatch(
      [makeFile('f1.pdf')],
      { fornecedorId: 'outra-empresa-id' },
      fornecedorActor,
      undefined,
      '127.0.0.1',
    );

    expect(importSpy).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({ autoImport: true, fornecedorId: undefined }),
      fornecedorActor,
      '127.0.0.1',
    );
  });

  it('AC-04: retorna resposta em cache quando Idempotency-Key ja foi processada', async () => {
    const { service, idempotency } = makeService();
    const cachedBody = {
      total: 1,
      importadas: 1,
      duplicadas: 0,
      erros: 0,
      resultados: [{ arquivo: 'nota1.pdf', status: 'IMPORTADA', notaId: 'nota-1', mensagem: 'ok' }],
    };
    idempotency.findReplay.mockResolvedValueOnce({ status: 200, body: cachedBody });
    const importSpy = vi.spyOn(service, 'importPdf');

    const res = await service.importBatch(
      [makeFile('nota1.pdf')],
      {},
      adminActor,
      '550e8400-e29b-41d4-a716-446655440000',
      '127.0.0.1',
    );

    expect(res).toEqual(cachedBody);
    expect(importSpy).not.toHaveBeenCalled();
  });
});
