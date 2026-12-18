'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  ChevronDown,
  Compass,
  HelpCircle,
  Lightbulb,
  PlusCircle,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { triggerOnboardingTour } from '@/components/ajuda/OnboardingTour';
import { useAuth } from '@/contexts/AuthContext';
import { searchHelpContent, STATUS_LEGEND, UserRole } from '@/lib/help-content';

const SUGGESTED_TERMS = ['lote', 'escaneado', 'rejeitada', 'paga', 'duplicada'];

export default function AjudaPage() {
  const { user } = useAuth();
  const role: UserRole = user?.perfil === 'ADMIN' ? 'ADMIN' : 'FORNECEDOR';

  const [query, setQuery] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);

  const { guides, faqs } = useMemo(() => searchHelpContent(query, role), [query, role]);
  const hasResults = guides.length > 0 || faqs.length > 0;

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Cabeçalho */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#25272B] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#2A6F68]/40 bg-[#2A6F68]/15 text-[#5EA89E]">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-[#F3F4F6]">
                Central de Ajuda & Tutorial
              </h1>
              <p className="text-xs text-[#9CA1AA]">
                Guias passo a passo, significado dos status e perguntas frequentes do OPME NF-e.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={triggerOnboardingTour}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#2A2C32] bg-[#18191B] px-3 py-1.5 text-xs font-medium text-[#E6E7EA] transition hover:border-[#3A3D45] hover:bg-[#222429]"
            >
              <Compass className="h-3.5 w-3.5 text-[#5EA89E]" />
              Refazer tour guiado
            </button>
            <Link
              href="/notas/nova"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#2A6F68] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#33827A]"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Enviar Notas
            </Link>
          </div>
        </div>

        {/* Busca instantânea */}
        <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-4">
          <label htmlFor="help-search" className="sr-only">
            Buscar na Central de Ajuda
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7C818B]" />
            <input
              id="help-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por assunto (ex.: lote, escaneado, rejeitada, duplicada, PDF)..."
              className="w-full rounded-lg border border-[#2A2C32] bg-[#141517] py-2 pl-9 pr-9 text-sm text-[#F3F4F6] placeholder-[#7C818B] focus:border-[#2A6F68] focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#7C818B] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#7C818B]">
            <span>Sugestões:</span>
            {SUGGESTED_TERMS.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQuery(term)}
                className="rounded-md border border-[#2A2C32] bg-[#141517] px-2 py-0.5 text-[#D1D5DB] transition hover:border-[#2A6F68] hover:text-white"
              >
                {term}
              </button>
            ))}
          </div>
        </div>

        {/* Fluxo visual de status da nota */}
        {!query && (
          <section className="rounded-xl border border-[#25272B] bg-[#18191B] p-5">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-[#9CA1AA]">
              Fluxo de Status da Nota Fiscal
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {STATUS_LEGEND.map((item) => (
                <div
                  key={item.status}
                  className="rounded-lg border border-[#25272B] bg-[#141517] p-3"
                >
                  <span
                    className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium ${item.badgeClass}`}
                  >
                    {item.label}
                  </span>
                  <p className="mt-2 text-xs leading-relaxed text-[#9CA1AA]">{item.description}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Estado vazio */}
        {!hasResults && (
          <div className="rounded-xl border border-[#25272B] bg-[#18191B] p-8 text-center">
            <HelpCircle className="mx-auto h-8 w-8 text-[#7C818B]" />
            <p className="mt-2 text-sm font-medium text-[#F3F4F6]">
              Nenhum tópico encontrado para &ldquo;{query}&rdquo;
            </p>
            <p className="mt-1 text-xs text-[#9CA1AA]">
              Tente buscar por termos como lote, escaneado, PDF, rejeitada ou duplicada.
            </p>
            <button
              type="button"
              onClick={() => setQuery('')}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#2A6F68] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#33827A]"
            >
              Limpar busca
            </button>
          </div>
        )}

        {/* Guias Passo a Passo */}
        {guides.length > 0 && (
          <section className="space-y-4">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9CA1AA]">
              Guias Passo a Passo
            </h2>
            <div className="grid gap-4 lg:grid-cols-2">
              {guides.map((guide) => (
                <article
                  key={guide.id}
                  id={guide.id}
                  className="rounded-xl border border-[#25272B] bg-[#18191B] p-5"
                >
                  <h3 className="text-sm font-semibold text-[#F3F4F6]">{guide.title}</h3>
                  <p className="mt-1 text-xs text-[#9CA1AA]">{guide.summary}</p>
                  <ol className="mt-4 space-y-3">
                    {guide.steps.map((step, idx) => (
                      <li key={idx} className="flex gap-3">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#2A6F68]/50 bg-[#2A6F68]/15 text-xs font-semibold text-[#5EA89E]">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-[#E6E7EA]">{step.title}</p>
                          <p className="mt-0.5 text-xs leading-relaxed text-[#9CA1AA]">
                            {step.description}
                          </p>
                          {step.tip && (
                            <p className="mt-1.5 flex items-start gap-1.5 rounded-md border border-amber-900/40 bg-amber-950/20 px-2.5 py-1.5 text-[11px] text-amber-200/90">
                              <Lightbulb className="mt-0.5 h-3 w-3 shrink-0 text-amber-300" />
                              <span>{step.tip}</span>
                            </p>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Perguntas Frequentes (FAQ) */}
        {faqs.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9CA1AA]">
              Perguntas Frequentes (FAQ)
            </h2>
            <div className="divide-y divide-[#25272B] overflow-hidden rounded-xl border border-[#25272B] bg-[#18191B]">
              {faqs.map((faq) => {
                const isOpen = openFaqId === faq.id;
                const panelId = `faq-panel-${faq.id}`;
                return (
                  <div key={faq.id}>
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      aria-controls={panelId}
                      onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-sm font-medium text-[#E6E7EA] transition hover:bg-[#1E2024]"
                    >
                      <span>{faq.question}</span>
                      <ChevronDown
                        className={`h-4 w-4 shrink-0 text-[#7C818B] transition-transform ${
                          isOpen ? 'rotate-180 text-[#5EA89E]' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div
                        id={panelId}
                        className="border-t border-[#25272B] bg-[#141517] px-4 py-3 text-xs leading-relaxed text-[#D1D5DB]"
                      >
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Rodapé de privacidade */}
        <div className="flex items-center gap-2 rounded-xl border border-[#25272B] bg-[#141517] px-4 py-3 text-xs text-[#9CA1AA]">
          <ShieldCheck className="h-4 w-4 shrink-0 text-[#5EA89E]" />
          <span>
            Conformidade LGPD: dados clínicos das notas são protegidos por criptografia e auditados. Nunca compartilhe
            senhas de acesso.
          </span>
        </div>
      </div>
    </AppShell>
  );
}
