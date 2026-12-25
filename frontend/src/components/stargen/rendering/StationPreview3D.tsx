/**
 * Zook Astro — Interactive 3D Orbital Station Showcase Viewport
 *
 * Pure rendering wrapper for ColonyStatusModal: displays the exact 3D station
 * model orbiting a stylized starfield backdrop tinted by the host world and
 * empire livery, with OrbitControls rotation & zoom on WebGPU/WebGL2.
 */

import React, { useEffect, useMemo } from 'react';
import { OrbitControls } from '@react-three/drei';
import { WebGPUCanvas, createInstancedStarfield } from '../../../core/rendering/webgpu';
import { Badge } from '../../ui';
import type { ColonyDesignation } from '../../../core/data/empireData';
import { OrbitalStationShowcaseModel } from './OrbitalStation3D';
import { deriveStationVisualProfile } from './stationArchitectureProfile';

export interface StationPreview3DProps {
  designation: ColonyDesignation;
  empireColor: string;
  stationArchetype: string;
  hostColorHex: string;
  seed?: number;
  population?: number;
  techTier?: number;
  techLevel?: number;
}

const BackdropStars: React.FC<{ seed: number }> = ({ seed }) => {
  const starfield = useMemo(() => {
    const count = 160;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    let s = (seed * 2654435761) >>> 0;
    const rnd = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const r = 10 + rnd() * 14;
      const th = rnd() * Math.PI * 2;
      const ph = Math.acos(2 * rnd() - 1);
      positions[i * 3] = r * Math.sin(ph) * Math.cos(th);
      positions[i * 3 + 1] = r * Math.cos(ph);
      positions[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      const b = 0.72 + rnd() * 0.28;
      colors[i * 3] = b * 0.88;
      colors[i * 3 + 1] = b * 0.92;
      colors[i * 3 + 2] = b;
      sizes[i] = 0.9 + rnd() * 1.1;
    }
    const sf = createInstancedStarfield({
      positions,
      colors,
      sizes,
      count,
      style: 'soft-glow',
      opacity: 0.85,
      distanceScale: 16,
      minDistance: 4,
      minPixelSize: 1.5,
      maxPixelSize: 4.5,
    });
    sf.sprite.frustumCulled = false;
    return sf;
  }, [seed]);

  useEffect(() => () => starfield.dispose(), [starfield]);

  return <primitive object={starfield.sprite} raycast={() => null} />;
};

export const StationPreview3D: React.FC<StationPreview3DProps> = React.memo(
  ({
    designation,
    empireColor,
    stationArchetype,
    hostColorHex,
    seed = 1,
    population,
    techTier,
    techLevel,
  }) => {
    const emp = empireColor || '#e3a849';
    const host = hostColorHex || '#8db7dc';
    const profile = useMemo(
      () => deriveStationVisualProfile({ designation, population, techTier, techLevel }),
      [designation, population, techTier, techLevel]
    );

    return (
      <div
        className="relative h-56 sm:h-60 rounded-md overflow-hidden bg-canvas border border-line-strong select-none zk-night"
        style={{
          backgroundImage: `radial-gradient(circle at 75% 88%, ${host}26 0%, transparent 52%), radial-gradient(circle at 22% 18%, ${emp}1c 0%, transparent 45%)`,
        }}
      >
        <WebGPUCanvas
          camera={{ position: [2.15, 1.15, 2.35], fov: 36 }}
          dpr={[1, 1.5]}
          antialias
          alpha
        >
          <BackdropStars seed={seed} />
          <OrbitalStationShowcaseModel
            designation={designation}
            empireColor={emp}
            seed={seed}
            population={population}
            techTier={techTier}
            techLevel={techLevel}
          />
          <OrbitControls
            enablePan={false}
            enableDamping
            dampingFactor={0.08}
            minDistance={1.6}
            maxDistance={4.8}
          />
        </WebGPUCanvas>

        {/* Top-left label */}
        <div className="pointer-events-none absolute top-2.5 left-2.5 zk-overlay-panel px-2 py-0.5">
          <span className="zk-label text-ink-2">3D Orbital Station</span>
        </div>

        {/* Top-right size class & tech era badge */}
        <div className="pointer-events-none absolute top-2.5 right-2.5">
          <Badge tone="neutral" variant="outline" className="bg-overlay backdrop-blur-md">
            <span className="zk-num">
              {profile.sizeClassLabel} &middot; T{profile.techTier} {profile.eraLabel}
            </span>
          </Badge>
        </div>

        {/* Bottom captions */}
        <div className="pointer-events-none absolute bottom-2 left-2.5 right-2.5 flex items-end justify-between gap-2 text-[11px]">
          <span className="zk-overlay-panel px-2 py-0.5 text-ink-2 truncate">
            {stationArchetype}
          </span>
          <span className="text-ink-3 shrink-0 hidden sm:inline">Drag to rotate</span>
        </div>
      </div>
    );
  }
);

StationPreview3D.displayName = 'StationPreview3D';
