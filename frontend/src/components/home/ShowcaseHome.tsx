import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Compass, Volume2, VolumeX } from 'lucide-react';
import type { ActiveAppMode } from '../../types/astrophysics';
import { Button, TelemetryStat } from '../ui';
import { shellCommands } from '../shell/shellEvents';
import { mountMilkyWayScene } from './milkyWayScene';
import { mountSectorPreview, mountArchitectPreview } from './previewScenes';
import { startAmbientSoundscape, type SoundscapeHandle } from './ambientSoundscape';
import { PipelineSection, SandboxSection } from './HomeSections';

interface Props {
  onSelectApp: (mode: ActiveAppMode) => void;
}

const COORDS: Array<[string, string]> = [
  ['RA', '17h 45m 40.0s'],
  ['DEC', '−29° 00′ 28″'],
  ['TGT', 'Sgr A*'],
  ['FOV', '62°'],
];

const KBD = 'px-1.5 py-px rounded-xs border border-rim bg-fill-1 text-[10.5px] text-ink zk-num';

/** Viewfinder brackets + side scale ladders framing the full viewport (purely decorative). */
function ViewportReticle() {
  const bracket = 'absolute size-6 border-signal/45';
  const ladder = {
    background: 'repeating-linear-gradient(180deg, rgb(148 197 255 / 0.35) 0 1px, transparent 1px 9px)',
    maskImage: 'linear-gradient(180deg, transparent, black 20%, black 80%, transparent)',
  } as const;
  return (
    <div aria-hidden className="pointer-events-none absolute inset-x-4 bottom-4 top-[calc(var(--zk-commandbar-h)+12px)]">
      <span className={`${bracket} left-0 top-0 border-l border-t`} />
      <span className={`${bracket} right-0 top-0 border-r border-t`} />
      <span className={`${bracket} left-0 bottom-0 border-l border-b`} />
      <span className={`${bracket} right-0 bottom-0 border-r border-b`} />
      <span className="hidden md:block absolute left-0 top-1/2 -translate-y-1/2 h-40 w-2" style={ladder} />
      <span className="hidden md:block absolute right-0 top-1/2 -translate-y-1/2 h-40 w-2" style={ladder} />
    </div>
  );
}

/**
 * Astrogation home. Layers (back → front): full-bleed 180k-star WebGPU Milky Way, cinematic
 * edge vignette, viewport reticle, then one scroll layer: instrument header → title lockup +
 * telemetry HUD → bottom glass dock (4 pipeline portals + 3 sandbox portals).
 * The CommandBar floats over this view (AppShell `floatingDeck`), hence the top padding.
 */
export const ShowcaseHome: React.FC<Props> = ({ onSelectApp }) => {
  const heroCanvasRef = useRef<HTMLDivElement>(null);
  const sectorPreviewRef = useRef<HTMLDivElement>(null);
  const architectPreviewRef = useRef<HTMLDivElement>(null);
  const soundRef = useRef<SoundscapeHandle | null>(null);
  const [soundOn, setSoundOn] = useState(false);

  useEffect(() => {
    const disposers: Array<() => void> = [];
    if (heroCanvasRef.current) disposers.push(mountMilkyWayScene(heroCanvasRef.current));
    if (sectorPreviewRef.current) disposers.push(mountSectorPreview(sectorPreviewRef.current));
    if (architectPreviewRef.current) disposers.push(mountArchitectPreview(architectPreviewRef.current));
    return () => disposers.forEach((d) => d());
  }, []);

  useEffect(() => () => soundRef.current?.stop(), []);

  const toggleSound = () => {
    if (soundRef.current) {
      soundRef.current.stop();
      soundRef.current = null;
      setSoundOn(false);
    } else {
      soundRef.current = startAmbientSoundscape();
      setSoundOn(Boolean(soundRef.current));
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-canvas text-ink">
      <div ref={heroCanvasRef} aria-hidden className="absolute inset-0 pointer-events-none" />
      <div aria-hidden className="zk-vignette" />
      <ViewportReticle />

      <div className="absolute inset-0 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1400px] min-h-full flex flex-col px-8 lg:px-12 pt-[var(--zk-commandbar-h)]">
          {/* Instrument header */}
          <div className="flex items-center justify-between gap-4 pt-5">
            <dl className="zk-hud-pill !gap-0 !px-1 min-w-0 overflow-hidden">
              {COORDS.map(([k, v], i) => (
                <div
                  key={k}
                  className={`items-baseline gap-1.5 px-2.5 ${i > 0 ? 'border-l border-line' : ''} ${i > 1 ? 'hidden md:flex' : 'flex'}`}
                >
                  <dt className="text-[9.5px] text-ink-3 tracking-[0.12em]">{k}</dt>
                  <dd className={`zk-num text-[11px] ${k === 'TGT' ? 'text-accent' : 'text-signal'}`}>{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex items-center gap-2 shrink-0">
              <span className="zk-hud-pill hidden lg:inline-flex uppercase">
                <span aria-hidden className="size-1.5 rounded-full bg-ok shadow-[0_0_6px_var(--zk-ok)] zk-beacon" />
                Instruments nominal
              </span>
              <button
                type="button"
                aria-pressed={soundOn}
                onClick={toggleSound}
                className="zk-hud-pill uppercase cursor-pointer hover:text-ink hover:border-signal/45 aria-pressed:text-signal aria-pressed:border-signal/45 transition-colors [&_svg]:size-3.5"
              >
                {soundOn ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
                Soundscape {soundOn ? 'on' : 'off'}
              </button>
            </div>
          </div>

          {/* Title lockup + telemetry HUD */}
          <section className="flex-1 flex items-center gap-10 py-10 min-h-[380px]">
            <div className="relative isolate max-w-[720px] zk-fade-up">
              {/* Soft scoped scrim for legibility — no box, stars stay visible. */}
              <div
                aria-hidden
                className="pointer-events-none absolute -left-40 -right-24 -inset-y-20 -z-10"
                style={{
                  backgroundImage:
                    'radial-gradient(ellipse 58% 52% at 34% 56%, rgb(3 6 13 / 0.78) 0%, rgb(3 6 13 / 0.5) 45%, rgb(3 6 13 / 0.18) 72%, transparent 100%)',
                }}
              />
              <p className="zk-label !text-signal flex items-center gap-2.5 mb-5">
                <span aria-hidden className="h-px w-10 bg-[linear-gradient(90deg,transparent,var(--zk-signal))]" />
                Zook Astro · Astrogation console
              </p>
              <h1 className="font-display text-ink">
                <span className="block uppercase font-semibold text-[clamp(46px,6.4vw,96px)] leading-[0.9] tracking-[-0.035em] [text-shadow:0_0_48px_rgb(88_196_255/0.18)]">
                  Chart the
                  <br />
                  galaxy<span className="text-accent [text-shadow:0_0_24px_rgb(245_184_76/0.6)]">.</span>
                </span>
                <span className="block mt-4 font-normal text-[clamp(20px,2.3vw,32px)] leading-tight tracking-[-0.015em] text-ink/85 [text-shadow:0_1px_18px_rgb(3_6_13/0.9)]">
                  Down to the soil of a single world.
                </span>
              </h1>
              <p className="mt-6 max-w-[520px] text-[14.5px] leading-relaxed text-ink-2 [text-shadow:0_1px_12px_rgb(3_6_13/0.95)]">
                Four physically linked scales — galaxy, sector, star system and surface — each derived from the
                one above it. Zoom in with <kbd className={KBD}>PgDn</kbd>, out with <kbd className={KBD}>PgUp</kbd>.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button variant="primary" size="lg" iconRight={<ArrowRight />} onClick={() => onSelectApp('galaxy-gen')}>
                  Launch galaxy map
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  icon={<Compass className="text-signal" />}
                  onClick={() => shellCommands.startTour('shell')}
                >
                  <span className="zk-num normal-case text-signal">30s</span> System tour
                </Button>
              </div>
            </div>

            <aside
              aria-label="Engine telemetry"
              className="hidden xl:grid ml-auto w-[248px] shrink-0 grid-cols-1 gap-4 p-4 zk-overlay-panel zk-corner-ticks zk-fade-up"
            >
              <div className="flex items-center justify-between">
                <span className="zk-label !text-signal">Engine telemetry</span>
                <span aria-hidden className="size-1.5 rounded-full bg-signal shadow-[0_0_6px_var(--zk-signal)] zk-beacon" />
              </div>
              <span aria-hidden className="zk-hairline-glow -mt-2" />
              <TelemetryStat label="Hero starfield" value="75,000" unit="stars" hint="WebGPU instanced billboards · additive" />
              <TelemetryStat label="Sectors / galaxy" value="2,500" hint="50 × 50 survey grid" />
              <TelemetryStat label="Scale span" value="10¹⁵" unit="×" tone="accent" hint="Galactic disk → planetary crust" />
              <TelemetryStat label="Hierarchy depth" value="4" unit="tiers" hint="Star → planet → moon → sub-moon" />
            </aside>
          </section>

          {/* Bottom portal dock */}
          <div className="grid grid-cols-1 xl:grid-cols-[4fr_3fr] gap-x-6 gap-y-5 pb-4">
            <PipelineSection onSelect={onSelectApp} />
            <SandboxSection
              onSelect={onSelectApp}
              sectorPreviewRef={sectorPreviewRef}
              architectPreviewRef={architectPreviewRef}
            />
          </div>

          <footer className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1 pb-5 pt-1 text-[10.5px] text-ink-3">
            <span>Zook Astro Observatory · data courtesy of NASA, ESA &amp; Kepler archives</span>
            <span className="zk-num">© 2026 · pair-programmed with Antigravity</span>
          </footer>
        </div>
      </div>
    </div>
  );
};
