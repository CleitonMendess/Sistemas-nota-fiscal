import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../errors/app.exception';

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export interface IdempotencyReplay {
  status: number;
  body: unknown;
}

@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  validateKey(key: string | undefined): string {
    if (!key || !UUID_V4_RE.test(key.trim())) {
      throw new AppException(
        'IDEMPOTENCY_KEY_REQUIRED',
        'Cabeçalho Idempotency-Key (UUID v4) é obrigatório para esta operação.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    return key.trim().toLowerCase();
  }

  hashBody(payload: unknown): string {
    const canonical = this.canonicalize(payload);
    return createHash('sha256').update(canonical).digest('hex');
  }

  private canonicalize(value: unknown): string {
    if (value === null || typeof value !== 'object') {
      return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
      return `[${value.map((v) => this.canonicalize(v)).join(',')}]`;
    }
    const keys = Object.keys(value as Record<string, unknown>).sort();
    const entries = keys.map(
      (k) => `${JSON.stringify(k)}:${this.canonicalize((value as Record<string, unknown>)[k])}`,
    );
    return `{${entries.join(',')}}`;
  }

  async findReplay(
    usuarioId: string,
    rota: string,
    chave: string,
    requestHash: string,
    tx?: Prisma.TransactionClient,
  ): Promise<IdempotencyReplay | null> {
    const client = tx ?? this.prisma;
    const existing = await client.idempotenciaRegistro.findUnique({
      where: {
        usuarioId_rota_chave: { usuarioId, rota, chave },
      },
    });
    if (!existing) return null;
    if (existing.expiresAt < new Date()) {
      await client.idempotenciaRegistro.delete({ where: { id: existing.id } });
      return null;
    }
    if (existing.requestHash !== requestHash) {
      throw new AppException(
        'IDEMPOTENCY_KEY_REUSED',
        'Idempotency-Key já utilizada com um conteúdo diferente.',
        HttpStatus.CONFLICT,
      );
    }
    return {
      status: existing.responseStatus,
      body: existing.responseJson,
    };
  }

  async save(
    params: {
      usuarioId: string;
      rota: string;
      chave: string;
      requestHash: string;
      responseStatus: number;
      responseJson: Record<string, unknown>;
    },
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const client = tx ?? this.prisma;
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
    await client.idempotenciaRegistro.create({
      data: {
        usuarioId: params.usuarioId,
        rota: params.rota,
        chave: params.chave,
        requestHash: params.requestHash,
        responseStatus: params.responseStatus,
        responseJson: params.responseJson as Prisma.InputJsonValue,
        expiresAt,
      },
    });
  }
}
