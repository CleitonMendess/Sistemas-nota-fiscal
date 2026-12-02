'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Building2,
  FileBarChart2,
  Home,
  LogOut,
  PlusCircle,
  Settings,
  ShieldAlert,
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';

interface AppShellProps {
  children: React.ReactNode;
  requiredRole?: 'ADMIN' | 'FORNECEDOR';
}

export function AppShell({ children, requiredRole }: AppShellProps) {
  const { user, loading, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#111214]">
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
  ];

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  const forbidden = requiredRole && user.perfil !== requiredRole;

  return (
    <div className="flex min-h-screen bg-[#111214] text-[#E6E7EA]">
      <aside className="hidden w-56 shrink-0 flex-col border-r border-[#25272B] bg-[#161719] lg:flex print:hidden">
        <div className="flex items-center gap-2.5 border-b border-[#25272B] px-5 py-3.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#2A6F68] text-xs font-semibold text-white">
            RM
          </div>
          <div className="leading-tight">
            <div className="text-[13px] font-semibold tracking-tight text-[#F1F2F4]">
              Rede Medical
            </div>
            <div className="text-[11px] text-[#7C818B]">Setor OPME</div>
          </div>
        </div>

        <nav className="flex-1 space-y-0.5 p-2.5">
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
            <div className="flex items-center justify-between gap-1.5">
              <span className="truncate text-sm font-semibold text-[#F1F2F4]">
                {user.nome}
              </span>
              <Settings className="h-3.5 w-3.5 shrink-0 text-[#7C818B]" />
            </div>
            <div className="mt-0.5 truncate text-xs text-[#9CA1AA]">
              {user.perfil === 'ADMIN'
                ? user.isGestor
                  ? 'Coordenação OPME'
                  : 'Equipe OPME'
                : user.empresaNome || 'Fornecedor'}
            </div>
            <div className="mt-1 text-[11px] font-medium text-[#5EA89E]">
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

      <div className="flex flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b border-[#25272B] bg-[#161719] px-4 lg:hidden print:hidden">
          <span className="text-sm font-bold text-[#5EA89E]">
            Rede Medical · OPME
          </span>
          <div className="flex items-center gap-3">
            {user.perfil === 'ADMIN' && (
              <Link href="/dashboard" className="text-xs font-medium text-[#C9CCD1]">
                Home
              </Link>
            )}
            <Link href="/notas" className="text-xs font-medium text-[#C9CCD1]">
              Notas
            </Link>
            <Link href="/perfil" className="text-xs font-medium text-[#C9CCD1]">
              Perfil
            </Link>
            <button onClick={handleLogout} className="text-xs font-medium text-rose-400">
              Sair
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-4 sm:px-6 lg:px-6 print:p-0">
          {forbidden ? (
            <div className="mx-auto mt-16 max-w-md rounded-xl border border-[#2A2C30] bg-[#18191B] p-8 text-center">
              <ShieldAlert className="mx-auto mb-3 h-10 w-10 text-rose-400" />
              <h1 className="text-lg font-bold text-[#F3F4F6]">
                Acesso não autorizado (403)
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
    </div>
  );
}
