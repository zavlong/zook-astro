import React, { useCallback, useEffect, useState } from 'react';
import { useIsMutating } from '@tanstack/react-query';
import { Minimize2 } from 'lucide-react';
import { ToastViewport, type SyncStatus } from '../ui';
import { SpotlightTour, getHelpTour, type HelpTour } from '../../core/help';
import { useSession } from '../../core/api/useSession';
import type { ActiveAppMode } from '../../types/astrophysics';
import { AppCommandBar } from './AppCommandBar';
import { AuthModal } from './AuthModal';
import { SupportDrawer } from './SupportDrawer';
import { LOCAL_WORKSPACE, type Workspace } from './LobbySwitcher';
import { onShellCommand } from './shellEvents';

const WORKSPACE_KEY = 'zk:workspace';

export interface AppShellProps {
  activeApp: ActiveAppMode;
  onNavigate: (mode: ActiveAppMode) => void;
  /** Chrome visible (CommandBar + module HUDs). `false` = cinema mode. Defaults to true in App. */
  showUI: boolean;
  onShowUIChange: (show: boolean) => void;
  onOpenAdmin?: () => void;
  children: React.ReactNode;
}

function readWorkspace(): Workspace {
  try {
    const raw = localStorage.getItem(WORKSPACE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Workspace) : null;
    return parsed && typeof parsed.id === 'string' ? parsed : LOCAL_WORKSPACE;
  } catch {
    return LOCAL_WORKSPACE;
  }
}

function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/**
 * Unified application frame:
 *   ┌ CommandBar (44px, theme-aware) ───────────────────────────┐
 *   │ .zk-stage  (always-night, relative, overflow hidden)      │
 *   │   module viewport + its floating HUD / GlassDrawers        │
 *   │   SupportDrawer (right, non-blocking)                      │
 *   └───────────────────────────────────────────────────────────┘
 * Cinema mode (`showUI=false`, hotkey U/H) removes the bar and leaves one exit capsule.
 */
export function AppShell({ activeApp, onNavigate, showUI, onShowUIChange, onOpenAdmin, children }: AppShellProps) {
  const { isAuthenticated } = useSession();
  const online = useOnline();
  const mutating = useIsMutating();
  const [authOpen, setAuthOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportSubject, setSupportSubject] = useState<string | undefined>();
  const [tour, setTour] = useState<HelpTour | null>(null);
  const [workspace, setWorkspace] = useState<Workspace>(readWorkspace);

  const changeWorkspace = useCallback((ws: Workspace) => {
    setWorkspace(ws);
    try {
      localStorage.setItem(WORKSPACE_KEY, JSON.stringify(ws));
    } catch {
      /* ignore */
    }
  }, []);

  const startTour = useCallback(
    (id: string) => {
      onShowUIChange(true);
      setTour(getHelpTour(id) ?? getHelpTour('shell'));
    },
    [onShowUIChange]
  );

  useEffect(
    () =>
      onShellCommand((cmd) => {
        if (cmd.type === 'start-tour') startTour(cmd.tourId);
        else if (cmd.type === 'open-auth') setAuthOpen(true);
        else if (cmd.type === 'set-cinema') onShowUIChange(!cmd.value);
        else if (cmd.type === 'open-support') {
          setSupportSubject(cmd.subject);
          setSupportOpen(true);
        }
      }),
    [startTour, onShowUIChange]
  );

  const syncStatus: SyncStatus = !online
    ? 'offline'
    : !isAuthenticated || workspace.kind === 'local'
      ? 'local'
      : mutating > 0
        ? 'syncing'
        : 'synced';

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-canvas">
      {showUI && (
        <AppCommandBar
          activeApp={activeApp}
          onNavigate={onNavigate}
          workspace={workspace}
          onWorkspaceChange={changeWorkspace}
          isAuthenticated={isAuthenticated}
          syncStatus={syncStatus}
          onSignIn={() => setAuthOpen(true)}
          onOpenSupport={() => {
            setSupportSubject(undefined);
            setSupportOpen((v) => !v);
          }}
          onStartTour={startTour}
          onEnterCinema={() => onShowUIChange(false)}
          onOpenAdmin={onOpenAdmin}
        />
      )}

      <div className="zk-stage relative flex-1 min-h-0 overflow-hidden">
        {children}
        <SupportDrawer
          open={supportOpen}
          onOpenChange={setSupportOpen}
          activeApp={activeApp}
          workspaceId={workspace.id}
          isAuthenticated={isAuthenticated}
          onRequestSignIn={() => setAuthOpen(true)}
          initialSubject={supportSubject}
        />
      </div>

      {!showUI && (
        <button
          type="button"
          onClick={() => onShowUIChange(true)}
          className="zk-night fixed top-3 right-3 z-50 h-7 pl-2 pr-1.5 rounded-full inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-2 bg-overlay border border-line-strong backdrop-blur-md opacity-55 hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          title="Exit cinema mode (U)"
        >
          <Minimize2 className="size-3.5" aria-hidden />
          Exit cinema
          <kbd className="px-1 rounded-xs border border-line text-[10px] leading-4 text-ink-3">U</kbd>
        </button>
      )}

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
      <SpotlightTour tour={tour} onClose={() => setTour(null)} />
      <ToastViewport />
    </div>
  );
}
