'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, CheckCircle2, FileUp, Sparkles, X } from 'lucide-react';
import { currentMonthSaoPaulo, todaySaoPaulo } from '@opme/shared';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, apiFetch, apiUploadPdf, generateIdempotencyKey } from '@/lib/api';

interface EmpresaOption {
  id: string;
  razaoSocial: string;
}

interface PdfImportResponse {
  autoImported: boolean;
  nota: { id: string } | null;
  resolvedFornecedorId: string | null;
  pdfStorageKey: string;
  pdfOriginalName: string;
  extracted: Record<string, string | undefined>;
  capturedFields: string[];
  missingRequiredFields: string[];
}

export default function NovaNotaPage() {
  const { user } = useAuth();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const hoje = todaySaoPaulo();

  const [fornecedores, setFornecedores] = useState<EmpresaOption[]>([]);
  const [autoImport, setAutoImport] = useState(true);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<{
    filename: string;
    capturedCount: number;
    missing: string[];
  } | null>(null);

  const [form, setForm] = useState({
    fornecedorId: '',
    hospitalLocal: 'Rede Medical — Bloco Cirúrgico Central',
    paciente: '',
    atendimentoCodigo: '',
    convenio: '',
    numeroGuia: '',
    dataCirurgia: hoje,
    cirurgiao: '',
    tipoNota: 'VENDA_DIRETA',
    serieNfe: '1',
    numeroNfe: '',
    chaveAcesso: '',
    dataEmissao: hoje,
    valorTotal: '',
    vencimento: hoje,
    mesReferencia: currentMonthSaoPaulo(),
    observacoes: '',
    pdfStorageKey: '',
    pdfOriginalName: '',
  });

  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (user?.perfil === 'ADMIN') {
      apiFetch<{ data: EmpresaOption[] }>('/empresas?tipo=FORNECEDOR&status=ativo&limit=100')
        .then((res) => setFornecedores(res.data))
        .catch(() => {});
    }
  }, [user?.perfil]);

  const set = (field: keyof typeof form) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) => {
    setForm((prev) => ({ ...prev, [field]: e.target.value }));
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const copy = { ...prev };
      delete copy[field];
      return copy;
    });
  };

  const handlePdfSelect = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setUploadingPdf(true);
    setPdfFeedback(null);
    try {
      const res = await apiUploadPdf<PdfImportResponse>(file, {
        autoImport,
        fornecedorId: user?.perfil === 'ADMIN' ? form.fornecedorId || undefined : undefined,
      });

      if (res.autoImported && res.nota?.id) {
        router.push(`/notas?imported=${encodeURIComponent(res.extracted.numeroNfe || '')}`);
        return;
      }

      const ex = res.extracted;
      setForm((prev) => ({
        ...prev,
        fornecedorId: res.resolvedFornecedorId || prev.fornecedorId,
        hospitalLocal: ex.hospitalLocal || prev.hospitalLocal,
        paciente: ex.paciente || prev.paciente,
        atendimentoCodigo: ex.atendimentoCodigo || prev.atendimentoCodigo,
        convenio: ex.convenio || prev.convenio,
        numeroGuia: ex.numeroGuia || prev.numeroGuia,
        dataCirurgia: ex.dataCirurgia || prev.dataCirurgia,
        cirurgiao: ex.cirurgiao || prev.cirurgiao,
        tipoNota: ex.tipoNota || prev.tipoNota,
        serieNfe: ex.serieNfe || prev.serieNfe,
        numeroNfe: ex.numeroNfe || prev.numeroNfe,
        chaveAcesso: ex.chaveAcesso || prev.chaveAcesso,
        dataEmissao: ex.dataEmissao || prev.dataEmissao,
        valorTotal: ex.valorTotal || prev.valorTotal,
        vencimento: ex.vencimento || prev.vencimento,
        mesReferencia: ex.mesReferencia || prev.mesReferencia,
        pdfStorageKey: res.pdfStorageKey,
        pdfOriginalName: res.pdfOriginalName,
      }));

      setPdfFeedback({
        filename: res.pdfOriginalName,
        capturedCount: res.capturedFields.length,
        missing: res.missingRequiredFields,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao processar o PDF da NF-e.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setUploadingPdf(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setSubmitting(true);

    try {
      const payload: Record<string, unknown> = {
        hospitalLocal: form.hospitalLocal,
        tipoNota: form.tipoNota,
        serieNfe: form.serieNfe,
        numeroNfe: form.numeroNfe,
        dataEmissao: form.dataEmissao,
        valorTotal: form.valorTotal.replace(',', '.'),
        vencimento: form.vencimento,
        mesReferencia: form.mesReferencia,
      };
      if (form.paciente.trim()) payload.paciente = form.paciente.trim();
      if (form.atendimentoCodigo.trim()) payload.atendimentoCodigo = form.atendimentoCodigo.trim();
      if (form.convenio.trim()) payload.convenio = form.convenio.trim();
      if (form.dataCirurgia.trim()) payload.dataCirurgia = form.dataCirurgia.trim();
      if (form.cirurgiao.trim()) payload.cirurgiao = form.cirurgiao.trim();
      if (user?.perfil === 'ADMIN') payload.fornecedorId = form.fornecedorId;
      if (form.numeroGuia.trim()) payload.numeroGuia = form.numeroGuia.trim();
      if (form.chaveAcesso.trim()) payload.chaveAcesso = form.chaveAcesso.trim();
      if (form.observacoes.trim()) payload.observacoes = form.observacoes.trim();
      if (form.pdfStorageKey) {
        payload.pdfStorageKey = form.pdfStorageKey;
        payload.pdfOriginalName = form.pdfOriginalName;
      }

      const res = await apiFetch<{ id: string }>('/notas', {
        method: 'POST',
        body: payload,
        idempotencyKey: generateIdempotencyKey(),
      });
      router.push(`/notas/${res.id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        const map: Record<string, string> = {};
        for (const f of err.fields) map[f.field] = f.message;
        setFieldErrors(map);
      } else {
        setError('Erro ao salvar a nota fiscal.');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-1.5 text-sm text-[#E6E7EA] placeholder-[#6E737D] focus:border-[#5EA89E] focus:outline-none';
  const labelCls = 'mb-1 block text-xs font-medium text-[#9CA1AA]';

  return (
    <AppShell>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link
            href="/notas"
            className="mb-1 inline-flex items-center gap-1 text-xs font-medium text-[#9CA1AA] hover:text-[#F3F4F6]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar para notas
          </Link>
          <h1 className="text-lg font-semibold tracking-tight text-[#F3F4F6]">
            Registrar ou Importar Nota Fiscal OPME
          </h1>
          <p className="text-xs text-[#7C818B]">
            Envie o PDF da NF-e (DANFE) para preenchimento automático ou preencha abaixo.
          </p>
        </div>
      </div>

      {/* Alerta compacto no topo (nota duplicada / erros de importação ou validação) */}
      {error && (
        <div
          role="alert"
          className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-rose-900/60 bg-rose-950/45 px-3 py-2 text-xs text-rose-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Fechar alerta"
            className="rounded p-0.5 text-rose-300/80 hover:bg-rose-900/40 hover:text-rose-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Card compacto de Importação de PDF */}
      <div className="mb-4 rounded-xl border border-dashed border-[#2A6F68]/60 bg-[#151D1C] px-4 py-3.5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2A6F68]/25 text-[#64B5AA] ring-1 ring-[#2A6F68]/40">
              <FileUp className="h-4 w-4" />
            </div>
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold text-[#F3F4F6]">
                Importar PDF da NF-e (DANFE)
                <Sparkles className="h-3.5 w-3.5 text-[#5EA89E]" />
              </h2>
              <p className="text-xs text-[#9CA1AA]">
                Captura chave de acesso, série, nº NF-e, datas, valor total, tipo e dados clínicos do DANFE, já anexando o PDF.
              </p>
              <label className="mt-1.5 inline-flex cursor-pointer items-center gap-2 text-xs text-[#C9CCD1]">
                <input
                  type="checkbox"
                  checked={autoImport}
                  onChange={(e) => setAutoImport(e.target.checked)}
                  className="rounded border-[#383B42] bg-[#131416] accent-[#2A6F68]"
                />
                Importar automaticamente se todos os campos obrigatórios forem capturados no PDF
              </label>
            </div>
          </div>

          <div className="shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              className="hidden"
              onChange={(e) => handlePdfSelect(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={uploadingPdf}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2A6F68] px-3.5 py-2 text-xs font-medium text-white transition hover:bg-[#33827A] disabled:opacity-60"
            >
              <FileUp className="h-3.5 w-3.5" />
              {uploadingPdf ? 'Lendo PDF...' : 'Selecionar PDF'}
            </button>
          </div>
        </div>

        {pdfFeedback && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-900/50 bg-emerald-950/35 px-3 py-2 text-xs text-emerald-300">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <div>
              <strong>{pdfFeedback.filename}</strong> anexado ({pdfFeedback.capturedCount} campo(s) preenchido(s)).
              {pdfFeedback.missing.length > 0 && (
                <span className="mt-0.5 block text-amber-300">
                  Complete: <strong>{pdfFeedback.missing.join(', ')}</strong> e clique em Salvar.
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-xl border border-[#25272B] bg-[#18191B] p-4"
      >
        {user?.perfil === 'ADMIN' && (
          <div className="rounded-lg border border-[#25272B] bg-[#141517] px-3.5 py-3">
            <label htmlFor="fornecedorId" className="mb-1 block text-xs font-medium text-[#D1D5DB]">
              Fornecedor OPME *
            </label>
            <select
              id="fornecedorId"
              required
              value={form.fornecedorId}
              onChange={set('fornecedorId')}
              className={inputCls}
            >
              <option value="">Selecione o fornecedor...</option>
              {fornecedores.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.razaoSocial}
                </option>
              ))}
            </select>
            {fieldErrors.fornecedorId && (
              <p className="mt-1 text-xs text-rose-400">{fieldErrors.fornecedorId}</p>
            )}
          </div>
        )}

        {/* Seção 1: Cirurgia e Convênio */}
        <section>
          <h2 className="mb-3 border-b border-[#25272B] pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#9CA1AA]">
            1. Dados da Cirurgia & Convênio
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="hospitalLocal" className={labelCls}>
                Hospital / Unidade *
              </label>
              <input
                id="hospitalLocal"
                required
                value={form.hospitalLocal}
                onChange={set('hospitalLocal')}
                className={inputCls}
              />
              {fieldErrors.hospitalLocal && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.hospitalLocal}</p>
              )}
            </div>

            <div>
              <label htmlFor="paciente" className={labelCls}>
                Nome do Paciente (opcional em compra de estoque)
              </label>
              <input
                id="paciente"
                value={form.paciente}
                onChange={set('paciente')}
                className={inputCls}
              />
              {fieldErrors.paciente && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.paciente}</p>
              )}
            </div>

            <div>
              <label htmlFor="atendimentoCodigo" className={labelCls}>
                Código do Atendimento (opcional)
              </label>
              <input
                id="atendimentoCodigo"
                value={form.atendimentoCodigo}
                onChange={set('atendimentoCodigo')}
                placeholder="Ex: AT-2026-004312"
                className={inputCls}
              />
              {fieldErrors.atendimentoCodigo && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.atendimentoCodigo}</p>
              )}
            </div>

            <div>
              <label htmlFor="convenio" className={labelCls}>
                Convênio / Operadora (opcional)
              </label>
              <input
                id="convenio"
                value={form.convenio}
                onChange={set('convenio')}
                placeholder="Ex: Unimed, Bradesco Saúde"
                className={inputCls}
              />
              {fieldErrors.convenio && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.convenio}</p>
              )}
            </div>

            <div>
              <label htmlFor="numeroGuia" className={labelCls}>
                Nº Guia / Autorização Convênio
              </label>
              <input
                id="numeroGuia"
                value={form.numeroGuia}
                onChange={set('numeroGuia')}
                placeholder="Opcional"
                className={inputCls}
              />
            </div>

            <div>
              <label htmlFor="dataCirurgia" className={labelCls}>
                Data da Cirurgia (opcional)
              </label>
              <input
                id="dataCirurgia"
                type="date"
                value={form.dataCirurgia}
                onChange={set('dataCirurgia')}
                className={inputCls}
              />
              {fieldErrors.dataCirurgia && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.dataCirurgia}</p>
              )}
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="cirurgiao" className={labelCls}>
                Cirurgião Responsável (opcional)
              </label>
              <input
                id="cirurgiao"
                value={form.cirurgiao}
                onChange={set('cirurgiao')}
                placeholder="Ex: Dra. Marina Alves (Ortopedia)"
                className={inputCls}
              />
              {fieldErrors.cirurgiao && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.cirurgiao}</p>
              )}
            </div>
          </div>
        </section>

        {/* Seção 2: Dados da NF-e */}
        <section>
          <h2 className="mb-4 border-b border-[#25272B] pb-2 text-xs font-semibold uppercase tracking-wider text-[#9CA1AA]">
            2. Dados da NF-e
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="tipoNota" className={labelCls}>
                Tipo de Nota *
              </label>
              <select
                id="tipoNota"
                value={form.tipoNota}
                onChange={set('tipoNota')}
                className={inputCls}
              >
                <option value="VENDA_DIRETA">Venda Direta</option>
                <option value="REMESSA">Remessa em Consignação</option>
              </select>
            </div>

            <div>
              <label htmlFor="serieNfe" className={labelCls}>
                Série NF-e *
              </label>
              <input
                id="serieNfe"
                required
                value={form.serieNfe}
                onChange={set('serieNfe')}
                placeholder="1"
                className={inputCls}
              />
              {fieldErrors.serieNfe && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.serieNfe}</p>
              )}
            </div>

            <div>
              <label htmlFor="numeroNfe" className={labelCls}>
                Número NF-e *
              </label>
              <input
                id="numeroNfe"
                required
                value={form.numeroNfe}
                onChange={set('numeroNfe')}
                placeholder="Ex: 12345"
                className={inputCls}
              />
              {fieldErrors.numeroNfe && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.numeroNfe}</p>
              )}
            </div>

            <div>
              <label htmlFor="dataEmissao" className={labelCls}>
                Data de Emissão *
              </label>
              <input
                id="dataEmissao"
                type="date"
                required
                value={form.dataEmissao}
                onChange={set('dataEmissao')}
                className={inputCls}
              />
              {fieldErrors.dataEmissao && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.dataEmissao}</p>
              )}
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <label htmlFor="chaveAcesso" className={labelCls}>
                Chave de Acesso NF-e (44 dígitos — opcional)
              </label>
              <input
                id="chaveAcesso"
                value={form.chaveAcesso}
                onChange={set('chaveAcesso')}
                placeholder="Somente números (44 dígitos)"
                maxLength={54}
                className={`${inputCls} font-mono`}
              />
              {fieldErrors.chaveAcesso && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.chaveAcesso}</p>
              )}
            </div>
          </div>
        </section>

        {/* Seção 3: Financeiro */}
        <section>
          <h2 className="mb-4 border-b border-[#25272B] pb-2 text-xs font-semibold uppercase tracking-wider text-[#9CA1AA]">
            3. Financeiro & Observações OPME
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="valorTotal" className={labelCls}>
                Valor Total (R$) *
              </label>
              <input
                id="valorTotal"
                required
                value={form.valorTotal}
                onChange={set('valorTotal')}
                placeholder="12400.00"
                className={`${inputCls} tabular-nums`}
              />
              {fieldErrors.valorTotal && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.valorTotal}</p>
              )}
            </div>

            <div>
              <label htmlFor="vencimento" className={labelCls}>
                Vencimento *
              </label>
              <input
                id="vencimento"
                type="date"
                required
                value={form.vencimento}
                onChange={set('vencimento')}
                className={inputCls}
              />
              {fieldErrors.vencimento && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.vencimento}</p>
              )}
            </div>

            <div>
              <label htmlFor="mesReferencia" className={labelCls}>
                Mês de Referência *
              </label>
              <input
                id="mesReferencia"
                type="month"
                required
                value={form.mesReferencia}
                onChange={set('mesReferencia')}
                className={inputCls}
              />
              {fieldErrors.mesReferencia && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.mesReferencia}</p>
              )}
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="observacoes" className={labelCls}>
                Resumo dos Materiais OPME / Observações
              </label>
              <textarea
                id="observacoes"
                rows={2}
                value={form.observacoes}
                onChange={set('observacoes')}
                placeholder="Ex: Prótese total de joelho + cimento ortopédico (lote conferido no centro cirúrgico)"
                className={inputCls}
              />
            </div>
          </div>
        </section>

        <div className="flex justify-end gap-2.5 border-t border-[#25272B] pt-3">
          <Link
            href="/notas"
            className="rounded-lg border border-[#2A2C32] bg-[#131416] px-3.5 py-1.5 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
          >
            Cancelar
          </Link>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-[#2A6F68] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#33827A] disabled:opacity-60"
          >
            {submitting ? 'Salvando...' : 'Salvar Nota Fiscal'}
          </button>
        </div>
      </form>
    </AppShell>
  );
}
