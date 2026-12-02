import { CanActivate, ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Perfil } from '@opme/shared';
import { AppException } from '../common/errors/app.exception';
import { AuthUser, ROLES_KEY } from './auth.decorators';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Perfil[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<{ user?: AuthUser }>();
    if (!req.user || !requiredRoles.includes(req.user.perfil)) {
      throw new AppException(
        'FORBIDDEN',
        'Você não possui permissão para executar esta ação.',
        HttpStatus.FORBIDDEN,
      );
    }
    return true;
  }
}
