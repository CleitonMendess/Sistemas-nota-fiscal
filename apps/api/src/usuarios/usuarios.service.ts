import { HttpStatus, Injectable } from '@nestjs/common';
import { Perfil, Prisma, TipoEmpresa } from '@prisma/client';
import {
  CreateUsuarioInput,
  ListUsuariosQuery,
  UpdateUsuarioStatusInput,
} from '@opme/shared';
import * as bcrypt from 'bcryptjs';
import { AuthUser } from '../auth/auth.decorators';
import { AuditService } from '../common/audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class UsuariosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListUsuariosQuery) {
    const where: Prisma.UsuarioWhereInput = {};
    if (query.perfil) where.perfil = query.perfil;
    if (query.empresaId) where.empresaId = query.empresaId;
    if (query.status === 'ativo') where.ativo = true;
    if (query.status === 'inativo') where.ativo = false;

    const skip = (query.page - 1) * query.limit;
    const [rows, total] = await Promise.all([
      this.prisma.usuario.findMany({
        where,
        orderBy: [{ ativo: 'desc' }, { nome: 'asc' }],
        skip,
        take: query.limit,
        select: {
          id: true,
          nome: true,
          email: true,
          perfil: true,
          isGestor: true,
          ativo: true,
          empresaId: true,
          criadoEm: true,
          empresa: { select: { id: true, razaoSocial: true, statusAtivo: true } },
        },
      }),
      this.prisma.usuario.count({ where }),
    ]);

    return {
      data: rows,
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
    };
  }

  async create(input: CreateUsuarioInput, actor: AuthUser, ip: string) {
    const existing = await this.prisma.usuario.findUnique({
      where: { email: input.email },
    });
    if (existing) {
      throw new AppException('EMAIL_DUPLICADO', 'E-mail já cadastrado.', HttpStatus.CONFLICT);
    }

    if (input.perfil === Perfil.FORNECEDOR) {
      const empresa = await this.prisma.empresa.findUnique({
        where: { id: input.empresaId! },
      });
      if (!empresa || empresa.tipo !== TipoEmpresa.FORNECEDOR) {
        throw new AppException(
          'INVALID_COMPANY',
          'Usuário FORNECEDOR deve ser vinculado a uma empresa do tipo FORNECEDOR.',
          HttpStatus.UNPROCESSABLE_ENTITY,
          [
            {
              field: 'empresaId',
              code: 'INVALID_COMPANY',
              message: 'Selecione uma empresa fornecedora válida.',
            },
          ],
        );
      }

      const activeFornecedorUsers = await this.prisma.usuario.count({
        where: {
          perfil: Perfil.FORNECEDOR,
          empresaId: input.empresaId!,
          ativo: true,
        },
      });
      if (activeFornecedorUsers >= 2) {
        throw new AppException(
          'MAX_USUARIOS_FORNECEDOR',
          'Limite máximo de 2 usuários ativos por CNPJ de fornecedor atingido.',
          HttpStatus.UNPROCESSABLE_ENTITY,
          [
            {
              field: 'empresaId',
              code: 'MAX_USUARIOS_FORNECEDOR',
              message: 'Este CNPJ de fornecedor já possui 2 usuários ativos.',
            },
          ],
        );
      }
    }

    const senhaHash = await bcrypt.hash(input.senha, 10);

    return this.prisma.$transaction(async (tx) => {
      const created = await tx.usuario.create({
        data: {
          nome: input.nome,
          email: input.email,
          senhaHash,
          perfil: input.perfil,
          isGestor: input.perfil === Perfil.ADMIN ? Boolean(input.isGestor) : false,
          empresaId: input.perfil === Perfil.FORNECEDOR ? input.empresaId! : null,
          ativo: true,
        },
        select: {
          id: true,
          nome: true,
          email: true,
          perfil: true,
          isGestor: true,
          ativo: true,
          empresaId: true,
          criadoEm: true,
        },
      });

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: created.empresaId,
          acao: 'USUARIO_CRIADO',
          entidade: 'Usuario',
          entidadeId: created.id,
          detalhe: { perfil: created.perfil },
          ip,
        },
        tx,
      );

      return created;
    });
  }

  async updateStatus(
    id: string,
    input: UpdateUsuarioStatusInput,
    actor: AuthUser,
    ip: string,
  ) {
    const usuario = await this.prisma.usuario.findUnique({ where: { id } });
    if (!usuario) {
      throw new AppException('NOT_FOUND', 'Usuário não encontrado.', HttpStatus.NOT_FOUND);
    }

    if (!input.ativo && usuario.id === actor.id) {
      throw new AppException(
        'CANNOT_INACTIVATE_SELF',
        'Você não pode inativar o seu próprio usuário.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    if (!input.ativo && usuario.perfil === Perfil.ADMIN && usuario.ativo) {
      const activeAdmins = await this.prisma.usuario.count({
        where: { perfil: Perfil.ADMIN, ativo: true },
      });
      if (activeAdmins <= 1) {
        throw new AppException(
          'LAST_ADMIN',
          'Não é possível inativar o último administrador ativo do sistema.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }

    if (input.ativo && !usuario.ativo && usuario.perfil === Perfil.FORNECEDOR && usuario.empresaId) {
      const activeFornecedorUsers = await this.prisma.usuario.count({
        where: {
          perfil: Perfil.FORNECEDOR,
          empresaId: usuario.empresaId,
          ativo: true,
        },
      });
      if (activeFornecedorUsers >= 2) {
        throw new AppException(
          'MAX_USUARIOS_FORNECEDOR',
          'Limite máximo de 2 usuários ativos por CNPJ de fornecedor atingido.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.usuario.update({
        where: { id },
        data: { ativo: input.ativo },
        select: {
          id: true,
          nome: true,
          email: true,
          perfil: true,
          ativo: true,
          empresaId: true,
          criadoEm: true,
        },
      });

      if (!input.ativo) {
        await tx.sessaoAutenticacao.updateMany({
          where: { usuarioId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: usuario.empresaId,
          acao: input.ativo ? 'USUARIO_ATIVADO' : 'USUARIO_INATIVADO',
          entidade: 'Usuario',
          entidadeId: id,
          detalhe: { ativo: input.ativo },
          ip,
        },
        tx,
      );

      return updated;
    });
  }
}
