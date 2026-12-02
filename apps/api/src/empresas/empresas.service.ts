import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma, TipoEmpresa } from '@prisma/client';
import {
  CreateEmpresaInput,
  ListEmpresasQuery,
  UpdateEmpresaStatusInput,
} from '@opme/shared';
import { AuthUser } from '../auth/auth.decorators';
import { AuditService } from '../common/audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class EmpresasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListEmpresasQuery) {
    const where: Prisma.EmpresaWhereInput = {};
    if (query.tipo) where.tipo = query.tipo;
    if (query.status === 'ativo') where.statusAtivo = true;
    if (query.status === 'inativo') where.statusAtivo = false;
    if (query.busca) {
      const digits = query.busca.replace(/\D/g, '');
      where.OR = [
        { razaoSocial: { contains: query.busca, mode: 'insensitive' } },
        ...(digits ? [{ cnpj: { contains: digits } }] : []),
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [data, total] = await Promise.all([
      this.prisma.empresa.findMany({
        where,
        orderBy: [{ statusAtivo: 'desc' }, { razaoSocial: 'asc' }],
        skip,
        take: query.limit,
        include: {
          _count: { select: { usuarios: true, notas: true } },
        },
      }),
      this.prisma.empresa.count({ where }),
    ]);

    return {
      data,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async create(input: CreateEmpresaInput, actor: AuthUser, ip: string) {
    if (input.tipo === TipoEmpresa.HOSPITAL) {
      const existingHospital = await this.prisma.empresa.findFirst({
        where: { tipo: TipoEmpresa.HOSPITAL },
      });
      if (existingHospital) {
        throw new AppException(
          'SINGLE_HOSPITAL',
          'Já existe um hospital cadastrado no sistema.',
          HttpStatus.CONFLICT,
        );
      }
    }

    const existingCnpj = await this.prisma.empresa.findUnique({
      where: { cnpj: input.cnpj },
    });
    if (existingCnpj) {
      throw new AppException('CNPJ_DUPLICADO', 'CNPJ já cadastrado.', HttpStatus.CONFLICT);
    }

    return this.prisma.$transaction(async (tx) => {
      const empresa = await tx.empresa.create({
        data: {
          razaoSocial: input.razaoSocial,
          cnpj: input.cnpj,
          tipo: input.tipo,
          statusAtivo: true,
        },
      });

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: empresa.id,
          acao: 'EMPRESA_CRIADA',
          entidade: 'Empresa',
          entidadeId: empresa.id,
          detalhe: { tipo: empresa.tipo },
          ip,
        },
        tx,
      );

      return empresa;
    });
  }

  async updateStatus(
    id: string,
    input: UpdateEmpresaStatusInput,
    actor: AuthUser,
    ip: string,
  ) {
    const empresa = await this.prisma.empresa.findUnique({ where: { id } });
    if (!empresa) {
      throw new AppException('NOT_FOUND', 'Empresa não encontrada.', HttpStatus.NOT_FOUND);
    }

    if (empresa.tipo === TipoEmpresa.HOSPITAL && !input.statusAtivo) {
      throw new AppException(
        'HOSPITAL_CANNOT_BE_INACTIVATED',
        'O hospital não pode ser inativado.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.empresa.update({
        where: { id },
        data: { statusAtivo: input.statusAtivo },
      });

      // Ao inativar empresa, revoga imediatamente todas as sessões de seus usuários (INV-11)
      if (!input.statusAtivo) {
        const usuarios = await tx.usuario.findMany({
          where: { empresaId: id },
          select: { id: true },
        });
        if (usuarios.length > 0) {
          await tx.sessaoAutenticacao.updateMany({
            where: {
              usuarioId: { in: usuarios.map((u) => u.id) },
              revokedAt: null,
            },
            data: { revokedAt: new Date() },
          });
        }
      }

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: id,
          acao: input.statusAtivo ? 'EMPRESA_ATIVADA' : 'EMPRESA_INATIVADA',
          entidade: 'Empresa',
          entidadeId: id,
          detalhe: { statusAtivo: input.statusAtivo },
          ip,
        },
        tx,
      );

      return updated;
    });
  }
}
