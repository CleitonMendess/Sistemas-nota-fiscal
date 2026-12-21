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
  context: string;
  message: string;
  timestamp: string;
}

export function AdminAuditTab() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [resumo, setResumo] = useState<ResumoUsuario[]>([]);
  const [logs, setLogs] = useState<OpsLogRow[]>([]);
  const [usuarioId, setUsuarioId] = useState('');
  const [entidade, setEntidade] = useState('');
  const [acao, setAcao] = useState('');
  const [page, setPage] = useState(1);
  const [meta, setMeta] = useState({ page: 1, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ page: String(page), limit: '25' });
      if (usuarioId) params.set('usuarioId', usuarioId);
      if (entidade) params.set('entidade', entidade);
      if (acao.trim()) params.set('acao', acao.trim());

      const [audRes, logRes] = await Promise.all([
        apiFetch<{
          data: AuditRow[];
          meta: { page: number; total: number; totalPages: number };
          resumoPorUsuario: ResumoUsuario[];
        }>(`/admin/auditoria?${params.toString()}`),
        apiFetch<{ data: OpsLogRow[] }>('/admin/logs?limit=40'),
      ]);
      setRows(audRes.data);
      setMeta(audRes.meta);
      setResumo(audRes.resumoPorUsuario);
      setLogs(logRes.data);
    } finally {
      setLoading(false);
    }
  }, [page, usuarioId, entidade, acao]);

  useEffect(() => {
    void load();
  }, [load]);

  const inputCls =
    'h-9 rounded-lg border border-[#2E3138] bg-[#131416] px-3 text-xs text-[#E6E7EA] placeholder:text-[#6E737D] focus:border-[#5EA89E] focus:outline-none';

  return (
    <div className="space-y-4">
      {/* Resumo de alterações por usuário */}
      <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#D5D8DF]">
            <Users className="h-4 w-4 text-[#5EA89E]" />
            Alterações por usuário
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

      {/* Logs recentes da aplicação (sanitizados) */}
      <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-4">
        <div className="mb-3 flex items-center gap-2 text-xs font-semibold text-[#D5D8DF]">
          <ScrollText className="h-4 w-4 text-[#5EA89E]" />
          Eventos operacionais recentes (sem dados sensíveis)
        </div>
        {logs.length === 0 ? (
          <p className="text-xs text-[#7C818B]">Nenhum evento recente em memória desde o último reinício.</p>
        ) : (
          <ul className="max-h-64 divide-y divide-[#222428] overflow-y-auto text-xs">
            {logs.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center gap-2 py-2">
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
                <span className="font-mono text-[10px] text-[#7C818B]">
                  {new Date(l.timestamp).toLocaleTimeString('pt-BR', {
                    timeZone: 'America/Sao_Paulo',
                  })}
                </span>
                <span className="font-medium text-[#B8BCC6]">{l.context}</span>
                <span className="text-[#9CA1AA]">{l.message}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
