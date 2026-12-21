import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Perfil } from '@opme/shared';
import { Request } from 'express';
import { AuthUser } from '../auth/auth.decorators';
import { AppException } from '../common/errors/app.exception';

@Injectable()
export class GestorGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const user = req.user;
    if (!user || user.perfil !== Perfil.ADMIN || !user.isGestor) {
      throw new AppException(
        'FORBIDDEN_GESTOR_REQUIRED',
        'Acesso restrito a gestores administradores.',
        HttpStatus.FORBIDDEN,
      );
    }
    return true;
  }
}
