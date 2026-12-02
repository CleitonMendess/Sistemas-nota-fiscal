import { HttpStatus } from '@nestjs/common';
import { Request } from 'express';
import { AppException } from '../errors/app.exception';

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function parseIfMatchVersion(headerValue: string | undefined): number {
  if (!headerValue) {
    throw new AppException(
      'IF_MATCH_REQUIRED',
      'Cabeçalho If-Match com a versão atual da nota é obrigatório.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  const cleaned = headerValue.trim().replace(/^W\//, '').replace(/^"|"$/g, '');
  const version = Number(cleaned);
  if (!Number.isInteger(version) || version < 1) {
    throw new AppException(
      'IF_MATCH_INVALID',
      'Cabeçalho If-Match inválido.',
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
  return version;
}
