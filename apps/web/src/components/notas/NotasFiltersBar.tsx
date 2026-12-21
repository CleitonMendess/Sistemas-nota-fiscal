'use client';

import React, { useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar,
  ChevronDown,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { buildMonthOptions, formatYearMonthLabel } from '../../lib/month-options';

export interface EmpresaFilterOption {
  id: string;
  razaoSocial: string;
}

export type NotasSortField = 'dataEmissao' | 'dataCirurgia' | 'vencimento' | 'valorTotal';

export interface NotasFiltersValues {
  fornecedorId: string;
  tipo: string;
  paciente: string;
  busca: string;
  status: string;
  mesReferencia: string;
  dataEmissaoInicio: string;
  dataEmissaoFim: string;
  dataCirurgiaInicio: string;
  dataCirurgiaFim: string;
  sortBy: NotasSortField;
  order: 'asc' | 'desc';
}

interface NotasFiltersBarProps {
  isAdmin: boolean;
  fornecedores: EmpresaFilterOption[];
  values: NotasFiltersValues;
  onChange: <K extends keyof NotasFiltersValues>(key: K, value: NotasFiltersValues[K]) => void;
  onClear: () => void;
}

const STATUS_LABELS: Record<string, string> = {
  PENDENTE: 'Pendente',
  APRAZADA: 'Selecionada p/ pgto',
  EM_ANALISE_GLOSA: 'Em Análise',
  PAGA: 'Liquidado',
};

const TIPO_LABELS: Record<string, string> = {
  VENDA_DIRETA: 'Venda Direta',
  REMESSA: 'Consignação',
};

const SORT_LABELS: Record<NotasSortField, string> = {
  dataCirurgia: 'Cirurgia',
  dataEmissao: 'Emissão',
  vencimento: 'Vencimento',
  valorTotal: 'Valor',
};

function formatDateBrShort(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function getActiveFilterChips(
  values: NotasFiltersValues,
  isAdmin: boolean,
  fornecedores: EmpresaFilterOption[],
): Array<{ key: keyof NotasFiltersValues; label: string }> {
  const chips: Array<{ key: keyof NotasFiltersValues; label: string }> = [];
  if (isAdmin && values.fornecedorId) {
    const f = fornecedores.find((item) => item.id === values.fornecedorId);
    chips.push({ key: 'fornecedorId', label: `Fornecedor: ${f?.razaoSocial ?? 'Selecionado'}` });
  }
  if (!isAdmin && values.tipo) {
    chips.push({ key: 'tipo', label: `Tipo: ${TIPO_LABELS[values.tipo] ?? values.tipo}` });
  }
  if (values.paciente.trim()) {
    chips.push({ key: 'paciente', label: `Paciente: ${values.paciente.trim()}` });
  }
  if (values.busca.trim()) {
    chips.push({ key: 'busca', label: `Busca: ${values.busca.trim()}` });
  }
  if (values.status) {
    chips.push({ key: 'status', label: `Status: ${STATUS_LABELS[values.status] ?? values.status}` });
  }
  if (values.mesReferencia) {
    chips.push({ key: 'mesReferencia', label: `Ref.: ${formatYearMonthLabel(values.mesReferencia)}` });
  }
  if (values.dataCirurgiaInicio) {
    chips.push({ key: 'dataCirurgiaInicio', label: `Cirurgia de: ${formatDateBrShort(values.dataCirurgiaInicio)}` });
  }
  if (values.dataCirurgiaFim) {
    chips.push({ key: 'dataCirurgiaFim', label: `Cirurgia até: ${formatDateBrShort(values.dataCirurgiaFim)}` });
  }
  if (values.dataEmissaoInicio) {
    chips.push({ key: 'dataEmissaoInicio', label: `Emissão de: ${formatDateBrShort(values.dataEmissaoInicio)}` });
  }
  if (values.dataEmissaoFim) {
    chips.push({ key: 'dataEmissaoFim', label: `Emissão até: ${formatDateBrShort(values.dataEmissaoFim)}` });
  }
  return chips;
}

const labelCls =
  'mb-1.5 inline-flex items-center gap-1 text-[11px] font-semibold tracking-wide text-slate-600 drop-shadow-[0_1px_1px_rgba(15,23,42,0.08)] dark:text-[#A8ADB8] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.55)]';

const controlCls =
  'h-9 w-full rounded-lg border border-[#DCDCD6] bg-white px-3 text-xs text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition placeholder:text-slate-400 hover:border-[#C5C5BC] focus:border-[#2A6F68] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2A6F68]/25 dark:border-[#2E3138] dark:bg-[#141518] dark:text-[#ECEEF2] dark:shadow-[0_1px_3px_rgba(0,0,0,0.35)] dark:placeholder:text-[#6E737D] dark:hover:border-[#3F434D] dark:focus:border-[#5EA89E] dark:focus-visible:ring-[#5EA89E]/25';

const selectCls = `${controlCls} appearance-none pr-8`;

export function NotasFiltersBar({
  isAdmin,
  fornecedores,
  values,
  onChange,
  onClear,
}: NotasFiltersBarProps) {
  const monthOptions = useMemo(
    () => buildMonthOptions({ selectedValue: values.mesReferencia }),
    [values.mesReferencia],
  );

  const activeChips = useMemo(
    () => getActiveFilterChips(values, isAdmin, fornecedores),
    [values, isAdmin, fornecedores],
  );

  const cirurgiaRangeInvalid = Boolean(
    values.dataCirurgiaInicio &&
      values.dataCirurgiaFim &&
      values.dataCirurgiaInicio > values.dataCirurgiaFim,
  );
  const emissaoRangeInvalid = Boolean(
    values.dataEmissaoInicio &&
      values.dataEmissaoFim &&
      values.dataEmissaoInicio > values.dataEmissaoFim,
  );

  const sortOrderLabel =
    values.sortBy === 'valorTotal'
      ? values.order === 'desc'
        ? 'maior valor'
        : 'menor valor'
      : values.order === 'desc'
        ? 'mais recentes'
        : 'mais antigas';

  const hasCustomFilter = activeChips.length > 0;

  return (
    <section
      aria-label="Filtros de notas fiscais"
      className="mb-3 overflow-hidden rounded-xl border border-[#E2E2DD] bg-[#FAF9F6] shadow-[0_2px_10px_rgba(15,23,42,0.04)] dark:border-[#25272B] dark:bg-[#18191B] dark:shadow-[0_4px_18px_rgba(0,0,0,0.35)]"
    >
      {/* Cabeçalho compacto com badge de ordenação padrão */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E8E2] bg-white/80 px-4 py-2.5 dark:border-[#25272B] dark:bg-[#141517]/70">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 drop-shadow-[0_1px_1px_rgba(15,23,42,0.06)] dark:text-[#D5D8DF]">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#2A6F68] dark:text-[#5EA89E]" />
            Filtros
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#CBE0DC] bg-[#EEF6F4] px-2.5 py-0.5 text-[11px] font-medium text-[#1F5A54] shadow-[0_1px_1px_rgba(15,23,42,0.04)] dark:border-[#2A5C56] dark:bg-[#162927] dark:text-[#7AC4BA]">
            {values.order === 'desc' ? (
              <ArrowDown className="h-3 w-3" />
            ) : (
              <ArrowUp className="h-3 w-3" />
            )}
            {SORT_LABELS[values.sortBy]} · {sortOrderLabel}
          </span>
        </div>

        <button
          type="button"
          onClick={onClear}
          disabled={!hasCustomFilter && values.sortBy === 'dataCirurgia' && values.order === 'desc'}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#DCDCD6] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-45 dark:border-[#2E3138] dark:bg-[#1D1F24] dark:text-[#C9CCD1] dark:hover:bg-[#262930]"
        >
          <RotateCcw className="h-3 w-3" />
          Limpar
        </button>
      </div>

      {/* Linha 1: filtros principais */}
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {isAdmin ? (
            <div>
              <label htmlFor="filter-fornecedor" className={labelCls}>
                Fornecedor
              </label>
              <div className="relative">
                <select
                  id="filter-fornecedor"
                  value={values.fornecedorId}
                  onChange={(e) => onChange('fornecedorId', e.target.value)}
                  className={selectCls}
                >
                  <option value="">Todos</option>
                  {fornecedores.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.razaoSocial}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-slate-400 dark:text-[#6E737D]" />
              </div>
            </div>
          ) : (
            <div>
              <label htmlFor="filter-tipo" className={labelCls}>
                Tipo
              </label>
              <div className="relative">
                <select
                  id="filter-tipo"
                  value={values.tipo}
                  onChange={(e) => onChange('tipo', e.target.value)}
                  className={selectCls}
                >
                  <option value="">Todos</option>
                  <option value="VENDA_DIRETA">Venda Direta</option>
                  <option value="REMESSA">Consignação</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-slate-400 dark:text-[#6E737D]" />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="filter-paciente" className={labelCls}>
              Paciente
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400 dark:text-[#6E737D]" />
              <input
                id="filter-paciente"
                type="text"
                value={values.paciente}
                onChange={(e) => onChange('paciente', e.target.value)}
                placeholder="Nome do paciente"
                className={`${controlCls} pl-8`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="filter-busca" className={labelCls}>
              Busca
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400 dark:text-[#6E737D]" />
              <input
                id="filter-busca"
                type="text"
                value={values.busca}
                onChange={(e) => onChange('busca', e.target.value)}
                placeholder="NF-e, guia, convênio..."
                className={`${controlCls} pl-8`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="filter-status" className={labelCls}>
              Status
            </label>
            <div className="relative">
              <select
                id="filter-status"
                value={values.status}
                onChange={(e) => onChange('status', e.target.value)}
                className={selectCls}
              >
                <option value="">Todos</option>
                <option value="PENDENTE">Pendente</option>
                <option value="APRAZADA">Selecionada p/ pgto</option>
                <option value="EM_ANALISE_GLOSA">Em Análise</option>
                <option value="PAGA">Liquidado</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-slate-400 dark:text-[#6E737D]" />
            </div>
          </div>
        </div>

        {/* Linha 2: datas e referência */}
        <div className="grid grid-cols-1 gap-3 border-t border-[#E8E8E2] pt-3 sm:grid-cols-2 lg:grid-cols-5 dark:border-[#25272B]">
          <div>
            <label htmlFor="filter-referencia" className={labelCls}>
              <Calendar className="h-3 w-3 text-[#2A6F68] dark:text-[#5EA89E]" />
              Referência
            </label>
            <div className="relative">
              <select
                id="filter-referencia"
                value={values.mesReferencia}
                onChange={(e) => onChange('mesReferencia', e.target.value)}
                className={selectCls}
              >
                <option value="">Todos os meses</option>
                {monthOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-slate-400 dark:text-[#6E737D]" />
            </div>
          </div>

          <div>
            <label htmlFor="filter-cirurgia-de" className={labelCls}>
              Cirurgia de
            </label>
            <input
              id="filter-cirurgia-de"
              type="date"
              value={values.dataCirurgiaInicio}
              onChange={(e) => onChange('dataCirurgiaInicio', e.target.value)}
              className={controlCls}
            />
          </div>

          <div>
            <label htmlFor="filter-cirurgia-ate" className={labelCls}>
              Cirurgia até
            </label>
            <input
              id="filter-cirurgia-ate"
              type="date"
              value={values.dataCirurgiaFim}
              onChange={(e) => onChange('dataCirurgiaFim', e.target.value)}
              className={controlCls}
            />
          </div>

          <div>
            <label htmlFor="filter-emissao-de" className={labelCls}>
              Emissão de
            </label>
            <input
              id="filter-emissao-de"
              type="date"
              value={values.dataEmissaoInicio}
              onChange={(e) => onChange('dataEmissaoInicio', e.target.value)}
              className={controlCls}
            />
          </div>

          <div>
            <label htmlFor="filter-emissao-ate" className={labelCls}>
              Emissão até
            </label>
            <input
              id="filter-emissao-ate"
              type="date"
              value={values.dataEmissaoFim}
              onChange={(e) => onChange('dataEmissaoFim', e.target.value)}
              className={controlCls}
            />
          </div>
        </div>

        {(cirurgiaRangeInvalid || emissaoRangeInvalid) && (
          <p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-300">
            A data inicial não deve ser maior que a data final.
          </p>
        )}

        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E8E8E2] pt-2.5 dark:border-[#25272B]">
            {activeChips.map((chip) => (
              <span
                key={chip.key}
                className="inline-flex items-center gap-1 rounded-full border border-[#DCDCD6] bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-700 shadow-[0_1px_1px_rgba(15,23,42,0.04)] dark:border-[#2E3138] dark:bg-[#1D1F24] dark:text-[#D5D8DF]"
              >
                {chip.label}
                <button
                  type="button"
                  aria-label={`Remover filtro ${chip.label}`}
                  onClick={() => onChange(chip.key, '')}
                  className="rounded-full p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#2A2D35] dark:hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
