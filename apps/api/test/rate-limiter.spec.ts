import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginRateLimiter } from '../src/auth/login-rate-limiter.service';

describe('LoginRateLimiter (AC-04)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T12:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('purges expired buckets while enforcing active rate limits', () => {
    const limiter = new LoginRateLimiter();

    for (let i = 0; i < 150; i += 1) {
      limiter.recordFailure(`10.0.0.${i}:user${i}@example.com`);
    }
    expect(limiter.size()).toBe(150);

    // Avança além da janela de 60s
    vi.advanceTimersByTime(61_000);

    // Nova falha ou checagem deve expurgar buckets expirados
    limiter.recordFailure('10.0.0.200:active@example.com');
    expect(limiter.size()).toBe(1);

    // Chave ativa continua limitada após 5 falhas
    for (let i = 0; i < 4; i += 1) {
      limiter.recordFailure('10.0.0.200:active@example.com');
    }
    const check = limiter.check('10.0.0.200:active@example.com');
    expect(check.allowed).toBe(false);
    expect(check.retryAfterSec).toBeGreaterThan(0);
  });
});
