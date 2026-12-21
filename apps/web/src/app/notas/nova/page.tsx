'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertCircle, ArrowLeft, CheckCircle2, FileUp, Lock, Plus, Trash2, X } from 'lucide-react';
import { currentMonthSaoPaulo, todaySaoPaulo } from '@opme/shared';
import { AppShell } from '@/components/AppShell';
import { BATCH_MAX_SELECTED_FILES, BatchUploadPanel } from '@/components/notas/BatchUploadPanel';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, apiFetch, apiUploadPdf, generateIdempotencyKey } from '@/lib/api';

interface EmpresaOption {
  id: string;
  razaoSocial: string;
}

interface ManualMaterial {
  id: string;
  nome: string;
  quantidade: string;
  valor: string;
  lote: string;
  referencia: string;
  vencimento: string;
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
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [pdfFornecedorLocked, setPdfFornecedorLocked] = useState(false);
  const [capturedFields, setCapturedFields] = useState<Set<string>>(new Set());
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
    classificacaoNota: '' as '' | 'REPASSE' | 'VENDA',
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

  const [materiaisManuais, setMateriaisManuais] = useState<ManualMaterial[]>([]);
  const [showMaterialForm, setShowMaterialForm] = useState(false);
  const [matForm, setMatForm] = useState({
    nome: '',
    quantidade: '1',
    valor: '',
    lote: '',
    referencia: '',
    vencimento: '',
  });
  const [matError, setMatError] = useState<string | null>(null);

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

  const handleFilesSelect = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const selected = Array.from(fileList);

    if (batchFiles.length > 0 || selected.length > 1) {
      setError(null);
      setPdfFeedback(null);
      setBatchFiles((prev) => {
        const merged = [...prev];
        for (const f of selected) {
          const exists = merged.some(
            (m) => m.name === f.name && m.size === f.size && m.lastModified === f.lastModified,
          );
          if (!exists) merged.push(f);
        }
        if (merged.length > BATCH_MAX_SELECTED_FILES) {
          setError(
            `Máximo de ${BATCH_MAX_SELECTED_FILES} arquivos por seleção. Apenas os ${BATCH_MAX_SELECTED_FILES} primeiros foram mantidos.`,
          );
          return merged.slice(0, BATCH_MAX_SELECTED_FILES);
        }
        return merged;
      });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    void handlePdfSelect(selected[0]);
  };

  const handlePdfSelect = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setUploadingPdf(true);
    setPdfFeedback(null);
    try {
      const res = await apiUploadPdf<PdfImportResponse>(file, {
        autoImport: false,
        fornecedorId: user?.perfil === 'ADMIN' ? form.fornecedorId || undefined : undefined,
      });

      const ex = res.extracted;
      setCapturedFields(new Set(res.capturedFields));
      setPdfFornecedorLocked(Boolean(res.resolvedFornecedorId));
      setForm((prev) => ({
        ...prev,
        fornecedorId: res.resolvedFornecedorId || prev.fornecedorId,
        hospitalLocal: ex.hospitalLocal || prev.hospitalLocal,
        paciente: ex.paciente || '',
        atendimentoCodigo: ex.atendimentoCodigo || prev.atendimentoCodigo,
        convenio: ex.convenio || '',
        numeroGuia: ex.numeroGuia || '',
        dataCirurgia: ex.dataCirurgia || '',
        cirurgiao: ex.cirurgiao || '',
        tipoNota: ex.tipoNota || prev.tipoNota,
        serieNfe: ex.serieNfe || prev.serieNfe,
        numeroNfe: ex.numeroNfe || prev.numeroNfe,
        chaveAcesso: ex.chaveAcesso || '',
        dataEmissao: ex.dataEmissao || prev.dataEmissao,
        valorTotal: ex.valorTotal || prev.valorTotal,
        vencimento: ex.vencimento || prev.vencimento,
        mesReferencia: ex.mesReferencia || prev.mesReferencia,
        observacoes: ex.observacoes || '',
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
    if (!form.pdfStorageKey) {
      setError('Importe o PDF da DANFE para identificar a nota antes de salvar.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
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
      if (form.classificacaoNota) payload.classificacaoNota = form.classificacaoNota;
      if (form.convenio.trim()) payload.convenio = form.convenio.trim();
      if (form.dataCirurgia.trim()) payload.dataCirurgia = form.dataCirurgia.trim();
      if (form.cirurgiao.trim()) payload.cirurgiao = form.cirurgiao.trim();
      if (user?.perfil === 'ADMIN') payload.fornecedorId = form.fornecedorId;
      if (form.numeroGuia.trim()) payload.numeroGuia = form.numeroGuia.trim();
      if (form.chaveAcesso.trim()) payload.chaveAcesso = form.chaveAcesso.trim();

      const obsParts: string[] = [];
      if (materiaisManuais.length > 0) {
        const itensFmt = materiaisManuais.map((m) => {
          const meta: string[] = [`Vlr: ${m.valor.replace(',', '.')}`];
          if (m.lote.trim()) meta.push(`Lote: ${m.lote.trim()}`);
          if (m.referencia.trim()) meta.push(`Ref: ${m.referencia.trim()}`);
          if (m.vencimento.trim()) {
            const [y, mo, d] = m.vencimento.split('-');
            meta.push(`Venc: ${y && mo && d ? `${d}/${mo}/${y}` : m.vencimento}`);
          }
          return `${m.quantidade}x ${m.nome.trim()} [${meta.join(' | ')}]`;
        });
        obsParts.push(`Itens: ${itensFmt.join('; ')}`);
      }
      if (form.observacoes.trim()) obsParts.push(form.observacoes.trim());
      if (obsParts.length > 0) {
        payload.observacoes = obsParts.join(' | ').slice(0, 500);
      }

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

  const notaImportada = Boolean(form.pdfStorageKey);
  // Campo sensível fica bloqueado só se veio da NF-e; o que a importação não capturou fica livre.
  const lockedUnlessMissing = (field: string) => !notaImportada || capturedFields.has(field);
  const nonSensitiveLocked = !notaImportada;
  const inputCls =
    'w-full rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-1.5 text-sm text-[#E6E7EA] placeholder-[#6E737D] focus:border-[#5EA89E] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60';
  const labelCls = 'mb-1 block text-xs font-medium text-[#9CA1AA]';

  return (
    <AppShell>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#25272B] pb-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            href="/notas"
            aria-label="Voltar para notas"
            title="Voltar para notas"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#2A2C32] bg-[#18191B] text-[#9CA1AA] transition hover:border-[#3A3D45] hover:bg-[#222429] hover:text-[#F3F4F6]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </Link>
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold leading-tight tracking-tight text-[#F3F4F6]">
              Registrar Nota Fiscal OPME
            </h1>
            <p className="truncate text-[11px] leading-tight text-[#7C818B]">
              Importe o XML da NF-e ou PDF da DANFE para identificar a nota e liberar os campos não sensíveis.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="application/pdf,.pdf,application/xml,text/xml,.xml"
            className="hidden"
            onChange={(e) => handleFilesSelect(e.target.files)}
          />
          <button
            type="button"
            disabled={uploadingPdf}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#2A6F68] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#33827A] active:scale-[0.98] disabled:opacity-60"
          >
            <FileUp className="h-3.5 w-3.5" />
            {uploadingPdf ? 'Lendo arquivo...' : 'Importar NF-e (XML / PDF)'}
          </button>
          {batchFiles.length === 0 && notaImportada && !error && (
            <button
              type="submit"
              form="nova-nota-form"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              {submitting ? 'Salvando...' : 'Salvar Nota Fiscal'}
            </button>
          )}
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

      {batchFiles.length > 0 ? (
        <BatchUploadPanel
          files={batchFiles}
          isAdmin={user?.perfil === 'ADMIN'}
          fornecedores={fornecedores}
          onAddMore={() => fileInputRef.current?.click()}
          onRemoveFile={(idx) =>
            setBatchFiles((prev) => prev.filter((_, i) => i !== idx))
          }
          onReplaceFiles={(next) => setBatchFiles(next)}
          onClear={() => {
            setBatchFiles([]);
            setError(null);
            if (fileInputRef.current) fileInputRef.current.value = '';
          }}
        />
      ) : (
        <>
      {!notaImportada && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-[#2A2C32] bg-[#18191B] px-3 py-2 text-xs text-[#9CA1AA]">
          <Lock className="h-3.5 w-3.5 shrink-0 text-[#5EA89E]" />
          <span>
            Importe um ou vários arquivos XML/PDF acima. Com 1 arquivo o formulário é preenchido;
            com vários arquivos todas as notas são importadas de uma vez.
          </span>
        </div>
      )}

      {pdfFeedback && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-emerald-900/50 bg-emerald-950/35 px-3 py-2 text-xs text-emerald-300">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <div>
            <strong>{pdfFeedback.filename}</strong> anexado ({pdfFeedback.capturedCount} campo(s) preenchido(s)).
            <span className="mt-0.5 flex items-center gap-1 text-[#9CA1AA]">
              <Lock className="h-3 w-3 shrink-0" />
              Dados da NF-e bloqueados por segurança. Você pode editar apenas o Código do Atendimento e marcar Repasse ou Venda (opcional).
            </span>
          </div>
        </div>
      )}

      <form
        id="nova-nota-form"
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
              disabled={!notaImportada || pdfFornecedorLocked}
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
              {user?.perfil === 'ADMIN' ? (
                <select
                  id="hospitalLocal"
                  required
                  disabled={lockedUnlessMissing('hospitalLocal')}
                  value={form.hospitalLocal}
                  onChange={set('hospitalLocal')}
                  className={inputCls}
                >
                  <option value="">Selecione...</option>
                  {form.hospitalLocal &&
                    !fornecedores.some((f) => f.razaoSocial === form.hospitalLocal) && (
                      <option value={form.hospitalLocal}>{form.hospitalLocal}</option>
                    )}
                  {fornecedores.map((f) => (
                    <option key={f.id} value={f.razaoSocial}>
                      {f.razaoSocial}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="hospitalLocal"
                  required
                  disabled={lockedUnlessMissing('hospitalLocal')}
                  value={form.hospitalLocal}
                  onChange={set('hospitalLocal')}
                  className={inputCls}
                />
              )}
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
                disabled={lockedUnlessMissing('paciente')}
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
                disabled={nonSensitiveLocked}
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
                disabled={lockedUnlessMissing('convenio')}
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
                disabled={lockedUnlessMissing('numeroGuia')}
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
                disabled={lockedUnlessMissing('dataCirurgia')}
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
                disabled={lockedUnlessMissing('cirurgiao')}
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
                disabled={lockedUnlessMissing('tipoNota')}
                value={form.tipoNota}
                onChange={set('tipoNota')}
                className={inputCls}
              >
                <option value="VENDA_DIRETA">Venda Direta</option>
                <option value="REMESSA">Remessa em Consignação</option>
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <span className={labelCls}>Classificação (opcional — Repasse ou Venda)</span>
              <div className="flex flex-wrap items-center gap-4 rounded-md border border-[#2A2C32] bg-[#131416] px-3 py-2">
                <label
                  className={`inline-flex items-center gap-2 text-xs text-[#E6E7EA] ${
                    nonSensitiveLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={nonSensitiveLocked}
                    checked={form.classificacaoNota === 'REPASSE'}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        classificacaoNota: e.target.checked ? 'REPASSE' : '',
                      }))
                    }
                    className="h-4 w-4 accent-[#2A6F68] disabled:cursor-not-allowed"
                  />
                  Repasse
                </label>
                <label
                  className={`inline-flex items-center gap-2 text-xs text-[#E6E7EA] ${
                    nonSensitiveLocked ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={nonSensitiveLocked}
                    checked={form.classificacaoNota === 'VENDA'}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        classificacaoNota: e.target.checked ? 'VENDA' : '',
                      }))
                    }
                    className="h-4 w-4 accent-[#2A6F68] disabled:cursor-not-allowed"
                  />
                  Venda
                </label>
              </div>
            </div>

            <div>
              <label htmlFor="serieNfe" className={labelCls}>
                Série NF-e *
              </label>
              <input
                id="serieNfe"
                required
                disabled={lockedUnlessMissing('serieNfe')}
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
                disabled={lockedUnlessMissing('numeroNfe')}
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
                disabled={lockedUnlessMissing('dataEmissao')}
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
                disabled={lockedUnlessMissing('chaveAcesso')}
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
                disabled={lockedUnlessMissing('valorTotal')}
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
                disabled={lockedUnlessMissing('vencimento')}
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
                disabled={lockedUnlessMissing('mesReferencia')}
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
              <div className="flex items-stretch gap-2">
                <textarea
                  id="observacoes"
                  rows={2}
                  disabled={lockedUnlessMissing('observacoes')}
                  value={form.observacoes}
                  onChange={set('observacoes')}
                  placeholder="Ex: Prótese total de joelho + cimento ortopédico (lote conferido no centro cirúrgico)"
                  className={inputCls}
                />
                {false && (
                  <button
                    type="button"
                    onClick={() => {
                      setMatError(null);
                      setShowMaterialForm((v) => !v);
                    }}
                    title="Adicionar material manualmente"
                    aria-label="Adicionar material manualmente"
                    className={`flex w-10 shrink-0 items-center justify-center rounded-md border transition ${
                      showMaterialForm
                        ? 'border-[#5EA89E] bg-[#1B2B29] text-[#7CC4BA]'
                        : 'border-[#2A2C32] bg-[#131416] text-[#9CA1AA] hover:border-[#3A3E46] hover:bg-[#1E2024] hover:text-[#F3F4F6]'
                    }`}
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                )}
              </div>

              {showMaterialForm && (
                <div className="mt-3 rounded-lg border border-[#2A2C32] bg-[#141517] p-3.5">
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#E6E7EA]">
                      Adicionar Material Manualmente
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMaterialForm(false)}
                      className="text-xs text-[#7C818B] hover:text-[#E6E7EA]"
                    >
                      Fechar
                    </button>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-6">
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-[11px] font-medium text-[#9CA1AA]">
                        Nome do Material *
                      </label>
                      <input
                        type="text"
                        value={matForm.nome}
                        onChange={(e) => setMatForm((f) => ({ ...f, nome: e.target.value }))}
                        placeholder="Ex: Parafuso Pedicular 5,0x25mm"
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-medium text-[#9CA1AA]">
                        Quantidade *
                      </label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={matForm.quantidade}
                        onChange={(e) => setMatForm((f) => ({ ...f, quantidade: e.target.value }))}
                        className={`${inputCls} tabular-nums`}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-[#9CA1AA]">
                        Valor (R$) *
                      </label>
                      <input
                        type="text"
                        value={matForm.valor}
                        onChange={(e) => setMatForm((f) => ({ ...f, valor: e.target.value }))}
                        placeholder="Ex: 450,00"
                        className={`${inputCls} tabular-nums`}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-[#9CA1AA]">
                        Lote (opcional)
                      </label>
                      <input
                        type="text"
                        value={matForm.lote}
                        onChange={(e) => setMatForm((f) => ({ ...f, lote: e.target.value }))}
                        placeholder="Ex: BGA026LH"
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-[#9CA1AA]">
                        Referência (opcional)
                      </label>
                      <input
                        type="text"
                        value={matForm.referencia}
                        onChange={(e) => setMatForm((f) => ({ ...f, referencia: e.target.value }))}
                        placeholder="Ex: 0112208"
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-medium text-[#9CA1AA]">
                        Vencimento (opcional)
                      </label>
                      <input
                        type="date"
                        value={matForm.vencimento}
                        onChange={(e) => setMatForm((f) => ({ ...f, vencimento: e.target.value }))}
                        className={inputCls}
                      />
                    </div>
                  </div>
                  {matError && (
                    <p className="mt-2 text-xs text-rose-400">{matError}</p>
                  )}
                  <div className="mt-3 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        const nomeTrim = matForm.nome.trim();
                        const qtdNum = Number(matForm.quantidade);
                        const valNum = Number(matForm.valor.replace(/\./g, '').replace(',', '.'));
                        if (!nomeTrim) {
                          setMatError('Informe o nome do material.');
                          return;
                        }
                        if (!Number.isFinite(qtdNum) || qtdNum <= 0) {
                          setMatError('Informe uma quantidade válida.');
                          return;
                        }
                        if (!Number.isFinite(valNum) || valNum <= 0) {
                          setMatError('Informe um valor válido.');
                          return;
                        }
                        setMatError(null);
                        setMateriaisManuais((prev) => [
                          ...prev,
                          {
                            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                            nome: nomeTrim,
                            quantidade: String(qtdNum),
                            valor: valNum.toFixed(2),
                            lote: matForm.lote.trim(),
                            referencia: matForm.referencia.trim(),
                            vencimento: matForm.vencimento.trim(),
                          },
                        ]);
                        setMatForm({
                          nome: '',
                          quantidade: '1',
                          valor: '',
                          lote: '',
                          referencia: '',
                          vencimento: '',
                        });
                      }}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#2A6F68] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#33827A]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Adicionar material
                    </button>
                  </div>
                </div>
              )}

              {materiaisManuais.length > 0 && (
                <ul className="mt-2.5 space-y-1.5">
                  {materiaisManuais.map((m) => (
                    <li
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#25272B] bg-[#141517] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-[#E6E7EA]">{m.nome}</span>
                        <span className="ml-2 text-[#7CC4BA] tabular-nums">
                          {m.quantidade}x · R$ {m.valor.replace('.', ',')}
                        </span>
                        {(m.lote || m.referencia || m.vencimento) && (
                          <span className="ml-2 text-[#7C818B]">
                            {[
                              m.lote ? `Lote: ${m.lote}` : null,
                              m.referencia ? `Ref: ${m.referencia}` : null,
                              m.vencimento ? `Venc: ${m.vencimento}` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setMateriaisManuais((prev) => prev.filter((item) => item.id !== m.id))
                        }
                        aria-label={`Remover ${m.nome}`}
                        className="rounded p-1 text-[#7C818B] hover:bg-[#23252A] hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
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
            disabled={submitting || !notaImportada}
            className="rounded-lg bg-[#2A6F68] px-4 py-1.5 text-xs font-medium text-white hover:bg-[#33827A] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? 'Salvando...' : 'Salvar Nota Fiscal'}
          </button>
        </div>
      </form>
        </>
      )}
    </AppShell>
  );
}
