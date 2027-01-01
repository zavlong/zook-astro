/**
 * Zook Astro: Early Space Age — SimCity Mode Phase 1 HUD Overlay
 *
 * Modular HUD extracted from `DirectTerrainEditView.tsx` to keep both files clean
 * and under ~500 lines:
 *   - Compact top bar: Exit to Planet (Esc), tile name, live empire stockpiles,
 *     date + Play/Pause / `+1d` / `Turn` buttons, Overview/Walk, Edit ON/OFF.
 *   - Left sidebar:
 *     1. Area-Measured **District Areas (km²)** (NOT discrete rural pins!)
 *     2. Discrete **Buildings / Hubs** (Built / Constructing Xd / Draft)
 *     3. **Roads** (Drawn road polylines with status & refund delete)
 *   - Floating Blueprint Commit/Clear bar (when `draftCount > 0`)
 */

import {
  ArrowLeft,
  CalendarPlus,
  Check,
  Eye,
  FastForward,
  Heart,
  Pause,
  Pencil,
  Play,
  Route,
  Save,
  Trash2,
  Undo2,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { formatPopDeltaTooltip } from '../sim/colonyDemographics';
import { DISTRICTS } from '../sim/catalog';
import { canAfford } from '../sim/economyTick';
import {
  getAvailableResourcesForTile,
  getOrBuildPlanetLogisticsNetwork,
  SPACEPORT_TIER_SPECS,
} from '../sim/localLogistics';
import { dirToLatLonDeg } from '../sim/planetFieldSampler';
import {
  computeDraftBlueprintTotalCost,
  computeTileAreaDistrictRollup,
  isAreaMeasuredPinKind,
} from '../sim/simCityEngine';
import type { TileGrowthProfile, TileSpatialConnectivity } from '../sim/simCitySpatial';
import { SURFACE_PIN_CATALOG } from '../sim/surfacePins';
import { formatSimDateWithDay } from '../sim/tickEngine';
import { computeTileOverview } from '../sim/tileOverview';
import { habitabilityToHex } from '../sim/tileTerrainData';
import type { DistrictType, GameState, SurfacePin, SurfaceRoadKind, VoronoiCell, WorldBody } from '../sim/types';
import { ResourceCostStrip, ResourceFlowStrip, ResourceIcon } from './ResourceIcons';

const ROAD_LABELS: Record<SurfaceRoadKind, string> = {
  dirt: 'Dirt Road',
  narrow: 'Narrow Road',
  highway: 'Highway',
  arterial: 'Arterial',
  bridge: 'Bridge',
  corridor: 'Pressurized Tube',
};

export interface SimCityTopBarProps {
  state: GameState;
  body: WorldBody;
  cell: VoronoiCell;
  simTimeMonths: number;
  isPlaying: boolean;
  cameraMode: 'overview' | 'first-person';
  editMode: boolean;
  isOwner: boolean;
  ownerLabel?: string;
  canUndo: boolean;
  onExit: () => void;
  onUndo: () => void;
  onTogglePlay: () => void;
  onStepDay: () => void;
  onCommitTurn: () => void;
  onSetCameraMode: (mode: 'overview' | 'first-person') => void;
  onSetEditMode: (next: boolean) => void;
  onOpenSaveLoad?: () => void;
  showTileBorders?: boolean;
  onToggleTileBorders?: () => void;
}

export function SimCityTopBar({
  state,
  body,
  cell,
  simTimeMonths,
  isPlaying,
  cameraMode,
  editMode,
  isOwner,
  ownerLabel,
  canUndo,
  onExit,
  onUndo,
  onTogglePlay,
  onStepDay,
  onCommitTurn,
  onSetCameraMode,
  onSetEditMode,
  onOpenSaveLoad,
  showTileBorders = true,
  onToggleTileBorders,
}: SimCityTopBarProps) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const rollup = computeTileAreaDistrictRollup(cell, body);
  const dateLabel = formatSimDateWithDay(state.startYear, simTimeMonths).label;
  const logisticsComp = isOwner
    ? getOrBuildPlanetLogisticsNetwork(body, player.id, state).cellToComp.get(cell.id)
    : undefined;
  const localStock = logisticsComp?.totalStockpile ?? cell.localStockpile ?? player.resources;
  const padBadge = logisticsComp
    ? logisticsComp.spaceportTier > 0
      ? SPACEPORT_TIER_SPECS[logisticsComp.spaceportTier].shortLabel
      : logisticsComp.cellIds.length > 1
        ? `Road Net (${logisticsComp.cellIds.length})`
        : 'Isolated'
    : null;

  return (
    <div
      data-terrain-hud
      className="fixed top-3 inset-x-3 z-[55] flex items-center justify-between gap-2 pointer-events-none"
    >
      <div className="pointer-events-auto zk-glass flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-rim bg-[rgb(6_10_18/0.88)] backdrop-blur-md">
        <Button size="xs" variant="secondary" icon={<ArrowLeft className="size-3.5" />} onClick={onExit}>
          {editMode ? 'Exit to Planet' : 'Exit to Planet (Esc)'}
        </Button>
        <div className="w-px h-4 bg-line" />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-display text-[13px] font-semibold text-ink leading-tight truncate">
              {cell.name}
            </span>
            {!isOwner ? (
              <span className="px-1.5 py-0.5 rounded-xs border border-warn/50 bg-warn/15 font-mono text-[8px] uppercase text-warn shrink-0">
                Read-Only{ownerLabel ? ` · ${ownerLabel}` : ''}
              </span>
            ) : editMode ? (
              <span className="px-1.5 py-0.5 rounded-xs border border-accent/60 bg-accent/20 font-mono text-[8px] uppercase text-accent shrink-0">
                Build
              </span>
            ) : (
              <span className="px-1.5 py-0.5 rounded-xs border border-signal/50 bg-signal/15 font-mono text-[8px] uppercase text-signal shrink-0">
                View
              </span>
            )}
          </div>
          <div className="font-mono text-[8.5px] text-ink-3 uppercase">
            {body.name} · {rollup.completedHubCount}/{cell.maxDistricts ?? 3} Hubs · {rollup.totalDistrictAreaKm2.toFixed(1)} km²
          </div>
        </div>
      </div>

      {/* Compact Local Stockpiles & SimClock Strip */}
      <div className="pointer-events-auto zk-glass hidden md:flex items-center gap-1.5 px-2 py-1 rounded-md border border-rim bg-[rgb(6_10_18/0.88)] backdrop-blur-md font-mono text-[9.5px] shrink min-w-0">
        {padBadge && (
          <span
            className="px-1.5 py-0.5 rounded-xs border border-signal/45 bg-signal/12 text-signal text-[8px] uppercase whitespace-nowrap shrink-0"
            title="Local ground distribution & launch pad tier"
          >
            {padBadge}
          </span>
        )}
        {(['money', 'alloys', 'polymers', 'electronics', 'energy'] as const).map((res) => (
          <span
            key={res}
            className={
              res === 'polymers' || res === 'electronics'
                ? 'hidden xl:inline-flex items-center gap-1 text-ink-2 whitespace-nowrap shrink-0'
                : 'inline-flex items-center gap-1 text-ink-2 whitespace-nowrap shrink-0'
            }
            title={res === 'money' ? 'Empire treasury' : 'Local connected depot stockpile'}
          >
            <ResourceIcon resource={res} size={11} />
            <span className="zk-num text-ink">
              {Math.floor(res === 'money' ? player.resources.money : localStock[res])}
            </span>
          </span>
        ))}
        <div className="w-px h-4 bg-line mx-0.5 shrink-0" />
        <span className="text-ink-2 text-[9px] whitespace-nowrap shrink-0">{dateLabel}</span>
        {state.tickMode === 'rtwp' && (
          <Button
            size="xs"
            variant={isPlaying ? 'accent' : 'ghost'}
            icon={isPlaying ? <Pause className="size-3" /> : <Play className="size-3" />}
            onClick={onTogglePlay}
          >
            {isPlaying ? 'Pause' : 'Play'}
          </Button>
        )}
        <Button size="xs" variant="ghost" icon={<CalendarPlus className="size-3" />} onClick={onStepDay}>
          +1d
        </Button>
        <Button size="xs" variant="secondary" icon={<FastForward className="size-3" />} onClick={onCommitTurn}>
          Turn
        </Button>
      </div>

      <div className="pointer-events-auto zk-glass flex items-center gap-1 p-1 rounded-md border border-rim bg-[rgb(6_10_18/0.88)] backdrop-blur-md">
        {isOwner && editMode && canUndo && (
          <Button
            size="xs"
            variant="ghost"
            icon={<Undo2 className="size-3" />}
            title="Undo last SimCity action (Ctrl+Z)"
            onClick={onUndo}
          >
            Undo
          </Button>
        )}
        <Button
          size="xs"
          variant={cameraMode === 'overview' ? 'accent' : 'ghost'}
          icon={<Eye className="size-3" />}
          onClick={() => onSetCameraMode('overview')}
        >
          Overview
        </Button>
        <Button
          size="xs"
          variant={cameraMode === 'first-person' ? 'accent' : 'ghost'}
          onClick={() => onSetCameraMode('first-person')}
        >
          Walk
        </Button>
        {onToggleTileBorders && (
          <Button
            size="xs"
            variant={showTileBorders ? 'accent' : 'ghost'}
            data-toggle-borders-btn
            title="Show or hide Voronoi tile boundaries on the surface"
            onClick={onToggleTileBorders}
          >
            Borders
          </Button>
        )}
        {onOpenSaveLoad && (
          <Button
            size="xs"
            variant="ghost"
            data-save-game-btn
            icon={<Save className="size-3" />}
            title="Save / Load Game (Ctrl+S to Quick Save)"
            onClick={onOpenSaveLoad}
          >
            Save
          </Button>
        )}
        {isOwner && (
          <>
            <div className="w-px h-4 bg-line mx-0.5" />
            <div className="inline-flex items-center p-0.5 rounded-xs border border-line bg-fill-1">
              <Button
                size="xs"
                variant={!editMode ? 'secondary' : 'ghost'}
                onClick={() => onSetEditMode(false)}
                title="View Mode (Esc)"
              >
                View
              </Button>
              <Button
                size="xs"
                variant={editMode ? 'primary' : 'ghost'}
                icon={<Pencil className="size-3" />}
                onClick={() => onSetEditMode(true)}
                title="Build Mode (B)"
              >
                Build
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export interface SimCitySidebarProps {
  state: GameState;
  body: WorldBody;
  cell: VoronoiCell;
  pregenPins?: readonly SurfacePin[];
  growthProfile?: TileGrowthProfile;
  connectivity?: TileSpatialConnectivity;
  canEdit: boolean;
  selectedPinId?: string | null;
  onSelectPin?: (pinId: string) => void;
  onFocusDir: (dir: [number, number, number], distM: number) => void;
  onBulldozePin: (pinId: string) => void;
  onBulldozeRoad: (roadId: string) => void;
  onBulldozeUtility: (utilityId: string) => void;
}

export function SimCitySidebar({
  state,
  body,
  cell,
  pregenPins,
  growthProfile,
  connectivity,
  canEdit,
  selectedPinId,
  onSelectPin,
  onFocusDir,
  onBulldozePin,
  onBulldozeRoad,
  onBulldozeUtility,
}: SimCitySidebarProps) {
  const pins = cell.surfacePins ?? [];
  const roads = cell.surfaceRoads ?? [];
  const utilities = cell.surfaceUtilities ?? [];
  const hubs = pins.filter((p) => !isAreaMeasuredPinKind(p.kind));
  const pregenHubs = (pregenPins ?? []).filter((p) => !isAreaMeasuredPinKind(p.kind));
  const owner = cell.ownerFactionId
    ? state.factions.find((f) => f.id === cell.ownerFactionId) ?? null
    : null;
  const overview = computeTileOverview(cell, body, owner, state);
  const habitHex = habitabilityToHex(overview.habitabilityPct / 100);
  const rollup = computeTileAreaDistrictRollup(cell, body, pregenPins);
  const districtEntries = Object.values(rollup.byDistrict).filter(
    (e): e is NonNullable<typeof e> =>
      Boolean(e && (e.areaKm2 > 0 || e.constructingAreaKm2 > 0 || e.draftAreaKm2 > 0))
  );
  const hasResidential =
    rollup.residentialAreaKm2 > 0 ||
    rollup.residentialConstructingAreaKm2 > 0 ||
    rollup.residentialDraftAreaKm2 > 0;
  const hasIndustrial =
    rollup.industrialAreaKm2 > 0 ||
    rollup.industrialConstructingAreaKm2 > 0 ||
    rollup.industrialDraftAreaKm2 > 0;

  return (
    <div
      data-terrain-hud
      data-simcity-stats
      className="fixed left-3 top-16 z-[55] w-[262px] max-h-[calc(100vh-148px)] overflow-y-auto zk-glass rounded-md border border-rim bg-[rgb(6_10_18/0.88)] backdrop-blur-md p-2 flex flex-col gap-2"
    >
      {/* 0. City Stats: Population, GDP, Urban, Habitability & Monthly Economy */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between px-0.5">
          <span className="font-mono text-[8.5px] uppercase text-ink-3 tracking-wider">
            City Stats
          </span>
          <span
            className={`font-mono text-[8px] uppercase px-1.5 py-0.5 rounded-xs border ${
              overview.settlementStyle === 'floating'
                ? 'border-cyan-400/45 bg-cyan-400/15 text-cyan-300'
                : overview.settlementStyle === 'domed'
                  ? 'border-signal/45 bg-signal/15 text-signal'
                  : 'border-ok/45 bg-ok/15 text-ok'
            }`}
          >
            {overview.settlementStyle === 'floating'
              ? 'Floating'
              : overview.settlementStyle === 'domed'
                ? 'Domed'
                : 'Open-Air'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1 font-mono text-[9.5px]">
          <div
            className="rounded-xs border border-line bg-fill-1 px-2 py-1"
            title={overview.popDelta ? formatPopDeltaTooltip(overview.popDelta) : undefined}
          >
            <div className="flex items-center justify-between text-[7.5px] uppercase text-ink-3">
              <span>Population</span>
              {overview.popDelta && (
                <span
                  className={
                    overview.popDelta.netMonthly > 0
                      ? 'text-ok zk-num'
                      : overview.popDelta.netMonthly < 0
                        ? 'text-err zk-num'
                        : 'text-ink-3 zk-num'
                  }
                >
                  {overview.popDelta.netMonthly > 0 ? `+${Math.round(overview.popDelta.netMonthly).toLocaleString()}` : Math.round(overview.popDelta.netMonthly).toLocaleString()}/mo
                </span>
              )}
            </div>
            <div className="text-ink font-semibold zk-num leading-tight">{overview.populationLabel}</div>
            <div className="text-[7.5px] text-ink-3 zk-num">
              Cap {overview.popCapLabel}
              {overview.isDomePopCapped && (
                <span className="ml-1 text-signal uppercase">Dome</span>
              )}
            </div>
          </div>
          <div className="rounded-xs border border-line bg-fill-1 px-2 py-1">
            <div className="text-[7.5px] uppercase text-ink-3">GDP</div>
            <div className="text-ink font-semibold zk-num leading-tight">{overview.gdpLabel}</div>
            <div className="text-[7.5px] text-ink-3 zk-num">×{overview.outputMultiplier.toFixed(2)} Out</div>
          </div>
          <div className="rounded-xs border border-line bg-fill-1 px-2 py-1">
            <div className="text-[7.5px] uppercase text-ink-3">Urban</div>
            <div className="text-ink font-semibold zk-num leading-tight">{overview.urbanLabel}</div>
            <div className="text-[7.5px] zk-num">
              {overview.isOutpostCapped ? (
                <span className="text-warn">0%/yr (Outpost)</span>
              ) : (
                <span className="text-ink-3">{overview.popGrowthRatePct >= 0 ? '+' : ''}{overview.popGrowthRatePct}%/yr</span>
              )}
            </div>
          </div>
          <div className="rounded-xs border border-line bg-fill-1 px-2 py-1">
            <div className="text-[7.5px] uppercase text-ink-3">Habitability</div>
            <div className="font-semibold zk-num leading-tight" style={{ color: habitHex }}>
              {overview.habitabilityLabel}
            </div>
            <div className="text-[7.5px] text-ink-3 zk-num">Flat {overview.buildableLandPct}%</div>
          </div>
        </div>

        {overview.popDelta && (
          <div className="rounded-xs border border-line bg-fill-1 px-2 py-1 flex flex-col gap-0.5 font-mono text-[8px]">
            <div className="flex items-center justify-between gap-1 text-ink-2" title={formatPopDeltaTooltip(overview.popDelta)}>
              <span>
                Nat <span className="text-ok zk-num">+{overview.popDelta.naturalMonthly.toLocaleString()}</span>
                {' · '}Mig{' '}
                <span className={`zk-num ${overview.popDelta.migrationMonthly > 0 ? 'text-signal' : overview.popDelta.migrationMonthly < 0 ? 'text-warn' : 'text-ink-3'}`}>
                  {overview.popDelta.migrationMonthly >= 0 ? '+' : ''}{overview.popDelta.migrationMonthly.toLocaleString()}
                </span>
                {' · '}Att <span className={`zk-num ${overview.popDelta.attritionMonthly > 0 ? 'text-err' : 'text-ink-3'}`}>-{overview.popDelta.attritionMonthly.toLocaleString()}</span>
              </span>
            </div>
            <div className="flex items-center justify-between gap-1 text-[7.5px]">
              <span className={overview.popDelta.spaceportConnected ? 'text-ok' : 'text-ink-3'}>
                {overview.popDelta.spaceportConnected
                  ? `Spaceport Linked (${Math.round(overview.popDelta.spaceportThroughputCap / 1000)}K/mo)`
                  : 'No Spaceport (Local Only)'}
              </span>
              {overview.popDelta.bootstrapProtected && (
                <span className="text-signal uppercase">Bootstrap</span>
              )}
              {!overview.popDelta.bootstrapProtected && (overview.popDelta.lacksPower || overview.popDelta.lacksOxygen) && (
                <span className="text-err uppercase">
                  {overview.popDelta.lacksOxygen ? 'No O₂' : 'No Power'}
                </span>
              )}
            </div>
            {overview.offworldRoiSummary && (
              <div className="text-[7.5px] text-accent truncate" title={overview.offworldRoiSummary}>
                {overview.offworldRoiSummary}
              </div>
            )}
          </div>
        )}

        <div className="rounded-xs border border-line bg-fill-1 px-2 py-1.5 flex flex-col gap-1">
          <div className="flex items-center justify-between font-mono text-[8px] uppercase text-ink-3">
            <span>Economy / Mo</span>
            <span className="inline-flex items-center gap-1.5 text-[8px] text-ink-2">
              <span className="inline-flex items-center gap-0.5" title="Power upkeep">
                <ResourceIcon resource="energy" size={9} />
                {overview.upkeep.power}
              </span>
              <span className="inline-flex items-center gap-0.5" title="Credits upkeep">
                <ResourceIcon resource="money" size={9} />
                {overview.upkeep.credits}
              </span>
              <span className="inline-flex items-center gap-0.5" title="Life support upkeep">
                <Heart className="size-2 text-signal" />
                {overview.upkeep.lifeSupport}
              </span>
            </span>
          </div>
          {overview.hasEconomy ? (
            <ResourceFlowStrip
              inputs={overview.effectiveInputs}
              outputs={overview.effectiveOutputs}
              research={overview.effectiveResearch}
              iconSize={10}
              splitIncomeExpenses
            />
          ) : (
            <div className="font-mono text-[8.5px] text-ink-3">
              No active district economy yet
            </div>
          )}
          {overview.jobsRequired !== undefined && overview.jobsRequired > 0 && (
            <div className="border-t border-line/60 pt-1 flex items-center justify-between gap-1 font-mono text-[7.5px]">
              <span className="text-ink-3">
                Jobs{' '}
                <span className="text-ink zk-num">
                  {Math.round((overview.jobsFilled ?? 0) / 1000)}K/{Math.round(overview.jobsRequired / 1000)}K
                </span>
              </span>
              {(overview.openJobs ?? 0) > 0 ? (
                <span className="text-warn zk-num">
                  {Math.round((overview.openJobs ?? 0) / 1000)}K Open · Pull +{overview.migrationPull ?? 0}
                </span>
              ) : (
                <span className="text-ok">Full</span>
              )}
            </div>
          )}
        </div>

        {/* Organic Growth Maturity & Spatial Grid Status */}
        {growthProfile && (
          <div className="rounded-xs border border-line bg-fill-1 px-2 py-1.5 flex flex-col gap-1 font-mono text-[8px]">
            <div className="flex items-center justify-between gap-1">
              <span className="uppercase text-ink-3">Growth Stage</span>
              <span className="text-accent font-semibold truncate">{growthProfile.stageLabel}</span>
            </div>
            <div className="h-1.5 rounded-full bg-fill-2 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 via-sky-400 to-emerald-400 transition-all"
                style={{ width: `${Math.round(growthProfile.maturity * 100)}%` }}
              />
            </div>
            {connectivity && connectivity.totalPins > 0 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5 text-[7.5px]">
                <span className="px-1 py-0.5 rounded-xs border border-ok/40 bg-ok/10 text-ok">
                  {connectivity.connectedCount}/{connectivity.totalPins} Linked
                </span>
                {connectivity.isolatedCount > 0 && (
                  <span className="px-1 py-0.5 rounded-xs border border-warn/45 bg-warn/15 text-warn">
                    {connectivity.isolatedCount} Unconnected
                  </span>
                )}
                {connectivity.unpoweredCount > 0 && (
                  <span className="px-1 py-0.5 rounded-xs border border-danger/45 bg-danger/15 text-danger">
                    {connectivity.unpoweredCount} No Power
                  </span>
                )}
                {connectivity.requiresOxygen && connectivity.noOxygenCount > 0 && (
                  <span className="px-1 py-0.5 rounded-xs border border-cyan-400/45 bg-cyan-400/15 text-cyan-300">
                    {connectivity.noOxygenCount} No O₂
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 1. Area-Measured Rural / Housing / Industrial Districts (km²) */}
      {(districtEntries.length > 0 || hasResidential || hasIndustrial) && (
        <div className="flex flex-col gap-1 pt-1 border-t border-line">
          <div className="font-mono text-[8.5px] uppercase text-ink-3 tracking-wider px-1">
            District Areas (km²)
          </div>
          {districtEntries.map((e) => {
            const label = DISTRICTS[e.district as DistrictType].label;
            return (
              <div
                key={e.district}
                className="px-1.5 py-1 rounded-xs border border-line bg-fill-1 font-mono text-[9.5px] flex items-center justify-between gap-1.5"
              >
                <span className="text-ink truncate">{label}</span>
                <span className="text-right shrink-0 text-[8.5px]">
                  {e.areaKm2 > 0 && (
                    <span className="text-ok font-semibold">{e.areaKm2.toFixed(1)} km²</span>
                  )}
                  {e.constructingAreaKm2 > 0 && (
                    <span className="text-warn ml-1">+{e.constructingAreaKm2.toFixed(1)} bldg</span>
                  )}
                  {e.draftAreaKm2 > 0 && (
                    <span className="text-signal ml-1">+{e.draftAreaKm2.toFixed(1)} bp</span>
                  )}
                </span>
              </div>
            );
          })}
          {hasResidential && (
            <div className="px-1.5 py-1 rounded-xs border border-line bg-fill-1 font-mono text-[9.5px] flex items-center justify-between gap-1.5">
              <span className="text-ink truncate">Residential Zone</span>
              <span className="text-right shrink-0 text-[8.5px]">
                {rollup.residentialAreaKm2 > 0 && (
                  <span className="text-ok font-semibold">{rollup.residentialAreaKm2.toFixed(1)} km²</span>
                )}
                {rollup.residentialConstructingAreaKm2 > 0 && (
                  <span className="text-warn ml-1">+{rollup.residentialConstructingAreaKm2.toFixed(1)} bldg</span>
                )}
                {rollup.residentialDraftAreaKm2 > 0 && (
                  <span className="text-signal ml-1">+{rollup.residentialDraftAreaKm2.toFixed(1)} bp</span>
                )}
              </span>
            </div>
          )}
          {hasIndustrial && (
            <div className="px-1.5 py-1 rounded-xs border border-line bg-fill-1 font-mono text-[9.5px] flex items-center justify-between gap-1.5">
              <span className="text-ink truncate">Industrial Zone</span>
              <span className="text-right shrink-0 text-[8.5px]">
                {rollup.industrialAreaKm2 > 0 && (
                  <span className="text-ok font-semibold">{rollup.industrialAreaKm2.toFixed(1)} km²</span>
                )}
                {rollup.industrialConstructingAreaKm2 > 0 && (
                  <span className="text-warn ml-1">+{rollup.industrialConstructingAreaKm2.toFixed(1)} bldg</span>
                )}
                {rollup.industrialDraftAreaKm2 > 0 && (
                  <span className="text-signal ml-1">+{rollup.industrialDraftAreaKm2.toFixed(1)} bp</span>
                )}
              </span>
            </div>
          )}
        </div>
      )}

      {/* 2. Pregenerated Existing City Landmarks & Cores (Read-Only Focus) */}
      {pregenHubs.length > 0 && (
        <div className="flex flex-col gap-1 pt-1 border-t border-line">
          <div className="font-mono text-[8.5px] uppercase text-ink-3 tracking-wider px-1">
            Existing City ({pregenHubs.length})
          </div>
          {pregenHubs.map((p) => {
            const spec = SURFACE_PIN_CATALOG[p.kind];
            const rem = Math.ceil(p.constructionDaysRemaining ?? 0);
            return (
              <div
                key={p.id}
                className={`flex items-center justify-between gap-1 px-1.5 py-1 rounded-xs border text-[9.5px] font-mono hover:bg-fill-2 ${
                  selectedPinId === p.id
                    ? 'border-signal/70 bg-signal/15'
                    : 'border-line bg-fill-1'
                }`}
              >
                <button
                  type="button"
                  title="Focus & customize existing city structure"
                  onClick={() => {
                    onFocusDir(p.localDir, 1900);
                    onSelectPin?.(p.id);
                  }}
                  className="flex items-center gap-1.5 text-ink truncate min-w-0 text-left cursor-pointer flex-1"
                >
                  <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: spec.accentHex }} />
                  <span className="truncate">{p.label ?? spec.shortLabel}</span>
                </button>
                <span className={`text-[8px] uppercase shrink-0 ${rem > 0 ? 'text-warn' : 'text-ink-3'}`}>
                  {rem > 0 ? `${rem}d` : 'Base'}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    aria-label={`Demolish ${p.label ?? spec.shortLabel}`}
                    title="Demolish existing building"
                    onClick={(e) => {
                      e.stopPropagation();
                      onBulldozePin(p.id);
                    }}
                    className="p-0.5 rounded-xs text-ink-3 hover:text-danger hover:bg-danger/15 cursor-pointer shrink-0"
                  >
                    <Trash2 className="size-2.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 3. Player Discrete Buildings / Hubs */}
      {hubs.length > 0 && (
        <div className="flex flex-col gap-1 pt-1 border-t border-line">
          <div className="font-mono text-[8.5px] uppercase text-ink-3 tracking-wider px-1">
            Buildings ({hubs.length})
          </div>
          {hubs.map((p) => {
            const spec = SURFACE_PIN_CATALOG[p.kind];
            const ll = dirToLatLonDeg(p.localDir);
            const rem = Math.ceil(p.constructionDaysRemaining ?? 0);
            const statusLabel = p.isDraft
              ? 'Draft'
              : rem > 0
                ? `${rem}d`
                : 'Built';
            const statusClass = p.isDraft
              ? 'text-signal'
              : rem > 0
                ? 'text-warn'
                : 'text-ok';
            return (
              <div
                key={p.id}
                className={`flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-xs border text-[9.5px] font-mono ${
                  selectedPinId === p.id
                    ? 'border-signal/70 bg-signal/15'
                    : 'border-line bg-fill-1'
                }`}
              >
                <button
                  type="button"
                  title="Focus & customize building"
                  onClick={() => {
                    onFocusDir(p.localDir, 1800);
                    onSelectPin?.(p.id);
                  }}
                  className="min-w-0 text-left cursor-pointer hover:opacity-80"
                >
                  <div className="flex items-center gap-1 text-ink truncate">
                    <span className="size-2 rounded-full shrink-0" style={{ backgroundColor: spec.accentHex }} />
                    <span className="truncate">{p.label ?? spec.shortLabel}</span>
                    <span className={`text-[8px] uppercase ${statusClass}`}>{statusLabel}</span>
                    {p.sitingBonusPct && p.sitingBonusPct > 0 && (
                      <span className="text-[7px] px-1 rounded-xs border border-ok/40 bg-ok/10 text-ok shrink-0">
                        +{p.sitingBonusPct}%
                      </span>
                    )}
                  </div>
                  <div className="text-[8px] text-ink-3 flex flex-wrap items-center gap-1">
                    <span>
                      {ll.latDeg.toFixed(1)}°, {ll.lonDeg.toFixed(1)}°
                    </span>
                    {connectivity?.byPinId[p.id]?.badges.map((b) => (
                      <span
                        key={b}
                        className="text-[7px] px-1 rounded-xs border border-warn/45 bg-warn/15 text-warn"
                      >
                        {b}
                      </span>
                    ))}
                  </div>
                </button>
                {canEdit && (
                  <button
                    type="button"
                    title={p.isDraft ? 'Remove blueprint' : 'Bulldoze (100% refund)'}
                    onClick={() => onBulldozePin(p.id)}
                    className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-danger hover:bg-danger/15 cursor-pointer shrink-0"
                  >
                    <Trash2 className="size-2.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 3. Drawn Roads */}
      {roads.length > 0 && (
        <div className="flex flex-col gap-1 pt-1 border-t border-line">
          <div className="font-mono text-[8.5px] uppercase text-ink-3 tracking-wider px-1">
            Roads ({roads.length})
          </div>
          {roads.map((r) => {
            const mid = r.points[Math.floor(r.points.length / 2)] ?? r.points[0];
            const rem = Math.ceil(r.constructionDaysRemaining ?? 0);
            const statusLabel = r.isDraft ? 'Draft' : rem > 0 ? `${rem}d` : 'Built';
            const statusClass = r.isDraft ? 'text-signal' : rem > 0 ? 'text-warn' : 'text-ok';
            return (
              <div
                key={r.id}
                className="flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-xs border border-line bg-fill-1 text-[9.5px] font-mono"
              >
                <button
                  type="button"
                  title="Focus camera on road"
                  onClick={() => onFocusDir(mid, 2000)}
                  className="min-w-0 text-left cursor-pointer hover:opacity-80"
                >
                  <div className="flex items-center gap-1 text-ink truncate">
                    <Route className="size-2.5 text-amber-400 shrink-0" />
                    <span className="truncate">{ROAD_LABELS[r.roadType]}</span>
                    {r.elevationMode === 'bridge' && (
                      <span className="text-[7px] px-1 rounded-xs border border-orange-400/45 bg-orange-400/15 text-orange-300 uppercase shrink-0">
                        {r.bridgeStyle === 'arch'
                          ? 'Arch'
                          : r.bridgeStyle === 'viaduct'
                            ? 'Viaduct'
                            : r.bridgeStyle === 'truss'
                              ? 'Truss'
                              : 'Cable'}
                      </span>
                    )}
                    <span className={`text-[8px] uppercase ${statusClass}`}>{statusLabel}</span>
                  </div>
                  <div className="text-[8px] text-ink-3">
                    {(r.lengthKm ?? 0).toFixed(1)} km · {r.points.length} pts
                  </div>
                </button>
                {canEdit && (
                  <button
                    type="button"
                    title={r.isDraft ? 'Remove blueprint road' : 'Bulldoze road (100% refund)'}
                    onClick={() => onBulldozeRoad(r.id)}
                    className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-danger hover:bg-danger/15 cursor-pointer shrink-0"
                  >
                    <Trash2 className="size-2.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {/* 4. Utility Grid Lines (Power Lines & O₂ Pipelines) */}
      {utilities.length > 0 && (
        <div className="flex flex-col gap-1 pt-1 border-t border-line">
          <div className="font-mono text-[8.5px] uppercase text-ink-3 tracking-wider px-1">
            Utility Grid ({utilities.length})
          </div>
          {utilities.map((u) => {
            const mid = u.points[Math.floor(u.points.length / 2)] ?? u.points[0];
            const rem = Math.ceil(u.constructionDaysRemaining ?? 0);
            const isO2 = u.kind === 'oxygen_pipe';
            const statusLabel = u.isDraft ? 'Draft' : rem > 0 ? `${rem}d` : u.isAuto ? 'Auto' : 'Live';
            const statusClass = u.isDraft ? 'text-signal' : rem > 0 ? 'text-warn' : 'text-ok';
            return (
              <div
                key={u.id}
                className="flex items-center justify-between gap-1.5 px-1.5 py-1 rounded-xs border border-line bg-fill-1 text-[9.5px] font-mono"
              >
                <button
                  type="button"
                  title="Focus camera on utility line"
                  onClick={() => onFocusDir(mid, 2000)}
                  className="min-w-0 text-left cursor-pointer hover:opacity-80"
                >
                  <div className="flex items-center gap-1 text-ink truncate">
                    {isO2 ? (
                      <Wind className="size-2.5 text-cyan-400 shrink-0" />
                    ) : (
                      <Zap className="size-2.5 text-amber-400 shrink-0" />
                    )}
                    <span className="truncate">{isO2 ? 'O₂ Pipeline' : 'Power Line'}</span>
                    {u.underground && (
                      <span className="text-[7px] px-1 rounded-xs border border-signal/45 bg-signal/15 text-signal uppercase shrink-0">
                        UG
                      </span>
                    )}
                    <span className={`text-[8px] uppercase ${statusClass}`}>{statusLabel}</span>
                  </div>
                  <div className="text-[8px] text-ink-3">
                    {(u.lengthKm ?? 0).toFixed(1)} km · {u.points.length} pts
                  </div>
                </button>
                {canEdit && (
                  <button
                    type="button"
                    title={u.isDraft ? 'Remove draft utility line' : 'Bulldoze utility line (100% refund)'}
                    onClick={() => onBulldozeUtility(u.id)}
                    className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-danger hover:bg-danger/15 cursor-pointer shrink-0"
                  >
                    <Trash2 className="size-2.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function SimCityBlueprintBar({
  state,
  cell,
  resolvedRadiusM,
  onCommit,
  onClear,
}: {
  state: GameState;
  cell: VoronoiCell;
  resolvedRadiusM: number;
  onCommit: () => void;
  onClear: () => void;
}) {
  const player = state.factions.find((f) => f.isPlayer)!;
  const hostBody = state.bodies.find((b) => b.voronoiCells.some((c) => c.id === cell.id));
  const localAvail = hostBody
    ? getAvailableResourcesForTile(state, hostBody, cell, player.id)
    : player.resources;
  const totalCost = computeDraftBlueprintTotalCost(cell, resolvedRadiusM);
  const hasDraft =
    Boolean(cell.surfacePins?.some((p) => p.isDraft)) ||
    Boolean(cell.surfaceRoads?.some((r) => r.isDraft)) ||
    Boolean(cell.surfaceUtilities?.some((u) => u.isDraft));
  if (!hasDraft) return null;
  const afford = canAfford(localAvail, totalCost);

  return (
    <div
      data-terrain-hud
      className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[56] zk-glass flex items-center gap-2.5 px-3 py-1.5 rounded-full border border-signal/60 bg-[rgb(6_16_28/0.92)] backdrop-blur-md shadow-zk-2 font-mono text-[9.5px]"
    >
      <span className="text-signal font-semibold uppercase tracking-wide">Draft Blueprints</span>
      <ResourceCostStrip cost={totalCost} resources={localAvail} iconSize={10} />
      <Button
        size="xs"
        variant={afford ? 'accent' : 'secondary'}
        disabled={!afford}
        icon={<Check className="size-3" />}
        onClick={onCommit}
      >
        Commit &amp; Build
      </Button>
      <Button size="xs" variant="ghost" icon={<X className="size-3" />} onClick={onClear}>
        Clear
      </Button>
    </div>
  );
}
