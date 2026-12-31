import { useEffect, useRef, useState } from 'react';
import { BookOpen, Map as MapIcon, Play, User, Users } from 'lucide-react';
import { Button, Dialog, TextField } from '../ui';
import { OptionCard, SectionHeader, SegmentedChoice } from './CampaignControls';
import { CAMPAIGN_STAGE_META, CAMPAIGN_STAGE_ORDER } from './CampaignStageBadge';
import { DiscoveredPlanetPicker } from './DiscoveredPlanetPicker';
import type { CampaignStage, DiscoveredPlanetSummary, NewGameLaunchRequest } from './types';

export type CellPlanetSource = 'codex' | 'galaxy';

export interface NewGameLauncherModalProps {
  open: boolean;
  onClose: () => void;
  /** Observatory / Space Stage launch, or Cell Stage launch from a Codex planet. */
  onLaunch: (request: NewGameLaunchRequest) => void;
  /** Cell Stage → hand off to the galaxy map to pick any planet. */
  onBrowseGalaxy: () => void;
  discoveredPlanets: DiscoveredPlanetSummary[];
  isLoadingPlanets?: boolean;
  isLaunching?: boolean;
  /** Planet id whose Cell Stage launch is in flight. */
  launchingPlanetId?: string | null;
  /** Multiplayer requires a signed-in account. */
  isAuthenticated?: boolean;
  onRequestSignIn?: () => void;
  defaultMode?: CampaignStage;
}

const DEFAULT_NAMES: Record<CampaignStage, string> = {
  observatory: 'Deep Field Survey',
  space: 'New Empire',
  cell: 'Primordial Lineage',
};

const MODE_HINTS: Record<CampaignStage, string[]> = {
  observatory: ['Scan & chart', 'Codex XP', 'No turns'],
  space: ['6 resources', 'Stardate turns', 'Solo / Lobby'],
  cell: ['Real solvent', 'Temp · Pressure', 'Radiation'],
};

/** Unified New Game launcher: Observatory · Space Stage · Cell Stage. */
export function NewGameLauncherModal({
  open,
  onClose,
  onLaunch,
  onBrowseGalaxy,
  discoveredPlanets,
  isLoadingPlanets = false,
  isLaunching = false,
  launchingPlanetId = null,
  isAuthenticated = false,
  onRequestSignIn,
  defaultMode = 'space',
}: NewGameLauncherModalProps) {
  const [mode, setMode] = useState<CampaignStage>(defaultMode);
  const [name, setName] = useState(DEFAULT_NAMES[defaultMode]);
  const [nameTouched, setNameTouched] = useState(false);
  const [multiplayer, setMultiplayer] = useState(false);
  const [source, setSource] = useState<CellPlanetSource>('codex');

  useEffect(() => {
    if (!nameTouched) setName(DEFAULT_NAMES[mode]);
  }, [mode, nameTouched]);

  useEffect(() => {
    if (!isAuthenticated) setMultiplayer(false);
  }, [isAuthenticated]);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (open && !wasOpenRef.current && !name.trim()) {
      setName(DEFAULT_NAMES[mode]);
      setNameTouched(false);
    }
    wasOpenRef.current = open;
  }, [open, mode, name]);

  const trimmed = name.trim();
  const isCell = mode === 'cell';

  const launch = () => onLaunch({ mode, name: trimmed || DEFAULT_NAMES[mode], multiplayer: mode === 'space' && multiplayer });

  const footer = isCell ? (
    source === 'galaxy' ? (
      <Button variant="primary" icon={<MapIcon />} onClick={onBrowseGalaxy}>
        Browse Galaxy
      </Button>
    ) : (
      <p className="mr-auto text-xs text-ink-3">Pick a discovered planet above to seed your Cell Stage.</p>
    )
  ) : (
    <Button variant="primary" icon={<Play />} loading={isLaunching} onClick={launch}>
      {mode === 'observatory' ? 'Launch Observatory' : multiplayer ? 'Create Lobby' : 'Launch Campaign'}
    </Button>
  );

  return (
    <Dialog
      open={open}
      onClose={onClose}
      width={860}
      title={<span className="uppercase tracking-[0.04em]">New Game</span>}
      description="Choose how you want to experience the galaxy."
      footer={footer}
    >
      <fieldset>
        <legend className="sr-only">Game mode</legend>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          {CAMPAIGN_STAGE_ORDER.map((stage) => {
            const meta = CAMPAIGN_STAGE_META[stage];
            return (
              <OptionCard
                key={stage}
                name="new-game-mode"
                value={stage}
                checked={mode === stage}
                onSelect={() => setMode(stage)}
                icon={<meta.Icon />}
                title={
                  <span className="flex flex-col">
                    <span className="uppercase tracking-[0.06em]">{meta.label}</span>
                    <span className="zk-label !text-[9.5px] mt-0.5">{meta.tagline}</span>
                  </span>
                }
                description={meta.description}
                meta={
                  <span className="flex flex-wrap gap-1">
                    {MODE_HINTS[stage].map((h) => (
                      <span
                        key={h}
                        className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-3 border border-line rounded-xs px-1.5 h-[18px] inline-flex items-center"
                      >
                        {h}
                      </span>
                    ))}
                  </span>
                }
                className="h-full"
              />
            );
          })}
        </div>
      </fieldset>

      <div className="mt-5 border-t border-line pt-4">
        {isCell ? (
          <div className="flex flex-col gap-3">
            <SectionHeader
              label="Seed world"
              action={
                <SegmentedChoice<CellPlanetSource>
                  name="cell-planet-source"
                  aria-label="Planet source"
                  value={source}
                  onChange={setSource}
                  options={[
                    { value: 'codex', label: 'Discovered Planets Codex', icon: <BookOpen /> },
                    { value: 'galaxy', label: 'Browse Galaxy', icon: <MapIcon /> },
                  ]}
                />
              }
            />
            {source === 'codex' ? (
              <DiscoveredPlanetPicker
                planets={discoveredPlanets}
                isLoading={isLoadingPlanets}
                launchingId={launchingPlanetId}
                onBrowseGalaxy={() => setSource('galaxy')}
                onLaunch={(planetId) =>
                  onLaunch({ mode: 'cell', name: trimmed || DEFAULT_NAMES.cell, multiplayer: false, planetId })
                }
              />
            ) : (
              <div className="flex items-center gap-4 rounded-md border border-line bg-fill-1 px-4 py-4">
                <span
                  aria-hidden
                  className="size-10 shrink-0 grid place-items-center rounded-md border border-line text-signal [&_svg]:size-4"
                >
                  <MapIcon />
                </span>
                <p className="flex-1 text-xs leading-relaxed text-ink-2">
                  Fly through the galaxy, open any star system and choose a planet. Its solvent, surface temperature,
                  pressure, gravity and stellar radiation seed the cell editor automatically.
                </p>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] items-end gap-4">
            <TextField
              label="Campaign name"
              value={name}
              maxLength={80}
              onChange={(e) => {
                setNameTouched(true);
                setName(e.target.value);
              }}
            />
            {mode === 'space' && (
              <div className="flex flex-col gap-1.5">
                <span className="zk-label">Players</span>
                <SegmentedChoice<'solo' | 'multi'>
                  name="new-game-players"
                  aria-label="Players"
                  value={multiplayer ? 'multi' : 'solo'}
                  onChange={(v) => setMultiplayer(v === 'multi')}
                  options={[
                    { value: 'solo', label: 'Solo', icon: <User /> },
                    { value: 'multi', label: 'Multiplayer', icon: <Users />, disabled: !isAuthenticated },
                  ]}
                />
              </div>
            )}
            {mode === 'space' && !isAuthenticated && (
              <p className="sm:col-span-2 text-[11px] text-ink-3 flex items-center gap-1.5">
                {onRequestSignIn ? (
                  <button
                    type="button"
                    onClick={onRequestSignIn}
                    className="text-signal underline underline-offset-2 hover:text-ink cursor-pointer"
                  >
                    Sign in
                  </button>
                ) : (
                  <span>Sign in</span>
                )}
                <span>to host a multiplayer lobby.</span>
              </p>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
