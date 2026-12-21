'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Database, HardDrive, RefreshCw, Trash2 } from 'lucide-react';
import { ApiError, apiFetch, generateIdempotencyKey } from '@/lib/api';
import { CLEANUP_PHRASE_BY_OP, formatBytes } from '@/lib/admin-utils';
import { StepUpConfirmModal } from './StepUpConfirmModal';

interface DbOverview {
  databaseSizeBytes: number;
  uploads: { arquivos: number; totalBytes: number };
  tabelas: {
    empresas: number;
    usuariosAtivos: number;
    usuariosInativosOuRemovidos: number;
    notasAtivas: number;
    notasExcluidasSoft: number;
    notaObservacoes: number;
    notificacoesNaoLidas: number;
    notificacoesLidas: number;
    auditoria: number;
    sessoesAtivas: number;
    sessoesExpiradasOuRevogadas: number;
    idempotenciaExpirados: number;
  };
}

interface CleanupCard {
  operacao: keyof typeof CLEANUP_PHRASE_BY_OP;
  title: string;
  description: string;
  danger: boolean;
}

const CLEANUP_CARDS: CleanupCard[] = [
  {
    operacao: 'EXPIRED_SESSIONS_AND_IDEMPOTENCY',
    title: 'Sessões expiradas e chaves antigas',
    description: 'Remove apenas sessões já revogadas/expiradas e registros vencidos de idempotência.',
    danger: false,
  },
  {
    operacao: 'READ_NOTIFICATIONS_30D',
    title: 'Notificações lidas (+30 dias)',
    description: 'Remove notificações já lidas há mais de 30 dias. Não lidas são mantidas.',
    danger: false,
  },
  {
    operacao: 'PURGE_SOFT_DELETED_NOTAS',
    title: 'Expurgar notas já excluídas',
    description: 'Remove definitivamente notas inativadas (soft delete) e seus PDFs anexados.',
    danger: true,
  },
  {
    operacao: 'RESET_OPERATIONAL_NOTAS',
    title: 'Limpar todas as notas fiscais',
    description: 'Apaga todas as notas, comentários, notificações e PDFs. Usuários, empresas e auditoria ficam intactos.',
    danger: true,
  },
];

export function AdminDatabaseTab() {
  const [overview, setOverview] = useState<DbOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeCleanup, setActiveCleanup] = useState<CleanupCard | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch<DbOverview>('/admin/db/overview');
      setOverview(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleConfirm = async ({
    senhaAtualAdmin,
    fraseConfirmacao,
  }: {
    senhaAtualAdmin: string;
    fraseConfirmacao: string;
  }) => {
    if (!activeCleanup) return;
    setSubmitting(true);
    setModalError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ operacao: string; removidos: Record<string, number> }>(
        '/admin/db/cleanup',
        {
          method: 'POST',
          idempotencyKey: generateIdempotencyKey(),
          body: {
            operacao: activeCleanup.operacao,
            senhaAtualAdmin,
            fraseConfirmacao,
          },
        },
      );
      const summary = Object.entries(res.removidos)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ');
      setFeedback(`Limpeza concluída (${summary || '0 registros removidos'}).`);
      setActiveCleanup(null);
      await load();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : 'Erro ao executar limpeza.');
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

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#D5D8DF]">
          <Database className="h-4 w-4 text-[#5EA89E]" />
          Visão geral do banco de dados
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1 rounded-lg border border-[#2E3138] bg-[#131416] px-2.5 py-1 text-xs text-[#C9CCD1] hover:bg-[#212328]"
        >
          <RefreshCw className="h-3 w-3" />
          Atualizar
        </button>
      </div>

      {loading || !overview ? (
        <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-6 text-center text-xs text-[#7C818B]">
          Carregando métricas do banco...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Tamanho do Banco" value={formatBytes(overview.databaseSizeBytes)} icon={Database} />
          <StatCard
            label="PDFs em Disco"
            value={`${overview.uploads.arquivos} (${formatBytes(overview.uploads.totalBytes)})`}
            icon={HardDrive}
          />
          <StatCard label="Notas Ativas" value={String(overview.tabelas.notasAtivas)} />
          <StatCard label="Notas Excluídas (soft)" value={String(overview.tabelas.notasExcluidasSoft)} />
          <StatCard label="Empresas" value={String(overview.tabelas.empresas)} />
          <StatCard label="Usuários Ativos" value={String(overview.tabelas.usuariosAtivos)} />
          <StatCard label="Sessões Ativas" value={String(overview.tabelas.sessoesAtivas)} />
          <StatCard label="Sessões Expiradas" value={String(overview.tabelas.sessoesExpiradasOuRevogadas)} />
          <StatCard label="Comentários" value={String(overview.tabelas.notaObservacoes)} />
          <StatCard label="Notif. Não Lidas" value={String(overview.tabelas.notificacoesNaoLidas)} />
          <StatCard label="Chaves Vencidas" value={String(overview.tabelas.idempotenciaExpirados)} />
          <StatCard label="Auditoria (imutável)" value={String(overview.tabelas.auditoria)} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {CLEANUP_CARDS.map((card) => (
          <div
            key={card.operacao}
            className="flex flex-col justify-between gap-3 rounded-xl border border-[#25272B] bg-[#18191B] p-4"
          >
            <div>
              <h3 className="text-sm font-semibold text-[#F1F2F4]">{card.title}</h3>
              <p className="mt-1 text-xs text-[#9CA1AA]">{card.description}</p>
            </div>
            <div>
              <button
                type="button"
                onClick={() => {
                  setModalError(null);
                  setActiveCleanup(card);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                  card.danger
                    ? 'border-rose-900/60 bg-rose-950/35 text-rose-200 hover:bg-rose-950/60'
                    : 'border-[#2E3138] bg-[#131416] text-[#E6E7EA] hover:bg-[#212328]'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Executar limpeza
              </button>
            </div>
          </div>
        ))}
      </div>

      <StepUpConfirmModal
        open={Boolean(activeCleanup)}
        title={activeCleanup?.title ?? ''}
        description={activeCleanup?.description ?? ''}
        confirmLabel="Confirmar limpeza"
        danger={activeCleanup?.danger}
        requiredPhrase={
          activeCleanup ? CLEANUP_PHRASE_BY_OP[activeCleanup.operacao] : undefined
        }
        submitting={submitting}
        error={modalError}
        onClose={() => setActiveCleanup(null)}
        onConfirm={handleConfirm}
      />
    </div>
  );
}

function StatCard({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: string;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-3.5">
      <div className="flex items-center justify-between text-[11px] font-medium text-[#8E939E]">
        <span>{label}</span>
        {Icon && <Icon className="h-3.5 w-3.5 text-[#5EA89E]" />}
      </div>
      <div className="mt-1 text-lg font-semibold tabular-nums text-[#F1F2F4]">{value}</div>
    </div>
  );
}
