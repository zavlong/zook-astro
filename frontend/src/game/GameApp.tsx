import { useCallback, useEffect, useRef, useState } from 'react';
import { Globe, Layers } from 'lucide-react';
import { cx } from '../core/utils/cx';
import { createInitialGameState } from './sim/initialState';
import { advanceMonth } from './sim/tickEngine';
import type { GameOrder, GameOrderDraft, GameState, TickMode } from './sim/types';
import { BodyInspectorPanel } from './ui/BodyInspectorPanel';
import { GameSurfaceGlobe3D } from './ui/GameSurfaceGlobe3D';
import { GameSystemOrrery3D } from './ui/GameSystemOrrery3D';
import { GameTopBar } from './ui/GameTopBar';
import { StrategyDrawer } from './ui/StrategyDrawer';
import { VictoryModal } from './ui/VictoryModal';

type CenterView = 'orrery' | 'surface';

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

  const handleQueueOrder = useCallback((order: GameOrderDraft) => {
    setState((prev) => {
      const player = prev.factions.find((f) => f.isPlayer)!;
      const newOrder = {
        ...order,
        id: `ord-${Date.now()}-${prev.pendingOrders.length}`,
        factionId: player.id,
      } as GameOrder;
      return {
        ...prev,
        pendingOrders: [...prev.pendingOrders, newOrder],
      };
    });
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

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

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
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [state.tickMode, handleCommitTurn]);

  return (
    <div className="zk-stage w-screen h-screen flex flex-col overflow-hidden bg-canvas text-ink">
      <GameTopBar
        state={state}
        isPlaying={isPlaying}
        speed={speed}
        tickProgress={tickProgress}
        onTogglePlay={() => setIsPlaying((p) => !p)}
        onChangeSpeed={setSpeed}
        onChangeMode={handleChangeMode}
        onCommitTurn={handleCommitTurn}
        onReset={() => handleReset(Date.now() % 100000)}
      />

      <main className="flex-1 flex min-h-0 overflow-hidden">
        <StrategyDrawer
          state={state}
          onQueueOrder={handleQueueOrder}
          onCancelOrder={handleCancelOrder}
          onSelectBody={handleSelectBody}
        />

        {/* Central Optical Stage: Orrery <-> Voronoi Surface */}
        <section className="relative flex-1 min-w-0 h-full overflow-hidden">
          <div className="absolute top-3 left-3 z-10 inline-flex items-center p-0.5 rounded-sm bg-glass-strong border border-rim backdrop-blur-md">
            <button
              type="button"
              onClick={() => setCenterView('orrery')}
              aria-pressed={centerView === 'orrery'}
              className={cx(
                'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs font-mono text-[10.5px] uppercase tracking-[0.06em] cursor-pointer transition-colors',
                centerView === 'orrery'
                  ? 'bg-accent/18 text-accent border border-accent/40'
                  : 'text-ink-2 hover:text-ink border border-transparent'
              )}
            >
              <Globe className="size-3.5" />
              System Map
            </button>
            <button
              type="button"
              onClick={() => setCenterView('surface')}
              aria-pressed={centerView === 'surface'}
              className={cx(
                'inline-flex items-center gap-1.5 h-7 px-2.5 rounded-xs font-mono text-[10.5px] uppercase tracking-[0.06em] cursor-pointer transition-colors',
                centerView === 'surface'
                  ? 'bg-signal/18 text-signal border border-signal/40'
                  : 'text-ink-2 hover:text-ink border border-transparent'
              )}
            >
              <Layers className="size-3.5" />
              {selectedBody.name} Surface
            </button>
          </div>

          {/* Last-tick toast strip when significant events occur */}
          {state.lastTickEvents.length > 0 && centerView === 'orrery' && (
            <div className="pointer-events-none absolute top-28 left-3 z-10 max-w-[280px] flex flex-col gap-1">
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

          {centerView === 'orrery' ? (
            <GameSystemOrrery3D
              state={state}
              isPlaying={isPlaying}
              speed={speed}
              tickProgress={tickProgress}
              selectedBodyId={selectedBody.id}
              onSelectBody={handleSelectBody}
              onOpenBodySurface={handleOpenSurface}
            />
          ) : (
            <GameSurfaceGlobe3D
              state={state}
              body={selectedBody}
              selectedCellId={selectedCellId}
              selectedAerostatSlot={selectedAerostatSlot}
              selectedOrbitalSlot={selectedOrbitalSlot}
              onSelectCell={setSelectedCellId}
              onSelectAerostatSlot={setSelectedAerostatSlot}
              onSelectOrbitalSlot={setSelectedOrbitalSlot}
            />
          )}
        </section>

        <BodyInspectorPanel
          state={state}
          body={selectedBody}
          selectedCellId={selectedCellId}
          selectedAerostatSlot={selectedAerostatSlot}
          selectedOrbitalSlot={selectedOrbitalSlot}
          onQueueOrder={handleQueueOrder}
          onOpenSurface={() => setCenterView('surface')}
        />
      </main>

      <VictoryModal
        state={state}
        dismissed={victoryDismissed}
        onContinue={() => setVictoryDismissed(true)}
        onNewCampaign={handleReset}
      />
    </div>
  );
}
