import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  LoginInput,
  loginSchema,
  Perfil,
  UpdatePreferenciasUiInput,
  updatePreferenciasUiSchema,
} from '@opme/shared';
import { Request, Response } from 'express';
import { AppException } from '../common/errors/app.exception';
import { getClientIp } from '../common/http/request-context';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser, CurrentUser, Roles } from './auth.decorators';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';

const REFRESH_COOKIE_NAME = 'rt';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly prisma: PrismaService,
  ) {}

  private getRefreshCookiePath(): string {
    const prefix = (process.env.COOKIE_PATH_PREFIX || '').replace(/\/+$/, '');
    return `${prefix}/api/v1/auth`;
  }

  private setRefreshCookie(res: Response, token: string, maxAgeMs: number) {
    const isProd = process.env.NODE_ENV === 'production';
    res.cookie(REFRESH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'strict',
      path: this.getRefreshCookiePath(),
      maxAge: maxAgeMs,
    });
  }

  private clearRefreshCookie(res: Response) {
    const isProd = process.env.NODE_ENV === 'production';
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'strict',
      path: this.getRefreshCookiePath(),
    });
  }

  @Post('login')
  @HttpCode(HttpStatus.CREATED)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { result, retryAfterSec } = await this.authService.login(body, getClientIp(req));
    if (retryAfterSec !== undefined) {
      res.setHeader('Retry-After', String(retryAfterSec));
      throw new AppException(
        'TOO_MANY_REQUESTS',
        `Muitas tentativas de login. Aguarde ${retryAfterSec}s e tente novamente.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    this.setRefreshCookie(res, result!.refreshToken, result!.refreshMaxAgeMs);
    return {
      token: result!.token,
      expiresIn: result!.expiresIn,
      usuario: result!.usuario,
    };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.CREATED)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    try {
      const result = await this.authService.refresh(rawRefresh, getClientIp(req));
      this.setRefreshCookie(res, result.refreshToken, result.refreshMaxAgeMs);
      return {
        token: result.token,
        expiresIn: result.expiresIn,
        usuario: result.usuario,
      };
    } catch (err) {
      this.clearRefreshCookie(res);
      throw err;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    await this.authService.logout(rawRefresh, getClientIp(req));
    this.clearRefreshCookie(res);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: AuthUser) {
    const dbUser = await this.prisma.usuario.findUnique({
      where: { id: user.id },
      select: {
        preferenciasUi: true,
        empresa: { select: { id: true, razaoSocial: true, cnpj: true, tipo: true } },
      },
    });

    return {
      id: user.id,
      nome: user.nome,
      email: user.email,
      perfil: user.perfil,
      isGestor: user.isGestor,
      empresaId: user.empresaId,
      empresaNome: dbUser?.empresa?.razaoSocial ?? null,
      preferenciasUi: (dbUser?.preferenciasUi as Record<string, unknown> | null) ?? null,
    };
  }

  @Patch('preferencias')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Perfil.ADMIN)
  async updatePreferencias(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updatePreferenciasUiSchema)) body: UpdatePreferenciasUiInput,
  ) {
    const current = await this.prisma.usuario.findUnique({
      where: { id: user.id },
      select: { preferenciasUi: true },
    });
    const merged = {
      ...((current?.preferenciasUi as Record<string, unknown> | null) ?? {}),
      ...body,
    };
    const updated = await this.prisma.usuario.update({
      where: { id: user.id },
      data: { preferenciasUi: merged as Prisma.InputJsonValue },
      select: { preferenciasUi: true },
    });
    return { preferenciasUi: updated.preferenciasUi };
  }
}
