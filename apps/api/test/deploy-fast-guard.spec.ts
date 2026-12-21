import { describe, expect, it } from 'vitest';
import { evaluateFastDeployScope } from '../src/admin/deploy-scope.util';

describe('evaluateFastDeployScope', () => {
  it('allows non-sensitive frontend and docs changes', () => {
    const res = evaluateFastDeployScope([
      'apps/web/src/app/notas/page.tsx',
      'apps/web/src/components/notas/NotasFiltersBar.tsx',
      'docs/README.md',
      '.specs/014-painel-admin-governanca-ops/SPEC.md',
    ]);
    expect(res.allowed).toBe(true);
    expect(res.sensitiveFiles).toEqual([]);
  });

  it('blocks sensitive backend, prisma, auth, infra, and compose files', () => {
    const res = evaluateFastDeployScope([
      'apps/web/src/app/notas/page.tsx',
      'apps/api/prisma/schema.prisma',
      'apps/api/src/auth/jwt-auth.guard.ts',
      'infra/deploy.sh',
      'docker-compose.deploy.yml',
      'package.json',
    ]);
    expect(res.allowed).toBe(false);
    expect(res.sensitiveFiles).toEqual([
      'apps/api/prisma/schema.prisma',
      'apps/api/src/auth/jwt-auth.guard.ts',
      'infra/deploy.sh',
      'docker-compose.deploy.yml',
      'package.json',
    ]);
  });

  it('rejects empty change lists', () => {
    const res = evaluateFastDeployScope([]);
    expect(res.allowed).toBe(false);
  });
});
