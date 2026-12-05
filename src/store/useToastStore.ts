/**
 * Ephemeral (non-persisted) toast notifications for action feedback.
 * Messages are already translated by the caller.
 */
import { create } from 'zustand';

export type ToastTone = 'normal' | 'confirmed_fault' | 'primary';

export interface Toast {
  readonly id: number;
  readonly message: string;
  readonly tone: ToastTone;
}

interface ToastStore {
  readonly toasts: readonly Toast[];
  push(message: string, tone?: ToastTone): void;
  dismiss(id: number): void;
}

let nextId = 1;

export const useToastStore = create<ToastStore>()((set, get) => ({
  toasts: [],
  push: (message, tone = 'normal') => {
    const id = nextId;
    nextId += 1;
    set({ toasts: [...get().toasts, { id, message, tone }].slice(-3) });
    window.setTimeout(() => get().dismiss(id), 4500);
  },
  dismiss: (id) => set({ toasts: get().toasts.filter((toast) => toast.id !== id) }),
}));

export const selectToasts = (state: ToastStore): readonly Toast[] => state.toasts;
export const selectPushToast = (state: ToastStore): ToastStore['push'] => state.push;
