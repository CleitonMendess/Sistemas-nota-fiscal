import { Injectable } from '@nestjs/common';
import { Prisma, StatusPagamento } from '@prisma/client';
import { addDaysIso, DashboardQuery, todaySaoPaulo } from '@opme/shared';
import { PrismaService } from '../prisma/prisma.service';

const OPEN_STATUSES: StatusPagamento[] = [
  StatusPagamento.PENDENTE,
  StatusPagamento.APROVADA,
  StatusPagamento.APRAZADA,
  StatusPagamento.EM_ANALISE_GLOSA,
];

function parseDateOnly(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async resumo(query: DashboardQuery = {}) {
    const hoje = todaySaoPaulo();
    const cutoffVencidaDate = parseDateOnly(addDaysIso(hoje, -120));
    const cutoffVencendo7dDate = parseDateOnly(addDaysIso(hoje, -113));

    // Por padrão exibe o GERAL; qualquer filtro aplicado reflete dinamicamente em todos os cards
    const baseWhere: Prisma.NotaFiscalWhereInput = { excluidaEm: null };
    if (query.mesReferencia) baseWhere.mesReferencia = query.mesReferencia;
    if (query.status) baseWhere.statusPagamento = query.status;
    if (query.tipo) baseWhere.tipoNota = query.tipo;
    if (query.fornecedorId) baseWhere.fornecedorId = query.fornecedorId;
    if (query.conferida === 'sim') baseWhere.conferidoPorId = { not: null };
    if (query.conferida === 'nao') baseWhere.conferidoPorId = null;

    if (query.dataEmissaoInicio || query.dataEmissaoFim) {
      baseWhere.dataEmissao = {
        ...(query.dataEmissaoInicio ? { gte: parseDateOnly(query.dataEmissaoInicio) } : {}),
        ...(query.dataEmissaoFim ? { lte: parseDateOnly(query.dataEmissaoFim) } : {}),
      };
    }

    if (query.dataCirurgiaInicio || query.dataCirurgiaFim) {
      baseWhere.dataCirurgia = {
        ...(query.dataCirurgiaInicio ? { gte: parseDateOnly(query.dataCirurgiaInicio) } : {}),
        ...(query.dataCirurgiaFim ? { lte: parseDateOnly(query.dataCirurgiaFim) } : {}),
      };
    }

    if (query.busca) {
      const term = query.busca.trim();
      baseWhere.OR = [
        { numeroNfe: { contains: term, mode: 'insensitive' } },
        { chaveAcesso: { contains: term.replace(/\D/g, '') || term } },
        { numeroGuia: { contains: term, mode: 'insensitive' } },
        { convenio: { contains: term, mode: 'insensitive' } },
        { cirurgiao: { contains: term, mode: 'insensitive' } },
        { hospitalLocal: { contains: term, mode: 'insensitive' } },
        { fornecedor: { razaoSocial: { contains: term, mode: 'insensitive' } } },
      ];
    }

    const openWhere: Prisma.NotaFiscalWhereInput = {
      AND: [baseWhere, { statusPagamento: { in: OPEN_STATUSES } }],
    };

    const [grouped, vencidasAgg, vencendoAgg, pendentesNaoVencidas, aguardandoConferenciaGestor] = await Promise.all([
      this.prisma.notaFiscal.groupBy({
        by: ['statusPagamento'],
        where: baseWhere,
        _sum: { valorTotal: true },
        _count: { _all: true },
      }),
      this.prisma.notaFiscal.aggregate({
        where: {
          AND: [openWhere, { dataEmissao: { lt: cutoffVencidaDate } }],
        },
        _sum: { valorTotal: true },
        _count: { _all: true },
      }),
      this.prisma.notaFiscal.aggregate({
        where: {
          AND: [
            openWhere,
            { dataEmissao: { gte: cutoffVencidaDate, lte: cutoffVencendo7dDate } },
          ],
        },
        _sum: { valorTotal: true },
        _count: { _all: true },
      }),
      this.prisma.notaFiscal.count({
        where: {
          AND: [
            baseWhere,
            { statusPagamento: StatusPagamento.PENDENTE },
            { dataEmissao: { gte: cutoffVencidaDate } },
          ],
        },
      }),
      this.prisma.notaFiscal.count({
        where: {
          AND: [
            baseWhere,
            {
              conferidoPorId: null,
              statusPagamento: {
                in: [
                  StatusPagamento.APROVADA,
                  StatusPagamento.APRAZADA,
                  StatusPagamento.EM_ANALISE_GLOSA,
                  StatusPagamento.PAGA,
                ],
              },
            },
          ],
        },
      }),
    ]);

    const map = new Map<StatusPagamento, { valorCents: bigint; count: number }>();
    for (const row of grouped) {
      const valStr = row._sum.valorTotal ? row._sum.valorTotal.toFixed(2) : '0.00';
      const cents = BigInt(valStr.replace('.', ''));
      map.set(row.statusPagamento, { valorCents: cents, count: row._count._all });
    }

    const get = (st: StatusPagamento) => map.get(st) ?? { valorCents: 0n, count: 0 };
    const formatCents = (c: bigint) => {
      const sign = c < 0n ? '-' : '';
      const abs = c < 0n ? -c : c;
      const whole = abs / 100n;
      const frac = (abs % 100n).toString().padStart(2, '0');
      return `${sign}${whole}.${frac}`;
    };

    const pendente = get(StatusPagamento.PENDENTE);
    const aprovada = get(StatusPagamento.APROVADA);
    const aprazada = get(StatusPagamento.APRAZADA);
    const glosa = get(StatusPagamento.EM_ANALISE_GLOSA);
    const paga = get(StatusPagamento.PAGA);
    const rejeitada = get(StatusPagamento.REJEITADA);

    const aPagarCents =
      pendente.valorCents + aprovada.valorCents + aprazada.valorCents + glosa.valorCents;
    const aPagarQtd = pendente.count + aprovada.count + aprazada.count + glosa.count;

    return {
      mesReferencia: query.mesReferencia ?? 'GERAL',
      aPagar: {
        valor: formatCents(aPagarCents),
        quantidade: aPagarQtd,
      },
      pago: {
        valor: formatCents(paga.valorCents),
        quantidade: paga.count,
      },
      contagemPorStatus: {
        PENDENTE: pendentesNaoVencidas,
        APROVADA: aprovada.count,
        APRAZADA: aprazada.count,
        EM_ANALISE_GLOSA: glosa.count,
        PAGA: paga.count,
        REJEITADA: rejeitada.count,
      },
      aguardandoConferenciaGestor,
      alertasVencimento: {
        vencidas: {
          valor: vencidasAgg._sum.valorTotal
            ? vencidasAgg._sum.valorTotal.toFixed(2)
            : '0.00',
          quantidade: vencidasAgg._count._all,
        },
        vencendo7Dias: {
          valor: vencendoAgg._sum.valorTotal
            ? vencendoAgg._sum.valorTotal.toFixed(2)
            : '0.00',
          quantidade: vencendoAgg._count._all,
        },
      },
    };
  }
}
