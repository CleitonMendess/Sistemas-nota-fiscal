'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { formatCnpj } from '@opme/shared';
import { AppShell } from '@/components/AppShell';
import { ApiError, apiFetch } from '@/lib/api';

interface Empresa {
  id: string;
  razaoSocial: string;
  cnpj: string;
  tipo: 'HOSPITAL' | 'FORNECEDOR';
  statusAtivo: boolean;
  _count?: { usuarios: number; notas: number };
}

export default function EmpresasPage() {
  const [empresas, setEmpresas] = useState<Empresa[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [razaoSocial, setRazaoSocial] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ data: Empresa[] }>('/empresas?limit=100');
      setEmpresas(res.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiFetch('/empresas', {
        method: 'POST',
        body: { razaoSocial, cnpj, tipo: 'FORNECEDOR' },
      });
      setRazaoSocial('');
      setCnpj('');
      setShowCreate(false);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao cadastrar fornecedor.');
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (emp: Empresa) => {
    const next = !emp.statusAtivo;
    const msg = next
      ? `Reativar o fornecedor ${emp.razaoSocial}?`
      : `Inativar ${emp.razaoSocial}? Todos os usuários desta empresa perderão acesso imediatamente e não poderão emitir novas notas. O histórico permanece preservado.`;
    if (!window.confirm(msg)) return;

    try {
      await apiFetch(`/empresas/${emp.id}/status`, {
        method: 'PATCH',
        body: { statusAtivo: next },
      });
      await load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Erro ao alterar status.');
    }
  };

  return (
    <AppShell requiredRole="ADMIN">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[#F3F4F6]">
            Empresas & Fornecedores OPME
          </h1>
          <p className="mt-0.5 text-xs text-[#7C818B]">
            Cadastre e controle o acesso dos fornecedores homologados no hospital
          </p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#2A6F68] px-4 py-2 text-sm font-medium text-white hover:bg-[#33827A]"
        >
          <Plus className="h-4 w-4" />
          Novo Fornecedor
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-[#25272B] bg-[#18191B]">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-[#25272B] bg-[#141517] text-[11px] font-medium uppercase tracking-wider text-[#7C818B]">
            <tr>
              <th scope="col" className="px-5 py-3">
                Razão Social
              </th>
              <th scope="col" className="px-5 py-3">
                CNPJ
              </th>
              <th scope="col" className="px-5 py-3">
                Tipo
              </th>
              <th scope="col" className="px-5 py-3">
                Notas
              </th>
              <th scope="col" className="px-5 py-3">
                Status
              </th>
              <th scope="col" className="px-5 py-3 text-right">
                Ações
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#222428]">
            {loading ? (
              <tr>
                <td colSpan={6} className="px-5 py-8 text-center text-xs text-[#7C818B]">
                  Carregando empresas...
                </td>
              </tr>
            ) : (
              empresas.map((e) => (
                <tr key={e.id} className="hover:bg-[#1E2024]">
                  <td className="px-5 py-3 font-medium text-[#E6E7EA]">{e.razaoSocial}</td>
                  <td className="px-5 py-3 font-mono text-xs text-[#9CA1AA] tabular-nums">
                    {formatCnpj(e.cnpj)}
                  </td>
                  <td className="px-5 py-3 text-xs text-[#9CA1AA]">
                    {e.tipo === 'HOSPITAL' ? 'Hospital' : 'Fornecedor OPME'}
                  </td>
                  <td className="px-5 py-3 text-xs text-[#9CA1AA] tabular-nums">
                    {e._count?.notas ?? 0}
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                        e.statusAtivo
                          ? 'border-emerald-900/50 bg-emerald-950/35 text-emerald-300'
                          : 'border-[#2E3137] bg-[#1F2126] text-[#8B909A]'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          e.statusAtivo ? 'bg-emerald-400' : 'bg-[#6E737D]'
                        }`}
                      />
                      {e.statusAtivo ? 'Ativa' : 'Inativa'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right">
                    {e.tipo === 'FORNECEDOR' ? (
                      <button
                        onClick={() => toggleStatus(e)}
                        className="text-xs font-medium text-[#5EA89E] hover:underline"
                      >
                        {e.statusAtivo ? 'Inativar' : 'Reativar'}
                      </button>
                    ) : (
                      <span className="text-xs text-[#555963]">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleCreate}
            className="w-full max-w-md rounded-xl border border-[#2A2C32] bg-[#18191B] p-6"
          >
            <h2 className="text-base font-semibold text-[#F3F4F6]">Cadastrar Fornecedor OPME</h2>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">
                  Razão Social *
                </label>
                <input
                  required
                  value={razaoSocial}
                  onChange={(e) => setRazaoSocial(e.target.value)}
                  placeholder="Ex: BioImplantes Ltda"
                  className="w-full rounded-lg border border-[#2A2C32] bg-[#131416] px-3 py-2 text-sm text-[#E6E7EA] placeholder-[#6E737D] focus:border-[#5EA89E] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">CNPJ *</label>
                <input
                  required
                  value={cnpj}
                  onChange={(e) => setCnpj(e.target.value)}
                  placeholder="00.000.000/0001-00"
                  className="w-full rounded-lg border border-[#2A2C32] bg-[#131416] px-3 py-2 text-sm text-[#E6E7EA] placeholder-[#6E737D] focus:border-[#5EA89E] focus:outline-none"
                />
              </div>
              {error && (
                <div className="rounded-lg border border-rose-900/50 bg-rose-950/40 p-2.5 text-xs text-rose-300">
                  {error}
                </div>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg border border-[#2A2C32] bg-[#131416] px-4 py-2 text-sm font-medium text-[#C9CCD1] hover:bg-[#212328]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#2A6F68] px-4 py-2 text-sm font-medium text-white hover:bg-[#33827A] disabled:opacity-60"
              >
                {busy ? 'Salvando...' : 'Cadastrar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
