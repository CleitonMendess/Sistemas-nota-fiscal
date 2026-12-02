import { Controller, Get, HttpCode, HttpStatus, Param, Post, UseGuards } from '@nestjs/common';
import { Perfil } from '@opme/shared';
import { AuthUser, CurrentUser, Roles } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { NotificacoesService } from './notificacoes.service';

@Controller('notificacoes')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Perfil.ADMIN)
export class NotificacoesController {
  constructor(private readonly service: NotificacoesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.service.list(user);
  }

  @Get('nao-lidas')
  naoLidas(@CurrentUser() user: AuthUser) {
    return this.service.naoLidas(user);
  }

  @Post(':id/lida')
  @HttpCode(HttpStatus.OK)
  marcarLida(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.service.marcarLida(id, user);
  }
}