'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Eye,
  LogOut,
  Pencil,
  RefreshCw,
  Trash2,
  UserCheck,
  Users,
  Wifi,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, apiFetch, SessionUser } from '@/lib/api';
import { formatPresenceLabel } from '@/lib/admin-utils';
import { StepUpConfirmModal } from './StepUpConfirmModal';

interface PresencaUser {
  id: string;
  nome: string;
  email: string;
  perfil: 'ADMIN' | 'FORNECEDOR';
  isGestor: boolean;
  ativo: boolean;
  empresaId: string | null;
  empresaNome: string | null;
  ultimoAcessoEm: string | null;
  criadoEm: string;
  sessoesAtivasCount: number;
  statusPresenca: 'ONLINE' | 'RECENTE_24H' | 'OFFLINE';
}

interface PresencaResponse {
  resumo: {
    onlineAgora: number;
    ativosTotal: number;
    inativosTotal: number;
    sessoesAbertasTotal: number;
  };
  data: PresencaUser[];
}

export function AdminUsersTab() {
  const router = useRouter();
  const { user, startImpersonation } = useAuth();
  const [resumo, setResumo] = useState<PresencaResponse['resumo'] | null>(null);
  const [users, setUsers] = useState<PresencaUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<PresencaUser | null>(null);
  const [editNome, setEditNome] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editNovaSenha, setEditNovaSenha] = useState('');
  const [editAtivo, setEditAtivo] = useState(true);
  const [editIsGestor, setEditIsGestor] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<PresencaUser | null>(null);
  const [impersonateTarget, setImpersonateTarget] = useState<PresencaUser | null>(null);
  const [modalSubmitting, setModalSubmitting] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<PresencaResponse>('/admin/usuarios/presenca');
      setResumo(res.resumo);
      setUsers(res.data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao carregar usuários.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openEdit = (u: PresencaUser) => {
    setEditTarget(u);
    setEditNome(u.nome);
    setEditEmail(u.email);
    setEditNovaSenha('');
    setEditAtivo(u.ativo);
    setEditIsGestor(u.isGestor);
    setError(null);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    setError(null);
    setFeedback(null);
    try {
      await apiFetch(`/usuarios/${editTarget.id}`, {
        method: 'PATCH',
        body: {
          nome: editNome.trim(),
          email: editEmail.trim(),
          ativo: editAtivo,
          ...(editTarget.perfil === 'ADMIN' ? { isGestor: editIsGestor } : {}),
          ...(editNovaSenha.trim() ? { novaSenha: editNovaSenha.trim() } : {}),
        },
      });
      setFeedback(`Usuário ${editNome} atualizado com sucesso.`);
      setEditTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar alterações.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRevokeSessions = async (u: PresencaUser) => {
    setError(null);
    setFeedback(null);
    try {
      const res = await apiFetch<{ sessoesRevogadas: number }>(
        `/admin/sessoes/revogar/${u.id}`,
        {
          method: 'POST',
          body: { motivo: 'Encerrado pelo gestor no painel admin' },
        },
      );
      setFeedback(`${res.sessoesRevogadas} sessão(ões) encerrada(s) para ${u.nome}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Erro ao encerrar sessões.');
    }
  };

  const handleConfirmDelete = async ({
    senhaAtualAdmin,
    motivo,
  }: {
    senhaAtualAdmin: string;
    motivo: string;
  }) => {
    if (!deleteTarget) return;
    setModalSubmitting(true);
    setModalError(null);
    try {
      const res = await apiFetch<{ modo: 'HARD_DELETED' | 'ANONYMIZED_LGPD' }>(
        `/usuarios/${deleteTarget.id}`,
        {
          method: 'DELETE',
          body: { senhaAtualAdmin, motivo },
        },
      );
      setFeedback(
        res.modo === 'HARD_DELETED'
          ? `Usuário ${deleteTarget.nome} excluído definitivamente.`
          : `Usuário ${deleteTarget.nome} desativado e anonimizado (histórico preservado).`,
      );
      setDeleteTarget(null);
      await load();
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : 'Erro ao remover usuário.');
    } finally {
      setModalSubmitting(false);
    }
  };

  const handleConfirmImpersonate = async ({
    senhaAtualAdmin,
    motivo,
  }: {
    senhaAtualAdmin: string;
    motivo: string;
  }) => {
    if (!impersonateTarget) return;
    setModalSubmitting(true);
    setModalError(null);
    try {
      const res = await apiFetch<{
        token: string;
        impersonatedBy: string;
        usuario: SessionUser;
      }>(`/admin/impersonate/${impersonateTarget.id}`, {
        method: 'POST',
        body: { senhaAtualAdmin, motivo },
      });
      startImpersonation(res.token, res.usuario, res.impersonatedBy);
      setImpersonateTarget(null);
      router.push('/notas');
    } catch (err) {
      setModalError(err instanceof ApiError ? err.message : 'Erro ao iniciar visualização.');
    } finally {
      setModalSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {feedback && (
        <div className="rounded-lg border border-emerald-900/50 bg-emerald-950/35 px-3.5 py-2 text-xs text-emerald-300">
          {feedback}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-900/60 bg-rose-950/40 px-3.5 py-2 text-xs text-rose-200"
        >
          {error}
        </div>
      )}

      {/* Cards de presença em tempo real */}
      {resumo && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[#8E939E]">
              <span>Online agora (5 min)</span>
              <Wifi className="h-3.5 w-3.5 text-emerald-400" />
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-emerald-400">
              {resumo.onlineAgora}
            </div>
          </div>
          <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[#8E939E]">
              <span>Usuários ativos</span>
              <UserCheck className="h-3.5 w-3.5 text-[#5EA89E]" />
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[#F1F2F4]">
              {resumo.ativosTotal}
            </div>
          </div>
          <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[#8E939E]">
              <span>Usuários inativos</span>
              <Users className="h-3.5 w-3.5 text-[#7C818B]" />
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[#9CA1AA]">
              {resumo.inativosTotal}
            </div>
          </div>
          <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-[#8E939E]">
              <span>Sessões abertas</span>
              <LogOut className="h-3.5 w-3.5 text-amber-400" />
            </div>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[#F1F2F4]">
              {resumo.sessoesAbertasTotal}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-[#25272B] bg-[#18191B]">
        <div className="flex items-center justify-between border-b border-[#25272B] px-4 py-3">
          <span className="text-xs font-semibold text-[#D5D8DF]">
            Contas e sessões ativas ({users.length})
          </span>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1 rounded-lg border border-[#2E3138] bg-[#131416] px-2.5 py-1 text-xs text-[#C9CCD1] hover:bg-[#212328]"
          >
            <RefreshCw className="h-3 w-3" />
            Atualizar
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#25272B] bg-[#141517] text-[11px] text-[#8E939E]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Usuário</th>
                <th className="px-4 py-2.5 font-medium">Perfil</th>
                <th className="px-4 py-2.5 font-medium">Presença</th>
                <th className="px-4 py-2.5 font-medium">Último acesso</th>
                <th className="px-4 py-2.5 font-medium">Sessões</th>
                <th className="px-4 py-2.5 text-right font-medium">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222428]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-[#7C818B]">
                    Carregando usuários...
                  </td>
                </tr>
              ) : (
                users.map((u) => (
                  <tr key={u.id} className="hover:bg-[#1E2024]/70">
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[#E6E7EA]">{u.nome}</div>
                      <div className="text-[11px] text-[#7C818B]">
                        {u.email}
                        {u.empresaNome ? ` · ${u.empresaNome}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5">
                      <span className="rounded border border-[#2E3138] bg-[#131416] px-2 py-0.5 text-[10px] font-medium text-[#C9CCD1]">
                        {u.perfil === 'ADMIN'
                          ? u.isGestor
                            ? 'Admin Gestor'
                            : 'Admin'
                          : 'Fornecedor'}
                      </span>
                      {!u.ativo && (
                        <span className="ml-1 rounded border border-rose-900/60 bg-rose-950/40 px-1.5 py-0.5 text-[10px] text-rose-300">
                          Inativo
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          u.statusPresenca === 'ONLINE'
                            ? 'border-emerald-800/60 bg-emerald-950/40 text-emerald-300'
                            : u.statusPresenca === 'RECENTE_24H'
                              ? 'border-amber-800/60 bg-amber-950/35 text-amber-300'
                              : 'border-[#2E3138] bg-[#131416] text-[#8E939E]'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            u.statusPresenca === 'ONLINE'
                              ? 'bg-emerald-400'
                              : u.statusPresenca === 'RECENTE_24H'
                                ? 'bg-amber-400'
                                : 'bg-[#6E737D]'
                          }`}
                        />
                        {formatPresenceLabel(u.statusPresenca)}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-[#9CA1AA]">
                      {u.ultimoAcessoEm
                        ? new Date(u.ultimoAcessoEm).toLocaleString('pt-BR', {
                            timeZone: 'America/Sao_Paulo',
                          })
                        : '—'}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-[#C9CCD1]">
                      {u.sessoesAtivasCount}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          title="Editar usuário"
                          className="rounded p-1.5 text-[#9CA1AA] hover:bg-[#25272B] hover:text-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        {u.perfil === 'FORNECEDOR' && u.ativo && (
                          <button
                            type="button"
                            onClick={() => {
                              setModalError(null);
                              setImpersonateTarget(u);
                            }}
                            title="Visualizar como fornecedor"
                            className="rounded p-1.5 text-[#5EA89E] hover:bg-[#162927]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {u.id !== user?.id && u.sessoesAtivasCount > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleRevokeSessions(u)}
                            title="Encerrar sessões"
                            className="rounded p-1.5 text-amber-300 hover:bg-amber-950/40"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {u.id !== user?.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setModalError(null);
                              setDeleteTarget(u);
                            }}
                            title="Apagar usuário"
                            className="rounded p-1.5 text-rose-400 hover:bg-rose-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal de edição */}
      {editTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#2A2C32] bg-[#18191B] p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#F1F2F4]">Editar usuário</h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded p-1 text-[#7C818B] hover:bg-[#23252A] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-[11px] text-[#9CA1AA]">Nome</label>
                <input
                  type="text"
                  required
                  value={editNome}
                  onChange={(e) => setEditNome(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#2E3138] bg-[#131416] px-3 text-xs text-[#E6E7EA]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#9CA1AA]">E-mail</label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#2E3138] bg-[#131416] px-3 text-xs text-[#E6E7EA]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[#9CA1AA]">
                  Nova senha (opcional — mín. 8 caracteres)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={editNovaSenha}
                  onChange={(e) => setEditNovaSenha(e.target.value)}
                  placeholder="Deixe vazio para manter a atual"
                  className="h-9 w-full rounded-lg border border-[#2E3138] bg-[#131416] px-3 text-xs text-[#E6E7EA]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-[#C9CCD1]">
                  <input
                    type="checkbox"
                    checked={editAtivo}
                    onChange={(e) => setEditAtivo(e.target.checked)}
                    disabled={editTarget.id === user?.id}
                  />
                  Conta ativa
                </label>
                {editTarget.perfil === 'ADMIN' && (
                  <label className="inline-flex items-center gap-2 text-[#C9CCD1]">
                    <input
                      type="checkbox"
                      checked={editIsGestor}
                      onChange={(e) => setEditIsGestor(e.target.checked)}
                      disabled={editTarget.id === user?.id}
                    />
                    Gestor (acesso ao painel admin)
                  </label>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="rounded-lg border border-[#2E3138] px-3 py-1.5 text-xs text-[#C9CCD1]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="rounded-lg bg-[#2A6F68] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#33827A] disabled:opacity-50"
                >
                  {savingEdit ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <StepUpConfirmModal
        open={Boolean(deleteTarget)}
        title={`Remover ${deleteTarget?.nome ?? 'usuário'}`}
        description="Se não houver histórico vinculado, a conta será excluída definitivamente. Se houver auditoria ou notas vinculadas, os dados pessoais serão anonimizados e o acesso encerrado (LGPD)."
        confirmLabel="Confirmar remoção"
        danger
        requireReason
        reasonPlaceholder="Ex.: Desligamento ou troca de responsável"
        submitting={modalSubmitting}
        error={modalError}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />

      <StepUpConfirmModal
        open={Boolean(impersonateTarget)}
        title={`Visualizar como ${impersonateTarget?.nome ?? 'fornecedor'}`}
        description="Gera uma visualização temporária de 15 minutos como este fornecedor. A ação fica registrada na auditoria e você pode voltar à conta admin a qualquer momento."
        confirmLabel="Iniciar visualização"
        requireReason
        reasonPlaceholder="Ex.: Suporte e conferência de visualização"
        submitting={modalSubmitting}
        error={modalError}
        onClose={() => setImpersonateTarget(null)}
        onConfirm={handleConfirmImpersonate}
      />
    </div>
  );
}
