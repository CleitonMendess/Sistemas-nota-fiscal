import { describe, expect, it } from 'vitest';
import { PhiCryptoService } from '../src/common/crypto/phi-crypto.service';

describe('PhiCryptoService (AES-256-GCM + key rotation)', () => {
  it('encrypts and decrypts PHI cleanly without leaking plaintext', () => {
    const svc = new PhiCryptoService();
    const plaintext = 'Maria da Silva Sintética';
    const cipher1 = svc.encrypt(plaintext);
    const cipher2 = svc.encrypt(plaintext);

    expect(cipher1).not.toContain('Maria');
    expect(cipher1).not.toBe(cipher2); // random IV
    expect(svc.decrypt(cipher1)).toBe(plaintext);
    expect(svc.decrypt(cipher2)).toBe(plaintext);
  });

  it('supports key rotation with versioned envelopes', () => {
    const prevVer = process.env.PHI_ENCRYPTION_KEY_VERSION;
    const prevKeys = process.env.PHI_ENCRYPTION_KEYS;
    try {
      process.env.PHI_ENCRYPTION_KEY_VERSION = 'v1';
      process.env.PHI_ENCRYPTION_KEYS =
        'v1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
      const v1Svc = new PhiCryptoService();
      const oldCipher = v1Svc.encrypt('AT-2026-9999');

      process.env.PHI_ENCRYPTION_KEY_VERSION = 'v2';
      process.env.PHI_ENCRYPTION_KEYS =
        'v1:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef,v2:fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
      const v2Svc = new PhiCryptoService();

      expect(v2Svc.decrypt(oldCipher)).toBe('AT-2026-9999');
      const newCipher = v2Svc.encrypt('AT-2026-9999');
      expect(newCipher.startsWith('v2:')).toBe(true);
      expect(v2Svc.decrypt(newCipher)).toBe('AT-2026-9999');
    } finally {
      process.env.PHI_ENCRYPTION_KEY_VERSION = prevVer;
      process.env.PHI_ENCRYPTION_KEYS = prevKeys;
    }
  });
});
