import { describe, expect, it } from 'vitest';
import {
  ADMIN_TABS,
  CLEANUP_PHRASE_BY_OP,
  formatAdminAcao,
  formatBytes,
  formatPresenceLabel,
} from '../src/lib/admin-utils';

describe('admin-utils (SPEC 014)', () => {
  it('defines the 4 required governance tabs', () => {
    expect(ADMIN_TABS.map((t) => t.id)).toEqual(['auditoria', 'banco', 'usuarios', 'operacoes']);
  });

  it('humanizes audit action codes without leaking raw UPPER_SNAKE_CASE', () => {
    expect(formatAdminAcao('ADMIN_DB_CLEANUP')).toBe('Limpeza de banco');
    expect(formatAdminAcao('ADMIN_IMPERSONATION_STARTED')).toBe('Visualização como fornecedor');
    expect(formatAdminAcao('EVENTO_CUSTOMIZADO_TESTE')).toBe('Evento customizado teste');
  });

  it('formats presence labels and byte sizes cleanly', () => {
    expect(formatPresenceLabel('ONLINE')).toBe('Online');
    expect(formatPresenceLabel('RECENTE_24H')).toBe('Ativo hoje');
    expect(formatPresenceLabel('OFFLINE')).toBe('Offline');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.00 MB');
  });

  it('enforces distinct confirmation phrase for destructive full reset', () => {
    expect(CLEANUP_PHRASE_BY_OP.RESET_OPERATIONAL_NOTAS).toBe('LIMPAR TODAS AS NOTAS');
    expect(CLEANUP_PHRASE_BY_OP.EXPIRED_SESSIONS_AND_IDEMPOTENCY).toBe('CONFIRMAR LIMPEZA');
  });
});
