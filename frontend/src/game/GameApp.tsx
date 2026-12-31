import { useCallback, useEffect, useRef, useState } from 'react';
import { Minimize2 } from 'lucide-react';
import { cx } from '../core/utils/cx';
import { canFleetMoveToBody } from './sim/habitabilityRules';
import { createInitialGameState } from './sim/initialState';
import { advanceMonth } from './sim/tickEngine';
import type { GameOrder, GameOrderDraft, GameState, TickMode } from './sim/types';
import { BodyInspectorPanel } from './ui/BodyInspectorPanel';
import { GameSurfaceGlobe3D } from './ui/GameSurfaceGlobe3D';
import { GameSystemOrrery3D } from './ui/GameSystemOrrery3D';
import { GameTopBar, type CenterView } from './ui/GameTopBar';
import { StrategyDrawer } from './ui/StrategyDrawer';
import { VictoryModal } from './ui/VictoryModal';

const SPEED_MS: Record<1 | 2 | 4, number> = {
  1: 2400,
  2: 1150,
  4: 520,
};

export function GameApp() {
  const [state, setState] = useState<GameState>(() => createInitialGameState({ tickMode: 'wego' }));
  const [centerView, setCenterView] = useState<CenterView>('orrery');
  const [selectedBodyId, setSelectedBodyId] = useState<string>(() => state.homeworldId);
  const [selectedCellId, setSelectedCellId] = useState<string | null>(null);
  const [selectedAerostatSlot, setSelectedAerostatSlot] = useState<number | null>(null);
  const [selectedOrbitalSlot, setSelectedOrbitalSlot] = useState<number | null>(null);
  const [selectedFleetId, setSelectedFleetId] = useState<string | null>(null);

  const [strategyOpen, setStrategyOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [showUI, setShowUI] = useState(true);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [tickProgress, setTickProgress] = useState(0);
  const [victoryDismissed, setVictoryDismissed] = useState(false);

  const lastFrameRef = useRef<number | null>(null);
  const progressRef = useRef(0);
  const wegoSweepRef = useRef(false);

  const selectedBody =
    state.bodies.find((b) => b.id === selectedBodyId) ??
    state.bodies.find((b) => b.id === state.homeworldId) ??
    state.bodies[0];

  const handleSelectBody = useCallback((bodyId: string) => {
    setSelectedBodyId(bodyId);
    setSelectedCellId(null);
    setSelectedAerostatSlot(null);
    setSelectedOrbitalSlot(null);
  }, []);

  const handleOpenSurface = useCallback(
    (bodyId: string) => {
      handleSelectBody(bodyId);
      setCenterView('surface');
    },
    [handleSelectBody]
  );

  // Clear selection if a fleet was destroyed in combat
  useEffect(() => {
    if (selectedFleetId && !state.fleets.some((f) => f.id === selectedFleetId)) {
      setSelectedFleetId(null);
    }
  }, [state.fleets, selectedFleetId]);

  const handleQueueOrder = useCallback((order: GameOrderDraft) => {
    setState((prev) => {
      const player = prev.factions.find((f) => f.isPlayer)!;
      // Retargeting a fleet cleanly replaces any existing queued move for that fleet.
      const filtered =
        order.kind === 'move_fleet'
          ? prev.pendingOrders.filter(
              (o) => !(o.kind === 'move_fleet' && o.fleetId === order.fleetId)
            )
          : prev.pendingOrders;
      const newOrder = {
        ...order,
        id: `ord-${Date.now()}-${filtered.length}`,
        factionId: player.id,
      } as GameOrder;
      return {
        ...prev,
        pendingOrders: [...filtered, newOrder],
      };
    });
  }, []);

  const handleRightClickBody = useCallback(
    (bodyId: string) => {
      if (!selectedFleetId) return;
      const fleet = state.fleets.find((f) => f.id === selectedFleetId);
      const player = state.factions.find((f) => f.isPlayer);
      if (!fleet || !player || fleet.factionId !== player.id || fleet.targetBodyId) return;

      if (bodyId === fleet.bodyId) {
        setState((prev) => ({
          ...prev,
          pendingOrders: prev.pendingOrders.filter(
            (o) => !(o.kind === 'move_fleet' && o.fleetId === fleet.id)
          ),
        }));
        return;
      }

      const targetBody = state.bodies.find((b) => b.id === bodyId);
      if (!targetBody) return;
      if (!canFleetMoveToBody(fleet.shipClass, targetBody, 'orbit').allowed) return;

      handleQueueOrder({
        kind: 'move_fleet',
        fleetId: fleet.id,
        targetBodyId: bodyId,
        arrivalMode: 'orbit',
      });
    },
    [selectedFleetId, state.fleets, state.factions, state.bodies, handleQueueOrder]
  );

  const handleSelectFleetFromSidebar = useCallback((fleetId: string) => {
    setSelectedFleetId((prev) => (prev === fleetId ? null : fleetId));
    setCenterView('orrery');
  }, []);

  const handleCancelOrder = useCallback((orderId: string) => {
    setState((prev) => ({
      ...prev,
      pendingOrders: prev.pendingOrders.filter((o) => o.id !== orderId),
    }));
  }, []);

  const handleCommitTurn = useCallback(() => {
    if (wegoSweepRef.current) return;
    wegoSweepRef.current = true;
    const start = performance.now();
    const duration = 480;

    const step = (now: number) => {
      const raw = Math.min(1, (now - start) / duration);
      // Cubic ease-out fast-forward to next turn's calculated orbital positions.
      const eased = 1 - Math.pow(1 - raw, 3);
      setTickProgress(eased);
      if (raw < 1) {
        requestAnimationFrame(step);
      } else {
        setState((prev) => advanceMonth(prev));
        setTickProgress(0);
        wegoSweepRef.current = false;
      }
    };
    requestAnimationFrame(step);
  }, []);

  const handleChangeMode = useCallback((mode: TickMode) => {
    setIsPlaying(false);
    setTickProgress(0);
    progressRef.current = 0;
    lastFrameRef.current = null;
    setState((prev) => ({ ...prev, tickMode: mode }));
  }, []);

  const handleReset = useCallback((seed = 2000) => {
    setIsPlaying(false);
    setTickProgress(0);
    progressRef.current = 0;
    lastFrameRef.current = null;
    setVictoryDismissed(false);
    const fresh = createInitialGameState({ seed, tickMode: 'wego' });
    setState(fresh);
    setSelectedBodyId(fresh.homeworldId);
    setSelectedCellId(null);
    setSelectedAerostatSlot(null);
    setSelectedOrbitalSlot(null);
    setSelectedFleetId(null);
    setCenterView('orrery');
  }, []);

  // Unified RTwP fixed-timestep visual interpolation loop
  useEffect(() => {
    if (state.tickMode !== 'rtwp' || !isPlaying) {
      lastFrameRef.current = null;
      return;
    }

    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now;
      }
      const dt = Math.min(100, now - lastFrameRef.current);
      lastFrameRef.current = now;

      progressRef.current += dt / SPEED_MS[speed];
      if (progressRef.current >= 1) {
        progressRef.current -= 1;
        setState((prev) => advanceMonth(prev));
      }
      setTickProgress(progressRef.current);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [state.tickMode, isPlaying, speed]);

  // Keyboard shortcuts (Space, 1-3, Tab, U cinema mode, Esc/PageUp to exit Surface)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const hasModal = Boolean(document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]'));
      if (hasModal) return;

      if (centerView === 'surface' && (e.key === 'Escape' || e.key === 'PageUp')) {
        e.preventDefault();
        e.stopPropagation();
        setCenterView('orrery');
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (state.tickMode === 'rtwp') setIsPlaying((p) => !p);
        else handleCommitTurn();
      } else if (e.key === '1') {
        setSpeed(1);
      } else if (e.key === '2') {
        setSpeed(2);
      } else if (e.key === '3') {
        setSpeed(4);
      } else if (e.key === 'Tab') {
        e.preventDefault();
        setCenterView((v) => (v === 'orrery' ? 'surface' : 'orrery'));
      } else if (e.key === 'u' || e.key === 'U') {
        setShowUI((v) => !v);
      } else if (e.key === 'Escape') {
        setSelectedFleetId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [centerView, state.tickMode, handleCommitTurn]);

  const leftDrawerOpen = showUI && strategyOpen;
  const rightDrawerOpen = showUI && inspectorOpen;
  const leftInset = leftDrawerOpen ? 'calc(316px + 2 * var(--zk-hud-inset))' : 'var(--zk-hud-inset)';

  return (
    <div className="relative w-screen h-screen flex flex-col overflow-hidden bg-canvas text-ink">
      {showUI && (
        <GameTopBar
          state={state}
          centerView={centerView}
          selectedBodyName={selectedBody.name}
          isPlaying={isPlaying}
          speed={speed}
          tickProgress={tickProgress}
          strategyOpen={strategyOpen}
          inspectorOpen={inspectorOpen}
          onChangeView={setCenterView}
          onToggleStrategy={() => setStrategyOpen((v) => !v)}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onEnterCinema={() => setShowUI(false)}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onChangeSpeed={setSpeed}
          onChangeMode={handleChangeMode}
          onCommitTurn={handleCommitTurn}
          onReset={() => handleReset(Date.now() % 100000)}
        />
      )}

      {/* Full-bleed always-night spatial stage with floating smoked-obsidian GlassDrawers */}
      <main className="zk-stage relative flex-1 min-h-0 overflow-hidden">
        <div className="absolute inset-0">
          {centerView === 'orrery' ? (
            <GameSystemOrrery3D
              state={state}
              isPlaying={isPlaying}
              speed={speed}
              tickProgress={tickProgress}
              selectedBodyId={selectedBody.id}
              selectedFleetId={selectedFleetId}
              leftDrawerOpen={leftDrawerOpen}
              rightDrawerOpen={rightDrawerOpen}
              showUI={showUI}
              onSelectBody={handleSelectBody}
              onSelectFleet={setSelectedFleetId}
              onRightClickBody={handleRightClickBody}
              onCancelOrder={handleCancelOrder}
              onOpenBodySurface={handleOpenSurface}
            />
          ) : (
            <GameSurfaceGlobe3D
              state={state}
              body={selectedBody}
              selectedCellId={selectedCellId}
              selectedAerostatSlot={selectedAerostatSlot}
              selectedOrbitalSlot={selectedOrbitalSlot}
              leftDrawerOpen={leftDrawerOpen}
              rightDrawerOpen={rightDrawerOpen}
              showUI={showUI}
              onSelectCell={setSelectedCellId}
              onSelectAerostatSlot={setSelectedAerostatSlot}
              onSelectOrbitalSlot={setSelectedOrbitalSlot}
              onExitSurface={() => setCenterView('orrery')}
            />
          )}
        </div>

        <div aria-hidden className="zk-vignette opacity-55" />

        {/* Last-tick toast strip respecting open left drawer */}
        {showUI && state.lastTickEvents.length > 0 && centerView === 'orrery' && (
          <div
            className="pointer-events-none absolute top-[var(--zk-hud-inset)] z-20 max-w-[280px] flex flex-col gap-1 transition-[left] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
            style={{ left: leftInset }}
          >
            {state.lastTickEvents.slice(0, 2).map((ev) => (
              <div
                key={ev.id}
                className={cx(
                  'zk-glass px-2.5 py-1.5 text-[10.5px]',
                  ev.kind === 'skirmish' || ev.kind === 'depletion'
                    ? 'border-danger/45'
                    : ev.kind === 'voronoi_overflow' || ev.kind === 'orbital_split'
                      ? 'border-accent/45'
                      : 'border-rim'
                )}
              >
                <div className="font-medium text-ink">{ev.title}</div>
                <div className="text-ink-2 line-clamp-1">{ev.detail}</div>
              </div>
            ))}
          </div>
        )}

        <StrategyDrawer
          open={leftDrawerOpen}
          onOpenChange={setStrategyOpen}
          showHandle={showUI}
          state={state}
          selectedFleetId={selectedFleetId}
          onSelectFleet={handleSelectFleetFromSidebar}
          onQueueOrder={handleQueueOrder}
          onCancelOrder={handleCancelOrder}
          onSelectBody={(bodyId) => {
            handleSelectBody(bodyId);
            setCenterView('orrery');
          }}
        />

        <BodyInspectorPanel
          open={rightDrawerOpen}
          onOpenChange={setInspectorOpen}
          showHandle={showUI}
          state={state}
          body={selectedBody}
          selectedCellId={selectedCellId}
          selectedAerostatSlot={selectedAerostatSlot}
          selectedOrbitalSlot={selectedOrbitalSlot}
          onQueueOrder={handleQueueOrder}
          onOpenSurface={() => setCenterView('surface')}
          inSurfaceView={centerView === 'surface'}
          onExitSurface={() => setCenterView('orrery')}
        />
      </main>

      {!showUI && (
        <button
          type="button"
          onClick={() => setShowUI(true)}
          className="zk-night zk-hud-pill fixed top-3 right-3 z-50 !h-7 !pl-2.5 !pr-1.5 text-[10.5px] uppercase opacity-65 hover:opacity-100 hover:border-accent/45 hover:shadow-glow-solar transition-[opacity,box-shadow,border-color] cursor-pointer"
          title="Exit cinema mode (U)"
        >
          <Minimize2 className="size-3.5 text-accent" aria-hidden />
          Exit cinema
          <kbd className="px-1 rounded-xs border border-line text-[10px] leading-4 text-ink-3">U</kbd>
        </button>
      )}

      <VictoryModal
        state={state}
        dismissed={victoryDismissed}
        onContinue={() => setVictoryDismissed(true)}
        onNewCampaign={handleReset}
      />
    </div>
  );
}
