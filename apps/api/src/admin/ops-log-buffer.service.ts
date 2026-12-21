import { Injectable } from '@nestjs/common';

export type OpsLogLevel = 'INFO' | 'WARN' | 'ERROR';
export type OpsLogSource = 'API' | 'WEB' | 'UPLOAD' | 'AUTH' | 'SYSTEM';

export interface OpsLogEntry {
  id: number;
  level: OpsLogLevel;
  source: OpsLogSource;
  context: string;
  message: string;
  method?: string;
  path?: string;
  statusCode?: number;
  durationMs?: number;
  meta?: Record<string, string | number | boolean>;
  timestamp: string;
}

export interface OpsLogRecordOptions {
  source?: OpsLogSource;
  method?: string;
  path?: string;
  statusCode?: number;
  durationMs?: number;
  meta?: Record<string, string | number | boolean>;
}

const MAX_BUFFER = 500;
const SENSITIVE_PATTERN =
  /(bearer\s+[a-z0-9._-]+|cookie|password|senha|secret|token|authorization|cpf|paciente)/gi;

@Injectable()
export class OpsLogBufferService {
  private readonly buffer: OpsLogEntry[] = [];
  private seq = 1;

  record(
    level: OpsLogLevel,
    context: string,
    rawMessage: string,
    opts?: OpsLogRecordOptions,
  ) {
    const safeMessage = rawMessage
      .replace(SENSITIVE_PATTERN, '[REDACTED]')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 260);

    const safeMeta: Record<string, string | number | boolean> = {};
    if (opts?.meta) {
      for (const [k, v] of Object.entries(opts.meta)) {
        if (typeof v === 'number' || typeof v === 'boolean') {
          safeMeta[k.slice(0, 32)] = v;
        } else if (typeof v === 'string') {
          safeMeta[k.slice(0, 32)] = v.replace(SENSITIVE_PATTERN, '[REDACTED]').slice(0, 60);
        }
      }
    }

    const entry: OpsLogEntry = {
      id: this.seq++,
      level,
      source: opts?.source ?? 'SYSTEM',
      context: context.slice(0, 48),
      message: safeMessage,
      ...(opts?.method ? { method: opts.method.slice(0, 8) } : {}),
      ...(opts?.path ? { path: opts.path.split('?')[0].slice(0, 120) } : {}),
      ...(typeof opts?.statusCode === 'number' ? { statusCode: opts.statusCode } : {}),
      ...(typeof opts?.durationMs === 'number' ? { durationMs: opts.durationMs } : {}),
      ...(Object.keys(safeMeta).length > 0 ? { meta: safeMeta } : {}),
      timestamp: new Date().toISOString(),
    };

    this.buffer.push(entry);
    if (this.buffer.length > MAX_BUFFER) {
      this.buffer.shift();
    }
  }

  list(filters?: {
    level?: OpsLogLevel;
    source?: OpsLogSource;
    search?: string;
    limit?: number;
  }): OpsLogEntry[] {
    const capped = Math.min(Math.max(1, filters?.limit ?? 80), 200);
    const searchLower = filters?.search?.trim().toLowerCase();

    const filtered = this.buffer.filter((e) => {
      if (filters?.level && e.level !== filters.level) return false;
      if (filters?.source && e.source !== filters.source) return false;
      if (searchLower) {
        const hay = `${e.context} ${e.message} ${e.path ?? ''}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    });

    return filtered.slice(-capped).reverse();
  }

  getSummary() {
    let errors = 0;
    let warns = 0;
    let uploads = 0;
    for (const e of this.buffer) {
      if (e.level === 'ERROR') errors += 1;
      else if (e.level === 'WARN') warns += 1;
      if (e.source === 'UPLOAD') uploads += 1;
    }
    return {
      totalBuffered: this.buffer.length,
      maxBuffer: MAX_BUFFER,
      errors,
      warns,
      uploads,
    };
  }

  clear() {
    this.buffer.length = 0;
  }
}
