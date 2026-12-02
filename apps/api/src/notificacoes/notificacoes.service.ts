import { HttpStatus, Injectable } from '@nestjs/common';
import { AuthUser } from '../auth/auth.decorators';
import { AppException } from '../common/errors/app.exception';
import { PrismaService } from '../prisma/prisma.service';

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
      this.prisma.notificacao.count({
        where: { destinatarioId: actor.id, lidaEm: null },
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