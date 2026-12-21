import {
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Perfil } from '@prisma/client';
import {
  AdminAuditoriaQuery,
  AdminCleanupInput,
  AdminDeployNonSensitiveInput,
  AdminImpersonateInput,
  AdminLogsQuery,
  AdminRestartInput,
} from '@opme/shared';
import * as bcrypt from 'bcryptjs';
import * as fs from 'fs/promises';
import * as path from 'path';
import { AuthUser } from '../auth/auth.decorators';
import { AuditService } from '../common/audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { OpsLogBufferService } from './ops-log-buffer.service';

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const head = local.slice(0, 1);
  return `${head}***@${domain}`;
}

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);
  private readonly cleanupRate = new Map<string, number[]>();
  private readonly deployRate = new Map<string, number[]>();
  private readonly uploadsDir: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly jwtService: JwtService,
    private readonly opsLogs: OpsLogBufferService,
  ) {
    this.uploadsDir = process.env.UPLOADS_DIR || path.resolve(process.cwd(), 'uploads', 'notas');
  }

  private assertRateLimit(
    bucket: Map<string, number[]>,
    key: string,
    maxCalls: number,
    windowMs: number,
    message: string,
  ) {
    const now = Date.now();
    const recent = (bucket.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxCalls) {
      throw new AppException('TOO_MANY_REQUESTS', message, HttpStatus.TOO_MANY_REQUESTS);
    }
    recent.push(now);
    bucket.set(key, recent);
  }

  private async verifyAdminPassword(actor: AuthUser, senhaAtualAdmin: string) {
    const dbAdmin = await this.prisma.usuario.findUnique({
      where: { id: actor.id },
      select: { id: true, senhaHash: true, ativo: true, perfil: true, isGestor: true },
    });
    if (!dbAdmin || !dbAdmin.ativo || dbAdmin.perfil !== Perfil.ADMIN || !dbAdmin.isGestor) {
      throw new AppException(
        'FORBIDDEN_GESTOR_REQUIRED',
        'Acesso restrito a gestores administradores.',
        HttpStatus.FORBIDDEN,
      );
    }
    const ok = await bcrypt.compare(senhaAtualAdmin, dbAdmin.senhaHash);
    if (!ok) {
      this.opsLogs.record('WARN', 'AdminAuth', `Falha de reautenticação step-up (actor=${actor.id})`);
      throw new AppException(
        'INVALID_ADMIN_PASSWORD',
        'Senha atual do administrador incorreta.',
        HttpStatus.UNAUTHORIZED,
      );
    }
  }

  async getAuditoria(query: AdminAuditoriaQuery) {
    const where: Record<string, unknown> = {};
    if (query.usuarioId) where.usuarioId = query.usuarioId;
    if (query.empresaId) where.empresaId = query.empresaId;
    if (query.acao) where.acao = { contains: query.acao, mode: 'insensitive' };
    if (query.entidade) where.entidade = query.entidade;
    if (query.dataInicio || query.dataFim) {
      const range: Record<string, Date> = {};
      if (query.dataInicio) range.gte = new Date(`${query.dataInicio}T00:00:00.000Z`);
      if (query.dataFim) range.lte = new Date(`${query.dataFim}T23:59:59.999Z`);
      where.criadoEm = range;
    }

    const skip = (query.page - 1) * query.limit;
    const [rows, total, grouped] = await Promise.all([
      this.prisma.auditoria.findMany({
        where,
        orderBy: { criadoEm: 'desc' },
        skip,
        take: query.limit,
        select: {
          id: true,
          acao: true,
          entidade: true,
          entidadeId: true,
          detalhe: true,
          ipHash: true,
          criadoEm: true,
          usuario: { select: { id: true, nome: true, email: true, perfil: true } },
          empresa: { select: { id: true, razaoSocial: true } },
        },
      }),
      this.prisma.auditoria.count({ where }),
      this.prisma.auditoria.groupBy({
        by: ['usuarioId'],
        where,
        _count: { _all: true },
        orderBy: { _count: { usuarioId: 'desc' } },
        take: 20,
      }),
    ]);

    const userIds = grouped.map((g) => g.usuarioId);
    const usuariosInfo = userIds.length
      ? await this.prisma.usuario.findMany({
          where: { id: { in: userIds } },
          select: { id: true, nome: true, perfil: true },
        })
      : [];
    const userMap = new Map(usuariosInfo.map((u) => [u.id, u]));

    return {
      data: rows.map((r) => ({
        id: r.id,
        acao: r.acao,
        entidade: r.entidade,
        entidadeId: r.entidadeId,
        detalhe: r.detalhe,
        ipHashCurto: r.ipHash.slice(0, 12),
        criadoEm: r.criadoEm.toISOString(),
        usuario: {
          id: r.usuario.id,
          nome: r.usuario.nome,
          emailMascarado: maskEmail(r.usuario.email),
          perfil: r.usuario.perfil,
        },
        empresa: r.empresa,
      })),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / query.limit)),
      },
      resumoPorUsuario: grouped.map((g) => {
        const u = userMap.get(g.usuarioId);
        return {
          usuarioId: g.usuarioId,
          nome: u?.nome ?? 'Usuário',
          perfil: u?.perfil ?? 'FORNECEDOR',
          totalAcoes: g._count._all,
        };
      }),
    };
  }

  getLogs(query: AdminLogsQuery) {
    return {
      summary: this.opsLogs.getSummary(),
      data: this.opsLogs.list({
        level: query.level,
        source: query.source,
        search: query.search,
        limit: query.limit,
      }),
    };
  }

  private async getUploadsStats(): Promise<{ arquivos: number; totalBytes: number }> {
    try {
      const entries = await fs.readdir(this.uploadsDir, { withFileTypes: true });
      let arquivos = 0;
      let totalBytes = 0;
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const stat = await fs.stat(path.join(this.uploadsDir, entry.name)).catch(() => null);
        if (stat) {
          arquivos += 1;
          totalBytes += stat.size;
        }
      }
      return { arquivos, totalBytes };
    } catch {
      return { arquivos: 0, totalBytes: 0 };
    }
  }

  async getDbOverview() {
    const now = new Date();
    const [
      sizeRows,
      uploads,
      empresas,
      usuariosAtivos,
      usuariosInativosOuRemovidos,
      notasAtivas,
      notasExcluidasSoft,
      notaObservacoes,
      notificacoesNaoLidas,
      notificacoesLidas,
      auditoria,
      sessoesAtivas,
      sessoesExpiradasOuRevogadas,
      idempotenciaExpirados,
    ] = await Promise.all([
      this.prisma
        .$queryRaw<Array<{ size_bytes: bigint }>>`SELECT pg_database_size(current_database())::bigint AS size_bytes`
        .catch(() => [{ size_bytes: BigInt(0) }]),
      this.getUploadsStats(),
      this.prisma.empresa.count(),
      this.prisma.usuario.count({ where: { ativo: true, removidoEm: null } }),
      this.prisma.usuario.count({ where: { OR: [{ ativo: false }, { removidoEm: { not: null } }] } }),
      this.prisma.notaFiscal.count({ where: { excluidaEm: null } }),
      this.prisma.notaFiscal.count({ where: { excluidaEm: { not: null } } }),
      this.prisma.notaObservacao.count(),
      this.prisma.notificacao.count({ where: { lidaEm: null } }),
      this.prisma.notificacao.count({ where: { lidaEm: { not: null } } }),
      this.prisma.auditoria.count(),
      this.prisma.sessaoAutenticacao.count({
        where: { revokedAt: null, expiresAt: { gt: now } },
      }),
      this.prisma.sessaoAutenticacao.count({
        where: { OR: [{ revokedAt: { not: null } }, { expiresAt: { lte: now } }] },
      }),
      this.prisma.idempotenciaRegistro.count({
        where: { expiresAt: { lte: now } },
      }),
    ]);

    return {
      databaseSizeBytes: Number(sizeRows[0]?.size_bytes ?? BigInt(0)),
      uploads,
      tabelas: {
        empresas,
        usuariosAtivos,
        usuariosInativosOuRemovidos,
        notasAtivas,
        notasExcluidasSoft,
        notaObservacoes,
        notificacoesNaoLidas,
        notificacoesLidas,
        auditoria,
        sessoesAtivas,
        sessoesExpiradasOuRevogadas,
        idempotenciaExpirados,
      },
    };
  }

  async cleanupDb(input: AdminCleanupInput, actor: AuthUser, ip: string) {
    this.assertRateLimit(
      this.cleanupRate,
      actor.id,
      3,
      5 * 60_000,
      'Muitas limpezas em sequência. Aguarde alguns minutos.',
    );

    const expectedPhrase =
      input.operacao === 'RESET_OPERATIONAL_NOTAS'
        ? 'LIMPAR TODAS AS NOTAS'
        : 'CONFIRMAR LIMPEZA';
    if (input.fraseConfirmacao !== expectedPhrase) {
      throw new AppException(
        'CONFIRMATION_MISMATCH',
        `Digite exatamente "${expectedPhrase}" para confirmar.`,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    await this.verifyAdminPassword(actor, input.senhaAtualAdmin);

    const now = new Date();
    const pdfKeysToDelete: string[] = [];
    const removidos: Record<string, number> = {};

    await this.prisma.$transaction(async (tx) => {
      if (input.operacao === 'EXPIRED_SESSIONS_AND_IDEMPOTENCY') {
        const sess = await tx.sessaoAutenticacao.deleteMany({
          where: { OR: [{ revokedAt: { not: null } }, { expiresAt: { lte: now } }] },
        });
        const idem = await tx.idempotenciaRegistro.deleteMany({
          where: { expiresAt: { lte: now } },
        });
        removidos.sessoes = sess.count;
        removidos.idempotencia = idem.count;
      } else if (input.operacao === 'READ_NOTIFICATIONS_30D') {
        const cutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        const notifs = await tx.notificacao.deleteMany({
          where: { lidaEm: { not: null, lt: cutoff } },
        });
        removidos.notificacoes = notifs.count;
      } else if (input.operacao === 'PURGE_SOFT_DELETED_NOTAS') {
        const targets = await tx.notaFiscal.findMany({
          where: { excluidaEm: { not: null } },
          select: { id: true, pdfStorageKey: true },
        });
        for (const t of targets) {
          if (t.pdfStorageKey) pdfKeysToDelete.push(t.pdfStorageKey);
        }
        const del = await tx.notaFiscal.deleteMany({
          where: { excluidaEm: { not: null } },
        });
        removidos.notas = del.count;
      } else if (input.operacao === 'RESET_OPERATIONAL_NOTAS') {
        const targets = await tx.notaFiscal.findMany({
          select: { pdfStorageKey: true },
        });
        for (const t of targets) {
          if (t.pdfStorageKey) pdfKeysToDelete.push(t.pdfStorageKey);
        }
        const obs = await tx.notaObservacao.deleteMany({});
        const notifs = await tx.notificacao.deleteMany({});
        const notas = await tx.notaFiscal.deleteMany({});
        removidos.observacoes = obs.count;
        removidos.notificacoes = notifs.count;
        removidos.notas = notas.count;
      }

      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: null,
          acao: 'ADMIN_DB_CLEANUP',
          entidade: 'Sistema',
          entidadeId: actor.id,
          detalhe: { operacao: input.operacao, removidos },
          ip,
        },
        tx,
      );
    });

    // Remoção física dos PDFs ocorre somente após COMMIT bem-sucedido (EC-02)
    let arquivosPdfRemovidos = 0;
    for (const rawKey of pdfKeysToDelete) {
      const safeName = path.basename(rawKey);
      if (!safeName) continue;
      try {
        await fs.unlink(path.join(this.uploadsDir, safeName));
        arquivosPdfRemovidos += 1;
      } catch {
        // ignora ENOENT
      }
    }
    if (pdfKeysToDelete.length > 0) {
      removidos.arquivosPdf = arquivosPdfRemovidos;
    }

    this.opsLogs.record('INFO', 'AdminCleanup', `Limpeza ${input.operacao} executada`);
    return {
      operacao: input.operacao,
      removidos,
      executadoEm: now.toISOString(),
    };
  }

  async getUsuariosPresenca() {
    const now = new Date();
    const fiveMinAgo = new Date(now.getTime() - 5 * 60_000);
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60_000);

    const [usuarios, sessoesCount] = await Promise.all([
      this.prisma.usuario.findMany({
        where: { removidoEm: null },
        orderBy: [{ ultimoAcessoEm: { sort: 'desc', nulls: 'last' } }, { nome: 'asc' }],
        select: {
          id: true,
          nome: true,
          email: true,
          perfil: true,
          isGestor: true,
          ativo: true,
          empresaId: true,
          ultimoAcessoEm: true,
          criadoEm: true,
          empresa: { select: { id: true, razaoSocial: true } },
        },
      }),
      this.prisma.sessaoAutenticacao.groupBy({
        by: ['usuarioId'],
        where: { revokedAt: null, expiresAt: { gt: now } },
        _count: { _all: true },
      }),
    ]);

    const sessoesMap = new Map(sessoesCount.map((s) => [s.usuarioId, s._count._all]));

    let onlineAgora = 0;
    let ativosTotal = 0;
    let inativosTotal = 0;
    let sessoesAbertasTotal = 0;

    const data = usuarios.map((u) => {
      const sessoesAtivasCount = sessoesMap.get(u.id) ?? 0;
      sessoesAbertasTotal += sessoesAtivasCount;
      if (u.ativo) ativosTotal += 1;
      else inativosTotal += 1;

      let statusPresenca: 'ONLINE' | 'RECENTE_24H' | 'OFFLINE' = 'OFFLINE';
      if (u.ativo && u.ultimoAcessoEm) {
        if (u.ultimoAcessoEm >= fiveMinAgo) {
          statusPresenca = 'ONLINE';
          onlineAgora += 1;
        } else if (u.ultimoAcessoEm >= dayAgo) {
          statusPresenca = 'RECENTE_24H';
        }
      }

      return {
        id: u.id,
        nome: u.nome,
        email: u.email,
        perfil: u.perfil,
        isGestor: u.isGestor,
        ativo: u.ativo,
        empresaId: u.empresaId,
        empresaNome: u.empresa?.razaoSocial ?? null,
        ultimoAcessoEm: u.ultimoAcessoEm ? u.ultimoAcessoEm.toISOString() : null,
        criadoEm: u.criadoEm.toISOString(),
        sessoesAtivasCount,
        statusPresenca,
      };
    });

    return {
      resumo: {
        onlineAgora,
        ativosTotal,
        inativosTotal,
        sessoesAbertasTotal,
      },
      data,
    };
  }

  async revogarSessoesUsuario(usuarioId: string, actor: AuthUser, ip: string, motivo?: string) {
    if (usuarioId === actor.id) {
      throw new AppException(
        'SELF_REVOKE_FORBIDDEN',
        'Você não pode encerrar sua própria sessão por esta ação.',
        HttpStatus.CONFLICT,
      );
    }

    const alvo = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
      select: { id: true, empresaId: true, perfil: true },
    });
    if (!alvo) {
      throw new AppException('NOT_FOUND', 'Usuário não encontrado.', HttpStatus.NOT_FOUND);
    }

    const revogadas = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.sessaoAutenticacao.updateMany({
        where: { usuarioId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.log(
        {
          usuarioId: actor.id,
          empresaId: alvo.empresaId,
          acao: 'ADMIN_SESSOES_REVOGADAS',
          entidade: 'Usuario',
          entidadeId: usuarioId,
          detalhe: {
            sessoesRevogadas: updated.count,
            targetPerfil: alvo.perfil,
            ...(motivo ? { motivo } : {}),
          },
          ip,
        },
        tx,
      );
      return updated.count;
    });

    this.opsLogs.record('INFO', 'AdminSessions', `Sessões revogadas (${revogadas}) para usuario=${usuarioId}`);
    return { usuarioId, sessoesRevogadas: revogadas };
  }

  async impersonateFornecedor(
    usuarioId: string,
    input: AdminImpersonateInput,
    actor: AuthUser,
    ip: string,
  ) {
    await this.verifyAdminPassword(actor, input.senhaAtualAdmin);

    const target = await this.prisma.usuario.findUnique({
      where: { id: usuarioId },
      include: { empresa: { select: { id: true, razaoSocial: true, statusAtivo: true } } },
    });
    if (!target || !target.ativo || target.removidoEm) {
      throw new AppException('NOT_FOUND', 'Conta de fornecedor não encontrada ou inativa.', HttpStatus.NOT_FOUND);
    }
    if (target.perfil !== Perfil.FORNECEDOR) {
      throw new AppException(
        'IMPERSONATE_ADMIN_FORBIDDEN',
        'Visualização assistida permitida apenas para contas de fornecedor.',
        HttpStatus.FORBIDDEN,
      );
    }
    if (!target.empresa || !target.empresa.statusAtivo) {
      throw new AppException(
        'COMPANY_INACTIVE',
        'A empresa fornecedora está inativa.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const expiresIn = 900; // 15 min
    const token = await this.jwtService.signAsync(
      {
        sub: target.id,
        perfil: target.perfil,
        empresaId: target.empresaId,
        impersonatedBy: actor.id,
      },
      { expiresIn, algorithm: 'HS256' },
    );

    await this.audit.log({
      usuarioId: actor.id,
      empresaId: target.empresaId,
      acao: 'ADMIN_IMPERSONATION_STARTED',
      entidade: 'Usuario',
      entidadeId: target.id,
      detalhe: { motivo: input.motivo, targetPerfil: target.perfil },
      ip,
    });

    this.opsLogs.record('WARN', 'AdminImpersonate', `Admin ${actor.id} iniciou visualização como fornecedor ${target.id}`);

    return {
      token,
      expiresIn,
      impersonatedBy: actor.id,
      usuario: {
        id: target.id,
        nome: target.nome,
        email: target.email,
        perfil: target.perfil,
        isGestor: false,
        empresaId: target.empresaId,
        empresaNome: target.empresa.razaoSocial,
        preferenciasUi: target.preferenciasUi ?? null,
      },
    };
  }

  async restartApp(input: AdminRestartInput, actor: AuthUser, ip: string) {
    await this.verifyAdminPassword(actor, input.senhaAtualAdmin);

    await this.audit.log({
      usuarioId: actor.id,
      empresaId: null,
      acao: 'SISTEMA_REINICIO_SOLICITADO',
      entidade: 'Sistema',
      entidadeId: actor.id,
      detalhe: { modo: input.modo },
      ip,
    });

    this.opsLogs.record('WARN', 'AdminOps', `Operação ${input.modo} solicitada por ${actor.id}`);

    const willRestart = input.modo === 'GRACEFUL_RESTART' && process.env.NODE_ENV === 'production';
    if (willRestart) {
      setTimeout(() => {
        this.logger.warn('Reinício gracioso solicitado via painel admin (SIGTERM).');
        process.kill(process.pid, 'SIGTERM');
      }, 750);
    }

    return {
      modo: input.modo,
      reinicioAgendado: willRestart,
      mensagem: willRestart
        ? 'Reinício gracioso agendado. A API voltará em poucos segundos.'
        : 'Caches operacionais limpos com sucesso.',
    };
  }

  async deployNonSensitive(input: AdminDeployNonSensitiveInput, actor: AuthUser, ip: string) {
    this.assertRateLimit(
      this.deployRate,
      actor.id,
      1,
      3 * 60_000,
      'Um deploy rápido já foi solicitado recentemente. Aguarde 3 minutos.',
    );

    await this.verifyAdminPassword(actor, input.senhaAtualAdmin);

    const ghToken = process.env.GITHUB_DEPLOY_DISPATCH_TOKEN;
    const ghRepo = process.env.GITHUB_DEPLOY_REPO || 'CleitonMendess/Sistemas-nota-fiscal';
    if (!ghToken) {
      throw new AppException(
        'DEPLOY_DISPATCH_NOT_CONFIGURED',
        'Deploy remoto não está configurado neste ambiente.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }

    const res = await fetch(
      `https://api.github.com/repos/${ghRepo}/actions/workflows/deploy.yml/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${ghToken}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({
          ref: 'main',
          inputs: { mode: 'fast-non-sensitive' },
        }),
      },
    );

    if (!res.ok) {
      this.opsLogs.record('ERROR', 'AdminDeploy', `GitHub dispatch falhou (${res.status})`);
      throw new AppException(
        'DEPLOY_DISPATCH_FAILED',
        'Não foi possível iniciar o deploy rápido no repositório.',
        HttpStatus.BAD_GATEWAY,
      );
    }

    await this.audit.log({
      usuarioId: actor.id,
      empresaId: null,
      acao: 'SISTEMA_DEPLOY_RAPIDO_SOLICITADO',
      entidade: 'Sistema',
      entidadeId: actor.id,
      detalhe: { motivo: input.motivo, modo: 'fast-non-sensitive' },
      ip,
    });

    this.opsLogs.record('INFO', 'AdminDeploy', `Deploy rápido não sensível disparado por ${actor.id}`);
    return {
      disparado: true,
      modo: 'fast-non-sensitive',
      mensagem: 'Deploy rápido solicitado. O workflow verificará se há apenas mudanças não sensíveis.',
    };
  }
}
