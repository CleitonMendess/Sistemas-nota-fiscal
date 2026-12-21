import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  adminAuditoriaQuerySchema,
  AdminAuditoriaQuery,
  AdminCleanupInput,
  adminCleanupSchema,
  AdminDeployNonSensitiveInput,
  adminDeployNonSensitiveSchema,
  AdminImpersonateInput,
  adminImpersonateSchema,
  AdminLogsQuery,
  adminLogsQuerySchema,
  AdminRestartInput,
  adminRestartSchema,
  AdminRevogarSessoesInput,
  adminRevogarSessoesSchema,
  Perfil,
} from '@opme/shared';
import { Request } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { getClientIp } from '../common/http/request-context';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AdminService } from './admin.service';
import { GestorGuard } from './gestor.guard';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard, GestorGuard)
@Roles(Perfil.ADMIN)
export class AdminController {
  constructor(private readonly service: AdminService) {}

  @Get('auditoria')
  getAuditoria(@Query(new ZodValidationPipe(adminAuditoriaQuerySchema)) query: AdminAuditoriaQuery) {
    return this.service.getAuditoria(query);
  }

  @Get('logs')
  getLogs(@Query(new ZodValidationPipe(adminLogsQuerySchema)) query: AdminLogsQuery) {
    return this.service.getLogs(query);
  }

  @Get('db/overview')
  getDbOverview() {
    return this.service.getDbOverview();
  }

  @Post('db/cleanup')
  @HttpCode(HttpStatus.OK)
  cleanupDb(
    @Body(new ZodValidationPipe(adminCleanupSchema)) body: AdminCleanupInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.cleanupDb(body, user, getClientIp(req));
  }

  @Get('usuarios/presenca')
  getUsuariosPresenca() {
    return this.service.getUsuariosPresenca();
  }

  @Post('sessoes/revogar/:usuarioId')
  @HttpCode(HttpStatus.OK)
  revogarSessoes(
    @Param('usuarioId') usuarioId: string,
    @Body(new ZodValidationPipe(adminRevogarSessoesSchema)) body: AdminRevogarSessoesInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.revogarSessoesUsuario(usuarioId, user, getClientIp(req), body.motivo);
  }

  @Post('impersonate/:usuarioId')
  @HttpCode(HttpStatus.OK)
  impersonate(
    @Param('usuarioId') usuarioId: string,
    @Body(new ZodValidationPipe(adminImpersonateSchema)) body: AdminImpersonateInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.impersonateFornecedor(usuarioId, body, user, getClientIp(req));
  }

  @Post('ops/restart-app')
  @HttpCode(HttpStatus.ACCEPTED)
  restartApp(
    @Body(new ZodValidationPipe(adminRestartSchema)) body: AdminRestartInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.restartApp(body, user, getClientIp(req));
  }

  @Post('ops/deploy-non-sensitive')
  @HttpCode(HttpStatus.ACCEPTED)
  deployNonSensitive(
    @Body(new ZodValidationPipe(adminDeployNonSensitiveSchema)) body: AdminDeployNonSensitiveInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.deployNonSensitive(body, user, getClientIp(req));
  }
}
