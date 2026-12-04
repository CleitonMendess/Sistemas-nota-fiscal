import { HttpStatus, Injectable } from '@nestjs/common';
import { StatusPagamento } from '@prisma/client';
import { addDaysIso, Perfil, todaySaoPaulo } from '@opme/shared';
import { AuthUser } from '../auth/auth.decorators';
import { AppException } from '../common/errors/app.exception';
import { PrismaService } from '../prisma/prisma.service';

const OPEN_STATUSES: StatusPagamento[] = [
  StatusPagamento.PENDENTE,
  StatusPagamento.APROVADA,
  StatusPagamento.APRAZADA,
  StatusPagamento.EM_ANALISE_GLOSA,
];

const FORNECEDOR_ORIGEM_TIPOS = ['NOTA_EM_ANALISE', 'NOTA_LIQUIDADA'];

function parseDateOnly(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

@Injectable()
export class NotificacoesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Gera alertas diários (idempotentes por dia e destinatário) para ADMIN:
   * - Notas aprazadas com data prevista para hoje ou amanhã (1 dia antes do pagamento)
   * - Notas em aberto próximas de completar 120 dias da emissão (próximos 7 dias)
   */
  private async ensureAlertasDiarios(actor: AuthUser) {
    if (actor.perfil !== Perfil.ADMIN) return;

    const hoje = todaySaoPaulo();
    const inicioHoje = parseDateOnly(hoje);
    const amanha = parseDateOnly(addDaysIso(hoje, 1));
    const cutoffVencida = parseDateOnly(addDaysIso(hoje, -120));
    const cutoffVencendo7d = parseDateOnly(addDaysIso(hoje, -113));

    const [existentesHoje, qtdAprazadasProximas, qtdAVencer] = await Promise.all([
      this.prisma.notificacao.findMany({
        where: {
          destinatarioId: actor.id,
          origemTipo: { in: ['APRAZADA_AMANHA', 'NOTAS_A_VENCER'] },
          criadoEm: { gte: inicioHoje },
        },
        select: { origemTipo: true },
      }),
      this.prisma.notaFiscal.count({
        where: {
          excluidaEm: null,
          statusPagamento: StatusPagamento.APRAZADA,
          dataPrevisaoPagamento: { gte: inicioHoje, lte: amanha },
        },
      }),
      this.prisma.notaFiscal.count({
        where: {
          excluidaEm: null,
          statusPagamento: { in: OPEN_STATUSES },
          dataEmissao: { gte: cutoffVencida, lte: cutoffVencendo7d },
        },
      }),
    ]);

    const tiposHoje = new Set(existentesHoje.map((e) => e.origemTipo));
    const toCreate: {
      destinatarioId: string;
      origemTipo: string;
      mensagem: string;
      preview: string;
      link: string;
    }[] = [];

    if (qtdAprazadasProximas > 0 && !tiposHoje.has('APRAZADA_AMANHA')) {
      toCreate.push({
        destinatarioId: actor.id,
        origemTipo: 'APRAZADA_AMANHA',
        mensagem: `${qtdAprazadasProximas} nota${qtdAprazadasProximas === 1 ? '' : 's'} aprazada${qtdAprazadasProximas === 1 ? '' : 's'} próxima${qtdAprazadasProximas === 1 ? '' : 's'} do pagamento`,
        preview: 'Pagamento previsto para hoje ou amanhã. Clique para abrir filtrada.',
        link: '/notas?status=APRAZADA&vencimentoStatus=APRAZADAS_PROXIMAS',
      });
    }

    if (qtdAVencer > 0 && !tiposHoje.has('NOTAS_A_VENCER')) {
      toCreate.push({
        destinatarioId: actor.id,
        origemTipo: 'NOTAS_A_VENCER',
        mensagem: `${qtdAVencer} nota${qtdAVencer === 1 ? '' : 's'} próxima${qtdAVencer === 1 ? '' : 's'} de vencer (120 dias)`,
        preview: 'Completam 120 dias da emissão nos próximos 7 dias. Clique para filtrar.',
        link: '/notas?vencimentoStatus=VENCENDO_7D',
      });
    }

    if (toCreate.length > 0) {
      await this.prisma.notificacao.createMany({ data: toCreate });
    }
  }

  async list(actor: AuthUser) {
    await this.ensureAlertasDiarios(actor);

    const baseWhere = {
      destinatarioId: actor.id,
      ...(actor.perfil === Perfil.FORNECEDOR
        ? { origemTipo: { in: FORNECEDOR_ORIGEM_TIPOS } }
        : {}),
    };

    const [rows, naoLidas] = await Promise.all([
      this.prisma.notificacao.findMany({
        where: baseWhere,
        orderBy: { criadoEm: 'desc' },
        take: 50,
      }),
      this.prisma.notificacao.count({
        where: { ...baseWhere, lidaEm: null },
      }),
    ]);

    return {
      data: rows.map((r) => ({
        id: r.id,
        mensagem: r.mensagem,
        preview: r.preview,
        link: r.link,
        origemTipo: r.origemTipo,
        origemNotaId: r.origemNotaId,
        lidaEm: r.lidaEm ? r.lidaEm.toISOString() : null,
        criadoEm: r.criadoEm.toISOString(),
      })),
      meta: { naoLidas },
    };
  }

  async naoLidas(actor: AuthUser) {
    await this.ensureAlertasDiarios(actor);

    const total = await this.prisma.notificacao.count({
      where: {
        destinatarioId: actor.id,
        lidaEm: null,
        ...(actor.perfil === Perfil.FORNECEDOR
          ? { origemTipo: { in: FORNECEDOR_ORIGEM_TIPOS } }
          : {}),
      },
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
