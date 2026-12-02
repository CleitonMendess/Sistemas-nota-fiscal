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
  CreateEmpresaInput,
  createEmpresaSchema,
  ListEmpresasQuery,
  listEmpresasQuerySchema,
  Perfil,
  UpdateEmpresaStatusInput,
  updateEmpresaStatusSchema,
} from '@opme/shared';
import { Request } from 'express';
import { AuthUser, CurrentUser, Roles } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { getClientIp } from '../common/http/request-context';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { EmpresasService } from './empresas.service';

@Controller('empresas')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Perfil.ADMIN)
export class EmpresasController {
  constructor(private readonly service: EmpresasService) {}

  @Get()
  list(@Query(new ZodValidationPipe(listEmpresasQuerySchema)) query: ListEmpresasQuery) {
    return this.service.list(query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(createEmpresaSchema)) body: CreateEmpresaInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.create(body, user, getClientIp(req));
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateEmpresaStatusSchema)) body: UpdateEmpresaStatusInput,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    return this.service.updateStatus(id, body, user, getClientIp(req));
  }
}
