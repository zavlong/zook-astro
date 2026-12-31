import React, { useCallback, useEffect, useState } from 'react';
import { Minimize2 } from 'lucide-react';
import { ToastViewport } from '../ui';
import { SpotlightTour, getHelpTour, type HelpTour } from '../../core/help';
import { campaignSyncToPillStatus, useCampaign } from '../../core/campaign';
import type { CampaignManagerTab } from '../campaign';
import type { CodexTab } from '../progression';
import type { ActiveAppMode } from '../../types/astrophysics';
import { AppCommandBar } from './AppCommandBar';
import { AuthModal, hasAuthCallbackParams } from './AuthModal';
import { CampaignManagerHost } from './CampaignManagerHost';
import { CodexModalHost, resolveCodexTab } from './CodexModalHost';
import { FpsOverlayPill, GraphicsSettingsModal } from './GraphicsSettingsModal';
import { NewGameLauncherHost } from './NewGameLauncherHost';
import { SupportDrawer } from './SupportDrawer';
import { type Workspace } from './LobbySwitcher';
import { onShellCommand } from './shellEvents';

export interface AppShellProps {
  activeApp: ActiveAppMode;
  onNavigate: (mode: ActiveAppMode) => void;
  /** Chrome visible (CommandBar + module HUDs). `false` = cinema mode. Defaults to true in App. */
  showUI: boolean;
  onShowUIChange: (show: boolean) => void;
  onOpenAdmin?: () => void;
  children: React.ReactNode;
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
  const campaign = useCampaign();
  const [authOpen, setAuthOpen] = useState(() => hasAuthCallbackParams());
  const [campaignMgrOpen, setCampaignMgrOpen] = useState(false);
  const [campaignMgrTab, setCampaignMgrTab] = useState<CampaignManagerTab>('saves');
  const [codexOpen, setCodexOpen] = useState(false);
  const [codexTab, setCodexTab] = useState<CodexTab>('planets');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [supportSubject, setSupportSubject] = useState<string | undefined>();
  const [tour, setTour] = useState<HelpTour | null>(null);

  // Ordered global Escape handler:
  //   1. Close GraphicsSettingsModal if open
  //   2. Exit cinema mode if UI hidden
  //   3. Defer to open AuthModal / SupportDrawer / SpotlightTour / any other modal dialog
  //   4. Otherwise open GraphicsSettingsModal
  useEffect(() => {
    const isTyping = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
      if (settingsOpen) {
        e.preventDefault();
        setSettingsOpen(false);
        return;
      }
      if (!showUI) {
        e.preventDefault();
        onShowUIChange(true);
        return;
      }
      if (isTyping(e.target) || authOpen || campaignMgrOpen || codexOpen || supportOpen || tour) return;
      if (typeof document !== 'undefined' && document.querySelector('[role="dialog"][aria-modal="true"]')) {
        return;
      }
      e.preventDefault();
      setSettingsOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, showUI, onShowUIChange, authOpen, campaignMgrOpen, codexOpen, supportOpen, tour]);

  const changeWorkspace = useCallback(
    (ws: Workspace) => {
      if (ws.kind === 'local') campaign.switchToLocalSandbox();
      else void campaign.loadCampaign(ws.id);
    },
    [campaign]
  );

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
        else if (cmd.type === 'open-campaign-manager') {
          if (cmd.tab) setCampaignMgrTab(cmd.tab);
          setCampaignMgrOpen(true);
        } else if (cmd.type === 'open-codex') {
          if (cmd.tab) setCodexTab(resolveCodexTab(cmd.tab));
          setCodexOpen(true);
        } else if (cmd.type === 'open-support') {
          setSupportSubject(cmd.subject);
          setSupportOpen(true);
        }
      }),
    [startTour, onShowUIChange]
  );

  const syncStatus = campaignSyncToPillStatus(campaign.syncStatus);

  // Home floats the deck over the full-viewport Milky Way; modules keep it in flow so
  // their HUD zones (DESIGN_SYSTEM §7) never sit underneath it.
  const floatingDeck = showUI && activeApp === 'home';

  return (
    <div className="relative h-full w-full flex flex-col overflow-hidden bg-canvas">
      {showUI && (
        <AppCommandBar
          className={floatingDeck ? 'zk-night !absolute inset-x-0 top-0' : undefined}
          activeApp={activeApp}
          onNavigate={onNavigate}
          workspace={campaign.workspace}
          onWorkspaceChange={changeWorkspace}
          isAuthenticated={campaign.isAuthenticated}
          syncStatus={syncStatus}
          onSignIn={() => setAuthOpen(true)}
          onOpenSupport={() => {
            setSupportSubject(undefined);
            setSupportOpen((v) => !v);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onStartTour={startTour}
          onEnterCinema={() => onShowUIChange(false)}
          onOpenAdmin={onOpenAdmin}
        />
      )}

      <div className={floatingDeck ? 'zk-stage absolute inset-0 overflow-hidden' : 'zk-stage relative flex-1 min-h-0 overflow-hidden'}>
        {children}
        <SupportDrawer
          open={supportOpen}
          onOpenChange={setSupportOpen}
          activeApp={activeApp}
          workspaceId={campaign.workspace.id}
          isAuthenticated={campaign.isAuthenticated}
          onRequestSignIn={() => setAuthOpen(true)}
          initialSubject={supportSubject}
          offsetTop={floatingDeck ? 'calc(var(--zk-commandbar-h) + var(--zk-hud-inset))' : undefined}
        />
      </div>

      {!showUI && (
        <button
          type="button"
          onClick={() => onShowUIChange(true)}
          className="zk-night zk-hud-pill fixed top-3 right-3 z-50 !h-7 !pl-2.5 !pr-1.5 text-[10.5px] uppercase opacity-60 hover:opacity-100 hover:border-accent/45 hover:shadow-glow-solar focus-visible:opacity-100 transition-[opacity,box-shadow,border-color] cursor-pointer"
          title="Exit cinema mode (U)"
        >
          <Minimize2 className="size-3.5 text-accent" aria-hidden />
          Exit cinema
          <kbd className="px-1 rounded-xs border border-line text-[10px] leading-4 text-ink-3">U</kbd>
        </button>
      )}

      <FpsOverlayPill />
      <GraphicsSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <CampaignManagerHost
        open={campaignMgrOpen}
        onClose={() => setCampaignMgrOpen(false)}
        tab={campaignMgrTab}
        onTabChange={setCampaignMgrTab}
      />
      <CodexModalHost
        open={codexOpen}
        onClose={() => setCodexOpen(false)}
        tab={codexTab}
        onTabChange={setCodexTab}
      />
      <NewGameLauncherHost onNavigate={onNavigate} />
      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
      <SpotlightTour tour={tour} onClose={() => setTour(null)} />
      <ToastViewport />
    </div>
  );
}
