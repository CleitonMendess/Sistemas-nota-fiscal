'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Bell,
  Building2,
  FileBarChart2,
  FileText,
  HelpCircle,
  Home,
  LogOut,
  Menu,
  MessageSquareText,
  PlusCircle,
  Settings,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { apiFetch, apiFetchCached, invalidateApiCache, reportWebError } from '@/lib/api';
import { AdminAvatar } from './AdminAvatar';
import { ContextualHelpDrawer } from './ajuda/ContextualHelpDrawer';
import { OnboardingTour } from './ajuda/OnboardingTour';
import { LogoWordmark } from './LogoIcon';

interface AppShellProps {
  children: React.ReactNode;
  requiredRole?: 'ADMIN' | 'FORNECEDOR';
}

interface NotificacaoItem {
  id: string;
  mensagem: string;
  preview: string | null;
  link: string;
  origemTipo: string;
  origemNotaId: string | null;
  lidaEm: string | null;
  criadoEm: string;
}

interface NotificationBellProps {
  notificacoes: NotificacaoItem[];
  naoLidas: number;
  onCarregar: () => void;
  onMarcarLida: (notif: NotificacaoItem) => void;
  buttonClassName?: string;
  dropdownClassName?: string;
}

function NotificationBell({
  notificacoes,
  naoLidas,
  onCarregar,
  onMarcarLida,
  buttonClassName,
  dropdownClassName,
}: NotificationBellProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'geral' | 'comentarios'>('geral');

  const novasNaoLidas = notificacoes.filter(
    (n) => n.origemTipo === 'NOVA_NOTA' && !n.lidaEm,
  );
  // Quando há 2+ novas notas não lidas, consolida num único aviso que leva à lista
  const mostrarConsolidado = novasNaoLidas.length > 1;
  const itemsExibidos = mostrarConsolidado
    ? notificacoes.filter((n) => n.origemTipo !== 'NOVA_NOTA' || n.lidaEm)
    : notificacoes;
  const consolidadoLink = '/notas';

  const comentarios = notificacoes.filter((n) => n.origemTipo === 'COMENTARIO_NOTA');
  const comentariosNaoLidos = comentarios.filter((n) => !n.lidaEm).length;
  const commentedNotaIds = Array.from(
    new Set(
      comentarios
        .map((n) => n.origemNotaId)
        .filter((id): id is string => Boolean(id)),
    ),
  );
  const commentedNotesHref =
    commentedNotaIds.length > 0
      ? `/notas?ids=${encodeURIComponent(commentedNotaIds.join(','))}`
      : '/notas';

  return (
    <div className="relative">
      <button
        onClick={() => {
          setOpen((v) => !v);
          onCarregar();
        }}
        className={`relative ${buttonClassName ?? 'rounded-lg p-2 text-[#9CA1AA] hover:bg-[#1E2024] hover:text-[#E6E7EA]'}`}
        aria-label="Notificações"
        aria-expanded={open}
      >
        <Bell className="h-4 w-4" />
        {naoLidas > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold leading-none text-white">
            {naoLidas > 99 ? '99+' : naoLidas}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            className={`animate-enter absolute z-50 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-[#2A2C30] bg-[#18191B] shadow-2xl shadow-black/60 ${
              dropdownClassName ?? 'right-0 top-9'
            }`}
          >
            <div className="flex items-center justify-between border-b border-[#25272B] px-4 py-2.5">
              <span className="text-xs font-semibold text-[#F1F2F4]">Notificações</span>
              <span className="text-[10px] text-[#7C818B]">
                {naoLidas} não lida{naoLidas === 1 ? '' : 's'}
              </span>
            </div>

            <div className="grid grid-cols-2 border-b border-[#25272B] bg-[#141517] p-1 text-[11px] font-medium">
              <button
                type="button"
                onClick={() => setTab('geral')}
                className={`rounded-md px-2 py-1 transition ${
                  tab === 'geral'
                    ? 'bg-[#2A6F68] text-white'
                    : 'text-[#9CA1AA] hover:text-[#E6E7EA]'
                }`}
              >
                Geral
              </button>
              <button
                type="button"
                onClick={() => setTab('comentarios')}
                className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1 transition ${
                  tab === 'comentarios'
                    ? 'bg-[#2A6F68] text-white'
                    : 'text-[#9CA1AA] hover:text-[#E6E7EA]'
                }`}
              >
                Comentários
                {comentariosNaoLidos > 0 && (
                  <span className="rounded-full bg-rose-500 px-1.5 text-[9px] font-bold leading-4 text-white">
                    {comentariosNaoLidos}
                  </span>
                )}
              </button>
            </div>

            {tab === 'comentarios' ? (
              <div>
                {commentedNotaIds.length > 0 && (
                  <div className="border-b border-[#25272B] bg-[#141517]/70 px-3 py-2">
                    <Link
                      href={commentedNotesHref}
                      onClick={() => setOpen(false)}
                      className="flex items-center justify-between rounded-md border border-[#2A6F68]/50 bg-[#162927] px-2.5 py-1.5 text-[11px] font-medium text-[#8AD0C6] transition hover:bg-[#1D3532]"
                    >
                      <span>Ver notas comentadas ({commentedNotaIds.length})</span>
                      <span>→</span>
                    </Link>
                  </div>
                )}
                <ul className="max-h-72 overflow-y-auto divide-y divide-[#222428]">
                  {comentarios.length === 0 ? (
                    <li className="px-4 py-6 text-center text-xs text-[#7C818B]">
                      Nenhum comentário em notas.
                    </li>
                  ) : (
                    comentarios.map((n) => (
                      <li key={n.id}>
                        <Link
                          href={n.link}
                          onClick={() => {
                            onMarcarLida(n);
                            setOpen(false);
                          }}
                          className={`block px-4 py-3 transition hover:bg-[#1F2125] ${
                            n.lidaEm ? 'opacity-65' : ''
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            <span className="mt-0.5 shrink-0 text-amber-400">
                              <MessageSquareText className="h-3.5 w-3.5" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-[#E6E7EA]">{n.mensagem}</div>
                              {n.preview && (
                                <div className="mt-1 line-clamp-2 break-words text-[11px] text-[#9CA1AA]">
                                  &ldquo;{n.preview}&rdquo;
                                </div>
                              )}
                              <div className="mt-0.5 text-[10px] text-[#7C818B]">
                                {new Date(n.criadoEm).toLocaleString('pt-BR', {
                                  timeZone: 'America/Sao_Paulo',
                                })}
                              </div>
                            </div>
                          </div>
                        </Link>
                      </li>
                    ))
                  )}
                </ul>
              </div>
            ) : (
              <ul className="max-h-80 overflow-y-auto divide-y divide-[#222428]">
                {notificacoes.length === 0 ? (
                  <li className="px-4 py-6 text-center text-xs text-[#7C818B]">
                    Nenhuma notificação.
                  </li>
                ) : (
                  <>
                    {mostrarConsolidado && (
                      <li>
                        <Link
                          href={consolidadoLink}
                          onClick={() => {
                            // marca todas as novas notas como lidas
                            novasNaoLidas.forEach(onMarcarLida);
                            setOpen(false);
                          }}
                          className="block px-4 py-3 transition hover:bg-[#1F2125]"
                        >
                          <div className="flex items-start gap-2">
                            <span className="mt-0.5 shrink-0 text-[#5EA89E]">
                              <FileText className="h-3.5 w-3.5" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-[#E6E7EA]">
                                {novasNaoLidas.length} novas notas foram adicionadas
                              </div>
                              <div className="mt-0.5 text-[10px] text-[#7C818B]">
                                Clique para ver todas as notas
                              </div>
                            </div>
                          </div>
                        </Link>
                      </li>
                    )}
                    {itemsExibidos.map((n) => (
                      <li key={n.id}>
                        <Link
                          href={n.link}
                          onClick={() => {
                            onMarcarLida(n);
                            setOpen(false);
                          }}
                          className={`block px-4 py-3 transition hover:bg-[#1F2125] ${
                            n.lidaEm ? 'opacity-60' : ''
                          }`}
                        >
                          <div className="flex items-start gap-2">
                            <span className="mt-0.5 shrink-0 text-[#5EA89E]">
                              {n.origemTipo === 'NOVA_NOTA' ? (
                                <FileText className="h-3.5 w-3.5" />
                              ) : (
                                <MessageSquareText className="h-3.5 w-3.5" />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-[#E6E7EA]">{n.mensagem}</div>
                              {n.preview && (
                                <div className="mt-1 line-clamp-2 break-words text-[11px] text-[#9CA1AA]">
                                  {n.preview}
                                </div>
                              )}
                              <div className="mt-0.5 text-[10px] text-[#7C818B]">
                                {new Date(n.criadoEm).toLocaleString('pt-BR', {
                                  timeZone: 'America/Sao_Paulo',
                                })}
                              </div>
                            </div>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </>
                )}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function AppShell({ children, requiredRole }: AppShellProps) {
  const { user, loading, logout, impersonatedBy, stopImpersonation } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  const [notificacoes, setNotificacoes] = useState<NotificacaoItem[]>([]);
  const [naoLidas, setNaoLidas] = useState(0);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  const carregarNotificacoes = useCallback(async () => {
    if (!user) return;
    try {
      const [lista, naoLidasRes] = await Promise.all([
        apiFetchCached<{ data: NotificacaoItem[] }>('/notificacoes', 15_000),
        apiFetchCached<{ total: number }>('/notificacoes/nao-lidas', 15_000),
      ]);
      setNotificacoes(lista.data);
      setNaoLidas(naoLidasRes.total);
    } catch {
      // silencioso: sino não quebra o app se a API falhar
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    const onErr = (e: ErrorEvent) => {
      reportWebError({
        level: 'ERROR',
        context: 'WindowError',
        message: e.message || 'Erro inesperado no navegador',
      });
    };
    const onRej = (e: PromiseRejectionEvent) => {
      const reason =
        e.reason instanceof Error ? e.reason.message : String(e.reason || 'Promise rejeitada');
      reportWebError({
        level: 'ERROR',
        context: 'UnhandledRejection',
        message: reason,
      });
    };
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    carregarNotificacoes();
    const interval = setInterval(carregarNotificacoes, 60_000);
    return () => clearInterval(interval);
  }, [user, carregarNotificacoes]);

  const marcarLida = async (notif: NotificacaoItem) => {
    try {
      await apiFetch(`/notificacoes/${notif.id}/lida`, { method: 'POST' });
      invalidateApiCache('/notificacoes');
      setNaoLidas((n) => Math.max(0, n - (notif.lidaEm ? 0 : 1)));
      setNotificacoes((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, lidaEm: new Date().toISOString() } : n)),
      );
    } catch {
      // silencioso
    }
  };

  if (loading || !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#111214]">
        <div className="text-sm text-[#7C818B]">Carregando sessão...</div>
      </div>
    );
  }

  const navItems = [
    ...(user.perfil === 'ADMIN' ? [{ href: '/dashboard', label: 'Home', icon: Home }] : []),
    { href: '/notas', label: 'Notas Fiscais OPME', icon: FileBarChart2 },
    { href: '/notas/nova', label: 'Registrar Nota', icon: PlusCircle },
    ...(user.perfil === 'ADMIN'
      ? [{ href: '/empresas', label: 'Fornecedores', icon: Building2 }]
      : []),
    ...(user.perfil === 'ADMIN' && user.isGestor
      ? [{ href: '/admin', label: 'Administração', icon: ShieldCheck }]
      : []),
    { href: '/ajuda', label: 'Ajuda & Tutorial', icon: HelpCircle },
  ];

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  const forbidden = requiredRole && user.perfil !== requiredRole;

  return (
    <div className="flex min-h-dvh bg-[#111214] text-[#E6E7EA]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-[#2A6F68] focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-white"
      >
        Pular para o conteúdo
      </a>
      {impersonatedBy && (
        <div
          role="status"
          className="fixed inset-x-0 top-0 z-[90] flex flex-wrap items-center justify-center gap-3 border-b border-amber-700/60 bg-amber-950/95 px-4 py-1.5 text-xs text-amber-100 shadow-lg"
        >
          <span>
            Visualizando como <strong>{user.nome}</strong> (modo assistido de 15 min)
          </span>
          <button
            type="button"
            onClick={() => {
              void stopImpersonation().then(() => router.push('/admin'));
            }}
            className="rounded-md border border-amber-500/60 bg-amber-800/70 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-700"
          >
            Voltar para Admin
          </button>
        </div>
      )}
      <aside className="hidden w-56 shrink-0 flex-col border-r border-[#25272B] bg-[#161719] lg:sticky lg:top-0 lg:z-30 lg:flex lg:h-screen print:hidden">
        <div className="flex items-center justify-between gap-2.5 border-b border-[#25272B] px-3.5 py-3">
          <Link href={user.perfil === 'ADMIN' ? '/dashboard' : '/notas'} className="flex items-center">
            <LogoWordmark className="h-7 w-auto" />
          </Link>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label="Ajuda desta tela"
              title="Ajuda desta tela"
              className="rounded-lg p-2 text-[#9CA1AA] hover:bg-[#1E2024] hover:text-[#E6E7EA]"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
            <NotificationBell
              notificacoes={notificacoes}
              naoLidas={naoLidas}
              onCarregar={carregarNotificacoes}
              onMarcarLida={marcarLida}
              dropdownClassName="left-0 top-9"
            />
          </div>
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active =
              pathname === item.href ||
              (item.href !== '/notas' && pathname.startsWith(`${item.href}/`));
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium transition-colors ${
                  active
                    ? 'bg-[#23252A] font-semibold text-[#F1F2F4] before:absolute before:bottom-1.5 before:left-0 before:top-1.5 before:w-[3px] before:rounded-r before:bg-[#5EA89E]'
                    : 'text-[#9CA1AA] hover:bg-[#1E2024] hover:text-[#E6E7EA]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-[#25272B] p-3">
          <Link
            href="/perfil"
            className={`mb-2 block rounded-lg p-2.5 transition ${
              pathname === '/perfil'
                ? 'bg-[#23252A] ring-1 ring-[#32353C]'
                : 'hover:bg-[#1E2024]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                {user.perfil === 'ADMIN' && (
                  <AdminAvatar
                    userId={user.id}
                    nome={user.nome}
                    avatarId={user.preferenciasUi?.avatarId}
                    isGestor={user.isGestor}
                    size="md"
                  />
                )}
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[#F1F2F4]">
                    {user.nome}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-[#9CA1AA]">
                    {user.perfil === 'ADMIN'
                      ? user.isGestor
                        ? 'Coordenação OPME'
                        : 'Equipe OPME'
                      : user.empresaNome || 'Fornecedor'}
                  </div>
                </div>
              </div>
              <Settings className="h-3.5 w-3.5 shrink-0 text-[#7C818B]" />
            </div>
            <div className="mt-1.5 text-[11px] font-medium text-[#5EA89E]">
              {user.perfil === 'ADMIN'
                ? 'Perfil, Configurações & Usuários'
                : 'Perfil & Configurações'}
            </div>
          </Link>

          <button
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#2A2C30] bg-[#131416] px-3 py-1.5 text-xs font-medium text-[#C9CCD1] transition hover:bg-[#23252A]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sair
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-14 items-center justify-between border-b border-[#25272B] bg-[#161719]/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md lg:hidden print:hidden">
          <Link href={user.perfil === 'ADMIN' ? '/dashboard' : '/notas'} className="flex items-center">
            <LogoWordmark className="h-7 w-auto" />
          </Link>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label="Ajuda desta tela"
              title="Ajuda desta tela"
              className="flex h-11 w-11 items-center justify-center rounded-lg text-[#C9CCD1] hover:bg-[#23252A]"
            >
              <HelpCircle className="h-5 w-5" />
            </button>
            <NotificationBell
              notificacoes={notificacoes}
              naoLidas={naoLidas}
              onCarregar={carregarNotificacoes}
              onMarcarLida={marcarLida}
              buttonClassName="relative flex h-11 w-11 items-center justify-center rounded-lg text-[#C9CCD1] hover:bg-[#23252A]"
              dropdownClassName="right-0 top-12"
            />
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
              aria-expanded={mobileMenuOpen}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-[#C9CCD1] hover:bg-[#23252A]"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </header>

        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 lg:hidden print:hidden" role="dialog" aria-modal="true" aria-label="Menu de navegação">
            <div
              className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <nav className="animate-enter relative z-50 ml-auto flex h-full w-72 max-w-[85vw] flex-col border-l border-[#25272B] bg-[#161719] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] shadow-2xl">
              <div className="mb-4 flex items-center justify-between border-b border-[#25272B] pb-3">
                <span className="text-sm font-semibold text-[#F1F2F4]">Menu</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Fechar menu"
                  className="flex h-11 w-11 items-center justify-center rounded-lg text-[#9CA1AA] hover:bg-[#23252A] hover:text-[#E6E7EA]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="flex-1 space-y-1 overflow-y-auto">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active =
                    pathname === item.href ||
                    (item.href !== '/notas' && pathname.startsWith(`${item.href}/`));
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#23252A] font-semibold text-[#F1F2F4]'
                          : 'text-[#9CA1AA] hover:bg-[#1E2024] hover:text-[#E6E7EA]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      {item.label}
                    </Link>
                  );
                })}
                <Link
                  href="/perfil"
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                    pathname === '/perfil'
                      ? 'bg-[#23252A] font-semibold text-[#F1F2F4]'
                      : 'text-[#9CA1AA] hover:bg-[#1E2024] hover:text-[#E6E7EA]'
                  }`}
                >
                  <Settings className="h-4 w-4 shrink-0" />
                  {user.perfil === 'ADMIN' ? 'Perfil & Usuários' : 'Perfil'}
                </Link>
              </div>
              <div className="border-t border-[#25272B] pt-3">
                <div className="mb-2 truncate text-xs text-[#9CA1AA]">{user.nome}</div>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#2A2C30] bg-[#131416] px-3 py-2 text-sm font-medium text-rose-400 hover:bg-[#23252A]"
                >
                  <LogOut className="h-4 w-4" />
                  Sair
                </button>
              </div>
            </nav>
          </div>
        )}

        <main id="main-content" className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 lg:px-6 print:p-0">
          {forbidden ? (
            <div className="mx-auto mt-16 max-w-md rounded-xl border border-[#2A2C30] bg-[#18191B] p-8 text-center">
              <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-rose-400" />
              <h1 className="text-lg font-bold text-[#F3F4F6]">
                Acesso restrito
              </h1>
              <p className="mt-2 text-sm text-[#9CA1AA]">
                Esta área é exclusiva para administradores do setor OPME do hospital.
              </p>
              <Link
                href="/notas"
                className="mt-5 inline-flex items-center rounded-lg bg-[#2A6F68] px-4 py-2 text-sm font-medium text-white hover:bg-[#33827A]"
              >
                Voltar para minhas notas
              </Link>
            </div>
          ) : (
            children
          )}
        </main>
      </div>

      <ContextualHelpDrawer
        open={helpOpen}
        pathname={pathname}
        role={user.perfil === 'ADMIN' ? 'ADMIN' : 'FORNECEDOR'}
        onClose={() => setHelpOpen(false)}
      />
      <OnboardingTour
        userId={user.id}
        role={user.perfil === 'ADMIN' ? 'ADMIN' : 'FORNECEDOR'}
      />
    </div>
  );
}
