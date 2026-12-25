/**
 * Zook Astro — Interactive 3D Orbital Station Showcase Viewport
 *
 * Pure rendering wrapper for ColonyStatusModal: displays the exact 3D station
 * model orbiting a stylized starfield backdrop tinted by the host world and
 * empire livery, with OrbitControls rotation & zoom.
 */

import React, { useEffect, useMemo } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { ColonyDesignation, SectorEmpire } from '../../../core/generation/empireGen';
import { createWebGPURenderer } from '../../../core/rendering/webgpuRenderer';
import { OrbitalStationShowcaseModel } from './OrbitalStation3D';
import { deriveStationVisualProfile } from './stationArchitectureProfile';

export interface StationPreview3DProps {
  designation: ColonyDesignation;
  empireColor: string;
  empire?: SectorEmpire | null;
  stationArchetype: string;
  hostColorHex: string;
  seed?: number;
  population?: number;
  techTier?: number;
  techLevel?: number;
}

const BackdropStars: React.FC<{ seed: number }> = ({ seed }) => {
  const geo = useMemo(() => {
    const count = 160;
    const positions = new Float32Array(count * 3);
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
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    return g;
  }, [seed]);

  useEffect(() => () => geo.dispose(), [geo]);

  return (
    <points geometry={geo}>
      <pointsMaterial color="#cbd5e1" size={0.075} sizeAttenuation transparent opacity={0.85} />
    </points>
  );
};

export const StationPreview3D: React.FC<StationPreview3DProps> = React.memo(
  ({
    designation,
    empireColor,
    empire,
    stationArchetype,
    hostColorHex,
    seed = 1,
    population,
    techTier,
    techLevel,
  }) => {
    const emp = empireColor || '#22d3ee';
    const host = hostColorHex || '#38bdf8';
    const profile = useMemo(
      () => deriveStationVisualProfile({ designation, population, techTier, techLevel, empire, seed }),
      [designation, population, techTier, techLevel, empire, seed]
    );

    return (
      <div
        className="relative h-56 sm:h-60 rounded-xl overflow-hidden bg-[#040812] border select-none"
        style={{
          borderColor: `${emp}45`,
          backgroundImage: `radial-gradient(circle at 75% 88%, ${host}33 0%, transparent 52%), radial-gradient(circle at 22% 18%, ${emp}22 0%, transparent 45%)`,
        }}
      >
        <Canvas
          camera={{
            position: profile.isMilitary ? [2.75, 1.45, 2.95] : [2.15, 1.15, 2.35],
            fov: 36,
          }}
          dpr={[1, 2]}
          gl={createWebGPURenderer({ antialias: true, alpha: true })}
        >
          <BackdropStars seed={seed} />
          <OrbitalStationShowcaseModel
            designation={designation}
            empireColor={emp}
            empire={empire}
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
            maxDistance={5.8}
          />
        </Canvas>

        {/* Top badges row (non-overlapping on Megastructure titles) */}
        <div className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1.5">
          <div className="px-2 py-0.5 rounded-md bg-slate-950/75 backdrop-blur-sm border border-slate-700/70 text-[9px] font-bold uppercase tracking-wider text-slate-200 truncate min-w-0">
            {profile.speciesStyleLabel}
            {profile.isMilitary ? ` • ⚔️ ${profile.fleetShipCount} Ships` : ' • 3D Station'}
          </div>

          <div
            className="px-2 py-0.5 rounded-md bg-slate-950/80 backdrop-blur-sm border text-[9px] font-mono font-semibold text-cyan-200 whitespace-nowrap shrink-0"
            style={{ borderColor: `${emp}66` }}
          >
            {profile.sizeClassLabel} &bull; T{profile.techTier} {profile.eraLabel}
          </div>
        </div>

        {/* Bottom captions */}
        <div className="pointer-events-none absolute bottom-2 left-2.5 right-2.5 flex items-end justify-between gap-2 text-[9.5px]">
          <span className="px-2 py-0.5 rounded bg-slate-950/75 backdrop-blur-sm border border-slate-800/80 text-slate-300 truncate">
            {stationArchetype}
          </span>
          <span className="text-slate-500 shrink-0 hidden sm:inline">Drag to rotate</span>
        </div>
      </div>
    );
  }
);

StationPreview3D.displayName = 'StationPreview3D';
