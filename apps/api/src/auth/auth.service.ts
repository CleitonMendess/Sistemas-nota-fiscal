import { HttpStatus, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { LoginInput, Perfil } from '@opme/shared';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'crypto';
import { AuditService } from '../common/audit/audit.service';
import { AppException } from '../common/errors/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { LoginRateLimiter } from './login-rate-limiter.service';

const ACCESS_EXPIRES_SEC = 15 * 60; // 15 minutos (INV-30)
const ABSOLUTE_SESSION_MS = 8 * 60 * 60 * 1000; // 8 horas absolutas (INV-30)

export interface AuthResult {
  token: string;
  expiresIn: number;
  refreshToken: string;
  refreshMaxAgeMs: number;
  usuario: {
    id: string;
    nome: string;
    email: string;
    perfil: Perfil;
    isGestor: boolean;
    empresaId: string | null;
    empresaNome: string | null;
    preferenciasUi: Record<string, unknown> | null;
  };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly audit: AuditService,
    private readonly rateLimiter: LoginRateLimiter,
  ) {}

  private hashRefreshToken(raw: string): string {
    return createHash('sha256').update(raw).digest('hex');
  }

  private async signAccessToken(usuario: {
    id: string;
    perfil: string;
    empresaId: string | null;
  }): Promise<string> {
    return this.jwtService.signAsync(
      {
        sub: usuario.id,
        perfil: usuario.perfil,
        empresaId: usuario.empresaId,
      },
      {
        algorithm: 'HS256',
        expiresIn: ACCESS_EXPIRES_SEC,
      },
    );
  }

  async login(
    input: LoginInput,
    ip: string,
  ): Promise<{ result?: AuthResult; retryAfterSec?: number }> {
    const rateKey = `${ip}:${input.email}`;
    const check = this.rateLimiter.check(rateKey);
    if (!check.allowed) {
      return { retryAfterSec: check.retryAfterSec };
    }

    const usuario = await this.prisma.usuario.findUnique({
      where: { email: input.email },
      include: { empresa: true },
    });

    if (!usuario) {
      this.rateLimiter.recordFailure(rateKey);
      throw new AppException(
        'INVALID_CREDENTIALS',
        'Credenciais inválidas.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const passwordOk = await bcrypt.compare(input.senha, usuario.senhaHash);
    if (!passwordOk) {
      this.rateLimiter.recordFailure(rateKey);
      throw new AppException(
        'INVALID_CREDENTIALS',
        'Credenciais inválidas.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (!usuario.ativo || (usuario.empresaId && (!usuario.empresa || !usuario.empresa.statusAtivo))) {
      throw new AppException(
        'ACCESS_UNAVAILABLE',
        'Acesso indisponível.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    this.rateLimiter.reset(rateKey);

    const familyId = randomUUID();
    const rawRefresh = randomBytes(32).toString('hex');
    const now = Date.now();
    const absoluteExpiresAt = new Date(now + ABSOLUTE_SESSION_MS);

    const sessao = await this.prisma.$transaction(async (tx) => {
      const created = await tx.sessaoAutenticacao.create({
        data: {
          usuarioId: usuario.id,
          familyId,
          tokenHash: this.hashRefreshToken(rawRefresh),
          expiresAt: absoluteExpiresAt,
          absoluteExpiresAt,
        },
      });
      await this.audit.log(
        {
          usuarioId: usuario.id,
          empresaId: usuario.empresaId,
          acao: 'LOGIN',
          entidade: 'SessaoAutenticacao',
          entidadeId: created.id,
          detalhe: { perfil: usuario.perfil },
          ip,
        },
        tx,
      );
      return created;
    });

    const token = await this.signAccessToken(usuario);

    return {
      result: {
        token,
        expiresIn: ACCESS_EXPIRES_SEC,
        refreshToken: rawRefresh,
        refreshMaxAgeMs: sessao.absoluteExpiresAt.getTime() - now,
        usuario: {
          id: usuario.id,
          nome: usuario.nome,
          email: usuario.email,
          perfil: usuario.perfil as Perfil,
          isGestor: Boolean(usuario.isGestor),
          empresaId: usuario.empresaId,
          empresaNome: usuario.empresa?.razaoSocial ?? null,
          preferenciasUi: (usuario.preferenciasUi as Record<string, unknown> | null) ?? null,
        },
      },
    };
  }

  async refresh(rawRefresh: string | undefined, ip: string): Promise<AuthResult> {
    if (!rawRefresh) {
      throw new AppException(
        'REFRESH_MISSING',
        'Sessão expirada. Faça login novamente.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const tokenHash = this.hashRefreshToken(rawRefresh);
    const sessao = await this.prisma.sessaoAutenticacao.findUnique({
      where: { tokenHash },
      include: { usuario: { include: { empresa: true } } },
    });

    if (!sessao) {
      throw new AppException(
        'REFRESH_INVALID',
        'Sessão inválida. Faça login novamente.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const now = new Date();

    // Detecção de reuso de refresh token revogado: revoga família inteira (INV-30)
    if (sessao.revokedAt) {
      await this.prisma.sessaoAutenticacao.updateMany({
        where: { familyId: sessao.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new AppException(
        'REFRESH_REUSE_DETECTED',
        'Sessão revogada por segurança. Faça login novamente.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (sessao.absoluteExpiresAt <= now || sessao.expiresAt <= now) {
      await this.prisma.sessaoAutenticacao.update({
        where: { id: sessao.id },
        data: { revokedAt: now },
      });
      throw new AppException(
        'SESSION_EXPIRED',
        'Sessão expirada. Faça login novamente.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const { usuario } = sessao;
    if (!usuario.ativo || (usuario.empresaId && (!usuario.empresa || !usuario.empresa.statusAtivo))) {
      await this.prisma.sessaoAutenticacao.updateMany({
        where: { familyId: sessao.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      throw new AppException(
        'ACCESS_UNAVAILABLE',
        'Acesso indisponível.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const newRawRefresh = randomBytes(32).toString('hex');
    const newHash = this.hashRefreshToken(newRawRefresh);

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.sessaoAutenticacao.updateMany({
        where: { id: sessao.id, revokedAt: null },
        data: { revokedAt: now },
      });
      if (updated.count === 0) {
        // Corrida no refresh: revoga a família
        await tx.sessaoAutenticacao.updateMany({
          where: { familyId: sessao.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        throw new AppException(
          'REFRESH_REUSE_DETECTED',
          'Sessão revogada por segurança. Faça login novamente.',
          HttpStatus.UNAUTHORIZED,
        );
      }

      const next = await tx.sessaoAutenticacao.create({
        data: {
          usuarioId: usuario.id,
          familyId: sessao.familyId,
          tokenHash: newHash,
          expiresAt: sessao.absoluteExpiresAt,
          absoluteExpiresAt: sessao.absoluteExpiresAt,
        },
      });

      await this.audit.log(
        {
          usuarioId: usuario.id,
          empresaId: usuario.empresaId,
          acao: 'REFRESH',
          entidade: 'SessaoAutenticacao',
          entidadeId: next.id,
          detalhe: {},
          ip,
        },
        tx,
      );
    });

    const token = await this.signAccessToken(usuario);

    return {
      token,
      expiresIn: ACCESS_EXPIRES_SEC,
      refreshToken: newRawRefresh,
      refreshMaxAgeMs: Math.max(0, sessao.absoluteExpiresAt.getTime() - Date.now()),
      usuario: {
        id: usuario.id,
        nome: usuario.nome,
        email: usuario.email,
        perfil: usuario.perfil as Perfil,
        isGestor: Boolean(usuario.isGestor),
        empresaId: usuario.empresaId,
        empresaNome: usuario.empresa?.razaoSocial ?? null,
        preferenciasUi: (usuario.preferenciasUi as Record<string, unknown> | null) ?? null,
      },
    };
  }

  async logout(rawRefresh: string | undefined, ip: string): Promise<void> {
    if (!rawRefresh) return;
    const tokenHash = this.hashRefreshToken(rawRefresh);
    const sessao = await this.prisma.sessaoAutenticacao.findUnique({
      where: { tokenHash },
      include: { usuario: true },
    });
    if (!sessao) return;

    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.sessaoAutenticacao.updateMany({
        where: { familyId: sessao.familyId, revokedAt: null },
        data: { revokedAt: now },
      });
      await this.audit.log(
        {
          usuarioId: sessao.usuarioId,
          empresaId: sessao.usuario.empresaId,
          acao: 'LOGOUT',
          entidade: 'SessaoAutenticacao',
          entidadeId: sessao.id,
          detalhe: {},
          ip,
        },
        tx,
      );
    });
  }
}
