'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowUpDown,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Printer,
  RotateCcw,
  Search,
} from 'lucide-react';
import { formatCurrencyBr, formatDateBr } from '@opme/shared';
import { AppShell } from '@/components/AppShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch, apiFetchCached } from '@/lib/api';
import type { ReportNotaItem } from '@/lib/reports';

interface NotaItem extends ReportNotaItem {
  vencida: boolean;
  hasPdf: boolean;
}

interface EmpresaOption {
  id: string;
  razaoSocial: string;
}

function NotasRelatorioContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();

  const [paciente, setPaciente] = useState(searchParams.get('paciente') || '');
  const [busca, setBusca] = useState(searchParams.get('busca') || '');
  const [debouncedPaciente, setDebouncedPaciente] = useState(paciente);
  const [debouncedBusca, setDebouncedBusca] = useState(busca);
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [tipo, setTipo] = useState(searchParams.get('tipo') || '');
  const [mesReferencia, setMesReferencia] = useState(searchParams.get('mesReferencia') || '');
  const [fornecedorId, setFornecedorId] = useState(searchParams.get('fornecedorId') || '');
  const [dataEmissaoInicio, setDataEmissaoInicio] = useState('');
  const [dataEmissaoFim, setDataEmissaoFim] = useState('');
  const [dataCirurgiaInicio, setDataCirurgiaInicio] = useState('');
  const [dataCirurgiaFim, setDataCirurgiaFim] = useState('');
  const [vencimentoStatus, setVencimentoStatus] = useState(
    searchParams.get('vencimentoStatus') || '',
  );
  const [conferida, setConferida] = useState(searchParams.get('conferida') || '');
  const [sortBy, setSortBy] = useState<'dataEmissao' | 'dataCirurgia' | 'vencimento' | 'valorTotal'>(
    'dataCirurgia',
  );
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [notas, setNotas] = useState<NotaItem[]>([]);  const [meta, setMeta] = useState({ page: 1, total: 0, totalPages: 1 });
  const [fornecedores, setFornecedores] = useState<EmpresaOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [showReports, setShowReports] = useState(false);

  const importedNfe = searchParams.get('imported');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedPaciente(paciente);
      setDebouncedBusca(busca);
    }, 250);
    return () => clearTimeout(timer);
  }, [paciente, busca]);

  useEffect(() => {
    if (user?.perfil === 'ADMIN') {
      apiFetchCached<{ data: EmpresaOption[] }>('/empresas?tipo=FORNECEDOR&limit=100', 60_000)
        .then((res) => setFornecedores(res.data))
        .catch(() => {});
    }
  }, [user?.perfil]);

  const buildQueryParams = useCallback(
    (overridePage?: number, overrideLimit?: number) => {
      const params = new URLSearchParams();
      params.set('page', String(overridePage ?? page));
      params.set('limit', String(overrideLimit ?? 25));
      params.set('sortBy', sortBy);
      params.set('order', order);
      if (debouncedPaciente.trim()) params.set('paciente', debouncedPaciente.trim());
      if (debouncedBusca.trim()) params.set('busca', debouncedBusca.trim());
      if (status) params.set('status', status);
      if (tipo) params.set('tipo', tipo);
      if (mesReferencia) params.set('mesReferencia', mesReferencia);
      if (dataEmissaoInicio) params.set('dataEmissaoInicio', dataEmissaoInicio);
      if (dataEmissaoFim) params.set('dataEmissaoFim', dataEmissaoFim);
      if (dataCirurgiaInicio) params.set('dataCirurgiaInicio', dataCirurgiaInicio);
      if (dataCirurgiaFim) params.set('dataCirurgiaFim', dataCirurgiaFim);
      if (vencimentoStatus) params.set('vencimentoStatus', vencimentoStatus);
      if (conferida) params.set('conferida', conferida);
      if (user?.perfil === 'ADMIN' && fornecedorId) params.set('fornecedorId', fornecedorId);
      return params;
    },
    [
      page,
      sortBy,
      order,
      debouncedPaciente,
      debouncedBusca,
      status,
      tipo,
      mesReferencia,
      dataEmissaoInicio,
      dataEmissaoFim,
      dataCirurgiaInicio,
      dataCirurgiaFim,
      vencimentoStatus,
      conferida,
      user?.perfil,
      fornecedorId,
    ],
  );

  const loadNotas = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{
        data: NotaItem[];
        meta: { page: number; total: number; totalPages: number };
      }>(`/notas?${buildQueryParams().toString()}`);
      setNotas(res.data);
      setMeta(res.meta);
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams]);

  useEffect(() => {
    if (user) loadNotas();
  }, [user, loadNotas]);

  const pageTotalValor = useMemo(
    () => notas.reduce((acc, n) => acc + Number(n.valorTotal), 0),
    [notas],
  );

  const buildFiltersSummary = () => {
    const parts: string[] = [];
    if (fornecedorId) {
      const f = fornecedores.find((x) => x.id === fornecedorId);
      if (f) parts.push(`Fornecedor: ${f.razaoSocial}`);
    }
    if (mesReferencia) parts.push(`Referência: ${mesReferencia}`);
    if (dataEmissaoInicio || dataEmissaoFim) {
      parts.push(`Emissão: ${dataEmissaoInicio || '...'} a ${dataEmissaoFim || '...'}`);
    }
    if (dataCirurgiaInicio || dataCirurgiaFim) {
      parts.push(`Cirurgia: ${dataCirurgiaInicio || '...'} a ${dataCirurgiaFim || '...'}`);
    }
    if (paciente.trim()) parts.push(`Filtro de paciente aplicado (nome omitido)`);
    if (status) parts.push(`Status: ${status === 'EM_ANALISE_GLOSA' ? 'Em Análise' : status}`);
    if (conferida === 'sim') parts.push('Conferidas pelo Gestor');
    if (conferida === 'nao') parts.push('Sem conferência do Gestor');
    return parts.length > 0 ? parts.join(' | ') : 'Geral (todas as notas)';
  };

  const reportOptions = () => ({ showGlosa: user?.perfil === 'ADMIN' });

  const fetchAllFiltered = async () => {
    const res = await apiFetch<{ data: NotaItem[] }>(
      `/notas?${buildQueryParams(1, 100).toString()}`,
    );
    return res.data;
  };

  const handleExportXlsx = async () => {
    setExporting(true);
    try {
      const [rows, { exportNotasXlsx }] = await Promise.all([
        fetchAllFiltered(),
        import('@/lib/reports'),
      ]);
      exportNotasXlsx(rows, buildFiltersSummary(), reportOptions());
    } finally {
      setExporting(false);
    }
  };

  const handleReportPdf = async () => {
    setExporting(true);
    try {
      const [rows, { openNotasReportPdf }] = await Promise.all([
        fetchAllFiltered(),
        import('@/lib/reports'),
      ]);
      openNotasReportPdf(rows, buildFiltersSummary(), reportOptions());
    } finally {
      setExporting(false);
    }
  };

  const handleResumoFornecedoresXlsx = async () => {
    setExporting(true);
    try {
      const [rows, { exportResumoFornecedoresXlsx }] = await Promise.all([
        fetchAllFiltered(),
        import('@/lib/reports'),
      ]);
      exportResumoFornecedoresXlsx(rows);
    } finally {
      setExporting(false);
    }
  };

  const handleSelecionadasPgtoReport = async (format: 'xlsx' | 'pdf') => {
    setExporting(true);
    try {
      const p = buildQueryParams(1, 100);
      p.set('status', 'APRAZADA');
      const [res, { exportNotasXlsx, openNotasReportPdf }] = await Promise.all([
        apiFetch<{ data: NotaItem[] }>(`/notas?${p.toString()}`),
        import('@/lib/reports'),
      ]);
      if (format === 'xlsx') {
        exportNotasXlsx(res.data, 'Selecionadas para pagamento', reportOptions());
      } else {
        openNotasReportPdf(
          res.data,
          'Selecionadas para pagamento (controle interno)',
          reportOptions(),
        );
      }
    } finally {
      setExporting(false);
    }
  };

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) {
      setOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setOrder('desc');
    }
    setPage(1);
  };

  const clearFilters = () => {
    setPaciente('');
    setBusca('');
    setStatus('');
    setTipo('');
    setMesReferencia('');
    setFornecedorId('');
    setDataEmissaoInicio('');
    setDataEmissaoFim('');
    setDataCirurgiaInicio('');
    setDataCirurgiaFim('');
    setVencimentoStatus('');
    setConferida('');
    setPage(1);
  };

  return (
    <>
      <div className="mb-3 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#18181B] dark:text-[#F1F2F4]">
            Notas Fiscais OPME · Relatórios
          </h1>
          <p className="text-xs text-slate-500 dark:text-[#8E939E]">
            Filtre por fornecedor, período de emissão, cirurgia ou referência e gere a planilha Excel (.xlsx) ou relatório PDF
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowReports((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition ${
              showReports
                ? 'border-[#18181B] bg-[#18181B] text-white dark:border-[#E6E7EA] dark:bg-[#E6E7EA] dark:text-[#111214]'
                : 'border-[#DEDED8] bg-white text-[#18181B] hover:bg-[#FAF9F6] dark:border-[#2A2C30] dark:bg-[#18191B] dark:text-[#E6E7EA] dark:hover:bg-[#23252A]'
            }`}
          >
            <FileSpreadsheet className="h-4 w-4" />
            Relatórios ({showReports ? 'Fechar' : 'XLSX · PDF'})
          </button>
        </div>
      </div>

      {/* Painel Editorial de Relatórios Numerados */}
      {showReports && (
        <div className="mb-3 overflow-hidden rounded-lg border border-[#E2E2DD] bg-white dark:border-[#25272B] dark:bg-[#18191B]">
          <div className="divide-y divide-[#ECECE8] dark:divide-[#25272B]">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 hover:bg-[#FAF9F6] dark:hover:bg-[#1E2024]">
              <div className="flex items-center gap-4">
                <span className="text-xs font-medium tabular-nums text-slate-400">01</span>
                <div>
                  <div className="text-sm font-semibold text-[#18181B] dark:text-[#F1F2F4]">
                    Relatório geral filtrado
                  </div>
                  <div className="text-xs text-slate-500 dark:text-[#8E939E]">
                    Todas as notas do recorte atual com totais ({meta.total} registro(s))
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={exporting || meta.total === 0}
                  onClick={handleExportXlsx}
                  className="inline-flex items-center gap-1.5 rounded border border-[#DEDED8] bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-[#FAF9F6] disabled:opacity-40 dark:border-[#2E3036] dark:bg-[#131416] dark:text-[#E6E7EA] dark:hover:bg-[#23252A]"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  XLSX
                </button>
                <button
                  type="button"
                  disabled={exporting || meta.total === 0}
                  onClick={handleReportPdf}
                  className="inline-flex items-center gap-1.5 rounded border border-brand-700 bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-40"
                >
                  <Printer className="h-3.5 w-3.5" />
                  PDF
                </button>
              </div>
            </div>

            {user?.perfil === 'ADMIN' && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 hover:bg-[#FAF9F6] dark:hover:bg-[#1E2024]">
                  <div className="flex items-center gap-4">
                    <span className="text-xs font-medium tabular-nums text-slate-400">02</span>
                    <div>
                      <div className="text-sm font-semibold text-[#18181B] dark:text-[#F1F2F4]">
                        Resumo por fornecedor
                      </div>
                      <div className="text-xs text-slate-500 dark:text-[#8E939E]">
                        Consolidado de quantidade, valor em aberto e pago agrupado por empresa
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={exporting || meta.total === 0}
                    onClick={handleResumoFornecedoresXlsx}
                    className="inline-flex items-center gap-1.5 rounded border border-[#DEDED8] bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-[#FAF9F6] disabled:opacity-40 dark:border-[#2E3036] dark:bg-[#131416] dark:text-[#E6E7EA] dark:hover:bg-[#23252A]"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    XLSX
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 hover:bg-[#FAF9F6] dark:hover:bg-[#1E2024]">
                  <div className="flex items-center gap-4">
                    <span className="text-xs font-medium tabular-nums text-slate-400">03</span>
                    <div>
                      <div className="text-sm font-semibold text-[#18181B] dark:text-[#F1F2F4]">
                        Selecionadas para pagamento
                      </div>
                      <div className="text-xs text-slate-500 dark:text-[#8E939E]">
                        Lote interno das notas programadas com previsão de pagamento
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => handleSelecionadasPgtoReport('xlsx')}
                      className="inline-flex items-center gap-1.5 rounded border border-[#DEDED8] bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-[#FAF9F6] disabled:opacity-40 dark:border-[#2E3036] dark:bg-[#131416] dark:text-[#E6E7EA] dark:hover:bg-[#23252A]"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      XLSX
                    </button>
                    <button
                      type="button"
                      disabled={exporting}
                      onClick={() => handleSelecionadasPgtoReport('pdf')}
                      className="inline-flex items-center gap-1.5 rounded border border-brand-700 bg-brand-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-800 disabled:opacity-40"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      PDF
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {importedNfe && (
        <div
          role="alert"
          className="mb-3 flex items-center gap-2 rounded-lg border border-emerald-900/50 bg-emerald-950/35 px-3.5 py-2 text-xs text-emerald-300"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>NF-e {importedNfe} importada automaticamente do PDF!</span>
        </div>
      )}

      {/* Filtros compactos */}
      <div className="mb-3 space-y-2 rounded-lg border border-[#25272B] bg-[#18191B] p-3">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {user?.perfil === 'ADMIN' ? (
            <select
              aria-label="Fornecedor"
              value={fornecedorId}
              onChange={(e) => {
                setFornecedorId(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-1.5 text-xs text-[#E6E7EA] focus:border-[#5EA89E] focus:outline-none"
            >
              <option value="">Todos os fornecedores</option>
              {fornecedores.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.razaoSocial}
                </option>
              ))}
            </select>
          ) : (
            <select
              aria-label="Tipo"
              value={tipo}
              onChange={(e) => {
                setTipo(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-1.5 text-xs text-[#E6E7EA] focus:border-[#5EA89E] focus:outline-none"
            >
              <option value="">Todos os tipos</option>
              <option value="VENDA_DIRETA">Venda Direta</option>
              <option value="REMESSA">Consignação</option>
            </select>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#6E737D]" />
            <input
              type="text"
              value={paciente}
              onChange={(e) => {
                setPaciente(e.target.value);
                setPage(1);
              }}
              placeholder="Nome do paciente..."
              className="w-full rounded-md border border-[#2A2C32] bg-[#131416] py-1.5 pl-8 pr-2.5 text-xs text-[#E6E7EA] placeholder-[#6E737D] focus:border-[#5EA89E] focus:outline-none"
            />
          </div>

          <input
            type="text"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setPage(1);
            }}
            placeholder="NF-e, guia, convênio, cirurgião..."
            className="w-full rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-1.5 text-xs text-[#E6E7EA] placeholder-[#6E737D] focus:border-[#5EA89E] focus:outline-none"
          />

          <select
            aria-label="Status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            className="rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-1.5 text-xs text-[#E6E7EA] focus:border-[#5EA89E] focus:outline-none"
          >
            <option value="">Todos os status</option>
            <option value="PENDENTE">Pendente</option>
            <option value="APROVADA">Aprovada</option>
            {user?.perfil === 'ADMIN' && (
              <option value="APRAZADA">Selecionada p/ pgto</option>
            )}
            <option value="EM_ANALISE_GLOSA">Em Análise</option>
            <option value="PAGA">Paga</option>
            <option value="REJEITADA">Rejeitada</option>
          </select>

          {user?.perfil === 'ADMIN' && (
            <select
              aria-label="Conferência"
              value={conferida}
              onChange={(e) => {
                setConferida(e.target.value);
                setPage(1);
              }}
              className="rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-1.5 text-xs text-[#E6E7EA] focus:border-[#5EA89E] focus:outline-none"
            >
              <option value="">Conferência (Todas)</option>
              <option value="sim">Conferidas</option>
              <option value="nao">A conferir</option>
            </select>
          )}
        </div>

        <div className="grid gap-2 border-t border-[#25272B] pt-2 sm:grid-cols-3 lg:grid-cols-6">
          <div>
            <label className="mb-0.5 block text-[10px] font-semibold uppercase text-[#7C818B]">
              Referência
            </label>
            <input
              type="month"
              value={mesReferencia}
              onChange={(e) => {
                setMesReferencia(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-md border border-[#2A2C32] bg-[#131416] px-2 py-1 text-xs text-[#E6E7EA] focus:border-[#5EA89E] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-0.5 block text-[10px] font-semibold uppercase text-[#7C818B]">
              Emissão (De)
            </label>
            <input
              type="date"
              value={dataEmissaoInicio}
              onChange={(e) => {
                setDataEmissaoInicio(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-md border border-[#2A2C32] bg-[#131416] px-2 py-1 text-xs text-[#E6E7EA] focus:border-[#5EA89E] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-0.5 block text-[10px] font-semibold uppercase text-[#7C818B]">
              Emissão (Até)
            </label>
            <input
              type="date"
              value={dataEmissaoFim}
              onChange={(e) => {
                setDataEmissaoFim(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-md border border-[#2A2C32] bg-[#131416] px-2 py-1 text-xs text-[#E6E7EA] focus:border-[#5EA89E] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-0.5 block text-[10px] font-semibold uppercase text-[#7C818B]">
              Cirurgia (De)
            </label>
            <input
              type="date"
              value={dataCirurgiaInicio}
              onChange={(e) => {
                setDataCirurgiaInicio(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-md border border-[#2A2C32] bg-[#131416] px-2 py-1 text-xs text-[#E6E7EA] focus:border-[#5EA89E] focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-0.5 block text-[10px] font-semibold uppercase text-[#7C818B]">
              Cirurgia (Até)
            </label>
            <input
              type="date"
              value={dataCirurgiaFim}
              onChange={(e) => {
                setDataCirurgiaFim(e.target.value);
                setPage(1);
              }}
              className="w-full rounded-md border border-[#2A2C32] bg-[#131416] px-2 py-1 text-xs text-[#E6E7EA] focus:border-[#5EA89E] focus:outline-none"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex w-full items-center justify-center gap-1 rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-1 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Limpar
            </button>
          </div>
        </div>
      </div>

      {/* Resumo compacto */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E2E2DD] bg-[#FAF9F6] px-3.5 py-1.5 text-xs text-slate-700 dark:border-[#25272B] dark:bg-[#18191B] dark:text-[#9CA1AA]">
        <span>
          <strong className="text-slate-900 dark:text-[#E6E7EA]">{meta.total}</strong> nota(s) no recorte
        </span>
        <span>
          Total exibido: <strong className="tabular-nums text-slate-900 dark:text-[#F1F2F4]">{formatCurrencyBr(pageTotalValor)}</strong>
        </span>
      </div>

      {/* Tabela compacta editorial */}
      <div className="overflow-hidden rounded-lg border border-[#E2E2DD] bg-white dark:border-[#25272B] dark:bg-[#18191B]">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="border-b border-[#E2E2DD] bg-[#FAF9F6] text-[11px] font-medium text-slate-500 dark:border-[#25272B] dark:bg-[#141517] dark:text-[#8E939E]">
              <tr>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('dataCirurgia')}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900"
                  >
                    Cirurgia
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('dataEmissao')}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900"
                  >
                    Emissão
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  NF-e
                </th>
                {user?.perfil === 'ADMIN' && (
                  <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                    Fornecedor
                  </th>
                )}
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  Paciente / Convênio
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('valorTotal')}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900"
                  >
                    Valor
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  <button
                    type="button"
                    onClick={() => toggleSort('vencimento')}
                    className="inline-flex items-center gap-1 font-semibold hover:text-slate-900"
                  >
                    Vencimento
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th scope="col" className="whitespace-nowrap px-3 py-2.5">
                  Status / Aval
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#ECECE8] dark:divide-[#23252A]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-slate-400">
                    Carregando notas...
                  </td>
                </tr>
              ) : notas.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-3 py-8 text-center text-slate-500 dark:text-[#8E939E]">
                    Nenhuma nota encontrada com os filtros selecionados.
                  </td>
                </tr>
              ) : (
                notas.map((n) => (
                  <tr key={n.id} className="hover:bg-[#FAF9F6] dark:hover:bg-[#1E2024]">
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700 dark:text-[#9CA1AA]">
                      {n.dataCirurgia ? formatDateBr(n.dataCirurgia) : '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700 dark:text-[#E6E7EA]">
                      {formatDateBr(n.dataEmissao)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <Link
                          href={`/notas/${n.id}`}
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
                    </td>
                    {user?.perfil === 'ADMIN' && (
                      <td className="px-3 py-2">
                        <div className="max-w-[200px] truncate text-slate-700 dark:text-[#C9CCD1]" title={n.fornecedor.razaoSocial}>
                          {n.fornecedor.razaoSocial}
                        </div>
                      </td>
                    )}
                    <td className="px-3 py-2">
                      {n.paciente ? (
                        <div className="max-w-[210px]">
                          <div className="truncate font-medium text-slate-800 dark:text-[#E6E7EA]" title={n.paciente}>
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
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-slate-900 dark:text-[#F1F2F4]">
                      {formatCurrencyBr(n.valorTotal)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-700 dark:text-[#C9CCD1]">
                      <div>{formatDateBr(n.vencimento)}</div>
                      {n.dataPrevisaoPagamento && (
                        <div className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                          Prev. {formatDateBr(n.dataPrevisaoPagamento)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge
                          status={n.statusPagamento}
                          vencida={n.vencida}
                          conferidoPorNome={n.conferidoPor?.nome}
                        />
                        {n.analisadaComGlosa && (
                          <span
                            title={
                              n.valorGlosa
                                ? `Glosa de ${formatCurrencyBr(n.valorGlosa)} · Final ${formatCurrencyBr(n.valorFinal || n.valorTotal)}`
                                : 'Nota analisada com glosa'
                            }
                            className="inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700 dark:border-amber-700/50 dark:bg-amber-950/40 dark:text-amber-300"
                          >
                            Com glosa
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-[#25272B] px-3 py-2 text-xs text-[#9CA1AA]">
          <span>
            <strong className="text-[#E6E7EA]">{meta.total}</strong> nota(s) · Página {meta.page} de {meta.totalPages}
          </span>
          <div className="flex gap-1.5">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-[#2A2C32] bg-[#131416] px-2.5 py-1 font-medium text-[#C9CCD1] hover:bg-[#212328] disabled:opacity-40"
            >
              Anterior
            </button>
            <button
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded border border-[#2A2C32] bg-[#131416] px-2.5 py-1 font-medium text-[#C9CCD1] hover:bg-[#212328] disabled:opacity-40"
            >
              Próxima
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

export default function NotasPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="text-sm text-slate-500">Carregando...</div>}>
        <NotasRelatorioContent />
      </Suspense>
    </AppShell>
  );
}
