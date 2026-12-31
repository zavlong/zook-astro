import { useState } from 'react';
import { ArrowLeft, Cloud, Layers, Orbit, Rocket, ShieldAlert, Waves } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { GlassDrawer } from '../../components/ui/GlassDrawer';
import { Tabs } from '../../components/ui/Tabs';
import { TelemetryStat } from '../../components/ui/TelemetryStat';
import {
  AEROSTAT_MODULE_LIST,
  computeStaticShippingTax,
  DISTRICT_LIST,
  DISTRICTS,
  ORBITAL_MODULE_LIST,
  ORBITAL_TIER_LABEL,
  RESOURCE_META,
  SHIP_CLASS_LIST,
} from '../sim/catalog';
import { canAfford } from '../sim/economyTick';
import {
  canBuildShipAtBody,
  evaluateBodyAccess,
  getHabitabilityEnvelope,
} from '../sim/habitabilityRules';
import type { GameOrderDraft, GameResourceKey, GameState, ResourceMap, WorldBody } from '../sim/types';

export interface BodyInspectorPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  showHandle: boolean;
  state: GameState;
  body: WorldBody;
  selectedCellId: string | null;
  selectedAerostatSlot: number | null;
  selectedOrbitalSlot: number | null;
  onQueueOrder: (order: GameOrderDraft) => void;
  onOpenSurface: () => void;
  inSurfaceView?: boolean;
  onExitSurface?: () => void;
}

type InspectorTab = 'colony' | 'orbital' | 'physics';

function formatCost(cost: Partial<ResourceMap>): string {
  return Object.entries(cost)
    .filter(([, v]) => (v ?? 0) > 0)
    .map(([k, v]) => `${v} ${RESOURCE_META[k as GameResourceKey].shortLabel}`)
    .join(' · ');
}

function formatFlow(map: Partial<ResourceMap>, prefix = ''): string {
  return Object.entries(map)
    .filter(([, v]) => (v ?? 0) > 0)
    .map(([k, v]) => `${prefix}${v} ${RESOURCE_META[k as GameResourceKey].shortLabel}`)
    .join(', ');
}

export function BodyInspectorPanel({
  open,
  onOpenChange,
  showHandle,
  state,
  body,
  selectedCellId,
  selectedAerostatSlot,
  selectedOrbitalSlot,
  onQueueOrder,
  onOpenSurface,
  inSurfaceView = false,
  onExitSurface,
}: BodyInspectorPanelProps) {
  const [tab, setTab] = useState<InspectorTab>('colony');
  const player = state.factions.find((f) => f.isPlayer)!;
  const homeBody = state.bodies.find((b) => b.id === state.homeworldId);
  const env = getHabitabilityEnvelope(
    state.homeworldTempK,
    state.homeworldPressureBar,
    player.unlockedTechs
  );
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

  const selectedCell =
    body.voronoiCells.find((c) => c.id === selectedCellId) ??
    body.voronoiCells.find((c) => !c.isOcean && !c.ownerFactionId) ??
    body.voronoiCells.find((c) => !c.isOcean) ??
    body.voronoiCells[0] ??
    null;

  const activeAeroSlot =
    selectedAerostatSlot !== null
      ? body.aerostatSlots[selectedAerostatSlot] ?? null
      : body.aerostatSlots.find((s) => !s.ownerFactionId) ?? body.aerostatSlots[0] ?? null;

  const activeOrbSlot =
    selectedOrbitalSlot !== null
      ? body.orbitalZone.slots[selectedOrbitalSlot] ?? null
      : body.orbitalZone.slots.find((s) => !s.ownerFactionId) ?? body.orbitalZone.slots[0] ?? null;

  const shareEntries = Object.entries(body.orbitalZone.controlShares).filter(([, s]) => s > 0.005);

  return (
    <GlassDrawer
      side="right"
      width={332}
      eyebrow={`${ORBITAL_TIER_LABEL[body.orbitalTier]} · ${body.surfaceTempK} K · ${body.pressureBar.toFixed(body.pressureBar < 1 ? 3 : 1)} bar`}
      title={
        <span className="flex items-center gap-2 min-w-0">
          <span
            className="size-2.5 rounded-full shrink-0"
            style={{ backgroundColor: body.colorHex }}
            aria-hidden
          />
          <span className="truncate">{body.name}</span>
          <Badge tone={access.canGround ? 'ok' : access.canAerostat ? 'accent' : 'warn'} variant="soft">
            {access.unlockActLabel}
          </Badge>
        </span>
      }
      open={open}
      onOpenChange={onOpenChange}
      showHandle={showHandle}
      handleLabel="Inspector"
      offsetTop="var(--zk-hud-inset)"
      offsetBottom="calc(var(--zk-hud-inset) + 48px)"
      className="[&>span:first-child]:bg-[linear-gradient(180deg,rgb(255_255_255/0.045),transparent_38%),rgb(6_10_18/0.86)]"
      actions={
        inSurfaceView && onExitSurface ? (
          <Button size="xs" variant="accent" icon={<ArrowLeft />} onClick={onExitSurface} title="Back to System Map (Esc / PageUp)">
            System
          </Button>
        ) : (
          <Button size="xs" variant="secondary" icon={<Layers />} onClick={onOpenSurface}>
            Surface
          </Button>
        )
      }
      bodyClassName="flex flex-col gap-3"
    >
      <Tabs<InspectorTab>
        aria-label="Body inspector sections"
        variant="segmented"
        size="sm"
        value={tab}
        onChange={setTab}
        idPrefix="inspector"
        className="w-full justify-between [&_button]:flex-1 [&_button]:justify-center [&_button]:px-1.5 [&_button]:text-[11px]"
        items={[
          { id: 'colony', label: 'Colony' },
          { id: 'orbital', label: 'Orbital' },
          { id: 'physics', label: 'Physics' },
        ]}
      />

      {tab === 'colony' && (
        <div className="flex flex-col gap-3">
          {selectedCell && !body.isGasOrIceGiant && (
            <section className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="zk-label">
                  {selectedCell.isOcean ? 'Ocean Tile' : 'Land Tile'}: {selectedCell.name}
                </span>
                <span className="font-mono text-[9.5px] text-ink-3">{selectedCell.climateTempK} K</span>
              </div>
              <div className="rounded-sm border border-line bg-fill-1 px-2.5 py-2 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-ink-2 flex items-center gap-1.5">
                    {selectedCell.isOcean && <Waves className="size-3 text-signal" />}
                    {selectedCell.biome}
                  </span>
                  {selectedCell.bonusResource && (
                    <span
                      className="font-mono text-[10px]"
                      style={{ color: RESOURCE_META[selectedCell.bonusResource].colorHex }}
                    >
                      +{Math.round((selectedCell.bonusMultiplier - 1) * 100)}% {RESOURCE_META[selectedCell.bonusResource].shortLabel}
                    </span>
                  )}
                </div>
                {selectedCell.district && (
                  <div className="mt-1 font-mono text-[10px] text-ok">
                    Built: {DISTRICTS[selectedCell.district].label} (1 district/tile cap)
                  </div>
                )}
                {selectedCell.construction && (
                  <div className="mt-1 font-mono text-[10px] text-accent">
                    Building: {DISTRICTS[selectedCell.construction.item].label} ({selectedCell.construction.monthsRemaining}m left)
                  </div>
                )}
              </div>

              {selectedCell.isOcean ? (
                <div className="rounded-sm border border-signal/35 bg-signal/8 p-2.5 text-[11px] text-ink-2 flex gap-2">
                  <Waves className="size-4 text-signal shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-ink">Oceanic Basin.</strong> Ground districts require continental land tiles. Select a land tile on the surface map or deploy orbital infrastructure overhead.
                  </span>
                </div>
              ) : !access.canGround ? (
                <div className="rounded-sm border border-warn/40 bg-warn/10 p-2.5 text-[11px] text-ink-2 flex gap-2">
                  <ShieldAlert className="size-4 text-warn shrink-0 mt-0.5" />
                  <span>{access.groundLockReason}</span>
                </div>
              ) : selectedCell.ownerFactionId || selectedCell.district || selectedCell.construction ? (
                <p className="text-[11px] text-ink-3 italic">
                  Tile already claimed or under construction. Select an empty land Voronoi cell on the surface map (contested simultaneous WEGO orders auto-slide into the nearest empty land neighbor).
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {DISTRICT_LIST.map((def) => {
                    const techOk = !def.requiresTech || player.unlockedTechs.includes(def.requiresTech);
                    const afford = canAfford(player.resources, def.cost);
                    return (
                      <div
                        key={def.id}
                        className="rounded-sm border border-line bg-fill-1 p-2 flex flex-col gap-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-medium text-ink">{def.label}</span>
                          <Button
                            size="xs"
                            variant={techOk && afford ? 'accent' : 'secondary'}
                            disabled={!techOk || !afford}
                            onClick={() =>
                              onQueueOrder({
                                kind: 'build_district',
                                bodyId: body.id,
                                cellId: selectedCell.id,
                                district: def.id,
                              })
                            }
                          >
                            Queue ({def.buildMonths}m)
                          </Button>
                        </div>
                        <div className="font-mono text-[9.5px] text-ink-3">{formatCost(def.cost)}</div>
                        <div className="text-[10.5px] text-ink-2">
                          {Object.keys(def.inputs).length > 0 && `In: ${formatFlow(def.inputs)} → `}
                          {Object.keys(def.outputs).length > 0 && `Out: ${formatFlow(def.outputs, '+')}`}
                          {def.research > 0 && ` · +${def.research} R&D`}
                        </div>
                        {!techOk && (
                          <span className="font-mono text-[9.5px] text-warn">Requires tech: {def.requiresTech}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {body.hasAerostatSweetSpot && activeAeroSlot && (
            <section className="flex flex-col gap-2 pt-2 border-t border-line">
              <div className="flex items-center gap-1.5 zk-label">
                <Cloud className="size-3 text-signal" />
                <span>Aerostat Deck #{activeAeroSlot.slotIndex + 1} (~1 bar)</span>
              </div>
              {!access.canAerostat ? (
                <div className="rounded-sm border border-warn/40 bg-warn/10 p-2 text-[11px] text-ink-2">
                  {access.aerostatLockReason}
                </div>
              ) : activeAeroSlot.ownerFactionId ? (
                <p className="text-[11px] text-ink-3">Slot already occupied. Select another empty cloud deck slot.</p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {AEROSTAT_MODULE_LIST.map((def) => {
                    const afford = canAfford(player.resources, def.cost);
                    return (
                      <div key={def.id} className="rounded-sm border border-line bg-fill-1 p-2 flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[12px] font-medium text-ink">{def.label}</span>
                          <Button
                            size="xs"
                            variant={afford ? 'accent' : 'secondary'}
                            disabled={!afford}
                            onClick={() =>
                              onQueueOrder({
                                kind: 'build_aerostat',
                                bodyId: body.id,
                                slotIndex: activeAeroSlot.slotIndex,
                                module: def.id,
                              })
                            }
                          >
                            Queue ({def.buildMonths}m)
                          </Button>
                        </div>
                        <div className="font-mono text-[9.5px] text-ink-3">{formatCost(def.cost)}</div>
                        <div className="text-[10.5px] text-ink-2">
                          Out: {formatFlow(def.outputs, '+')}
                          {def.research > 0 && ` · +${def.research} R&D`}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {tab === 'orbital' && (
        <div className="flex flex-col gap-3">
          <section className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="zk-label flex items-center gap-1">
                <Orbit className="size-3 text-accent" />
                Orbital Control Share
              </span>
              <span className="font-mono text-[9.5px] text-ink-3">Splits Output</span>
            </div>
            {shareEntries.length === 0 ? (
              <div className="h-2.5 rounded-full bg-fill-2 border border-line" />
            ) : (
              <>
                <div className="h-2.5 rounded-full overflow-hidden flex border border-line">
                  {shareEntries.map(([fId, share]) => {
                    const f = state.factions.find((x) => x.id === fId);
                    return (
                      <div
                        key={fId}
                        style={{
                          width: `${share * 100}%`,
                          backgroundColor: f?.colorHex ?? '#eaf1fb',
                        }}
                        title={`${f?.name ?? fId}: ${Math.round(share * 100)}%`}
                      />
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-2 text-[10px] font-mono">
                  {shareEntries.map(([fId, share]) => {
                    const f = state.factions.find((x) => x.id === fId);
                    return (
                      <span key={fId} style={{ color: f?.colorHex ?? '#eaf1fb' }}>
                        {f?.shortName ?? fId} {Math.round(share * 100)}%
                      </span>
                    );
                  })}
                </div>
              </>
            )}
          </section>

          <section className="flex flex-col gap-1.5 pt-2 border-t border-line">
            <span className="zk-label">
              Deploy Orbital Station {activeOrbSlot ? `(Slot #${activeOrbSlot.slotIndex + 1})` : ''}
            </span>
            {!activeOrbSlot || activeOrbSlot.ownerFactionId ? (
              <p className="text-[11px] text-ink-3">All orbital slots are occupied or select an empty slot on the surface view.</p>
            ) : (
              ORBITAL_MODULE_LIST.map((def) => {
                const techOk = !def.requiresTech || player.unlockedTechs.includes(def.requiresTech);
                const afford = canAfford(player.resources, def.cost);
                return (
                  <div key={def.id} className="rounded-sm border border-line bg-fill-1 p-2 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-medium text-ink">{def.label}</span>
                      <Button
                        size="xs"
                        variant={techOk && afford ? 'accent' : 'secondary'}
                        disabled={!techOk || !afford}
                        onClick={() =>
                          onQueueOrder({
                            kind: 'build_orbital',
                            bodyId: body.id,
                            slotIndex: activeOrbSlot.slotIndex,
                            module: def.id,
                          })
                        }
                      >
                        Queue ({def.buildMonths}m)
                      </Button>
                    </div>
                    <div className="font-mono text-[9.5px] text-ink-3">{formatCost(def.cost)}</div>
                    <p className="text-[10.5px] text-ink-2 leading-snug">{def.description}</p>
                  </div>
                );
              })
            )}
          </section>

          <section className="flex flex-col gap-1.5 pt-2 border-t border-line">
            <span className="zk-label flex items-center gap-1">
              <Rocket className="size-3 text-signal" />
              Ship Construction (Gravity-Well Rules)
            </span>
            {SHIP_CLASS_LIST.map((ship) => {
              const gate = canBuildShipAtBody(ship.id, body, player.id);
              const techOk = !ship.requiresTech || player.unlockedTechs.includes(ship.requiresTech);
              const afford = canAfford(player.resources, ship.cost);
              const canOrder = gate.allowed && techOk && afford && (ship.id !== 'ftl_vessel' || !player.ftlProject);
              return (
                <div key={ship.id} className="rounded-sm border border-line bg-fill-1 p-2 flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[12px] font-medium text-ink">{ship.label}</span>
                      <span className="ml-1.5 font-mono text-[9px] text-ink-3 uppercase">
                        {ship.isFtl ? 'DEEP-SPACE FTL' : ship.canEnterAtmosphere ? 'ATMO' : 'ZERO-G'}
                      </span>
                    </div>
                    <Button
                      size="xs"
                      variant={canOrder ? (ship.isFtl ? 'primary' : 'accent') : 'secondary'}
                      disabled={!canOrder}
                      onClick={() =>
                        ship.id === 'ftl_vessel'
                          ? onQueueOrder({ kind: 'start_ftl_vessel', bodyId: body.id })
                          : onQueueOrder({ kind: 'build_ship', bodyId: body.id, shipClass: ship.id })
                      }
                    >
                      Build ({ship.buildMonths}m)
                    </Button>
                  </div>
                  <div className="font-mono text-[9.5px] text-ink-3">{formatCost(ship.cost)}</div>
                  {!gate.allowed && <div className="text-[10px] text-warn">{gate.reason}</div>}
                  {!techOk && <div className="text-[10px] text-warn">Requires tech: {ship.requiresTech}</div>}
                </div>
              );
            })}
          </section>
        </div>
      )}

      {tab === 'physics' && (
        <div className="flex flex-col gap-3 text-[11.5px]">
          <section className="flex flex-col gap-2">
            <div className="zk-label">Habitability Envelope vs Homeworld</div>
            <div className="grid grid-cols-2 gap-2.5">
              <TelemetryStat
                size="sm"
                label="Surface Temp"
                value={body.surfaceTempK}
                unit="K"
                tone={access.canGround ? 'ok' : 'warn'}
                hint={`Range ${env.tempMinK}–${env.tempMaxK} K`}
              />
              <TelemetryStat
                size="sm"
                label="Pressure"
                value={body.pressureBar.toFixed(body.pressureBar < 1 ? 3 : 1)}
                unit="bar"
                hint={`Max ≤ ${env.maxPressureBar.toFixed(2)}`}
              />
              <TelemetryStat
                size="sm"
                label="Gravity"
                value={body.gravityG.toFixed(3)}
                unit="g"
                hint={`${body.densityGcm3.toFixed(2)} g/cm³`}
              />
              <TelemetryStat
                size="sm"
                label="Habitability"
                value={`${Math.round(body.baseHabitability * 100)}%`}
                tone="accent"
              />
            </div>
          </section>

          <section className="rounded-sm border border-line bg-fill-1 p-2.5">
            <div className="zk-label mb-1.5">Static System Shipping Tax</div>
            {body.isHomeworld ? (
              <p className="text-ok text-[11px]">Local Tier (Homeworld): negligible shipping tax (0 ICE / 0 PWR).</p>
            ) : (
              <div className="zk-num text-[11px] text-ink-2 space-y-1">
                <div>Gravity-Well Factor: <span className="text-ink">{tax.gravityWellFactor.toFixed(2)}</span></div>
                <div>Distance-Zone Tax: <span className="text-ink">{tax.distanceZoneTax.toFixed(2)}</span></div>
                <div>Propulsion Tech Discount: <span className="text-ok">-{tax.reductionPct}%</span></div>
                <div className="pt-1 border-t border-line text-accent">
                  Monthly Upkeep: -{tax.ice.toFixed(2)} ICE · -{tax.energy.toFixed(2)} PWR
                </div>
              </div>
            )}
          </section>

          {body.isHomeworld && (
            <section className="rounded-sm border border-warn/35 bg-warn/8 p-2.5">
              <div className="zk-label text-warn mb-1.5">Homeworld Depletion Curve</div>
              <div className="text-[11px] text-ink-2 mb-2">
                Phase: <span className="text-ink font-medium">{state.homeworldDepletion.phaseLabel}</span>
                <br />
                <span className="text-[10.5px] text-ink-3">Basic resources (food, water, silicates, metals) never deplete.</span>
              </div>
              {(
                [
                  ['Lanthanides', state.homeworldDepletion.lanthanideReserveFrac, '#f472b6'],
                  ['Actinides', state.homeworldDepletion.actinideReserveFrac, '#a3e635'],
                  ['Heavy Noble Gases', state.homeworldDepletion.nobleGasReserveFrac, '#fde047'],
                ] as const
              ).map(([label, frac, color]) => (
                <div key={label} className="mb-1.5 last:mb-0">
                  <div className="flex justify-between font-mono text-[10px]">
                    <span className="text-ink-2">{label}</span>
                    <span style={{ color }}>{Math.round(frac * 100)}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-fill-2 overflow-hidden mt-0.5">
                    <div className="h-full" style={{ width: `${frac * 100}%`, backgroundColor: color }} />
                  </div>
                </div>
              ))}
            </section>
          )}

          <section className="rounded-sm border border-line bg-fill-1 p-2.5">
            <div className="zk-label mb-1.5">Resource Deposit Richness</div>
            <div className="space-y-1.5">
              {Object.entries(body.depositRichness).map(([key, mult]) => {
                const meta = RESOURCE_META[key as GameResourceKey];
                return (
                  <div key={key} className="flex items-center gap-2">
                    <span className="w-10 font-mono text-[9.5px] text-ink-3">{meta.shortLabel}</span>
                    <div className="flex-1 h-1.5 rounded-full bg-fill-2 overflow-hidden">
                      <div
                        className="h-full"
                        style={{
                          width: `${Math.min(100, (mult / 2.5) * 100)}%`,
                          backgroundColor: meta.colorHex,
                        }}
                      />
                    </div>
                    <span className="w-8 text-right zk-num text-[10px] text-ink-2">{mult.toFixed(1)}×</span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </GlassDrawer>
  );
}
