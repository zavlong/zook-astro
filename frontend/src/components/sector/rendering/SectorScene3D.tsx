/**
 * Zook Astro — Rotatable 2.5D/3D WebGPU Sector Renderer (Three.js / R3F)
 *
 * Pure rendering wrapper around `SectorSceneContent` using `<WebGPUCanvas>`.
 */

import React from 'react';
import { WebGPUCanvas } from '../../../core/rendering/webgpu';
import { SECTOR_PRESET_POSITIONS, type Sector3DCameraPreset } from './SectorCameraController';
import { SectorSceneContent, type SectorScene3DProps } from './SectorSceneContent';

export type { Sector3DCameraPreset, SectorScene3DProps };

export const SectorScene3D: React.FC<SectorScene3DProps> = (props) => {
  return (
    <WebGPUCanvas
      className="w-full h-full absolute inset-0"
      camera={{ position: SECTOR_PRESET_POSITIONS.oblique, fov: 46, near: 0.5, far: 2200 }}
      dpr={[1, 1.5]}
      antialias={false}
      alpha={false}
      powerPreference="high-performance"
      style={{ background: '#08090b' }}
    >
      <SectorSceneContent {...props} />
    </WebGPUCanvas>
  );
};
