import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Perfil } from '@opme/shared';
import { Request } from 'express';
import { AppException } from '../common/errors/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from './auth.decorators';

interface JwtPayload {
  sub: string;
  perfil: Perfil;
  empresaId: string | null;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new AppException(
        'UNAUTHORIZED',
        'Token de autenticação ausente ou inválido.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    const token = header.slice(7).trim();
    let payload: JwtPayload;
    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        algorithms: ['HS256'],
      });
    } catch {
      throw new AppException(
        'TOKEN_INVALID',
        'Sessão expirada ou token inválido.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    // Revalidação de ativo do usuário e da empresa a cada request (INV-11, INV-12)
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: payload.sub },
      include: { empresa: true },
    });

    if (!usuario || !usuario.ativo) {
      throw new AppException(
        'ACCESS_UNAVAILABLE',
        'Acesso indisponível.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    if (usuario.empresaId && (!usuario.empresa || !usuario.empresa.statusAtivo)) {
      throw new AppException(
        'ACCESS_UNAVAILABLE',
        'Acesso indisponível.',
        HttpStatus.UNAUTHORIZED,
      );
    }

    req.user = {
      id: usuario.id,
      nome: usuario.nome,
      email: usuario.email,
      perfil: usuario.perfil as Perfil,
      isGestor: Boolean(usuario.isGestor),
      empresaId: usuario.empresaId,
    };

    return true;
  }
}
