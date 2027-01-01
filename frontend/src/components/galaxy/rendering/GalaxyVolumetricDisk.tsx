/**
 * Zook Astro — 3D WebGPU Volumetric Galactic Disk Layer
 *
 * Replaces overlapping legacy cloud billboards in `01 Galaxy` with a razor-thin
 * compute-baked volumetric radiative-transfer disk (`galaxy-disk` morphology):
 * sweeping logarithmic spiral arms, carved dark trailing-edge dust lanes,
 * luminous H-II star-forming knots, and warm golden core bulge.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { GalaxyConfig, GalaxyMorphology } from '../../../core/data/galaxyData';
import { useGraphicsSettings } from '../../../core/rendering/graphicsSettings';
import { resolveRendererBackend } from '../../../core/rendering/webgpu';
import {
  VolumetricNebulaController,
  mapGraphicsDetailToNebulaQuality,
} from '../../../core/rendering/webgpu/nebula';
import { isNebulaRendererInitialized } from '../../../core/rendering/webgpu/splats/gslNebulaController';

const GALAXY_MORPH_ID: Readonly<Record<GalaxyMorphology, number>> = {
  spiral: 0,
  'barred-spiral': 1,
  ring: 2,
  elliptical: 3,
  lenticular: 4,
  irregular: 5,
  empty: 6,
};

export interface GalaxyVolumetricDiskProps {
  config: GalaxyConfig;
  worldRadius: number;
  showGasAndDust: boolean;
  glowOpacity: number;
  onReadyChange: (ready: boolean) => void;
}

export const GalaxyVolumetricDisk: React.FC<GalaxyVolumetricDiskProps> = ({
  config,
  worldRadius,
  showGasAndDust,
  glowOpacity,
  onReadyChange,
}) => {
  const { gl } = useThree();
  const gfx = useGraphicsSettings();
  const groupRef = useRef<THREE.Group | null>(null);
  const volRef = useRef<VolumetricNebulaController | null>(null);
  const timeRef = useRef(0);

  const isWebGpu = useMemo(
    () => resolveRendererBackend(gl as unknown as WebGPURenderer) === 'webgpu',
    [gl]
  );
  const wantDisk =
    isWebGpu &&
    gfx.volumetricSplats !== 'off' &&
    showGasAndDust &&
    glowOpacity > 0.01 &&
    config.morphology !== 'empty';

  // Cap macro galaxy view at `quality` so 01 Galaxy sustains 60–120+ FPS smoothly
  const quality = useMemo(() => {
    const mapped = mapGraphicsDetailToNebulaQuality(gfx.terrainDetail);
    return mapped === 'ultra' ? 'quality' : mapped;
  }, [gfx.terrainDetail]);

  useEffect(() => {
    const parentGroup = groupRef.current;
    if (!wantDisk || !parentGroup || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) {
      onReadyChange(false);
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
  }, [wantDisk, gl, onReadyChange]);

  useEffect(() => {
    const ctrl = volRef.current;
    if (!wantDisk || !ctrl) return;
    ctrl.setParams({
      morphology: 'galaxy-disk',
      seed: config.seed,
      innerColorHex: '#ffd9a0',
      outerColorHex: config.morphology === 'elliptical' || config.morphology === 'lenticular' ? '#e8b678' : '#7b68ee',
      accentColorHex: '#f59e0b',
      dustColorHex: '#38160c',
      radiusX: worldRadius * 1.14,
      radiusY: worldRadius * 0.34,
      radiusZ: worldRadius * 1.14,
      stage: 'fine',
      quality,
      emissionScale: Math.max(0.25, Math.min(1.6, glowOpacity * 0.92)),
      dustScale: Math.max(0.35, Math.min(1.8, 0.95 + glowOpacity * 0.45)),
      exposure: 0.96,
      excitation: 0.56,
      filaments: 0.62,
      embedStars: false,
      toneMapInline: true,
      depthTest: true,
      renderOrder: 1,
      galaxyDisk: {
        morphologyId: GALAXY_MORPH_ID[config.morphology] ?? 0,
        armCount: config.armCount || 4,
        armWinding: config.armWinding || 1.5,
        armWidth: config.armWidth || 1.0,
        armStrength: config.armStrength || 1.0,
        coreRadiusFraction: config.coreRadiusFraction || 0.16,
        overallDensityScale: config.overallDensityScale || 1.0,
      },
    });
  }, [wantDisk, config, worldRadius, quality, glowOpacity]);

  useFrame((state, delta) => {
    if (!wantDisk || !volRef.current) return;
    const dt = Math.min(delta, 0.05);
    timeRef.current += dt;
    volRef.current.syncFrame(timeRef.current, dt, state.camera, {
      emissionScale: Math.max(0.25, Math.min(1.6, glowOpacity * 0.92)),
      dustScale: Math.max(0.35, Math.min(1.8, 0.95 + glowOpacity * 0.45)),
      quality,
    });
  });

  return <group ref={groupRef} />;
};
