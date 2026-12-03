'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';

/**
 * Global interactive notification system (the Socket.IO-style experience:
 * instant in-page responses, no browser alert/confirm/prompt dialogs).
 * - showToast(message, type)     — animated toast, auto-dismiss
 * - confirmDialog(message)       — Promise<boolean> modal
 * - promptDialog(message, def)   — Promise<string | null> modal
 * Mounted once via <ToastProvider /> in the root layout.
 */

export type ToastType = 'success' | 'error' | 'warning' | 'info';

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

interface PendingDialog {
  id: number;
  kind: 'confirm' | 'prompt';
  message: string;
  defaultValue?: string;
  resolve: (v: any) => void;
}

let seq = 1;

export function showToast(message: string, type: ToastType = 'info'): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('bytex:toast', { detail: { message, type } }));
}

export function confirmDialog(message: string): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    window.dispatchEvent(
      new CustomEvent('bytex:dialog', { detail: { kind: 'confirm', message, resolve } })
    );
  });
}

export function promptDialog(message: string, defaultValue = ''): Promise<string | null> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    window.dispatchEvent(
      new CustomEvent('bytex:dialog', {
        detail: { kind: 'prompt', message, defaultValue, resolve },
      })
    );
  });
}

const TOAST_STYLES: Record<ToastType, { bar: string; icon: React.ReactNode }> = {
  success: {
    bar: 'border-emerald-500',
    icon: <CheckCircle2 className="w-5 h-5 text-emerald-500 flex-shrink-0" />,
  },
  error: {
    bar: 'border-rose-500',
    icon: <XCircle className="w-5 h-5 text-rose-500 flex-shrink-0" />,
  },
  warning: {
    bar: 'border-amber-500',
    icon: <AlertTriangle className="w-5 h-5 text-amber-500 flex-shrink-0" />,
  },
  info: {
    bar: 'border-sky-500',
    icon: <Info className="w-5 h-5 text-sky-500 flex-shrink-0" />,
  },
};

export default function ToastProvider() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [dialog, setDialog] = useState<PendingDialog | null>(null);
  const [promptValue, setPromptValue] = useState('');
  const timers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const tm = timers.current.get(id);
    if (tm) clearTimeout(tm);
    timers.current.delete(id);
  }, []);

  useEffect(() => {
    const onToast = (e: Event) => {
      const { message, type } = (e as CustomEvent).detail || {};
      if (!message) return;
      const id = seq++;
      setToasts((prev) => [...prev.slice(-4), { id, message: String(message), type: type || 'info' }]);
      timers.current.set(id, setTimeout(() => dismissToast(id), 4600));
    };
    const onDialog = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      setPromptValue(d.defaultValue || '');
      setDialog({ id: seq++, kind: d.kind, message: d.message, defaultValue: d.defaultValue, resolve: d.resolve });
    };
    window.addEventListener('bytex:toast', onToast);
    window.addEventListener('bytex:dialog', onDialog);
    return () => {
      window.removeEventListener('bytex:toast', onToast);
      window.removeEventListener('bytex:dialog', onDialog);
    };
  }, [dismissToast]);

  const settleDialog = (value: any) => {
    if (dialog) dialog.resolve(value);
    setDialog(null);
  };

  return (
    <>
      <style>{`
        @keyframes bytex-toast-in { from { opacity: 0; transform: translateX(24px); } to { opacity: 1; transform: translateX(0); } }
        @keyframes bytex-dialog-in { from { opacity: 0; transform: scale(.96) translateY(8px); } to { opacity: 1; transform: scale(1) translateY(0); } }
      `}</style>

      {/* Toast stack — bottom right */}
      <div className="fixed bottom-4 right-4 z-[120] flex flex-col gap-2 w-[min(92vw,360px)] pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border-l-4 ${TOAST_STYLES[t.type].bar} bg-white dark:bg-navy-900 shadow-2xl border border-slate-200 dark:border-slate-700 px-3.5 py-3`}
            style={{ animation: 'bytex-toast-in .25s ease-out' }}
            role="status"
          >
            {TOAST_STYLES[t.type].icon}
            <p className="flex-1 text-[13px] leading-snug font-medium text-slate-700 dark:text-slate-200 whitespace-pre-line">
              {t.message}
            </p>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Confirm / prompt dialog */}
      {dialog &&
        createPortal(
          <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/50" onClick={() => settleDialog(dialog.kind === 'confirm' ? false : null)} />
            <div
              className="relative w-full max-w-sm rounded-2xl bg-white dark:bg-navy-900 shadow-2xl border border-slate-200 dark:border-slate-700 p-5"
              style={{ animation: 'bytex-dialog-in .18s ease-out' }}
              role="dialog"
              aria-modal="true"
            >
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-line">
                {dialog.message}
              </p>
              {dialog.kind === 'prompt' && (
                <input
                  autoFocus
                  value={promptValue}
                  onChange={(e) => setPromptValue(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') settleDialog(promptValue);
                    if (e.key === 'Escape') settleDialog(null);
                  }}
                  className="mt-3 w-full h-10 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-navy-950 px-3 text-sm text-slate-800 dark:text-slate-100 outline-none focus:border-sky-500"
                />
              )}
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => settleDialog(dialog.kind === 'confirm' ? false : null)}
                  className="px-4 h-9 rounded-lg border border-slate-300 dark:border-slate-600 text-sm font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => settleDialog(dialog.kind === 'confirm' ? true : promptValue)}
                  className="px-4 h-9 rounded-lg bg-[#2340D0] hover:bg-[#1B32A8] text-white text-sm font-bold cursor-pointer"
                >
                  OK
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
