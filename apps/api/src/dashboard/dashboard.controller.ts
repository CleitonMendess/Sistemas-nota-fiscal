import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DashboardQuery, dashboardQuerySchema, Perfil } from '@opme/shared';
import { Roles } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(Perfil.ADMIN)
export class DashboardController {
  constructor(private readonly service: DashboardService) {}

  @Get('resumo')
  resumo(@Query(new ZodValidationPipe(dashboardQuerySchema)) query: DashboardQuery) {
    return this.service.resumo(query);
  }
}
