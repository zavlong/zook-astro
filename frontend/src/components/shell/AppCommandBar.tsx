import React from 'react';
import { Orbit, Waypoints, Dna, LifeBuoy, Maximize2, LayoutGrid, Compass } from 'lucide-react';
import {
  CommandBar,
  CommandBarDivider,
  CommandBarLabel,
  BreadcrumbTrail,
  Button,
  HelpPopover,
  Popover,
  PopoverItem,
  SyncStatusPill,
  type BreadcrumbItem,
  type SyncStatus,
} from '../ui';
import type { ActiveAppMode } from '../../types/astrophysics';
import { getHelpTopic } from '../../core/help';
import { PIPELINE_STAGES, SANDBOXES, pipelineIndexOf } from './navigation';
import { LobbySwitcher, type Workspace } from './LobbySwitcher';
import { AppearanceToggle } from './AppearanceToggle';
import { AccountMenu } from './AccountMenu';

const SANDBOX_ICON: Partial<Record<ActiveAppMode, React.ReactNode>> = {
  'sector-3d': <Orbit />,
  'astro-architect': <Waypoints />,
  'cell-designer': <Dna />,
};

export interface AppCommandBarProps {
  activeApp: ActiveAppMode;
  onNavigate: (mode: ActiveAppMode) => void;
  workspace: Workspace;
  onWorkspaceChange: (ws: Workspace) => void;
  isAuthenticated: boolean;
  syncStatus: SyncStatus;
  onSignIn: () => void;
  onOpenSupport: () => void;
  onStartTour: (tourId: string) => void;
  onEnterCinema: () => void;
  onOpenAdmin?: () => void;
}

export function BrandMark({ onClick }: { onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Zook Astro home"
      className="h-7 pl-1 pr-2 -ml-1 inline-flex items-center gap-2 rounded-sm hover:bg-surface-3 cursor-pointer"
    >
      <svg viewBox="0 0 20 20" className="size-[18px] text-ink" aria-hidden>
        <circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <circle cx="10" cy="10" r="1.6" fill="var(--zk-accent)" />
        <path d="M10 0.5v4M10 15.5v4M0.5 10h4M15.5 10h4" stroke="currentColor" strokeWidth="1.2" />
      </svg>
      <span className="text-[13px] font-semibold tracking-[-0.01em] text-ink">
        Zook<span className="text-ink-3 font-medium"> Astro</span>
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
  onStartTour,
  onEnterCinema,
  onOpenAdmin,
}: AppCommandBarProps) {
  const current = pipelineIndexOf(activeApp);
  const topic = getHelpTopic(activeApp);

  const crumbs: BreadcrumbItem[] = PIPELINE_STAGES.map((s, i) => ({
    id: s.mode,
    index: s.index,
    label: s.label,
    status: current === -1 ? 'upcoming' : i < current ? 'complete' : i === current ? 'current' : 'upcoming',
    onSelect: () => onNavigate(s.mode),
    title: `Stage ${s.index} · ${s.label} (${s.scale})`,
  }));

  return (
    <CommandBar
      leading={<BrandMark onClick={() => onNavigate('home')} />}
      nav={
        <>
          <CommandBarDivider />
          <div data-tour="pipeline" className="min-w-0">
            <BreadcrumbTrail aria-label="Universe pipeline" items={crumbs} />
          </div>
          <CommandBarDivider />
          <div data-tour="sandboxes" className="flex items-center gap-1">
            <CommandBarLabel className="hidden xl:inline mr-1">Sandboxes</CommandBarLabel>
            <div className="hidden xl:flex items-center gap-0.5">
              {SANDBOXES.map((s) => (
                <Button
                  key={s.mode}
                  variant="ghost"
                  size="sm"
                  icon={SANDBOX_ICON[s.mode]}
                  aria-pressed={activeApp === s.mode}
                  onClick={() => onNavigate(s.mode)}
                  title={s.label}
                >
                  {s.short}
                </Button>
              ))}
            </div>
            <Popover
              label="Sandboxes"
              align="start"
              width={240}
              className="xl:hidden"
              trigger={({ toggle, open, triggerProps }) => (
                <Button variant="ghost" size="sm" icon={<LayoutGrid />} aria-pressed={open} onClick={toggle} {...triggerProps}>
                  Sandboxes
                </Button>
              )}
            >
              {(close) => (
                <div className="py-1.5">
                  {SANDBOXES.map((s) => (
                    <PopoverItem
                      key={s.mode}
                      icon={SANDBOX_ICON[s.mode]}
                      active={activeApp === s.mode}
                      onClick={() => {
                        close();
                        onNavigate(s.mode);
                      }}
                    >
                      {s.label}
                    </PopoverItem>
                  ))}
                </div>
              )}
            </Popover>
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
          <div data-tour="cinema">
            <Button variant="ghost" size="sm" iconOnly icon={<Maximize2 />} onClick={onEnterCinema} aria-label="Cinema mode (U)" title="Cinema mode · U" />
          </div>
          <AccountMenu onSignIn={onSignIn} onOpenAdmin={onOpenAdmin} />
        </>
      }
    />
  );
}
