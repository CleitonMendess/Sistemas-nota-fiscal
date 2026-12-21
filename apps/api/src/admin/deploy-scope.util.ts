export interface DeployScopeResult {
  allowed: boolean;
  sensitiveFiles: string[];
  reason?: string;
}

const SENSITIVE_PATTERNS: RegExp[] = [
  /^apps\/api\/prisma\//,
  /^apps\/api\/src\/auth\//,
  /^apps\/api\/src\/common\/crypto\//,
  /^apps\/api\/src\/admin\//,
  /^infra\//,
  /^docker-compose.*\.yml$/,
  /^\.github\//,
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^\.env/,
];

const ALLOWED_NON_SENSITIVE_PATTERNS: RegExp[] = [
  /^apps\/web\/src\//,
  /^apps\/web\/public\//,
  /^apps\/web\/test\//,
  /^docs\//,
  /^\.specs\//,
  /^README\.md$/,
];

export function evaluateFastDeployScope(changedFiles: string[]): DeployScopeResult {
  const normalized = changedFiles
    .map((f) => f.trim().replace(/\\/g, '/'))
    .filter((f) => f.length > 0);

  if (normalized.length === 0) {
    return {
      allowed: false,
      sensitiveFiles: [],
      reason: 'Nenhum arquivo alterado encontrado para deploy rápido.',
    };
  }

  const sensitiveFiles = normalized.filter((file) => {
    if (SENSITIVE_PATTERNS.some((re) => re.test(file))) return true;
    if (!ALLOWED_NON_SENSITIVE_PATTERNS.some((re) => re.test(file))) return true;
    return false;
  });

  if (sensitiveFiles.length > 0) {
    return {
      allowed: false,
      sensitiveFiles,
      reason: 'Alterações sensíveis ou fora do escopo de frontend/docs detectadas. Use o deploy completo (infra/deploy.sh).',
    };
  }

  return { allowed: true, sensitiveFiles: [] };
}
