import React, { useSyncExternalStore } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';
import { cx } from '../../core/utils/cx';

export type ToastTone = 'neutral' | 'ok' | 'warn' | 'danger';

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone: ToastTone;
}

export interface ToastInput {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** Auto-dismiss after ms (default 4200; 0 = sticky). */
  durationMs?: number;
}

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function dismissToast(id: number): void {
  items = items.filter((t) => t.id !== id);
  emit();
}

/** Fire-and-forget notification. Call from anywhere (no provider needed). */
export function toast({ title, description, tone = 'neutral', durationMs = 4200 }: ToastInput): number {
  const id = ++seq;
  items = [...items.slice(-3), { id, title, description, tone }];
  emit();
  if (durationMs > 0) window.setTimeout(() => dismissToast(id), durationMs);
  return id;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

const ICON: Record<ToastTone, React.ReactNode> = {
  neutral: <Info className="size-4 text-signal" />,
  ok: <CheckCircle2 className="size-4 text-ok" />,
  warn: <AlertTriangle className="size-4 text-warn" />,
  danger: <XCircle className="size-4 text-danger" />,
};

/** Luminous left status beam per tone. */
const TONE_BAR: Record<ToastTone, string> = {
  neutral: 'before:bg-signal before:shadow-[0_0_8px_var(--zk-signal)]',
  ok: 'before:bg-ok before:shadow-[0_0_8px_var(--zk-ok)]',
  warn: 'before:bg-warn before:shadow-[0_0_8px_var(--zk-warn)]',
  danger: 'before:bg-danger before:shadow-[0_0_8px_var(--zk-danger)]',
};

/** Mount once (AppShell / AdminLayout). Bottom-right, above stage HUD, below dialogs. */
export function ToastViewport({ className }: { className?: string }) {
  const list = useSyncExternalStore(subscribe, () => items, () => items);
  return (
    <div
      role="status"
      aria-live="polite"
      className={cx(
        'pointer-events-none fixed bottom-4 right-4 z-[70] flex flex-col items-end gap-2 w-[min(360px,calc(100vw-2rem))]',
        className
      )}
    >
      {list.map((t) => (
        <div
          key={t.id}
          className={cx(
            'zk-fade-up zk-glass-strong pointer-events-auto relative w-full flex items-start gap-2.5 pl-4 pr-3 py-3 rounded-md overflow-hidden',
            'before:absolute before:left-0 before:inset-y-2 before:w-[2px] before:rounded-full',
            TONE_BAR[t.tone]
          )}
        >
          <span className="mt-px shrink-0">{ICON[t.tone]}</span>
          <div className="flex-1 min-w-0">
            <p className="font-display text-[13px] font-semibold text-ink leading-snug">{t.title}</p>
            {t.description && <p className="mt-0.5 text-xs text-ink-2 leading-snug">{t.description}</p>}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss notification"
            className="size-5 grid place-items-center rounded-xs text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
