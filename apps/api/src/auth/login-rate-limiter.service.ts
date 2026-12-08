import { Injectable } from '@nestjs/common';

interface Bucket {
  count: number;
  resetAt: number;
}

@Injectable()
export class LoginRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxAttempts = 5;
  private readonly windowMs = 60_000;
  private readonly purgeThreshold = 100;

  private purgeExpired(now: number): void {
    for (const [k, b] of this.buckets.entries()) {
      if (now >= b.resetAt) {
        this.buckets.delete(k);
      }
    }
  }

  check(key: string): { allowed: boolean; retryAfterSec: number } {
    const now = Date.now();
    const bucket = this.buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      if (bucket) this.buckets.delete(key);
      return { allowed: true, retryAfterSec: 0 };
    }
    if (bucket.count >= this.maxAttempts) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    }
    return { allowed: true, retryAfterSec: 0 };
  }

  recordFailure(key: string): void {
    const now = Date.now();
    if (this.buckets.size >= this.purgeThreshold) {
      this.purgeExpired(now);
    }
    const bucket = this.buckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      this.buckets.set(key, { count: 1, resetAt: now + this.windowMs });
    } else {
      bucket.count += 1;
    }
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  size(): number {
    return this.buckets.size;
  }

  clearAll(): void {
    this.buckets.clear();
  }
}
