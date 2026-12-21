import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHmac } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';

export interface AuditEntryInput {
  usuarioId: string;
  empresaId?: string | null;
  acao: string;
  entidade: string;
  entidadeId: string;
  detalhe: Record<string, unknown>;
  ip: string;
}

const ALLOWED_DETALHE_KEYS = new Set([
  'de',
  'para',
  'motivoRejeicao',
  'motivoAnterior',
  'motivoGlosa',
  'dataPrevisaoPagamento',
  'dataPagamento',
  'conferidoObservacao',
  'pdfOriginalName',
  'camposAlterados',
  'camposSensiveisAcessados',
  'statusAtivo',
  'ativo',
  'tipo',
  'perfil',
  'origem',
  'statusInicial',
  'fornecedorId',
  'serieNfe',
  'numeroNfe',
  'versao',
  'operacao',
  'removidos',
  'modo',
  'motivo',
  'targetPerfil',
  'sessoesRevogadas',
  'camposEditados',
  'senhaRedefinida',
]);

@Injectable()
export class AuditService {
  private readonly pepper: string;

  constructor(private readonly prisma: PrismaService) {
    this.pepper =
      process.env.AUDIT_IP_PEPPER || 'dev_audit_ip_pepper_change_me_in_production_2026';
  }

  hashIp(ip: string): string {
    return createHmac('sha256', this.pepper).update(ip || 'unknown').digest('hex');
  }

  private sanitizeDetalhe(raw: Record<string, unknown>): Prisma.InputJsonValue {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(raw)) {
      if (ALLOWED_DETALHE_KEYS.has(k) && v !== undefined) {
        clean[k] = v;
      }
    }
    return clean as Prisma.InputJsonValue;
  }

  async log(entry: AuditEntryInput, tx?: Prisma.TransactionClient): Promise<void> {
    const client = tx ?? this.prisma;
    await client.auditoria.create({
      data: {
        usuarioId: entry.usuarioId,
        empresaId: entry.empresaId ?? null,
        acao: entry.acao,
        entidade: entry.entidade,
        entidadeId: entry.entidadeId,
        detalhe: this.sanitizeDetalhe(entry.detalhe),
        ipHash: this.hashIp(entry.ip),
      },
    });
  }
}
