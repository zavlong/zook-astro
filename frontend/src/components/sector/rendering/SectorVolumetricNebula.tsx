/**
 * Zook Astro — Sector 3D Volumetric H-II Nursery & Bok Dust Layer
 *
 * Uses the WebGPU 3D Compute-Baked Radiative-Transfer Volumetric Nebula Engine
 * (`nursery` morphology anchored to the sector's seeded nebula blobs) when
 * running on WebGPU, and falls back to `GslNebulaController` on WebGL2.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { SectorHexGridData } from '../../../core/data/sectorData';
import type { Sector3DSceneData } from '../generation/sector3DPointCloudGen';
import { useGraphicsSettings } from '../../../core/rendering/graphicsSettings';
import { resolveRendererBackend } from '../../../core/rendering/webgpu';
import {
  VolumetricNebulaController,
  mapGraphicsDetailToNebulaQuality,
  type NebulaBlobAnchor,
} from '../../../core/rendering/webgpu/nebula';
import {
  GslNebulaController,
  isNebulaRendererInitialized,
  resolveNebulaSplatBudget,
} from '../../../core/rendering/webgpu/splats/gslNebulaController';

export interface SectorVolumetricNebulaProps {
  gridData: SectorHexGridData;
  sceneData: Sector3DSceneData;
  showNebulae: boolean;
  gasOpacity: number;
  dustOpacity: number;
  onReadyChange: (ready: boolean) => void;
}

export const SectorVolumetricNebula: React.FC<SectorVolumetricNebulaProps> = ({
  gridData,
  sceneData,
  showNebulae,
  gasOpacity,
  dustOpacity,
  onReadyChange,
}) => {
  const { gl, scene } = useThree();
  const gfx = useGraphicsSettings();
  const groupRef = useRef<THREE.Group | null>(null);
  const volRef = useRef<VolumetricNebulaController | null>(null);
  const gslRef = useRef<GslNebulaController | null>(null);
  const timeRef = useRef(0);

  const isWebGpu = useMemo(
    () => resolveRendererBackend(gl as unknown as WebGPURenderer) === 'webgpu',
    [gl]
  );
  const wantNebula = showNebulae && gfx.volumetricSplats !== 'off' && gasOpacity > 0.005;
  const isDense = Boolean(gridData.hasNebula);
  const quality = useMemo(
    () => (isDense ? mapGraphicsDetailToNebulaQuality(gfx.terrainDetail) : 'balanced'),
    [isDense, gfx.terrainDetail]
  );
  const splatCount = useMemo(
    () => resolveNebulaSplatBudget('sector', gfx.splatCountTarget, isWebGpu),
    [gfx.splatCountTarget, isWebGpu]
  );

  // Extract normalized H-II blob anchors & colors from seeded sector data
  const { blobAnchors, innerHex, outerHex, accentHex } = useMemo(() => {
    const blobs = gridData.hasNebula ? gridData.nebula?.blobs ?? [] : [];
    const baseHex = gridData.config.galaxyColorHex || gridData.integratedColorHex || '#38bdf8';
    const invR = 1 / Math.max(1, sceneData.worldRadius);
    const anchors: NebulaBlobAnchor[] = [];
    for (let i = 0; i < Math.min(4, blobs.length); i++) {
      const b = blobs[i];
      const wx = (b.cx - gridData.hexCenterX) * sceneData.scale;
      const wz = (b.cy - gridData.hexCenterY) * sceneData.scale;
      const wy = ((i % 2 === 0 ? 1 : -1) * 0.12) * sceneData.worldRadius;
      anchors.push([wx * invR, wy * invR, wz * invR, Math.min(1, Math.max(0.25, b.opacity))]);
    }
    return {
      blobAnchors: anchors,
      innerHex: blobs[0]?.coreColor || '#38bdf8',
      outerHex: blobs[1]?.midColor || baseHex,
      accentHex: blobs[2]?.coreColor || '#fbbf24',
    };
  }, [gridData, sceneData.worldRadius, sceneData.scale]);

  // WebGPU Compute-Baked Volumetric Nursery
  useEffect(() => {
    const parentGroup = groupRef.current;
    if (!wantNebula || !isWebGpu || !parentGroup || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) {
      if (!wantNebula) onReadyChange(false);
      return;
    }
    const ctrl = new VolumetricNebulaController({
      renderer: gl as unknown as WebGPURenderer,
      parentGroup,
      onStatusChange: (s) => onReadyChange(s.ready),
    });
    volRef.current = ctrl;
    return () => {
      volRef.current = null;
      onReadyChange(false);
      ctrl.dispose();
    };
  }, [wantNebula, isWebGpu, gl, onReadyChange]);

  useEffect(() => {
    const ctrl = volRef.current;
    if (!wantNebula || !isWebGpu || !ctrl) return;
    const isDense = Boolean(gridData.hasNebula);
    ctrl.setParams({
      morphology: 'sector-hii',
      seed: gridData.config.seed,
      innerColorHex: isDense ? innerHex : '#3b82f6',
      outerColorHex: isDense ? outerHex : '#1e3a5f',
      accentColorHex: isDense ? accentHex : '#60a5fa',
      dustColorHex: isDense ? '#4a1c14' : '#1b1d2e',
      radiusX: sceneData.worldRadius * 1.08,
      radiusY: sceneData.worldRadius * 0.46,
      radiusZ: sceneData.worldRadius * 1.08,
      stage: 'fine',
      quality,
      emissionScale: (gasOpacity / 0.28) * (isDense ? 0.92 : 0.22),
      dustScale: dustOpacity > 0.005 ? (dustOpacity / 0.26) * (isDense ? 0.95 : 0.18) : 0.04,
      exposure: isDense ? 0.96 : 0.68,
      embedStars: false,
      toneMapInline: true,
      nearFadeStart: 12,
      nearFadeEnd: 40,
      depthTest: true,
      renderOrder: 1,
      blobAnchors,
    });
  }, [
    wantNebula,
    isWebGpu,
    gridData.config.seed,
    gridData.hasNebula,
    innerHex,
    outerHex,
    accentHex,
    sceneData.worldRadius,
    quality,
    gasOpacity,
    dustOpacity,
    blobAnchors,
  ]);

  // WebGL2 fallback via GslNebulaController
  useEffect(() => {
    const parentGroup = groupRef.current;
    if (!wantNebula || isWebGpu || !parentGroup || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) {
      return;
    }
    const ctrl = new GslNebulaController({
      renderer: gl as unknown as WebGPURenderer,
      scene,
      parentGroup,
      isWebGpu: false,
      renderOrder: 1,
      depthTest: true,
      sortRadial: false,
      nearFadeStart: 10,
      nearFadeEnd: 34,
      driftAmp: 0.65,
      breathAmp: 0.012,
      shimmerAmp: 0.075,
      spatialFreq: 0.028,
      onReadyChange,
    });
    gslRef.current = ctrl;
    return () => {
      gslRef.current = null;
      onReadyChange(false);
      ctrl.dispose();
    };
  }, [wantNebula, isWebGpu, gl, scene, onReadyChange]);

  useEffect(() => {
    if (!wantNebula || isWebGpu || !gslRef.current) return;
    gslRef.current.setMode('sector', {
      mode: 'sector',
      count: splatCount,
      seed: gridData.config.seed,
      worldRadius: sceneData.worldRadius,
      hasDenseNebula: Boolean(gridData.hasNebula),
      baseColorHex: gridData.config.galaxyColorHex || gridData.integratedColorHex || '#38bdf8',
      hexCenterX: gridData.hexCenterX,
      hexCenterY: gridData.hexCenterY,
      scale: sceneData.scale,
      blobs: gridData.hasNebula ? gridData.nebula?.blobs : undefined,
      dustLanes: gridData.hasNebula ? gridData.nebula?.dustLanes : undefined,
    });
  }, [wantNebula, isWebGpu, splatCount, gridData, sceneData.worldRadius, sceneData.scale]);

  useFrame((state, delta) => {
    if (!wantNebula) return;
    const dt = Math.min(delta, 0.05);
    timeRef.current += dt;
    const isDense = Boolean(gridData.hasNebula);
    if (isWebGpu && volRef.current) {
      volRef.current.syncFrame(timeRef.current, dt, state.camera, {
        emissionScale: (gasOpacity / 0.28) * (isDense ? 0.92 : 0.22),
        dustScale: dustOpacity > 0.005 ? (dustOpacity / 0.26) * (isDense ? 0.95 : 0.18) : 0.04,
        quality,
      });
    } else if (!isWebGpu && gslRef.current) {
      const emissionScale = (gasOpacity / 0.28) * (isDense ? 1.0 : 0.58);
      const dustScale = dustOpacity > 0.005 ? (dustOpacity / 0.26) * (isDense ? 1.0 : 0.42) : 0;
      gslRef.current.syncFrame(timeRef.current, state.camera, emissionScale, gfx.splatSizeScale, dustScale);
    }
  });

  return <group ref={groupRef} />;
};
