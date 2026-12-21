export type AdminTabId = 'auditoria' | 'banco' | 'usuarios' | 'operacoes';

export interface AdminTabDefinition {
  id: AdminTabId;
  label: string;
}

export const ADMIN_TABS: AdminTabDefinition[] = [
  { id: 'auditoria', label: 'Auditoria & Logs' },
  { id: 'banco', label: 'Banco de Dados' },
  { id: 'usuarios', label: 'Usuários & Sessões' },
  { id: 'operacoes', label: 'Operações' },
];

export const ADMIN_ACAO_LABELS: Record<string, string> = {
  LOGIN: 'Entrada no sistema',
  LOGOUT: 'Saída do sistema',
  REFRESH: 'Sessão renovada',
  NOTA_CRIADA: 'Nota registrada',
  NOTA_EDITADA: 'Nota editada',
  NOTA_REENVIADA: 'Nota reenviada',
  STATUS_ALTERADO: 'Status alterado',
  NOTA_CONFERIDA_GESTOR: 'Nota conferida',
  NOTA_OBSERVACAO_CRIADA: 'Comentário adicionado',
  NOTA_EXCLUIDA: 'Nota excluída',
  NOTA_INSERCAO_REGISTRO: 'Nota inserida',
  NOTA_ATENDIMENTO_CLASSIFICACAO_EDITADA: 'Atendimento/tipo editado',
  NOTA_SENSIVEL_ACESSADA: 'Dados clínicos consultados',
  EMPRESA_CRIADA: 'Empresa cadastrada',
  EMPRESA_ATIVADA: 'Empresa ativada',
  EMPRESA_INATIVADA: 'Empresa inativada',
  USUARIO_CRIADO: 'Usuário criado',
  USUARIO_EDITADO: 'Usuário editado',
  USUARIO_ATIVADO: 'Usuário ativado',
  USUARIO_INATIVADO: 'Usuário inativado',
  USUARIO_EXCLUIDO: 'Usuário removido',
  ADMIN_DB_CLEANUP: 'Limpeza de banco',
  ADMIN_SESSOES_REVOGADAS: 'Sessões encerradas',
  ADMIN_IMPERSONATION_STARTED: 'Visualização como fornecedor',
  SISTEMA_REINICIO_SOLICITADO: 'Reinício / cache',
  SISTEMA_DEPLOY_RAPIDO_SOLICITADO: 'Deploy rápido solicitado',
};

export function formatAdminAcao(acao: string): string {
  if (ADMIN_ACAO_LABELS[acao]) return ADMIN_ACAO_LABELS[acao];
  return acao
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatPresenceLabel(status: 'ONLINE' | 'RECENTE_24H' | 'OFFLINE'): string {
  if (status === 'ONLINE') return 'Online';
  if (status === 'RECENTE_24H') return 'Ativo hoje';
  return 'Offline';
}

export const CLEANUP_PHRASE_BY_OP: Record<string, string> = {
  EXPIRED_SESSIONS_AND_IDEMPOTENCY: 'CONFIRMAR LIMPEZA',
  READ_NOTIFICATIONS_30D: 'CONFIRMAR LIMPEZA',
  PURGE_SOFT_DELETED_NOTAS: 'CONFIRMAR LIMPEZA',
  RESET_OPERATIONAL_NOTAS: 'LIMPAR TODAS AS NOTAS',
};
