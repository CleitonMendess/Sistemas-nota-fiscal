'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarClock,
  CheckCircle2,
  Clock,
  Columns3,
  DollarSign,
  FileClock,
  FileText,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { currentMonthSaoPaulo, formatCurrencyBr, formatDateBr } from '@opme/shared';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch, apiFetchCached, prefetchNotaDetail } from '@/lib/api';

interface DashboardResumo {
  mesReferencia: string;
  aPagar: { valor: string; quantidade: number };
  pago: { valor: string; quantidade: number };
  contagemPorStatus: {
    PENDENTE: number;
    APROVADA: number;
    APRAZADA: number;
    EM_ANALISE_GLOSA: number;
    PAGA: number;
    REJEITADA: number;
  };
  aguardandoConferenciaGestor: number;
  alertasVencimento: {
    vencidas: { valor: string; quantidade: number };
    vencendo7Dias: { valor: string; quantidade: number };
  };
}

interface NotaRow {
  id: string;
  serieNfe: string;
  numeroNfe: string;
  tipoNota: string;
  fornecedor: { id: string; razaoSocial: string };
  paciente: string | null;
  convenio: string | null;
  numeroGuia: string | null;
  dataCirurgia: string | null;
  dataEmissao: string;
  valorTotal: string;
  vencimento: string;
  dataPrevisaoPagamento: string | null;
  vencida: boolean;
  mesReferencia: string;
  statusPagamento: string;
  hasPdf: boolean;
  conferidoPor: { id: string; nome: string } | null;
}

interface EmpresaOption {
  id: string;
  razaoSocial: string;
}

type ColumnKey =
  | 'dataEmissao'
  | 'dataCirurgia'
  | 'numeroNfe'
  | 'fornecedor'
  | 'paciente'
  | 'valorTotal'
  | 'vencimento'
  | 'statusPagamento';

const ALL_COLUMNS: {
  key: ColumnKey;
  label: string;
  sortable?: 'dataEmissao' | 'dataCirurgia' | 'vencimento' | 'valorTotal';
  align?: 'right';
}[] = [
  { key: 'dataEmissao', label: 'Emissão', sortable: 'dataEmissao' },
  { key: 'dataCirurgia', label: 'Cirurgia', sortable: 'dataCirurgia' },
  { key: 'numeroNfe', label: 'NF-e' },
  { key: 'fornecedor', label: 'Fornecedor' },
  { key: 'paciente', label: 'Paciente / Convênio' },
  { key: 'valorTotal', label: 'Valor', sortable: 'valorTotal', align: 'right' },
  { key: 'vencimento', label: 'Vencimento', sortable: 'vencimento' },
  { key: 'statusPagamento', label: 'Status' },
];

const INPUT_CLS =
  'rounded-md border border-[#DEDED8] bg-white px-2.5 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:border-brand-700 focus:outline-none dark:border-[#2C2E33] dark:bg-[#131416] dark:text-[#E6E7EA] dark:placeholder:text-[#6B707A]';

export default function HomeDashboardPage() {
  const { user, savePreferences } = useAuth();

  const [busca, setBusca] = useState('');
  const [debouncedBusca, setDebouncedBusca] = useState('');
  const [fornecedorId, setFornecedorId] = useState('');
  const [status, setStatus] = useState('');
  const [dataEmissaoInicio, setDataEmissaoInicio] = useState('');
  const [dataEmissaoFim, setDataEmissaoFim] = useState('');
  const [vencimentoStatus, setVencimentoStatus] = useState('');
  const [conferida, setConferida] = useState('');
  const [sortBy, setSortBy] = useState<'dataEmissao' | 'dataCirurgia' | 'vencimento' | 'valorTotal'>(
    'dataEmissao',
  );
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [columnsOrder, setColumnsOrder] = useState<ColumnKey[]>(ALL_COLUMNS.map((c) => c.key));
  const [hiddenColumns, setHiddenColumns] = useState<ColumnKey[]>([]);
  const [showColModal, setShowColModal] = useState(false);
  const [savingCols, setSavingCols] = useState(false);

  const [fornecedores, setFornecedores] = useState<EmpresaOption[]>([]);
  const [resumo, setResumo] = useState<DashboardResumo | null>(null);
  const [notas, setNotas] = useState<NotaRow[]>([]);
  const [meta, setMeta] = useState({ page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const p = user?.preferenciasUi;
    if (!p) return;
    if (Array.isArray(p.homeColumnsOrder) && p.homeColumnsOrder.length > 0) {
      const valid = p.homeColumnsOrder.filter((k): k is ColumnKey =>
        ALL_COLUMNS.some((c) => c.key === k),
      );
      const missing = ALL_COLUMNS.map((c) => c.key).filter((k) => !valid.includes(k));
      setColumnsOrder([...valid, ...missing]);
    }
    if (Array.isArray(p.homeHiddenColumns)) {
      setHiddenColumns(
        p.homeHiddenColumns.filter((k): k is ColumnKey => ALL_COLUMNS.some((c) => c.key === k)),
      );
    }
    if (p.homeDefaultSortBy) setSortBy(p.homeDefaultSortBy);
    if (p.homeDefaultOrder) setOrder(p.homeDefaultOrder);
  }, [user?.preferenciasUi]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedBusca(busca), 250);
    return () => clearTimeout(timer);
  }, [busca]);

  useEffect(() => {
    if (user?.perfil === 'ADMIN') {
      apiFetchCached<{ data: EmpresaOption[] }>('/empresas?tipo=FORNECEDOR&limit=100', 60_000)
        .then((res) => setFornecedores(res.data))
        .catch(() => {});
    }
  }, [user?.perfil]);

  const hasActiveFilters = Boolean(
    busca.trim() ||
      fornecedorId ||
      status ||
      dataEmissaoInicio ||
      dataEmissaoFim ||
      vencimentoStatus ||
      conferida,
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    const sharedParams = new URLSearchParams();
    if (debouncedBusca.trim()) sharedParams.set('busca', debouncedBusca.trim());
    if (fornecedorId) sharedParams.set('fornecedorId', fornecedorId);
    if (status) sharedParams.set('status', status);
    if (dataEmissaoInicio) sharedParams.set('dataEmissaoInicio', dataEmissaoInicio);
    if (dataEmissaoFim) sharedParams.set('dataEmissaoFim', dataEmissaoFim);
    if (conferida) sharedParams.set('conferida', conferida);

    const listParams = new URLSearchParams(sharedParams);
    if (vencimentoStatus) listParams.set('vencimentoStatus', vencimentoStatus);
    listParams.set('sortBy', sortBy);
    listParams.set('order', order);
    listParams.set('page', String(page));
    listParams.set('limit', '25');

    try {
      const [resData, notasData] = await Promise.all([
        apiFetch<DashboardResumo>(`/dashboard/resumo?${sharedParams.toString()}`),
        apiFetch<{
          data: NotaRow[];
          meta: { page: number; total: number; totalPages: number };
        }>(`/notas?${listParams.toString()}`),
      ]);
      setResumo(resData);
      setNotas(notasData.data);
      setMeta(notasData.meta);
    } finally {
      setLoading(false);
    }
  }, [
    debouncedBusca,
    fornecedorId,
    status,
    dataEmissaoInicio,
    dataEmissaoFim,
    vencimentoStatus,
    conferida,
    sortBy,
    order,
    page,
  ]);

  useEffect(() => {
    if (user?.perfil === 'ADMIN') loadData();
  }, [user?.perfil, loadData]);

  const visibleColumns = useMemo(
    () =>
      columnsOrder
        .filter((k) => !hiddenColumns.includes(k))
        .map((k) => ALL_COLUMNS.find((c) => c.key === k)!)
        .filter(Boolean),
    [columnsOrder, hiddenColumns],
  );

  const toggleSort = (col: 'dataEmissao' | 'dataCirurgia' | 'vencimento' | 'valorTotal') => {
    if (sortBy === col) {
      setOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setOrder('desc');
    }
    setPage(1);
  };

  const clearFilters = () => {
    setBusca('');
    setFornecedorId('');
    setStatus('');
    setDataEmissaoInicio('');
    setDataEmissaoFim('');
    setVencimentoStatus('');
    setConferida('');
    setPage(1);
  };

  const moveCol = (index: number, dir: -1 | 1) => {
    const next = [...columnsOrder];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setColumnsOrder(next);
  };

  const toggleHidden = (key: ColumnKey) => {
    setHiddenColumns((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const persistColumns = async () => {
    setSavingCols(true);
    try {
      await savePreferences({
        homeColumnsOrder: columnsOrder,
        homeHiddenColumns: hiddenColumns,
        homeDefaultSortBy: sortBy,
        homeDefaultOrder: order,
      });
      setShowColModal(false);
    } finally {
      setSavingCols(false);
    }
  };

  const renderCell = (n: NotaRow, key: ColumnKey) => {
    switch (key) {
      case 'dataEmissao':
        return (
          <span className="whitespace-nowrap font-medium tabular-nums text-slate-800 dark:text-[#E6E7EA]">
            {formatDateBr(n.dataEmissao)}
          </span>
        );
      case 'dataCirurgia':
        return (
          <span className="whitespace-nowrap tabular-nums text-slate-600 dark:text-[#9CA1AA]">
            {n.dataCirurgia ? formatDateBr(n.dataCirurgia) : '—'}
          </span>
        );
      case 'numeroNfe':
        return (
          <div className="whitespace-nowrap">
            <div className="flex items-center gap-1.5">
              <Link
                href={`/notas/${n.id}`}
                onMouseEnter={() => prefetchNotaDetail(n.id)}
                className="font-semibold tabular-nums text-brand-700 hover:underline dark:text-[#5EA89E]"
              >
                {n.numeroNfe}
              </Link>
              <span className="text-[11px] text-slate-400 dark:text-[#6B707A]">S.{n.serieNfe}</span>
              {n.hasPdf && (
                <span title="PDF anexado" className="text-brand-700 dark:text-[#5EA89E]">
                  <FileText className="h-3.5 w-3.5" />
                </span>
              )}
            </div>
          </div>
        );
      case 'fornecedor':
        return (
          <div
            className="max-w-[200px] truncate text-slate-700 dark:text-[#C9CCD1]"
            title={n.fornecedor.razaoSocial}
          >
            {n.fornecedor.razaoSocial}
          </div>
        );
      case 'paciente':
        return n.paciente ? (
          <div className="max-w-[210px]">
            <div
              className="truncate font-medium text-slate-800 dark:text-[#E6E7EA]"
              title={n.paciente}
            >
              {n.paciente}
            </div>
            {n.convenio && (
              <div className="truncate text-[11px] text-slate-500 dark:text-[#848994]">
                {n.convenio}
                {n.numeroGuia ? ` · ${n.numeroGuia}` : ''}
              </div>
            )}
          </div>
        ) : (
          <span className="inline-flex rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-[#23252A] dark:text-[#9CA1AA]">
            Estoque
          </span>
        );
      case 'valorTotal':
        return (
          <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900 dark:text-[#F1F2F4]">
            {formatCurrencyBr(n.valorTotal)}
          </span>
        );
      case 'vencimento':
        return (
          <div className="whitespace-nowrap tabular-nums">
            <div className="text-slate-700 dark:text-[#C9CCD1]">{formatDateBr(n.vencimento)}</div>
            {n.dataPrevisaoPagamento && (
              <div className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                Prev. {formatDateBr(n.dataPrevisaoPagamento)}
              </div>
            )}
          </div>
        );
      case 'statusPagamento':
        return (
          <StatusBadge
            status={n.statusPagamento}
            vencida={n.vencida}
            conferidoPorNome={n.conferidoPor?.nome}
          />
        );
    }
  };

  const valAPagar = resumo ? Number(resumo.aPagar.valor) : 0;
  const valPago = resumo ? Number(resumo.pago.valor) : 0;
  const totalFin = valAPagar + valPago;
  const pctPago = totalFin > 0 ? Math.round((valPago / totalFin) * 100) : 0;

  return (
    <AppShell requiredRole="ADMIN">
      {/* Cabeçalho */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl font-semibold tracking-tight text-[#18181B] dark:text-[#F1F2F4]">
            Home
          </h1>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              hasActiveFilters
                ? 'bg-brand-100 text-brand-800 dark:bg-[#1E312F] dark:text-[#7BC4BA]'
                : 'bg-slate-200/80 text-slate-600 dark:bg-[#23252A] dark:text-[#9CA1AA]'
            }`}
          >
            {hasActiveFilters ? 'Filtrado' : 'Geral'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowColModal(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DEDED8] bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#FAF9F6] dark:border-[#2A2C30] dark:bg-[#18191B] dark:text-[#C9CCD1] dark:hover:bg-[#23252A]"
        >
          <Columns3 className="h-3.5 w-3.5 text-slate-500 dark:text-[#9CA1AA]" />
          Colunas
        </button>
      </div>

      {/* Faixa unificada de indicadores */}
      <div className="mb-3 rounded-lg border border-[#E2E2DD] bg-white dark:border-[#25272B] dark:bg-[#18191B]">
        <div className="grid divide-y divide-[#ECECE8] dark:divide-[#25272B] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5 lg:divide-x">
          <button
            type="button"
            onClick={() => {
              setVencimentoStatus((v) => (v === 'VENCIDAS' ? '' : 'VENCIDAS'));
              setStatus('');
              setPage(1);
            }}
            className={`flex items-center justify-between px-4 py-3 text-left transition hover:bg-[#FAF9F6] dark:hover:bg-[#1F2125] ${
              vencimentoStatus === 'VENCIDAS'
                ? 'bg-[#FAF9F6] ring-1 ring-inset ring-slate-400 dark:bg-[#23252A] dark:ring-[#4A4E57]'
                : ''
            }`}
          >
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-[#8E939E]">
                <span className="h-1.5 w-1.5 rounded-full bg-rose-400/80" />
                Vencidas
              </div>
              <div className="mt-0.5 flex items-baseline gap-2 tabular-nums">
                <span className="text-xl font-semibold text-[#18181B] dark:text-[#F1F2F4]">
                  {loading || !resumo ? '...' : resumo.alertasVencimento.vencidas.quantidade}
                </span>
                <span className="text-xs text-slate-500 dark:text-[#8E939E]">
                  {resumo ? formatCurrencyBr(resumo.alertasVencimento.vencidas.valor) : ''}
                </span>
              </div>
            </div>
            <AlertTriangle className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#5F646E]" />
          </button>

          <button
            type="button"
            onClick={() => {
              setStatus((s) => (s === 'PENDENTE' ? '' : 'PENDENTE'));
              setVencimentoStatus('');
              setPage(1);
            }}
            className={`flex items-center justify-between px-4 py-3 text-left transition hover:bg-[#FAF9F6] dark:hover:bg-[#1F2125] ${
              status === 'PENDENTE'
                ? 'bg-[#FAF9F6] ring-1 ring-inset ring-slate-400 dark:bg-[#23252A] dark:ring-[#4A4E57]'
                : ''
            }`}
          >
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-[#8E939E]">
                <span className="h-1.5 w-1.5 rounded-full bg-amber-400/80" />
                Pendentes
              </div>
              <div className="mt-0.5 flex items-baseline gap-2 tabular-nums">
                <span className="text-xl font-semibold text-[#18181B] dark:text-[#F1F2F4]">
                  {loading || !resumo ? '...' : resumo.contagemPorStatus.PENDENTE}
                </span>
                <span className="text-xs text-slate-500 dark:text-[#8E939E]">
                  {resumo ? `${resumo.alertasVencimento.vencendo7Dias.quantidade} vencem 7d` : ''}
                </span>
              </div>
            </div>
            <FileClock className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#5F646E]" />
          </button>

          <button
            type="button"
            onClick={() => {
              setStatus((s) => (s === 'EM_ANALISE_GLOSA' ? '' : 'EM_ANALISE_GLOSA'));
              setVencimentoStatus('');
              setPage(1);
            }}
            className={`flex items-center justify-between px-4 py-3 text-left transition hover:bg-[#FAF9F6] dark:hover:bg-[#1F2125] ${
              status === 'EM_ANALISE_GLOSA'
                ? 'bg-[#FAF9F6] ring-1 ring-inset ring-slate-400 dark:bg-[#23252A] dark:ring-[#4A4E57]'
                : ''
            }`}
          >
            <div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-[#8E939E]">
                <span className="h-1.5 w-1.5 rounded-full bg-orange-400/85" />
                Em Análise
              </div>
              <div className="mt-0.5 flex items-baseline gap-2 tabular-nums">
                <span className="text-xl font-semibold text-[#18181B] dark:text-[#F1F2F4]">
                  {loading || !resumo ? '...' : resumo.contagemPorStatus.EM_ANALISE_GLOSA}
                </span>
                <span className="text-xs text-slate-500 dark:text-[#8E939E]">em verificação</span>
              </div>
            </div>
            <Clock className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#5F646E]" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (status === 'APRAZADA') {
                setStatus('');
              } else {
                setStatus('APRAZADA');
                setVencimentoStatus('');
                if (!dataEmissaoInicio && !dataEmissaoFim) {
                  const [y, m] = currentMonthSaoPaulo().split('-').map(Number);
                  const lastDay = String(new Date(y, m, 0).getDate()).padStart(2, '0');
                  const mm = String(m).padStart(2, '0');
                  setDataEmissaoInicio(`${y}-${mm}-01`);
                  setDataEmissaoFim(`${y}-${mm}-${lastDay}`);
                }
              }
              setPage(1);
            }}
            className={`px-4 py-3 text-left transition hover:bg-[#FAF9F6] dark:hover:bg-[#1F2125] ${
              status === 'APRAZADA'
                ? 'bg-[#FAF9F6] ring-1 ring-inset ring-slate-400 dark:bg-[#23252A] dark:ring-[#4A4E57]'
                : ''
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-[#8E939E]">
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-indigo-400/80" />
                Pagamento
              </span>
              <DollarSign className="h-3.5 w-3.5 text-slate-400 dark:text-[#5F646E]" />
            </div>
            <div className="mt-0.5 text-base font-semibold tabular-nums text-[#18181B] dark:text-[#F1F2F4]">
              {loading || !resumo ? '...' : formatCurrencyBr(resumo.aPagar.valor)}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-[#8E939E]">
              <CalendarClock className="h-3 w-3 text-slate-400 dark:text-[#6B707A]" />
              <span>{resumo?.contagemPorStatus.APRAZADA ?? 0} sel. pgto</span>
              <span>·</span>
              <Clock className="h-3 w-3 text-slate-400 dark:text-[#6B707A]" />
              <span>{resumo?.contagemPorStatus.EM_ANALISE_GLOSA ?? 0} análise</span>
            </div>
          </button>

          <div className="px-4 py-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-[#8E939E]">
              <span>Liquidado</span>
              <CheckCircle2 className="h-3.5 w-3.5 text-slate-400 dark:text-[#5F646E]" />
            </div>
            <div className="mt-0.5 text-base font-semibold tabular-nums text-[#18181B] dark:text-[#F1F2F4]">
              {loading || !resumo ? '...' : formatCurrencyBr(resumo.pago.valor)}
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-[#2A2C30]">
                <div
                  style={{ width: `${pctPago}%` }}
                  className="h-full rounded-full bg-brand-700 transition-all duration-300 dark:bg-[#5EA89E]"
                />
              </div>
              <span className="text-[11px] tabular-nums text-slate-500 dark:text-[#8E939E]">
                {pctPago}%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Barra de filtros */}
      <div className="mb-3 grid gap-2 rounded-lg border border-[#E2E2DD] bg-white p-2.5 dark:border-[#25272B] dark:bg-[#18191B] sm:grid-cols-2 lg:grid-cols-6">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setPage(1);
            }}
            placeholder="NF-e, guia, convênio..."
            className={`${INPUT_CLS} w-full pl-8`}
          />
        </div>

        <select
          aria-label="Fornecedor"
          value={fornecedorId}
          onChange={(e) => {
            setFornecedorId(e.target.value);
            setPage(1);
          }}
          className={INPUT_CLS}
        >
          <option value="">Todos os fornecedores</option>
          {fornecedores.map((f) => (
            <option key={f.id} value={f.id}>
              {f.razaoSocial}
            </option>
          ))}
        </select>

        <select
          aria-label="Status"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className={INPUT_CLS}
        >
          <option value="">Todos os status</option>
          <option value="PENDENTE">Pendente</option>
          <option value="APRAZADA">Selecionada p/ pgto</option>
          <option value="EM_ANALISE_GLOSA">Em Análise</option>
          <option value="PAGA">Liquidado</option>
        </select>

        <input
          type="date"
          title="Emissão a partir de"
          value={dataEmissaoInicio}
          onChange={(e) => {
            setDataEmissaoInicio(e.target.value);
            setPage(1);
          }}
          className={INPUT_CLS}
        />

        <input
          type="date"
          title="Emissão até"
          value={dataEmissaoFim}
          onChange={(e) => {
            setDataEmissaoFim(e.target.value);
            setPage(1);
          }}
          className={INPUT_CLS}
        />

        <button
          type="button"
          onClick={clearFilters}
          disabled={!hasActiveFilters}
          className="inline-flex items-center justify-center gap-1 rounded-md border border-[#DEDED8] px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-[#FAF9F6] disabled:opacity-40 dark:border-[#2C2E33] dark:text-[#C9CCD1] dark:hover:bg-[#23252A]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Geral
        </button>
      </div>

      {/* Tabela */}
      <div className="overflow-hidden rounded-lg border border-[#E2E2DD] bg-white dark:border-[#25272B] dark:bg-[#18191B]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#E2E2DD] bg-[#FAF9F6] text-[11px] font-medium text-slate-500 dark:border-[#25272B] dark:bg-[#141517] dark:text-[#8E939E]">
              <tr>
                {visibleColumns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className={`whitespace-nowrap px-3 py-2.5 font-medium ${col.align === 'right' ? 'text-right' : ''}`}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.sortable!)}
                        className="inline-flex items-center gap-1 font-medium hover:text-slate-900 dark:hover:text-[#E6E7EA]"
                      >
                        {col.label}
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECECE8] dark:divide-[#23252A]">
              {loading ? (
                <tr>
                  <td colSpan={visibleColumns.length} className="px-3 py-8 text-center text-slate-400">
                    Carregando notas...
                  </td>
                </tr>
              ) : notas.length === 0 ? (
                <tr>
                  <td colSpan={visibleColumns.length} className="px-3 py-8 text-center text-slate-500 dark:text-[#8E939E]">
                    Nenhuma nota encontrada para os filtros aplicados.
                  </td>
                </tr>
              ) : (
                notas.map((n) => (
                  <tr key={n.id} className="hover:bg-[#FAF9F6] dark:hover:bg-[#1E2024]">
                    {visibleColumns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-3 py-2 align-middle ${col.align === 'right' ? 'text-right' : ''}`}
                      >
                        {renderCell(n, col.key)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-[#E2E2DD] px-3 py-2 text-xs text-slate-600 dark:border-[#25272B] dark:text-[#8E939E]">
          <span>
            <strong className="text-slate-900 dark:text-[#E6E7EA]">{meta.total}</strong> nota(s) · Página {meta.page} de {meta.totalPages}
          </span>
          <div className="flex gap-1.5">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-[#DEDED8] px-2.5 py-1 font-medium hover:bg-[#FAF9F6] disabled:opacity-40 dark:border-[#2C2E33] dark:hover:bg-[#23252A]"
            >
              Anterior
            </button>
            <button
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-[#DEDED8] px-2.5 py-1 font-medium hover:bg-[#FAF9F6] disabled:opacity-40 dark:border-[#2C2E33] dark:hover:bg-[#23252A]"
            >
              Próxima
            </button>
          </div>
        </div>
      </div>

      {/* Modal Personalizar Colunas */}
      {showColModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[#E2E2DD] bg-white p-5 shadow-xl dark:border-[#2A2C30] dark:bg-[#18191B]">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-[#F1F2F4]">
                Personalizar Colunas da Home
              </h2>
              <button onClick={() => setShowColModal(false)} className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mb-3 text-xs text-slate-500 dark:text-[#8E939E]">
              Salvo exclusivamente na sua conta ({user?.nome}).
            </p>
            <ul className="divide-y divide-[#ECECE8] rounded-lg border border-[#E2E2DD] dark:divide-[#25272B] dark:border-[#2A2C30]">
              {columnsOrder.map((key, idx) => {
                const col = ALL_COLUMNS.find((c) => c.key === key)!;
                const isHidden = hiddenColumns.includes(key);
                return (
                  <li key={key} className="flex items-center justify-between px-3 py-2">
                    <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-800 dark:text-[#E6E7EA]">
                      <input
                        type="checkbox"
                        checked={!isHidden}
                        onChange={() => toggleHidden(key)}
                        className="rounded border-slate-300 text-brand-700"
                      />
                      <span className={isHidden ? 'text-slate-400 line-through' : ''}>
                        {col.label}
                      </span>
                    </label>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveCol(idx, -1)}
                        className="rounded border border-[#DEDED8] p-1 text-slate-600 hover:bg-slate-50 disabled:opacity-30 dark:border-[#2C2E33] dark:text-[#9CA1AA] dark:hover:bg-[#23252A]"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === columnsOrder.length - 1}
                        onClick={() => moveCol(idx, 1)}
                        className="rounded border border-[#DEDED8] p-1 text-slate-600 hover:bg-slate-50 disabled:opacity-30 dark:border-[#2C2E33] dark:text-[#9CA1AA] dark:hover:bg-[#23252A]"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowColModal(false)}
                className="rounded-lg border border-[#DEDED8] px-3.5 py-1.5 text-sm font-medium text-slate-700 dark:border-[#2C2E33] dark:text-[#C9CCD1]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingCols}
                onClick={persistColumns}
                className="rounded-lg bg-brand-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-brand-800 disabled:opacity-60"
              >
                {savingCols ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
