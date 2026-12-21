'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileText,
  FileUp,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  ApiError,
  BatchImportItemResult,
  BatchImportResponse,
  apiUploadBatchPdf,
  generateIdempotencyKey,
  invalidateApiCache,
} from '@/lib/api';

export const BATCH_MAX_SELECTED_FILES = 50;
const BATCH_CHUNK_MAX_FILES = 20;
const BATCH_CHUNK_MAX_BYTES = 50 * 1024 * 1024; // 50 MB por lote na API

function chunkFiles(files: File[]): Array<{ indices: number[]; files: File[] }> {
  const chunks: Array<{ indices: number[]; files: File[] }> = [];
  let currentFiles: File[] = [];
  let currentIndices: number[] = [];
  let currentBytes = 0;

  files.forEach((file, idx) => {
    const wouldExceedCount = currentFiles.length >= BATCH_CHUNK_MAX_FILES;
    const wouldExceedBytes =
      currentFiles.length > 0 && currentBytes + file.size > BATCH_CHUNK_MAX_BYTES;

    if (wouldExceedCount || wouldExceedBytes) {
      chunks.push({ indices: currentIndices, files: currentFiles });
      currentFiles = [];
      currentIndices = [];
      currentBytes = 0;
    }

    currentFiles.push(file);
    currentIndices.push(idx);
    currentBytes += file.size;
  });

  if (currentFiles.length > 0) {
    chunks.push({ indices: currentIndices, files: currentFiles });
  }
  return chunks;
}

interface EmpresaOption {
  id: string;
  razaoSocial: string;
}

interface BatchUploadPanelProps {
  files: File[];
  isAdmin: boolean;
  fornecedores: EmpresaOption[];
  onAddMore: () => void;
  onRemoveFile: (index: number) => void;
  onReplaceFiles: (files: File[]) => void;
  onClear: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BatchUploadPanel({
  files,
  isAdmin,
  fornecedores,
  onAddMore,
  onRemoveFile,
  onReplaceFiles,
  onClear,
}: BatchUploadPanelProps) {
  const [fornecedorId, setFornecedorId] = useState('');
  const [classificacaoNota, setClassificacaoNota] = useState<'' | 'REPASSE' | 'VENDA'>('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BatchImportResponse | null>(null);
  const [liveResults, setLiveResults] = useState<Array<BatchImportItemResult | undefined>>([]);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
    currentChunk: number;
    totalChunks: number;
  } | null>(null);

  const handleImportBatch = async () => {
    if (files.length === 0 || submitting) return;
    setError(null);
    setResult(null);
    setSubmitting(true);

    const chunks = chunkFiles(files);
    const aggregatedResults: Array<BatchImportItemResult | undefined> = new Array(files.length).fill(
      undefined,
    );
    setLiveResults([...aggregatedResults]);
    setProgress({ done: 0, total: files.length, currentChunk: 1, totalChunks: chunks.length });

    let importadas = 0;
    let duplicadas = 0;
    let erros = 0;
    let done = 0;
    let lastChunkError: string | null = null;

    try {
      for (let c = 0; c < chunks.length; c++) {
        const chunk = chunks[c];
        setProgress({
          done,
          total: files.length,
          currentChunk: c + 1,
          totalChunks: chunks.length,
        });

        try {
          const res = await apiUploadBatchPdf(chunk.files, {
            fornecedorId: isAdmin && fornecedorId ? fornecedorId : undefined,
            classificacaoNota: classificacaoNota || undefined,
            idempotencyKey: generateIdempotencyKey(),
          });

          importadas += res.importadas;
          duplicadas += res.duplicadas;
          erros += res.erros;

          chunk.indices.forEach((origIdx, localIdx) => {
            aggregatedResults[origIdx] = res.resultados[localIdx];
          });
        } catch (err) {
          const msg =
            err instanceof ApiError
              ? err.message
              : 'Erro inesperado ao enviar este lote de notas fiscais.';
          lastChunkError = msg;
          erros += chunk.files.length;
          chunk.indices.forEach((origIdx, localIdx) => {
            aggregatedResults[origIdx] = {
              arquivo: chunk.files[localIdx].name,
              status: 'ERRO',
              mensagem: msg,
            };
          });
        }

        done += chunk.files.length;
        setLiveResults([...aggregatedResults]);
        setProgress({
          done,
          total: files.length,
          currentChunk: Math.min(c + 1, chunks.length),
          totalChunks: chunks.length,
        });
      }

      setResult({
        total: files.length,
        importadas,
        duplicadas,
        erros,
        resultados: aggregatedResults.map((item, idx) =>
          item ?? {
            arquivo: files[idx].name,
            status: 'ERRO',
            mensagem: 'Sem resposta do servidor para este arquivo.',
          },
        ),
      });

      if (lastChunkError && importadas === 0 && duplicadas === 0) {
        setError(lastChunkError);
      }

      if (importadas > 0) {
        invalidateApiCache('/notas');
        invalidateApiCache('/dashboard');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRetryFailed = () => {
    if (!result) return;
    const failedFiles = files.filter((_, idx) => result.resultados[idx]?.status === 'ERRO');
    setResult(null);
    setLiveResults([]);
    setProgress(null);
    setError(null);
    onReplaceFiles(failedFiles);
  };

  const inputCls =
    'w-full rounded-md border border-[#2A2C32] bg-[#141517] px-2.5 py-1.5 text-xs text-[#E6E7EA] focus:border-[#2A6F68] focus:outline-none';

  return (
    <div className="space-y-4 rounded-xl border border-[#25272B] bg-[#18191B] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#25272B] pb-3">
        <div>
          <h2 className="text-sm font-semibold text-[#F3F4F6]">
            {files.length} arquivo(s) selecionado(s)
          </h2>
          <p className="text-[11px] text-[#7C818B]">
            Cada PDF ou XML será lido e cadastrado individualmente (máx. {BATCH_MAX_SELECTED_FILES} arquivos por seleção, enviados automaticamente em lotes de até {BATCH_CHUNK_MAX_FILES}).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!submitting && (
            <>
              <button
                type="button"
                onClick={onAddMore}
                disabled={files.length >= BATCH_MAX_SELECTED_FILES}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2A2C32] bg-[#141517] px-2.5 py-1.5 text-xs text-[#D1D5DB] transition hover:border-[#3A3D45] hover:text-white disabled:opacity-50"
              >
                <FileUp className="h-3.5 w-3.5" />
                Adicionar mais
              </button>
              <button
                type="button"
                onClick={onClear}
                className="inline-flex items-center gap-1 rounded-md border border-[#2A2C32] px-2.5 py-1.5 text-xs text-[#9CA1AA] transition hover:border-rose-900/60 hover:text-rose-300"
              >
                <X className="h-3.5 w-3.5" />
                Limpar fila
              </button>
            </>
          )}
          {submitting && progress && (
        <div className="space-y-1.5 rounded-lg border border-[#2A2C32] bg-[#141517] px-3.5 py-2.5 text-xs">
          <div className="flex items-center justify-between text-[11px] text-[#9CA1AA]">
            <span>
              {progress.totalChunks > 1
                ? `Enviando em lotes automáticos (lote ${progress.currentChunk} de ${progress.totalChunks})`
                : 'Processando arquivos do lote'}
            </span>
            <span className="font-medium text-[#E6E7EA]">
              {progress.done} / {progress.total}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#25272B]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {!result && (
            <button
              type="button"
              disabled={submitting || files.length === 0}
              onClick={handleImportBatch}
              className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {progress && progress.totalChunks > 1
                    ? `Enviando lote ${progress.currentChunk}/${progress.totalChunks} (${progress.done}/${progress.total})...`
                    : `Importando ${files.length} nota(s)...`}
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Importar {files.length} Nota(s)
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-rose-900/60 bg-rose-950/45 px-3 py-2 text-xs text-rose-200"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Fechar erro"
            className="rounded p-0.5 text-rose-300/80 hover:text-rose-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {submitting && progress && (
        <div className="space-y-1.5 rounded-lg border border-[#2A2C32] bg-[#141517] px-3.5 py-2.5 text-xs">
          <div className="flex items-center justify-between text-[11px] text-[#9CA1AA]">
            <span>
              {progress.totalChunks > 1
                ? `Enviando em lotes automáticos (lote ${progress.currentChunk} de ${progress.totalChunks})`
                : 'Processando arquivos do lote'}
            </span>
            <span className="font-medium text-[#E6E7EA]">
              {progress.done} / {progress.total}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#25272B]">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }}
            />
          </div>
        </div>
      )}

      {!result && (
        <div className="grid gap-3 sm:grid-cols-2">
          {isAdmin && (
            <div>
              <label htmlFor="batch-fornecedor" className="mb-1 block text-[11px] text-[#9CA1AA]">
                Fornecedor padrão (opcional — resolvido automaticamente pelo CNPJ do arquivo)
              </label>
              <select
                id="batch-fornecedor"
                disabled={submitting}
                value={fornecedorId}
                onChange={(e) => setFornecedorId(e.target.value)}
                className={inputCls}
              >
                <option value="">Detectar automaticamente pelo CNPJ</option>
                {fornecedores.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.razaoSocial}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="batch-classificacao" className="mb-1 block text-[11px] text-[#9CA1AA]">
              Classificação padrão (opcional)
            </label>
            <select
              id="batch-classificacao"
              disabled={submitting}
              value={classificacaoNota}
              onChange={(e) => setClassificacaoNota(e.target.value as '' | 'REPASSE' | 'VENDA')}
              className={inputCls}
            >
              <option value="">Não definir</option>
              <option value="REPASSE">Repasse</option>
              <option value="VENDA">Venda</option>
            </select>
          </div>
        </div>
      )}

      {result && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#2A2C32] bg-[#141517] px-3.5 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-[#9CA1AA]">
              Total: <strong className="text-[#F3F4F6]">{result.total}</strong>
            </span>
            <span className="text-emerald-400">
              Importadas: <strong>{result.importadas}</strong>
            </span>
            {result.duplicadas > 0 && (
              <span className="text-amber-300">
                Duplicadas: <strong>{result.duplicadas}</strong>
              </span>
            )}
            {result.erros > 0 && (
              <span className="text-rose-400">
                Erros: <strong>{result.erros}</strong>
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {result.erros > 0 && (
              <button
                type="button"
                onClick={handleRetryFailed}
                className="inline-flex items-center gap-1 rounded-md border border-amber-800/60 bg-amber-950/30 px-2.5 py-1 text-xs text-amber-200 hover:bg-amber-950/50"
              >
                <RefreshCw className="h-3 w-3" />
                Manter apenas erros
              </button>
            )}
            <Link
              href="/notas"
              className="inline-flex items-center gap-1 rounded-md bg-[#2A6F68] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#33827A]"
            >
              Ver lista de notas
            </Link>
          </div>
        </div>
      )}

      <ul className="divide-y divide-[#25272B] rounded-lg border border-[#25272B] bg-[#141517]">
        {files.map((file, idx) => {
          const itemRes = result?.resultados[idx] ?? liveResults[idx];
          return (
            <li
              key={`${file.name}-${file.size}-${file.lastModified}-${idx}`}
              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-[#7C818B]" />
                <div className="min-w-0">
                  <p className="truncate font-medium text-[#E6E7EA]">{file.name}</p>
                  <p className="text-[11px] text-[#7C818B]">
                    {formatFileSize(file.size)}
                    {itemRes?.numeroNfe ? ` · NF-e ${itemRes.numeroNfe}` : ''}
                    {itemRes?.mensagem ? ` · ${itemRes.mensagem}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {itemRes ? (
                  <>
                    <span
                      className={
                        itemRes.status === 'IMPORTADA'
                          ? 'rounded-full border border-emerald-800/60 bg-emerald-950/40 px-2 py-0.5 text-[11px] font-medium text-emerald-300'
                          : itemRes.status === 'DUPLICADA'
                            ? 'rounded-full border border-amber-800/60 bg-amber-950/40 px-2 py-0.5 text-[11px] font-medium text-amber-300'
                            : 'rounded-full border border-rose-800/60 bg-rose-950/40 px-2 py-0.5 text-[11px] font-medium text-rose-300'
                      }
                    >
                      {itemRes.status === 'IMPORTADA'
                        ? 'Importada'
                        : itemRes.status === 'DUPLICADA'
                          ? 'Duplicada'
                          : 'Erro'}
                    </span>
                    {itemRes.notaId && (
                      <Link
                        href={`/notas/${itemRes.notaId}`}
                        className="inline-flex items-center gap-1 text-[11px] text-[#5EA89E] hover:underline"
                      >
                        Abrir
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => onRemoveFile(idx)}
                    aria-label={`Remover ${file.name}`}
                    className="rounded p-1 text-[#7C818B] transition hover:bg-[#222429] hover:text-rose-400 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
