'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  FileDown,
  FileWarning,
  History,
  Package,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  formatCnpj,
  formatCurrencyBr,
  formatDateBr,
  MOTIVO_EXCLUSAO_LABELS,
  MOTIVOS_EXCLUSAO_NOTA,
  MotivoExclusaoNota,
  todaySaoPaulo,
} from '@opme/shared';
import { AdminAvatar } from '@/components/AdminAvatar';
import { AppShell } from '@/components/AppShell';
import { STATUS_LABELS, StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/contexts/AuthContext';
import {
  ApiError,
  apiFetch,
  apiFetchCached,
  generateIdempotencyKey,
  invalidateApiCache,
  openNotaPdf,
} from '@/lib/api';

interface NotaDetail {
  id: string;
  fornecedorId: string;
  fornecedor: { id: string; razaoSocial: string; cnpj: string; statusAtivo: boolean };
  hospitalLocal: string;
  paciente: string | null;
  atendimentoCodigo: string | null;
  convenio: string | null;
  numeroGuia: string | null;
  dataCirurgia: string | null;
  cirurgiao: string | null;
  tipoNota: 'VENDA_DIRETA' | 'REMESSA';
  classificacaoNota: 'REPASSE' | 'VENDA' | null;
  serieNfe: string;
  numeroNfe: string;
  chaveAcesso: string | null;
  dataEmissao: string;
  valorTotal: string;
  analisadaComGlosa: boolean;
  valorGlosa: string | null;
  valorFinal: string;
  vencimento: string;
  vencida: boolean;
  mesReferencia: string;
  statusPagamento:
    | 'PENDENTE'
    | 'APROVADA'
    | 'APRAZADA'
    | 'EM_ANALISE_GLOSA'
    | 'PAGA'
    | 'REJEITADA';
  motivoRejeicao: string | null;
  motivoGlosa: string | null;
  dataPrevisaoPagamento: string | null;
  dataPagamento: string | null;
  observacoes: string | null;
  itens?: NotaItem[];
  hasPdf: boolean;
  pdfOriginalName: string | null;
  conferidoPor: { id: string; nome: string } | null;
  conferidoEm: string | null;
  conferidoObservacao: string | null;
  versao: number;
  criadoEm: string;
}

interface NotaItem {
  codigo?: string;
  descricao: string;
  anvisa?: string;
  unidade?: string;
  quantidade: number;
  valorUnitario?: string;
  valorTotal?: string;
}

interface HistoryEntry {
  id: string;
  acao: string;
  detalhe: Record<string, unknown>;
  criadoEm: string;
  usuario: { id: string; nome: string; perfil: string; isGestor?: boolean };
}

interface ObservacaoResumo {
  id: string;
  texto: string;
  criadoEm: string;
  autor: { id: string; nome: string; perfil: string };
}

const ACAO_META: Record<string, { label: string; dotCls: string; badgeCls: string }> = {
  NOTA_CRIADA: {
    label: 'Nota registrada',
    dotCls: 'bg-emerald-500 ring-emerald-500/20',
    badgeCls: 'border-emerald-800/50 bg-emerald-950/35 text-emerald-300',
  },
  NOTA_EDITADA: {
    label: 'Dados atualizados',
    dotCls: 'bg-sky-400 ring-sky-400/20',
    badgeCls: 'border-sky-800/50 bg-sky-950/35 text-sky-300',
  },
  NOTA_REENVIADA: {
    label: 'Corrigida e reenviada',
    dotCls: 'bg-indigo-400 ring-indigo-400/20',
    badgeCls: 'border-indigo-800/50 bg-indigo-950/35 text-indigo-300',
  },
  STATUS_ALTERADO: {
    label: 'Status alterado',
    dotCls: 'bg-[#5EA89E] ring-[#5EA89E]/20',
    badgeCls: 'border-[#2A6F68]/60 bg-[#162927] text-[#7AC4BA]',
  },
  NOTA_CONFERIDA_GESTOR: {
    label: 'Nota conferida',
    dotCls: 'bg-emerald-400 ring-emerald-400/20',
    badgeCls: 'border-emerald-800/50 bg-emerald-950/35 text-emerald-300',
  },
  NOTA_OBSERVACAO_CRIADA: {
    label: 'Comentário adicionado',
    dotCls: 'bg-amber-400 ring-amber-400/20',
    badgeCls: 'border-amber-800/50 bg-amber-950/35 text-amber-300',
  },
  NOTA_EXCLUIDA: {
    label: 'Nota excluída',
    dotCls: 'bg-rose-500 ring-rose-500/20',
    badgeCls: 'border-rose-800/50 bg-rose-950/35 text-rose-300',
  },
  NOTA_INSERCAO_REGISTRO: {
    label: 'Nota inserida',
    dotCls: 'bg-emerald-500 ring-emerald-500/20',
    badgeCls: 'border-emerald-800/50 bg-emerald-950/35 text-emerald-300',
  },
  NOTA_ATENDIMENTO_CLASSIFICACAO_EDITADA: {
    label: 'Atendimento e classificação editados',
    dotCls: 'bg-[#5EA89E] ring-[#5EA89E]/20',
    badgeCls: 'border-[#2A6F68]/60 bg-[#162927] text-[#7AC4BA]',
  },
  NOTA_SENSIVEL_ACESSADA: {
    label: 'Dados clínicos consultados',
    dotCls: 'bg-slate-400 ring-slate-400/20',
    badgeCls: 'border-[#2E3138] bg-[#1D1F24] text-[#9CA1AA]',
  },
};

function getAcaoMeta(acao: string) {
  const known = ACAO_META[acao];
  if (known) return known;
  const humanized = acao
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
  return {
    label: humanized,
    dotCls: 'bg-[#6E737D] ring-[#6E737D]/20',
    badgeCls: 'border-[#2E3138] bg-[#1D1F24] text-[#9CA1AA]',
  };
}

export default function NotaDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();

  const [nota, setNota] = useState<NotaDetail | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [opHistory, setOpHistory] = useState<HistoryEntry[]>([]);
  const [observacoes, setObservacoes] = useState<ObservacaoResumo[]>([]);
  const [obsTexto, setObsTexto] = useState('');
  const [sendingObs, setSendingObs] = useState(false);
  const [itensExpanded, setItensExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const [modalAction, setModalAction] = useState<
    | 'REJEITAR'
    | 'APRAZAR'
    | 'GLOSA'
    | 'GLOSA_MATERIAL'
    | 'PAGAR'
    | 'CONFERIR'
    | 'EDITAR'
    | 'EXCLUIR'
    | null
  >(null);
  const [motivo, setMotivo] = useState('');
  const [excluirMotivoTipo, setExcluirMotivoTipo] = useState<MotivoExclusaoNota | ''>('');
  const [excluirMotivoDetalhe, setExcluirMotivoDetalhe] = useState('');
  const [excluirConfirmado, setExcluirConfirmado] = useState(false);
  const [glosaFlag, setGlosaFlag] = useState(false);
  const [glosaInserirValor, setGlosaInserirValor] = useState(false);
  const [glosaValor, setGlosaValor] = useState('');
  const [dataPagamento, setDataPagamento] = useState(todaySaoPaulo());
  const [dataPrevisao, setDataPrevisao] = useState(todaySaoPaulo());
  const [obsConferencia, setObsConferencia] = useState('');
  const [busy, setBusy] = useState(false);
  const [editForm, setEditForm] = useState<Record<string, string>>({});

  const load = useCallback(
    async (forceRefresh = false) => {
      if (forceRefresh) {
        invalidateApiCache(`/notas/${id}`);
      }
      setNotFound(false);

      // Dispara dados secundários em paralelo sem bloquear a renderização principal da nota
      const secondaryPromise = Promise.allSettled([
        apiFetchCached<{ data: HistoryEntry[] }>(`/notas/${id}/historico`, 20_000),
        apiFetchCached<{ data: HistoryEntry[] }>(`/notas/${id}/historico-operacional`, 20_000),
        apiFetchCached<{ data: ObservacaoResumo[] }>(`/notas/${id}/observacoes`, 20_000),
      ]);

      try {
        const n = await apiFetchCached<NotaDetail>(`/notas/${id}`, 20_000);
        setNota(n);
        setLoading(false);
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          setNotFound(true);
        } else {
          setFeedback({ type: 'err', msg: 'Erro ao carregar a nota fiscal.' });
        }
        setLoading(false);
        return;
      }

      const [hRes, ohRes, oRes] = await secondaryPromise;
      if (hRes.status === 'fulfilled') setHistory(hRes.value.data);
      if (ohRes.status === 'fulfilled') setOpHistory(ohRes.value.data);
      if (oRes.status === 'fulfilled') setObservacoes(oRes.value.data);
    },
    [id],
  );

  useEffect(() => {
    if (user && id) load();
  }, [user, id, load]);

  const openEditModal = () => {
    if (!nota) return;
    setEditForm({
      hospitalLocal: nota.hospitalLocal,
      paciente: nota.paciente || '',
      atendimentoCodigo: nota.atendimentoCodigo || '',
      convenio: nota.convenio || '',
      numeroGuia: nota.numeroGuia || '',
      dataCirurgia: nota.dataCirurgia || '',
      cirurgiao: nota.cirurgiao || '',
      tipoNota: nota.tipoNota,
      classificacaoNota: nota.classificacaoNota || '',
      serieNfe: nota.serieNfe,
      numeroNfe: nota.numeroNfe,
      chaveAcesso: nota.chaveAcesso || '',
      dataEmissao: nota.dataEmissao,
      valorTotal: nota.valorTotal,
      vencimento: nota.vencimento,
      mesReferencia: nota.mesReferencia,
      observacoes: nota.observacoes || '',
    });
    setModalAction('EDITAR');
  };

  const changeStatus = async (body: Record<string, unknown>, successMsg: string) => {
    if (!nota) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/notas/${nota.id}/status`, {
        method: 'PATCH',
        ifMatch: nota.versao,
        idempotencyKey: generateIdempotencyKey(),
        body,
      });
      setModalAction(null);
      setMotivo('');
      setFeedback({ type: 'ok', msg: successMsg });
      await load(true);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiError ? err.message : 'Erro ao atualizar status da nota.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConferirGestor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nota) return;
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/notas/${nota.id}/conferir`, {
        method: 'POST',
        body: obsConferencia.trim() ? { observacao: obsConferencia.trim() } : {},
      });
      setModalAction(null);
      setObsConferencia('');
      setFeedback({ type: 'ok', msg: 'Aval final registrado: nota marcada como Conferida!' });
      await load(true);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiError ? err.message : 'Erro ao registrar conferência do gestor.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEditOrReenvio = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nota) return;
    setBusy(true);
    setFeedback(null);

    const payload: Record<string, unknown> = {
      hospitalLocal: editForm.hospitalLocal,
      tipoNota: editForm.tipoNota,
      serieNfe: editForm.serieNfe,
      numeroNfe: editForm.numeroNfe,
      dataEmissao: editForm.dataEmissao,
      valorTotal: editForm.valorTotal.replace(',', '.'),
      vencimento: editForm.vencimento,
      mesReferencia: editForm.mesReferencia,
    };
    if (editForm.paciente?.trim()) payload.paciente = editForm.paciente.trim();
    if (editForm.atendimentoCodigo?.trim()) payload.atendimentoCodigo = editForm.atendimentoCodigo.trim();
    if (editForm.convenio?.trim()) payload.convenio = editForm.convenio.trim();
    if (editForm.dataCirurgia?.trim()) payload.dataCirurgia = editForm.dataCirurgia.trim();
    if (editForm.cirurgiao?.trim()) payload.cirurgiao = editForm.cirurgiao.trim();
    if (editForm.numeroGuia?.trim()) payload.numeroGuia = editForm.numeroGuia.trim();
    if (editForm.chaveAcesso?.trim()) payload.chaveAcesso = editForm.chaveAcesso.trim();
    if (editForm.observacoes?.trim()) payload.observacoes = editForm.observacoes.trim();
    payload.classificacaoNota = editForm.classificacaoNota || null;

    try {
      if (nota.statusPagamento === 'REJEITADA') {
        await apiFetch(`/notas/${nota.id}/reenvio`, {
          method: 'POST',
          ifMatch: nota.versao,
          idempotencyKey: generateIdempotencyKey(),
          body: payload,
        });
        setFeedback({ type: 'ok', msg: 'Nota corrigida e reenviada para análise (PENDENTE).' });
      } else {
        await apiFetch(`/notas/${nota.id}`, {
          method: 'PATCH',
          ifMatch: nota.versao,
          body: payload,
        });
        setFeedback({ type: 'ok', msg: 'Dados da nota atualizados.' });
      }
      setModalAction(null);
      await load(true);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiError ? err.message : 'Erro ao salvar alterações.',
      });
    } finally {
      setBusy(false);
    }
  };

  const enviarObservacao = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nota || !obsTexto.trim()) return;
    setSendingObs(true);
    setFeedback(null);
    try {
      await apiFetch(`/notas/${nota.id}/observacoes`, {
        method: 'POST',
        body: { texto: obsTexto.trim() },
      });
      setObsTexto('');
      invalidateApiCache(`/notas/${nota.id}/observacoes`);
      const r = await apiFetch<{ data: ObservacaoResumo[] }>(
        `/notas/${nota.id}/observacoes`,
      );
      setObservacoes(r.data);
      setFeedback({ type: 'ok', msg: 'Observação adicionada.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiError ? err.message : 'Erro ao enviar observação.',
      });
    } finally {
      setSendingObs(false);
    }
  };

  const handleSaveGlosa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nota) return;
    setBusy(true);
    setFeedback(null);
    try {
      const body: Record<string, unknown> = glosaFlag
        ? glosaInserirValor && glosaValor.trim()
          ? { analisadaComGlosa: true, valorGlosa: glosaValor.replace(',', '.') }
          : { analisadaComGlosa: true }
        : { analisadaComGlosa: false };
      await apiFetch(`/notas/${nota.id}/glosa`, {
        method: 'PATCH',
        ifMatch: nota.versao,
        body,
      });
      setModalAction(null);
      setFeedback({
        type: 'ok',
        msg: glosaFlag ? 'Glosa do material registrada.' : 'Glosa do material removida.',
      });
      await load(true);
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof ApiError ? err.message : 'Erro ao registrar a glosa do material.',
      });
    } finally {
      setBusy(false);
    }
  };

  const canGestorConferir =
    user?.perfil === 'ADMIN' &&
    user.isGestor &&
    nota &&
    ['APROVADA', 'APRAZADA', 'EM_ANALISE_GLOSA', 'PAGA'].includes(nota.statusPagamento);

  const modalInputCls =
    'w-full rounded-lg border border-[#2A2C32] bg-[#131416] px-3 py-2 text-sm text-[#E6E7EA] placeholder-[#6E737D] focus:border-[#5EA89E] focus:outline-none';

  return (
    <AppShell>
      <div className="mb-5">
        <Link
          href="/notas"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9CA1AA] hover:text-[#F3F4F6]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Voltar para lista de notas
        </Link>
      </div>

      {loading ? (
        <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-10 text-center text-xs text-[#7C818B]">
          Carregando nota fiscal...
        </div>
      ) : notFound || !nota ? (
        <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-10 text-center">
          <h1 className="text-base font-semibold text-[#F3F4F6]">Nota fiscal não encontrada</h1>
          <p className="mt-1 text-xs text-[#7C818B]">
            O registro não existe ou você não tem permissão para visualizá-lo.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Header + Ações */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#25272B] bg-[#18191B] p-5">
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <h1 className="text-xl font-semibold tracking-tight text-[#F3F4F6] tabular-nums">
                    NF-e {nota.numeroNfe}{' '}
                    <span className="text-sm font-normal text-[#7C818B]">
                      (Série {nota.serieNfe})
                    </span>
                  </h1>
                  <StatusBadge
                    status={nota.statusPagamento}
                    vencida={nota.vencida}
                    conferidoPorNome={nota.conferidoPor?.nome}
                  />
                </div>
                <p className="mt-1 text-xs text-[#9CA1AA]">
                  {nota.fornecedor.razaoSocial} · CNPJ{' '}
                  <span className="font-mono">{formatCnpj(nota.fornecedor.cnpj)}</span>
                </p>
              </div>

              {nota.hasPdf && (
                <button
                  onClick={() => openNotaPdf(nota.id).catch(() => alert('Erro ao abrir PDF'))}
                  className="inline-flex items-center gap-1.5 self-start rounded-lg border border-[#2A2C32] bg-[#131416] px-3.5 py-2 text-xs font-medium text-[#D1D5DB] hover:bg-[#212328]"
                >
                  <FileDown className="h-4 w-4 text-[#5EA89E]" />
                  Abrir PDF ({nota.pdfOriginalName || 'DANFE'})
                </button>
              )}
            </div>

            {/* Barra de ações (sóbria) */}
            <div className="flex flex-wrap items-center gap-2 border-t border-[#25272B] pt-4">
              {user?.perfil === 'ADMIN' && nota.statusPagamento === 'PENDENTE' && (
                <button
                  disabled={busy}
                  onClick={openEditModal}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2C32] bg-[#131416] px-3 py-1.5 text-xs font-medium text-[#D1D5DB] hover:bg-[#212328]"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Editar
                </button>
              )}

              {nota.statusPagamento === 'REJEITADA' && (
                <button
                  disabled={busy}
                  onClick={openEditModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#2A6F68] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#33827A]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Corrigir e Reenviar
                </button>
              )}

              {user?.perfil === 'ADMIN' &&
                nota.statusPagamento !== 'PAGA' &&
                nota.statusPagamento !== 'REJEITADA' && (
                  <>
                    <button
                      disabled={busy}
                      onClick={() => {
                        setDataPrevisao(nota.dataPrevisaoPagamento || nota.vencimento || todaySaoPaulo());
                        setModalAction('APRAZAR');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-900/60 bg-indigo-950/40 px-3 py-1.5 text-xs font-medium text-indigo-300 hover:bg-indigo-950/70 disabled:opacity-60"
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      {nota.statusPagamento === 'APRAZADA'
                        ? 'Alterar Previsão'
                        : 'Aprazar p/ Pgto'}
                    </button>

                    {user?.perfil === 'ADMIN' && nota.statusPagamento !== 'EM_ANALISE_GLOSA' && (
                      <button
                        disabled={busy}
                        onClick={() => setModalAction('GLOSA')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-900/60 bg-amber-950/40 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-950/70 disabled:opacity-60"
                      >
                        <FileWarning className="h-3.5 w-3.5" />
                        Em Análise
                      </button>
                    )}

                    {nota.statusPagamento !== 'PENDENTE' && (
                      <button
                        disabled={busy}
                        onClick={() => setModalAction('PAGAR')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-900/60 bg-emerald-950/40 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-950/70 disabled:opacity-60"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        Marcar como Liquidado
                      </button>
                    )}

                    <button
                      disabled={busy}
                      onClick={() => {
                        setGlosaFlag(nota.analisadaComGlosa);
                        setGlosaInserirValor(Boolean(nota.valorGlosa));
                        setGlosaValor(nota.valorGlosa || '');
                        setModalAction('GLOSA_MATERIAL');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-900/60 bg-amber-950/40 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-950/70 disabled:opacity-60"
                    >
                      <FileWarning className="h-3.5 w-3.5" />
                      {nota.analisadaComGlosa ? 'Editar glosa' : 'Glosa do material'}
                    </button>
                  </>
                )}
              {nota.statusPagamento !== 'PAGA' &&
                (user?.perfil === 'ADMIN' || nota.statusPagamento === 'PENDENTE') && (
                  <button
                    type="button"
                    onClick={() => {
                      setExcluirMotivoTipo('');
                      setExcluirMotivoDetalhe('');
                      setExcluirConfirmado(false);
                      setModalAction('EXCLUIR');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-900/60 bg-rose-950/35 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-950/60"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir
                  </button>
                )}
            </div>
          </div>

          {feedback && (
            <div
              role="alert"
              className={`rounded-lg border px-4 py-3 text-xs ${
                feedback.type === 'ok'
                  ? 'border-emerald-900/50 bg-emerald-950/35 text-emerald-300'
                  : 'border-rose-900/50 bg-rose-950/40 text-rose-300'
              }`}
            >
              {feedback.msg}
            </div>
          )}

          {/* Selo de Conferência (somente equipe interna) */}
          {user?.perfil === 'ADMIN' && nota.conferidoPor && (
            <div className="flex items-start gap-3 rounded-xl border border-[#2A6F68]/40 bg-[#151D1C] p-3.5">
              <AdminAvatar
                userId={nota.conferidoPor.id}
                nome={nota.conferidoPor.nome}
                avatarId={
                  nota.conferidoPor.id === user?.id ? user?.preferenciasUi?.avatarId : undefined
                }
                size="sm"
              />
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#E6E7EA]">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#5EA89E]" />
                  Conferida por {nota.conferidoPor.nome}
                </div>
                <div className="mt-0.5 text-xs text-[#9CA1AA]">
                  {nota.conferidoEm
                    ? new Date(nota.conferidoEm).toLocaleString('pt-BR', {
                        timeZone: 'America/Sao_Paulo',
                      })
                    : ''}
                  {nota.conferidoObservacao ? ` · "${nota.conferidoObservacao}"` : ''}
                </div>
              </div>
            </div>
          )}

          {/* Callout interno de Selecionada para Pagamento (nunca exibido ao fornecedor) */}
          {user?.perfil === 'ADMIN' &&
            nota.statusPagamento === 'APRAZADA' &&
            nota.dataPrevisaoPagamento && (
              <div className="flex items-start gap-3 rounded-xl border border-indigo-900/50 bg-indigo-950/30 p-3.5">
                <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
                <div>
                  <div className="text-xs font-semibold text-indigo-200">
                    Selecionada para pagamento em {formatDateBr(nota.dataPrevisaoPagamento)}
                  </div>
                  <p className="mt-0.5 text-xs text-indigo-300/80">
                    Informação interna do setor (não visível ao fornecedor).
                  </p>
                </div>
              </div>
            )}

          {nota.statusPagamento === 'EM_ANALISE_GLOSA' && nota.motivoGlosa && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-900/50 bg-amber-950/30 p-4">
              <FileWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div>
                <div className="text-xs font-semibold text-amber-200">Nota Em Análise</div>
                <p className="mt-0.5 text-xs text-amber-300/90">
                  <strong>Motivo / Referência:</strong> {nota.motivoGlosa}
                </p>
              </div>
            </div>
          )}

          {user?.perfil === 'ADMIN' && nota.analisadaComGlosa && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-900/50 bg-amber-950/25 p-4">
              <FileWarning className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <div className="w-full">
                <div className="text-xs font-semibold text-amber-200">Análise com glosa</div>
                {nota.valorGlosa ? (
                  <div className="mt-2 grid gap-3 text-xs sm:grid-cols-3">
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-amber-300/70">
                        Valor da Nota
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-amber-100">
                        {formatCurrencyBr(nota.valorTotal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-amber-300/70">
                        Valor da Glosa
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-amber-300">
                        {formatCurrencyBr(nota.valorGlosa)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] uppercase tracking-wide text-amber-300/70">
                        Valor Final a Pagar
                      </div>
                      <div className="mt-0.5 font-semibold tabular-nums text-emerald-300">
                        {formatCurrencyBr(nota.valorFinal)}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-amber-300/80">
                    Marcada como analisada com glosa (sem valor de desconto informado).
                  </p>
                )}
              </div>
            </div>
          )}

          {nota.statusPagamento === 'REJEITADA' && nota.motivoRejeicao && (
            <div className="flex items-start gap-3 rounded-xl border border-rose-900/50 bg-rose-950/35 p-4">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div>
                <div className="text-xs font-semibold text-rose-200">Motivo da Rejeição</div>
                <p className="mt-0.5 text-xs text-rose-300">{nota.motivoRejeicao}</p>
              </div>
            </div>
          )}

          {/* Grid de detalhes */}
          <div className="grid gap-5 lg:grid-cols-3">
            <div className="space-y-5 lg:col-span-2">
              <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-5">
                <h2 className="mb-4 text-[11px] font-semibold uppercase tracking-wider text-[#7C818B]">
                  Dados da Cirurgia & Paciente (Acesso Auditado · LGPD)
                </h2>
                <dl className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs text-[#7C818B]">Paciente</dt>
                    <dd className="mt-0.5 text-sm font-medium text-[#F3F4F6]">
                      {nota.paciente || '— (Estoque OPME)'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#7C818B]">Hospital / Unidade</dt>
                    <dd className="mt-0.5 text-sm text-[#D1D5DB]">{nota.hospitalLocal}</dd>
                  </div>
                  {nota.convenio && (
                    <div>
                      <dt className="text-xs text-[#7C818B]">Convênio</dt>
                      <dd className="mt-0.5 text-sm text-[#D1D5DB]">{nota.convenio}</dd>
                    </div>
                  )}
                  {nota.cirurgiao && (
                    <div>
                      <dt className="text-xs text-[#7C818B]">Cirurgião</dt>
                      <dd className="mt-0.5 text-sm text-[#D1D5DB]">{nota.cirurgiao}</dd>
                    </div>
                  )}
                  {nota.dataCirurgia && (
                    <div>
                      <dt className="text-xs text-[#7C818B]">Data da Cirurgia</dt>
                      <dd className="mt-0.5 text-sm text-[#D1D5DB] tabular-nums">
                        {formatDateBr(nota.dataCirurgia)}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-5">
                <h2 className="mb-4 text-[11px] font-semibold uppercase tracking-wider text-[#7C818B]">
                  Dados Fiscais & Financeiros
                </h2>
                <dl className="grid gap-4 sm:grid-cols-3">
                  <div>
                    <dt className="text-xs text-[#7C818B]">Valor Total</dt>
                    <dd className="mt-0.5 text-lg font-semibold text-[#F3F4F6] tabular-nums">
                      {formatCurrencyBr(nota.valorTotal)}
                    </dd>
                  </div>
                  {user?.perfil === 'ADMIN' && (
                    <div>
                      <dt className="text-xs text-[#7C818B]">Valor Final a Pagar</dt>
                      <dd className="mt-0.5 text-lg font-semibold text-emerald-300 tabular-nums">
                        {formatCurrencyBr(nota.valorFinal)}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-xs text-[#7C818B]">Tipo de Nota</dt>
                    <dd className="mt-0.5 text-sm text-[#D1D5DB]">
                      {nota.tipoNota === 'REMESSA' ? 'Remessa em Consignação' : 'Venda Direta'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#7C818B]">Data de Emissão</dt>
                    <dd className="mt-0.5 text-sm text-[#D1D5DB] tabular-nums">
                      {formatDateBr(nota.dataEmissao)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-[#7C818B]">Vencimento</dt>
                    <dd className="mt-0.5 text-sm font-medium text-[#E6E7EA] tabular-nums">
                      {formatDateBr(nota.vencimento)}
                    </dd>
                  </div>
                  {nota.classificacaoNota && (
                    <div>
                      <dt className="text-xs text-[#7C818B]">Classificação</dt>
                      <dd className="mt-0.5 text-sm font-medium text-[#E6E7EA]">
                        {nota.classificacaoNota === 'REPASSE' ? 'Repasse' : 'Venda'}
                      </dd>
                    </div>
                  )}
                  {nota.dataPagamento && (
                    <div>
                      <dt className="text-xs text-[#7C818B]">Data da Liquidação</dt>
                      <dd className="mt-0.5 text-sm font-medium text-emerald-400 tabular-nums">
                        {formatDateBr(nota.dataPagamento)}
                      </dd>
                    </div>
                  )}
                  {nota.chaveAcesso && (
                    <div className="sm:col-span-3">
                      <dt className="text-xs text-[#7C818B]">Chave de Acesso NF-e</dt>
                      <dd className="mt-0.5 break-all font-mono text-xs text-[#9CA1AA]">
                        {nota.chaveAcesso}
                      </dd>
                    </div>
                  )}
                  {nota.observacoes && (
                    <div className="sm:col-span-3">
                      <dt className="text-xs text-[#7C818B]">Materiais OPME / Observações</dt>
                      <dd className="mt-0.5 text-sm text-[#D1D5DB]">{nota.observacoes}</dd>
                    </div>
                  )}
                </dl>
              </div>

              {/* Card em cascata: Itens + Quantidades */}
              {(() => {
                const itens = nota.itens ?? [];
                const totalQtd = itens.reduce((acc, it) => acc + (it.quantidade || 0), 0);
                return (
                  <div className="overflow-hidden rounded-xl border border-[#25272B] bg-[#18191B]">
                    <button
                      type="button"
                      aria-expanded={itensExpanded}
                      onClick={() => setItensExpanded((v) => !v)}
                      className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition hover:bg-[#1E2024]"
                    >
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#2A6F68]/20 text-[#5EA89E] ring-1 ring-[#2A6F68]/35">
                          <Package className="h-3.5 w-3.5" />
                        </span>
                        <div>
                          <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#E6E7EA]">
                            Itens &amp; Quantidades da Conta
                          </h2>
                          <p className="mt-0.5 text-xs text-[#7C818B]">
                            {itens.length > 0
                              ? `${itens.length} ${itens.length === 1 ? 'item' : 'itens'} · ${totalQtd} ${totalQtd === 1 ? 'unidade' : 'unidades'}`
                              : 'Nenhum item detalhado identificado'}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {itens.length > 0 && (
                          <span className="rounded-full border border-[#2A6F68]/40 bg-[#1B2B29]/70 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[#7CC4BA]">
                            {totalQtd} un.
                          </span>
                        )}
                        <ChevronDown
                          className={`h-4 w-4 text-[#7C818B] transition-transform duration-200 ${
                            itensExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </div>
                    </button>

                    {itensExpanded && (
                      <div className="border-t border-[#25272B] bg-[#141517]">
                        {itens.length === 0 ? (
                          <div className="px-5 py-4 text-xs text-[#7C818B]">
                            Não há itens estruturados para esta conta. Anexe o PDF da DANFE para extração automática.
                          </div>
                        ) : (
                          <>
                            <div className="divide-y divide-[#222428]">
                              {itens.map((item, idx) => (
                                <div
                                  key={`${item.codigo || item.descricao}-${idx}`}
                                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="font-medium text-[#E6E7EA]">
                                      {item.descricao}
                                    </div>
                                    {item.anvisa && (
                                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#7C818B]">
                                        <span className="rounded border border-[#2A2C32] bg-[#18191B] px-1.5 py-0.5 font-mono text-[#9CA1AA]">
                                          ANVISA {item.anvisa}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-4">
                                    <span className="rounded-md border border-[#2A6F68]/40 bg-[#1B2B29]/50 px-2.5 py-1 text-xs font-semibold tabular-nums text-[#7CC4BA]">
                                      {item.quantidade} {item.unidade || 'UN'}
                                    </span>
                                    {(item.valorTotal || item.valorUnitario) && (
                                      <div className="text-right tabular-nums">
                                        {item.valorTotal && (
                                          <div className="text-xs font-semibold text-[#E6E7EA]">
                                            {formatCurrencyBr(item.valorTotal)}
                                          </div>
                                        )}
                                        {item.valorUnitario && (
                                          <div className="text-[11px] text-[#7C818B]">
                                            {formatCurrencyBr(item.valorUnitario)} / un.
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              ))}
                            </div>
                            <div className="flex items-center justify-between border-t border-[#25272B] bg-[#161719] px-5 py-2.5 text-xs text-[#9CA1AA]">
                              <span>
                                Total: <strong className="text-[#E6E7EA]">{itens.length}</strong>{' '}
                                {itens.length === 1 ? 'item' : 'itens'}
                              </span>
                              <span className="tabular-nums">
                                Quantidade total:{' '}
                                <strong className="text-[#7CC4BA]">{totalQtd}</strong>
                              </span>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Observações / Comentários */}
              <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-5">
                <h2 className="mb-4 text-[11px] font-semibold uppercase tracking-wider text-[#7C818B]">
                  Observações
                </h2>
                {observacoes.length === 0 ? (
                  <p className="text-xs text-[#7C818B]">Nenhuma observação registrada.</p>
                ) : (
                  <ul className="space-y-3">
                    {observacoes.map((obs) => (
                      <li
                        key={obs.id}
                        className="rounded-lg border border-[#25272B] bg-[#141517] px-3.5 py-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#E6E7EA]">
                            {obs.autor.perfil === 'ADMIN' && (
                              <AdminAvatar
                                userId={obs.autor.id}
                                nome={obs.autor.nome}
                                avatarId={
                                  obs.autor.id === user?.id
                                    ? user?.preferenciasUi?.avatarId
                                    : undefined
                                }
                                size="xs"
                              />
                            )}
                            <span>{obs.autor.nome}</span>
                            <span className="text-[10px] font-medium uppercase tracking-wide text-[#6E737D]">
                              {obs.autor.perfil === 'ADMIN' ? 'Equipe OPME' : 'Fornecedor'}
                            </span>
                          </span>
                          <span className="text-[10px] text-[#6E737D]">
                            {new Date(obs.criadoEm).toLocaleString('pt-BR', {
                              timeZone: 'America/Sao_Paulo',
                            })}
                          </span>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap text-sm text-[#D1D5DB]">
                          {obs.texto}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}

                <form onSubmit={enviarObservacao} className="mt-4 space-y-2">
                  <textarea
                    value={obsTexto}
                    onChange={(e) => setObsTexto(e.target.value)}
                    maxLength={1000}
                    rows={3}
                    placeholder="Adicionar observação para o setor OPME (opcional)"
                    className="w-full rounded-lg border border-[#2A2C32] bg-[#131416] px-3 py-2 text-sm text-[#E6E7EA] placeholder-[#6E737D] focus:border-[#5EA89E] focus:outline-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={sendingObs || !obsTexto.trim()}
                      className="rounded-lg bg-[#2A6F68] px-4 py-2 text-xs font-medium text-white hover:bg-[#33827A] disabled:opacity-60"
                    >
                      {sendingObs ? 'Enviando...' : 'Enviar'}
                    </button>
                  </div>
                </form>
              </div>
            </div>

            {/* Coluna direita: Histórico da nota + Registro de inserção e edições */}
            <div className="space-y-4">
              <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-5 shadow-[0_2px_10px_rgba(0,0,0,0.22)]">
                <div className="mb-4 flex items-center justify-between gap-2 border-b border-[#25272B] pb-3">
                  <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#9CA1AA] drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]">
                    <History className="h-3.5 w-3.5 text-[#5EA89E]" />
                    Histórico da nota
                  </div>
                  <span className="rounded-full border border-[#2A2C32] bg-[#131416] px-2 py-0.5 text-[10px] font-medium text-[#7C818B]">
                    {history.length} evento{history.length === 1 ? '' : 's'}
                  </span>
                </div>
                {history.length === 0 ? (
                  <p className="text-xs text-[#7C818B]">Nenhum evento registrado.</p>
                ) : (
                  <ol className="relative space-y-4 pl-5 before:absolute before:bottom-1 before:left-[5px] before:top-1.5 before:w-px before:bg-[#2A2C32]">
                    {history.map((h) => {
                      const meta = getAcaoMeta(h.acao);
                      return (
                        <li key={h.id} className="relative text-xs">
                          <span
                            aria-hidden="true"
                            className={`absolute -left-5 top-1 h-2.5 w-2.5 rounded-full ring-4 ${meta.dotCls}`}
                          />
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-semibold text-[#F1F2F4]">{meta.label}</span>
                            <span className="text-[10px] tabular-nums text-[#7C818B]">
                              {new Date(h.criadoEm).toLocaleString('pt-BR', {
                                timeZone: 'America/Sao_Paulo',
                              })}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#8E939E]">
                            {h.usuario.perfil === 'ADMIN' && (
                              <AdminAvatar
                                userId={h.usuario.id}
                                nome={h.usuario.nome}
                                avatarId={
                                  h.usuario.id === user?.id
                                    ? user?.preferenciasUi?.avatarId
                                    : undefined
                                }
                                isGestor={h.usuario.isGestor}
                                size="xs"
                              />
                            )}
                            <span className="font-medium text-[#B8BCC6]">{h.usuario.nome}</span>
                            <span className="rounded border border-[#2A2C32] bg-[#131416] px-1.5 py-0.5 text-[10px] text-[#7C818B]">
                              {h.usuario.perfil === 'ADMIN' ? 'Equipe' : 'Fornecedor'}
                            </span>
                          </div>
                          {typeof h.detalhe?.de === 'string' && typeof h.detalhe?.para === 'string' && (
                            <div className="mt-1.5 inline-flex flex-wrap items-center gap-1.5 rounded-md border border-[#2A2C32] bg-[#131416] px-2 py-1 text-[11px]">
                              <span className="text-[#9CA1AA]">
                                {STATUS_LABELS[h.detalhe.de] ?? h.detalhe.de}
                              </span>
                              <span className="text-[#5E636E]">→</span>
                              <strong className="font-semibold text-[#F1F2F4]">
                                {STATUS_LABELS[h.detalhe.para] ?? h.detalhe.para}
                              </strong>
                            </div>
                          )}
                          {(typeof h.detalhe?.texto === 'string' && h.detalhe.texto
                            ? h.detalhe.texto
                            : typeof h.detalhe?.preview === 'string' && h.detalhe.preview
                              ? h.detalhe.preview
                              : null) && (
                            <p className="mt-1.5 rounded-md border border-amber-900/40 bg-amber-950/20 px-2.5 py-1.5 text-[11px] text-amber-200/90">
                              &ldquo;
                              {typeof h.detalhe?.texto === 'string' && h.detalhe.texto
                                ? h.detalhe.texto
                                : String(h.detalhe?.preview)}
                              &rdquo;
                            </p>
                          )}
                          {typeof h.detalhe?.dataPrevisaoPagamento === 'string' && (
                            <div className="mt-1 text-[11px] text-indigo-300">
                              Previsão de pagamento: {formatDateBr(h.detalhe.dataPrevisaoPagamento)}
                            </div>
                          )}
                          {typeof h.detalhe?.motivoGlosa === 'string' && (
                            <div className="mt-1 text-[11px] text-amber-300">
                              Análise: {h.detalhe.motivoGlosa}
                            </div>
                          )}
                          {typeof h.detalhe?.motivoRejeicao === 'string' && (
                            <div className="mt-1 text-[11px] text-rose-300">
                              Motivo: {h.detalhe.motivoRejeicao}
                            </div>
                          )}
                          {typeof h.detalhe?.conferidoObservacao === 'string' && (
                            <div className="mt-1 text-[11px] text-[#7CC4BA]">
                              Obs.: {h.detalhe.conferidoObservacao}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>

              {/* Registro de inserção e edições (Atendimento / Classificação) */}
              <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-5 shadow-[0_2px_10px_rgba(0,0,0,0.22)]">
                <div className="mb-4 flex items-center justify-between gap-2 border-b border-[#25272B] pb-3">
                  <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#9CA1AA] drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)]">
                    <History className="h-3.5 w-3.5 text-[#5EA89E]" />
                    Inserção e alterações
                  </div>
                  <span className="rounded-full border border-[#2A2C32] bg-[#131416] px-2 py-0.5 text-[10px] font-medium text-[#7C818B]">
                    Atendimento · Tipo
                  </span>
                </div>
                {opHistory.length === 0 ? (
                  <p className="text-xs text-[#7C818B]">Nenhum registro de inserção ou edição.</p>
                ) : (
                  <ol className="relative space-y-4 pl-5 before:absolute before:bottom-1 before:left-[5px] before:top-1.5 before:w-px before:bg-[#2A6F68]/40">
                    {opHistory.map((h) => {
                      const fmtClass = (v: unknown) =>
                        v === 'REPASSE' ? 'Repasse' : v === 'VENDA' ? 'Venda' : 'Não informado';
                      const meta = getAcaoMeta(h.acao);
                      return (
                        <li key={h.id} className="relative text-xs">
                          <span
                            aria-hidden="true"
                            className={`absolute -left-5 top-1 h-2.5 w-2.5 rounded-full ring-4 ${meta.dotCls}`}
                          />
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="font-semibold text-[#F1F2F4]">{meta.label}</span>
                            <span className="text-[10px] tabular-nums text-[#7C818B]">
                              {new Date(h.criadoEm).toLocaleString('pt-BR', {
                                timeZone: 'America/Sao_Paulo',
                              })}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-[#8E939E]">
                            <span className="font-medium text-[#B8BCC6]">{h.usuario.nome}</span>
                            <span className="rounded border border-[#2A2C32] bg-[#131416] px-1.5 py-0.5 text-[10px] text-[#7C818B]">
                              {h.usuario.perfil === 'ADMIN' ? 'Equipe' : 'Fornecedor'}
                            </span>
                          </div>
                          {h.acao === 'NOTA_INSERCAO_REGISTRO' ? (
                            <div className="mt-1.5 grid gap-1 rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-1.5 text-[11px] text-[#9CA1AA]">
                              <div className="flex items-center justify-between gap-2">
                                <span>Atendimento</span>
                                <strong className="font-mono text-[#E6E7EA]">
                                  {typeof h.detalhe?.atendimentoCodigo === 'string' && h.detalhe.atendimentoCodigo
                                    ? h.detalhe.atendimentoCodigo
                                    : '—'}
                                </strong>
                              </div>
                              <div className="flex items-center justify-between gap-2">
                                <span>Classificação</span>
                                <strong className="text-[#E6E7EA]">
                                  {fmtClass(h.detalhe?.classificacaoNota)}
                                </strong>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-1.5 grid gap-1 rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-1.5 text-[11px] text-[#9CA1AA]">
                              {'atendimentoNovo' in (h.detalhe ?? {}) && (
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span>Atendimento</span>
                                  <span>
                                    <span className="font-mono">
                                      {(h.detalhe?.atendimentoAnterior as string) || '—'}
                                    </span>{' '}
                                    →{' '}
                                    <strong className="font-mono text-[#E6E7EA]">
                                      {(h.detalhe?.atendimentoNovo as string) || '—'}
                                    </strong>
                                  </span>
                                </div>
                              )}
                              {'classificacaoNova' in (h.detalhe ?? {}) && (
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span>Classificação</span>
                                  <span>
                                    {fmtClass(h.detalhe?.classificacaoAnterior)} →{' '}
                                    <strong className="text-[#E6E7EA]">
                                      {fmtClass(h.detalhe?.classificacaoNova)}
                                    </strong>
                                  </span>
                                </div>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Selecionar para Pagamento (interno) */}
      {modalAction === 'APRAZAR' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              changeStatus(
                { status: 'APRAZADA', dataPrevisaoPagamento: dataPrevisao },
                `Nota selecionada para pagamento em ${formatDateBr(dataPrevisao)}.`,
              );
            }}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[#2A2C32] bg-[#18191B] p-6"
          >
            <h3 className="text-base font-semibold text-[#F3F4F6]">Aprazar para Pagamento</h3>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              Confirma que a nota foi analisada/aprovada e define a data prevista de pagamento (controle interno).
            </p>
            <div className="mt-4">
              <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">
                Data Prevista *
              </label>
              <input
                type="date"
                required
                min={todaySaoPaulo()}
                value={dataPrevisao}
                onChange={(e) => setDataPrevisao(e.target.value)}
                className={modalInputCls}
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAction(null)}
                className="rounded-lg border border-[#2A2C32] bg-[#131416] px-4 py-2 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#2A6F68] px-4 py-2 text-xs font-medium text-white hover:bg-[#33827A] disabled:opacity-60"
              >
                {busy ? 'Salvando...' : 'Confirmar'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Em Análise */}
      {modalAction === 'GLOSA' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const motivoTrim = motivo.trim();
              changeStatus(
                { status: 'EM_ANALISE_GLOSA', ...(motivoTrim ? { motivo: motivoTrim } : {}) },
                'Nota marcada como Em Análise.',
              );
            }}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[#2A2C32] bg-[#18191B] p-6"
          >
            <h3 className="text-base font-semibold text-[#F3F4F6]">Marcar como Em Análise</h3>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              Opcional: informe o motivo ou a referência do que será analisado nesta nota.
            </p>
            <textarea
              rows={3}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex: Conferindo itens vs folha de sala / aguardando retorno do convênio / ref. lote..."
              className={`mt-4 ${modalInputCls}`}
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAction(null)}
                className="rounded-lg border border-[#2A2C32] bg-[#131416] px-4 py-2 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-amber-700 px-4 py-2 text-xs font-medium text-white hover:bg-amber-600 disabled:opacity-60"
              >
                {busy ? 'Salvando...' : 'Confirmar Em Análise'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Glosa do Material */}
      {modalAction === 'GLOSA_MATERIAL' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveGlosa}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[#2A2C32] bg-[#18191B] p-6"
          >
            <h3 className="text-base font-semibold text-[#F3F4F6]">Glosa do Material</h3>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              Marque quando a nota foi analisada com glosa. Opcionalmente, marque para informar o
              valor descontado.
            </p>
            <label className="mt-4 flex cursor-pointer items-center gap-2 text-sm text-[#E6E7EA]">
              <input
                type="checkbox"
                checked={glosaFlag}
                onChange={(e) => {
                  setGlosaFlag(e.target.checked);
                  if (!e.target.checked) {
                    setGlosaInserirValor(false);
                    setGlosaValor('');
                  }
                }}
                className="h-4 w-4 accent-amber-600"
              />
              Analisado com glosa
            </label>
            {glosaFlag && (
              <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-[#D1D5DB]">
                <input
                  type="checkbox"
                  checked={glosaInserirValor}
                  onChange={(e) => {
                    setGlosaInserirValor(e.target.checked);
                    if (!e.target.checked) setGlosaValor('');
                  }}
                  className="h-4 w-4 accent-amber-600"
                />
                Inserir valor de glosa
              </label>
            )}
            {glosaFlag && glosaInserirValor && (
              <div className="mt-3">
                <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">
                  Valor da glosa (R$) *
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={glosaValor}
                  onChange={(e) => setGlosaValor(e.target.value)}
                  placeholder="0,00"
                  className={modalInputCls}
                />
                <p className="mt-1.5 text-[11px] text-[#7C818B]">
                  Valor final a pagar = valor da nota − valor da glosa
                </p>
              </div>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAction(null)}
                className="rounded-lg border border-[#2A2C32] bg-[#131416] px-4 py-2 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-amber-700 px-4 py-2 text-xs font-medium text-white hover:bg-amber-600 disabled:opacity-60"
              >
                {busy ? 'Salvando...' : 'Salvar glosa'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Rejeição */}
      {modalAction === 'REJEITAR' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              changeStatus(
                { status: 'REJEITADA', motivo },
                'Nota rejeitada e fornecedor sinalizado.',
              );
            }}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[#2A2C32] bg-[#18191B] p-6"
          >
            <h3 className="text-base font-semibold text-[#F3F4F6]">Rejeitar Nota Fiscal</h3>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              Informe o motivo da rejeição. Ele será exibido ao fornecedor para correção.
            </p>
            <textarea
              required
              rows={3}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Ex: Divergência no valor ou na guia autorizada pelo convênio..."
              className={`mt-4 ${modalInputCls}`}
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAction(null)}
                className="rounded-lg border border-[#2A2C32] bg-[#131416] px-4 py-2 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-medium text-white hover:bg-rose-600 disabled:opacity-60"
              >
                {busy ? 'Rejeitando...' : 'Confirmar Rejeição'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Pagamento */}
      {modalAction === 'PAGAR' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              changeStatus(
                { status: 'PAGA', dataPagamento },
                'Liquidação registrada. Nota agora é imutável.',
              );
            }}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[#2A2C32] bg-[#18191B] p-6"
          >
            <h3 className="text-base font-semibold text-[#F3F4F6]">Registrar Liquidação</h3>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              Após marcada como <strong className="text-[#E6E7EA]">Liquidado</strong>, os dados financeiros
              tornam-se imutáveis.
            </p>
            <div className="mt-4">
              <label htmlFor="dataPagamento" className="mb-1 block text-xs font-medium text-[#9CA1AA]">
                Data da Liquidação *
              </label>
              <input
                id="dataPagamento"
                type="date"
                required
                value={dataPagamento}
                onChange={(e) => setDataPagamento(e.target.value)}
                className={modalInputCls}
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAction(null)}
                className="rounded-lg border border-[#2A2C32] bg-[#131416] px-4 py-2 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-600 disabled:opacity-60"
              >
                {busy ? 'Registrando...' : 'Confirmar Liquidação'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Conferência */}
      {modalAction === 'CONFERIR' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleConferirGestor}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[#2A2C32] bg-[#18191B] p-6"
          >
            <h3 className="flex items-center gap-2 text-base font-semibold text-[#F3F4F6]">
              <ShieldCheck className="h-4 w-4 text-[#5EA89E]" />
              Marcar como Conferida
            </h3>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              Registra que esta nota foi revisada por <strong className="text-[#E6E7EA]">{user?.nome}</strong>{' '}
              (visível apenas para a equipe interna).
            </p>
            <textarea
              rows={3}
              value={obsConferencia}
              onChange={(e) => setObsConferencia(e.target.value)}
              placeholder="Observação opcional (ex: Confirmado com a tesouraria / comprovante verificado)"
              className={`mt-4 ${modalInputCls}`}
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAction(null)}
                className="rounded-lg border border-[#2A2C32] bg-[#131416] px-4 py-2 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#2A6F68] px-4 py-2 text-xs font-medium text-white hover:bg-[#33827A] disabled:opacity-60"
              >
                {busy ? 'Confirmando...' : 'Marcar como Conferida'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Edição / Reenvio */}
      {modalAction === 'EDITAR' && nota && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleSaveEditOrReenvio}
            className="my-8 w-full max-w-2xl rounded-xl border border-[#2A2C32] bg-[#18191B] p-6"
          >
            <h3 className="text-base font-semibold text-[#F3F4F6]">
              {nota.statusPagamento === 'REJEITADA'
                ? 'Corrigir e Reenviar Nota Rejeitada'
                : 'Editar Nota Fiscal Pendente'}
            </h3>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {[
                ['hospitalLocal', 'Hospital / Unidade', 'text'],
                ['paciente', 'Paciente', 'text'],
                ['atendimentoCodigo', 'Atendimento', 'text'],
                ['convenio', 'Convênio', 'text'],
                ['numeroGuia', 'Nº Guia (opcional)', 'text'],
                ['cirurgiao', 'Cirurgião', 'text'],
                ['dataCirurgia', 'Data Cirurgia', 'date'],
                ['serieNfe', 'Série NF-e', 'text'],
                ['numeroNfe', 'Número NF-e', 'text'],
                ['dataEmissao', 'Data Emissão', 'date'],
                ['valorTotal', 'Valor Total (R$)', 'text'],
                ['vencimento', 'Vencimento', 'date'],
                ['mesReferencia', 'Mês Referência', 'month'],
              ].map(([key, label, type]) => (
                <div key={key}>
                  <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">{label}</label>
                  <input
                    type={type}
                    required={
                      ![
                        'paciente',
                        'atendimentoCodigo',
                        'convenio',
                        'numeroGuia',
                        'cirurgiao',
                        'dataCirurgia',
                      ].includes(key)
                    }
                    value={editForm[key] || ''}
                    onChange={(e) => setEditForm((p) => ({ ...p, [key]: e.target.value }))}
                    className={modalInputCls}
                  />
                </div>
              ))}
              <div className="sm:col-span-2">
                <span className="mb-1 block text-xs font-medium text-[#9CA1AA]">
                  Classificação (opcional — Repasse ou Venda)
                </span>
                <div className="flex flex-wrap items-center gap-4 rounded-lg border border-[#2A2C32] bg-[#131416] px-3 py-2">
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#E6E7EA]">
                    <input
                      type="checkbox"
                      checked={editForm.classificacaoNota === 'REPASSE'}
                      onChange={(e) =>
                        setEditForm((p) => ({
                          ...p,
                          classificacaoNota: e.target.checked ? 'REPASSE' : '',
                        }))
                      }
                      className="h-4 w-4 accent-[#2A6F68]"
                    />
                    Repasse
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#E6E7EA]">
                    <input
                      type="checkbox"
                      checked={editForm.classificacaoNota === 'VENDA'}
                      onChange={(e) =>
                        setEditForm((p) => ({
                          ...p,
                          classificacaoNota: e.target.checked ? 'VENDA' : '',
                        }))
                      }
                      className="h-4 w-4 accent-[#2A6F68]"
                    />
                    Venda
                  </label>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">Observações</label>
                <input
                  value={editForm.observacoes || ''}
                  onChange={(e) => setEditForm((p) => ({ ...p, observacoes: e.target.value }))}
                  className={modalInputCls}
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAction(null)}
                className="rounded-lg border border-[#2A2C32] bg-[#131416] px-4 py-2 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#2A6F68] px-4 py-2 text-xs font-medium text-white hover:bg-[#33827A] disabled:opacity-60"
              >
                {busy
                  ? 'Salvando...'
                  : nota.statusPagamento === 'REJEITADA'
                    ? 'Reenviar para Análise'
                    : 'Salvar Alterações'}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Modal Excluir Nota (Inativação) */}
      {modalAction === 'EXCLUIR' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!excluirConfirmado || !excluirMotivoTipo || excluirMotivoDetalhe.trim().length < 5) {
                return;
              }
              setBusy(true);
              setFeedback(null);
              try {
                await apiFetch(`/notas/${id}/excluir`, {
                  method: 'POST',
                  body: {
                    confirmado: true,
                    motivoTipo: excluirMotivoTipo,
                    motivoDetalhe: excluirMotivoDetalhe.trim(),
                  },
                });
                invalidateApiCache('/notas');
                invalidateApiCache('/dashboard');
                router.push('/notas');
              } catch (err) {
                setModalAction(null);
                setFeedback({
                  type: 'err',
                  msg: err instanceof ApiError ? err.message : 'Erro ao excluir a nota fiscal.',
                });
              } finally {
                setBusy(false);
              }
            }}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-rose-900/50 bg-[#18191B] p-6"
          >
            <h3 className="text-base font-semibold text-[#F3F4F6]">Excluir Nota Fiscal</h3>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              A nota será inativada e ocultada das listagens e relatórios (mantida no banco para
              auditoria e limpeza futura).
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">
                  Motivo da exclusão *
                </label>
                <select
                  required
                  value={excluirMotivoTipo}
                  onChange={(e) => setExcluirMotivoTipo(e.target.value as MotivoExclusaoNota | '')}
                  className={modalInputCls}
                >
                  <option value="">Selecione o motivo...</option>
                  {MOTIVOS_EXCLUSAO_NOTA.map((k) => (
                    <option key={k} value={k}>
                      {MOTIVO_EXCLUSAO_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">
                  Descrição do motivo *
                </label>
                <textarea
                  required
                  minLength={5}
                  maxLength={500}
                  rows={3}
                  value={excluirMotivoDetalhe}
                  onChange={(e) => setExcluirMotivoDetalhe(e.target.value)}
                  placeholder="Descreva o motivo da inclusão errada (mínimo 5 caracteres)..."
                  className={modalInputCls}
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-rose-900/40 bg-rose-950/25 p-3 text-xs text-rose-200">
                <input
                  type="checkbox"
                  checked={excluirConfirmado}
                  onChange={(e) => setExcluirConfirmado(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-rose-600"
                />
                <span>
                  Confirmo que desejo excluir (inativar) esta nota fiscal por inclusão incorreta.
                </span>
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalAction(null)}
                className="rounded-lg border border-[#2A2C32] bg-[#131416] px-4 py-2 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  busy ||
                  !excluirConfirmado ||
                  !excluirMotivoTipo ||
                  excluirMotivoDetalhe.trim().length < 5
                }
                className="rounded-lg bg-rose-700 px-4 py-2 text-xs font-medium text-white hover:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? 'Excluindo...' : 'Confirmar Exclusão'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
