import { ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { maskEmail } from '../src/admin/admin.service';
import { GestorGuard } from '../src/admin/gestor.guard';
import { OpsLogBufferService } from '../src/admin/ops-log-buffer.service';
import { AdminService } from '../src/admin/admin.service';
import { Perfil } from '@opme/shared';
import * as bcrypt from 'bcryptjs';

function makeContext(user?: { perfil: string; isGestor: boolean }): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ user }),
    }),
  } as unknown as ExecutionContext;
}

describe('Admin Panel governance rules (SPEC 014)', () => {
  it('AC-01: GestorGuard allows only ADMIN with isGestor=true', () => {
    const guard = new GestorGuard();
    expect(guard.canActivate(makeContext({ perfil: Perfil.ADMIN, isGestor: true }))).toBe(true);
    expect(() => guard.canActivate(makeContext({ perfil: Perfil.ADMIN, isGestor: false }))).toThrow();
    expect(() => guard.canActivate(makeContext({ perfil: Perfil.FORNECEDOR, isGestor: false }))).toThrow();
  });

  it('AC-02: maskEmail hides local part and OpsLogBufferService redacts secrets', () => {
    expect(maskEmail('carlos@serprotec.com.br')).toBe('c***@serprotec.com.br');
    expect(maskEmail('invalid')).toBe('***');

    const buf = new OpsLogBufferService();
    buf.record('WARN', 'Auth', 'Header Authorization Bearer eyJhbGciOiJIUzI1NiJ9 failed', {
      source: 'AUTH',
    });
    buf.record('INFO', 'UploadLote', 'Lote concluído: 20/20', {
      source: 'UPLOAD',
      durationMs: 1200,
      meta: { total: 20, ok: 20 },
    });
    const items = buf.list({ level: 'WARN', source: 'AUTH', limit: 10 });
    expect(items).toHaveLength(1);
    expect(items[0].message).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(items[0].message).toContain('[REDACTED]');
    expect(buf.list({ source: 'UPLOAD', search: 'concluído' })).toHaveLength(1);
    expect(buf.getSummary()).toMatchObject({ totalBuffered: 2, warns: 1, uploads: 1 });
  });

  it('AC-05: cleanupDb rejects mismatched confirmation phrase and wrong password', async () => {
    const hash = await bcrypt.hash('SenhaCorreta@123', 4);
    const prismaMock = {
      usuario: {
        findUnique: vi.fn().mockResolvedValue({
          id: 'adm-1',
          senhaHash: hash,
          ativo: true,
          perfil: Perfil.ADMIN,
          isGestor: true,
        }),
      },
    };
    const svc = new AdminService(
      prismaMock as never,
      { log: vi.fn() } as never,
      { signAsync: vi.fn() } as never,
      new OpsLogBufferService(),
    );
    const actor = {
      id: 'adm-1',
      nome: 'Admin',
      email: 'a@b.com',
      perfil: Perfil.ADMIN,
      isGestor: true,
      empresaId: null,
    };

    await expect(
      svc.cleanupDb(
        {
          operacao: 'RESET_OPERATIONAL_NOTAS',
          senhaAtualAdmin: 'SenhaCorreta@123',
          fraseConfirmacao: 'CONFIRMAR LIMPEZA',
        },
        actor,
        '127.0.0.1',
      ),
    ).rejects.toThrow();

    await expect(
      svc.cleanupDb(
        {
          operacao: 'EXPIRED_SESSIONS_AND_IDEMPOTENCY',
          senhaAtualAdmin: 'Errada@999',
          fraseConfirmacao: 'CONFIRMAR LIMPEZA',
        },
        actor,
        '127.0.0.1',
      ),
    ).rejects.toThrow();
  });

  it('AC-08: getUsuariosPresenca classifies ONLINE, RECENTE_24H and OFFLINE accurately', async () => {
    const now = Date.now();
    const prismaMock = {
      usuario: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'u-online',
            nome: 'Online User',
            email: 'on@x.com',
            perfil: Perfil.FORNECEDOR,
            isGestor: false,
            ativo: true,
            empresaId: 'e1',
            ultimoAcessoEm: new Date(now - 60_000),
            criadoEm: new Date(now - 86400_000),
            empresa: { id: 'e1', razaoSocial: 'SERPROTEC' },
          },
          {
            id: 'u-recent',
            nome: 'Recent User',
            email: 'rec@x.com',
            perfil: Perfil.FORNECEDOR,
            isGestor: false,
            ativo: true,
            empresaId: 'e1',
            ultimoAcessoEm: new Date(now - 2 * 3600_000),
            criadoEm: new Date(now - 86400_000),
            empresa: { id: 'e1', razaoSocial: 'SERPROTEC' },
          },
          {
            id: 'u-off',
            nome: 'Offline User',
            email: 'off@x.com',
            perfil: Perfil.ADMIN,
            isGestor: true,
            ativo: true,
            empresaId: null,
            ultimoAcessoEm: null,
            criadoEm: new Date(now - 86400_000),
            empresa: null,
          },
        ]),
      },
      sessaoAutenticacao: {
        groupBy: vi.fn().mockResolvedValue([
          { usuarioId: 'u-online', _count: { _all: 2 } },
          { usuarioId: 'u-off', _count: { _all: 1 } },
        ]),
      },
    };

    const svc = new AdminService(
      prismaMock as never,
      { log: vi.fn() } as never,
      { signAsync: vi.fn() } as never,
      new OpsLogBufferService(),
    );

    const res = await svc.getUsuariosPresenca();
    expect(res.resumo).toEqual({
      onlineAgora: 1,
      ativosTotal: 3,
      inativosTotal: 0,
      sessoesAbertasTotal: 3,
    });
    expect(res.data.find((u) => u.id === 'u-online')?.statusPresenca).toBe('ONLINE');
    expect(res.data.find((u) => u.id === 'u-recent')?.statusPresenca).toBe('RECENTE_24H');
    expect(res.data.find((u) => u.id === 'u-off')?.statusPresenca).toBe('OFFLINE');
  });

  it('AC-04: impersonateFornecedor forbids targeting another ADMIN', async () => {
    const hash = await bcrypt.hash('AdminPass@123', 4);
    const prismaMock = {
      usuario: {
        findUnique: vi
          .fn()
          .mockResolvedValueOnce({
            id: 'adm-1',
            senhaHash: hash,
            ativo: true,
            perfil: Perfil.ADMIN,
            isGestor: true,
          })
          .mockResolvedValueOnce({
            id: 'adm-2',
            ativo: true,
            removidoEm: null,
            perfil: Perfil.ADMIN,
            empresa: null,
          }),
      },
    };

    const svc = new AdminService(
      prismaMock as never,
      { log: vi.fn() } as never,
      { signAsync: vi.fn() } as never,
      new OpsLogBufferService(),
    );

    await expect(
      svc.impersonateFornecedor(
        'adm-2',
        { senhaAtualAdmin: 'AdminPass@123', motivo: 'Teste de segurança' },
        {
          id: 'adm-1',
          nome: 'Admin',
          email: 'a@b.com',
          perfil: Perfil.ADMIN,
          isGestor: true,
          empresaId: null,
        },
        '127.0.0.1',
      ),
    ).rejects.toThrow();
  });
});
