'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Plus,
  RotateCcw,
  Settings,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import { ADMIN_AVATARS, AdminAvatar, getAdminAvatarSrc } from '@/components/AdminAvatar';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError, apiFetch } from '@/lib/api';

interface UsuarioRow {
  id: string;
  nome: string;
  email: string;
  perfil: 'ADMIN' | 'FORNECEDOR';
  isGestor: boolean;
  ativo: boolean;
  empresa: { id: string; razaoSocial: string } | null;
}

interface EmpresaOption {
  id: string;
  razaoSocial: string;
}

const DEFAULT_HOME_COLUMNS = [
  { key: 'dataEmissao', label: 'Data de Emissão' },
  { key: 'dataCirurgia', label: 'Data da Cirurgia' },
  { key: 'numeroNfe', label: 'NF-e / Série' },
  { key: 'fornecedor', label: 'Fornecedor' },
  { key: 'paciente', label: 'Paciente / Convênio' },
  { key: 'valorTotal', label: 'Valor' },
  { key: 'vencimento', label: 'Vencimento' },
  { key: 'statusPagamento', label: 'Status / Conferência' },
];

function PerfilContent() {
  const { user, savePreferences } = useAuth();
  const searchParams = useSearchParams();
  const initialTab =
    searchParams.get('tab') === 'usuarios' && user?.perfil === 'ADMIN'
      ? 'usuarios'
      : searchParams.get('tab') === 'config'
        ? 'config'
        : 'perfil';

  const [tab, setTab] = useState<'perfil' | 'config' | 'usuarios'>(initialTab);

  // Configurações da Home (ADMIN)
  const [columnsOrder, setColumnsOrder] = useState<string[]>(
    DEFAULT_HOME_COLUMNS.map((c) => c.key),
  );
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const [defaultSortBy, setDefaultSortBy] = useState<
    'dataEmissao' | 'dataCirurgia' | 'vencimento' | 'valorTotal'
  >('dataEmissao');
  const [defaultOrder, setDefaultOrder] = useState<'asc' | 'desc'>('desc');
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsMsg, setPrefsMsg] = useState<string | null>(null);

  // Usuários (ADMIN)
  const [usuarios, setUsuarios] = useState<UsuarioRow[]>([]);
  const [fornecedores, setFornecedores] = useState<EmpresaOption[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [perfil, setPerfil] = useState<'' | 'ADMIN' | 'FORNECEDOR'>('');
  const [isGestor, setIsGestor] = useState(false);
  const [empresaId, setEmpresaId] = useState('');
  const [empresaBusca, setEmpresaBusca] = useState('');
  const [showEmpresaSugestoes, setShowEmpresaSugestoes] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);
  const [busyUser, setBusyUser] = useState(false);

  useEffect(() => {
    if (user?.preferenciasUi) {
      const p = user.preferenciasUi;
      if (Array.isArray(p.homeColumnsOrder) && p.homeColumnsOrder.length > 0) {
        const valid = p.homeColumnsOrder.filter((k) =>
          DEFAULT_HOME_COLUMNS.some((c) => c.key === k),
        );
        const missing = DEFAULT_HOME_COLUMNS.map((c) => c.key).filter((k) => !valid.includes(k));
        setColumnsOrder([...valid, ...missing]);
      }
      if (Array.isArray(p.homeHiddenColumns)) setHiddenColumns(p.homeHiddenColumns);
      if (p.homeDefaultSortBy) setDefaultSortBy(p.homeDefaultSortBy);
      if (p.homeDefaultOrder) setDefaultOrder(p.homeDefaultOrder);
    }
  }, [user?.preferenciasUi]);

  const loadUsers = useCallback(async () => {
    if (user?.perfil !== 'ADMIN') return;
    setLoadingUsers(true);
    try {
      const [uRes, eRes] = await Promise.all([
        apiFetch<{ data: UsuarioRow[] }>('/usuarios?limit=100'),
        apiFetch<{ data: EmpresaOption[] }>('/empresas?tipo=FORNECEDOR&status=ativo&limit=100'),
      ]);
      setUsuarios(uRes.data);
      setFornecedores(eRes.data);
    } finally {
      setLoadingUsers(false);
    }
  }, [user?.perfil]);

  useEffect(() => {
    if (tab === 'usuarios' && user?.perfil === 'ADMIN') {
      loadUsers();
    }
  }, [tab, user?.perfil, loadUsers]);

  const moveCol = (index: number, dir: -1 | 1) => {
    const next = [...columnsOrder];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setColumnsOrder(next);
  };

  const toggleHidden = (key: string) => {
    setHiddenColumns((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const handleSavePrefs = async () => {
    setSavingPrefs(true);
    setPrefsMsg(null);
    try {
      await savePreferences({
        homeColumnsOrder: columnsOrder,
        homeHiddenColumns: hiddenColumns,
        homeDefaultSortBy: defaultSortBy,
        homeDefaultOrder: defaultOrder,
      });
      setPrefsMsg('Configurações salvas na sua conta!');
    } catch {
      setPrefsMsg('Erro ao salvar configurações.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleResetPrefs = async () => {
    const defOrder = DEFAULT_HOME_COLUMNS.map((c) => c.key);
    setColumnsOrder(defOrder);
    setHiddenColumns([]);
    setDefaultSortBy('dataEmissao');
    setDefaultOrder('desc');
    setSavingPrefs(true);
    try {
      await savePreferences({
        homeColumnsOrder: defOrder,
        homeHiddenColumns: [],
        homeDefaultSortBy: 'dataEmissao',
        homeDefaultOrder: 'desc',
      });
      setPrefsMsg('Ordem padrão restaurada.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError(null);
    if (!perfil) {
      setUserError('Selecione o tipo de conta.');
      return;
    }
    if (perfil === 'FORNECEDOR' && !empresaId) {
      setUserError('Selecione uma empresa fornecedora da lista.');
      return;
    }
    setBusyUser(true);
    try {
      await apiFetch('/usuarios', {
        method: 'POST',
        body: {
          nome,
          email,
          senha,
          perfil,
          ...(perfil === 'ADMIN' ? { isGestor } : { empresaId }),
        },
      });
      setNome('');
      setEmail('');
      setSenha('');
      setPerfil('');
      setIsGestor(false);
      setEmpresaId('');
      setEmpresaBusca('');
      setShowEmpresaSugestoes(false);
      setShowCreate(false);
      await loadUsers();
    } catch (err) {
      setUserError(err instanceof ApiError ? err.message : 'Erro ao criar usuário.');
    } finally {
      setBusyUser(false);
    }
  };

  const toggleUserStatus = async (u: UsuarioRow) => {
    const next = !u.ativo;
    if (
      !window.confirm(
        next
          ? `Reativar o acesso de ${u.nome}?`
          : `Inativar ${u.nome}? A sessão ativa será encerrada imediatamente.`,
      )
    ) {
      return;
    }
    try {
      await apiFetch(`/usuarios/${u.id}/status`, {
        method: 'PATCH',
        body: { ativo: next },
      });
      await loadUsers();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : 'Erro ao alterar status.');
    }
  };

  const inputCls =
    'w-full rounded-lg border border-[#2A2C32] bg-[#131416] px-3 py-2 text-sm text-[#E6E7EA] placeholder-[#6E737D] focus:border-[#5EA89E] focus:outline-none';

  return (
    <>
      <div className="mb-6">
        <h1 className="text-xl font-semibold tracking-tight text-[#F3F4F6]">
          Perfil & Configurações do Sistema
        </h1>
        <p className="mt-0.5 text-xs text-[#7C818B]">
          Gerencie sua conta, preferências da tabela Home{user?.perfil === 'ADMIN' ? ' e usuários do setor OPME' : ''}
        </p>
      </div>

      {/* Abas */}
      <div className="mb-6 flex flex-wrap gap-1.5 border-b border-[#25272B] pb-2.5">
        <button
          onClick={() => setTab('perfil')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
            tab === 'perfil'
              ? 'bg-[#2A6F68] text-white'
              : 'text-[#9CA1AA] hover:bg-[#1E2024] hover:text-[#E6E7EA]'
          }`}
        >
          <User className="h-3.5 w-3.5" />
          Meu Perfil
        </button>

        <button
          onClick={() => setTab('config')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
            tab === 'config'
              ? 'bg-[#2A6F68] text-white'
              : 'text-[#9CA1AA] hover:bg-[#1E2024] hover:text-[#E6E7EA]'
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
          Configurações do Sistema
        </button>

        {user?.perfil === 'ADMIN' && (
          <button
            onClick={() => setTab('usuarios')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition ${
              tab === 'usuarios'
                ? 'bg-[#2A6F68] text-white'
                : 'text-[#9CA1AA] hover:bg-[#1E2024] hover:text-[#E6E7EA]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Usuários & Acessos
          </button>
        )}
      </div>

      {/* Aba 1: Meu Perfil */}
      {tab === 'perfil' && user && (
        <div className="max-w-2xl rounded-xl border border-[#25272B] bg-[#18191B] p-6">
          <div className="mb-4 flex items-center gap-3.5">
            {user.perfil === 'ADMIN' && (
              <AdminAvatar
                userId={user.id}
                nome={user.nome}
                avatarId={user.preferenciasUi?.avatarId}
                isGestor={user.isGestor}
                size="lg"
              />
            )}
            <div>
              <h2 className="text-sm font-semibold text-[#F3F4F6]">Dados da Conta</h2>
              {user.perfil === 'ADMIN' && (
                <p className="mt-0.5 text-xs text-[#7C818B]">{user.nome}</p>
              )}
            </div>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-[#7C818B]">Nome</dt>
              <dd className="mt-0.5 text-sm font-medium text-[#F3F4F6]">{user.nome}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#7C818B]">E-mail</dt>
              <dd className="mt-0.5 text-sm text-[#C9CCD1]">{user.email}</dd>
            </div>
            <div>
              <dt className="text-xs text-[#7C818B]">Segmento / Perfil</dt>
              <dd className="mt-1 flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-[#2A2C32] bg-[#131416] px-2.5 py-0.5 text-xs font-medium text-[#C9CCD1]">
                  {user.perfil === 'ADMIN' ? 'Equipe OPME' : 'Fornecedor OPME'}
                </span>
                {user.isGestor && (
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#2A6F68]/40 bg-[#1B2B29]/60 px-2.5 py-0.5 text-xs font-medium text-[#7CC4BA]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Coordenação
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#7C818B]">Empresa Vinculada</dt>
              <dd className="mt-0.5 text-sm text-[#C9CCD1]">
                {user.empresaNome || 'Hospital Rede Medical'}
              </dd>
            </div>
          </dl>

          {user.perfil === 'ADMIN' && (
            <div className="mt-6 border-t border-[#25272B] pt-5">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA1AA]">
                    Escolha seu Avatar
                  </h3>
                  <p className="mt-0.5 text-xs text-[#7C818B]">
                    7 opções masculinas e 3 femininas integradas ao tema do sistema
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-5 gap-2.5 sm:grid-cols-5">
                {ADMIN_AVATARS.map((opt) => {
                  const currentSrc = getAdminAvatarSrc(
                    user.id || user.nome,
                    user.preferenciasUi?.avatarId,
                  );
                  const selected = currentSrc.endsWith(`/${opt.id}.svg`);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        savePreferences({
                          ...(user.preferenciasUi || {}),
                          avatarId: opt.id,
                        })
                      }
                      title={`${opt.grupo}: ${opt.label}`}
                      className={`group flex flex-col items-center gap-1.5 rounded-lg border p-2 transition ${
                        selected
                          ? 'border-[#5EA89E] bg-[#1B2B29]/60'
                          : 'border-[#25272B] bg-[#141517] hover:border-[#3A3E46] hover:bg-[#1E2024]'
                      }`}
                    >
                      <AdminAvatar
                        avatarId={opt.id}
                        nome={opt.label}
                        isGestor={selected && user.isGestor}
                        size="md"
                      />
                      <span className="w-full truncate text-center text-[10px] font-medium text-[#9CA1AA] group-hover:text-[#E6E7EA]">
                        {opt.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Aba 2: Configurações do Sistema */}
      {tab === 'config' && user && (
        <div className="max-w-2xl space-y-5 rounded-xl border border-[#25272B] bg-[#18191B] p-6">
          <div>
            <h2 className="text-sm font-semibold text-[#F3F4F6]">Preferências da Tabela Home</h2>
            <p className="mt-0.5 text-xs text-[#7C818B]">
              {user.perfil === 'ADMIN'
                ? 'Personalize a ordem, visibilidade das colunas e ordenação padrão da sua conta na aba Home.'
                : 'Para contas de fornecedor, a estrutura de colunas da tabela é padronizada pelo hospital.'}
            </p>
          </div>

          {user.perfil === 'ADMIN' ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">
                    Ordenação Padrão da Home
                  </label>
                  <select
                    value={defaultSortBy}
                    onChange={(e) =>
                      setDefaultSortBy(
                        e.target.value as 'dataEmissao' | 'dataCirurgia' | 'vencimento' | 'valorTotal',
                      )
                    }
                    className={inputCls}
                  >
                    <option value="dataEmissao">Data de Emissão</option>
                    <option value="dataCirurgia">Data da Cirurgia</option>
                    <option value="vencimento">Vencimento</option>
                    <option value="valorTotal">Valor Total</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">Direção</label>
                  <select
                    value={defaultOrder}
                    onChange={(e) => setDefaultOrder(e.target.value as 'asc' | 'desc')}
                    className={inputCls}
                  >
                    <option value="desc">Mais recente / maior primeiro</option>
                    <option value="asc">Mais antiga / menor primeiro</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-[#7C818B]">
                  Posição e Visibilidade das Colunas
                </div>
                <ul className="divide-y divide-[#222428] rounded-lg border border-[#25272B] bg-[#131416]">
                  {columnsOrder.map((key, idx) => {
                    const col = DEFAULT_HOME_COLUMNS.find((c) => c.key === key);
                    if (!col) return null;
                    const isHidden = hiddenColumns.includes(key);
                    return (
                      <li key={key} className="flex items-center justify-between px-3.5 py-2.5">
                        <label className="flex cursor-pointer items-center gap-2.5 text-sm text-[#E6E7EA]">
                          <input
                            type="checkbox"
                            checked={!isHidden}
                            onChange={() => toggleHidden(key)}
                            className="rounded border-[#383B42] bg-[#131416] accent-[#2A6F68]"
                          />
                          <span className={isHidden ? 'text-[#6E737D] line-through' : ''}>
                            {col.label}
                          </span>
                        </label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveCol(idx, -1)}
                            className="rounded border border-[#2A2C32] bg-[#18191B] p-1 text-[#9CA1AA] hover:bg-[#212328] hover:text-[#F3F4F6] disabled:opacity-30"
                            title="Mover para cima"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === columnsOrder.length - 1}
                            onClick={() => moveCol(idx, 1)}
                            className="rounded border border-[#2A2C32] bg-[#18191B] p-1 text-[#9CA1AA] hover:bg-[#212328] hover:text-[#F3F4F6] disabled:opacity-30"
                            title="Mover para baixo"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>

              {prefsMsg && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-900/50 bg-emerald-950/35 px-3 py-2 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  {prefsMsg}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-[#25272B] pt-4">
                <button
                  type="button"
                  onClick={handleResetPrefs}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2C32] bg-[#131416] px-3.5 py-2 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Restaurar Padrão
                </button>
                <button
                  type="button"
                  disabled={savingPrefs}
                  onClick={handleSavePrefs}
                  className="rounded-lg bg-[#2A6F68] px-4 py-2 text-sm font-medium text-white hover:bg-[#33827A] disabled:opacity-60"
                >
                  {savingPrefs ? 'Salvando...' : 'Salvar Configurações'}
                </button>
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-[#25272B] bg-[#131416] p-4 text-xs text-[#9CA1AA]">
              Nenhuma configuração adicional disponível para contas de fornecedor.
            </div>
          )}
        </div>
      )}

      {/* Aba 3: Usuários & Acessos (ADMIN) */}
      {tab === 'usuarios' && user?.perfil === 'ADMIN' && (
        <div>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[#9CA1AA]">
              Contas ativas divididas nos dois segmentos:{' '}
              <strong className="text-[#E6E7EA]">Equipe OPME</strong> e{' '}
              <strong className="text-[#E6E7EA]">Fornecedores</strong>.
            </p>
            <button
              onClick={() => setShowCreate(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#2A6F68] px-4 py-2 text-sm font-medium text-white hover:bg-[#33827A]"
            >
              <Plus className="h-4 w-4" />
              Novo Usuário
            </button>
          </div>

          <div className="overflow-hidden rounded-xl border border-[#25272B] bg-[#18191B]">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#25272B] bg-[#141517] text-[11px] font-medium uppercase tracking-wider text-[#7C818B]">
                <tr>
                  <th scope="col" className="px-5 py-3">
                    Nome
                  </th>
                  <th scope="col" className="px-5 py-3">
                    E-mail
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Perfil
                  </th>
                  <th scope="col" className="px-5 py-3">
                    Empresa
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
                {loadingUsers ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-8 text-center text-xs text-[#7C818B]">
                      Carregando usuários...
                    </td>
                  </tr>
                ) : (
                  usuarios.map((u) => (
                    <tr key={u.id} className="hover:bg-[#1E2024]">
                      <td className="px-5 py-3 font-medium text-[#E6E7EA]">
                        <div className="flex items-center gap-2.5">
                          {u.perfil === 'ADMIN' && (
                            <AdminAvatar
                              userId={u.id}
                              nome={u.nome}
                              avatarId={u.id === user.id ? user.preferenciasUi?.avatarId : undefined}
                              isGestor={u.isGestor}
                              size="sm"
                            />
                          )}
                          <span>{u.nome}</span>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-xs text-[#9CA1AA]">{u.email}</td>
                      <td className="px-5 py-3">
                        <span
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${
                            u.isGestor
                              ? 'border-[#2A6F68]/40 bg-[#1B2B29]/60 text-[#7CC4BA]'
                              : 'border-[#2A2C32] bg-[#131416] text-[#C9CCD1]'
                          }`}
                        >
                          {u.perfil === 'ADMIN'
                            ? u.isGestor
                              ? 'Coordenação OPME'
                              : 'Equipe OPME'
                            : 'Fornecedor'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs text-[#9CA1AA]">
                        {u.empresa ? u.empresa.razaoSocial : 'Hospital Rede Medical'}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                            u.ativo
                              ? 'border-emerald-900/50 bg-emerald-950/35 text-emerald-300'
                              : 'border-[#2E3137] bg-[#1F2126] text-[#8B909A]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              u.ativo ? 'bg-emerald-400' : 'bg-[#6E737D]'
                            }`}
                          />
                          {u.ativo ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-right">
                        {u.id !== user.id ? (
                          <button
                            onClick={() => toggleUserStatus(u)}
                            className="text-xs font-medium text-[#5EA89E] hover:underline"
                          >
                            {u.ativo ? 'Inativar' : 'Reativar'}
                          </button>
                        ) : (
                          <span className="text-xs text-[#6E737D]">Você</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]">
          <form
            onSubmit={handleCreateUser}
            className="w-full max-w-md rounded-xl border border-[#2A2C32] bg-[#18191B] p-6"
          >
            <h2 className="text-base font-semibold text-[#F3F4F6]">Novo Usuário</h2>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">Nome *</label>
                <input
                  required
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">E-mail *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">
                  Senha Inicial (mín. 8 caracteres) *
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">Tipo de Conta *</label>
                <select
                  required
                  value={perfil}
                  onChange={(e) => {
                    const next = e.target.value as '' | 'ADMIN' | 'FORNECEDOR';
                    setPerfil(next);
                    if (next !== 'FORNECEDOR') {
                      setEmpresaId('');
                      setEmpresaBusca('');
                      setShowEmpresaSugestoes(false);
                    }
                    if (next !== 'ADMIN') {
                      setIsGestor(false);
                    }
                  }}
                  className={inputCls}
                >
                  <option value="">Selecione o tipo de conta...</option>
                  <option value="FORNECEDOR">Criar conta de Fornecedor OPME</option>
                  <option value="ADMIN">Equipe Setor OPME</option>
                </select>
              </div>
              {perfil === 'ADMIN' && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#2A6F68]/40 bg-[#151D1C] p-3 text-xs text-[#C9CCD1]">
                  <input
                    type="checkbox"
                    checked={isGestor}
                    onChange={(e) => setIsGestor(e.target.checked)}
                    className="mt-0.5 rounded border-[#383B42] bg-[#131416] accent-[#2A6F68]"
                  />
                  <span>
                    <strong className="text-[#F3F4F6]">Coordenação OPME (Conferência)</strong> — pode
                    marcar notas como <em>&ldquo;Conferida por&rdquo;</em> para revisão interna.
                  </span>
                </label>
              )}
              {perfil === 'FORNECEDOR' && (() => {
                const normalize = (s: string) =>
                  s
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toLowerCase()
                    .trim();
                const term = normalize(empresaBusca);
                const matches = fornecedores
                  .filter((f) => !term || normalize(f.razaoSocial).includes(term))
                  .sort((a, b) => {
                    if (!term) return a.razaoSocial.localeCompare(b.razaoSocial);
                    const aStarts = normalize(a.razaoSocial).startsWith(term) ? 0 : 1;
                    const bStarts = normalize(b.razaoSocial).startsWith(term) ? 0 : 1;
                    if (aStarts !== bStarts) return aStarts - bStarts;
                    return a.razaoSocial.localeCompare(b.razaoSocial);
                  })
                  .slice(0, 8);

                return (
                  <div className="relative">
                    <label className="mb-1 block text-xs font-medium text-[#9CA1AA]">
                      Empresa Fornecedora *
                    </label>
                    <input
                      type="text"
                      required
                      value={empresaBusca}
                      placeholder="Digite o nome da empresa para buscar..."
                      onFocus={() => setShowEmpresaSugestoes(true)}
                      onBlur={() => setTimeout(() => setShowEmpresaSugestoes(false), 150)}
                      onChange={(e) => {
                        setEmpresaBusca(e.target.value);
                        setEmpresaId('');
                        setShowEmpresaSugestoes(true);
                      }}
                      className={inputCls}
                      autoComplete="off"
                    />
                    {showEmpresaSugestoes && (
                      <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-48 overflow-y-auto rounded-lg border border-[#2E3137] bg-[#131416] py-1 shadow-xl">
                        {matches.length === 0 ? (
                          <div className="px-3 py-2 text-xs text-[#7C818B]">
                            Nenhuma empresa encontrada.
                          </div>
                        ) : (
                          matches.map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onMouseDown={(ev) => {
                                ev.preventDefault();
                                setEmpresaId(f.id);
                                setEmpresaBusca(f.razaoSocial);
                                setShowEmpresaSugestoes(false);
                              }}
                              className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition hover:bg-[#1E2024] ${
                                empresaId === f.id
                                  ? 'bg-[#1B2B29]/60 font-semibold text-[#7CC4BA]'
                                  : 'text-[#E6E7EA]'
                              }`}
                            >
                              <span className="truncate">{f.razaoSocial}</span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
              {userError && (
                <div className="rounded-lg border border-rose-900/50 bg-rose-950/40 p-2.5 text-xs text-rose-300">
                  {userError}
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
                disabled={busyUser}
                className="rounded-lg bg-[#2A6F68] px-4 py-2 text-sm font-medium text-white hover:bg-[#33827A] disabled:opacity-60"
              >
                {busyUser ? 'Salvando...' : 'Criar Usuário'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}

export default function PerfilPage() {
  return (
    <AppShell>
      <Suspense fallback={<div className="text-xs text-[#7C818B]">Carregando...</div>}>
        <PerfilContent />
      </Suspense>
    </AppShell>
  );
}
