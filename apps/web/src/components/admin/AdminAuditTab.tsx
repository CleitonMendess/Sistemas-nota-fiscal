'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { History, RefreshCw, ScrollText, Users } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatAdminAcao } from '@/lib/admin-utils';

interface AuditRow {
  id: string;
  acao: string;
  entidade: string;
  entidadeId: string;
  detalhe: Record<string, unknown>;
  ipHashCurto: string;
  criadoEm: string;
  usuario: { id: string; nome: string; emailMascarado: string; perfil: string };
  empresa: { id: string; razaoSocial: string } | null;
}

interface ResumoUsuario {
  usuarioId: string;
  nome: string;
  perfil: string;
  totalAcoes: number;
}

interface OpsLogRow {
  id: number;
  level: 'INFO' | 'WARN' | 'ERROR';
  source: 'API' | 'WEB' | 'UPLOAD' | 'AUTH' | 'SYSTEM';
  context: string;
  message: string;
  method?: string;
  path?: string;
  statusCode?: number;
  durationMs?: number;
  meta?: Record<string, string | number | boolean>;
  timestamp: string;
}

interface OpsLogSummary {
  totalBuffered: number;
  maxBuffer: number;
  errors: number;
  warns: number;
  uploads: number;
}

const SOURCE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Todas' },
  { value: 'UPLOAD', label: 'Upload' },
  { value: 'API', label: 'API' },
  { value: 'WEB', label: 'Web' },
  { value: 'AUTH', label: 'Auth' },
  { value: 'SYSTEM', label: 'Sistema' },
];

const LEVEL_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Todos' },
  { value: 'ERROR', label: 'Erros' },
  { value: 'WARN', label: 'Avisos' },
  { value: 'INFO', label: 'Info' },
];

export function AdminAuditTab() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [resumo, setResumo] = useState<ResumoUsuario[]>([]);
  const [logs, setLogs] = useState<OpsLogRow[]>([]);
  const [logSummary, setLogSummary] = useState<OpsLogSummary | null>(null);

  const [usuarioId, setUsuarioId] = useState('');
  const [entidade, setEntidade] = useState('');
  const [acao, setAcao] = useState('');
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const [logSource, setLogSource] = useState('');
  const [logLevel, setLogLevel] = useState('');
  const [logSearch, setLogSearch] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);

  const loadAuditoria = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '25' });
      if (usuarioId) params.set('usuarioId', usuarioId);
      if (entidade) params.set('entidade', entidade);
      if (acao.trim()) params.set('acao', acao.trim());

      const audRes = await apiFetch<{
        data: AuditRow[];
        meta: { page: number; total: number; totalPages: number };
        resumoPorUsuario: ResumoUsuario[];
      }>(`/admin/auditoria?${params.toString()}`);
      setRows(audRes.data);
      setMeta(audRes.meta);
      setResumo(audRes.resumoPorUsuario);
    } finally {
      setLoading(false);
    }
  }, [page, usuarioId, entidade, acao]);

  const loadLogs = useCallback(async () => {
    const params = new URLSearchParams({ limit: '80' });
    if (logSource) params.set('source', logSource);
    if (logLevel) params.set('level', logLevel);
    if (logSearch.trim()) params.set('search', logSearch.trim());

    const logRes = await apiFetch<{ summary?: OpsLogSummary; data: OpsLogRow[] }>(
      `/admin/logs?${params.toString()}`,
    );
    setLogs(logRes.data);
    if (logRes.summary) setLogSummary(logRes.summary);
  }, [logSource, logLevel, logSearch]);

  useEffect(() => {
    void loadAuditoria();
  }, [loadAuditoria]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  // Auto-refresh desligado por padrão para não pesar a tela nem a VPS
  useEffect(() => {
    if (!autoRefresh) return;
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadLogs();
      }
    }, 15_000);
    return () => clearInterval(id);
  }, [autoRefresh, loadLogs]);

  const inputCls =
    'h-8 rounded-lg border border-[#2E3138] bg-[#131416] px-2.5 text-xs text-[#E6E7EA] placeholder:text-[#6E737D] focus:border-[#5EA89E] focus:outline-none';

  return (
    <div className="space-y-4">
      {/* Logs leves em memória (API / Web / Upload / Erros) */}
      <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#D5D8DF]">
            <ScrollText className="h-4 w-4 text-[#5EA89E]" />
            <span>Logs do sistema (API · Web · Upload)</span>
            {logSummary && (
              <span className="inline-flex items-center gap-1.5 text-[10px] font-medium text-[#8E939E]">
                <span className="rounded bg-[#131416] px-1.5 py-0.5 tabular-nums">
                  {logSummary.totalBuffered}/{logSummary.maxBuffer}
                </span>
                {logSummary.errors > 0 && (
                  <span className="rounded bg-rose-950/60 px-1.5 py-0.5 text-rose-300 tabular-nums">
                    {logSummary.errors} erro(s)
                  </span>
                )}
                {logSummary.uploads > 0 && (
                  <span className="rounded bg-[#162927] px-1.5 py-0.5 text-[#7AC4BA] tabular-nums">
                    {logSummary.uploads} upload(s)
                  </span>
                )}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                autoRefresh
                  ? 'border-[#2A6F68] bg-[#162927] text-[#8AD0C6]'
                  : 'border-[#2E3138] bg-[#131416] text-[#9CA1AA] hover:text-white'
              }`}
            >
              {autoRefresh ? 'Auto: 15s' : 'Auto: Pausado'}
            </button>
            <button
              type="button"
              onClick={() => void loadLogs()}
              className="inline-flex items-center gap-1 rounded-lg border border-[#2E3138] bg-[#131416] px-2.5 py-1 text-[11px] text-[#C9CCD1] hover:bg-[#212328]"
            >
              <RefreshCw className="h-3 w-3" />
              Atualizar
            </button>
          </div>
        </div>

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1">
            {SOURCE_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setLogSource(opt.value)}
                className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                  logSource === opt.value
                    ? 'border-[#5EA89E] bg-[#162927] text-[#8AD0C6]'
                    : 'border-[#2A2C32] bg-[#131416] text-[#9CA1AA] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1">
            {LEVEL_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setLogLevel(opt.value)}
                className={`rounded-md border px-2 py-0.5 text-[11px] transition ${
                  logLevel === opt.value
                    ? 'border-[#5EA89E] bg-[#162927] text-[#8AD0C6]'
                    : 'border-[#2A2C32] bg-[#131416] text-[#9CA1AA] hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={logSearch}
            onChange={(e) => setLogSearch(e.target.value)}
            placeholder="Buscar rota ou mensagem..."
            className={`${inputCls} min-w-[160px] flex-1`}
          />
        </div>

        {logs.length === 0 ? (
          <p className="py-4 text-center text-xs text-[#7C818B]">
            Nenhum log para os filtros atuais.
          </p>
        ) : (
          <ul className="max-h-72 divide-y divide-[#222428] overflow-y-auto text-[11px]">
            {logs.map((l) => {
              const metaPairs = l.meta
                ? Object.entries(l.meta)
                    .map(([k, v]) => `${k}: ${String(v)}`)
                    .join(' · ')
                : '';
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-x-2 gap-y-1 py-2">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      l.level === 'ERROR'
                        ? 'bg-rose-950/60 text-rose-300'
                        : l.level === 'WARN'
                          ? 'bg-amber-950/60 text-amber-300'
                          : 'bg-[#162927] text-[#7AC4BA]'
                    }`}
                  >
                    {l.level}
                  </span>
                  <span className="rounded border border-[#2A2C32] bg-[#131416] px-1.5 py-0.5 text-[10px] text-[#B8BCC6]">
                    {l.source || 'SYSTEM'}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-[#7C818B]">
                    {new Date(l.timestamp).toLocaleTimeString('pt-BR', {
                      timeZone: 'America/Sao_Paulo',
                    })}
                  </span>
                  {(typeof l.statusCode === 'number' || typeof l.durationMs === 'number') && (
                    <span className="rounded bg-[#222429] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-[#C9CCD1]">
                      {typeof l.statusCode === 'number' ? l.statusCode : ''}
                      {typeof l.statusCode === 'number' && typeof l.durationMs === 'number'
                        ? ' · '
                        : ''}
                      {typeof l.durationMs === 'number' ? `${l.durationMs}ms` : ''}
                    </span>
                  )}
                  <span className="font-medium text-[#E6E7EA]">{l.message}</span>
                  {metaPairs && (
                    <span className="font-mono text-[10px] text-[#8E939E]">({metaPairs})</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Resumo de alterações por usuário */}
      <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#D5D8DF]">
            <Users className="h-4 w-4 text-[#5EA89E]" />
            Alterações por usuário
          </div>
          <button
            type="button"
            onClick={() => void loadAuditoria()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#2E3138] bg-[#131416] px-2.5 py-1 text-[11px] text-[#C9CCD1] hover:bg-[#212328]"
          >
            <RefreshCw className="h-3 w-3" />
            Atualizar
          </button>
        </div>
        {resumo.length === 0 ? (
          <p className="text-xs text-[#7C818B]">Nenhuma atividade registrada neste filtro.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {resumo.map((u) => (
              <button
                key={u.usuarioId}
                type="button"
                onClick={() => {
                  setUsuarioId((prev) => (prev === u.usuarioId ? '' : u.usuarioId));
                  setPage(1);
                }}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs transition ${
                  usuarioId === u.usuarioId
                    ? 'border-[#5EA89E] bg-[#162927] text-[#8AD0C6]'
                    : 'border-[#2A2C32] bg-[#131416] text-[#C9CCD1] hover:border-[#3B3F47]'
                }`}
              >
                <span className="font-medium">{u.nome}</span>
                <span className="rounded bg-[#23252A] px-1.5 py-0.5 text-[10px] tabular-nums text-[#E6E7EA]">
                  {u.totalAcoes}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Filtros e tabela de auditoria */}
      <div className="rounded-xl border border-[#25272B] bg-[#18191B]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#25272B] p-4">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#D5D8DF]">
            <History className="h-4 w-4 text-[#5EA89E]" />
            Registros de auditoria ({meta.total})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar por entidade"
              value={entidade}
              onChange={(e) => {
                setEntidade(e.target.value);
                setPage(1);
              }}
              className={inputCls}
            >
              <option value="">Todas as áreas</option>
              <option value="NotaFiscal">Notas Fiscais</option>
              <option value="Usuario">Usuários</option>
              <option value="Empresa">Empresas</option>
              <option value="Sistema">Sistema</option>
            </select>
            <input
              type="text"
              value={acao}
              onChange={(e) => {
                setAcao(e.target.value);
                setPage(1);
              }}
              placeholder="Filtrar ação..."
              className={inputCls}
            />
            {usuarioId && (
              <button
                type="button"
                onClick={() => {
                  setUsuarioId('');
                  setPage(1);
                }}
                className="rounded-lg border border-[#2A6F68]/60 bg-[#162927] px-2.5 py-1.5 text-xs text-[#7AC4BA]"
              >
                Limpar usuário
              </button>
            )}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#25272B] bg-[#141517] text-[11px] text-[#8E939E]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Data / Hora</th>
                <th className="px-4 py-2.5 font-medium">Usuário</th>
                <th className="px-4 py-2.5 font-medium">Ação</th>
                <th className="px-4 py-2.5 font-medium">Área</th>
                <th className="px-4 py-2.5 font-medium">Origem (hash)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222428]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[#7C818B]">
                    Carregando registros...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[#7C818B]">
                    Nenhum registro encontrado.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="hover:bg-[#1E2024]/70">
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-[#9CA1AA]">
                      {new Date(r.criadoEm).toLocaleString('pt-BR', {
                        timeZone: 'America/Sao_Paulo',
                      })}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#E6E7EA]">{r.usuario.nome}</div>
                      <div className="text-[10px] text-[#7C818B]">
                        {r.usuario.emailMascarado} · {r.usuario.perfil === 'ADMIN' ? 'Equipe' : 'Fornecedor'}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-medium text-[#D5D8DF]">
                      {formatAdminAcao(r.acao)}
                    </td>
                    <td className="px-4 py-2.5 text-[#9CA1AA]">
                      {r.entidade}
                      {r.empresa ? ` · ${r.empresa.razaoSocial}` : ''}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[10px] text-[#7C818B]">
                      {r.ipHashCurto}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between border-t border-[#25272B] px-4 py-2.5 text-xs text-[#8E939E]">
          <span>
            Página {meta.page} de {meta.totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border border-[#2E3138] px-2.5 py-1 hover:bg-[#212328] disabled:opacity-40"
            >
              Anterior
            </button>
            <button
              type="button"
              disabled={page >= meta.totalPages}
              onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
              className="rounded border border-[#2E3138] px-2.5 py-1 hover:bg-[#212328] disabled:opacity-40"
            >
              Próxima
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
