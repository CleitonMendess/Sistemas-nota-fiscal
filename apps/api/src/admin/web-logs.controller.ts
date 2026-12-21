import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { WebLogEventInput, webLogEventSchema } from '@opme/shared';
import { AuthUser, CurrentUser } from '../auth/auth.decorators';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { AppException } from '../common/errors/app.exception';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { OpsLogBufferService } from './ops-log-buffer.service';

@Controller('logs')
@UseGuards(JwtAuthGuard)
export class WebLogsController {
  private readonly rateMap = new Map<string, number[]>();

  constructor(private readonly opsLogs: OpsLogBufferService) {}

  @Post('web')
  @HttpCode(HttpStatus.ACCEPTED)
  recordWebEvent(
    @Body(new ZodValidationPipe(webLogEventSchema)) body: WebLogEventInput,
    @CurrentUser() user: AuthUser,
  ) {
    const now = Date.now();
    const recent = (this.rateMap.get(user.id) || []).filter((ts) => now - ts < 60_000);
    if (recent.length >= 15) {
      throw new AppException('TOO_MANY_REQUESTS', 'Limite de envio de eventos atingido.', HttpStatus.TOO_MANY_REQUESTS);
    }
    recent.push(now);
    this.rateMap.set(user.id, recent);

    this.opsLogs.record(body.level, body.context, body.message, {
      source: 'WEB',
      ...(body.path ? { path: body.path } : {}),
      meta: { perfil: user.perfil },
    });

    return { ok: true };
  }
}
