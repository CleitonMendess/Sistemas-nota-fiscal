import { HttpStatus, Injectable } from '@nestjs/common';
import { Perfil, Prisma, TipoEmpresa } from '@prisma/client';
import {
  CreateUsuarioInput,
  DeleteUsuarioInput,
  ListUsuariosQuery,
  UpdateUsuarioInput,
  UpdateUsuarioStatusInput,
} from '@opme/shared';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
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
    const where: Prisma.UsuarioWhereInput = { removidoEm: null };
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

  async update(id: string, input: UpdateUsuarioInput, actor: AuthUser, ip: string) {
    const usuario = await this.prisma.usuario.findUnique({ where: { id } });
    if (!usuario || usuario.removidoEm) {
      throw new AppException('NOT_FOUND', 'Usuário não encontrado.', HttpStatus.NOT_FOUND);
    }

    const nextPerfil = input.perfil ?? usuario.perfil;
    const nextAtivo = input.ativo ?? usuario.ativo;
    const nextIsGestor =
      nextPerfil === Perfil.ADMIN ? (input.isGestor ?? usuario.isGestor) : false;
    const nextEmpresaId =
      nextPerfil === Perfil.FORNECEDOR
        ? input.empresaId !== undefined
          ? input.empresaId
          : usuario.empresaId
        : null;

    if (usuario.id === actor.id && !nextAtivo) {
      throw new AppException(
        'CANNOT_INACTIVATE_SELF',
        'Você não pode inativar o seu próprio usuário.',
        HttpStatus.CONFLICT,
      );
    }

    if (usuario.id === actor.id && (!nextIsGestor || nextPerfil !== Perfil.ADMIN)) {
      throw new AppException(
        'CANNOT_DEMOTE_SELF',
        'Você não pode remover seu próprio acesso de gestor.',
        HttpStatus.CONFLICT,
      );
    }

    if (
      usuario.perfil === Perfil.ADMIN &&
      usuario.isGestor &&
      usuario.ativo &&
      (nextPerfil !== Perfil.ADMIN || !nextIsGestor || !nextAtivo)
    ) {
      const otherGestores = await this.prisma.usuario.count({
        where: {
          id: { not: id },
          perfil: Perfil.ADMIN,
          isGestor: true,
          ativo: true,
          removidoEm: null,
        },
      });
      if (otherGestores === 0) {
        throw new AppException(
          'LAST_GESTOR_PROTECTED',
          'Não é possível remover ou desativar o último administrador gestor ativo.',
          HttpStatus.CONFLICT,
        );
      }
    }

    if (input.email && input.email !== usuario.email) {
      const dup = await this.prisma.usuario.findUnique({ where: { email: input.email } });
      if (dup) {
        throw new AppException('EMAIL_DUPLICADO', 'E-mail já cadastrado.', HttpStatus.CONFLICT);
      }
    }

    if (nextPerfil === Perfil.FORNECEDOR) {
      if (!nextEmpresaId) {
        throw new AppException(
          'INVALID_COMPANY',
          'Usuário FORNECEDOR deve estar vinculado a uma empresa fornecedora.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const empresa = await this.prisma.empresa.findUnique({ where: { id: nextEmpresaId } });
      if (!empresa || empresa.tipo !== TipoEmpresa.FORNECEDOR) {
        throw new AppException(
          'INVALID_COMPANY',
          'Empresa fornecedora inválida.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
    }

    const senhaHash = input.novaSenha ? await bcrypt.hash(input.novaSenha, 12) : undefined;
    const mustRevokeSessions = Boolean(
      input.novaSenha ||
        nextPerfil !== usuario.perfil ||
        nextEmpresaId !== usuario.empresaId ||
        !nextAtivo,
    );

    const camposEditados: string[] = [];
    if (input.nome !== undefined && input.nome !== usuario.nome) camposEditados.push('nome');
    if (input.email !== undefined && input.email !== usuario.email) camposEditados.push('email');
    if (nextPerfil !== usuario.perfil) camposEditados.push('perfil');
    if (nextIsGestor !== usuario.isGestor) camposEditados.push('isGestor');
    if (nextAtivo !== usuario.ativo) camposEditados.push('ativo');
    if (nextEmpresaId !== usuario.empresaId) camposEditados.push('empresaId');
    if (input.novaSenha) camposEditados.push('senha');

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.usuario.update({
        where: { id },
        data: {
          ...(input.nome !== undefined ? { nome: input.nome } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          perfil: nextPerfil,
          isGestor: nextIsGestor,
          ativo: nextAtivo,
          empresaId: nextEmpresaId,
          ...(senhaHash ? { senhaHash } : {}),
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

      if (mustRevokeSessions) {
        await tx.sessaoAutenticacao.updateMany({
          where: { usuarioId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: updated.empresaId,
          acao: 'USUARIO_EDITADO',
          entidade: 'Usuario',
          entidadeId: id,
          detalhe: {
            camposEditados,
            ...(input.novaSenha ? { senhaRedefinida: true } : {}),
          },
          ip,
        },
        tx,
      );

      return updated;
    });
  }

  async remove(id: string, input: DeleteUsuarioInput, actor: AuthUser, ip: string) {
    if (id === actor.id) {
      throw new AppException(
        'SELF_DELETE_FORBIDDEN',
        'Você não pode apagar a própria conta.',
        HttpStatus.CONFLICT,
      );
    }

    const dbAdmin = await this.prisma.usuario.findUnique({
      where: { id: actor.id },
      select: { senhaHash: true },
    });
    if (!dbAdmin || !(await bcrypt.compare(input.senhaAtualAdmin, dbAdmin.senhaHash))) {
      throw new AppException(
        'INVALID_ADMIN_PASSWORD',
        'Senha atual do administrador incorreta.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const usuario = await this.prisma.usuario.findUnique({ where: { id } });
    if (!usuario || usuario.removidoEm) {
      throw new AppException('NOT_FOUND', 'Usuário não encontrado.', HttpStatus.NOT_FOUND);
    }

    if (usuario.perfil === Perfil.ADMIN && usuario.isGestor && usuario.ativo) {
      const otherGestores = await this.prisma.usuario.count({
        where: {
          id: { not: id },
          perfil: Perfil.ADMIN,
          isGestor: true,
          ativo: true,
          removidoEm: null,
        },
      });
      if (otherGestores === 0) {
        throw new AppException(
          'LAST_GESTOR_PROTECTED',
          'Não é possível remover o último administrador gestor ativo.',
          HttpStatus.CONFLICT,
        );
      }
    }

    const [audCount, confCount, exclCount, obsCount] = await Promise.all([
      this.prisma.auditoria.count({ where: { usuarioId: id } }),
      this.prisma.notaFiscal.count({ where: { conferidoPorId: id } }),
      this.prisma.notaFiscal.count({ where: { excluidaPorId: id } }),
      this.prisma.notaObservacao.count({ where: { autorId: id } }),
    ]);

    const hasHistory = audCount + confCount + exclCount + obsCount > 0;

    return this.prisma.$transaction(async (tx) => {
      await tx.sessaoAutenticacao.deleteMany({ where: { usuarioId: id } });
      await tx.notificacao.deleteMany({ where: { destinatarioId: id } });

      if (!hasHistory) {
        await tx.usuario.delete({ where: { id } });
        await this.audit.log(
          {
            usuarioId: actor.id,
            empresaId: usuario.empresaId,
            acao: 'USUARIO_EXCLUIDO',
            entidade: 'Usuario',
            entidadeId: id,
            detalhe: { modo: 'HARD_DELETED', motivo: input.motivo, targetPerfil: usuario.perfil },
            ip,
          },
          tx,
        );
        return { modo: 'HARD_DELETED' as const, usuarioId: id };
      }

      const anonEmail = `removed+${id}@anon.opme.local`;
      const unusableHash = `!${randomBytes(32).toString('hex')}`;
      await tx.usuario.update({
        where: { id },
        data: {
          nome: 'Usuário Removido',
          email: anonEmail,
          senhaHash: unusableHash,
          ativo: false,
          isGestor: false,
          removidoEm: new Date(),
          preferenciasUi: Prisma.JsonNull,
        },
      });
      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: usuario.empresaId,
          acao: 'USUARIO_EXCLUIDO',
          entidade: 'Usuario',
          entidadeId: id,
          detalhe: { modo: 'ANONYMIZED_LGPD', motivo: input.motivo, targetPerfil: usuario.perfil },
          ip,
        },
        tx,
      );
      return { modo: 'ANONYMIZED_LGPD' as const, usuarioId: id };
    });
  }
}
