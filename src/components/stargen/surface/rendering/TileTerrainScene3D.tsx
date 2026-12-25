/**
 * Zook Astro — WebGPU / TSL 3D Tile Terrain Scene Renderer
 *
 * Pure rendering layer (@react-three/fiber + Three.js WebGPU + TSL):
 * Renders a Goldberg hex/pentagon terrain patch with GPU DataTextures (albedo+shadow,
 * bump+specular+lava), seamless mirrored-UV infinite horizon plane, atmospheric
 * sky dome with blackbody sun disc & stars, instanced semi-transparent 3D trees,
 * instanced volumetric cloud decks (including 3-deck gas giant storms), and
 * clickable 3D compass navigation badges.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  cameraViewMatrix,
  clamp,
  dot,
  exp,
  float,
  length,
  max,
  mix,
  normalWorld,
  positionLocal,
  positionWorld,
  pow,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import { createWebGPURenderer } from '../../../../core/rendering/webgpuRenderer';
import type { PlanetarySurfaceModel } from '../data/surfaceModelData';
import type { GoldbergPlanetaryTile } from '../goldbergTileGrid';
import type {
  TileCloudPuff,
  TileNeighborInfo,
  TileTerrainMeshData,
  TileTreeInstance,
} from '../data/tileTerrainData';

export interface TileTerrainScene3DProps {
  meshData: TileTerrainMeshData;
  surfaceModel: PlanetarySurfaceModel;
  activeTile: GoldbergPlanetaryTile;
  neighborTiles: TileNeighborInfo[];
  timeOfDayDeg: number;
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  resetNonce: number;
  showClouds3D: boolean;
  hasAtmosphere: boolean;
  pBarAtmo: number;
  verticalExag?: number;
  isFullscreen?: boolean;
  onSelectTile: (tile: GoldbergPlanetaryTile) => void;
}

// ============================================================================
// SHARED MODULE-LEVEL PRIMITIVE GEOMETRIES & MATERIALS (Zero Per-Render Alloc)
// ============================================================================

function mergeIndexedBuffers(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let totalVerts = 0;
  let totalIdx = 0;
  for (const p of parts) {
    totalVerts += p.attributes.position.count;
    totalIdx += p.index ? p.index.count : p.attributes.position.count;
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const colors = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const p of parts) {
    const pos = p.attributes.position;
    const norm = p.attributes.normal;
    const count = pos.count;
    for (let i = 0; i < count; i++) {
      const o = (vOff + i) * 3;
      positions[o] = pos.getX(i);
      positions[o + 1] = pos.getY(i);
      positions[o + 2] = pos.getZ(i);
      normals[o] = norm ? norm.getX(i) : 0;
      normals[o + 1] = norm ? norm.getY(i) : 1;
      normals[o + 2] = norm ? norm.getZ(i) : 0;
      colors[o] = 1;
      colors[o + 1] = 1;
      colors[o + 2] = 1;
    }
    if (p.index) {
      for (let i = 0; i < p.index.count; i++) indices[iOff++] = p.index.getX(i) + vOff;
    } else {
      for (let i = 0; i < count; i++) indices[iOff++] = vOff + i;
    }
    vOff += count;
    p.dispose();
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  merged.setIndex(new THREE.BufferAttribute(indices, 1));
  return merged;
}

const BROADLEAF_TRUNK = (() => {
  const g = new THREE.CylinderGeometry(0.14, 0.24, 0.62, 6);
  g.translate(0, 0.31, 0);
  return mergeIndexedBuffers([g]);
})();

const BROADLEAF_CANOPY = (() => {
  const g1 = new THREE.IcosahedronGeometry(0.72, 1);
  g1.scale(1.0, 0.72, 1.0);
  g1.translate(0, 0.78, 0);
  const g2 = new THREE.IcosahedronGeometry(0.46, 0);
  g2.translate(0.32, 0.68, 0.16);
  return mergeIndexedBuffers([g1, g2]);
})();

const CONIFER_TRUNK = (() => {
  const g = new THREE.CylinderGeometry(0.10, 0.20, 0.48, 6);
  g.translate(0, 0.24, 0);
  return mergeIndexedBuffers([g]);
})();

const CONIFER_CANOPY = (() => {
  const c1 = new THREE.ConeGeometry(0.74, 0.56, 7);
  c1.translate(0, 0.44, 0);
  const c2 = new THREE.ConeGeometry(0.56, 0.52, 7);
  c2.translate(0, 0.72, 0);
  const c3 = new THREE.ConeGeometry(0.34, 0.44, 6);
  c3.translate(0, 0.96, 0);
  return mergeIndexedBuffers([c1, c2, c3]);
})();

const UMBRELLA_TRUNK = (() => {
  const g = new THREE.CylinderGeometry(0.12, 0.22, 0.74, 6);
  g.translate(0, 0.37, 0);
  return mergeIndexedBuffers([g]);
})();

const UMBRELLA_CANOPY = (() => {
  const g1 = new THREE.CylinderGeometry(0.95, 0.42, 0.26, 9);
  g1.translate(0, 0.80, 0);
  const g2 = new THREE.CylinderGeometry(0.58, 0.82, 0.16, 8);
  g2.translate(0, 0.94, 0);
  return mergeIndexedBuffers([g1, g2]);
})();

const TREE_SPECIES_GEOS = [
  { trunk: BROADLEAF_TRUNK, canopy: BROADLEAF_CANOPY },
  { trunk: CONIFER_TRUNK, canopy: CONIFER_CANOPY },
  { trunk: UMBRELLA_TRUNK, canopy: UMBRELLA_CANOPY },
];

const SHARED_TRUNK_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.94,
  metalness: 0.0,
});

const SHARED_CANOPY_MAT = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.82,
  metalness: 0.0,
  transparent: true,
  opacity: 0.72,
  depthWrite: false,
  side: THREE.FrontSide,
});

const CLOUD_PLANE_GEO = new THREE.PlaneGeometry(2, 2);

// ============================================================================
// SUB-COMPONENTS (TSL NodeMaterials)
// ============================================================================

const TileSkyDome: React.FC<{
  surfaceModel: PlanetarySurfaceModel;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  hasAtmosphere: boolean;
  isSunset: boolean;
  isNight: boolean;
}> = ({ surfaceModel, sunDir, sunColor, hasAtmosphere, isSunset, isNight }) => {
  const skyRef = useRef<THREE.Group | null>(null);
  const { camera } = useThree();

  useFrame(() => {
    if (skyRef.current) skyRef.current.position.copy(camera.position);
  });

  const starGeo = useMemo(() => {
    const count = 900;
    const pos = new Float32Array(count * 3);
    let s = (surfaceModel.seed ^ 0x85ebca6b) >>> 0;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = 40 * sq * Math.cos(th);
      pos[i * 3 + 1] = 40 * u;
      pos[i * 3 + 2] = 40 * sq * Math.sin(th);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, [surfaceModel.seed]);

  const skyMat = useMemo(() => {
    const zenith = new THREE.Color(hasAtmosphere ? surfaceModel.skyColorHex : '#03060f');
    const horizon = new THREE.Color(hasAtmosphere ? surfaceModel.skyHorizonHex : '#080c16');
    if (isNight) {
      zenith.multiplyScalar(0.18);
      horizon.multiplyScalar(0.24);
    } else if (isSunset) {
      zenith.lerp(new THREE.Color('#27325c'), 0.45);
      horizon.lerp(new THREE.Color('#d97746'), 0.55);
    }

    const uZenith = uniform(zenith);
    const uHorizon = uniform(horizon);
    const uSunColor = uniform(sunColor.clone());
    const uSunDir = uniform(sunDir.clone());
    const uAtmo = uniform(hasAtmosphere ? 1.0 : 0.08);
    const uSunset = uniform(isSunset ? 1.0 : 0.0);

    const dir = positionLocal.normalize();
    const h = clamp(dir.y, -0.25, 1.0);
    const horMix = pow(max(1e-4, clamp(h, 0.0, 1.0).oneMinus()), mix(1.4, 2.6, uAtmo));
    const skyBase = mix(uZenith, uHorizon, horMix);

    const sunDot = max(1e-4, dot(dir, uSunDir.normalize()));
    const hScaled = h.mul(3.8);
    const sunsetGlow = uSunset
      .mul(exp(hScaled.mul(hScaled).negate()))
      .mul(pow(sunDot, 2.2))
      .mul(uAtmo);
    const skyWarm = mix(skyBase, vec3(0.95, 0.44, 0.22), clamp(sunsetGlow.mul(0.75), 0.0, 0.8));

    const halo = pow(sunDot, 18.0).mul(uAtmo.mul(0.28).add(0.12));
    const disc = smoothstep(0.9968, 0.9986, sunDot);
    const discCol = mix(uSunColor, vec3(1.0), 0.42);
    const skyLit = skyWarm.add(uSunColor.mul(halo)).add(discCol.mul(disc.mul(1.45)));

    const below = mix(uHorizon, uHorizon.mul(0.48), clamp(h.negate().mul(4.2), 0.0, 1.0));
    const finalSky = mix(skyLit, below, smoothstep(0.0, -0.02, h));

    const m = new MeshBasicNodeMaterial({
      side: THREE.BackSide,
      depthWrite: false,
    });
    m.colorNode = finalSky;
    return m;
  }, [surfaceModel.skyColorHex, surfaceModel.skyHorizonHex, hasAtmosphere, isNight, isSunset, sunColor, sunDir]);

  useEffect(() => () => starGeo.dispose(), [starGeo]);
  useEffect(() => () => skyMat.dispose(), [skyMat]);

  const starOpacity = !hasAtmosphere ? 0.92 : isNight ? 0.78 : 0.0;

  return (
    <group ref={skyRef}>
      <mesh material={skyMat} renderOrder={-10}>
        <sphereGeometry args={[45, 36, 24]} />
      </mesh>
      {starOpacity > 0.05 && (
        <points geometry={starGeo} renderOrder={-9}>
          <pointsMaterial color="#e2e8f0" size={1.25} transparent opacity={starOpacity} sizeAttenuation={false} />
        </points>
      )}
    </group>
  );
};

const TileForestInstanced: React.FC<{
  trees: TileTreeInstance[];
  verticalExag: number;
}> = React.memo(({ trees, verticalExag }) => {
  const buckets = useMemo(() => {
    const b: [TileTreeInstance[], TileTreeInstance[], TileTreeInstance[]] = [[], [], []];
    for (const t of trees) b[t.style].push(t);
    return b;
  }, [trees]);

  if (trees.length === 0) return null;

  return (
    <group>
      {buckets.map((list, spIdx) =>
        list.length > 0 ? (
          <TileTreeGroup key={spIdx} speciesIdx={spIdx} list={list} verticalExag={verticalExag} />
        ) : null
      )}
    </group>
  );
});

const TileTreeGroup: React.FC<{
  speciesIdx: number;
  list: TileTreeInstance[];
  verticalExag: number;
}> = React.memo(({ speciesIdx, list, verticalExag }) => {
  const trunkRef = useRef<THREE.InstancedMesh | null>(null);
  const canopyRef = useRef<THREE.InstancedMesh | null>(null);
  const geos = TREE_SPECIES_GEOS[speciesIdx];
  const count = list.length;

  useEffect(() => {
    const tMesh = trunkRef.current;
    const cMesh = canopyRef.current;
    if (!tMesh || !cMesh || count === 0) return;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const t = list[i];
      dummy.position.set(t.x, t.y * verticalExag, t.z);
      dummy.rotation.set(0, t.yaw, 0);
      dummy.scale.set(t.radius, t.height, t.radius);
      dummy.updateMatrix();
      tMesh.setMatrixAt(i, dummy.matrix);
      cMesh.setMatrixAt(i, dummy.matrix);

      col.setRGB(t.barkRgb[0], t.barkRgb[1], t.barkRgb[2]);
      tMesh.setColorAt(i, col);
      col.setRGB(t.foliageRgb[0], t.foliageRgb[1], t.foliageRgb[2]);
      cMesh.setColorAt(i, col);
    }
    tMesh.instanceMatrix.needsUpdate = true;
    cMesh.instanceMatrix.needsUpdate = true;
    if (tMesh.instanceColor) tMesh.instanceColor.needsUpdate = true;
    if (cMesh.instanceColor) cMesh.instanceColor.needsUpdate = true;
    tMesh.computeBoundingSphere();
    cMesh.computeBoundingSphere();
  }, [list, count, verticalExag]);

  return (
    <group>
      <instancedMesh
        key={`tt-${speciesIdx}-${count}`}
        ref={trunkRef}
        args={[geos.trunk, SHARED_TRUNK_MAT, count]}
        frustumCulled={false}
        raycast={() => null}
      />
      <instancedMesh
        key={`tc-${speciesIdx}-${count}`}
        ref={canopyRef}
        args={[geos.canopy, SHARED_CANOPY_MAT, count]}
        renderOrder={3}
        frustumCulled={false}
        raycast={() => null}
      />
    </group>
  );
});

const TileCloudsInstanced: React.FC<{
  puffs: TileCloudPuff[];
  sunColor: THREE.Color;
  nightDim: number;
  verticalExag: number;
}> = React.memo(({ puffs, sunColor, nightDim, verticalExag }) => {
  const count = puffs.length;
  const { cloudGeo, mat, uTime } = useMemo(() => {
    const offsets = new Float32Array(count * 3);
    const scales = new Float32Array(count * 2);
    const opacities = new Float32Array(count);
    const topCols = new Float32Array(count * 3);
    const baseCols = new Float32Array(count * 3);
    const lightnings = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const p = puffs[i];
      offsets[i * 3] = p.x;
      offsets[i * 3 + 1] = p.y * verticalExag;
      offsets[i * 3 + 2] = p.z;
      scales[i * 2] = p.rx;
      scales[i * 2 + 1] = p.ry;
      opacities[i] = p.density * 0.72;
      topCols[i * 3] = p.r / 255;
      topCols[i * 3 + 1] = p.g / 255;
      topCols[i * 3 + 2] = p.b / 255;
      baseCols[i * 3] = p.baseR / 255;
      baseCols[i * 3 + 1] = p.baseG / 255;
      baseCols[i * 3 + 2] = p.baseB / 255;
      lightnings[i] = p.hasLightning ? 1 : 0;
    }

    const geo = new THREE.InstancedBufferGeometry();
    const baseIdx = CLOUD_PLANE_GEO.getIndex();
    if (baseIdx) geo.setIndex(baseIdx.clone());
    geo.setAttribute('position', CLOUD_PLANE_GEO.getAttribute('position').clone());
    geo.setAttribute('uv', CLOUD_PLANE_GEO.getAttribute('uv').clone());
    geo.setAttribute('aOffset', new THREE.InstancedBufferAttribute(offsets, 3));
    geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(scales, 2));
    geo.setAttribute('aOpacity', new THREE.InstancedBufferAttribute(opacities, 1));
    geo.setAttribute('aTopColor', new THREE.InstancedBufferAttribute(topCols, 3));
    geo.setAttribute('aBaseColor', new THREE.InstancedBufferAttribute(baseCols, 3));
    geo.setAttribute('aLightning', new THREE.InstancedBufferAttribute(lightnings, 1));
    geo.instanceCount = count;

    const aOffset = attribute('aOffset', 'vec3');
    const aScale = attribute('aScale', 'vec2');
    const aOpacity = attribute('aOpacity', 'float');
    const aTopColor = attribute('aTopColor', 'vec3');
    const aBaseColor = attribute('aBaseColor', 'vec3');
    const aLightning = attribute('aLightning', 'float');

    const timeU = uniform(0);
    const uSunColor = uniform(sunColor.clone());
    const uNightDim = uniform(nightDim);

    // Camera-facing billboard vertex offset using cameraViewMatrix rows
    const camRight = vec3(cameraViewMatrix.element(0).x, cameraViewMatrix.element(1).x, cameraViewMatrix.element(2).x);
    const camUp = vec3(cameraViewMatrix.element(0).y, cameraViewMatrix.element(1).y, cameraViewMatrix.element(2).y);
    const billboardPos = aOffset
      .add(camRight.mul(positionLocal.x.mul(aScale.x)))
      .add(camUp.mul(positionLocal.y.mul(aScale.y)));

    const vUv = uv();
    const p = vUv.mul(2.0).sub(1.0);
    const d = dot(p, p);
    const inDisc = step(d, float(1.0));
    const radial = pow(max(1e-4, float(1.0).sub(d)), 1.55);
    const topGrad = smoothstep(-0.6, 0.75, p.y);
    const baseLit = mix(aBaseColor, aTopColor, topGrad).mul(
      mix(vec3(0.45), mix(vec3(1.0), uSunColor, 0.48), uNightDim)
    );
    const pulse = pow(max(1e-4, sin(timeU.mul(4.5).add(vUv.x.mul(6.0))).mul(0.5).add(0.5)), 8.0);
    const col = baseLit.add(vec3(0.55, 0.85, 1.0).mul(pulse.mul(0.55).mul(max(0.0, float(1.0).sub(d))).mul(aLightning)));

    const m = new MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
    });
    m.positionNode = billboardPos;
    m.colorNode = col;
    m.opacityNode = inDisc.mul(radial).mul(aOpacity);

    return { cloudGeo: geo, mat: m, uTime: timeU };
  }, [puffs, count, verticalExag, sunColor, nightDim]);

  useFrame((_, delta) => {
    uTime.value += Math.min(delta, 0.05);
  });

  useEffect(() => {
    return () => {
      cloudGeo.dispose();
      mat.dispose();
    };
  }, [cloudGeo, mat]);

  if (count === 0) return null;

  return (
    <mesh
      geometry={cloudGeo}
      material={mat}
      renderOrder={4}
      frustumCulled={false}
      raycast={() => null}
    />
  );
});

const TileCameraRig: React.FC<{
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  resetNonce: number;
}> = ({ zoom, onZoomChange, resetNonce }) => {
  const ctrlRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();
  const prevZoomRef = useRef<number>(zoom);
  const lastResetRef = useRef<number>(resetNonce);
  const userDraggingRef = useRef<boolean>(false);

  useEffect(() => {
    const ctrl = ctrlRef.current;
    if (!ctrl) return;
    if (resetNonce !== lastResetRef.current) {
      lastResetRef.current = resetNonce;
      camera.position.set(1.55, 1.38, 2.25);
      ctrl.target.set(0, 0.03, 0);
      ctrl.update();
      return;
    }
    if (userDraggingRef.current) return;
    if (Math.abs(zoom - prevZoomRef.current) > 0.01) {
      prevZoomRef.current = zoom;
      const goalDist = THREE.MathUtils.clamp(3.35 / Math.max(0.75, zoom), 1.25, 4.35);
      const dir = camera.position.clone().sub(ctrl.target);
      if (dir.lengthSq() > 1e-6) {
        dir.normalize().multiplyScalar(goalDist);
        camera.position.copy(ctrl.target).add(dir);
        ctrl.update();
      }
    }
  }, [zoom, resetNonce, camera]);

  return (
    <OrbitControls
      ref={ctrlRef}
      makeDefault
      target={[0, 0.03, 0]}
      enableDamping
      dampingFactor={0.08}
      enablePan={false}
      minPolarAngle={0.18}
      maxPolarAngle={1.38}
      minDistance={1.2}
      maxDistance={4.4}
      onStart={() => {
        userDraggingRef.current = true;
      }}
      onEnd={() => {
        userDraggingRef.current = false;
        const ctrl = ctrlRef.current;
        if (!ctrl) return;
        const dist = camera.position.distanceTo(ctrl.target);
        const derivedZoom = THREE.MathUtils.clamp(+(3.35 / Math.max(0.5, dist)).toFixed(2), 0.75, 2.4);
        prevZoomRef.current = derivedZoom;
        onZoomChange(derivedZoom);
      }}
    />
  );
};

function createTerrainNodeMaterial(params: {
  albedoTex: THREE.DataTexture;
  materialTex: THREE.DataTexture;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  skyZenith: THREE.Color;
  skyHorizon: THREE.Color;
  hazeColor: THREE.Color;
  cloudShadowStrength: number;
  nightDim: number;
  fogDensity: number;
  isHorizon: boolean;
}): MeshBasicNodeMaterial {
  const {
    albedoTex,
    materialTex,
    sunDir,
    sunColor,
    skyZenith,
    skyHorizon,
    hazeColor,
    cloudShadowStrength,
    nightDim,
    fogDensity,
    isHorizon,
  } = params;

  const uSunDir = uniform(sunDir.clone());
  const uSunColor = uniform(sunColor.clone());
  const uSkyZenith = uniform(skyZenith.clone());
  const uSkyHorizon = uniform(skyHorizon.clone());
  const uHazeColor = uniform(hazeColor.clone());
  const uCloudShadow = uniform(cloudShadowStrength);
  const uNightDim = uniform(nightDim);
  const uFogDensity = uniform(fogDensity);
  const bumpGain = float(isHorizon ? 0.36 : 0.68);

  const vUv = uv();
  const albSample = texture(albedoTex, vUv);
  const matSample = texture(materialTex, vUv);

  const albedo = albSample.rgb;
  const cShadow = albSample.a;
  const bx = matSample.r.sub(0.5).mul(2.0);
  const bz = matSample.g.sub(0.5).mul(2.0);
  const specMask = matSample.b;
  const lavaMask = matSample.a;

  const N = normalWorld.add(vec3(bx.mul(bumpGain), float(0.0), bz.mul(bumpGain))).normalize();
  const L = uSunDir.normalize();
  const V = cameraPosition.sub(positionWorld).normalize();
  const H = L.add(V).normalize();

  const ndl = max(0.0, dot(N, L));
  const shadowMult = float(1.0).sub(cShadow.mul(uCloudShadow));

  const hemi = mix(uSkyHorizon.mul(0.42), uSkyZenith.mul(0.55).add(vec3(0.18)), N.y.mul(0.5).add(0.5));
  const ambient = hemi.mul(mix(float(0.16), float(0.32), uNightDim));
  const direct = uSunColor.mul(ndl.mul(1.05).mul(shadowMult).mul(uNightDim));

  const shininess = mix(float(28.0), float(48.0), step(float(0.8), specMask));
  const spec = specMask
    .mul(pow(max(1e-4, dot(N, H)), shininess))
    .mul(uNightDim.mul(0.25).add(0.48))
    .mul(ndl)
    .mul(shadowMult);

  const baseLit = albedo.mul(ambient.add(direct)).add(uSunColor.mul(spec));
  const lavaGlow = albedo.mul(1.45).add(vec3(0.45, 0.12, 0.02));
  const withLava = mix(baseLit, lavaGlow, step(float(0.1), lavaMask).mul(lavaMask));

  const dist = length(cameraPosition.sub(positionWorld));
  const fogInput = max(1e-4, max(0.0, dist.sub(1.8)).mul(uFogDensity));
  const fogFactor = float(1.0).sub(exp(pow(fogInput, 1.35).negate())).mul(step(1e-5, uFogDensity));
  const color = mix(withLava, uHazeColor, clamp(fogFactor, 0.0, 0.98));

  const m = new MeshBasicNodeMaterial();
  m.colorNode = color;
  return m;
}

// ============================================================================
// MAIN SCENE CONTENT & CANVAS WRAPPER
// ============================================================================

const TileTerrainSceneContent: React.FC<TileTerrainScene3DProps> = ({
  meshData,
  surfaceModel,
  activeTile,
  neighborTiles,
  timeOfDayDeg,
  zoom,
  onZoomChange,
  resetNonce,
  showClouds3D,
  hasAtmosphere,
  pBarAtmo,
  verticalExag = 0.6,
  onSelectTile,
}) => {
  const radTOD = (timeOfDayDeg * Math.PI) / 180;
  const isNight = timeOfDayDeg < -5 || timeOfDayDeg > 185;
  const isSunset = !isNight && (timeOfDayDeg < 22 || timeOfDayDeg > 158);
  const nightDim = isNight ? 0.34 : isSunset ? 0.78 : 1.0;

  const sunDir = useMemo(() => {
    return new THREE.Vector3(
      Math.cos(radTOD) * 0.82,
      Math.max(0.16, Math.sin(radTOD) * 0.85 + 0.25),
      0.42
    ).normalize();
  }, [radTOD]);

  const sunColor = useMemo(() => {
    const base = new THREE.Color(surfaceModel.starColorHex || '#fff4e6');
    if (isSunset) base.lerp(new THREE.Color('#ff9a52'), 0.52);
    if (isNight) base.lerp(new THREE.Color('#7aa2f7'), 0.65);
    return base;
  }, [surfaceModel.starColorHex, isSunset, isNight]);

  const hazeColor = useMemo(() => {
    if (isNight) return new THREE.Color('#0c1528');
    if (isSunset) return new THREE.Color('#c8764c');
    return new THREE.Color(hasAtmosphere ? surfaceModel.skyHorizonHex : '#050912');
  }, [surfaceModel.skyHorizonHex, hasAtmosphere, isNight, isSunset]);

  const fogDensity = hasAtmosphere
    ? Math.min(0.28, 0.08 + surfaceModel.cloudOpacity * 0.14 + Math.min(0.06, pBarAtmo * 0.015))
    : 0.025;

  const { albedoTex, materialTex } = useMemo(() => {
    const aTex = new THREE.DataTexture(meshData.albedoRgba, meshData.texRes, meshData.texRes, THREE.RGBAFormat);
    aTex.colorSpace = THREE.SRGBColorSpace;
    aTex.wrapS = THREE.MirroredRepeatWrapping;
    aTex.wrapT = THREE.MirroredRepeatWrapping;
    aTex.generateMipmaps = true;
    aTex.minFilter = THREE.LinearMipmapLinearFilter;
    aTex.magFilter = THREE.LinearFilter;
    aTex.anisotropy = 4;
    aTex.flipY = false;
    aTex.needsUpdate = true;

    const mTex = new THREE.DataTexture(meshData.materialRgba, meshData.texRes, meshData.texRes, THREE.RGBAFormat);
    mTex.wrapS = THREE.MirroredRepeatWrapping;
    mTex.wrapT = THREE.MirroredRepeatWrapping;
    mTex.generateMipmaps = true;
    mTex.minFilter = THREE.LinearMipmapLinearFilter;
    mTex.magFilter = THREE.LinearFilter;
    mTex.anisotropy = 4;
    mTex.flipY = false;
    mTex.needsUpdate = true;

    return { albedoTex: aTex, materialTex: mTex };
  }, [meshData]);

  const terrainGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(meshData.positions, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(meshData.normals, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(meshData.uvs, 2));
    g.setIndex(new THREE.BufferAttribute(meshData.indices, 1));
    return g;
  }, [meshData]);

  const horizonGeo = useMemo(() => {
    const g = new THREE.CircleGeometry(18, 64);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = (pos.getX(i) + 1) * 0.5;
      uvs[i * 2 + 1] = (pos.getZ(i) + 1) * 0.5;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    return g;
  }, []);

  const borderLineObj = useMemo(() => {
    const pts = meshData.perimeterPositions;
    // Duplicate first vertex to close loop with THREE.Line (WebGPURenderer does not support THREE.LineLoop)
    const scaled = new Float32Array(pts.length + 3);
    for (let i = 0; i < pts.length; i += 3) {
      scaled[i] = pts[i];
      scaled[i + 1] = pts[i + 1] * verticalExag + 0.006;
      scaled[i + 2] = pts[i + 2];
    }
    if (pts.length >= 3) {
      scaled[pts.length] = scaled[0];
      scaled[pts.length + 1] = scaled[1];
      scaled[pts.length + 2] = scaled[2];
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(scaled, 3));
    const m = new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.72 });
    return new THREE.Line(g, m);
  }, [meshData.perimeterPositions, verticalExag]);

  const { terrainMat, horizonMat } = useMemo(() => {
    const common = {
      albedoTex,
      materialTex,
      sunDir,
      sunColor,
      skyZenith: new THREE.Color(hasAtmosphere ? surfaceModel.skyColorHex : '#141e30'),
      skyHorizon: new THREE.Color(hasAtmosphere ? surfaceModel.skyHorizonHex : '#1e293b'),
      hazeColor,
      cloudShadowStrength: showClouds3D ? Math.min(0.42, surfaceModel.cloudOpacity * 0.48) : 0,
      nightDim,
      fogDensity,
    };
    return {
      terrainMat: createTerrainNodeMaterial({ ...common, isHorizon: false }),
      horizonMat: createTerrainNodeMaterial({ ...common, isHorizon: true }),
    };
  }, [albedoTex, materialTex, sunDir, sunColor, hasAtmosphere, surfaceModel.skyColorHex, surfaceModel.skyHorizonHex, hazeColor, showClouds3D, surfaceModel.cloudOpacity, nightDim, fogDensity]);

  const gasFloorMat = useMemo(() => {
    const pal = surfaceModel.atmospherePalette;
    const uBandDark = uniform(new THREE.Color(pal.bandDarkRgb[0] / 255, pal.bandDarkRgb[1] / 255, pal.bandDarkRgb[2] / 255));
    const uBandLight = uniform(new THREE.Color(pal.bandLightRgb[0] / 255, pal.bandLightRgb[1] / 255, pal.bandLightRgb[2] / 255));
    const uTileTint = uniform(new THREE.Color(activeTile.biomeColor || surfaceModel.skyHorizonHex));
    const uHazeColor = uniform(hazeColor.clone());
    const uSeed = uniform(meshData.tileSeed);
    const uNightDim = uniform(nightDim);
    const uFogDensity = uniform(Math.max(0.11, fogDensity));

    const wave = sin(positionWorld.z.mul(5.2).add(sin(positionWorld.x.mul(2.1).add(uSeed.mul(0.01))).mul(1.35)))
      .mul(0.5)
      .add(0.5);
    const fine = sin(positionWorld.z.mul(14.0).sub(positionWorld.x.mul(1.8)).add(uSeed.mul(0.03)))
      .mul(0.5)
      .add(0.5);
    const base = mix(uBandDark, mix(uTileTint, uBandLight, 0.55), wave.mul(0.72).add(fine.mul(0.28))).mul(
      mix(float(0.38), float(1.0), uNightDim)
    );
    const dist = length(cameraPosition.sub(positionWorld));
    const fogInput = max(1e-4, max(0.0, dist.sub(1.5)).mul(uFogDensity));
    const fogFactor = float(1.0).sub(exp(pow(fogInput, 1.35).negate())).mul(step(1e-5, uFogDensity));

    const m = new MeshBasicNodeMaterial();
    m.colorNode = mix(base, uHazeColor, clamp(fogFactor, 0.0, 0.98));
    return m;
  }, [surfaceModel.atmospherePalette, activeTile.biomeColor, surfaceModel.skyHorizonHex, hazeColor, meshData.tileSeed, nightDim, fogDensity]);

  useEffect(() => {
    return () => {
      albedoTex.dispose();
      materialTex.dispose();
    };
  }, [albedoTex, materialTex]);
  useEffect(() => () => terrainGeo.dispose(), [terrainGeo]);
  useEffect(() => () => horizonGeo.dispose(), [horizonGeo]);
  useEffect(() => {
    return () => {
      borderLineObj.geometry.dispose();
      (borderLineObj.material as THREE.Material).dispose();
    };
  }, [borderLineObj]);
  useEffect(() => {
    return () => {
      terrainMat.dispose();
      horizonMat.dispose();
    };
  }, [terrainMat, horizonMat]);
  useEffect(() => () => gasFloorMat.dispose(), [gasFloorMat]);

  return (
    <>
      <TileSkyDome
        surfaceModel={surfaceModel}
        sunDir={sunDir}
        sunColor={sunColor}
        hasAtmosphere={hasAtmosphere}
        isSunset={isSunset}
        isNight={isNight}
      />

      <hemisphereLight
        args={[
          hasAtmosphere ? surfaceModel.skyColorHex : '#334155',
          hasAtmosphere ? surfaceModel.skyHorizonHex : '#0f172a',
          isNight ? 0.35 : 0.72,
        ]}
      />
      <directionalLight
        position={[sunDir.x * 8, sunDir.y * 8, sunDir.z * 8]}
        color={sunColor}
        intensity={isNight ? 0.35 : 1.65}
      />

      {surfaceModel.isNoSurface ? (
        <mesh geometry={horizonGeo} material={gasFloorMat} position={[0, -0.35, 0]} />
      ) : (
        <>
          <mesh geometry={horizonGeo} material={horizonMat} position={[0, -0.004, 0]} />
          <mesh geometry={terrainGeo} material={terrainMat} scale={[1, verticalExag, 1]} />
        </>
      )}

      <primitive object={borderLineObj} />

      {!surfaceModel.isNoSurface && (
        <TileForestInstanced trees={meshData.trees} verticalExag={verticalExag} />
      )}

      {showClouds3D && (
        <TileCloudsInstanced
          puffs={meshData.cloudPuffs}
          sunColor={sunColor}
          nightDim={nightDim}
          verticalExag={verticalExag}
        />
      )}

      {/* Stable slot keys prevent portal unmount race during startTransition */}
      {meshData.corners.map((cA, s) => {
        const cB = meshData.corners[(s + 1) % meshData.sides];
        const nb = neighborTiles[s];
        if (!nb) return null;
        const midX = (cA[0] + cB[0]) * 0.5 * 1.12;
        const midZ = (cA[1] + cB[1]) * 0.5 * 1.12;
        return (
          <Html key={`nb-slot-${s}`} position={[midX, 0.04, midZ]} center zIndexRange={[10, 0]}>
            <button
              type="button"
              onClick={() => onSelectTile(nb.tile)}
              className="px-1.5 py-0.5 rounded bg-slate-950/85 hover:bg-slate-800 text-slate-200 font-mono font-bold text-[10px] leading-none shadow-md cursor-pointer transition whitespace-nowrap"
              style={{ border: `1.2px solid ${nb.tile.biomeColor || '#38bdf8'}` }}
              title={`Travel ${nb.compass} → ${nb.tile.biomeName}`}
            >
              {nb.compass}
            </button>
          </Html>
        );
      })}

      <TileCameraRig zoom={zoom} onZoomChange={onZoomChange} resetNonce={resetNonce} />
    </>
  );
};

export const TileTerrainScene3D: React.FC<TileTerrainScene3DProps> = (props) => {
  return (
    <Canvas
      className={props.isFullscreen ? 'w-full h-full block' : 'w-full h-[380px] sm:h-[440px] block'}
      camera={{ position: [1.55, 1.38, 2.25], fov: 40, near: 0.05, far: 100 }}
      dpr={[1, 2]}
      gl={createWebGPURenderer()}
    >
      <TileTerrainSceneContent {...props} />
    </Canvas>
  );
};
