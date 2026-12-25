/**
 * Zook Astro — WebGPU / TSL Equirectangular Cartographic Map Renderer
 *
 * Uses `WebGPURenderer` (with automatic WebGL2 fallback) + `three/tsl`
 * `MeshBasicNodeMaterial` for crisp Goldberg hex/pentagon border decoding,
 * zero-CPU hover/selected tile highlight, lat/lon graticule, and landing crosshair.
 */

import React, { useEffect, useMemo } from 'react';
import { Canvas, ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  abs,
  clamp,
  float,
  floor,
  fract,
  length,
  max,
  min,
  mix,
  select,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { createWebGPURenderer } from '../../../../core/rendering/webgpuRenderer';

export interface SurfaceMapWebGLProps {
  colorTex: THREE.DataTexture;
  tileIdTex: THREE.DataTexture | null;
  showTileGrid: boolean;
  showGrid: boolean;
  isBlankSurfaceLayer: boolean;
  selectedCoords: { lat: number; lon: number };
  selectedTileId: number;
  hoveredTileId: number;
  className?: string;
  onCanvasReady?: (canvas: HTMLCanvasElement | null) => void;
  onPickCoords: (coords: { lat: number; lon: number }) => void;
  onDoubleClickCoords: (coords: { lat: number; lon: number }) => void;
  onHoverCoords: (coords: { lat: number; lon: number } | null) => void;
}

function uvToCoords(u: THREE.Vector2): { lat: number; lon: number } {
  const lon = Math.max(-180, Math.min(180, Math.round(u.x * 360 - 180)));
  const lat = Math.max(-90, Math.min(90, Math.round(u.y * 180 - 90)));
  return { lat, lon };
}

const MapPlaneMesh: React.FC<SurfaceMapWebGLProps> = ({
  colorTex,
  tileIdTex,
  showTileGrid,
  showGrid,
  isBlankSurfaceLayer,
  selectedCoords,
  selectedTileId,
  hoveredTileId,
  onPickCoords,
  onDoubleClickCoords,
  onHoverCoords,
}) => {
  const { mat, uniforms } = useMemo(() => {
    const uShowTileGrid = uniform(showTileGrid ? 1.0 : 0.0);
    const uShowGrid = uniform(showGrid ? 1.0 : 0.0);
    const uSelectedTileId = uniform(selectedTileId);
    const uHoveredTileId = uniform(hoveredTileId);
    const uSelectedUv = uniform(
      new THREE.Vector2((selectedCoords.lon + 180) / 360, (selectedCoords.lat + 90) / 180)
    );

    const vUv = uv();
    const baseCol = texture(colorTex, vUv).rgb;
    let col = baseCol;

    if (tileIdTex && !isBlankSurfaceLayer) {
      const tSample = texture(tileIdTex, vUv);
      const tId = floor(tSample.r.mul(255.0).add(0.5)).add(
        floor(tSample.g.mul(255.0).add(0.5)).mul(256.0)
      );
      const borderCode = tSample.b;

      const sRight = texture(tileIdTex, vec2(fract(vUv.x.add(1.0 / 720.0)), vUv.y));
      const tRight = floor(sRight.r.mul(255.0).add(0.5)).add(
        floor(sRight.g.mul(255.0).add(0.5)).mul(256.0)
      );
      const sDown = texture(tileIdTex, vec2(vUv.x, clamp(vUv.y.sub(1.0 / 360.0), 0.0, 1.0)));
      const tDown = floor(sDown.r.mul(255.0).add(0.5)).add(
        floor(sDown.g.mul(255.0).add(0.5)).mul(256.0)
      );

      const isSel = step(abs(tId.sub(uSelectedTileId)), float(0.4));
      const isHov = step(float(0.0), uHoveredTileId).mul(
        step(abs(tId.sub(uHoveredTileId)), float(0.4))
      );

      const tinted = mix(
        mix(col, vec3(0.95, 0.98, 1.0), isHov.mul(0.12)),
        vec3(0.22, 0.74, 0.97),
        isSel.mul(0.14)
      );

      const isBorder = step(float(0.25), borderCode);
      const isPent = step(float(0.75), borderCode);
      const selEdge = max(
        isSel,
        max(
          step(abs(tRight.sub(uSelectedTileId)), float(0.4)),
          step(abs(tDown.sub(uSelectedTileId)), float(0.4))
        )
      );
      const hovEdge = step(float(0.0), uHoveredTileId).mul(
        max(
          isHov,
          max(
            step(abs(tRight.sub(uHoveredTileId)), float(0.4)),
            step(abs(tDown.sub(uHoveredTileId)), float(0.4))
          )
        )
      );

      const bColBase = mix(vec3(0.89, 0.91, 0.94), vec3(0.98, 0.75, 0.14), isPent);
      const bAlphaBase = mix(float(0.28), float(0.44), isPent);
      const bCol = mix(mix(bColBase, vec3(1.0), hovEdge), vec3(0.22, 0.74, 0.97), selEdge);
      const bAlpha = mix(mix(bAlphaBase, float(0.65), hovEdge), float(0.88), selEdge);

      const withHex = mix(tinted, bCol, isBorder.mul(bAlpha));
      col = mix(col, withHex, uShowTileGrid);
    }

    // Lat/lon graticule every 30°
    const lonDist = min(fract(vUv.x.mul(12.0)), fract(vUv.x.mul(12.0)).oneMinus()).div(12.0);
    const latDist = min(fract(vUv.y.mul(6.0)), fract(vUv.y.mul(6.0)).oneMinus()).div(6.0);
    const gridLine = max(step(lonDist, float(0.0014)), step(latDist, float(0.0028)));
    const axisLine = max(
      step(abs(vUv.y.sub(0.5)), float(0.0022)),
      step(abs(vUv.x.sub(0.5)), float(0.0012))
    );
    col = mix(col, vec3(0.38, 0.72, 0.98), gridLine.mul(0.28).mul(uShowGrid));
    col = mix(col, vec3(0.22, 0.74, 0.97), axisLine.mul(0.45).mul(uShowGrid));

    // Selected landing coordinate ring & crosshair
    const d = vUv.sub(uSelectedUv).mul(vec2(2.0, 1.0));
    const r = length(d);
    const ringMask = step(float(0.015), r).mul(step(r, float(0.023)));
    const dotMask = step(r, float(0.006));
    const crossMask = step(r, float(0.032)).mul(
      max(step(abs(d.x), float(0.0022)), step(abs(d.y), float(0.0022)))
    );
    col = mix(col, vec3(0.22, 0.74, 0.97), crossMask.mul(0.72));
    col = mix(col, vec3(0.22, 0.74, 0.97), ringMask.mul(0.92));
    col = mix(col, vec3(0.95, 0.99, 1.0), dotMask.mul(0.95));

    const m = new MeshBasicNodeMaterial();
    m.colorNode = select(float(1.0).greaterThan(0.0), col, baseCol);
    return {
      mat: m,
      uniforms: { uShowTileGrid, uShowGrid, uSelectedTileId, uHoveredTileId, uSelectedUv },
    };
  }, [colorTex, tileIdTex, isBlankSurfaceLayer]);

  useEffect(() => {
    uniforms.uShowTileGrid.value = showTileGrid ? 1.0 : 0.0;
    uniforms.uShowGrid.value = showGrid ? 1.0 : 0.0;
    uniforms.uSelectedTileId.value = selectedTileId;
    uniforms.uHoveredTileId.value = hoveredTileId;
    uniforms.uSelectedUv.value.set(
      (selectedCoords.lon + 180) / 360,
      (selectedCoords.lat + 90) / 180
    );
  }, [uniforms, showTileGrid, showGrid, selectedTileId, hoveredTileId, selectedCoords]);

  useEffect(() => () => mat.dispose(), [mat]);

  const handleMove = (e: ThreeEvent<PointerEvent>) => {
    if (e.uv) onHoverCoords(uvToCoords(e.uv));
  };
  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 4 || !e.uv) return;
    onPickCoords(uvToCoords(e.uv));
  };
  const handleDblClick = (e: ThreeEvent<MouseEvent>) => {
    if (!e.uv) return;
    onDoubleClickCoords(uvToCoords(e.uv));
  };

  return (
    <mesh
      material={mat}
      onPointerMove={handleMove}
      onPointerOut={() => onHoverCoords(null)}
      onClick={handleClick}
      onDoubleClick={handleDblClick}
    >
      <planeGeometry args={[2, 1]} />
    </mesh>
  );
};

export const SurfaceMapWebGL: React.FC<SurfaceMapWebGLProps> = (props) => {
  return (
    <Canvas
      orthographic
      className={props.className || 'w-full h-auto aspect-[2/1] block cursor-crosshair'}
      camera={{ position: [0, 0, 5], left: -1, right: 1, top: 0.5, bottom: -0.5, near: 0.1, far: 10 }}
      dpr={[1, 2]}
      gl={createWebGPURenderer()}
      onCreated={({ gl }) => props.onCanvasReady?.(gl.domElement)}
    >
      <MapPlaneMesh {...props} />
    </Canvas>
  );
};
