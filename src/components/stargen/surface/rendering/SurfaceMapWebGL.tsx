/**
 * Zook Astro — WebGL Equirectangular Cartographic Map Renderer
 *
 * GPU fragment-shader rendering for the 2:1 planetary map with zero-lag
 * Goldberg hex/pentagon border decoding, hover/selected tile highlight,
 * anti-aliased lat/lon graticule, and landing crosshair.
 */

import React, { useEffect, useMemo } from 'react';
import { Canvas, ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';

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

const MAP_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MAP_FRAG = `
  uniform sampler2D uColorTex;
  uniform sampler2D uTileIdTex;
  uniform float uHasTileTex;
  uniform float uShowTileGrid;
  uniform float uShowGrid;
  uniform float uSelectedTileId;
  uniform float uHoveredTileId;
  uniform vec2 uSelectedUv;
  varying vec2 vUv;

  float decodeTileId(vec2 uv) {
    vec4 s = texture2D(uTileIdTex, uv);
    return floor(s.r * 255.0 + 0.5) + floor(s.g * 255.0 + 0.5) * 256.0;
  }

  void main() {
    vec3 col = texture2D(uColorTex, vUv).rgb;

    if (uShowTileGrid > 0.5 && uHasTileTex > 0.5) {
      vec4 tSample = texture2D(uTileIdTex, vUv);
      float tId = floor(tSample.r * 255.0 + 0.5) + floor(tSample.g * 255.0 + 0.5) * 256.0;
      float borderCode = tSample.b;

      vec2 texel = vec2(1.0 / 720.0, 1.0 / 360.0);
      float tRight = decodeTileId(vec2(fract(vUv.x + texel.x), vUv.y));
      float tDown = decodeTileId(vec2(vUv.x, clamp(vUv.y - texel.y, 0.0, 1.0)));

      if (tId == uSelectedTileId) {
        col = mix(col, vec3(0.22, 0.74, 0.97), 0.14);
      } else if (uHoveredTileId >= 0.0 && tId == uHoveredTileId) {
        col = mix(col, vec3(0.95, 0.98, 1.0), 0.12);
      }

      if (borderCode > 0.25) {
        bool isPent = borderCode > 0.75;
        vec3 baseBorder = isPent ? vec3(0.98, 0.75, 0.14) : vec3(0.89, 0.91, 0.94);
        float alpha = isPent ? 0.44 : 0.28;
        if (tId == uSelectedTileId || tRight == uSelectedTileId || tDown == uSelectedTileId) {
          baseBorder = vec3(0.22, 0.74, 0.97);
          alpha = 0.88;
        } else if (uHoveredTileId >= 0.0 && (tId == uHoveredTileId || tRight == uHoveredTileId || tDown == uHoveredTileId)) {
          baseBorder = vec3(1.0);
          alpha = 0.65;
        }
        col = mix(col, baseBorder, alpha);
      }
    }

    if (uShowGrid > 0.5) {
      float lonDist = min(fract(vUv.x * 12.0), 1.0 - fract(vUv.x * 12.0)) / 12.0;
      float latDist = min(fract(vUv.y * 6.0), 1.0 - fract(vUv.y * 6.0)) / 6.0;
      if (lonDist < 0.0014 || latDist < 0.0028) {
        col = mix(col, vec3(0.38, 0.72, 0.98), 0.28);
      }
      if (abs(vUv.y - 0.5) < 0.0022 || abs(vUv.x - 0.5) < 0.0012) {
        col = mix(col, vec3(0.22, 0.74, 0.97), 0.45);
      }
    }

    // Selected landing coordinate ring & crosshair
    vec2 d = (vUv - uSelectedUv) * vec2(2.0, 1.0);
    float r = length(d);
    if (r > 0.015 && r < 0.023) {
      col = mix(col, vec3(0.22, 0.74, 0.97), 0.92);
    } else if (r < 0.006) {
      col = mix(col, vec3(0.95, 0.99, 1.0), 0.95);
    } else if (r < 0.032 && (abs(d.x) < 0.0022 || abs(d.y) < 0.0022)) {
      col = mix(col, vec3(0.22, 0.74, 0.97), 0.72);
    }

    gl_FragColor = vec4(col, 1.0);
  }
`;

function uvToCoords(uv: THREE.Vector2): { lat: number; lon: number } {
  const lon = Math.max(-180, Math.min(180, Math.round(uv.x * 360 - 180)));
  const lat = Math.max(-90, Math.min(90, Math.round(uv.y * 180 - 90)));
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
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: MAP_VERT,
        fragmentShader: MAP_FRAG,
        uniforms: {
          uColorTex: { value: colorTex },
          uTileIdTex: { value: tileIdTex || colorTex },
          uHasTileTex: { value: tileIdTex && !isBlankSurfaceLayer ? 1.0 : 0.0 },
          uShowTileGrid: { value: showTileGrid ? 1.0 : 0.0 },
          uShowGrid: { value: showGrid ? 1.0 : 0.0 },
          uSelectedTileId: { value: selectedTileId },
          uHoveredTileId: { value: hoveredTileId },
          uSelectedUv: { value: new THREE.Vector2((selectedCoords.lon + 180) / 360, (selectedCoords.lat + 90) / 180) },
        },
      }),
    []
  );

  useEffect(() => {
    mat.uniforms.uColorTex.value = colorTex;
    mat.uniforms.uTileIdTex.value = tileIdTex || colorTex;
    mat.uniforms.uHasTileTex.value = tileIdTex && !isBlankSurfaceLayer ? 1.0 : 0.0;
    mat.uniforms.uShowTileGrid.value = showTileGrid ? 1.0 : 0.0;
    mat.uniforms.uShowGrid.value = showGrid ? 1.0 : 0.0;
    mat.uniforms.uSelectedTileId.value = selectedTileId;
    mat.uniforms.uHoveredTileId.value = hoveredTileId;
    mat.uniforms.uSelectedUv.value.set(
      (selectedCoords.lon + 180) / 360,
      (selectedCoords.lat + 90) / 180
    );
  }, [mat, colorTex, tileIdTex, showTileGrid, showGrid, isBlankSurfaceLayer, selectedTileId, hoveredTileId, selectedCoords]);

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
      gl={{ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => props.onCanvasReady?.(gl.domElement)}
    >
      <MapPlaneMesh {...props} />
    </Canvas>
  );
};
