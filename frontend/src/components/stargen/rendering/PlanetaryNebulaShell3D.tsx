/**
 * Zook Astro — 3D Volumetric Planetary Nebula / Supernova Remnant Shell
 *
 * Pure rendering layer for `03 Star System` dead-star remnants (WD, NS, BH):
 *   - WebGPU: Upgrades seamlessly to the 3D Compute-Baked Radiative-Transfer
 *     Volumetric Nebula Engine (`VolumetricNebulaController`).
 *   - WebGL2 fallback: Retains `GslNebulaController`.
 *   - `volumetricSplats === 'off'` (or while baking): Keeps classic TSL shells.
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
  VolumetricNebulaController,
  mapGraphicsDetailToNebulaQuality,
} from '../../../core/rendering/webgpu/nebula';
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
const ORIGIN_CAM_PROXY = new THREE.PerspectiveCamera();

function resolveOwningScene(obj: THREE.Object3D | null, fallback: THREE.Scene): THREE.Scene {
  let cur: THREE.Object3D | null = obj;
  while (cur?.parent) cur = cur.parent;
  return cur instanceof THREE.Scene ? cur : fallback;
}

export const PlanetaryNebulaShell3D: React.FC<PlanetaryNebulaShell3DProps> = React.memo(
  ({ nebula, maxExtentScene, isPlaying }) => {
    const { gl, scene: r3fScene } = useThree();
    const gfx = useGraphicsSettings();
    const useVol = gfx.volumetricSplats !== 'off';

    const groupRef = useRef<THREE.Group | null>(null);
    const volGroupRef = useRef<THREE.Group | null>(null);
    const outerMeshRef = useRef<THREE.Mesh | null>(null);
    const innerMeshRef = useRef<THREE.Mesh | null>(null);
    const volControllerRef = useRef<VolumetricNebulaController | null>(null);
    const gslControllerRef = useRef<GslNebulaController | null>(null);
    const isPortalSceneRef = useRef<boolean>(false);
    const timeRef = useRef<number>(0);
    const [volReady, setVolReady] = useState(false);

    const isWebGpu = useMemo(
      () => resolveRendererBackend(gl as unknown as WebGPURenderer) === 'webgpu',
      [gl]
    );
    const nebulaQuality = useMemo(
      () => mapGraphicsDetailToNebulaQuality(gfx.terrainDetail),
      [gfx.terrainDetail]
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
        outerHandle: createTSLPlanetaryNebulaMaterial({ ...common, layer: 0, opacity: 0.24 }),
        innerHandle: createTSLPlanetaryNebulaMaterial({ ...common, layer: 1, opacity: 0.18 }),
      };
    }, [
      nebula.innerColorHex,
      nebula.outerColorHex,
      nebula.accentColorHex,
      nebula.morphology,
      nebula.seed,
    ]);

    useEffect(() => () => {
      outerHandle.dispose();
      innerHandle.dispose();
    }, [outerHandle, innerHandle]);

    // WebGPU Compute-Baked Volumetric Nebula Controller
    useEffect(() => {
      const parentGroup = volGroupRef.current;
      if (!useVol || !isWebGpu || !parentGroup || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) {
        return;
      }
      const ownerScene = resolveOwningScene(parentGroup, r3fScene);
      isPortalSceneRef.current = ownerScene !== r3fScene;

      const controller = new VolumetricNebulaController({
        renderer: gl as unknown as WebGPURenderer,
        parentGroup,
        onStatusChange: (s) => setVolReady(s.ready),
      });
      volControllerRef.current = controller;
      return () => {
        volControllerRef.current = null;
        setVolReady(false);
        controller.dispose();
      };
    }, [useVol, isWebGpu, gl, r3fScene]);

    useEffect(() => {
      const controller = volControllerRef.current;
      if (!useVol || !isWebGpu || !controller) return;
      controller.setParams({
        morphology: nebula.morphology,
        seed: nebula.seed,
        innerColorHex: nebula.innerColorHex,
        outerColorHex: nebula.outerColorHex,
        accentColorHex: nebula.accentColorHex,
        radiusX: nebulaRadius,
        radiusY: nebulaRadius * 0.94,
        radiusZ: nebulaRadius,
        stage: 'fine',
        quality: nebulaQuality,
        emissionScale: 0.92,
        dustScale: 1.05,
        exposure: 0.98,
        embedStars: false,
        toneMapInline: true,
        depthTest: false,
        renderOrder: -3,
      });
    }, [
      useVol,
      isWebGpu,
      nebula.morphology,
      nebula.seed,
      nebula.innerColorHex,
      nebula.outerColorHex,
      nebula.accentColorHex,
      nebulaRadius,
      nebulaQuality,
    ]);

    // WebGL2 fallback via GslNebulaController
    useEffect(() => {
      const parentGroup = volGroupRef.current;
      if (!useVol || isWebGpu || !parentGroup || !isNebulaRendererInitialized(gl as unknown as WebGPURenderer)) {
        if (!useVol) setVolReady(false);
        return;
      }
      const ownerScene = resolveOwningScene(parentGroup, r3fScene);
      isPortalSceneRef.current = ownerScene !== r3fScene;

      const controller = new GslNebulaController({
        renderer: gl as unknown as WebGPURenderer,
        scene: ownerScene,
        parentGroup,
        isWebGpu: false,
        renderOrder: -3,
        depthTest: false,
        sortRadial: true,
        nearFadeStart: 30,
        nearFadeEnd: 120,
        driftAmp: 4.5,
        breathAmp: 0.014,
        shimmerAmp: 0.09,
        spatialFreq: 0.0045,
        onReadyChange: setVolReady,
      });
      gslControllerRef.current = controller;
      return () => {
        gslControllerRef.current = null;
        setVolReady(false);
        controller.dispose();
      };
    }, [useVol, isWebGpu, gl, r3fScene]);

    useEffect(() => {
      const controller = gslControllerRef.current;
      if (!useVol || isWebGpu || !controller) return;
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
      useVol,
      isWebGpu,
      nebula.morphology,
      nebula.seed,
      nebula.innerColorHex,
      nebula.outerColorHex,
      nebula.accentColorHex,
      nebulaRadius,
      splatCount,
    ]);

    const hideLegacyShells = useVol && volReady;

    useFrame((state, delta) => {
      const dt = Math.min(delta, 0.05);
      const step = isPlaying ? dt : dt * 0.2;
      timeRef.current += step;

      if (useVol && isWebGpu && volControllerRef.current) {
        ORIGIN_CAM_PROXY.position.copy(isPortalSceneRef.current ? ORIGIN_CAMERA_POS : state.camera.position);
        ORIGIN_CAM_PROXY.quaternion.copy(state.camera.quaternion);
        volControllerRef.current.syncFrame(timeRef.current, dt, ORIGIN_CAM_PROXY, {
          quality: nebulaQuality,
        });
      } else if (useVol && !isWebGpu && gslControllerRef.current) {
        const camOrOrigin = isPortalSceneRef.current ? ORIGIN_CAMERA_POS : state.camera;
        gslControllerRef.current.syncFrame(timeRef.current, camOrOrigin, 1.0, gfx.splatSizeScale, 1.0);
      }

      if (hideLegacyShells) return;

      outerHandle.uniforms.time.value += step;
      innerHandle.uniforms.time.value += step;

      if (groupRef.current) {
        groupRef.current.position.copy(state.camera.position);
      }
      const safeR = Math.max(120, Math.min(state.camera.far * 0.42, 2400));
      if (outerMeshRef.current) outerMeshRef.current.scale.setScalar(safeR);
      if (innerMeshRef.current) innerMeshRef.current.scale.setScalar(safeR * 0.92);
    });

    return (
      <>
        <group ref={volGroupRef} rotation={[nebula.tiltX, 0, nebula.tiltZ]} />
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
