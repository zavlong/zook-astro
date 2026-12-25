/**
 * Zook Astro — Rotatable 2.5D/3D WebGPU Galaxy Renderer (Three.js / R3F)
 *
 * Pure rendering wrapper around `GalaxySceneContent` using `<WebGPUCanvas>`.
 */

import React from 'react';
import { WebGPUCanvas } from '../../../core/rendering/webgpu';
import {
  GalaxySceneContent,
  GALAXY_PRESET_POSITIONS,
  type Galaxy3DCameraPreset,
  type GalaxyScene3DProps,
} from './GalaxySceneContent';

export type { Galaxy3DCameraPreset, GalaxyScene3DProps };

export const GalaxyScene3D: React.FC<GalaxyScene3DProps> = (props) => {
  return (
    <WebGPUCanvas
      className="w-full h-full absolute inset-0"
      camera={{ position: GALAXY_PRESET_POSITIONS.oblique, fov: 46, near: 0.5, far: 2200 }}
      dpr={[1, 1.5]}
      antialias={false}
      alpha={false}
      powerPreference="high-performance"
      style={{ background: '#08090b' }}
    >
      <GalaxySceneContent {...props} />
    </WebGPUCanvas>
  );
};
