import { Injectable } from '@nestjs/common';

export type OpsLogLevel = 'INFO' | 'WARN' | 'ERROR';

export interface OpsLogEntry {
  id: number;
  level: OpsLogLevel;
  context: string;
  message: string;
  timestamp: string;
}

const MAX_BUFFER = 500;
const SENSITIVE_PATTERN = /(bearer\s+[a-z0-9._-]+|cookie|password|senha|secret|token|authorization)/gi;

@Injectable()
export class OpsLogBufferService {
  private readonly buffer: OpsLogEntry[] = [];
  private seq = 1;

  record(level: OpsLogLevel, context: string, rawMessage: string) {
    const safeMessage = rawMessage
      .replace(SENSITIVE_PATTERN, '[REDACTED]')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300);

    const entry: OpsLogEntry = {
      id: this.seq++,
      level,
      context: context.slice(0, 60),
      message: safeMessage,
      timestamp: new Date().toISOString(),
    };

    this.buffer.push(entry);
    if (this.buffer.length > MAX_BUFFER) {
      this.buffer.shift();
    }
  }

  list(level?: OpsLogLevel, limit = 100): OpsLogEntry[] {
    const capped = Math.min(Math.max(1, limit), 200);
    const filtered = level ? this.buffer.filter((e) => e.level === level) : this.buffer;
    return filtered.slice(-capped).reverse();
  }

  clear() {
    this.buffer.length = 0;
  }
}
