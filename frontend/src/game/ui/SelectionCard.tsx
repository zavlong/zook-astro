/**
 * Zook Astro: Early Space Age — Bottom-Left Contextual Selection Card
 *
 * Hidden when nothing is selected. Zero rulebook lectures, zero dev-note italics,
 * zero redundant card descriptions, and zero 3-letter resource ticker tags.
 * On grounded spaceports, unbuildable zero-g ships collapse behind a compact toggle.
 */

import { useEffect, useState } from 'react';
import {
  ArrowUpCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Flag,
  Gauge,
  Hammer,
  Heart,
  Layers,
  Lock,
  Navigation,
  Pencil,
  RefreshCw,
  Rocket,
  Swords,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { DAYS_PER_MONTH, deriveShipKinematics } from '../../sim/propulsion';
import {
  AEROSTAT_MODULE_LIST,
  AEROSTAT_MODULES,
  computeStaticShippingTax,
  computeTileClaimCost,
  DISTRICT_LIST,
  DISTRICTS,
  ORBITAL_MODULE_LIST,
  ORBITAL_MODULES,
  ORBITAL_TIER_LABEL,
  SHIP_CLASS_LIST,
  SHIP_CLASSES,
} from '../sim/catalog';
import { formatPopDeltaTooltip } from '../sim/colonyDemographics';
import { getHullBadge } from '../sim/designerCatalog';
import { canAfford } from '../sim/economyTick';
import {
  canAffordAtTile,
  getAvailableResourcesForBodyOrbital,
  getAvailableResourcesForTile,
  getOrBuildPlanetLogisticsNetwork,
  hasOrbitalStation,
  MACRO_ROAD_LINK_COST,
  SPACEPORT_TIER_SPECS,
} from '../sim/localLogistics';
import {
  computeDynamicShipSpeed,
  computeLiveRemainingEta,
  computePreviewEta,
  formatEtaBadge,
  formatSpaceCoordLabel,
  formatSpeedAU,
  getBodyCoordsAU,
  getFleetPropulsionSpec,
  isFleetInTransit,
} from '../sim/fleetTransit';
import {
  canBuildShipAtBody,
  evaluateAirlessTileThermal,
  evaluateBodyAccess,
  isAirlessBody,
} from '../sim/habitabilityRules';
import {
  evaluateEarthDistrictUpgrade,
  isEarthSpaceInfraDistrict,
} from '../sim/homeworldRules';
import { evaluateSurfaceTwrCapability, getDesignSurfaceSafeAccelG } from '../sim/propulsionFuel';
import { findBestIdleColonyShip, previewColonizeDispatch } from '../sim/colonization';
import {
  findAvailableDomeForAutoQueue,
  isDistrictNonIndustrial,
  isTileUninhabitableForOpenAir,
} from '../sim/domeMechanics';
import { evaluateFleetUpgrade, formatShipTier } from '../sim/shipRefit';
import { computePlanetMacroRollup, computeTileOverview, formatGasFormula } from '../sim/tileOverview';
import { evaluateTileClaimReachability } from '../sim/tileReachability';
import { DEPOSIT_COLOR_HEX, habitabilityToHex } from '../sim/tileTerrainData';
import type { DepositResourceKey, DistrictType, GameOrderDraft, GameState, WorldBody } from '../sim/types';
import {
  DistrictIcon,
  ResourceCostStrip,
  ResourceFlowStrip,
  ResourceIcon,
  StationRoleIcon,
} from './ResourceIcons';
import { EarthSphereCard, SpaceElevatorCard } from './EarthSphereElevatorCards';
import { RESOURCE_META } from '../sim/catalog';

export type ContextSelection =
  | { kind: 'body'; bodyId: string }
  | { kind: 'cell'; bodyId: string; cellId: string }
  | { kind: 'orbital'; bodyId: string; slotIndex: number }
  | { kind: 'aerostat'; bodyId: string; slotIndex: number }
  | { kind: 'fleets'; fleetIds: string[] };

export interface SelectionCardProps {
  state: GameState;
  body: WorldBody;
  selection: ContextSelection | null;
  onDismiss: () => void;
  onQueueOrder: (order: GameOrderDraft) => void;
  onCancelOrder?: (orderId: string) => void;
  onDestroyDistrict?: (bodyId: string, cellId: string) => void;
  onReplaceDistrict?: (bodyId: string, cellId: string, nextDistrict: DistrictType) => void;
  onUpgradeEarthDistrict?: (bodyId: string, cellId: string) => void;
  onInvestEarthSphere?: (bodyId: string, cellId: string) => void;
  onUndermineEarthSphere?: (bodyId: string, cellId: string) => void;
  onAnnexEarthTile?: (bodyId: string, cellId: string) => void;
  onBuildSpaceElevator?: (bodyId: string, cellId: string) => void;
  onRenameTile?: (bodyId: string, cellId: string, newName: string) => void;
  onBuildMacroRoadLink?: (bodyId: string, cellIdA: string, cellIdB: string) => void;
  onBuildDome?: (bodyId: string, cellId: string) => void;
  onColonizeTile?: (bodyId: string, cellId: string) => void;
  onCancelPendingClaim?: (bodyId: string, cellId: string) => void;
  onRerouteHoldingShip?: (fleetId: string, nextCellId: string) => void;
  onOpenTerrainEdit?: (bodyId: string, cellId: string) => void;
  onClearFleetRoute?: (fleetId: string) => void;
  onLockCamera?: () => void;
  onSelectTile?: (bodyId: string, cellId: string) => void;
  onOpenSurface: () => void;
  onOpenShipyard?: (bodyId?: string, tab?: 'active' | 'build' | 'upgrade') => void;
  onOpenShipDesigner?: () => void;
  onExpandStation?: (bodyId: string, slotKind: 'orbital' | 'aerostat', slotIndex: number) => void;
}

export function SelectionCard({
  state,
  body,
  selection,
  onDismiss,
  onQueueOrder,
  onCancelOrder,
  onDestroyDistrict,
  onReplaceDistrict,
  onUpgradeEarthDistrict,
  onInvestEarthSphere,
  onUndermineEarthSphere,
  onAnnexEarthTile,
  onBuildSpaceElevator,
  onRenameTile,
  onBuildMacroRoadLink,
  onBuildDome,
  onColonizeTile,
  onCancelPendingClaim,
  onRerouteHoldingShip,
  onOpenTerrainEdit,
  onClearFleetRoute,
  onLockCamera,
  onSelectTile,
  onOpenSurface,
  onOpenShipyard,
  onOpenShipDesigner,
  onExpandStation,
}: SelectionCardProps) {
  const [showLockedShips, setShowLockedShips] = useState(false);
  const [replacingCellId, setReplacingCellId] = useState<string | null>(null);
  const [editingCellId, setEditingCellId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const selectedCellKey = selection?.kind === 'cell' ? selection.cellId : null;
  useEffect(() => {
    setEditingCellId(null);
    setRenameDraft('');
  }, [selectedCellKey]);

  if (!selection) return null;

  const player = state.factions.find((f) => f.isPlayer)!;
  const factionById = Object.fromEntries(state.factions.map((f) => [f.id, f]));
  const bodyById = Object.fromEntries(state.bodies.map((b) => [b.id, b]));
  const homeBody = state.bodies.find((b) => b.id === state.homeworldId);
  const access = evaluateBodyAccess(
    body,
    state.homeworldTempK,
    state.homeworldPressureBar,
    player.unlockedTechs
  );
  const tax = computeStaticShippingTax(
    body,
    homeBody?.orbitalTier ?? 'home',
    player.unlockedTechs
  );

  // Header metadata derived from selection kind
  let title = body.name;
  let eyebrow = `${ORBITAL_TIER_LABEL[body.orbitalTier]} · ${body.surfaceTempK} K · ${body.pressureBar.toFixed(body.pressureBar < 1 ? 3 : 1)} bar`;
  let headerBadge: React.ReactNode = (
    <Badge tone={access.canGround ? 'ok' : access.canAerostat ? 'accent' : 'warn'} variant="soft">
      {access.unlockActLabel}
    </Badge>
  );

  if (selection.kind === 'cell') {
    const cell = body.voronoiCells.find((c) => c.id === selection.cellId);
    if (cell) {
      title = cell.name;
      eyebrow = `${body.name} · ${cell.biome} · ${cell.climateTempK} K`;
      const owner = cell.ownerFactionId ? factionById[cell.ownerFactionId] : null;
      const claimQueued = state.pendingOrders.some(
        (o) => o.kind === 'claim_tile' && o.bodyId === body.id && o.cellId === cell.id
      );
      const buildQueued = state.pendingOrders.some(
        (o) => o.kind === 'build_district' && o.bodyId === body.id && o.cellId === cell.id
      );
      headerBadge = cell.isOcean ? (
        <Badge tone="signal" variant="soft">Ocean</Badge>
      ) : cell.isIce ? (
        <Badge tone="signal" variant="soft">Icecap</Badge>
      ) : owner && owner.id !== player.id ? (
        <Badge tone="warn" variant="soft">{owner.shortName}</Badge>
      ) : !owner && body.isHomeworld && cell.isUnalignedSovereign ? (
        <Badge tone="neutral" variant="soft">Sovereign</Badge>
      ) : cell.construction ? (
        <Badge tone="signal" variant="soft">Building</Badge>
      ) : buildQueued ? (
        <Badge tone="signal" variant="soft">Queued</Badge>
      ) : cell.district ? (
        <Badge tone="accent" variant="soft">Occupied</Badge>
      ) : owner && owner.id === player.id ? (
        <Badge tone="ok" variant="soft">Claimed</Badge>
      ) : cell.pendingClaim ? (
        <Badge tone="warn" variant="soft">Claim Pending</Badge>
      ) : claimQueued ? (
        <Badge tone="signal" variant="soft">Claiming</Badge>
      ) : (
        <Badge tone="ok" variant="soft">Unclaimed</Badge>
      );
    }
  } else if (selection.kind === 'orbital') {
    const slot = body.orbitalZone.slots[selection.slotIndex];
    title = slot?.designName || (slot?.module ? ORBITAL_MODULES[slot.module].label : `Orbit Slot ${selection.slotIndex + 1}`);
    eyebrow = `${body.name} · ORB ${selection.slotIndex + 1}`;
    headerBadge = slot?.ownerFactionId ? (
      <Badge tone="accent" variant="soft">
        {factionById[slot.ownerFactionId]?.shortName ?? 'CLAIMED'}
      </Badge>
    ) : (
      <Badge tone="ok" variant="soft">Open</Badge>
    );
  } else if (selection.kind === 'aerostat') {
    const slot = body.aerostatSlots[selection.slotIndex];
    title = slot?.designName || (slot?.module ? AEROSTAT_MODULES[slot.module].label : `Aerostat ${selection.slotIndex + 1}`);
    eyebrow = `${body.name} · ~1 bar`;
    headerBadge = slot?.ownerFactionId ? (
      <Badge tone="signal" variant="soft">
        {factionById[slot.ownerFactionId]?.shortName ?? 'CLAIMED'}
      </Badge>
    ) : access.canAerostat ? (
      <Badge tone="ok" variant="soft">Open</Badge>
    ) : (
      <Badge tone="warn" variant="soft">Locked</Badge>
    );
  } else if (selection.kind === 'fleets') {
    const selected = state.fleets.filter((f) => selection.fleetIds.includes(f.id));
    if (selected.length === 0) return null;
    title = selected.length === 1 ? selected[0].name : `${selected.length} Ships Selected`;
    eyebrow = selected.length === 1 ? getHullBadge(selected[0].shipClass) : 'Task Force';
    headerBadge = (
      <Badge tone="accent" variant="soft">
        <Navigation className="size-2.5 mr-1" />
        RMB Move
      </Badge>
    );
  }

  const activeSelectedCell =
    selection.kind === 'cell'
      ? body.voronoiCells.find((c) => c.id === selection.cellId) ?? null
      : null;
  const canRenameActiveCell = Boolean(activeSelectedCell && !activeSelectedCell.isOcean && onRenameTile);
  const isEditingTitle = Boolean(activeSelectedCell && editingCellId === activeSelectedCell.id);
  const commitRename = () => {
    if (activeSelectedCell && onRenameTile) {
      const trimmed = renameDraft.trim().slice(0, 32);
      if (trimmed) onRenameTile(body.id, activeSelectedCell.id, trimmed);
    }
    setEditingCellId(null);
  };

  return (
    <section
      aria-label="Selection inspector"
      className="pointer-events-auto zk-glass fixed left-[60px] bottom-[68px] z-20 w-[332px] max-w-[calc(100vw-76px)] max-h-[54vh] rounded-md border border-rim/90 bg-[rgb(6_10_18/0.86)] backdrop-blur-md shadow-zk-2 flex flex-col overflow-hidden"
    >
      {/* Compact Header */}
      <div className="shrink-0 px-3 py-2 flex items-center justify-between gap-2 border-b border-line">
        <div className="min-w-0 flex-1">
          <div className="font-mono text-[9.5px] uppercase tracking-[0.06em] text-ink-3 truncate">
            {eyebrow}
          </div>
          <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
            {isEditingTitle && activeSelectedCell ? (
              <div className="flex items-center gap-1 min-w-0 flex-1">
                <input
                  type="text"
                  value={renameDraft}
                  maxLength={32}
                  autoFocus
                  aria-label="Rename tile"
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitRename();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingCellId(null);
                    }
                  }}
                  className="h-6 px-1.5 min-w-0 flex-1 rounded-xs border border-accent/65 bg-fill-1 text-[12px] font-display font-semibold text-ink outline-none"
                />
                <button
                  type="button"
                  aria-label="Save tile name"
                  onClick={commitRename}
                  className="size-5 rounded-xs flex items-center justify-center text-ok hover:bg-ok/15 cursor-pointer shrink-0"
                >
                  <Check className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Cancel rename"
                  onClick={() => setEditingCellId(null)}
                  className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer shrink-0"
                >
                  <X className="size-3" />
                </button>
              </div>
            ) : (
              <>
                <span
                  className="font-display text-[13.5px] font-semibold text-ink truncate"
                  title={canRenameActiveCell ? 'Double-click to rename tile' : undefined}
                  onDoubleClick={() => {
                    if (canRenameActiveCell && activeSelectedCell) {
                      setRenameDraft(activeSelectedCell.name);
                      setEditingCellId(activeSelectedCell.id);
                    }
                  }}
                >
                  {title}
                </span>
                {canRenameActiveCell && activeSelectedCell && (
                  <button
                    type="button"
                    aria-label="Rename tile"
                    title="Rename tile"
                    onClick={() => {
                      setRenameDraft(activeSelectedCell.name);
                      setEditingCellId(activeSelectedCell.id);
                    }}
                    className="size-5 rounded-xs flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer shrink-0"
                  >
                    <Pencil className="size-3" />
                  </button>
                )}
                {headerBadge}
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss selection"
          className="size-6 rounded-xs flex items-center justify-center text-ink-3 hover:text-ink hover:bg-fill-2 cursor-pointer shrink-0"
        >
          <X className="size-3.5" />
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 flex flex-col gap-2">
        {selection.kind === 'body' && (
          <>
            <div className="grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
              <div className="rounded-sm border border-line bg-fill-1 py-1.5">
                <div className="text-[8.5px] text-ink-3 uppercase">Gravity</div>
                <div className="text-ink mt-0.5">{body.gravityG.toFixed(2)} g</div>
              </div>
              <div className="rounded-sm border border-line bg-fill-1 py-1.5">
                <div className="text-[8.5px] text-ink-3 uppercase">Habit</div>
                <div className="text-ink mt-0.5">{Math.round(body.baseHabitability * 100)}%</div>
              </div>
              <div className="rounded-sm border border-line bg-fill-1 py-1.5">
                <div className="text-[8.5px] text-ink-3 uppercase">Ship Tax</div>
                <div className="flex items-center justify-center gap-1 mt-0.5 text-ink-3">
                  {tax.water > 0 || tax.energy > 0 ? (
                    <ResourceCostStrip cost={{ water: tax.water, energy: tax.energy }} iconSize={10} />
                  ) : (
                    'Local'
                  )}
                </div>
              </div>
            </div>

            {access.isAirlessPerTile && (
              <div
                data-airless-thermal-summary
                className="rounded-sm border border-cyan-400/40 bg-cyan-500/10 px-2 py-1.5 flex flex-col gap-1 font-mono text-[9px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="uppercase text-cyan-300 font-semibold">Airless Thermal Zones</span>
                  <span className="text-ink zk-num">
                    {access.eligibleTileCount ?? 0} / {access.totalLandTileCount ?? 0} open
                  </span>
                </div>
                <div className="text-[8.5px] text-ink-2 leading-snug">
                  {(access.eligibleTileCount ?? 0) > 0
                    ? `${access.earlyPolarTileCount ? `${access.earlyPolarTileCount} polar/PSR craters & mild zones open at early dome tier.` : 'Eligible subsurface/thermal tiles open.'} ${(access.totalLandTileCount ?? 0) - (access.eligibleTileCount ?? 0) > 0 ? `${(access.totalLandTileCount ?? 0) - (access.eligibleTileCount ?? 0)} extreme dayside tiles locked.` : ''}`
                    : access.groundLockReason}
                </div>
                <div className="text-[8px] text-ink-3 leading-snug">
                  Dry regolith insulates subsurface habitats from extreme vacuum day/night swings.
                </div>
                {(access.eligibleTileCount ?? 0) > 0 && onSelectTile && (() => {
                  const firstEligible = body.voronoiCells.find(
                    (c) =>
                      !c.isOcean &&
                      evaluateAirlessTileThermal(c, body, state.homeworldTempK, player.unlockedTechs).unlocked
                  );
                  if (!firstEligible) return null;
                  return (
                    <Button
                      size="xs"
                      variant="accent"
                      className="mt-0.5 justify-center"
                      onClick={() => onSelectTile(body.id, firstEligible.id)}
                    >
                      Focus Polar / Eligible Tile
                    </Button>
                  );
                })()}
              </div>
            )}

            {body.voronoiCells.length > 0 && (() => {
              const rollup = computePlanetMacroRollup(body, state);
              return (
                <div className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex flex-col gap-1 font-mono text-[9.5px]">
                  <div className="flex items-center justify-between text-[8.5px] uppercase text-ink-3">
                    <span>Regional Roll-up ({rollup.tileCount})</span>
                    <span className="text-ink-2">
                      {rollup.domainFractions.land}% L · {rollup.domainFractions.ice}% I · {rollup.domainFractions.water}% W
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-ink-2">
                    <span>Pop {rollup.totalPopulationLabel} / {rollup.totalPopCapLabel}</span>
                    <span>Flat {rollup.avgBuildableLandPct}% · Hab {rollup.weightedHabitabilityPct}%</span>
                  </div>
                </div>
              );
            })()}

            {(() => {
              const gasEntries = Object.entries(body.gases);
              const isVacuum = body.pressureBar < 0.0005 || gasEntries.length === 0;
              const maxGas = gasEntries.reduce((m, [, v]) => Math.max(m, v), 0);
              const gasScale = maxGas > 0 && maxGas <= 1.05 ? 100 : 1;
              const formattedGases = gasEntries
                .map(([gas, raw]) => [gas, raw * gasScale] as const)
                .filter(([, pct]) => pct >= 0.1)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 6);
              return (
                <div className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono">
                    <span className="uppercase text-ink-3">Atmosphere</span>
                    <span className="text-ink-2 truncate">
                      {isVacuum
                        ? 'Vacuum'
                        : `${body.atmosphereType} · ${
                            body.isGasOrIceGiant
                              ? 'Deep Envelope'
                              : `${body.pressureBar.toFixed(body.pressureBar < 1 ? 3 : 1)} bar`
                          }`}
                    </span>
                  </div>
                  {isVacuum ? (
                    <span className="inline-flex w-fit items-center px-1.5 py-0.5 rounded-sm border border-line bg-fill-2 font-mono text-[9.5px] text-ink-3">
                      Airless · Vacuum
                    </span>
                  ) : (
                    <div className="flex flex-wrap gap-1">
                      {formattedGases.map(([gas, pct]) => (
                        <span
                          key={gas}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border border-line bg-fill-2 font-mono text-[9.5px] text-ink-2"
                        >
                          <span className="text-ink font-semibold">{formatGasFormula(gas)}</span>
                          <span className="zk-num text-ink-3">
                            {pct >= 10 ? Math.round(pct) : pct.toFixed(1)}%
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex flex-wrap gap-1.5">
              {(Object.entries(body.depositRichness) as Array<[DepositResourceKey, number]>)
                .filter(([, v]) => v > 0.25)
                .map(([key, v]) => (
                  <span
                    key={key}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border border-line bg-fill-1 zk-num text-[10px] text-ink-2"
                  >
                    <ResourceIcon resource={key} size={11} />
                    ×{v.toFixed(1)}
                  </span>
                ))}
            </div>

            <div className="flex gap-1.5">
              {onLockCamera && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<Lock className="size-3.5" />}
                  title="Lock Sun–Planet camera frame (Shift+Left-click)"
                  className="shrink-0 justify-center px-2.5 border border-line"
                  onClick={onLockCamera}
                >
                  Lock
                </Button>
              )}
              {onOpenShipyard &&
                (body.voronoiCells.some(
                  (c) => c.ownerFactionId === player.id && c.district === 'spaceport'
                ) ||
                  body.orbitalZone.slots.some(
                    (s) => s.ownerFactionId === player.id && s.module === 'orbital_shipyard'
                  )) && (
                  <Button
                    size="sm"
                    variant="accent"
                    icon={<Hammer className="size-3.5" />}
                    className="shrink-0 justify-center px-2.5"
                    onClick={() => onOpenShipyard(body.id, 'build')}
                  >
                    Build Ships
                  </Button>
                )}
              <Button
                size="sm"
                variant="primary"
                icon={<Layers className="size-3.5" />}
                className="flex-1 justify-center"
                onClick={onOpenSurface}
              >
                Enter Surface
              </Button>
            </div>
          </>
        )}

        {selection.kind === 'cell' && (() => {
          const cell = body.voronoiCells.find((c) => c.id === selection.cellId);
          if (!cell) return null;
          const claimOrder = state.pendingOrders.find(
            (o) => o.kind === 'claim_tile' && o.bodyId === body.id && o.cellId === cell.id
          );
          const buildOrder = state.pendingOrders.find(
            (o) => o.kind === 'build_district' && o.bodyId === body.id && o.cellId === cell.id
          );
          const claimQueued = Boolean(claimOrder);
          const buildQueued = Boolean(buildOrder);
          const owner = cell.ownerFactionId ? factionById[cell.ownerFactionId] : null;
          const airlessThermal =
            !cell.isOcean && isAirlessBody(body)
              ? evaluateAirlessTileThermal(cell, body, state.homeworldTempK, player.unlockedTechs)
              : null;
          const overview = computeTileOverview(cell, body, owner, state);
          const claimCost = computeTileClaimCost(body, cell, player);
          const canAffordClaim = canAfford(player.resources, claimCost);
          const claimReachability = evaluateTileClaimReachability(
            body,
            cell,
            player.id,
            player.unlockedTechs,
            state.homeworldTempK
          );
          const hasExtremeTech = player.unlockedTechs.includes('extreme_habitats');
          const isUnalignedEarthSovereign = Boolean(body.isHomeworld && !owner && cell.isUnalignedSovereign);
          const isUnclaimedLand = access.canGround && !owner && !isUnalignedEarthSovereign;
          const earthUpgrade =
            body.isHomeworld && cell.district
              ? evaluateEarthDistrictUpgrade(cell, body, owner && owner.id === player.id ? player : null, state)
              : null;
          const isRivalOwned = Boolean(owner && owner.id !== player.id);
          const isPlayerOwned = cell.ownerFactionId === player.id;
          const isReplacing = replacingCellId === cell.id;
          const currentBuiltItem = cell.district ?? cell.construction?.item ?? null;
          const extremeOk = (!cell.isOcean && !cell.isIce) || hasExtremeTech;
          const buildable =
            access.canGround &&
            extremeOk &&
            isPlayerOwned &&
            !cell.district &&
            !cell.construction &&
            !buildQueued;
          const habitHex = habitabilityToHex(overview.habitabilityPct / 100);

          const isDistrictBlocked = (def: (typeof DISTRICT_LIST)[number]): string | null => {
            if (def.requiresTech && !player.unlockedTechs.includes(def.requiresTech)) {
              return `Requires ${def.requiresTech} tech`;
            }
            if (def.requiresCoastalOrOcean && !cell.isCoastal && !cell.isOcean) {
              return 'Requires coastal or ocean tile';
            }
            if (def.maxPerBody) {
              const count = body.voronoiCells.filter(
                (c) =>
                  c.id !== cell.id &&
                  c.ownerFactionId === player.id &&
                  (c.district === def.id || c.construction?.item === def.id)
              ).length;
              if (count >= def.maxPerBody) {
                return `Limit: ${def.maxPerBody} per planet`;
              }
            }
            return null;
          };

          return (
            <>
              {airlessThermal && (
                <div
                  data-airless-tile-thermal
                  className={
                    airlessThermal.unlocked
                      ? 'rounded-sm border border-cyan-400/40 bg-cyan-500/10 px-2 py-1.5 flex flex-col gap-0.5 font-mono text-[9px]'
                      : 'rounded-sm border border-amber-400/45 bg-amber-500/10 px-2 py-1.5 flex flex-col gap-0.5 font-mono text-[9px]'
                  }
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={airlessThermal.unlocked ? 'text-cyan-300 font-semibold' : 'text-amber-300 font-semibold'}>
                      {airlessThermal.zoneLabel}
                    </span>
                    <span className="text-[8px] uppercase text-ink-3">
                      {airlessThermal.unlocked ? `Tier ${airlessThermal.tier} Open` : `Tier ${airlessThermal.tier} Locked`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[8.5px] text-ink-2 zk-num">
                    <span>Subsurface Mean {airlessThermal.subsurfaceTempK} K</span>
                    <span>Peak Day {airlessThermal.peakDayTempK} K</span>
                  </div>
                  {airlessThermal.usesSubsurfaceInsulation && (
                    <span className="text-[7.5px] text-ink-3 leading-snug">
                      {airlessThermal.subsurfaceNote}
                    </span>
                  )}
                  {!airlessThermal.unlocked && airlessThermal.lockReason && (
                    <div
                      data-airless-thermal-lock
                      className="text-[8px] text-amber-300 font-semibold flex items-center gap-1 pt-0.5"
                    >
                      <Lock className="size-2.5 shrink-0" />
                      <span>{airlessThermal.lockReason}</span>
                    </div>
                  )}
                </div>
              )}

              {(!cell.isOcean || owner || cell.district || cell.construction) && (
                <>
                  <div className="grid grid-cols-4 gap-1 text-center font-mono text-[9.5px]">
                    <div
                      className="rounded-sm border border-line bg-fill-1 py-1.5 px-1"
                      title={
                        overview.popDelta
                          ? `${formatPopDeltaTooltip(overview.popDelta)} · Pop Cap: ${overview.popCapLabel}${overview.popDelta.spaceportConnected ? ' · Spaceport Auto-Migration' : ' · Local Migration Only'}`
                          : `Pop Cap: ${overview.popCapLabel} · Growth: +${overview.popGrowthRatePct}%/yr`
                      }
                    >
                      <div className="text-[8px] text-ink-3 uppercase">Tile Pop</div>
                      <div className="text-ink mt-0.5 truncate">{overview.populationLabel}</div>
                      {overview.popDelta && (
                        <div className={`text-[7px] zk-num truncate ${overview.popDelta.netMonthly > 0 ? 'text-ok' : overview.popDelta.netMonthly < 0 ? 'text-err' : 'text-ink-3'}`}>
                          {overview.popDelta.netMonthly >= 0 ? '+' : ''}{overview.popDelta.netMonthly.toLocaleString()}/mo
                        </div>
                      )}
                    </div>
                    <div className="rounded-sm border border-line bg-fill-1 py-1.5 px-1">
                      <div className="text-[8px] text-ink-3 uppercase">Tile GDP</div>
                      <div className="text-ink mt-0.5 truncate">{overview.gdpLabel}</div>
                    </div>
                    <div className="rounded-sm border border-line bg-fill-1 py-1.5 px-1">
                      <div className="text-[8px] text-ink-3 uppercase">Urban</div>
                      <div className="text-ink mt-0.5 truncate">{overview.urbanLabel}</div>
                    </div>
                    <div
                      className="rounded-sm border border-line bg-fill-1 py-1.5 px-1"
                      title={`Efficiency multiplier: ×${overview.outputMultiplier.toFixed(2)} · Growth: +${overview.popGrowthRatePct}%/yr`}
                    >
                      <div className="text-[8px] text-ink-3 uppercase">Habit</div>
                      <div className="mt-0.5 font-semibold zk-num truncate" style={{ color: habitHex }}>
                        {overview.habitabilityLabel}
                      </div>
                    </div>
                  </div>

                  {/* Split Capacity vs Efficiency Strip */}
                  <div className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex flex-col gap-1 font-mono text-[9px]">
                    <div className="flex items-center justify-between gap-2 text-ink-2">
                      <span title="Flat buildable land fraction controls district slots and max pop">
                        Flat <span className="text-ink font-semibold zk-num">{overview.buildableLandPct}%</span> · {overview.maxDistricts} slots
                      </span>
                      <span
                        className={
                          overview.settlementStyle === 'open_air'
                            ? 'text-ok'
                            : overview.settlementStyle === 'floating'
                              ? 'text-cyan-300'
                              : 'text-signal'
                        }
                        title={`Local pressure: ${overview.pressureAtm.toFixed(overview.pressureAtm < 0.1 ? 3 : 2)} atm`}
                      >
                        {overview.settlementStyle === 'open_air'
                          ? 'Open-Air'
                          : overview.settlementStyle === 'floating'
                            ? 'Floating'
                            : 'Domed'}{' '}
                        · {overview.pressureAtm.toFixed(overview.pressureAtm < 0.1 ? 3 : 2)} atm
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[8.5px] text-ink-3">
                      <span>Output ×{overview.outputMultiplier.toFixed(2)} · Cap {overview.popCapLabel}</span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-0.5" title="Power upkeep">
                          <ResourceIcon resource="energy" size={9.5} />
                          <span className="zk-num text-ink-2">{overview.upkeep.power}</span>
                        </span>
                        <span className="inline-flex items-center gap-0.5" title="Credit upkeep">
                          <ResourceIcon resource="money" size={9.5} />
                          <span className="zk-num text-ink-2">{overview.upkeep.credits}</span>
                        </span>
                        <span className="inline-flex items-center gap-0.5" title="Life support upkeep (scales with 1 - habitability)">
                          <Heart className="size-2.5 text-signal" />
                          <span className="zk-num text-ink-2">{overview.upkeep.lifeSupport}</span>
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Integrated Potentials / Exploited Mini-Bars */}
                  <div className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 grid grid-cols-4 gap-1.5 font-mono text-[8.5px]">
                    {([
                      ['Ore', overview.potentials.ore, overview.exploited.ore, '#94a3b8'],
                      ['Ice', overview.potentials.ice, overview.exploited.ice, '#38bdf8'],
                      ['Solar', overview.potentials.solar, overview.exploited.solar, '#f5b84c'],
                      ['Arable', overview.potentials.arable, overview.exploited.arable, '#4fd6a2'],
                    ] as const).map(([label, pot, exp, col]) => (
                      <div key={label} className="flex flex-col gap-0.5" title={`${label}: ${Math.round(exp * 100)}% / ${Math.round(pot * 100)}% potential`}>
                        <div className="flex items-center justify-between text-ink-3">
                          <span>{label}</span>
                          <span className="zk-num text-ink-2">{Math.round(pot * 100)}%</span>
                        </div>
                        <div className="h-1 w-full rounded-full bg-fill-2 overflow-hidden relative">
                          <div className="absolute inset-y-0 left-0 opacity-35" style={{ width: `${Math.round(pot * 100)}%`, backgroundColor: col }} />
                          {exp > 0 && (
                            <div className="absolute inset-y-0 left-0" style={{ width: `${Math.round(exp * 100)}%`, backgroundColor: col }} />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}

              {/* Natural Resource Distribution — shown on ALL tiles (Earth, Mars, Moon, ocean) */}
              <div className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[8.5px] font-mono uppercase tracking-[0.05em] text-ink-3">
                  <span>Resources</span>
                  {cell.bonusResource && (
                    <span className="inline-flex items-center gap-0.5 text-ok">
                      <ResourceIcon resource={cell.bonusResource} size={10} />
                      +{Math.round((cell.bonusMultiplier - 1) * 100)}%
                    </span>
                  )}
                </div>
                <div className="h-1.5 w-full rounded-full overflow-hidden flex bg-fill-2">
                  {overview.resourceDistribution.map((entry) => (
                    <div
                      key={entry.resource}
                      style={{
                        width: `${entry.pct}%`,
                        backgroundColor: DEPOSIT_COLOR_HEX[entry.resource],
                      }}
                      title={`${RESOURCE_META[entry.resource].label}: ${entry.pct}% (Richness ×${entry.abundance.toFixed(2)})`}
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-1">
                  {overview.resourceDistribution.map((entry) => (
                    <span
                      key={entry.resource}
                      title={`${RESOURCE_META[entry.resource].label}: ${entry.pct}% (Richness ×${entry.abundance.toFixed(2)})`}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs border border-line bg-fill-2 font-mono text-[9px] text-ink-2"
                    >
                      <ResourceIcon resource={entry.resource} size={10.5} />
                      <span className="zk-num text-ink">{entry.pct}%</span>
                    </span>
                  ))}
                </div>
              </div>

              {(cell.bonusResource || owner || cell.district || cell.construction) && (
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="flex items-center gap-1.5 text-ink-2">
                    {owner && (
                      <span className="font-mono font-semibold" style={{ color: owner.colorHex }}>
                        {owner.shortName}
                      </span>
                    )}
                    {cell.district && (
                      <span className="inline-flex items-center gap-1 text-ink">
                        <DistrictIcon district={cell.district} size={12} />
                        {DISTRICTS[cell.district].label}
                      </span>
                    )}
                    {cell.construction && (
                      <span className="text-accent font-mono">
                        {DISTRICTS[cell.construction.item].label} ({cell.construction.monthsRemaining}m)
                      </span>
                    )}
                  </span>
                  {cell.bonusResource && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border border-ok/35 bg-ok/10 zk-num text-[9.5px] text-ok">
                      <ResourceIcon resource={cell.bonusResource} size={11} />
                      +{Math.round((cell.bonusMultiplier - 1) * 100)}%
                    </span>
                  )}
                </div>
              )}

              {overview.hasEconomy && (
                <div className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex flex-col gap-1">
                  <div className="text-[8.5px] font-mono uppercase tracking-[0.05em] text-ink-3">
                    {cell.construction && !cell.district ? 'Est. Output / Mo' : 'Tile Economy / Mo'}
                  </div>
                  <ResourceFlowStrip
                    inputs={overview.effectiveInputs}
                    outputs={overview.effectiveOutputs}
                    research={overview.effectiveResearch}
                    iconSize={11}
                    splitIncomeExpenses
                  />
                </div>
              )}

              {/* Phase 2: Victoria 2–Style Sphere of Influence & Military Annexation */}
              {isUnalignedEarthSovereign && (
                <EarthSphereCard
                  state={state}
                  body={body}
                  cell={cell}
                  onInvest={onInvestEarthSphere}
                  onUndermine={onUndermineEarthSphere}
                  onAnnex={onAnnexEarthTile}
                />
              )}

              {/* Phase 3: Equatorial Space Elevator (|lat| <= 12°, owned OR Earth Sphere Leader) */}
              {!cell.isOcean && Math.abs(cell.lat) <= 12 && (
                <SpaceElevatorCard
                  state={state}
                  body={body}
                  cell={cell}
                  onBuildElevator={onBuildSpaceElevator}
                />
              )}

              {/* Tech-Gated In-Place Earth Facility Upgrade (ignores terrestrial cap!) */}
              {isPlayerOwned && earthUpgrade && onUpgradeEarthDistrict && (
                <div
                  data-earth-upgrade-card
                  className="rounded-sm border border-accent/40 bg-accent/10 px-2.5 py-2 flex flex-col gap-1 font-mono text-[9px]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-accent font-semibold uppercase">
                      Facility Tier {earthUpgrade.currentLevel}/{earthUpgrade.maxLevel}
                    </span>
                    <span className="text-ink-2 zk-num">
                      {earthUpgrade.currentBonusPct > 0 ? `+${earthUpgrade.currentBonusPct}% output` : 'Baseline'}
                    </span>
                  </div>
                  {earthUpgrade.nextLevel ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 flex flex-col gap-0.5">
                          <span className="text-[8.5px] text-ink-2">
                            Upgrade → Tier {earthUpgrade.nextLevel} (+{earthUpgrade.nextBonusPct}% yield)
                          </span>
                          <ResourceCostStrip
                            cost={earthUpgrade.cost}
                            resources={getAvailableResourcesForTile(state, body, cell, player.id)}
                            iconSize={10}
                          />
                        </div>
                        <Button
                          size="xs"
                          data-earth-upgrade-btn
                          variant={earthUpgrade.canUpgrade ? 'accent' : 'secondary'}
                          disabled={!earthUpgrade.canUpgrade}
                          title={earthUpgrade.reason ?? `Upgrade ${DISTRICTS[cell.district!].label} in place`}
                          onClick={() => onUpgradeEarthDistrict(body.id, cell.id)}
                        >
                          {!earthUpgrade.techUnlocked ? <Lock className="size-3" /> : 'Upgrade'}
                        </Button>
                      </div>
                      {!earthUpgrade.techUnlocked && earthUpgrade.requiredTechLabel && (
                        <span className="text-[8px] text-warn">
                          Requires {earthUpgrade.requiredTechLabel}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-[8.5px] text-ok">Max facility tier reached (+75% yield).</span>
                  )}
                </div>
              )}

              {/* Destroy / Replace / Cancel actions for player-owned built or queued tiles */}
              {isPlayerOwned && currentBuiltItem && (onDestroyDistrict || onReplaceDistrict) && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-1.5">
                    {cell.district && onReplaceDistrict && (
                      <Button
                        size="xs"
                        variant={isReplacing ? 'accent' : 'secondary'}
                        icon={<RefreshCw className="size-3" />}
                        className="flex-1 justify-center"
                        onClick={() => setReplacingCellId(isReplacing ? null : cell.id)}
                      >
                        {isReplacing ? 'Close Replace' : 'Replace'}
                      </Button>
                    )}
                    {onDestroyDistrict && (
                      <Button
                        size="xs"
                        variant="ghost"
                        icon={<Trash2 className="size-3 text-danger" />}
                        className="flex-1 justify-center border border-danger/35 text-danger hover:bg-danger/12"
                        title={`Refunds full initial build cost of ${DISTRICTS[currentBuiltItem].label}`}
                        onClick={() => {
                          setReplacingCellId(null);
                          onDestroyDistrict(body.id, cell.id);
                        }}
                      >
                        {cell.construction && !cell.district ? 'Cancel Build' : 'Destroy'}
                      </Button>
                    )}
                  </div>
                  {isReplacing && cell.district && onReplaceDistrict && (
                    <div className="flex flex-col gap-1 pt-1 border-t border-line">
                      <div className="text-[8.5px] font-mono uppercase tracking-[0.05em] text-ink-3">
                        Select Replacement (Refunds Current)
                      </div>
                      {DISTRICT_LIST.filter((d) => d.id !== cell.district && (!body.isHomeworld || isEarthSpaceInfraDistrict(d.id))).map((def) => {
                        const blockReason = isDistrictBlocked(def);
                        const techOk = !blockReason;
                        const refunded = { ...getAvailableResourcesForTile(state, body, cell, player.id) };
                        for (const [rk, rv] of Object.entries(DISTRICTS[cell.district!].cost)) {
                          if (typeof rv === 'number' && rv > 0) {
                            refunded[rk as keyof typeof refunded] += rv;
                          }
                        }
                        const afford = canAfford(refunded, def.cost);
                        return (
                          <div
                            key={def.id}
                            className="rounded-sm border border-line bg-fill-1 px-2 py-1 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0 flex flex-col gap-0.5">
                              <div className="flex items-center gap-1.5">
                                <DistrictIcon district={def.id} size={11} className="text-signal" />
                                <span className="text-[10.5px] font-medium text-ink truncate">{def.label}</span>
                              </div>
                              <ResourceCostStrip cost={def.cost} resources={refunded} iconSize={9.5} />
                            </div>
                            <Button
                              size="xs"
                              variant={techOk && afford ? 'accent' : 'secondary'}
                              disabled={!techOk || !afford}
                              title={blockReason ?? def.description}
                              onClick={() => {
                                setReplacingCellId(null);
                                onReplaceDistrict(body.id, cell.id, def.id);
                              }}
                            >
                              {!techOk ? <Lock className="size-3" /> : 'Swap'}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Queued build order cancel with full refund */}
              {buildOrder && onCancelOrder && (
                <div className="rounded-sm border border-signal/35 bg-signal/10 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-signal truncate">
                    Queued: {buildOrder.kind === 'build_district' ? DISTRICTS[buildOrder.district].label : ''}
                  </span>
                  <Button size="xs" variant="ghost" onClick={() => onCancelOrder(buildOrder.id)}>
                    Cancel
                  </Button>
                </div>
              )}

              {/* Rival-owned locked notice */}
              {isRivalOwned && owner && (
                <div className="rounded-sm border border-warn/35 bg-warn/10 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px] font-mono">
                  <span className="inline-flex items-center gap-1.5 text-warn">
                    <Lock className="size-3" />
                    Claimed by{' '}
                    <span className="font-semibold" style={{ color: owner.colorHex }}>
                      {owner.shortName}
                    </span>
                  </span>
                </div>
              )}

              {/* Direct 3D Surface View entry point (writable if owned, read-only for unclaimed/rival tiles) */}
              {onOpenTerrainEdit && (
                <div className="flex items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="secondary"
                    icon={<Layers className="size-3 text-signal" />}
                    className="flex-1 justify-center"
                    onClick={() => onOpenTerrainEdit(body.id, cell.id)}
                  >
                    {isPlayerOwned ? 'Design 3D Surface' : 'Inspect 3D Surface (Read-Only)'}
                    {(cell.surfacePins?.length ?? 0) > 0 && (
                      <span className="ml-1 font-mono text-[8.5px] text-ink-3">
                        ({cell.surfacePins!.length})
                      </span>
                    )}
                  </Button>
                  {isPlayerOwned && onColonizeTile && (() => {
                    const migShip = findBestIdleColonyShip(state, player.id, body.id);
                    if (!migShip || (migShip.passengerCapacity ?? 0) <= 0) return null;
                    return (
                      <Button
                        size="xs"
                        variant="accent"
                        icon={<Rocket className="size-3" />}
                        title={`Forced Migration via ${migShip.name} (+${migShip.passengerCapacity!.toLocaleString()} colonists, ship reused)`}
                        onClick={() => onColonizeTile(body.id, cell.id)}
                      >
                        Migrate (+{Math.round(migShip.passengerCapacity! / 1000)}K)
                      </Button>
                    );
                  })()}
                </div>
              )}

              {/* Local Stockpile, Road Distribution Network & Quick Link Road */}
              {isPlayerOwned && (() => {
                const net = getOrBuildPlanetLogisticsNetwork(body, player.id, state);
                const comp = net.cellToComp.get(cell.id);
                const tierInfo = SPACEPORT_TIER_SPECS[comp?.spaceportTier ?? 0];
                const availLocal = getAvailableResourcesForTile(state, body, cell, player.id);
                const unlinkedNeighbors = onBuildMacroRoadLink
                  ? cell.neighbors
                      .map((si) => body.voronoiCells.find((c) => c.siteIndex === si))
                      .filter(
                        (n): n is NonNullable<typeof n> =>
                          Boolean(n && n.ownerFactionId === player.id && !comp?.cellIds.includes(n.id))
                      )
                  : [];
                const canLinkRoad = canAffordAtTile(state, body, cell, player.id, MACRO_ROAD_LINK_COST);

                return (
                  <div className="rounded-sm border border-line/80 bg-[#060b16]/70 px-2 py-1.5 flex flex-col gap-1">
                    <div className="flex flex-wrap items-center justify-between gap-1 font-mono text-[8.5px] uppercase">
                      <span className="text-ink-3 shrink-0">Local Depot</span>
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        {comp && comp.cellIds.length > 1 ? (
                          <Badge tone="signal" variant="soft">Road Net ({comp.cellIds.length})</Badge>
                        ) : (
                          <Badge tone="warn" variant="soft">Isolated</Badge>
                        )}
                        <Badge tone={tierInfo.tier > 0 ? 'ok' : 'neutral'} variant="soft">
                          {tierInfo.shortLabel}
                        </Badge>
                        {tierInfo.tier >= 1 && hasOrbitalStation(body, player.id) && (
                          <Badge tone="signal" variant="soft">Orbital Shuttle</Badge>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[9px] text-ink-2">
                      {(['alloys', 'polymers', 'electronics', 'water', 'gas', 'oxygen', 'energy'] as const).map((rk) => (
                        <span key={rk} className="inline-flex items-center gap-0.5" title={RESOURCE_META[rk].label}>
                          <ResourceIcon resource={rk} size={10} />
                          <span className="zk-num text-ink">{Math.floor(availLocal[rk] ?? 0)}</span>
                        </span>
                      ))}
                    </div>
                    {unlinkedNeighbors.length > 0 && onBuildMacroRoadLink && (
                      <div className="flex flex-wrap items-center gap-1 pt-0.5 border-t border-line/50">
                        {unlinkedNeighbors.slice(0, 3).map((nbr) => (
                          <Button
                            key={nbr.id}
                            size="xs"
                            variant={canLinkRoad ? 'secondary' : 'ghost'}
                            disabled={!canLinkRoad}
                            title={`Link macro road to ${nbr.name} (merges local stockpiles)`}
                            onClick={() => onBuildMacroRoadLink(body.id, cell.id, nbr.id)}
                          >
                            Link Road → {nbr.name}
                          </Button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Marine & Polar Habitats lock banner for owned ocean/ice tiles */}
              {isPlayerOwned && !extremeOk && (
                <div className="rounded-sm border border-warn/35 bg-warn/10 px-2.5 py-1.5 text-[10px] font-mono text-warn flex items-center gap-1.5">
                  <Lock className="size-3 shrink-0" />
                  <span>
                    {cell.isOcean ? 'Floating ocean districts' : 'Domed icy cities'} require{' '}
                    <span className="font-semibold">Marine &amp; Polar Habitats</span> tech.
                  </span>
                </div>
              )}

              {/* Active Physical Colonization Pending State */}
              {!owner && cell.pendingClaim && (
                <div className="rounded-sm border border-warn/45 bg-warn/10 px-2.5 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex flex-col gap-0.5 font-mono text-[9.5px]">
                    <span className="text-warn font-semibold">
                      {cell.pendingClaim.isDeorbiting
                        ? `De-orbiting (ETA ${Math.max(1, cell.pendingClaim.etaDays)}d)`
                        : cell.pendingClaim.buildingShipQueueId
                          ? `Building Colony Ship (ETA ${Math.max(1, cell.pendingClaim.etaDays)}d)`
                          : `Claim Pending (ETA ${Math.max(1, cell.pendingClaim.etaDays)}d)`}
                    </span>
                    <span className="text-[8.5px] text-ink-3">
                      {factionById[cell.pendingClaim.factionId]?.shortName ?? 'Empire'} outpost mission
                    </span>
                  </div>
                  {cell.pendingClaim.factionId === player.id && onCancelPendingClaim && (
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => onCancelPendingClaim(body.id, cell.id)}
                    >
                      Cancel
                    </Button>
                  )}
                </div>
              )}

              {/* Physical Colonize button (dispatches/queues Colony Ship — NO instant remote claiming!) */}
              {isUnclaimedLand && !cell.pendingClaim && (() => {
                const dispatchInfo = previewColonizeDispatch(state, player.id, body, cell);
                return (
                  <div className="rounded-sm border border-line bg-fill-1 px-2.5 py-2 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex flex-col gap-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
                          <Flag className="size-3.5 text-accent shrink-0" />
                          <span>{dispatchInfo.mode === 'local_expand' ? 'Expand Territory' : 'Colonize Region'}</span>
                          {claimReachability.mode === 'sea_only' && (
                            <Badge tone="signal" variant="soft">By Sea</Badge>
                          )}
                          {!claimReachability.allowed && dispatchInfo.mode !== 'blocked' && (
                            <Badge tone="accent" variant="soft">Colony Ship</Badge>
                          )}
                        </div>
                        <ResourceCostStrip cost={claimCost} resources={player.resources} iconSize={11} />
                        {dispatchInfo.fleetName && (
                          <span className="font-mono text-[8.5px] text-ink-3 truncate">
                            Ship: {dispatchInfo.fleetName}
                          </span>
                        )}
                      </div>
                      {claimOrder && onCancelOrder ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => onCancelOrder(claimOrder.id)}
                        >
                          Cancel
                        </Button>
                      ) : (
                        <Button
                          size="xs"
                          variant={
                            canAffordClaim && !claimQueued && dispatchInfo.mode !== 'blocked'
                              ? 'primary'
                              : 'secondary'
                          }
                          disabled={!canAffordClaim || claimQueued || dispatchInfo.mode === 'blocked'}
                          title={dispatchInfo.mode === 'blocked' ? (claimReachability.reason ?? dispatchInfo.reason) : (!claimReachability.allowed ? 'Send a Colony Ship to land directly on this non-adjacent off-world tile' : undefined)}
                          onClick={() => {
                            if (onColonizeTile) {
                              onColonizeTile(body.id, cell.id);
                            } else {
                              onQueueOrder({
                                kind: 'claim_tile',
                                bodyId: body.id,
                                cellId: cell.id,
                              });
                            }
                          }}
                        >
                          {claimQueued ? 'Queued' : dispatchInfo.label}
                        </Button>
                      )}
                    </div>
                    {!claimReachability.allowed && !claimOrder && claimReachability.reason && (
                      <div className="text-[9.5px] font-mono text-warn flex items-center gap-1">
                        <Lock className="size-2.5 shrink-0" />
                        <span className="truncate">{claimReachability.reason}</span>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Build districts ONLY after tile is claimed by the player */}
              {buildable && (() => {
                const hostileOpenAir = isTileUninhabitableForOpenAir(cell, body);
                const estR = Math.max(120_000, (body.radiusEarth || 1) * 637_100);
                const availDome = hostileOpenAir ? findAvailableDomeForAutoQueue(cell, estR) : null;
                return (
                <div className="flex flex-col gap-1">
                  {cell.bootstrapMonthsRemaining && cell.bootstrapMonthsRemaining > 0 && (
                    <div className="rounded-sm border border-ok/40 bg-ok/10 px-2 py-1 font-mono text-[9px] text-ok">
                      Outpost Bootstrap ({cell.bootstrapMonthsRemaining}m grace period)
                    </div>
                  )}
                  {hostileOpenAir && !availDome && (
                    <div className="rounded-sm border border-warn/45 bg-warn/10 px-2 py-1.5 flex items-center justify-between gap-2 font-mono text-[9px] text-warn">
                      <span>Build a Pressurized Dome first for habitable districts.</span>
                      {onBuildDome && (
                        <Button size="xs" variant="accent" onClick={() => onBuildDome(body.id, cell.id)}>
                          Build Dome
                        </Button>
                      )}
                    </div>
                  )}
                  {(cell.isOcean || cell.isIce) && (
                    <div className="flex items-center gap-1.5 font-mono text-[8.5px] uppercase tracking-wider text-ink-3">
                      {cell.isOcean && <Badge tone="signal" variant="soft">FLOATING</Badge>}
                      {cell.isIce && <Badge tone="accent" variant="soft">DOMED ICE</Badge>}
                    </div>
                  )}
                  {body.isHomeworld && (
                    <div
                      data-earth-cap-banner
                      className="rounded-sm border border-line bg-fill-1/80 px-2 py-1.5 font-mono text-[8.5px] text-ink-3 leading-snug"
                    >
                      <span className="text-ink-2 font-semibold uppercase">Earth Terrestrial Cap:</span>{' '}
                      Only Space Infrastructure (Landing Pad / Spaceport / Equatorial Space Elevator) may be newly built. Upgrade existing facilities via tech.
                    </div>
                  )}
                  {DISTRICT_LIST.filter(
                    (d) =>
                      (!body.isHomeworld || isEarthSpaceInfraDistrict(d.id)) &&
                      (d.id !== 'space_elevator' || Math.abs(cell.lat) <= 12)
                  ).map((def) => {
                    const needsDome = hostileOpenAir && isDistrictNonIndustrial(def.id) && !availDome;
                    const blockReason = isDistrictBlocked(def) ?? (needsDome ? 'Build a Pressurized Dome first' : null);
                    const techOk = !blockReason;
                    const localAvail = getAvailableResourcesForTile(state, body, cell, player.id);
                    const afford = canAffordAtTile(state, body, cell, player.id, def.cost);
                    return (
                      <div
                        key={def.id}
                        className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5">
                            <DistrictIcon district={def.id} size={12} className="text-signal" />
                            <span className="text-[11px] font-medium text-ink truncate">{def.label}</span>
                            {needsDome && (
                              <span className="text-[7.5px] font-mono text-warn uppercase">Dome</span>
                            )}
                          </div>
                          <ResourceCostStrip cost={def.cost} resources={localAvail} iconSize={10} />
                          <ResourceFlowStrip inputs={def.inputs} outputs={def.outputs} research={def.research} iconSize={10} />
                        </div>
                        <Button
                          size="xs"
                          variant={techOk && afford ? 'accent' : 'secondary'}
                          disabled={!techOk || !afford}
                          title={blockReason ?? def.description}
                          onClick={() =>
                            onQueueOrder({
                              kind: 'build_district',
                              bodyId: body.id,
                              cellId: cell.id,
                              district: def.id,
                            })
                          }
                        >
                          {!techOk ? <Lock className="size-3" /> : `${def.buildMonths}m`}
                        </Button>
                      </div>
                    );
                  })}
                </div>
                );
              })()}

              {/* Spaceport / Landing Pad Ship Launch Queue (collapse zero-g hulls!) */}
              {(cell.district === 'spaceport' || cell.district === 'landing_pad') && cell.ownerFactionId === player.id && (
                <div className="pt-2 border-t border-line flex flex-col gap-1">
                  <div className="zk-label">Launch Pad</div>
                  {SHIP_CLASS_LIST.filter((s) => s.canEnterAtmosphere).map((ship) => {
                    const orbAvail = getAvailableResourcesForBodyOrbital(state, body, player.id);
                    const afford = canAfford(orbAvail, ship.cost);
                    return (
                      <div
                        key={ship.id}
                        className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-medium text-ink">{ship.label}</span>
                            <Badge tone="ok" variant="soft">ATMO</Badge>
                          </div>
                          <ResourceCostStrip cost={ship.cost} resources={orbAvail} iconSize={10} />
                        </div>
                        <Button
                          size="xs"
                          variant={afford ? 'primary' : 'secondary'}
                          disabled={!afford}
                          onClick={() =>
                            onQueueOrder({
                              kind: 'build_ship',
                              bodyId: body.id,
                              shipClass: ship.id,
                            })
                          }
                        >
                          {ship.buildMonths ? `${Math.max(1, Math.round(ship.buildMonths * DAYS_PER_MONTH))}d` : '—'}
                        </Button>
                      </div>
                    );
                  })}

                  {/* Saved custom ship designs (surface-locked grayed out with TWR reason) */}
                  {state.shipDesigns.map((d) => {
                    const orbAvail = getAvailableResourcesForBodyOrbital(state, body, player.id);
                    const afford = canAfford(orbAvail, d.cost);
                    const buildMonths = SHIP_CLASSES[d.hullId].buildMonths;
                    const rawG = d.kinematics?.rawInitialAccelG ?? 0;
                    const safeG = getDesignSurfaceSafeAccelG(d, rawG);
                    const twr = evaluateSurfaceTwrCapability(rawG, d.canEnterAtmosphere, body.gravityG ?? 1.0, {
                      surfaceSafeAccelG: safeG,
                      hasOrbitalOnlyThruster: d.hasOrbitalOnlyThruster,
                    });
                    const surfaceOk = twr.canOperateOnSurface;
                    const ok = surfaceOk && afford;
                    return (
                      <div
                        key={d.id}
                        title={!surfaceOk ? (twr.surfaceBuildReason ?? undefined) : undefined}
                        className={
                          surfaceOk
                            ? 'rounded-sm border border-ok/35 bg-ok/8 px-2 py-1.5 flex flex-col gap-1'
                            : 'rounded-sm border border-line/70 bg-fill-1/50 opacity-60 px-2 py-1.5 flex flex-col gap-1'
                        }
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-medium text-ink truncate">{d.name}</span>
                              <Badge tone={surfaceOk ? 'ok' : 'signal'} variant="soft">
                                {surfaceOk ? d.badge : 'ORBITAL'}
                              </Badge>
                            </div>
                            <ResourceCostStrip cost={d.cost} resources={orbAvail} iconSize={10} />
                          </div>
                          <Button
                            size="xs"
                            variant={ok ? 'primary' : 'secondary'}
                            disabled={!ok}
                            title={!surfaceOk ? (twr.surfaceBuildReason ?? undefined) : undefined}
                            onClick={() =>
                              onQueueOrder({
                                kind: 'build_ship',
                                bodyId: body.id,
                                shipClass: d.hullId,
                                designId: d.id,
                              })
                            }
                          >
                            {!surfaceOk ? 'Orbital' : `${buildMonths}m`}
                          </Button>
                        </div>
                        {!surfaceOk && twr.surfaceBuildReason && (
                          <div
                            data-twr-lock-reason
                            className="font-mono text-[8px] text-amber-300/90 leading-snug"
                          >
                            {twr.surfaceBuildReason}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setShowLockedShips((v) => !v)}
                    className="flex items-center gap-1 text-[10px] font-mono text-ink-3 hover:text-ink py-1 cursor-pointer"
                  >
                    {showLockedShips ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
                    Requires Orbital Shipyard ({SHIP_CLASS_LIST.filter((s) => !s.canEnterAtmosphere).length})
                  </button>
                  {showLockedShips &&
                    SHIP_CLASS_LIST.filter((s) => !s.canEnterAtmosphere).map((ship) => (
                      <div
                        key={ship.id}
                        className="flex items-center justify-between px-2 py-1 rounded-sm border border-line/60 bg-fill-1/50 text-[10.5px] text-ink-3"
                      >
                        <span>{ship.label}</span>
                        <Badge tone="signal" variant="soft">{getHullBadge(ship.id)}</Badge>
                      </div>
                    ))}
                </div>
              )}
            </>
          );
        })()}

        {selection.kind === 'orbital' && (() => {
          const slot = body.orbitalZone.slots[selection.slotIndex];
          if (!slot) return null;
          const isOpen = !slot.ownerFactionId && !slot.construction;
          const hasShipyard = body.orbitalZone.slots.some(
            (s) => s.ownerFactionId === player.id && s.module === 'orbital_shipyard'
          );

          return (
            <>
              {isOpen ? (
                <div className="flex flex-col gap-1">
                  {ORBITAL_MODULE_LIST.map((mod) => {
                    const techOk = !mod.requiresTech || player.unlockedTechs.includes(mod.requiresTech);
                    const orbAvail = getAvailableResourcesForBodyOrbital(state, body, player.id);
                    const afford = canAfford(orbAvail, mod.cost);
                    return (
                      <div
                        key={mod.id}
                        className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5">
                            <StationRoleIcon role={mod.id} size={12} className="text-accent" />
                            <span className="text-[11px] font-medium text-ink truncate">{mod.label}</span>
                          </div>
                          <ResourceCostStrip cost={mod.cost} resources={orbAvail} iconSize={10} />
                          <ResourceFlowStrip inputs={mod.inputs} outputs={mod.outputs} research={mod.research} iconSize={10} />
                        </div>
                        <Button
                          size="xs"
                          variant={techOk && afford ? 'accent' : 'secondary'}
                          disabled={!techOk || !afford}
                          onClick={() =>
                            onQueueOrder({
                              kind: 'build_orbital',
                              bodyId: body.id,
                              slotIndex: slot.slotIndex,
                              module: mod.id,
                            })
                          }
                        >
                          {!techOk ? <Lock className="size-3" /> : `${mod.buildMonths}m`}
                        </Button>
                      </div>
                    );
                  })}

                  {/* Saved custom orbital station designs (Truss, Stanford Torus, O'Neill Cylinder) */}
                  {state.stationDesigns.filter((d) => d.chassis !== 'aerostat').length > 0 && (
                    <div className="pt-1.5 border-t border-line flex flex-col gap-1">
                      <span className="zk-label">Custom Templates</span>
                      {state.stationDesigns
                        .filter((d) => d.chassis !== 'aerostat')
                        .map((d) => {
                          const modKey = d.mappedModule as typeof ORBITAL_MODULE_LIST[number]['id'];
                          const orbAvail = getAvailableResourcesForBodyOrbital(state, body, player.id);
                          const afford = canAfford(orbAvail, d.cost);
                          const coreBadge =
                            d.chassis === 'oneill_cylinder'
                              ? "O'NEILL"
                              : d.chassis === 'stanford_torus'
                                ? 'TORUS'
                                : 'TRUSS';
                          return (
                            <div
                              key={d.id}
                              className="rounded-sm border border-signal/35 bg-signal/8 px-2 py-1.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <StationRoleIcon role={d.roleIcon} size={12} className="text-signal" />
                                  <span className="text-[11px] font-medium text-ink truncate">{d.name}</span>
                                  <Badge tone={d.habitat?.isHabitatColony ? 'ok' : 'accent'} variant="soft">
                                    {coreBadge}
                                  </Badge>
                                </div>
                                {d.habitat?.isHabitatColony && (
                                  <div className="font-mono text-[8.5px] text-ok">
                                    Cap {Math.round(d.habitat.popCap / 1000)}k · {Math.round(d.habitat.habitability * 100)}% Hab · {d.habitat.spinG.toFixed(2)}g
                                  </div>
                                )}
                                <ResourceCostStrip cost={d.cost} resources={orbAvail} iconSize={10} />
                              </div>
                              <Button
                                size="xs"
                                variant={afford ? 'primary' : 'secondary'}
                                disabled={!afford}
                                onClick={() =>
                                  onQueueOrder({
                                    kind: 'build_orbital',
                                    bodyId: body.id,
                                    slotIndex: slot.slotIndex,
                                    module: modKey,
                                    roleIcon: d.roleIcon,
                                    designName: d.name,
                                    designId: d.id,
                                    chassis: d.chassis,
                                    bays: [...d.bays],
                                    spinRadiusM: d.spinRadiusM,
                                    spinRpm: d.spinRpm,
                                  })
                                }
                              >
                                {d.buildMonths ? `${d.buildMonths}m` : 'Build'}
                              </Button>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {(slot.popCap ?? 0) >= 5_000 && (
                    <div className="rounded-sm border border-ok/40 bg-ok/10 px-2 py-1.5 font-mono text-[9px] flex items-center justify-between gap-2">
                      <span className="text-ok">
                        POP {(slot.population ?? 0).toLocaleString()} / {slot.popCap!.toLocaleString()}
                      </span>
                      <span className="text-ink-2">
                        {Math.round((slot.habitability ?? 0.6) * 100)}% Hab
                      </span>
                    </div>
                  )}
                  {slot.bays && slot.bays.length > 0 && (
                    <div className="font-mono text-[8.5px] text-ink-3 px-1">
                      Bays ({slot.bays.length}): {slot.bays.map((b) => b.replace(/_/g, ' ')).join(' · ')}
                    </div>
                  )}
                  {slot.expansion && (
                    <div className="rounded-sm border border-accent/45 bg-accent/12 px-2 py-1 font-mono text-[9px] text-accent flex items-center justify-between">
                      <span>Expanding → {slot.expansion.targetDesignName}</span>
                      <span>{slot.expansion.monthsRemaining}m</span>
                    </div>
                  )}
                  {slot.module && (
                    <div className="flex items-center gap-2 p-2 rounded-sm border border-line bg-fill-1">
                      <StationRoleIcon role={slot.roleIcon ?? slot.module} size={16} className="text-accent" />
                      <ResourceFlowStrip
                        inputs={ORBITAL_MODULES[slot.module].inputs}
                        outputs={ORBITAL_MODULES[slot.module].outputs}
                        research={ORBITAL_MODULES[slot.module].research}
                      />
                    </div>
                  )}
                  {slot.ownerFactionId === player.id && !slot.construction && !slot.expansion && onExpandStation && (
                    <Button
                      size="xs"
                      variant="accent"
                      onClick={() => onExpandStation(body.id, 'orbital', slot.slotIndex)}
                    >
                      Expand / Redesign Station
                    </Button>
                  )}
                  {hasShipyard && slot.module === 'orbital_shipyard' && slot.ownerFactionId === player.id && (
                    <div className="flex flex-col gap-1">
                      <span className="zk-label">Zero-G Shipyard</span>
                      {SHIP_CLASS_LIST.filter((s) => !s.canEnterAtmosphere && !s.isFtl).map((ship) => {
                        const gate = canBuildShipAtBody(ship.id, body, player.id);
                        const orbAvail = getAvailableResourcesForBodyOrbital(state, body, player.id);
                        const afford = canAfford(orbAvail, ship.cost);
                        return (
                          <div
                            key={ship.id}
                            className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] font-medium text-ink">{ship.label}</span>
                                <Badge tone="signal" variant="soft">{getHullBadge(ship.id)}</Badge>
                              </div>
                              <ResourceCostStrip cost={ship.cost} resources={orbAvail} iconSize={10} />
                            </div>
                            <Button
                              size="xs"
                              variant={gate.allowed && afford ? 'primary' : 'secondary'}
                              disabled={!gate.allowed || !afford}
                              onClick={() =>
                                onQueueOrder({
                                  kind: 'build_ship',
                                  bodyId: body.id,
                                  shipClass: ship.id,
                                })
                              }
                            >
                              {ship.buildMonths ? `${Math.max(1, Math.round(ship.buildMonths * DAYS_PER_MONTH))}d` : '—'}
                            </Button>
                          </div>
                        );
                      })}
                      {/* Saved custom orbital ship designs */}
                      {state.shipDesigns
                        .filter((d) => !d.canEnterAtmosphere && !d.isFtl)
                        .map((d) => {
                          const gate = canBuildShipAtBody(d.hullId, body, player.id);
                          const orbAvail = getAvailableResourcesForBodyOrbital(state, body, player.id);
                          const afford = canAfford(orbAvail, d.cost);
                          const buildMonths = SHIP_CLASSES[d.hullId].buildMonths;
                          return (
                            <div
                              key={d.id}
                              className="rounded-sm border border-signal/35 bg-signal/8 px-2 py-1.5 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[11px] font-medium text-ink truncate">{d.name}</span>
                                  <Badge tone="signal" variant="soft">{d.badge}</Badge>
                                </div>
                                <ResourceCostStrip cost={d.cost} resources={orbAvail} iconSize={10} />
                              </div>
                              <Button
                                size="xs"
                                variant={gate.allowed && afford ? 'primary' : 'secondary'}
                                disabled={!gate.allowed || !afford}
                                onClick={() =>
                                  onQueueOrder({
                                    kind: 'build_ship',
                                    bodyId: body.id,
                                    shipClass: d.hullId,
                                    designId: d.id,
                                  })
                                }
                              >
                                {buildMonths}m
                              </Button>
                            </div>
                          );
                        })}
                    </div>
                  )}
                  {slot.module === 'ftl_drydock' && slot.ownerFactionId === player.id && (
                    <div className="flex flex-col gap-1">
                      <span className="zk-label">FTL Mega-Drydock</span>
                      <div className="rounded-sm border border-accent/45 bg-accent/10 px-2 py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-medium text-ink">{SHIP_CLASSES.ftl_vessel.label}</span>
                            <Badge tone="accent" variant="soft">FTL ONLY</Badge>
                          </div>
                          <ResourceCostStrip cost={SHIP_CLASSES.ftl_vessel.cost} resources={getAvailableResourcesForBodyOrbital(state, body, player.id)} iconSize={10} />
                        </div>
                        <Button
                          size="xs"
                          variant={
                            !player.ftlProject && canAfford(getAvailableResourcesForBodyOrbital(state, body, player.id), SHIP_CLASSES.ftl_vessel.cost)
                              ? 'accent'
                              : 'secondary'
                          }
                          disabled={
                            Boolean(player.ftlProject) || !canAfford(getAvailableResourcesForBodyOrbital(state, body, player.id), SHIP_CLASSES.ftl_vessel.cost)
                          }
                          onClick={() =>
                            onQueueOrder({
                              kind: 'start_ftl_vessel',
                              bodyId: body.id,
                            })
                          }
                        >
                          {player.ftlProject
                            ? `${player.ftlProject.monthsRemaining}m`
                            : `${SHIP_CLASSES.ftl_vessel.buildMonths}m`}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          );
        })()}

        {selection.kind === 'aerostat' && (() => {
          const slot = body.aerostatSlots[selection.slotIndex];
          if (!slot) return null;
          const isOpen = access.canAerostat && !slot.ownerFactionId && !slot.construction;
          const customAeroDesigns = state.stationDesigns.filter((d) => d.chassis === 'aerostat');
          return (
            <div className="flex flex-col gap-1">
              {isOpen ? (
                <>
                  {AEROSTAT_MODULE_LIST.map((mod) => {
                    const orbAvail = getAvailableResourcesForBodyOrbital(state, body, player.id);
                    const afford = canAfford(orbAvail, mod.cost);
                    return (
                      <div
                        key={mod.id}
                        className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5">
                            <StationRoleIcon role={mod.id} size={12} className="text-signal" />
                            <span className="text-[11px] font-medium text-ink truncate">{mod.label}</span>
                          </div>
                          <ResourceCostStrip cost={mod.cost} resources={orbAvail} iconSize={10} />
                          <ResourceFlowStrip inputs={mod.inputs} outputs={mod.outputs} research={mod.research} iconSize={10} />
                        </div>
                        <Button
                          size="xs"
                          variant={afford ? 'accent' : 'secondary'}
                          disabled={!afford}
                          onClick={() =>
                            onQueueOrder({
                              kind: 'build_aerostat',
                              bodyId: body.id,
                              slotIndex: slot.slotIndex,
                              module: mod.id,
                            })
                          }
                        >
                          {mod.buildMonths}m
                        </Button>
                      </div>
                    );
                  })}
                  {customAeroDesigns.length > 0 && (
                    <div className="pt-1.5 border-t border-line flex flex-col gap-1">
                      <span className="zk-label">Custom Templates</span>
                      {customAeroDesigns.map((d) => {
                        const modKey = d.mappedModule as typeof AEROSTAT_MODULE_LIST[number]['id'];
                        const orbAvail = getAvailableResourcesForBodyOrbital(state, body, player.id);
                        const afford = canAfford(orbAvail, d.cost);
                        return (
                          <div
                            key={d.id}
                            className="rounded-sm border border-signal/35 bg-signal/8 px-2 py-1.5 flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <StationRoleIcon role={d.roleIcon} size={12} className="text-signal" />
                                <span className="text-[11px] font-medium text-ink truncate">{d.name}</span>
                              </div>
                              <ResourceCostStrip cost={d.cost} resources={orbAvail} iconSize={10} />
                            </div>
                            <Button
                              size="xs"
                              variant={afford ? 'primary' : 'secondary'}
                              disabled={!afford}
                              onClick={() =>
                                onQueueOrder({
                                  kind: 'build_aerostat',
                                  bodyId: body.id,
                                  slotIndex: slot.slotIndex,
                                  module: modKey,
                                  roleIcon: d.roleIcon,
                                  designName: d.name,
                                  designId: d.id,
                                  chassis: 'aerostat',
                                  bays: [...d.bays],
                                })
                              }
                            >
                              {d.buildMonths ? `${d.buildMonths}m` : 'Build'}
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </>
              ) : slot.module ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 p-2 rounded-sm border border-line bg-fill-1">
                    <StationRoleIcon role={slot.roleIcon ?? slot.module} size={16} className="text-signal" />
                    <ResourceFlowStrip
                      inputs={AEROSTAT_MODULES[slot.module].inputs}
                      outputs={AEROSTAT_MODULES[slot.module].outputs}
                      research={AEROSTAT_MODULES[slot.module].research}
                    />
                  </div>
                  {slot.ownerFactionId === player.id && !slot.construction && !slot.expansion && onExpandStation && (
                    <Button
                      size="xs"
                      variant="accent"
                      onClick={() => onExpandStation(body.id, 'aerostat', slot.slotIndex)}
                    >
                      Expand / Redesign Aerostat
                    </Button>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-ink-3 font-mono py-2 text-center">
                  {access.aerostatLockReason || 'Locked'}
                </div>
              )}
            </div>
          );
        })()}

        {selection.kind === 'fleets' && (() => {
          const selected = state.fleets.filter((f) => selection.fleetIds.includes(f.id));
          const speeds = selected.map((f) => {
            const fFaction = factionById[f.factionId] ?? null;
            const targetBody = f.targetBodyId ? bodyById[f.targetBodyId] ?? null : null;
            return {
              fleet: f,
              speedInfo: computeDynamicShipSpeed(f, fFaction, state.bodies, { targetBody }),
            };
          });
          const slowest = speeds.reduce(
            (min, cur) => (cur.speedInfo.effectiveSpeedAU < min.speedInfo.effectiveSpeedAU ? cur : min),
            speeds[0]
          );
          return (
            <div className="flex flex-col gap-1.5">
              {selected.length > 1 && slowest && (
                <div className="flex items-center justify-between px-2 py-1 rounded-sm border border-signal/30 bg-signal/10 font-mono text-[9.5px] text-signal">
                  <span>Slowest Hull: {slowest.fleet.name}</span>
                  <span>{formatSpeedAU(slowest.speedInfo.effectiveSpeedAU)}</span>
                </div>
              )}
              {selected.map((fl) => {
                const fFaction = factionById[fl.factionId] ?? null;
                const queuedMove = state.pendingOrders.find(
                  (o) => o.kind === 'move_fleet' && o.fleetId === fl.id
                );
                const liveEta = isFleetInTransit(fl) ? computeLiveRemainingEta(fl, state) : null;
                const targetBody = fl.targetBodyId ? bodyById[fl.targetBodyId] ?? null : null;
                const speedInfo =
                  liveEta?.breakdown ??
                  computeDynamicShipSpeed(fl, fFaction, state.bodies, { targetBody });
                const hasPenalty =
                  speedInfo.hullDamageFactor < 0.99 ||
                  speedInfo.supplyFactor < 0.99 ||
                  speedInfo.gravityWellFactor < 0.99;
                const hasBonus = speedInfo.techTraitFactor > 1.01;
                const modTag =
                  speedInfo.supplyFactor < 0.99
                    ? 'LOW FUEL'
                    : speedInfo.hullDamageFactor < 0.99
                      ? 'DMG'
                      : speedInfo.gravityWellFactor < 0.99
                        ? 'WELL'
                        : hasBonus
                          ? 'BOOST'
                          : null;

                let etaBadge: string | null = null;
                let destLabel: string = fl.bodyId
                  ? bodyById[fl.bodyId]?.name ?? fl.bodyId
                  : fl.spacePos
                    ? formatSpaceCoordLabel(fl.spacePos)
                    : 'Deep Space';

                if (liveEta) {
                  etaBadge = formatEtaBadge(liveEta.etaDays, liveEta.remainingDistanceAU);
                  destLabel = `→ ${fl.targetBodyId ? bodyById[fl.targetBodyId]?.name ?? 'Body' : formatSpaceCoordLabel(fl.targetSpacePos!)}`;
                } else if (queuedMove && queuedMove.kind === 'move_fleet') {
                  const tBody = queuedMove.targetBodyId ? bodyById[queuedMove.targetBodyId] ?? null : null;
                  const tSpace = !tBody ? queuedMove.targetSpacePos ?? null : null;
                  if (tBody || tSpace) {
                    const destAU = tBody ? getBodyCoordsAU(tBody, state.bodies) : tSpace!;
                    const est = computePreviewEta([fl], destAU, tBody, state);
                    etaBadge = formatEtaBadge(est.etaDays, est.distanceAU);
                    destLabel = `⇢ ${tBody ? tBody.name : formatSpaceCoordLabel(tSpace!)}`;
                  }
                }
                const hasRoute = Boolean(fl.waypoints.length > 0 || queuedMove);
                const checkBody =
                  targetBody ??
                  (queuedMove && queuedMove.kind === 'move_fleet' && queuedMove.targetBodyId
                    ? bodyById[queuedMove.targetBodyId] ?? null
                    : null) ??
                  (fl.bodyId ? bodyById[fl.bodyId] ?? null : null);
                const flDesign = fl.designId ? state.shipDesigns.find((d) => d.id === fl.designId) : undefined;
                const flSpec = getFleetPropulsionSpec(fl, flDesign, fFaction);
                const flRawG = flDesign?.kinematics?.rawInitialAccelG ?? deriveShipKinematics(flSpec).rawInitialAccelG;
                const flSafeG = getDesignSurfaceSafeAccelG(flDesign, flRawG);
                const checkHasOrbitalStation = Boolean(checkBody && hasOrbitalStation(checkBody, fl.factionId));
                const fleetLandingTwr =
                  checkBody && !checkBody.isGasOrIceGiant
                    ? evaluateSurfaceTwrCapability(flRawG, fl.canEnterAtmosphere, checkBody.gravityG ?? 1.0, {
                        hasOrbitalStation: checkHasOrbitalStation,
                        surfaceSafeAccelG: flSafeG,
                        hasOrbitalOnlyThruster: Boolean(flDesign?.hasOrbitalOnlyThruster),
                      })
                    : null;
                const showLandingWarn = Boolean(fleetLandingTwr && !fleetLandingTwr.canOperateOnSurface);

                return (
                  <div
                    key={fl.id}
                    className="rounded-sm border border-line bg-fill-1 px-2 py-1.5 flex flex-col gap-1 text-[10.5px]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-ink truncate">{fl.name}</div>
                        <div className="font-mono text-[9.5px] text-ink-3 truncate">{destLabel}</div>
                      </div>
                      <div className="flex items-center gap-2 font-mono text-[9.5px] shrink-0">
                        <span className="inline-flex items-center gap-0.5 text-ok"><Heart className="size-2.5" />{fl.hull}</span>
                        <span className="inline-flex items-center gap-0.5 text-danger"><Swords className="size-2.5" />{fl.attack}</span>
                        <span
                          className={`inline-flex items-center gap-0.5 ${hasPenalty ? 'text-warn' : hasBonus ? 'text-signal' : 'text-accent'}`}
                          title={`Base ${speedInfo.baseSpeedAU.toFixed(2)} × Hull ${speedInfo.hullDamageFactor.toFixed(2)} × Fuel ${speedInfo.supplyFactor.toFixed(2)} × Tech ${speedInfo.techTraitFactor.toFixed(2)} × Well ${speedInfo.gravityWellFactor.toFixed(2)}`}
                        >
                          <Gauge className="size-2.5" />
                          {formatSpeedAU(speedInfo.effectiveSpeedAU)}
                        </span>
                      </div>
                    </div>
                    {(etaBadge || hasRoute || modTag || showLandingWarn || (fl.passengerCapacity ?? 0) > 0) && (
                      <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-line/60">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {etaBadge && (
                            <span className="px-1.5 py-px rounded-[3px] bg-accent/15 border border-accent/40 font-mono text-[9px] text-accent">
                              ETA {etaBadge}
                            </span>
                          )}
                          {(fl.passengerCapacity ?? 0) > 0 && (
                            <span className="px-1.5 py-px rounded-[3px] bg-ok/15 border border-ok/40 font-mono text-[8.5px] text-ok">
                              Colonists: {Math.round(fl.passengerCapacity! / 1000)}K
                            </span>
                          )}
                          {showLandingWarn && fleetLandingTwr?.landingWarningShort && (
                            <span
                              data-fleet-landing-warning
                              title={fleetLandingTwr.landingWarning ?? undefined}
                              className={`px-1.5 py-px rounded-[3px] border font-mono text-[8px] ${
                                checkHasOrbitalStation
                                  ? 'bg-amber-500/15 border-amber-400/45 text-amber-300'
                                  : 'bg-danger/15 border-danger/45 text-danger'
                              }`}
                            >
                              {fleetLandingTwr.landingWarningShort}
                            </span>
                          )}
                          {modTag && (
                            <span className={`px-1 py-px rounded-[3px] font-mono text-[8px] border ${hasPenalty ? 'bg-warn/15 border-warn/40 text-warn' : 'bg-signal/15 border-signal/40 text-signal'}`}>
                              {modTag}
                            </span>
                          )}
                        </div>
                        {onClearFleetRoute && hasRoute && (
                          <button
                            type="button"
                            onClick={() => onClearFleetRoute(fl.id)}
                            className="font-mono text-[9px] text-ink-3 hover:text-danger cursor-pointer"
                          >
                            Clear Route
                          </button>
                        )}
                      </div>
                    )}
                    {fl.waypoints.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {fl.waypoints.map((wp, idx) => (
                          <span
                            key={`${fl.id}-wp-${idx}`}
                            className="px-1.5 py-px rounded-full bg-fill-2 border border-line font-mono text-[8.5px] text-ink-2"
                          >
                            {idx + 1}. {wp.kind === 'body' ? bodyById[wp.bodyId]?.name ?? wp.bodyId : `${wp.xAU.toFixed(1)}, ${wp.zAU.toFixed(1)} AU`}
                          </span>
                        ))}
                      </div>
                    )}
                    {fl.factionId === player.id && fl.colonizeMission?.holdingOrbit && onRerouteHoldingShip && (() => {
                      const hostBody = fl.bodyId ? bodyById[fl.bodyId] : null;
                      const altCells = hostBody
                        ? hostBody.voronoiCells
                            .filter((c) => !c.isOcean && !c.ownerFactionId && !c.pendingClaim)
                            .slice(0, 4)
                        : [];
                      return (
                        <div className="pt-1.5 border-t border-warn/40 flex flex-col gap-1">
                          <div className="text-[9px] font-mono text-warn">
                            Holding Orbit — {fl.colonizeMission.blockedCellName ?? 'tile'} claimed first
                          </div>
                          {altCells.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {altCells.map((ac) => (
                                <Button
                                  key={ac.id}
                                  size="xs"
                                  variant="secondary"
                                  onClick={() => onRerouteHoldingShip(fl.id, ac.id)}
                                >
                                  Reroute → {ac.name}
                                </Button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                    {fl.factionId === player.id && (() => {
                      const upg = evaluateFleetUpgrade(fl, state);
                      if (!upg.option) return null;
                      const opt = upg.option;
                      return (
                        <div className="pt-1.5 border-t border-line/60 flex items-center justify-between gap-2">
                          <div className="min-w-0 flex flex-col gap-0.5">
                            <span className="font-mono text-[9px] text-ink-2 inline-flex items-center gap-1 truncate">
                              <ArrowUpCircle className="size-3 text-ok shrink-0" />
                              {formatShipTier(fl.upgradeTier)} → {opt.label}
                              <span className="text-ok">+{opt.deltaHull} HP</span>
                            </span>
                            <ResourceCostStrip cost={opt.cost} resources={player.resources} iconSize={10} />
                          </div>
                          <Button
                            size="xs"
                            variant={upg.canExecuteNow ? 'primary' : 'secondary'}
                            disabled={!upg.canExecuteNow}
                            onClick={() =>
                              onQueueOrder({
                                kind: 'upgrade_ship',
                                fleetId: fl.id,
                                targetDesignId: opt.targetDesignId,
                              })
                            }
                          >
                            {upg.canExecuteNow ? 'Upgrade' : upg.reason ?? 'Locked'}
                          </Button>
                        </div>
                      );
                    })()}
                  </div>
                );
              })}
              {(onOpenShipyard || onOpenShipDesigner) && (
                <div className="flex gap-1.5 pt-0.5">
                  {onOpenShipyard && (
                    <Button
                      size="xs"
                      variant="accent"
                      icon={<Hammer className="size-3" />}
                      className="flex-1 justify-center"
                      onClick={() => onOpenShipyard(selected[0]?.bodyId ?? undefined, 'build')}
                    >
                      Build Ships
                    </Button>
                  )}
                  {onOpenShipDesigner && (
                    <Button
                      size="xs"
                      variant="secondary"
                      icon={<Rocket className="size-3" />}
                      className="flex-1 justify-center"
                      onClick={onOpenShipDesigner}
                    >
                      Design
                    </Button>
                  )}
                </div>
              )}
              <div className="font-mono text-[9.5px] text-ink-3 text-center pt-0.5">
                RMB Move Anywhere · Shift+RMB Chain Waypoint
              </div>
            </div>
          );
        })()}
      </div>
    </section>
  );
}
