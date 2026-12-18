'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { BookOpen, Compass, HelpCircle, Lightbulb, X } from 'lucide-react';
import { getContextualHelpForRoute, UserRole } from '@/lib/help-content';
import { triggerOnboardingTour } from './OnboardingTour';

interface ContextualHelpDrawerProps {
  open: boolean;
  pathname: string;
  role: UserRole;
  onClose: () => void;
}

export function ContextualHelpDrawer({
  open,
  pathname,
  role,
  onClose,
}: ContextualHelpDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const entry = getContextualHelpForRoute(pathname, role);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end sm:items-start sm:p-4">
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="contextual-help-title"
        className="relative z-10 flex max-h-[85vh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#2A2C32] bg-[#18191B] shadow-2xl shadow-black/70 sm:max-w-sm sm:rounded-xl"
      >
        <div className="flex items-center justify-between gap-2 border-b border-[#25272B] px-4 py-3">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-[#5EA89E]" />
            <h2 id="contextual-help-title" className="text-sm font-semibold text-[#F3F4F6]">
              Ajuda desta tela
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar ajuda"
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[#9CA1AA] hover:bg-[#23252A] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#5EA89E]">
              {entry.title}
            </p>
            <ul className="mt-2.5 space-y-2.5">
              {entry.tips.map((tip, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 rounded-lg border border-[#25272B] bg-[#141517] p-2.5 text-xs leading-relaxed text-[#D1D5DB]"
                >
                  <Lightbulb className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <span>{tip}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#25272B] bg-[#141517] px-4 py-3">
          <button
            type="button"
            onClick={() => {
              onClose();
              triggerOnboardingTour();
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#2A2C32] px-3 py-1.5 text-xs font-medium text-[#D1D5DB] transition hover:border-[#3A3D45] hover:bg-[#1E2024] hover:text-white"
          >
            <Compass className="h-3.5 w-3.5 text-[#5EA89E]" />
            Tour guiado
          </button>
          <Link
            href={entry.relatedGuideId ? `/ajuda#${entry.relatedGuideId}` : '/ajuda'}
            onClick={onClose}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#2A6F68] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[#33827A]"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Central de Ajuda
          </Link>
        </div>
      </div>
    </div>
  );
}
