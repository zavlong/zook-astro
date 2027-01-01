/**
 * Zook Astro — 3D Volumetric Planetary Nebula / Supernova Remnant Shell
 *
 * Pure rendering layer: renders enveloping dual-band emission shells (ring,
 * bipolar hourglass, nested Cat's Eye, or filamentary Crab SNR) around dead
 * star systems (WD, NS, stellar BH) in 3D System Orrery view via WebGPU TSL,
 * or upgrades seamlessly to true depth-sorted 3D Gaussian-Splat nebulae via
 * `GslNebulaController` when `volumetricSplats !== 'off'`.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { PlanetaryNebulaData } from '../../../core/data/starSystemData';
import { useGraphicsSettings } from '../../../core/rendering/graphicsSettings';
import {
  createTSLPlanetaryNebulaMaterial,
  resolveRendererBackend,
} from '../../../core/rendering/webgpu';
import {
  GslNebulaController,
  isNebulaRendererInitialized,
  resolveNebulaSplatBudget,
} from '../../../core/rendering/webgpu/splats/gslNebulaController';

export interface PlanetaryNebulaShell3DProps {
  nebula: PlanetaryNebulaData;
  maxExtentScene: number;
  isPlaying: boolean;
}

const PN_SHELL_GEO = new THREE.SphereGeometry(1, 48, 36);
const ORIGIN_CAMERA_POS = new THREE.Vector3(0, 0, 0);

function resolveOwningScene(obj: THREE.Object3D | null, fallback: THREE.Scene): THREE.Scene {
  let cur: THREE.Object3D | null = obj;
  while (cur?.parent) cur = cur.parent;
  return cur instanceof THREE.Scene ? cur : fallback;
}

export const PlanetaryNebulaShell3D: React.FC<PlanetaryNebulaShell3DProps> = React.memo(
  ({ nebula, maxExtentScene, isPlaying }) => {
    const { gl, scene: r3fScene } = useThree();
    const gfx = useGraphicsSettings();
    const useGsl = gfx.volumetricSplats !== 'off';

    const groupRef = useRef<THREE.Group | null>(null);
    const gslGroupRef = useRef<THREE.Group | null>(null);
    const outerMeshRef = useRef<THREE.Mesh | null>(null);
    const innerMeshRef = useRef<THREE.Mesh | null>(null);
    const gslControllerRef = useRef<GslNebulaController | null>(null);
    const isPortalSceneRef = useRef<boolean>(false);
    const gslTimeRef = useRef<number>(0);
    const [gslReady, setGslReady] = useState(false);

    const isWebGpu = useMemo(
      () => resolveRendererBackend(gl as unknown as WebGPURenderer) === 'webgpu',
      [gl]
    );

    const splatCount = useMemo(
      () => resolveNebulaSplatBudget('planetary', gfx.splatCountTarget, isWebGpu),
      [gfx.splatCountTarget, isWebGpu]
    );

    // Generous volumetric radius framing the star system safely inside Pass 1 skyCamera [0.5..5000].
    const nebulaRadius = useMemo(
      () => Math.max(540, Math.min(1100, (maxExtentScene || 180) * 3.2)),
      [maxExtentScene]
    );

    const { outerHandle, innerHandle } = useMemo(() => {
      const common = {
        innerColorHex: nebula.innerColorHex,
        outerColorHex: nebula.outerColorHex,
        accentColorHex: nebula.accentColorHex,
        morphology: nebula.morphology,
        seed: nebula.seed,
      };
      return {
        outerHandle: createTSLPlanetaryNebulaMaterial({
          ...common,
          layer: 0,
          opacity: 0.24,
        }),
        innerHandle: createTSLPlanetaryNebulaMaterial({
          ...common,
          layer: 1,
          opacity: 0.18,
        }),
      };
    }, [
      nebula.innerColorHex,
      nebula.outerColorHex,
      nebula.accentColorHex,
      nebula.morphology,
      nebula.seed,
    ]);

    useEffect(() => {
      return () => {
        outerHandle.dispose();
        innerHandle.dispose();
      };
    }, [outerHandle, innerHandle]);

    // Mount/dispose `GslNebulaController` when volumetric splats are enabled.
    useEffect(() => {
      const parentGroup = gslGroupRef.current;
      if (!useGsl || !parentGroup || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) {
        setGslReady(false);
        return;
      }

      const ownerScene = resolveOwningScene(parentGroup, r3fScene);
      isPortalSceneRef.current = ownerScene !== r3fScene;

      const controller = new GslNebulaController({
        renderer: gl as unknown as WebGPURenderer,
        scene: ownerScene,
        parentGroup,
        isWebGpu,
        renderOrder: -3,
        depthTest: false,
        sortRadial: true,
        nearFadeStart: 30,
        nearFadeEnd: 120,
        driftAmp: 4.5,
        breathAmp: 0.014,
        shimmerAmp: 0.09,
        spatialFreq: 0.0045,
        onReadyChange: setGslReady,
      });
      gslControllerRef.current = controller;

      return () => {
        gslControllerRef.current = null;
        setGslReady(false);
        controller.dispose();
      };
    }, [useGsl, gl, r3fScene, isWebGpu]);

    // Build / rebuild planetary 3DGS splat cloud off-thread when morphology, palette, or budget changes.
    useEffect(() => {
      const controller = gslControllerRef.current;
      if (!useGsl || !controller) return;
      controller.setMode('planetary', {
        mode: 'planetary',
        morphology: nebula.morphology,
        count: splatCount,
        seed: nebula.seed,
        radius: nebulaRadius,
        innerColorHex: nebula.innerColorHex,
        outerColorHex: nebula.outerColorHex,
        accentColorHex: nebula.accentColorHex,
      });
    }, [
      useGsl,
      nebula.morphology,
      nebula.seed,
      nebula.innerColorHex,
      nebula.outerColorHex,
      nebula.accentColorHex,
      nebulaRadius,
      splatCount,
    ]);

    const hideLegacyShells = useGsl && gslReady;

    useFrame((state, delta) => {
      const dt = Math.min(delta, 0.05);
      const step = isPlaying ? dt : dt * 0.2;

      if (useGsl && gslControllerRef.current) {
        gslTimeRef.current += step;
        const camOrOrigin = isPortalSceneRef.current ? ORIGIN_CAMERA_POS : state.camera;
        gslControllerRef.current.syncFrame(
          gslTimeRef.current,
          camOrOrigin,
          1.0,
          gfx.splatSizeScale,
          1.0
        );
      }

      if (hideLegacyShells) return;

      outerHandle.uniforms.time.value += step;
      innerHandle.uniforms.time.value += step;

      // Track camera as a true frustum-safe skybox so binaries/wide systems never clip the shell
      if (groupRef.current) {
        groupRef.current.position.copy(state.camera.position);
      }
      const safeR = Math.max(120, Math.min(state.camera.far * 0.42, 2400));
      if (outerMeshRef.current) {
        outerMeshRef.current.scale.setScalar(safeR);
      }
      if (innerMeshRef.current) {
        innerMeshRef.current.scale.setScalar(safeR * 0.92);
      }
    });

    return (
      <>
        {/* Volumetric 3DGS planetary nebula anchor (centered in skyScene / around host system) */}
        <group ref={gslGroupRef} rotation={[nebula.tiltX, 0, nebula.tiltZ]} />

        {/* Classic dual-sphere shells: active when volumetricSplats==='off' or until 3DGS finishes loading */}
        <group ref={groupRef} rotation={[nebula.tiltX, 0, nebula.tiltZ]} visible={!hideLegacyShells}>
          <mesh
            ref={outerMeshRef}
            geometry={PN_SHELL_GEO}
            scale={1200}
            material={outerHandle.material}
            renderOrder={-10}
            frustumCulled={false}
            raycast={() => null}
          />
          <mesh
            ref={innerMeshRef}
            geometry={PN_SHELL_GEO}
            scale={1104}
            rotation={[0.08, 0.14, -0.06]}
            material={innerHandle.material}
            renderOrder={-9}
            frustumCulled={false}
            raycast={() => null}
          />
        </group>
      </>
    );
  }
);
