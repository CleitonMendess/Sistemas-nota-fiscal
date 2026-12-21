'use client';

import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Lock, X } from 'lucide-react';

interface StepUpConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  requiredPhrase?: string;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  submitting?: boolean;
  error?: string | null;
  onClose: () => void;
  onConfirm: (payload: { senhaAtualAdmin: string; fraseConfirmacao: string; motivo: string }) => void;
}

export function StepUpConfirmModal({
  open,
  title,
  description,
  confirmLabel,
  danger = false,
  requiredPhrase,
  requireReason = false,
  reasonLabel = 'Motivo (obrigatório para auditoria)',
  reasonPlaceholder = 'Descreva o motivo desta ação...',
  submitting = false,
  error,
  onClose,
  onConfirm,
}: StepUpConfirmModalProps) {
  const [senha, setSenha] = useState('');
  const [frase, setFrase] = useState('');
  const [motivo, setMotivo] = useState('');

  useEffect(() => {
    if (open) {
      setSenha('');
      setFrase('');
      setMotivo('');
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, submitting, onClose]);

  if (!open) return null;

  const phraseOk = !requiredPhrase || frase.trim() === requiredPhrase;
  const reasonOk = !requireReason || motivo.trim().length >= 5;
  const canSubmit = senha.length > 0 && phraseOk && reasonOk && !submitting;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onConfirm({
      senhaAtualAdmin: senha,
      fraseConfirmacao: frase.trim(),
      motivo: motivo.trim(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stepup-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-[#2A2C32] bg-[#18191B] p-5 shadow-2xl shadow-black/60">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            {danger ? (
              <AlertTriangle className="h-5 w-5 shrink-0 text-rose-400" />
            ) : (
              <Lock className="h-5 w-5 shrink-0 text-[#5EA89E]" />
            )}
            <h2 id="stepup-modal-title" className="text-sm font-semibold text-[#F1F2F4]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Fechar"
            className="rounded p-1 text-[#7C818B] hover:bg-[#23252A] hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-4 text-xs leading-relaxed text-[#9CA1AA]">{description}</p>

        {error && (
          <div
            role="alert"
            className="mb-3 rounded-lg border border-rose-900/60 bg-rose-950/40 px-3 py-2 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {requireReason && (
            <div>
              <label htmlFor="stepup-motivo" className="mb-1 block text-[11px] font-medium text-[#B8BCC6]">
                {reasonLabel}
              </label>
              <input
                id="stepup-motivo"
                type="text"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder={reasonPlaceholder}
                className="h-9 w-full rounded-lg border border-[#2E3138] bg-[#131416] px-3 text-xs text-[#E6E7EA] placeholder:text-[#6E737D] focus:border-[#5EA89E] focus:outline-none"
              />
            </div>
          )}

          {requiredPhrase && (
            <div>
              <label htmlFor="stepup-frase" className="mb-1 block text-[11px] font-medium text-[#B8BCC6]">
                Digite <strong className="font-mono text-amber-300">{requiredPhrase}</strong>
              </label>
              <input
                id="stepup-frase"
                type="text"
                value={frase}
                onChange={(e) => setFrase(e.target.value)}
                placeholder={requiredPhrase}
                className="h-9 w-full rounded-lg border border-[#2E3138] bg-[#131416] px-3 font-mono text-xs text-[#E6E7EA] placeholder:text-[#6E737D] focus:border-[#5EA89E] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="stepup-senha" className="mb-1 block text-[11px] font-medium text-[#B8BCC6]">
              Sua senha atual de administrador
            </label>
            <input
              id="stepup-senha"
              type="password"
              autoComplete="current-password"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              placeholder="Confirme sua senha"
              className="h-9 w-full rounded-lg border border-[#2E3138] bg-[#131416] px-3 text-xs text-[#E6E7EA] placeholder:text-[#6E737D] focus:border-[#5EA89E] focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-[#2E3138] bg-[#131416] px-3 py-1.5 text-xs font-medium text-[#C9CCD1] hover:bg-[#212328] disabled:opacity-40"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white transition disabled:opacity-45 ${
                danger
                  ? 'bg-rose-600 hover:bg-rose-500'
                  : 'bg-[#2A6F68] hover:bg-[#33827A]'
              }`}
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
