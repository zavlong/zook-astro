import { useCallback, useEffect, useState } from 'react';
import { apiClient, isApiError } from '../../core/api/client';
import { cellDesignerApi, type PlanetEnvSeed } from '../../core/api/cellDesignerApi';
import { useCampaign } from '../../core/campaign';
import { useSession } from '../../core/api/useSession';
import type { ActiveAppMode } from '../../types/astrophysics';
import {
  NewGameLauncherModal,
  type DiscoveredPlanetSummary,
  type NewGameLaunchRequest,
} from '../campaign';
import type { CodexRarity } from '../progression/types';
import { toast } from '../ui';
import { writeCellStageHandoff } from '../celldesigner/cellStageHandoff';
import { onShellCommand, shellCommands } from './shellEvents';

export interface NewGameLauncherHostProps {
  onNavigate: (mode: ActiveAppMode) => void;
}

interface RawCodexEntry {
  id?: string;
  entryKey?: string;
  originGalaxyId?: string;
  title?: string;
  subtitle?: string;
  rarity?: string;
  isFirstDiscoverer?: boolean;
  summary?: Record<string, unknown>;
  planetEnv?: Record<string, unknown>;
}

const VALID_RARITIES = new Set<CodexRarity>(['common', 'uncommon', 'rare', 'exotic', 'legendary']);

function asNumber(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function asRarity(v: unknown): CodexRarity {
  const s = typeof v === 'string' ? v.toLowerCase() : '';
  return VALID_RARITIES.has(s as CodexRarity) ? (s as CodexRarity) : 'common';
}

function mapCodexPlanet(entry: RawCodexEntry): DiscoveredPlanetSummary & {
  originGalaxyId?: string;
  entryKey?: string;
} {
  const envSrc = (entry.planetEnv ?? entry.summary?.planetEnv ?? entry.summary ?? {}) as Record<
    string,
    unknown
  >;
  const solvent = typeof envSrc.solvent === 'string' && envSrc.solvent ? envSrc.solvent : 'water';
  const radiation = asNumber(envSrc.radiationFlux ?? envSrc.radiation, 1.0);

  return {
    id: entry.id ?? entry.entryKey ?? `${Math.random()}`,
    entryKey: entry.entryKey,
    originGalaxyId: entry.originGalaxyId,
    name: entry.title ?? 'Surveyed World',
    systemName: typeof entry.subtitle === 'string' ? entry.subtitle : undefined,
    rarity: asRarity(entry.rarity),
    isFirstDiscoverer: Boolean(entry.isFirstDiscoverer),
    env: {
      solvent,
      surfaceTempK: asNumber(envSrc.surfaceTempK ?? envSrc.temperatureK, solvent === 'ammonia' ? 215 : 288),
      pressureAtm: asNumber(envSrc.pressureAtm ?? envSrc.pressureBar, 1.0),
      gravityG: asNumber(envSrc.gravityG, 1.0),
      radiationFlux: radiation,
    },
  };
}

function randomSeed(): number {
  return Math.floor(100000 + Math.random() * 899999);
}

/**
 * Shell container hosting `NewGameLauncherModal`.
 * Listens for the `open-new-game` shell command and coordinates Observatory,
 * Space Stage (Solo / Multiplayer Lobby), and Cell Stage planet-seeded launches.
 */
export function NewGameLauncherHost({ onNavigate }: NewGameLauncherHostProps) {
  const campaign = useCampaign();
  const { isAuthenticated } = useSession();

  const [open, setOpen] = useState(false);
  const [planets, setPlanets] = useState<
    Array<DiscoveredPlanetSummary & { originGalaxyId?: string; entryKey?: string }>
  >([]);
  const [isLoadingPlanets, setIsLoadingPlanets] = useState(false);
  const [isLaunching, setIsLaunching] = useState(false);
  const [launchingPlanetId, setLaunchingPlanetId] = useState<string | null>(null);

  useEffect(
    () =>
      onShellCommand((cmd) => {
        if (cmd.type === 'open-new-game') setOpen(true);
      }),
    []
  );

  useEffect(() => {
    if (!open || !isAuthenticated) {
      if (!isAuthenticated) setPlanets([]);
      return;
    }
    let cancelled = false;
    setIsLoadingPlanets(true);
    apiClient
      .get<{ entries?: RawCodexEntry[] }>('/progression/codex', {
        query: { entryType: 'planet' },
        ignoreUnauthorized: true,
      })
      .then((res) => {
        if (cancelled) return;
        const rows = Array.isArray(res?.entries) ? res.entries : [];
        setPlanets(rows.map(mapCodexPlanet));
      })
      .catch(() => {
        if (!cancelled) setPlanets([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingPlanets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, isAuthenticated]);

  const handleBrowseGalaxy = useCallback(() => {
    setOpen(false);
    onNavigate('galaxy-gen');
  }, [onNavigate]);

  const handleLaunch = useCallback(
    async (req: NewGameLaunchRequest) => {
      if (req.mode === 'cell') {
        const selected = planets.find((p) => p.id === req.planetId);
        if (!selected) {
          toast({ tone: 'warn', title: 'Select a planet to seed your Cell Stage' });
          return;
        }
        const planetEnv: PlanetEnvSeed = {
          solvent: selected.env.solvent,
          surfaceTempK: selected.env.surfaceTempK,
          pressureAtm: selected.env.pressureAtm,
          gravityG: selected.env.gravityG,
          radiation: selected.env.radiationFlux,
          radiationFlux: selected.env.radiationFlux,
        };
        setLaunchingPlanetId(selected.id);
        try {
          if (isAuthenticated) {
            const save = await cellDesignerApi.createCellStageSave({
              name: req.name || `${selected.name} Lineage`,
              originGalaxyId: selected.originGalaxyId,
              originPlanetKey: selected.entryKey ?? selected.id,
              planetEnv,
              generation: 1,
              fitnessScore: 0,
              evolutionState: {},
              isPublic: false,
            });
            writeCellStageHandoff({
              saveId: save.id,
              name: save.name,
              originGalaxyId: save.originGalaxyId,
              originPlanetKey: save.originPlanetKey,
              planetEnv: save.planetEnv,
            });
            toast({ tone: 'ok', title: `Seeded Cell Stage from ${selected.name}` });
          } else {
            writeCellStageHandoff({
              saveId: null,
              name: req.name || `${selected.name} Lineage`,
              originPlanetKey: selected.id,
              planetEnv,
            });
          }
          setOpen(false);
          onNavigate('cell-designer');
        } catch (err) {
          toast({
            tone: 'danger',
            title: 'Could not launch Cell Stage',
            description: isApiError(err) ? err.message : undefined,
          });
        } finally {
          setLaunchingPlanetId(null);
        }
        return;
      }

      if (!isAuthenticated) {
        campaign.switchToLocalSandbox();
        setOpen(false);
        onNavigate('galaxy-gen');
        toast({
          tone: 'neutral',
          title:
            req.mode === 'observatory'
              ? 'Opened local Observatory sandbox'
              : 'Opened local Space Stage sandbox',
          description: 'Sign in to save campaigns to the cloud.',
        });
        return;
      }

      setIsLaunching(true);
      try {
        const isMulti = req.mode === 'space' && req.multiplayer;
        const gal = await campaign.createCampaign({
          name: req.name,
          seed: randomSeed(),
          mode: 'sectors',
          campaignStage: req.mode,
          isMultiplayer: isMulti,
          visibility: isMulti ? 'lobby' : 'private',
          maxPlayers: isMulti ? 8 : 1,
          turnConfig: {
            mode: 'manual',
            intervalSeconds: 0,
            autoAdvanceAllReady: false,
          },
          ruleset: {
            fogOfWar: req.mode === 'observatory' ? false : isMulti,
          },
        });
        if (req.mode === 'observatory') {
          toast({ tone: 'ok', title: `Observatory "${gal.name}" ready` });
        } else if (isMulti) {
          toast({
            tone: 'ok',
            title: `Lobby "${gal.name}" created`,
            description: gal.inviteCode ? `Invite code: ${gal.inviteCode}` : undefined,
          });
        }
        setOpen(false);
        onNavigate('galaxy-gen');
      } catch (err) {
        toast({
          tone: 'danger',
          title: 'Could not create campaign',
          description: isApiError(err) ? err.message : undefined,
        });
      } finally {
        setIsLaunching(false);
      }
    },
    [campaign, isAuthenticated, onNavigate, planets]
  );

  return (
    <NewGameLauncherModal
      open={open}
      onClose={() => setOpen(false)}
      onLaunch={(req) => void handleLaunch(req)}
      onBrowseGalaxy={handleBrowseGalaxy}
      discoveredPlanets={planets}
      isLoadingPlanets={isLoadingPlanets}
      isLaunching={isLaunching}
      launchingPlanetId={launchingPlanetId}
      isAuthenticated={isAuthenticated}
      onRequestSignIn={() => {
        setOpen(false);
        shellCommands.openAuth();
      }}
    />
  );
}
