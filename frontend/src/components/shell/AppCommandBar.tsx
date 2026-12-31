import React from 'react';
import { BookOpen, Dna, LifeBuoy, Maximize2, Compass, Settings } from 'lucide-react';
import {
  CommandBar,
  CommandBarDivider,
  BreadcrumbTrail,
  Button,
  HelpPopover,
  SyncStatusPill,
  type BreadcrumbItem,
  type SyncStatus,
} from '../ui';
import type { ActiveAppMode } from '../../types/astrophysics';
import { getHelpTopic } from '../../core/help';
import { PIPELINE_STAGES, pipelineIndexOf } from './navigation';
import { LobbySwitcher, type Workspace } from './LobbySwitcher';
import { AppearanceToggle } from './AppearanceToggle';
import { AccountMenu } from './AccountMenu';
import { shellCommands } from './shellEvents';

export interface AppCommandBarProps {
  activeApp: ActiveAppMode;
  onNavigate: (mode: ActiveAppMode) => void;
  workspace: Workspace;
  onWorkspaceChange: (ws: Workspace) => void;
  isAuthenticated: boolean;
  syncStatus: SyncStatus;
  onSignIn: () => void;
  onOpenSupport: () => void;
  onOpenSettings: () => void;
  onStartTour: (tourId: string) => void;
  onEnterCinema: () => void;
  onOpenAdmin?: () => void;
  className?: string;
}

export function BrandMark({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Zook Astro home"
      className="group h-9 pl-1 pr-2.5 -ml-1 inline-flex items-center gap-2.5 rounded-sm border border-transparent hover:bg-fill-2 hover:border-rim transition-colors cursor-pointer"
    >
      <svg viewBox="0 0 24 24" className="size-[22px] text-ink overflow-visible" aria-hidden>
        <circle cx="12" cy="12" r="8" fill="none" stroke="var(--zk-signal)" strokeOpacity="0.55" strokeWidth="1" />
        <ellipse
          cx="12"
          cy="12"
          rx="11"
          ry="4.2"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.8"
          strokeWidth="1"
          transform="rotate(-24 12 12)"
        />
        <path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3" stroke="currentColor" strokeOpacity="0.6" strokeWidth="1" />
        <circle cx="12" cy="12" r="2.4" fill="var(--zk-accent)" style={{ filter: 'drop-shadow(0 0 4px var(--zk-accent))' }} />
      </svg>
      <span className="flex flex-col items-start leading-none">
        <span className="font-display text-[13px] font-bold uppercase tracking-[0.2em] text-ink">
          Zook<span className="text-accent">·</span>Astro
        </span>
        <span className="zk-num mt-1 text-[8.5px] uppercase tracking-[0.24em] text-ink-3 group-hover:text-signal transition-colors">
          Universe Sim
        </span>
      </span>
    </button>
  );
}

/** Application composition of the CommandBar primitive. */
export function AppCommandBar({
  activeApp,
  onNavigate,
  workspace,
  onWorkspaceChange,
  isAuthenticated,
  syncStatus,
  onSignIn,
  onOpenSupport,
  onOpenSettings,
  onStartTour,
  onEnterCinema,
  onOpenAdmin,
  className,
}: AppCommandBarProps) {
  const current = pipelineIndexOf(activeApp);
  const topic = getHelpTopic(activeApp);

  const crumbs: BreadcrumbItem[] = PIPELINE_STAGES.map((s, i) => ({
    id: s.mode,
    index: s.index,
    label: s.label,
    meta: s.scale,
    status: current === -1 ? 'upcoming' : i < current ? 'complete' : i === current ? 'current' : 'upcoming',
    onSelect: () => onNavigate(s.mode),
    title: `Stage ${s.index} · ${s.label} (${s.scale})`,
  }));

  return (
    <CommandBar
      className={className}
      leading={<BrandMark onClick={() => onNavigate('home')} />}
      nav={
        <>
          <CommandBarDivider />
          <div data-tour="pipeline" className="min-w-0 h-full">
            <BreadcrumbTrail aria-label="Universe pipeline" items={crumbs} />
          </div>
          <CommandBarDivider />
          <div data-tour="sandboxes" className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              icon={<Dna />}
              aria-pressed={activeApp === 'cell-designer'}
              onClick={() => onNavigate('cell-designer')}
              title="Cell Designer"
            >
              Cell
            </Button>
          </div>
        </>
      }
      trailing={
        <>
          <div data-tour="workspace">
            <LobbySwitcher
              workspace={workspace}
              onChange={onWorkspaceChange}
              isAuthenticated={isAuthenticated}
              onRequestSignIn={onSignIn}
            />
          </div>
          <div data-tour="sync" className="ml-1">
            <SyncStatusPill status={syncStatus} compact={false} className="max-2xl:[&>span:last-child]:sr-only" />
          </div>
          <Button
            variant="ghost"
            size="sm"
            iconOnly
            icon={<BookOpen />}
            onClick={() => shellCommands.openCodex()}
            aria-label="Explorer Codex & Profile"
            title="Explorer Codex & Profile"
            className="ml-0.5"
          />
          <CommandBarDivider className="mx-1.5" />
          <div data-tour="help" className="flex items-center gap-0.5">
            <Button variant="ghost" size="sm" icon={<LifeBuoy />} onClick={onOpenSupport} aria-label="Need help? Contact support">
              <span className="hidden 2xl:inline">Need help?</span>
            </Button>
            <HelpPopover
              title={topic.title}
              actions={(close) => (
                <>
                  <Button
                    size="sm"
                    variant="primary"
                    icon={<Compass />}
                    onClick={() => {
                      close();
                      onStartTour(topic.tourId ?? 'shell');
                    }}
                  >
                    Start walkthrough
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      close();
                      onOpenSupport();
                    }}
                  >
                    Contact support
                  </Button>
                </>
              )}
            >
              <p>{topic.summary}</p>
              {topic.shortcuts.length > 0 && (
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5">
                  {topic.shortcuts.map((s) => (
                    <React.Fragment key={s.label}>
                      <dt className="flex gap-1">
                        {s.keys.map((k) => (
                          <kbd key={k} className="px-1 rounded-xs border border-line-strong text-[10px] leading-4 text-ink">
                            {k}
                          </kbd>
                        ))}
                      </dt>
                      <dd className="text-ink-2">{s.label}</dd>
                    </React.Fragment>
                  ))}
                </dl>
              )}
            </HelpPopover>
          </div>
          <AppearanceToggle />
          <div data-tour="settings">
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              icon={<Settings />}
              onClick={onOpenSettings}
              aria-label="Graphics settings (Esc)"
              title="Graphics & Display Settings · Esc"
            />
          </div>
          <div data-tour="cinema">
            <Button variant="ghost" size="sm" iconOnly icon={<Maximize2 />} onClick={onEnterCinema} aria-label="Cinema mode (U)" title="Cinema mode · U" />
          </div>
          <AccountMenu onSignIn={onSignIn} onOpenAdmin={onOpenAdmin} />
        </>
      }
    />
  );
}
