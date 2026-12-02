import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  CreateUsuarioInput,
  createUsuarioSchema,
  ListUsuariosQuery,
  listUsuariosQuerySchema,
  Perfil,
  UpdateUsuarioStatusInput,
  updateUsuarioStatusSchema,
} from '@opme/shared';
import { Request } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { getClientIp } from '../common/http/request-context';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { UsuariosService } from './usuarios.service';

@Controller('usuarios')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Perfil.ADMIN)
export class UsuariosController {
  constructor(private readonly service: UsuariosService) {}

  @Get()
  list(@Query(new ZodValidationPipe(listUsuariosQuerySchema)) query: ListUsuariosQuery) {
    return this.service.list(query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(createUsuarioSchema)) body: CreateUsuarioInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.create(body, user, getClientIp(req));
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateUsuarioStatusSchema)) body: UpdateUsuarioStatusInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.updateStatus(id, body, user, getClientIp(req));
  }
}
