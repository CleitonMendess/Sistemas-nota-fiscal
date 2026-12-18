'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CheckCircle2, Compass, X } from 'lucide-react';
import { getTourStepsForRole, UserRole } from '@/lib/help-content';

const TOUR_EVENT = 'opme:open-onboarding-tour';

export function getTourStorageKey(userId: string): string {
  return `opme_tutorial_v1_${userId}`;
}

export function triggerOnboardingTour(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TOUR_EVENT));
  }
}

function readTourCompleted(userId: string): boolean {
  try {
    const raw = window.localStorage.getItem(getTourStorageKey(userId));
    if (!raw) return false;
    const parsed = JSON.parse(raw) as { completed?: boolean; skipped?: boolean };
    return Boolean(parsed.completed || parsed.skipped);
  } catch {
    return false;
  }
}

function saveTourState(userId: string, state: { completed: boolean; skipped: boolean }): void {
  try {
    window.localStorage.setItem(
      getTourStorageKey(userId),
      JSON.stringify({ ...state, updatedAt: new Date().toISOString() }),
    );
  } catch {
    // Modo privado ou localStorage indisponível: mantém apenas em memória
  }
}

interface OnboardingTourProps {
  userId: string;
  role: UserRole;
}

export function OnboardingTour({ userId, role }: OnboardingTourProps) {
  const steps = getTourStepsForRole(role);
  const [open, setOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    if (!userId || steps.length === 0) return;
    if (!readTourCompleted(userId)) {
      setStepIndex(0);
      setOpen(true);
    }
  }, [userId, steps.length]);

  useEffect(() => {
    const onOpenTour = () => {
      setStepIndex(0);
      setOpen(true);
    };
    window.addEventListener(TOUR_EVENT, onOpenTour);
    return () => window.removeEventListener(TOUR_EVENT, onOpenTour);
  }, []);

  const handleClose = useCallback(
    (completed: boolean) => {
      saveTourState(userId, { completed, skipped: !completed });
      setOpen(false);
    },
    [userId],
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose(false);
      } else if (e.key === 'ArrowRight') {
        setStepIndex((i) => Math.min(steps.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        setStepIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, steps.length, handleClose]);

  if (!open || steps.length === 0) return null;

  const current = steps[stepIndex] ?? steps[0];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-black/70 backdrop-blur-[2px]"
        onClick={() => handleClose(false)}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="onboarding-tour-title"
        className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl border border-[#2A2C32] bg-[#18191B] shadow-2xl shadow-black/80"
      >
        <div className="flex items-center justify-between border-b border-[#25272B] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-[#5EA89E]" />
            <span className="text-xs font-semibold uppercase tracking-wider text-[#5EA89E]">
              Tour Guiado · Passo {stepIndex + 1} de {steps.length}
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleClose(false)}
            aria-label="Pular tour guiado"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#9CA1AA] hover:bg-[#23252A] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-5">
          <h2 id="onboarding-tour-title" className="text-base font-semibold text-[#F3F4F6]">
            {current.title}
          </h2>
          <p className="text-sm leading-relaxed text-[#D1D5DB]">{current.description}</p>

          <div className="flex items-center gap-1.5 pt-1" aria-hidden="true">
            {steps.map((s, idx) => (
              <span
                key={s.id}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  idx <= stepIndex ? 'bg-[#5EA89E]' : 'bg-[#2A2C32]'
                }`}
              />
            ))}
          </div>

          {current.ctaLabel && (
            <div className="pt-1">
              <Link
                href={current.targetRoute}
                onClick={() => handleClose(isLast)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5EA89E] hover:underline"
              >
                {current.ctaLabel}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-[#25272B] bg-[#141517] px-5 py-3">
          <button
            type="button"
            onClick={() => handleClose(false)}
            className="text-xs font-medium text-[#9CA1AA] hover:text-[#E6E7EA]"
          >
            Pular
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-[#2A2C32] px-3 py-1.5 text-xs font-medium text-[#D1D5DB] hover:bg-[#1E2024]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Anterior
              </button>
            )}
            {isLast ? (
              <button
                type="button"
                onClick={() => handleClose(true)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-500"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Concluir
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.min(steps.length - 1, i + 1))}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[#2A6F68] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#33827A]"
              >
                Próximo
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
