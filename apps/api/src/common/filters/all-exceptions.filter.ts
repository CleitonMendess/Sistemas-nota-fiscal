import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Response } from 'express';
import { AppException } from '../errors/app.exception';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();

    if (exception instanceof AppException) {
      return res.status(exception.getStatus()).json(exception.getResponse());
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      if (typeof body === 'object' && body !== null && 'code' in body) {
        return res.status(status).json(body);
      }
      const msg =
        typeof body === 'string'
          ? body
          : typeof body === 'object' && body !== null && 'message' in body
            ? Array.isArray((body as { message: unknown }).message)
              ? (body as { message: string[] }).message.join('; ')
              : String((body as { message: unknown }).message)
            : 'Erro na requisição';
      return res.status(status).json({
        code: this.statusToCode(status),
        message: msg,
      });
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return res.status(HttpStatus.CONFLICT).json({
          code: 'CONFLICT',
          message: 'Registro duplicado viola restrição de unicidade.',
        });
      }
      if (exception.code === 'P2025') {
        return res.status(HttpStatus.NOT_FOUND).json({
          code: 'NOT_FOUND',
          message: 'Recurso não encontrado.',
        });
      }
    }

    if (exception instanceof Prisma.PrismaClientInitializationError) {
      this.logger.error('Falha de conexão com banco de dados');
      return res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        code: 'SERVICE_UNAVAILABLE',
        message: 'Serviço temporariamente indisponível.',
      });
    }

    // Nunca logar payload ou dados sensíveis (LGPD)
    const safeName = exception instanceof Error ? exception.name : 'UnknownError';
    this.logger.error(`Erro interno não tratado: ${safeName}`);
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      code: 'INTERNAL_ERROR',
      message: 'Erro interno do servidor.',
    });
  }

  private statusToCode(status: number): string {
    switch (status) {
      case 400:
        return 'BAD_REQUEST';
      case 401:
        return 'UNAUTHORIZED';
      case 403:
        return 'FORBIDDEN';
      case 404:
        return 'NOT_FOUND';
      case 409:
        return 'CONFLICT';
      case 422:
        return 'VALIDATION_ERROR';
      case 429:
        return 'TOO_MANY_REQUESTS';
      default:
        return 'HTTP_ERROR';
    }
  }
}
