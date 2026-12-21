import { Injectable, NestMiddleware } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { OpsLogBufferService, OpsLogLevel, OpsLogSource } from './ops-log-buffer.service';

@Injectable()
export class RequestLoggerMiddleware implements NestMiddleware {
  constructor(private readonly opsLogs: OpsLogBufferService) {}

  use(req: Request, res: Response, next: NextFunction) {
    const rawPath = (req.originalUrl || req.url || '').split('?')[0];
    // Ignora polling de health/logs para não poluir o buffer nem gerar overhead
    if (
      rawPath.endsWith('/health') ||
      rawPath.includes('/admin/logs') ||
      rawPath.endsWith('/logs/web')
    ) {
      return next();
    }

    const start = Date.now();
    res.on('finish', () => {
      const status = res.statusCode;
      const durationMs = Date.now() - start;
      const method = req.method;

      // Mantém o buffer enxuto: sempre registra erros/avisos, mutações, uploads e requisições lentas
      const isMutation = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
      const isSlow = durationMs >= 400;
      if (status < 400 && !isMutation && !isSlow) return;

      const source: OpsLogSource = rawPath.includes('/auth/')
        ? 'AUTH'
        : rawPath.includes('/importar-')
          ? 'UPLOAD'
          : 'API';
      const level: OpsLogLevel = status >= 500 ? 'ERROR' : status >= 400 ? 'WARN' : 'INFO';

      this.opsLogs.record(level, source, `${method} ${rawPath}`, {
        source,
        method,
        path: rawPath,
        statusCode: status,
        durationMs,
      });
    });

    next();
  }
}
