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

/**
 * Observatory home. Layers (back → front): 180k-star Milky Way canvas, optical vignette,
 * scroll layer with instrument strip, editorial hero, pipeline, sandboxes, telemetry.
 * The instrument strip is a single flex row so telemetry and the soundscape control can
 * never overlap; cinema mode is owned by the CommandBar.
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
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none bg-[radial-gradient(ellipse_at_50%_38%,transparent_40%,rgb(8_9_11/0.86)_100%)]"
      />

      <div className="absolute inset-0 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1200px] px-6 lg:px-10">
          {/* Instrument strip */}
          <div className="flex items-center justify-between gap-6 h-11 zk-hairline-b">
            <dl className="flex items-center gap-5 min-w-0 overflow-hidden whitespace-nowrap">
              {[
                ['RA', '17h 45m 40.0s'],
                ['DEC', '−29° 00′ 28″'],
                ['Target', 'Sgr A*'],
                ['FOV', '62°'],
              ].map(([k, v], i) => (
                <div key={k} className={`flex items-baseline gap-1.5 ${i > 1 ? 'hidden md:flex' : 'flex'}`}>
                  <dt className="zk-label">{k}</dt>
                  <dd className="zk-num text-[11px] text-ink-2">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="flex items-center gap-4 shrink-0">
              <span className="hidden lg:inline-flex items-center gap-1.5 zk-label">
                <span aria-hidden className="size-1.5 rounded-full bg-ok" />
                Instruments nominal
              </span>
              <Button
                variant="ghost"
                size="xs"
                icon={soundOn ? <Volume2 /> : <VolumeX />}
                aria-pressed={soundOn}
                onClick={toggleSound}
              >
                Soundscape {soundOn ? 'on' : 'off'}
              </Button>
            </div>
          </div>

          {/* Editorial hero */}
          <section className="relative isolate pt-[11vh] pb-16 max-w-[760px] zk-fade-up">
            {/* Scoped radial scrim behind the hero copy block only, keeping the galaxy crisp elsewhere. */}
            <div
              aria-hidden
              className="pointer-events-none absolute -inset-x-16 top-2 bottom-2 -z-10"
              style={{
                backgroundImage: [
                  'radial-gradient(ellipse 58% 48% at 38% 66%, rgb(8 9 11 / 0.86) 0%, rgb(8 9 11 / 0.54) 48%, transparent 100%)',
                  'radial-gradient(ellipse 68% 66% at 44% 52%, rgb(8 9 11 / 0.62) 0%, rgb(8 9 11 / 0.28) 56%, transparent 100%)',
                ].join(', '),
              }}
            />
            <p className="zk-label mb-6">Zook Astro · Precision universe observatory</p>
            <h1 className="font-display font-normal text-[clamp(44px,6.2vw,84px)] leading-[0.98] tracking-[-0.02em] text-ink">
              Chart a galaxy, <em className="italic text-ink-2">down to the soil</em> of a single world.
            </h1>
            <p className="mt-6 max-w-[540px] text-[15px] leading-relaxed text-ink-2">
              Four physically linked scales — galaxy, sector, star system and surface — each derived from the
              one above it. Zoom in with <kbd className="px-1 rounded-xs border border-line-strong text-[11px]">PgDn</kbd>,
              out with <kbd className="px-1 rounded-xs border border-line-strong text-[11px]">PgUp</kbd>.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Button variant="primary" size="lg" iconRight={<ArrowRight />} onClick={() => onSelectApp('galaxy-gen')}>
                Begin at the Galaxy
              </Button>
              <Button variant="secondary" size="lg" icon={<Compass />} onClick={() => shellCommands.startTour('shell')}>
                Take the 30-second tour
              </Button>
            </div>
          </section>

          <PipelineSection onSelect={onSelectApp} />
          <SandboxSection
            onSelect={onSelectApp}
            sectorPreviewRef={sectorPreviewRef}
            architectPreviewRef={architectPreviewRef}
          />

          {/* Telemetry strip */}
          <section aria-label="Engine telemetry" className="grid grid-cols-2 md:grid-cols-4 gap-6 py-8 border-t border-line">
            <TelemetryStat label="Hero starfield" value="180,000" unit="stars" hint="Custom point shader · additive" />
            <TelemetryStat label="Sectors per galaxy" value="2,500" hint="50 × 50 survey grid" />
            <TelemetryStat label="Scale span" value="10¹⁵" unit="×" hint="Galactic disk → planetary crust" />
            <TelemetryStat label="Hierarchy depth" value="4" unit="tiers" hint="Star → planet → moon → sub-moon" />
          </section>

          <footer className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 py-5 border-t border-line text-[11px] text-ink-3">
            <span>Zook Astro Observatory · data courtesy of NASA, ESA &amp; Kepler archives</span>
            <span className="zk-num">© 2026 · pair-programmed with Antigravity</span>
          </footer>
        </div>
      </div>
    </div>
  );
};
