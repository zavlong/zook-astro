/**
 * Presentation-only number / time formatters shared by HUD scaffolds
 * (campaign, progression, economy). No domain math lives here.
 */

const LOCALE = 'en-US';
const compactFmt = new Intl.NumberFormat(LOCALE, { notation: 'compact', maximumFractionDigits: 1 });
const intFmt = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });

/** `12345.6` → `12,346`. */
export function formatInt(n: number): string {
  return Number.isFinite(n) ? intFmt.format(n) : '—';
}

/** `12345` → `12.3K`. Values below 10k stay exact. */
export function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return '—';
  return Math.abs(n) < 10_000 ? formatInt(n) : compactFmt.format(n);
}

/** Signed delta with a true minus sign: `+12`, `−4.5K`, `±0`. */
export function formatSigned(n: number, compact = true): string {
  if (!Number.isFinite(n)) return '—';
  const abs = compact ? formatCompact(Math.abs(n)) : formatInt(Math.abs(n));
  if (n > 0) return `+${abs}`;
  if (n < 0) return `\u2212${abs}`;
  return '\u00b10';
}

/** Fixed-decimal readout that drops trailing zeros: `1.50` → `1.5`. */
export function formatFixed(n: number, digits = 2): string {
  if (!Number.isFinite(n)) return '—';
  return String(Number(n.toFixed(digits)));
}

type DateInput = string | number | Date;

function toDate(v: DateInput): Date {
  return v instanceof Date ? v : new Date(v);
}

/** `Mar 4, 2026`. */
export function formatDate(v: DateInput): string {
  const d = toDate(v);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleDateString(LOCALE, { month: 'short', day: 'numeric', year: 'numeric' });
}

/** `Mar 4, 2026, 09:41 PM`. */
export function formatDateTime(v: DateInput): string {
  const d = toDate(v);
  return Number.isNaN(d.getTime())
    ? '—'
    : d.toLocaleString(LOCALE, { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** `just now`, `5m ago`, `3h ago`, `2d ago`, then an absolute date. */
export function formatRelativeTime(v: DateInput, now: number = Date.now()): string {
  const t = toDate(v).getTime();
  if (Number.isNaN(t)) return '—';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86_400) return `${Math.round(s / 3600)}h ago`;
  if (s < 7 * 86_400) return `${Math.round(s / 86_400)}d ago`;
  return formatDate(t);
}

/** Milliseconds → `HH:MM:SS` (or `MM:SS` under an hour). Negative clamps to zero. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (x: number) => String(x).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}
