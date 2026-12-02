'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Eye, EyeOff, Lock, Mail } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { ApiError } from '@/lib/api';

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(email, senha);
      router.replace(user.perfil === 'ADMIN' ? '/dashboard' : '/notas');
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Não foi possível conectar ao servidor.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#111214] px-4 py-12">
      <div className="w-full max-w-md rounded-xl border border-[#25272B] bg-[#18191B] p-8">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-lg bg-[#2A6F68] text-base font-semibold text-white">
            RM
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-[#F3F4F6]">
            Rede Medical · Setor OPME
          </h1>
          <p className="mt-1 text-xs text-[#9CA3AF]">
            Gestão de Notas Fiscais de Órteses, Próteses e Materiais Especiais
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="email" className="mb-1.5 block text-xs font-medium text-[#D1D5DB]">
              E-mail
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#6B7280]" />
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nome@empresa.com.br"
                className="w-full rounded-lg border border-[#2E3137] bg-[#131416] py-2 pl-9 pr-3 text-sm text-[#E6E7EA] placeholder-[#6B7280] focus:border-[#5EA89E] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="senha" className="mb-1.5 block text-xs font-medium text-[#D1D5DB]">
              Senha
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#6B7280]" />
              <input
                id="senha"
                type={showPass ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-[#2E3137] bg-[#131416] py-2 pl-9 pr-10 text-sm text-[#E6E7EA] placeholder-[#6B7280] focus:border-[#5EA89E] focus:outline-none"
              />
              <button
                type="button"
                aria-label={showPass ? 'Ocultar senha' : 'Mostrar senha'}
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-2.5 text-[#6B7280] hover:text-[#D1D5DB]"
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-900/60 bg-rose-950/40 px-3.5 py-2.5 text-sm text-rose-300"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-[#2A6F68] py-2.5 text-sm font-medium text-white transition hover:bg-[#33827A] disabled:opacity-60"
          >
            {submitting ? 'Entrando...' : 'Entrar'}
          </button>
        </form>
      </div>
    </div>
  );
}
