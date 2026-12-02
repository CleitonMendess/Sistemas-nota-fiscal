import { Perfil, StatusPagamento } from './enums';

export interface TransitionCheck {
  allowed: boolean;
  reason?: string;
  code?: string;
}

/**
 * Máquina de estados OPME:
 * - PENDENTE         -> APROVADA | APRAZADA | EM_ANALISE_GLOSA | REJEITADA (ADMIN)
 * - APROVADA         -> APRAZADA | EM_ANALISE_GLOSA | PAGA | REJEITADA (ADMIN)
 * - APRAZADA         -> APRAZADA (reaprazamento) | APROVADA | EM_ANALISE_GLOSA | PAGA | REJEITADA (ADMIN)
 * - EM_ANALISE_GLOSA -> APROVADA | APRAZADA | PAGA | REJEITADA (ADMIN)
 * - REJEITADA        -> PENDENTE (via reenvio atômico: dono ou ADMIN)
 * - PAGA             -> imutável (apenas Gestor pode registrar "Conferido por" via endpoint dedicado)
 */
const ADMIN_TRANSITIONS: Record<StatusPagamento, StatusPagamento[]> = {
  [StatusPagamento.PENDENTE]: [
    StatusPagamento.APROVADA,
    StatusPagamento.APRAZADA,
    StatusPagamento.EM_ANALISE_GLOSA,
    StatusPagamento.REJEITADA,
  ],
  [StatusPagamento.APROVADA]: [
    StatusPagamento.APRAZADA,
    StatusPagamento.EM_ANALISE_GLOSA,
    StatusPagamento.PAGA,
    StatusPagamento.REJEITADA,
  ],
  [StatusPagamento.APRAZADA]: [
    StatusPagamento.APRAZADA,
    StatusPagamento.APROVADA,
    StatusPagamento.EM_ANALISE_GLOSA,
    StatusPagamento.PAGA,
    StatusPagamento.REJEITADA,
  ],
  [StatusPagamento.EM_ANALISE_GLOSA]: [
    StatusPagamento.APROVADA,
    StatusPagamento.APRAZADA,
    StatusPagamento.PAGA,
    StatusPagamento.REJEITADA,
  ],
  [StatusPagamento.REJEITADA]: [],
  [StatusPagamento.PAGA]: [],
};

export function canTransitionStatus(
  from: StatusPagamento,
  to: StatusPagamento,
  actorPerfil: Perfil,
  isReenvioEndpoint = false,
): TransitionCheck {
  if (from === StatusPagamento.PAGA) {
    return {
      allowed: false,
      code: 'NOTA_PAGA_IMUTAVEL',
      reason: 'Nota paga é imutável e não pode ter o status alterado.',
    };
  }

  if (from === StatusPagamento.REJEITADA && to === StatusPagamento.PENDENTE) {
    if (isReenvioEndpoint) {
      return { allowed: true };
    }
    return {
      allowed: false,
      code: 'USE_REENVIO',
      reason: 'Notas rejeitadas devem ser reenviadas com correção pelo endpoint de reenvio.',
    };
  }

  if (actorPerfil !== Perfil.ADMIN) {
    return {
      allowed: false,
      code: 'FORBIDDEN',
      reason: 'Apenas administradores do setor OPME podem alterar o status da nota.',
    };
  }

  if (from === to && from !== StatusPagamento.APRAZADA) {
    return {
      allowed: false,
      code: 'TRANSICAO_INVALIDA',
      reason: `A nota já está com status ${from}.`,
    };
  }

  const allowedTargets = ADMIN_TRANSITIONS[from] ?? [];
  if (allowedTargets.includes(to)) {
    return { allowed: true };
  }

  return {
    allowed: false,
    code: 'TRANSICAO_INVALIDA',
    reason: `Transição de ${from} para ${to} não é permitida.`,
  };
}
