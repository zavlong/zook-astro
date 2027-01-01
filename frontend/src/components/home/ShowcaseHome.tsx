import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Compass, Layers, Sparkles, Volume2, VolumeX } from 'lucide-react';
import type { ActiveAppMode } from '../../types/astrophysics';
import { Button, TelemetryStat } from '../ui';
import { shellCommands } from '../shell/shellEvents';
import { mountMilkyWayScene } from './milkyWayScene';
import { startAmbientSoundscape, type SoundscapeHandle } from './ambientSoundscape';
import { PipelineSection, SandboxSection } from './HomeSections';

interface Props {
  onSelectApp: (mode: ActiveAppMode) => void;
}

const KBD = 'px-1.5 py-px rounded-xs border border-rim bg-fill-1 text-[10.5px] text-ink zk-num';

/**
 * Home screen: full-bleed 3D spiral galaxy backdrop, title lockup, concise stats card,
 * and bottom portals (4 scales + Cell Designer).
 */
export const ShowcaseHome: React.FC<Props> = ({ onSelectApp }) => {
  const heroCanvasRef = useRef<HTMLDivElement>(null);
  const soundRef = useRef<SoundscapeHandle | null>(null);
  const [soundOn, setSoundOn] = useState(false);

  useEffect(() => {
    if (!heroCanvasRef.current) return;
    return mountMilkyWayScene(heroCanvasRef.current);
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

      <div className="absolute inset-0 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1400px] min-h-full flex flex-col px-8 lg:px-12 pt-[var(--zk-commandbar-h)]">
          {/* Top bar controls */}
          <div className="flex items-center justify-end gap-4 pt-5">
            <a
              href="?splatDebug=1"
              title="Open the 3D Gaussian Splatting sandbox"
              className="zk-hud-pill uppercase cursor-pointer hover:text-accent hover:border-accent/45 transition-colors [&_svg]:size-3.5"
            >
              <Layers aria-hidden />
              Splatbox
            </a>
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

          {/* Title lockup + summary card */}
          <section className="flex-1 flex items-center gap-10 py-10 min-h-[380px]">
            <div className="relative isolate max-w-[720px] zk-fade-up">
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
                Zook Astro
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
                Explore a full galaxy down to individual worlds. Move between scales with{' '}
                <kbd className={KBD}>PgDn</kbd> and <kbd className={KBD}>PgUp</kbd>.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button variant="primary" size="lg" iconRight={<ArrowRight />} onClick={() => onSelectApp('galaxy-gen')}>
                  Launch galaxy map
                </Button>
                <Button
                  variant="accent"
                  size="lg"
                  icon={<Sparkles />}
                  onClick={() => shellCommands.openNewGame()}
                >
                  New Campaign
                </Button>
                <Button
                  variant="secondary"
                  size="lg"
                  icon={<Compass className="text-signal" />}
                  onClick={() => shellCommands.startTour('shell')}
                >
                  <span className="zk-num normal-case text-signal">30s</span> Tour
                </Button>
              </div>
            </div>

            <aside
              aria-label="At a glance"
              className="hidden xl:grid ml-auto w-[240px] shrink-0 grid-cols-1 gap-4 p-4 zk-overlay-panel zk-corner-ticks zk-fade-up"
            >
              <div className="flex items-center justify-between">
                <span className="zk-label !text-signal">At a glance</span>
                <span aria-hidden className="size-1.5 rounded-full bg-signal shadow-[0_0_6px_var(--zk-signal)] zk-beacon" />
              </div>
              <span aria-hidden className="zk-hairline-glow -mt-2" />
              <TelemetryStat label="Stars" value="75,000" hint="Live 3D spiral galaxy" />
              <TelemetryStat label="Sectors" value="2,500" hint="50 × 50 regional grid" />
              <TelemetryStat label="Scales" value="4" unit="views" tone="accent" hint="Galaxy to planet surface" />
            </aside>
          </section>

          {/* Bottom portal dock */}
          <div className="grid grid-cols-1 xl:grid-cols-[4fr_1.35fr] gap-x-6 gap-y-5 pb-4">
            <PipelineSection onSelect={onSelectApp} />
            <SandboxSection onSelect={onSelectApp} />
          </div>

          <footer className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1 pb-5 pt-1 text-[10.5px] text-ink-3">
            <span>Zook Astro</span>
            <span className="zk-num">© 2026</span>
          </footer>
        </div>
      </div>
    </div>
  );
};
