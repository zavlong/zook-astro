import React from 'react';
import { AlertTriangle, RotateCw, Home } from 'lucide-react';

const CHUNK_RELOAD_PREFIX = 'zook_chunk_reload_';
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

/**
 * Returns true if the given error looks like a Vite/browser dynamic import or
 * stale lazy-chunk failure (commonly caused by an open tab requesting a hashed
 * chunk removed by a newer deployment).
 */
export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const message =
    err instanceof Error
      ? `${err.name}: ${err.message}`
      : typeof err === 'string'
        ? err
        : String(err);

  return (
    /Failed to fetch dynamically imported module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /Loading chunk/i.test(message) ||
    /ChunkLoadError/i.test(message) ||
    /Unable to preload CSS/i.test(message)
  );
}

/**
 * Attempts a single cooldown-guarded page reload so an outdated tab fetches
 * fresh index.html and chunk hashes after a deploy. Returns true if a reload
 * was triggered, or false if a reload was already attempted within the cooldown
 * window (preventing infinite reload loops when offline).
 */
export function tryRecoverFromChunkError(chunkKey: string): boolean {
  if (typeof window === 'undefined') return false;
  const storageKey = `${CHUNK_RELOAD_PREFIX}${chunkKey}`;
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    const lastAttempt = raw ? Number(raw) : 0;
    const now = Date.now();
    if (Number.isFinite(lastAttempt) && now - lastAttempt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(storageKey, String(now));
    window.location.reload();
    return true;
  } catch {
    return false;
  }
}

/**
 * Wraps React.lazy with automatic one-shot reload recovery on stale chunk errors.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>,
  chunkName: string
): React.LazyExoticComponent<T> {
  return React.lazy(() =>
    importer().catch((err: unknown) => {
      if (isChunkLoadError(err) && tryRecoverFromChunkError(chunkName)) {
        // Keep Suspense fallback visible while the browser reloads fresh assets.
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    })
  );
}

interface AppErrorBoundaryProps {
  children: React.ReactNode;
  onReturnHome?: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): AppErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('AppErrorBoundary caught error:', error, info);
    if (isChunkLoadError(error)) {
      tryRecoverFromChunkError('boundary');
    }
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  private handleReturnHome = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onReturnHome?.();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message = this.state.error?.message || 'An unexpected rendering error occurred.';
    const chunkIssue = isChunkLoadError(this.state.error);

    return (
      <main className="w-full flex-1 min-h-0 flex items-center justify-center bg-slate-950 text-slate-100 p-6">
        <div className="max-w-lg w-full rounded-2xl border border-slate-800 bg-slate-900/90 backdrop-blur-xl p-6 shadow-2xl">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 text-amber-400" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {chunkIssue ? 'New Version Available' : 'Simulation View Encountered an Error'}
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                {chunkIssue
                  ? 'A newer version of Zook Astro was deployed while this tab was open. Reload to fetch the latest modules.'
                  : 'The active viewport ran into a runtime issue and stopped rendering to prevent data loss.'}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-950/90 border border-slate-800 px-3 py-2.5 mb-5 font-mono text-[11px] text-rose-300 break-words max-h-32 overflow-y-auto">
            {message}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReload}
              className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-semibold flex items-center gap-2 transition cursor-pointer shadow"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Reload Latest Version
            </button>
            {this.props.onReturnHome && (
              <button
                type="button"
                onClick={this.handleReturnHome}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-2 transition cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
                Return to Home
              </button>
            )}
          </div>
        </div>
      </main>
    );
  }
}
