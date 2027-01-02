/**
 * Zook Astro: Early Space Age — React Three Fiber Live 3D Craft & Station Components
 *
 * Shared between SystemScene3D (`SystemShips3D` / `OrbitalStation3D`) and Planet
 * Orbit Globe View (`PlanetOrbitCraftLayer`). WebGPU-safe standard PBR + emissive
 * star-lit bounce with strict geometry/material disposal on unmount.
 */

import React, { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import type * as THREE from 'three';
import { STATION_CORE_DEFS } from '../../sim/stationHabitat';
import type { CraftAssemblyTree } from '../../sim/types';
import { createDrydockMaterials } from './drydockMaterials';
import { disposeGroupGeometries } from './drydockPartMeshes';
import {
  buildLiveShipAssemblyGroup,
  buildLiveStationAssemblyGroup,
  type LiveStationRenderSpec,
} from './liveCraftBuilder';

export interface LiveShipAssembly3DProps {
  assembly: CraftAssemblyTree;
  empireColor: string;
  plumeGroupRef?: React.MutableRefObject<THREE.Group | null>;
  ringARef?: React.MutableRefObject<THREE.Group | null>;
  ringBRef?: React.MutableRefObject<THREE.Group | null>;
  scale?: number;
  burnActive?: boolean;
}

export const LiveShipAssembly3D: React.FC<LiveShipAssembly3DProps> = React.memo(
  ({ assembly, empireColor, plumeGroupRef, ringARef, ringBRef, scale = 1, burnActive }) => {
    const accent = assembly.paint?.accentHex || empireColor || '#4fa8ff';
    const primary = assembly.paint?.primaryHex || '#d4dde8';
    const finish = assembly.paint?.finish ?? 'brushed_titanium';

    const mats = useMemo(
      () => createDrydockMaterials(accent, primary, { liveSpace: true, finish }),
      [accent, primary, finish]
    );
    const built = useMemo(
      () => buildLiveShipAssemblyGroup(assembly, mats),
      [assembly, mats]
    );

    useEffect(() => {
      if (plumeGroupRef) plumeGroupRef.current = built.plumeGroup;
      if (ringARef) ringARef.current = built.spinRingA as THREE.Group | null;
      if (ringBRef) ringBRef.current = built.spinRingB as THREE.Group | null;
      if (burnActive !== undefined) {
        built.plumeGroup.visible = burnActive;
      }
      return () => {
        if (plumeGroupRef && plumeGroupRef.current === built.plumeGroup) {
          plumeGroupRef.current = null;
        }
        disposeGroupGeometries(built.root);
      };
    }, [built, plumeGroupRef, ringARef, ringBRef, burnActive]);

    useEffect(() => () => mats.disposeAll(), [mats]);

    return (
      <group scale={scale}>
        <primitive object={built.root} />
      </group>
    );
  }
);
LiveShipAssembly3D.displayName = 'LiveShipAssembly3D';

export interface LiveStationAssembly3DProps {
  spec: LiveStationRenderSpec;
  empireColor: string;
  isPlaying?: boolean;
  scale?: number;
}

export const LiveStationAssembly3D: React.FC<LiveStationAssembly3DProps> = React.memo(
  ({ spec, empireColor, isPlaying = true, scale = 1 }) => {
    const accent = spec.paint?.accentHex || empireColor || '#38bdf8';
    const primary = spec.paint?.primaryHex || '#d4dde8';
    const finish = spec.paint?.finish ?? 'brushed_titanium';

    const mats = useMemo(
      () => createDrydockMaterials(accent, primary, { liveSpace: true, finish }),
      [accent, primary, finish]
    );
    const built = useMemo(
      () => buildLiveStationAssemblyGroup(spec, mats),
      [spec, mats]
    );

    useEffect(() => () => disposeGroupGeometries(built.root), [built]);
    useEffect(() => () => mats.disposeAll(), [mats]);

    const coreDef = STATION_CORE_DEFS[spec.chassis] ?? STATION_CORE_DEFS.orbital;
    const effectiveRpm = spec.spinRpm ?? coreDef.defaultRpm;

    useFrame((_, rawDelta) => {
      if (!isPlaying) return;
      const dt = Math.min(rawDelta, 0.05);
      const omegaVis = Math.max(0.18, effectiveRpm * 0.28);
      if (built.spinHabitatA) {
        if (spec.chassis === 'oneill_cylinder') built.spinHabitatA.rotation.z += dt * omegaVis;
        else if (spec.chassis === 'stanford_torus') built.spinHabitatA.rotation.y += dt * omegaVis;
      }
      if (built.spinHabitatB) {
        built.spinHabitatB.rotation.z -= dt * omegaVis;
      }
    });

    return (
      <group scale={scale}>
        <primitive object={built.root} />
      </group>
    );
  }
);
LiveStationAssembly3D.displayName = 'LiveStationAssembly3D';
