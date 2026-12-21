'use client';

import React, { useState } from 'react';
import { RefreshCw, Rocket, ShieldCheck, Trash } from 'lucide-react';
import { ApiError, apiFetch, generateIdempotencyKey } from '@/lib/api';
import { StepUpConfirmModal } from './StepUpConfirmModal';

type OpsAction = 'CACHE' | 'RESTART' | 'DEPLOY';

export function AdminOpsTab() {
  const [action, setAction] = useState<OpsAction | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleConfirm = async ({
    senhaAtualAdmin,
    motivo,
  }: {
    senhaAtualAdmin: string;
    motivo: string;
  }) => {
    if (!action) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    try {
      if (action === 'CACHE' || action === 'RESTART') {
        const res = await apiFetch<{ mensagem: string }>('/admin/ops/restart-app', {
          method: 'POST',
          idempotencyKey: generateIdempotencyKey(),
          body: {
            senhaAtualAdmin,
            modo: action === 'RESTART' ? 'GRACEFUL_RESTART' : 'CLEAR_CACHE_ONLY',
          },
        });
        setFeedback(res.mensagem);
      } else {
        const res = await apiFetch<{ mensagem: string }>('/admin/ops/deploy-non-sensitive', {
          method: 'POST',
          idempotencyKey: generateIdempotencyKey(),
          body: { senhaAtualAdmin, motivo },
        });
        setFeedback(res.mensagem);
      }
      setAction(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Falha ao executar operação.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {feedback && (
        <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/35 px-3.5 py-2 text-xs text-emerald-300">
          {feedback}
        </div>
      )}

      <div className="flex items-start gap-2.5 rounded-xl border border-[#2A6F68]/40 bg-[#162927]/50 p-4 text-xs text-[#A8DBD4]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#5EA89E]" />
        <div>
          <strong className="text-[#E6F4F2]">Segurança preservada:</strong> nenhuma chave SSH ou acesso ao
          Docker fica exposto no container. O deploy rápido aceita exclusivamente alterações de interface e
          documentação, recusando mudanças em banco, autenticação, infraestrutura ou dependências.
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#25272B] bg-[#18191B] p-4">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#F1F2F4]">
              <Trash className="h-4 w-4 text-[#5EA89E]" />
              Limpar cache
            </h3>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              Limpa caches em memória sem interromper o serviço nem encerrar sessões.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAction('CACHE');
            }}
            className="w-fit rounded-lg border border-[#2E3138] bg-[#131416] px-3 py-1.5 text-xs font-medium text-[#E6E7EA] hover:bg-[#212328]"
          >
            Executar
          </button>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#25272B] bg-[#18191B] p-4">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#F1F2F4]">
              <RefreshCw className="h-4 w-4 text-amber-400" />
              Reiniciar API
            </h3>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              Envia reinício gracioso (SIGTERM) ao processo da API. O Docker sobe novamente em segundos.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAction('RESTART');
            }}
            className="w-fit rounded-lg border border-amber-800/60 bg-amber-950/35 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-950/60"
          >
            Reiniciar
          </button>
        </div>

        <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#25272B] bg-[#18191B] p-4">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[#F1F2F4]">
              <Rocket className="h-4 w-4 text-sky-400" />
              Deploy rápido (não sensível)
            </h3>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              Dispara o workflow seguro (`deploy-fast.sh`) apenas se não houver mudanças em banco, auth ou infra.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAction('DEPLOY');
            }}
            className="w-fit rounded-lg border border-sky-800/60 bg-sky-950/35 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-950/60"
          >
            Solicitar deploy
          </button>
        </div>
      </div>

      <StepUpConfirmModal
        open={Boolean(action)}
        title={
          action === 'CACHE'
            ? 'Limpar cache operacional'
            : action === 'RESTART'
              ? 'Reiniciar serviço da API'
              : 'Solicitar deploy rápido não sensível'
        }
        description={
          action === 'CACHE'
            ? 'Confirme sua senha para limpar os caches em memória.'
            : action === 'RESTART'
              ? 'A API ficará indisponível por poucos segundos durante o reinício gracioso.'
              : 'O workflow verificará automaticamente se todos os commits pendentes são apenas de interface ou documentação.'
        }
        confirmLabel={action === 'DEPLOY' ? 'Disparar deploy' : 'Confirmar'}
        danger={action === 'RESTART'}
        requireReason={action === 'DEPLOY'}
        reasonPlaceholder="Ex.: Ajuste visual de tela sem mudanças de banco"
        submitting={submitting}
        error={error}
        onClose={() => setAction(null)}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
