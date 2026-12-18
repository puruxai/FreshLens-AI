'use client';

import React from 'react';
import { X } from 'lucide-react';

export interface ToastItem {
  id: string;
  message: string;
  kind?: 'success' | 'error' | 'info';
}

export interface ToastListProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const DOT_COLOR: Record<NonNullable<ToastItem['kind']>, string> = {
  success: 'bg-fresh',
  error: 'bg-spoiled',
  info: 'bg-brand',
};

export function ToastList({ toasts, onDismiss }: ToastListProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)]"
    >
      {toasts.map((t) => {
        const kind = t.kind ?? 'info';
        return (
          <div
            key={t.id}
            role="status"
            className="flex items-center justify-between gap-3 rounded-[6px] border border-line bg-surface px-4 py-3 modal-shadow ui-transition"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span className={`h-2 w-2 rounded-[999px] shrink-0 ${DOT_COLOR[kind]}`} aria-hidden="true" />
              <p className="text-[14px] text-ink">{t.message}</p>
            </div>
            <button
              type="button"
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="inline-flex h-8 w-8 items-center justify-center rounded-[6px] text-ink-soft hover:text-ink hover:bg-ground ui-transition cursor-pointer shrink-0"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
