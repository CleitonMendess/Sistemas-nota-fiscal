import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';

@Injectable()
export class PhiCryptoService {
  private readonly keys = new Map<string, Buffer>();
  private readonly activeVersion: string;

  constructor() {
    this.activeVersion = process.env.PHI_ENCRYPTION_KEY_VERSION || 'v1';
    const raw =
      process.env.PHI_ENCRYPTION_KEYS ||
      'v1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

    for (const pair of raw.split(',')) {
      const trimmed = pair.trim();
      if (!trimmed) continue;
      const idx = trimmed.indexOf(':');
      if (idx === -1) continue;
      const ver = trimmed.slice(0, idx).trim();
      const hex = trimmed.slice(idx + 1).trim();
      const buf = Buffer.from(hex, 'hex');
      if (buf.length !== 32) {
        throw new Error(`PHI encryption key "${ver}" must be 32 bytes (64 hex chars)`);
      }
      this.keys.set(ver, buf);
    }

    if (!this.keys.has(this.activeVersion)) {
      throw new Error(`Active PHI key version "${this.activeVersion}" not found`);
    }
  }

  encrypt(plaintext: string): string {
    const key = this.keys.get(this.activeVersion)!;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return `${this.activeVersion}:${iv.toString('base64')}:${authTag.toString('base64')}:${encrypted.toString('base64')}`;
  }

  decrypt(envelope: string): string {
    const parts = envelope.split(':');
    if (parts.length !== 4) {
      throw new Error('Malformed PHI ciphertext envelope');
    }
    const [version, ivB64, tagB64, dataB64] = parts;
    const key = this.keys.get(version);
    if (!key) {
      throw new Error(`Unknown PHI key version "${version}"`);
    }
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataB64, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  }
}
