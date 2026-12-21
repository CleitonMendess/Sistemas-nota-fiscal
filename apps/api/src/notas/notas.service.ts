import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import { Prisma, StatusPagamento, TipoEmpresa } from '@prisma/client';
import {
  addDaysIso,
  canTransitionStatus,
  ConferirNotaInput,
  CreateNotaInput,
  ExcluirNotaInput,
  createNotaSchema,
  CreateObservacaoInput,
  isValidCnpj,
  ListNotasQuery,
  Perfil,
  ReenvioNotaInput,
  StatusPagamento as SharedStatus,
  todaySaoPaulo,
  UpdateGlosaInput,
  UpdateNotaInput,
  UpdateNotaStatusInput,
} from '@opme/shared';
import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import { OpsLogBufferService } from '../admin/ops-log-buffer.service';
import { AuthUser } from '../auth/auth.decorators';
import { AuditService } from '../common/audit/audit.service';
import { PhiCryptoService } from '../common/crypto/phi-crypto.service';
import { AppException } from '../common/errors/app.exception';
import { IdempotencyService } from '../common/idempotency/idempotency.service';
import { PrismaService } from '../prisma/prisma.service';
import { DanfePdfParserService } from './danfe-pdf-parser.service';
import {
  BATCH_MAX_CONCURRENCY,
  BATCH_MAX_FILES,
  BATCH_MAX_TOTAL_BYTES,
  BatchImportItemResult,
  BatchImportResponse,
} from './dto/import-batch.dto';
import * as path from 'path';

function toIsoDate(d: Date | null | undefined): string | null {
  if (!d) return null;
  return d.toISOString().slice(0, 10);
}

function parseDateOnly(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

const OPEN_STATUSES: StatusPagamento[] = [
  StatusPagamento.PENDENTE,
  StatusPagamento.APROVADA,
  StatusPagamento.APRAZADA,
  StatusPagamento.EM_ANALISE_GLOSA,
];

@Injectable()
export class NotasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: PhiCryptoService,
    private readonly audit: AuditService,
    private readonly idempotency: IdempotencyService,
    private readonly pdfParser: DanfePdfParserService,
    @Optional() private readonly opsLogs?: OpsLogBufferService,
  ) {}

  async importPdf(
    file: { buffer: Buffer; originalname: string; size: number },
    options: {
      autoImport: boolean;
      fornecedorId?: string;
      classificacaoNota?: 'REPASSE' | 'VENDA';
    },
    actor: AuthUser,
    ip: string,
  ) {
    const startMs = Date.now();
    const sizeKb = Math.round(((file?.size ?? file?.buffer?.length ?? 0) / 1024) * 10) / 10;
    const ext = path.extname(file?.originalname || '').toLowerCase() || '.pdf';
    const extraction = await this.pdfParser.extractAndStore(file);

    let resolvedFornecedorId =
      actor.perfil === Perfil.FORNECEDOR ? actor.empresaId ?? undefined : options.fornecedorId;
    let fornecedorAutoCadastrado = false;

    // Se ADMIN importou PDF e não escolheu fornecedor manualmente, busca pelo CNPJ do emitente;
    // se não existir ainda, cadastra o fornecedor automaticamente para agilizar o setor OPME!
    if (
      actor.perfil === Perfil.ADMIN &&
      !resolvedFornecedorId &&
      extraction.extracted.cnpjEmitente &&
      isValidCnpj(extraction.extracted.cnpjEmitente)
    ) {
      const existing = await this.prisma.empresa.findUnique({
        where: { cnpj: extraction.extracted.cnpjEmitente },
      });
      if (existing && existing.tipo === TipoEmpresa.FORNECEDOR && existing.statusAtivo) {
        resolvedFornecedorId = existing.id;
      } else if (!existing) {
        const razaoSocial =
          extraction.extracted.emitenteNome ||
          `Fornecedor CNPJ ${extraction.extracted.cnpjEmitente}`;
        const createdEmpresa = await this.prisma.$transaction(async (tx) => {
          const emp = await tx.empresa.create({
            data: {
              razaoSocial,
              cnpj: extraction.extracted.cnpjEmitente!,
              tipo: TipoEmpresa.FORNECEDOR,
              statusAtivo: true,
            },
          });
          await this.audit.log(
            {
              usuarioId: actor.id,
              empresaId: emp.id,
              acao: 'EMPRESA_CRIADA',
              entidade: 'Empresa',
              entidadeId: emp.id,
              detalhe: { tipo: TipoEmpresa.FORNECEDOR, origem: 'importacao_pdf' },
              ip,
            },
            tx,
          );
          return emp;
        });
        resolvedFornecedorId = createdEmpresa.id;
        fornecedorAutoCadastrado = true;
      }
    }

    if (options.autoImport) {
      const candidate = {
        ...(actor.perfil === Perfil.ADMIN && resolvedFornecedorId
          ? { fornecedorId: resolvedFornecedorId }
          : {}),
        hospitalLocal:
          extraction.extracted.hospitalLocal || 'Hospital Rede Medical',
        paciente: extraction.extracted.paciente,
        atendimentoCodigo: extraction.extracted.atendimentoCodigo,
        convenio: extraction.extracted.convenio,
        numeroGuia: extraction.extracted.numeroGuia,
        dataCirurgia: extraction.extracted.dataCirurgia,
        cirurgiao: extraction.extracted.cirurgiao,
        tipoNota: extraction.extracted.tipoNota,
        ...(options.classificacaoNota ? { classificacaoNota: options.classificacaoNota } : {}),
        serieNfe: extraction.extracted.serieNfe,
        numeroNfe: extraction.extracted.numeroNfe,
        chaveAcesso: extraction.extracted.chaveAcesso,
        dataEmissao: extraction.extracted.dataEmissao,
        valorTotal: extraction.extracted.valorTotal,
        vencimento: extraction.extracted.vencimento,
        mesReferencia: extraction.extracted.mesReferencia,
        observacoes: extraction.extracted.observacoes,
        pdfStorageKey: extraction.pdfStorageKey,
        pdfOriginalName: extraction.pdfOriginalName,
      };

      const parsed = createNotaSchema.safeParse(candidate);
      const canCreate =
        parsed.success && (actor.perfil === Perfil.FORNECEDOR || Boolean(resolvedFornecedorId));

      if (canCreate && parsed.success) {
        const created = await this.create(parsed.data, actor, randomUUID(), ip);
        this.opsLogs?.record('INFO', 'UploadNota', `Nota importada (${ext})`, {
          source: 'UPLOAD',
          durationMs: Date.now() - startMs,
          meta: {
            ext,
            sizeKb,
            autoImported: true,
            fornecedorAuto: fornecedorAutoCadastrado,
            campos: extraction.capturedFields.length,
          },
        });
        return {
          autoImported: true,
          fornecedorAutoCadastrado,
          nota: created.body,
          resolvedFornecedorId: resolvedFornecedorId ?? null,
          ...extraction,
        };
      }
    }

    this.opsLogs?.record('INFO', 'UploadNota', `Arquivo lido (${ext})`, {
      source: 'UPLOAD',
      durationMs: Date.now() - startMs,
      meta: {
        ext,
        sizeKb,
        autoImported: false,
        campos: extraction.capturedFields.length,
      },
    });

    return {
      autoImported: false,
      fornecedorAutoCadastrado,
      nota: null,
      resolvedFornecedorId: resolvedFornecedorId ?? null,
      ...extraction,
    };
  }

  async importBatch(
    files: Array<{ buffer: Buffer; originalname: string; size: number }>,
    options: { fornecedorId?: string; classificacaoNota?: string },
    actor: AuthUser,
    idempotencyKeyHeader: string | undefined,
    ip: string,
  ): Promise<BatchImportResponse> {
    if (!Array.isArray(files) || files.length === 0) {
      throw new AppException(
        'BATCH_EMPTY',
        'Selecione pelo menos um arquivo PDF ou XML para enviar.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (files.length > BATCH_MAX_FILES) {
      throw new AppException(
        'BATCH_LIMIT_EXCEEDED',
        `É possível enviar no máximo ${BATCH_MAX_FILES} arquivos por lote.`,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (actor.perfil === Perfil.FORNECEDOR && !actor.empresaId) {
      throw new AppException('FORBIDDEN', 'Usuário sem empresa vinculada.', HttpStatus.FORBIDDEN);
    }

    const totalBytes = files.reduce((acc, f) => acc + (f?.size ?? f?.buffer?.length ?? 0), 0);
    if (totalBytes > BATCH_MAX_TOTAL_BYTES) {
      throw new AppException(
        'BATCH_TOO_LARGE',
        'O tamanho total do lote excede o limite de 50 MB.',
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    }

    let classificacaoNota: 'REPASSE' | 'VENDA' | undefined;
    if (options.classificacaoNota) {
      if (options.classificacaoNota !== 'REPASSE' && options.classificacaoNota !== 'VENDA') {
        throw new AppException(
          'INVALID_CLASSIFICACAO',
          'Classificação inválida. Utilize REPASSE ou VENDA.',
          HttpStatus.BAD_REQUEST,
        );
      }
      classificacaoNota = options.classificacaoNota;
    }

    const rota = 'POST /notas/importar-lote';
    let idempotencyKey: string | undefined;
    let requestHash: string | undefined;
    if (idempotencyKeyHeader) {
      idempotencyKey = this.idempotency.validateKey(idempotencyKeyHeader);
      requestHash = this.idempotency.hashBody({
        fornecedorId: actor.perfil === Perfil.ADMIN ? options.fornecedorId || null : actor.empresaId,
        classificacaoNota: classificacaoNota ?? null,
        files: files.map((f) => ({
          name: path.basename(f.originalname || 'nota-fiscal.pdf').slice(0, 255),
          size: f.size ?? f.buffer?.length ?? 0,
        })),
      });
      const replay = await this.idempotency.findReplay(actor.id, rota, idempotencyKey, requestHash);
      if (replay) {
        return replay.body as BatchImportResponse;
      }
    }

    const batchStartMs = Date.now();
    this.opsLogs?.record('INFO', 'UploadLote', `Lote iniciado (${files.length} arquivo(s))`, {
      source: 'UPLOAD',
      meta: {
        total: files.length,
        totalKb: Math.round((totalBytes / 1024) * 10) / 10,
      },
    });

    const resultados: BatchImportItemResult[] = new Array(files.length);
    let nextIndex = 0;

    const worker = async () => {
      while (nextIndex < files.length) {
        const current = nextIndex;
        nextIndex += 1;
        const file = files[current];
        const safeName = path.basename(file?.originalname || 'nota-fiscal.pdf').slice(0, 255);

        try {
          const res = await this.importPdf(
            file,
            {
              autoImport: true,
              fornecedorId:
                actor.perfil === Perfil.ADMIN ? options.fornecedorId || undefined : undefined,
              classificacaoNota,
            },
            actor,
            ip,
          );

          if (res.autoImported && res.nota) {
            const notaBody = res.nota as Record<string, unknown>;
            resultados[current] = {
              arquivo: safeName,
              status: 'IMPORTADA',
              notaId: typeof notaBody.id === 'string' ? notaBody.id : undefined,
              numeroNfe:
                typeof notaBody.numeroNfe === 'string'
                  ? notaBody.numeroNfe
                  : res.extracted.numeroNfe,
              serieNfe:
                typeof notaBody.serieNfe === 'string'
                  ? notaBody.serieNfe
                  : res.extracted.serieNfe,
              valorTotal:
                typeof notaBody.valorTotal === 'string'
                  ? notaBody.valorTotal
                  : res.extracted.valorTotal,
              mensagem: 'Nota importada com sucesso.',
            };
          } else {
            const missing =
              res.missingRequiredFields.length > 0
                ? `Campos obrigatórios ausentes: ${res.missingRequiredFields.join(', ')}.`
                : 'Não foi possível identificar o fornecedor ou os dados fiscais obrigatórios.';
            resultados[current] = {
              arquivo: safeName,
              status: 'ERRO',
              numeroNfe: res.extracted.numeroNfe,
              serieNfe: res.extracted.serieNfe,
              mensagem: missing,
            };
          }
        } catch (err) {
          if (err instanceof AppException) {
            const resp = err.getResponse() as { code?: string; message?: string };
            const isDup =
              err.getStatus() === HttpStatus.CONFLICT || resp?.code === 'NFE_DUPLICADA';
            resultados[current] = {
              arquivo: safeName,
              status: isDup ? 'DUPLICADA' : 'ERRO',
              mensagem:
                typeof resp?.message === 'string'
                  ? resp.message
                  : isDup
                    ? 'Nota fiscal já cadastrada para este fornecedor.'
                    : 'Não foi possível importar este arquivo.',
            };
          } else {
            resultados[current] = {
              arquivo: safeName,
              status: 'ERRO',
              mensagem: 'Falha inesperada ao processar o arquivo.',
            };
          }
        }
      }
    };

    const workersCount = Math.min(BATCH_MAX_CONCURRENCY, files.length);
    await Promise.all(Array.from({ length: workersCount }, () => worker()));

    const response: BatchImportResponse = {
      total: resultados.length,
      importadas: resultados.filter((r) => r.status === 'IMPORTADA').length,
      duplicadas: resultados.filter((r) => r.status === 'DUPLICADA').length,
      erros: resultados.filter((r) => r.status === 'ERRO').length,
      resultados,
    };

    this.opsLogs?.record(
      response.erros > 0 ? 'WARN' : 'INFO',
      'UploadLote',
      `Lote concluído: ${response.importadas}/${response.total} importada(s)`,
      {
        source: 'UPLOAD',
        durationMs: Date.now() - batchStartMs,
        meta: {
          total: response.total,
          ok: response.importadas,
          dup: response.duplicadas,
          erro: response.erros,
        },
      },
    );

    if (idempotencyKey && requestHash) {
      await this.idempotency.save({
        usuarioId: actor.id,
        rota,
        chave: idempotencyKey,
        requestHash,
        responseStatus: HttpStatus.OK,
        responseJson: response as unknown as Record<string, unknown>,
      });
    }

    return response;
  }

  async getPdfForDownload(id: string, actor: AuthUser) {
    const nota = await this.prisma.notaFiscal.findUnique({
      where: { id },
      select: {
        id: true,
        fornecedorId: true,
        pdfStorageKey: true,
        pdfOriginalName: true,
        excluidaEm: true,
      },
    });

    if (
      !nota ||
      nota.excluidaEm ||
      (actor.perfil === Perfil.FORNECEDOR && nota.fornecedorId !== actor.empresaId)
    ) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }
    if (!nota.pdfStorageKey) {
      throw new AppException('PDF_NOT_FOUND', 'Esta nota não possui PDF anexado.', HttpStatus.NOT_FOUND);
    }

    const absPath = this.pdfParser.getPdfAbsolutePath(nota.pdfStorageKey);
    try {
      await fs.access(absPath);
    } catch {
      throw new AppException('PDF_NOT_FOUND', 'Arquivo PDF não encontrado no servidor.', HttpStatus.NOT_FOUND);
    }

    return {
      absPath,
      filename: nota.pdfOriginalName || `nfe-${nota.id}.pdf`,
    };
  }

  async create(
    input: CreateNotaInput,
    actor: AuthUser,
    idempotencyKeyHeader: string | undefined,
    ip: string,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const chave = this.idempotency.validateKey(idempotencyKeyHeader);
    const rota = 'POST /notas';
    const requestHash = this.idempotency.hashBody(input);

    const replay = await this.idempotency.findReplay(actor.id, rota, chave, requestHash);
    if (replay) {
      return { status: replay.status, body: replay.body as Record<string, unknown> };
    }

    let fornecedorId: string;
    if (actor.perfil === Perfil.FORNECEDOR) {
      if (!actor.empresaId) {
        throw new AppException('FORBIDDEN', 'Usuário sem empresa vinculada.', HttpStatus.FORBIDDEN);
      }
      fornecedorId = actor.empresaId;
    } else {
      if (!input.fornecedorId) {
        throw new AppException(
          'VALIDATION_ERROR',
          'Selecione a empresa fornecedora para registrar a nota.',
          HttpStatus.UNPROCESSABLE_ENTITY,
          [
            {
              field: 'fornecedorId',
              code: 'REQUIRED',
              message: 'Fornecedor é obrigatório para registro pelo setor OPME.',
            },
          ],
        );
      }
      fornecedorId = input.fornecedorId;
    }

    const empresa = await this.prisma.empresa.findUnique({ where: { id: fornecedorId } });
    if (!empresa || empresa.tipo !== TipoEmpresa.FORNECEDOR) {
      throw new AppException(
        'INVALID_SUPPLIER',
        'Fornecedor não encontrado ou inválido.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    if (!empresa.statusAtivo) {
      throw new AppException(
        'EMPRESA_INATIVA',
        'Empresa inativa não pode emitir notas fiscais.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const duplicate = await this.prisma.notaFiscal.findFirst({
      where: {
        fornecedorId,
        serieNfe: input.serieNfe,
        numeroNfe: input.numeroNfe,
        excluidaEm: null,
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new AppException(
        'NFE_DUPLICADA',
        `NF-e série ${input.serieNfe} nº ${input.numeroNfe} já cadastrada para este fornecedor.`,
        HttpStatus.CONFLICT,
      );
    }

    if (input.chaveAcesso) {
      const dupChave = await this.prisma.notaFiscal.findFirst({
        where: { chaveAcesso: input.chaveAcesso, excluidaEm: null },
        select: { id: true },
      });
      if (dupChave) {
        throw new AppException(
          'CHAVE_ACESSO_DUPLICADA',
          'Chave de acesso da NF-e já cadastrada no sistema.',
          HttpStatus.CONFLICT,
        );
      }
    }

    const responseBody = await this.prisma.$transaction(async (tx) => {
      const created = await tx.notaFiscal.create({
        data: {
          fornecedorId,
          hospitalLocal: input.hospitalLocal,
          paciente: input.paciente ? this.crypto.encrypt(input.paciente) : null,
          atendimentoCodigo: input.atendimentoCodigo
            ? this.crypto.encrypt(input.atendimentoCodigo)
            : null,
          convenio: input.convenio ?? null,
          numeroGuia: input.numeroGuia ?? null,
          dataCirurgia: input.dataCirurgia ? parseDateOnly(input.dataCirurgia) : null,
          cirurgiao: input.cirurgiao ?? null,
          tipoNota: input.tipoNota,
          classificacaoNota: input.classificacaoNota ?? null,
          serieNfe: input.serieNfe,
          numeroNfe: input.numeroNfe,
          chaveAcesso: input.chaveAcesso ?? null,
          dataEmissao: parseDateOnly(input.dataEmissao),
          valorTotal: input.valorTotal,
          vencimento: parseDateOnly(input.vencimento),
          mesReferencia: input.mesReferencia,
          observacoes: input.observacoes ?? null,
          pdfStorageKey: input.pdfStorageKey ?? null,
          pdfOriginalName: input.pdfOriginalName ?? null,
          statusPagamento: StatusPagamento.PENDENTE,
          versao: 1,
        },
      });

      const body = {
        id: created.id,
        statusPagamento: created.statusPagamento,
        versao: created.versao,
        fornecedorId: created.fornecedorId,
        criadoEm: created.criadoEm.toISOString(),
      };

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: fornecedorId,
          acao: 'NOTA_CRIADA',
          entidade: 'NotaFiscal',
          entidadeId: created.id,
          detalhe: {
            serieNfe: created.serieNfe,
            numeroNfe: created.numeroNfe,
            statusInicial: created.statusPagamento,
            ...(created.pdfOriginalName ? { pdfOriginalName: created.pdfOriginalName } : {}),
          },
          ip,
        },
        tx,
      );

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: fornecedorId,
          acao: 'NOTA_INSERCAO_REGISTRO',
          entidade: 'NotaFiscal',
          entidadeId: created.id,
          detalhe: {
            atendimentoCodigo: input.atendimentoCodigo ?? null,
            classificacaoNota: input.classificacaoNota ?? null,
          },
          ip,
        },
        tx,
      );

      await this.idempotency.save(
        {
          usuarioId: actor.id,
          rota,
          chave,
          requestHash,
          responseStatus: HttpStatus.CREATED,
          responseJson: body,
        },
        tx,
      );

      // Notifica a equipe ADMIN quando uma nova nota é registrada
      const admins = await tx.usuario.findMany({
        where: { perfil: Perfil.ADMIN, ativo: true },
        select: { id: true },
      });
      if (admins.length > 0) {
        await tx.notificacao.createMany({
          data: admins.map((a) => ({
            destinatarioId: a.id,
            origemTipo: 'NOVA_NOTA',
            origemNotaId: created.id,
            mensagem: `Nova nota fiscal ${created.serieNfe}/${created.numeroNfe} foi adicionada`,
            preview: input.observacoes
              ? input.observacoes.replace(/\s+/g, ' ').trim().slice(0, 120)
              : null,
            link: `/notas/${created.id}`,
          })),
        });
      }

      return body;
    });

    return { status: HttpStatus.CREATED, body: responseBody };
  }

  async list(query: ListNotasQuery, actor: AuthUser) {
    const where: Prisma.NotaFiscalWhereInput = { excluidaEm: null };

    if (actor.perfil === Perfil.FORNECEDOR) {
      where.fornecedorId = actor.empresaId!;
    } else if (query.fornecedorId) {
      where.fornecedorId = query.fornecedorId;
    }

    if (query.status) {
      where.statusPagamento = query.status;
    }
    if (query.ids) {
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const validIds = Array.from(
        new Set(
          query.ids
            .split(',')
            .map((s) => s.trim())
            .filter((s) => uuidRe.test(s)),
        ),
      ).slice(0, 50);
      if (validIds.length > 0) {
        where.id = { in: validIds };
      }
    }
    if (query.mesReferencia) where.mesReferencia = query.mesReferencia;
    if (query.tipo) where.tipoNota = query.tipo;
    if (actor.perfil === Perfil.ADMIN) {
      if (query.conferida === 'sim') where.conferidoPorId = { not: null };
      if (query.conferida === 'nao') where.conferidoPorId = null;
    }

    if (query.dataEmissaoInicio || query.dataEmissaoFim) {
      where.dataEmissao = {
        ...(query.dataEmissaoInicio ? { gte: parseDateOnly(query.dataEmissaoInicio) } : {}),
        ...(query.dataEmissaoFim ? { lte: parseDateOnly(query.dataEmissaoFim) } : {}),
      };
    }

    if (query.dataCirurgiaInicio || query.dataCirurgiaFim) {
      where.dataCirurgia = {
        ...(query.dataCirurgiaInicio ? { gte: parseDateOnly(query.dataCirurgiaInicio) } : {}),
        ...(query.dataCirurgiaFim ? { lte: parseDateOnly(query.dataCirurgiaFim) } : {}),
      };
    }

    const hoje = todaySaoPaulo();
    const cutoffVencidaIso = addDaysIso(hoje, -120);
    const cutoffVencendo7dIso = addDaysIso(hoje, -113);
    const amanhaIso = addDaysIso(hoje, 1);

    if (query.status === StatusPagamento.PENDENTE && !query.vencimentoStatus) {
      where.dataEmissao = {
        ...(where.dataEmissao && typeof where.dataEmissao === 'object' ? where.dataEmissao : {}),
        gte: parseDateOnly(cutoffVencidaIso),
      };
    }

    if (query.vencimentoStatus === 'VENCIDAS') {
      where.statusPagamento = { in: OPEN_STATUSES };
      where.dataEmissao = { lt: parseDateOnly(cutoffVencidaIso) };
    } else if (query.vencimentoStatus === 'VENCENDO_7D') {
      where.statusPagamento = { in: OPEN_STATUSES };
      where.dataEmissao = {
        gte: parseDateOnly(cutoffVencidaIso),
        lte: parseDateOnly(cutoffVencendo7dIso),
      };
    } else if (query.vencimentoStatus === 'APRAZADAS_PROXIMAS') {
      where.statusPagamento = StatusPagamento.APRAZADA;
      where.dataPrevisaoPagamento = {
        gte: parseDateOnly(hoje),
        lte: parseDateOnly(amanhaIso),
      };
    }

    if (query.busca) {
      const term = query.busca.trim();
      where.OR = [
        { numeroNfe: { contains: term, mode: 'insensitive' } },
        { chaveAcesso: { contains: term.replace(/\D/g, '') || term } },
        { numeroGuia: { contains: term, mode: 'insensitive' } },
        { convenio: { contains: term, mode: 'insensitive' } },
        { cirurgiao: { contains: term, mode: 'insensitive' } },
        { hospitalLocal: { contains: term, mode: 'insensitive' } },
        { fornecedor: { razaoSocial: { contains: term, mode: 'insensitive' } } },
      ];
    }

    const orderBy: Prisma.NotaFiscalOrderByWithRelationInput[] =
      query.sortBy === 'dataCirurgia'
        ? [
            { dataCirurgia: { sort: query.order, nulls: 'last' } },
            { dataEmissao: 'desc' },
          ]
        : [{ [query.sortBy]: query.order }];

    const pacienteFilter = query.paciente ? normalizeSearch(query.paciente) : null;

    const mapRow = (n: {
      id: string;
      serieNfe: string;
      numeroNfe: string;
      tipoNota: string;
      fornecedor: { id: string; razaoSocial: string; cnpj: string };
      hospitalLocal: string;
      paciente: string | null;
      convenio: string | null;
      numeroGuia: string | null;
      cirurgiao: string | null;
      dataCirurgia: Date | null;
      dataEmissao: Date;
      valorTotal: Prisma.Decimal;
      analisadaComGlosa: boolean;
      valorGlosa: Prisma.Decimal | null;
      vencimento: Date;
      mesReferencia: string;
      statusPagamento: StatusPagamento;
      dataPrevisaoPagamento: Date | null;
      dataPagamento: Date | null;
      pdfStorageKey: string | null;
      conferidoPor: { id: string; nome: string } | null;
      conferidoEm: Date | null;
      versao: number;
      criadoEm: Date;
    }) => {
      const vencIso = toIsoDate(n.vencimento)!;
      const emissaoIso = toIsoDate(n.dataEmissao)!;
      const emAberto = OPEN_STATUSES.includes(n.statusPagamento);
      const pacienteRaw = n.paciente ? this.crypto.decrypt(n.paciente) : null;
      const pacientePlain = this.pdfParser.cleanPatientName(pacienteRaw) ?? pacienteRaw;
      const convenioClean = this.pdfParser.cleanConvenio(n.convenio) ?? n.convenio;
      const isFornecedor = actor.perfil === Perfil.FORNECEDOR;
      const visibleStatus = n.statusPagamento;
      return {
        id: n.id,
        serieNfe: n.serieNfe,
        numeroNfe: n.numeroNfe,
        tipoNota: n.tipoNota,
        fornecedor: n.fornecedor,
        hospitalLocal: n.hospitalLocal,
        paciente: pacientePlain,
        convenio: convenioClean,
        numeroGuia: n.numeroGuia,
        cirurgiao: n.cirurgiao,
        dataCirurgia: toIsoDate(n.dataCirurgia),
        dataEmissao: toIsoDate(n.dataEmissao),
        valorTotal: n.valorTotal.toFixed(2),
        // Glosa é controle interno do setor OPME: nunca exposta ao fornecedor
        analisadaComGlosa: isFornecedor ? false : n.analisadaComGlosa,
        valorGlosa: isFornecedor ? null : n.valorGlosa ? n.valorGlosa.toFixed(2) : null,
        valorFinal: (isFornecedor
          ? n.valorTotal
          : n.analisadaComGlosa && n.valorGlosa
            ? n.valorTotal.minus(n.valorGlosa)
            : n.valorTotal
        ).toFixed(2),
        vencimento: vencIso,
        vencida: emAberto && emissaoIso < cutoffVencidaIso,
        mesReferencia: n.mesReferencia,
        statusPagamento: visibleStatus,
        dataPrevisaoPagamento: isFornecedor ? null : toIsoDate(n.dataPrevisaoPagamento),
        dataPagamento: toIsoDate(n.dataPagamento),
        hasPdf: Boolean(n.pdfStorageKey),
        conferidoPor: isFornecedor ? null : n.conferidoPor,
        conferidoEm: isFornecedor ? null : n.conferidoEm ? n.conferidoEm.toISOString() : null,
        versao: n.versao,
        criadoEm: n.criadoEm.toISOString(),
      };
    };

    const listSelect = {
      id: true,
      serieNfe: true,
      numeroNfe: true,
      tipoNota: true,
      fornecedor: { select: { id: true, razaoSocial: true, cnpj: true } },
      hospitalLocal: true,
      paciente: true,
      convenio: true,
      numeroGuia: true,
      cirurgiao: true,
      dataCirurgia: true,
      dataEmissao: true,
      valorTotal: true,
      analisadaComGlosa: true,
      valorGlosa: true,
      vencimento: true,
      mesReferencia: true,
      statusPagamento: true,
      dataPrevisaoPagamento: true,
      dataPagamento: true,
      pdfStorageKey: true,
      conferidoPor: { select: { id: true, nome: true } },
      conferidoEm: true,
      versao: true,
      criadoEm: true,
    } satisfies Prisma.NotaFiscalSelect;

    // Quando há filtro por nome do paciente (criptografado em repouso), descriptografa no escopo já filtrado pelo banco
    if (pacienteFilter) {
      const allRows = await this.prisma.notaFiscal.findMany({
        where: { ...where, paciente: { not: null } },
        orderBy,
        select: listSelect,
      });
      const mapped = allRows
        .map(mapRow)
        .filter((r) => r.paciente && normalizeSearch(r.paciente).includes(pacienteFilter));
      const total = mapped.length;
      const skip = (query.page - 1) * query.limit;
      return {
        data: mapped.slice(skip, skip + query.limit),
        meta: {
          page: query.page,
          limit: query.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / query.limit)),
        },
      };
    }

    const skip = (query.page - 1) * query.limit;
    const [rows, total] = await Promise.all([
      this.prisma.notaFiscal.findMany({
        where,
        orderBy,
        skip,
        take: query.limit,
        select: listSelect,
      }),
      this.prisma.notaFiscal.count({ where }),
    ]);

    return {
      data: rows.map(mapRow),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async findById(id: string, actor: AuthUser, ip: string) {
    const nota = await this.prisma.notaFiscal.findUnique({
      where: { id },
      include: {
        fornecedor: { select: { id: true, razaoSocial: true, cnpj: true, statusAtivo: true } },
        conferidoPor: { select: { id: true, nome: true } },
      },
    });

    if (
      !nota ||
      nota.excluidaEm ||
      (actor.perfil === Perfil.FORNECEDOR && nota.fornecedorId !== actor.empresaId)
    ) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }

    const pacienteRaw = nota.paciente ? this.crypto.decrypt(nota.paciente) : null;
    const paciente = this.pdfParser.cleanPatientName(pacienteRaw) ?? pacienteRaw;
    const convenio = this.pdfParser.cleanConvenio(nota.convenio) ?? nota.convenio;
    const atendimentoCodigo = nota.atendimentoCodigo
      ? this.crypto.decrypt(nota.atendimentoCodigo)
      : null;

    const [, pdfItems] = await Promise.all([
      paciente || atendimentoCodigo
        ? this.audit.log({
            usuarioId: actor.id,
            empresaId: nota.fornecedorId,
            acao: 'NOTA_SENSIVEL_ACESSADA',
            entidade: 'NotaFiscal',
            entidadeId: nota.id,
            detalhe: {
              camposSensiveisAcessados: [
                ...(paciente ? ['paciente'] : []),
                ...(atendimentoCodigo ? ['atendimentoCodigo'] : []),
              ],
            },
            ip,
          })
        : Promise.resolve(),
      this.pdfParser.extractItemsFromStorageKey(nota.pdfStorageKey),
    ]);

    const hoje = todaySaoPaulo();
    const cutoffVencidaIso = addDaysIso(hoje, -120);
    const vencIso = toIsoDate(nota.vencimento)!;
    const emissaoIso = toIsoDate(nota.dataEmissao)!;
    const emAberto = OPEN_STATUSES.includes(nota.statusPagamento);
    const isFornecedor = actor.perfil === Perfil.FORNECEDOR;
    const visibleStatus = nota.statusPagamento;

    const itens =
      pdfItems.length > 0
        ? pdfItems
        : this.pdfParser.parseItemsFromObservacoes(nota.observacoes);

    return {
      id: nota.id,
      fornecedorId: nota.fornecedorId,
      fornecedor: nota.fornecedor,
      hospitalLocal: nota.hospitalLocal,
      paciente,
      atendimentoCodigo,
      convenio,
      numeroGuia: nota.numeroGuia,
      dataCirurgia: toIsoDate(nota.dataCirurgia),
      cirurgiao: nota.cirurgiao,
      tipoNota: nota.tipoNota,
      classificacaoNota: nota.classificacaoNota,
      serieNfe: nota.serieNfe,
      numeroNfe: nota.numeroNfe,
      chaveAcesso: nota.chaveAcesso,
      dataEmissao: toIsoDate(nota.dataEmissao),
      valorTotal: nota.valorTotal.toFixed(2),
      // Glosa é controle interno do setor OPME: nunca exposta ao fornecedor
      analisadaComGlosa: isFornecedor ? false : nota.analisadaComGlosa,
      valorGlosa: isFornecedor ? null : nota.valorGlosa ? nota.valorGlosa.toFixed(2) : null,
      valorFinal: (isFornecedor
        ? nota.valorTotal
        : nota.analisadaComGlosa && nota.valorGlosa
          ? nota.valorTotal.minus(nota.valorGlosa)
          : nota.valorTotal
      ).toFixed(2),
      vencimento: vencIso,
      vencida: emAberto && emissaoIso < cutoffVencidaIso,
      mesReferencia: nota.mesReferencia,
      statusPagamento: visibleStatus,
      motivoRejeicao: nota.motivoRejeicao,
      motivoGlosa: nota.motivoGlosa,
      dataPrevisaoPagamento: isFornecedor ? null : toIsoDate(nota.dataPrevisaoPagamento),
      dataPagamento: toIsoDate(nota.dataPagamento),
      observacoes: nota.observacoes,
      itens,
      hasPdf: Boolean(nota.pdfStorageKey),
      pdfOriginalName: nota.pdfOriginalName,
      conferidoPor: isFornecedor ? null : nota.conferidoPor,
      conferidoEm: isFornecedor ? null : nota.conferidoEm ? nota.conferidoEm.toISOString() : null,
      conferidoObservacao: isFornecedor ? null : nota.conferidoObservacao,
      versao: nota.versao,
      criadoEm: nota.criadoEm.toISOString(),
      atualizadoEm: nota.atualizadoEm.toISOString(),
    };
  }

  async getHistory(id: string, actor: AuthUser) {
    const nota = await this.prisma.notaFiscal.findUnique({
      where: { id },
      select: { id: true, fornecedorId: true, excluidaEm: true },
    });

    if (
      !nota ||
      nota.excluidaEm ||
      (actor.perfil === Perfil.FORNECEDOR && nota.fornecedorId !== actor.empresaId)
    ) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }

    const entries = await this.prisma.auditoria.findMany({
      where: {
        entidade: 'NotaFiscal',
        entidadeId: id,
        acao: {
          notIn:
            actor.perfil === Perfil.FORNECEDOR
              ? [
                  'NOTA_SENSIVEL_ACESSADA',
                  'NOTA_CONFERIDA_GESTOR',
                  'NOTA_INSERCAO_REGISTRO',
                  'NOTA_ATENDIMENTO_CLASSIFICACAO_EDITADA',
                ]
              : [
                  'NOTA_SENSIVEL_ACESSADA',
                  'NOTA_INSERCAO_REGISTRO',
                  'NOTA_ATENDIMENTO_CLASSIFICACAO_EDITADA',
                ],
        },
      },
      orderBy: { criadoEm: 'desc' },
      take: 50,
      select: {
        id: true,
        acao: true,
        detalhe: true,
        criadoEm: true,
        usuario: { select: { id: true, nome: true, perfil: true, isGestor: true } },
      },
    });

    // Oculta eventos internos de "selecionada para pagamento" (APRAZADA) para o fornecedor
    const filtered =
      actor.perfil === Perfil.FORNECEDOR
        ? entries.filter((e) => {
            const det = e.detalhe as Record<string, unknown> | null;
            return det?.para !== StatusPagamento.APRAZADA;
          })
        : entries;

    return { data: filtered };
  }

  async getOperationalHistory(id: string, actor: AuthUser) {
    const nota = await this.prisma.notaFiscal.findUnique({
      where: { id },
      select: { id: true, fornecedorId: true, excluidaEm: true },
    });

    if (
      !nota ||
      nota.excluidaEm ||
      (actor.perfil === Perfil.FORNECEDOR && nota.fornecedorId !== actor.empresaId)
    ) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }

    const entries = await this.prisma.auditoria.findMany({
      where: {
        entidade: 'NotaFiscal',
        entidadeId: id,
        acao: {
          in: ['NOTA_INSERCAO_REGISTRO', 'NOTA_ATENDIMENTO_CLASSIFICACAO_EDITADA'],
        },
      },
      orderBy: { criadoEm: 'desc' },
      take: 50,
      select: {
        id: true,
        acao: true,
        detalhe: true,
        criadoEm: true,
        usuario: { select: { id: true, nome: true, perfil: true } },
      },
    });

    return {
      data: entries.map((e) => ({
        ...e,
        criadoEm: e.criadoEm.toISOString(),
      })),
    };
  }

  private assertAcessoNota(nota: { id: string; fornecedorId: string }, actor: AuthUser) {
    if (actor.perfil === Perfil.FORNECEDOR && nota.fornecedorId !== actor.empresaId) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }
  }

  async listObservacoes(id: string, actor: AuthUser) {
    const nota = await this.prisma.notaFiscal.findUnique({
      where: { id },
      select: { id: true, fornecedorId: true, excluidaEm: true },
    });
    if (!nota || nota.excluidaEm) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }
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
    return {
      data: rows.map((r) => ({ ...r, criadoEm: r.criadoEm.toISOString() })),
    };
  }

  async addObservacao(id: string, input: CreateObservacaoInput, actor: AuthUser, ip: string) {
    const nota = await this.prisma.notaFiscal.findUnique({
      where: { id },
      select: { id: true, fornecedorId: true, serieNfe: true, numeroNfe: true, excluidaEm: true },
    });
    if (!nota || nota.excluidaEm) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }
    this.assertAcessoNota(nota, actor);

    const obs = await this.prisma.$transaction(async (tx) => {
      const created = await tx.notaObservacao.create({
        data: { notaId: id, autorId: actor.id, texto: input.texto },
        select: {
          id: true,
          texto: true,
          criadoEm: true,
          autor: { select: { id: true, nome: true, perfil: true } },
        },
      });
      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: nota.fornecedorId,
          acao: 'NOTA_OBSERVACAO_CRIADA',
          entidade: 'NotaFiscal',
          entidadeId: id,
          detalhe: { texto: input.texto },
          ip,
        },
        tx,
      );
      return created;
    });

    const preview = input.texto.replace(/\s+/g, ' ').trim().slice(0, 120);
    await this.notificarComentarioNota(id, nota, actor, preview, ip);
    return {
      id: obs.id,
      texto: obs.texto,
      criadoEm: obs.criadoEm.toISOString(),
      autor: obs.autor,
    };
  }

  /**
   * Notifica o dono da nota (fornecedor) e a equipe ADMIN sobre um novo comentário,
   * cada um vê apenas as suas próprias notificações.
   */
  async notificarComentarioNota(
    notaId: string,
    nota: { id: string; fornecedorId: string; serieNfe: string; numeroNfe: string },
    autor: AuthUser,
    preview: string,
    ip: string,
  ) {
    const destinatarios = await this.prisma.usuario.findMany({
      where: {
        ativo: true,
        OR: [
          { perfil: Perfil.ADMIN },
          { perfil: Perfil.FORNECEDOR, empresaId: nota.fornecedorId },
        ],
      },
      select: { id: true },
    });

    const alvos = destinatarios.filter((u) => u.id !== autor.id);
    if (alvos.length === 0) return;

    const ref = `NF-e ${nota.serieNfe}/${nota.numeroNfe}`;
    await this.prisma.notificacao.createMany({
      data: alvos.map((u) => ({
        destinatarioId: u.id,
        origemTipo: 'COMENTARIO_NOTA',
        origemNotaId: notaId,
        mensagem: `Novo comentário de ${autor.nome} na ${ref}`,
        preview,
        link: `/notas/${notaId}`,
      })),
    });
  }

  async update(
    id: string,
    input: UpdateNotaInput,
    expectedVersion: number,
    actor: AuthUser,
    ip: string,
  ) {
    const nota = await this.prisma.notaFiscal.findUnique({ where: { id } });
    if (
      !nota ||
      nota.excluidaEm ||
      (actor.perfil === Perfil.FORNECEDOR && nota.fornecedorId !== actor.empresaId)
    ) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }

    if (actor.perfil === Perfil.FORNECEDOR) {
      throw new AppException(
        'FORBIDDEN',
        'Fornecedores não podem editar notas diretamente. Use a opção de reenvio para notas rejeitadas.',
        HttpStatus.FORBIDDEN,
      );
    }

    if (nota.statusPagamento === StatusPagamento.PAGA) {
      throw new AppException(
        'NOTA_PAGA_IMUTAVEL',
        'Nota liquidada é imutável e não pode ser editada.',
        HttpStatus.CONFLICT,
      );
    }

    if (nota.statusPagamento !== StatusPagamento.PENDENTE) {
      throw new AppException(
        'NOTA_EDITAVEL_SOMENTE_PENDENTE',
        'Apenas notas com status PENDENTE podem ser editadas diretamente.',
        HttpStatus.CONFLICT,
      );
    }

    const mergedEmissao = input.dataEmissao ?? toIsoDate(nota.dataEmissao)!;
    const mergedVencimento = input.vencimento ?? toIsoDate(nota.vencimento)!;
    if (mergedVencimento < mergedEmissao) {
      throw new AppException(
        'VALIDATION_ERROR',
        'Data de vencimento deve ser igual ou posterior à data de emissão.',
        HttpStatus.UNPROCESSABLE_ENTITY,
        [
          {
            field: 'vencimento',
            code: 'DATE_RANGE',
            message: 'Vencimento não pode ser anterior à emissão.',
          },
        ],
      );
    }

    const mergedValorTotal = input.valorTotal ?? nota.valorTotal.toFixed(2);
    if (nota.analisadaComGlosa && nota.valorGlosa) {
      if (new Prisma.Decimal(mergedValorTotal).lessThan(nota.valorGlosa)) {
        throw new AppException(
          'GLOSA_MAIOR_QUE_TOTAL',
          'O valor total da nota não pode ser menor que o valor da glosa.',
          HttpStatus.UNPROCESSABLE_ENTITY,
          [
            {
              field: 'valorTotal',
              code: 'LTE_VALOR_TOTAL',
              message: 'Ajuste ou remova a glosa antes de reduzir o valor total.',
            },
          ],
        );
      }
    }

    const camposAlterados = Object.keys(input);
    const dataUpdate: Prisma.NotaFiscalUpdateManyMutationInput = {
      versao: { increment: 1 },
    };

    if (input.hospitalLocal !== undefined) dataUpdate.hospitalLocal = input.hospitalLocal;
    if (input.paciente !== undefined) {
      dataUpdate.paciente = input.paciente ? this.crypto.encrypt(input.paciente) : null;
    }
    if (input.atendimentoCodigo !== undefined) {
      dataUpdate.atendimentoCodigo = input.atendimentoCodigo
        ? this.crypto.encrypt(input.atendimentoCodigo)
        : null;
    }
    if (input.convenio !== undefined) dataUpdate.convenio = input.convenio ?? null;
    if (input.numeroGuia !== undefined) dataUpdate.numeroGuia = input.numeroGuia ?? null;
    if (input.dataCirurgia !== undefined) {
      dataUpdate.dataCirurgia = input.dataCirurgia ? parseDateOnly(input.dataCirurgia) : null;
    }
    if (input.cirurgiao !== undefined) dataUpdate.cirurgiao = input.cirurgiao ?? null;
    if (input.tipoNota !== undefined) dataUpdate.tipoNota = input.tipoNota;
    if (input.classificacaoNota !== undefined) {
      dataUpdate.classificacaoNota = input.classificacaoNota ?? null;
    }
    if (input.serieNfe !== undefined) dataUpdate.serieNfe = input.serieNfe;
    if (input.numeroNfe !== undefined) dataUpdate.numeroNfe = input.numeroNfe;
    if (input.chaveAcesso !== undefined) dataUpdate.chaveAcesso = input.chaveAcesso ?? null;
    if (input.dataEmissao !== undefined) dataUpdate.dataEmissao = parseDateOnly(input.dataEmissao);
    if (input.valorTotal !== undefined) dataUpdate.valorTotal = input.valorTotal;
    if (input.vencimento !== undefined) dataUpdate.vencimento = parseDateOnly(input.vencimento);
    if (input.mesReferencia !== undefined) dataUpdate.mesReferencia = input.mesReferencia;
    if (input.observacoes !== undefined) dataUpdate.observacoes = input.observacoes ?? null;

    return this.prisma.$transaction(async (tx) => {
      const result = await tx.notaFiscal.updateMany({
        where: {
          id,
          statusPagamento: StatusPagamento.PENDENTE,
          versao: expectedVersion,
        },
        data: dataUpdate,
      });

      if (result.count === 0) {
        throw new AppException(
          'VERSION_CONFLICT',
          'A nota foi alterada por outro usuário. Recarregue e tente novamente.',
          HttpStatus.CONFLICT,
        );
      }

      const nextVersion = expectedVersion + 1;
      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: nota.fornecedorId,
          acao: 'NOTA_EDITADA',
          entidade: 'NotaFiscal',
          entidadeId: id,
          detalhe: { camposAlterados, versao: nextVersion },
          ip,
        },
        tx,
      );

      const atendimentoAnterior = nota.atendimentoCodigo
        ? this.crypto.decrypt(nota.atendimentoCodigo)
        : null;
      const atendimentoNovo =
        input.atendimentoCodigo !== undefined
          ? input.atendimentoCodigo || null
          : atendimentoAnterior;
      const classificacaoAnterior = nota.classificacaoNota ?? null;
      const classificacaoNova =
        input.classificacaoNota !== undefined
          ? input.classificacaoNota ?? null
          : classificacaoAnterior;

      if (atendimentoAnterior !== atendimentoNovo || classificacaoAnterior !== classificacaoNova) {
        await this.audit.log(
          {
            usuarioId: actor.id,
            empresaId: nota.fornecedorId,
            acao: 'NOTA_ATENDIMENTO_CLASSIFICACAO_EDITADA',
            entidade: 'NotaFiscal',
            entidadeId: id,
            detalhe: {
              ...(atendimentoAnterior !== atendimentoNovo
                ? { atendimentoAnterior, atendimentoNovo }
                : {}),
              ...(classificacaoAnterior !== classificacaoNova
                ? { classificacaoAnterior, classificacaoNova }
                : {}),
            },
            ip,
          },
          tx,
        );
      }

      return { id, statusPagamento: StatusPagamento.PENDENTE, versao: nextVersion };
    });
  }

  async reenvio(
    id: string,
    input: ReenvioNotaInput,
    expectedVersion: number,
    actor: AuthUser,
    idempotencyKeyHeader: string | undefined,
    ip: string,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const chave = this.idempotency.validateKey(idempotencyKeyHeader);
    const rota = `POST /notas/${id}/reenvio`;
    const requestHash = this.idempotency.hashBody({ expectedVersion, ...input });

    const replay = await this.idempotency.findReplay(actor.id, rota, chave, requestHash);
    if (replay) {
      return { status: replay.status, body: replay.body as Record<string, unknown> };
    }

    const nota = await this.prisma.notaFiscal.findUnique({
      where: { id },
      include: { fornecedor: true },
    });

    if (
      !nota ||
      nota.excluidaEm ||
      (actor.perfil === Perfil.FORNECEDOR && nota.fornecedorId !== actor.empresaId)
    ) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }

    if (!nota.fornecedor.statusAtivo) {
      throw new AppException(
        'EMPRESA_INATIVA',
        'Empresa inativa não pode reenviar notas fiscais.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    if (nota.statusPagamento !== StatusPagamento.REJEITADA) {
      throw new AppException(
        'TRANSICAO_INVALIDA',
        'Apenas notas REJEITADAS podem ser reenviadas.',
        HttpStatus.CONFLICT,
      );
    }

    const currentPlain: Record<string, string | null> = {
      hospitalLocal: nota.hospitalLocal,
      paciente: nota.paciente ? this.crypto.decrypt(nota.paciente) : null,
      atendimentoCodigo: nota.atendimentoCodigo ? this.crypto.decrypt(nota.atendimentoCodigo) : null,
      convenio: nota.convenio ?? null,
      numeroGuia: nota.numeroGuia ?? null,
      dataCirurgia: toIsoDate(nota.dataCirurgia),
      cirurgiao: nota.cirurgiao ?? null,
      tipoNota: nota.tipoNota,
      classificacaoNota: nota.classificacaoNota ?? null,
      serieNfe: nota.serieNfe,
      numeroNfe: nota.numeroNfe,
      chaveAcesso: nota.chaveAcesso ?? null,
      dataEmissao: toIsoDate(nota.dataEmissao),
      valorTotal: nota.valorTotal.toFixed(2),
      vencimento: toIsoDate(nota.vencimento),
      mesReferencia: nota.mesReferencia,
      observacoes: nota.observacoes ?? null,
    };

    const incomingPlain: Record<string, string | null> = {
      hospitalLocal: input.hospitalLocal,
      paciente: input.paciente ?? null,
      atendimentoCodigo: input.atendimentoCodigo ?? null,
      convenio: input.convenio ?? null,
      numeroGuia: input.numeroGuia ?? null,
      dataCirurgia: input.dataCirurgia ?? null,
      cirurgiao: input.cirurgiao ?? null,
      tipoNota: input.tipoNota,
      classificacaoNota: input.classificacaoNota ?? null,
      serieNfe: input.serieNfe,
      numeroNfe: input.numeroNfe,
      chaveAcesso: input.chaveAcesso ?? null,
      dataEmissao: input.dataEmissao,
      valorTotal: input.valorTotal,
      vencimento: input.vencimento,
      mesReferencia: input.mesReferencia,
      observacoes: input.observacoes ?? null,
    };

    const camposAlterados = Object.keys(currentPlain).filter(
      (k) => currentPlain[k] !== incomingPlain[k],
    );

    if (camposAlterados.length === 0) {
      throw new AppException(
        'NO_CHANGES',
        'Corrija ao menos um campo antes de reenviar a nota rejeitada.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const motivoAnterior = nota.motivoRejeicao;

    const body = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.notaFiscal.updateMany({
        where: {
          id,
          statusPagamento: StatusPagamento.REJEITADA,
          versao: expectedVersion,
        },
        data: {
          hospitalLocal: input.hospitalLocal,
          paciente: input.paciente ? this.crypto.encrypt(input.paciente) : null,
          atendimentoCodigo: input.atendimentoCodigo
            ? this.crypto.encrypt(input.atendimentoCodigo)
            : null,
          convenio: input.convenio ?? null,
          numeroGuia: input.numeroGuia ?? null,
          dataCirurgia: input.dataCirurgia ? parseDateOnly(input.dataCirurgia) : null,
          cirurgiao: input.cirurgiao ?? null,
          tipoNota: input.tipoNota,
          classificacaoNota: input.classificacaoNota ?? null,
          serieNfe: input.serieNfe,
          numeroNfe: input.numeroNfe,
          chaveAcesso: input.chaveAcesso ?? null,
          dataEmissao: parseDateOnly(input.dataEmissao),
          valorTotal: input.valorTotal,
          vencimento: parseDateOnly(input.vencimento),
          mesReferencia: input.mesReferencia,
          observacoes: input.observacoes ?? null,
          statusPagamento: StatusPagamento.PENDENTE,
          motivoRejeicao: null,
          analisadaComGlosa: false,
          valorGlosa: null,
          conferidoPorId: null,
          conferidoEm: null,
          conferidoObservacao: null,
          versao: { increment: 1 },
        },
      });

      if (updated.count === 0) {
        throw new AppException(
          'VERSION_CONFLICT',
          'A nota foi alterada por outro usuário. Recarregue e tente novamente.',
          HttpStatus.CONFLICT,
        );
      }

      const nextVersion = expectedVersion + 1;
      const resBody = {
        id,
        statusPagamento: StatusPagamento.PENDENTE,
        versao: nextVersion,
      };

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: nota.fornecedorId,
          acao: 'NOTA_REENVIADA',
          entidade: 'NotaFiscal',
          entidadeId: id,
          detalhe: {
            de: StatusPagamento.REJEITADA,
            para: StatusPagamento.PENDENTE,
            motivoAnterior,
            camposAlterados,
            versao: nextVersion,
          },
          ip,
        },
        tx,
      );

      await this.idempotency.save(
        {
          usuarioId: actor.id,
          rota,
          chave,
          requestHash,
          responseStatus: HttpStatus.OK,
          responseJson: resBody,
        },
        tx,
      );

      return resBody;
    });

    return { status: HttpStatus.OK, body };
  }

  async updateGlosa(id: string, input: UpdateGlosaInput, expectedVersion: number, actor: AuthUser) {
    if (actor.perfil !== Perfil.ADMIN) {
      throw new AppException(
        'FORBIDDEN',
        'Apenas o setor OPME pode registrar a glosa do material.',
        HttpStatus.FORBIDDEN,
      );
    }

    const nota = await this.prisma.notaFiscal.findUnique({ where: { id } });
    if (!nota || nota.excluidaEm) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }

    if (
      nota.statusPagamento === StatusPagamento.PAGA ||
      nota.statusPagamento === StatusPagamento.REJEITADA
    ) {
      throw new AppException(
        'GLOSA_NAO_PERMITIDA',
        'Não é possível registrar glosa em nota liquidada ou rejeitada.',
        HttpStatus.CONFLICT,
      );
    }

    let valorGlosa: Prisma.Decimal | null = null;
    if (input.analisadaComGlosa && input.valorGlosa) {
      valorGlosa = new Prisma.Decimal(input.valorGlosa);
      if (valorGlosa.greaterThan(nota.valorTotal)) {
        throw new AppException(
          'VALIDATION_ERROR',
          'O valor da glosa não pode ser maior que o valor total da nota.',
          HttpStatus.UNPROCESSABLE_ENTITY,
          [
            {
              field: 'valorGlosa',
              code: 'LTE_VALOR_TOTAL',
              message: 'Informe um valor de glosa menor ou igual ao valor total.',
            },
          ],
        );
      }
    }

    const updated = await this.prisma.notaFiscal.updateMany({
      where: { id, versao: expectedVersion, excluidaEm: null },
      data: {
        analisadaComGlosa: input.analisadaComGlosa,
        valorGlosa,
        versao: { increment: 1 },
      },
    });

    if (updated.count === 0) {
      throw new AppException(
        'VERSION_CONFLICT',
        'A nota foi alterada por outro usuário. Recarregue e tente novamente.',
        HttpStatus.CONFLICT,
      );
    }

    const nextVersion = expectedVersion + 1;
    return {
      id,
      analisadaComGlosa: input.analisadaComGlosa,
      valorGlosa: valorGlosa ? valorGlosa.toFixed(2) : null,
      valorFinal: (valorGlosa ? nota.valorTotal.minus(valorGlosa) : nota.valorTotal).toFixed(2),
      versao: nextVersion,
    };
  }

  async updateStatus(
    id: string,
    input: UpdateNotaStatusInput,
    expectedVersion: number,
    actor: AuthUser,
    idempotencyKeyHeader: string | undefined,
    ip: string,
  ): Promise<{ status: number; body: Record<string, unknown> }> {
    const chave = this.idempotency.validateKey(idempotencyKeyHeader);
    const rota = `PATCH /notas/${id}/status`;
    const requestHash = this.idempotency.hashBody({ expectedVersion, ...input });

    const replay = await this.idempotency.findReplay(actor.id, rota, chave, requestHash);
    if (replay) {
      return { status: replay.status, body: replay.body as Record<string, unknown> };
    }

    const nota = await this.prisma.notaFiscal.findUnique({ where: { id } });
    if (!nota || nota.excluidaEm) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }

    const transition = canTransitionStatus(
      nota.statusPagamento as SharedStatus,
      input.status as SharedStatus,
      actor.perfil,
      false,
    );

    if (!transition.allowed) {
      const httpStatus =
        transition.code === 'FORBIDDEN' ? HttpStatus.FORBIDDEN : HttpStatus.CONFLICT;
      throw new AppException(transition.code || 'TRANSICAO_INVALIDA', transition.reason!, httpStatus);
    }

    if (input.status === StatusPagamento.PAGA && input.dataPagamento) {
      const emissaoIso = toIsoDate(nota.dataEmissao)!;
      if (input.dataPagamento < emissaoIso) {
        throw new AppException(
          'VALIDATION_ERROR',
          'Data de pagamento não pode ser anterior à data de emissão da nota.',
          HttpStatus.UNPROCESSABLE_ENTITY,
          [
            {
              field: 'dataPagamento',
              code: 'DATE_RANGE',
              message: 'Data de pagamento deve ser igual ou posterior à data de emissão.',
            },
          ],
        );
      }
    }

    const body = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.notaFiscal.updateMany({
        where: {
          id,
          statusPagamento: nota.statusPagamento,
          versao: expectedVersion,
          excluidaEm: null,
        },
        data: {
          statusPagamento: input.status,
          motivoRejeicao: input.status === StatusPagamento.REJEITADA ? input.motivo! : null,
          motivoGlosa:
            input.status === StatusPagamento.EM_ANALISE_GLOSA ? (input.motivo ?? null) : null,
          dataPrevisaoPagamento:
            input.status === StatusPagamento.APRAZADA && input.dataPrevisaoPagamento
              ? parseDateOnly(input.dataPrevisaoPagamento)
              : null,
          dataPagamento:
            input.status === StatusPagamento.PAGA && input.dataPagamento
              ? parseDateOnly(input.dataPagamento)
              : null,
          conferidoPorId: null,
          conferidoEm: null,
          conferidoObservacao: null,
          versao: { increment: 1 },
        },
      });

      if (updated.count === 0) {
        throw new AppException(
          'VERSION_CONFLICT',
          'A nota foi alterada por outro usuário. Recarregue e tente novamente.',
          HttpStatus.CONFLICT,
        );
      }

      const nextVersion = expectedVersion + 1;
      const resBody: Record<string, unknown> = {
        id,
        statusPagamento: input.status,
        versao: nextVersion,
        ...(input.dataPagamento ? { dataPagamento: input.dataPagamento } : {}),
        ...(input.dataPrevisaoPagamento
          ? { dataPrevisaoPagamento: input.dataPrevisaoPagamento }
          : {}),
      };

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: nota.fornecedorId,
          acao: 'STATUS_ALTERADO',
          entidade: 'NotaFiscal',
          entidadeId: id,
          detalhe: {
            de: nota.statusPagamento,
            para: input.status,
            ...(input.status === StatusPagamento.REJEITADA && input.motivo
              ? { motivoRejeicao: input.motivo }
              : {}),
            ...(input.status === StatusPagamento.EM_ANALISE_GLOSA && input.motivo
              ? { motivoGlosa: input.motivo }
              : {}),
            ...(input.dataPrevisaoPagamento
              ? { dataPrevisaoPagamento: input.dataPrevisaoPagamento }
              : {}),
            ...(input.dataPagamento ? { dataPagamento: input.dataPagamento } : {}),
            versao: nextVersion,
          },
          ip,
        },
        tx,
      );

      await this.idempotency.save(
        {
          usuarioId: actor.id,
          rota,
          chave,
          requestHash,
          responseStatus: HttpStatus.OK,
          responseJson: resBody,
        },
        tx,
      );

      // Notifica usuários do fornecedor apenas para EM_ANALISE_GLOSA e PAGA (liquidada)
      if (
        input.status === StatusPagamento.EM_ANALISE_GLOSA ||
        input.status === StatusPagamento.PAGA
      ) {
        const fornecedores = await tx.usuario.findMany({
          where: {
            perfil: Perfil.FORNECEDOR,
            empresaId: nota.fornecedorId,
            ativo: true,
          },
          select: { id: true },
        });

        if (fornecedores.length > 0) {
          if (input.status === StatusPagamento.EM_ANALISE_GLOSA) {
            const existentes = await tx.notificacao.findMany({
              where: {
                destinatarioId: { in: fornecedores.map((f) => f.id) },
                origemTipo: 'NOTA_EM_ANALISE',
                lidaEm: null,
              },
              select: { destinatarioId: true },
            });
            const jaNotificados = new Set(existentes.map((e) => e.destinatarioId));
            const alvos = fornecedores.filter((f) => !jaNotificados.has(f.id));
            if (alvos.length > 0) {
              await tx.notificacao.createMany({
                data: alvos.map((f) => ({
                  destinatarioId: f.id,
                  origemTipo: 'NOTA_EM_ANALISE',
                  origemNotaId: id,
                  mensagem: 'Existem notas em processo de análise',
                  preview: 'Clique para ver todas as suas notas.',
                  link: '/notas',
                })),
              });
            }
          } else if (input.status === StatusPagamento.PAGA) {
            const dataBr = input.dataPagamento
              ? input.dataPagamento.split('-').reverse().join('/')
              : null;
            await tx.notificacao.createMany({
              data: fornecedores.map((f) => ({
                destinatarioId: f.id,
                origemTipo: 'NOTA_LIQUIDADA',
                origemNotaId: id,
                mensagem: `Nota fiscal ${nota.serieNfe}/${nota.numeroNfe} foi liquidada`,
                preview: dataBr ? `Pagamento em ${dataBr}` : null,
                link: `/notas/${id}`,
              })),
            });
          }
        }
      }

      return resBody;
    });

    return { status: HttpStatus.OK, body };
  }

  async conferirGestor(
    id: string,
    input: ConferirNotaInput,
    actor: AuthUser,
    ip: string,
  ) {
    if (actor.perfil !== Perfil.ADMIN || !actor.isGestor) {
      throw new AppException(
        'GESTOR_REQUIRED',
        'Apenas contas de Administrador Gestor OPME podem registrar a conferência final.',
        HttpStatus.FORBIDDEN,
      );
    }

    const nota = await this.prisma.notaFiscal.findUnique({ where: { id } });
    if (!nota || nota.excluidaEm) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }

    const conferiveis: StatusPagamento[] = [
      StatusPagamento.APROVADA,
      StatusPagamento.APRAZADA,
      StatusPagamento.EM_ANALISE_GLOSA,
      StatusPagamento.PAGA,
    ];
    if (!conferiveis.includes(nota.statusPagamento)) {
      throw new AppException(
        'STATUS_NAO_CONFERIVEL',
        'Somente notas Aprazadas, Em Análise ou Liquidadas podem receber conferência final do gestor.',
        HttpStatus.CONFLICT,
      );
    }

    const now = new Date();
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.notaFiscal.update({
        where: { id },
        data: {
          conferidoPorId: actor.id,
          conferidoEm: now,
          conferidoObservacao: input.observacao ?? null,
        },
        select: {
          id: true,
          statusPagamento: true,
          conferidoEm: true,
          conferidoObservacao: true,
          conferidoPor: { select: { id: true, nome: true } },
        },
      });

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: nota.fornecedorId,
          acao: 'NOTA_CONFERIDA_GESTOR',
          entidade: 'NotaFiscal',
          entidadeId: id,
          detalhe: {
            para: nota.statusPagamento,
            ...(input.observacao ? { conferidoObservacao: input.observacao } : {}),
          },
          ip,
        },
        tx,
      );

      return updated;
    });
  }

  async excluir(id: string, input: ExcluirNotaInput, actor: AuthUser, ip: string) {
    const nota = await this.prisma.notaFiscal.findUnique({ where: { id } });
    if (
      !nota ||
      nota.excluidaEm ||
      (actor.perfil === Perfil.FORNECEDOR && nota.fornecedorId !== actor.empresaId)
    ) {
      throw new AppException('NOT_FOUND', 'Nota fiscal não encontrada.', HttpStatus.NOT_FOUND);
    }

    if (nota.statusPagamento === StatusPagamento.PAGA) {
      throw new AppException(
        'CANNOT_DELETE_PAID',
        'Não é possível excluir uma nota fiscal já liquidada.',
        HttpStatus.BAD_REQUEST,
      );
    }

    if (actor.perfil === Perfil.FORNECEDOR && nota.statusPagamento !== StatusPagamento.PENDENTE) {
      throw new AppException(
        'FORBIDDEN',
        'Fornecedores só podem excluir notas ainda em status Pendente.',
        HttpStatus.FORBIDDEN,
      );
    }

    const agora = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.notaFiscal.update({
        where: { id },
        data: {
          excluidaEm: agora,
          excluidaPorId: actor.id,
          motivoExclusaoTipo: input.motivoTipo,
          motivoExclusaoDetalhe: input.motivoDetalhe,
          versao: { increment: 1 },
        },
      });

      await tx.notificacao.updateMany({
        where: { origemNotaId: id, lidaEm: null },
        data: { lidaEm: agora },
      });

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: nota.fornecedorId,
          acao: 'NOTA_EXCLUIDA',
          entidade: 'NotaFiscal',
          entidadeId: id,
          detalhe: {
            motivoTipo: input.motivoTipo,
            motivoDetalhe: input.motivoDetalhe,
            serieNfe: nota.serieNfe,
            numeroNfe: nota.numeroNfe,
          },
          ip,
        },
        tx,
      );
    });

    return { ok: true, id, excluidaEm: agora.toISOString() };
  }
}
