/**
 * Confirmation that something saved.
 *
 * A toast is the right shape for "Dr. Patel saved" - it does not interrupt, and the next
 * thing the agency does is usually type the next record. It is the wrong shape for an
 * error inside a form, which belongs next to the field; those go through FormAlert.
 */

import { create } from 'zustand';
import { CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';

export type ToastTone = 'success' | 'error' | 'info';

interface Toast {
  id: number;
  tone: ToastTone;
  message: string;
}

interface ToastState {
  toasts: Toast[];
  push: (message: string, tone?: ToastTone) => void;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToasts = create<ToastState>((set, get) => ({
  toasts: [],
  push: (message, tone = 'success') => {
    const id = nextId++;
    set((s) => ({ toasts: [...s.toasts, { id, tone, message }] }));
    // Errors stay longer: they are usually a sentence to read and act on, not an
    // acknowledgement to glance at.
    setTimeout(() => get().dismiss(id), tone === 'error' ? 7000 : 3500);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export const toast = {
  success: (message: string) => useToasts.getState().push(message, 'success'),
  error: (message: string) => useToasts.getState().push(message, 'error'),
  info: (message: string) => useToasts.getState().push(message, 'info'),
};

const TONE_CLASS: Record<ToastTone, string> = {
  success: 'alert alert-success',
  error: 'alert alert-error',
  info: 'alert alert-info',
};

const TONE_ICON: Record<ToastTone, typeof CheckCircle2> = {
  success: CheckCircle2,
  error: TriangleAlert,
  info: Info,
};

export const ToastHost = () => {
  const toasts = useToasts((s) => s.toasts);
  const dismiss = useToasts((s) => s.dismiss);

  return (
    // `aria-live` so a screen reader hears the confirmation. `polite`, not `assertive`:
    // it should not cut across what the user is already being told.
    <div className="toast toast-end z-50" aria-live="polite" aria-atomic="false">
      {toasts.map((t) => {
        const Icon = TONE_ICON[t.tone];
        return (
          <div key={t.id} className={`${TONE_CLASS[t.tone]} max-w-sm shadow-lg`}>
            <Icon className="size-5 shrink-0" />
            <span className="text-sm">{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="btn btn-ghost btn-xs btn-square"
              aria-label="Dismiss"
            >
              <X className="size-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
