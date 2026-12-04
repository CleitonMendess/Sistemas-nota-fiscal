'use client';

import React from 'react';
import { StatusPagamento } from '@opme/shared';

const DOT_COLORS: Record<string, string> = {
  [StatusPagamento.PENDENTE]: 'bg-amber-500/80',
  [StatusPagamento.APROVADA]: 'bg-sky-500/80',
  [StatusPagamento.APRAZADA]: 'bg-indigo-400/85',
  [StatusPagamento.EM_ANALISE_GLOSA]: 'bg-orange-400/85',
  [StatusPagamento.PAGA]: 'bg-emerald-500/80',
  [StatusPagamento.REJEITADA]: 'bg-rose-400/85',
};

export const STATUS_LABELS: Record<string, string> = {
  [StatusPagamento.PENDENTE]: 'Pendente',
  [StatusPagamento.APROVADA]: 'Aprovada',
  [StatusPagamento.APRAZADA]: 'Sel. p/ pgto',
  [StatusPagamento.EM_ANALISE_GLOSA]: 'Em Análise',
  [StatusPagamento.PAGA]: 'Liquidado',
  [StatusPagamento.REJEITADA]: 'Rejeitada',
};

const LABELS = STATUS_LABELS;

export function StatusBadge({
  status,
  vencida,
}: {
  status: string;
  vencida?: boolean;
  conferidoPorNome?: string | null;
}) {
  const hidePendenteBecauseOverdue = status === StatusPagamento.PENDENTE && Boolean(vencida);

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      {!hidePendenteBecauseOverdue && (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#2C2E33] bg-[#1F2125] px-2.5 py-0.5 text-[11px] font-medium text-[#D5D8DE]">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${DOT_COLORS[status] || 'bg-slate-400'}`}
          />
          {LABELS[status] || status}
        </span>
      )}

      {vencida && (
        <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-rose-400/30 bg-rose-950/20 px-2 py-0.5 text-[10px] font-medium text-rose-300/90">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-400/85" />
          Vencida
        </span>
      )}
    </span>
  );
}
