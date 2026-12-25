/**
 * Zook Astro — Three.js / R3F Planetary Voxel & Globe Scene
 *
 * Rendering layer: pure 3D scene rendering (zero UI toolbars/HUDs, zero generation logic).
 */

import React, { useMemo } from 'react';
import { Canvas, ThreeEvent, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { PlanetarySurfaceModel } from '../data/surfaceModelData';
import type { AtmoSkyAndLighting, VoxelSubMode } from '../data/voxelData';
import type { RenderedVoxelSector } from './voxelMeshBuilder';
import { PlanetarySkyDome } from './PlanetarySkyDome';
import { VoxelCameraRig } from './VoxelCameraRig';
import { VoxelForest3D } from './VoxelForest3D';
import { getColonyCityLightConfig } from '../../rendering/cityLightsTextureGen';
import type { ColonyDesignation } from '../../../../core/generation/empireGen';

const CITY_LIGHTS_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  void main() {
    vUv = uv;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CITY_LIGHTS_FRAG = /* glsl */ `
  uniform sampler2D uCityMap;
  uniform vec3 uLightDir;
  uniform vec3 uCityColor;
  uniform float uIntensity;
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  void main() {
    float ndl = dot(normalize(vNormalWorld), normalize(uLightDir));
    float nightMask = smoothstep(0.14, -0.20, ndl);
    float raw = texture2D(uCityMap, vUv).r;
    float cityMask = smoothstep(0.90 - uIntensity * 0.76, 0.99, raw);
    float core = pow(max(1e-4, cityMask), 2.2);
    vec3 col = mix(uCityColor, vec3(1.0, 0.97, 0.91), core * 0.62);
    float glow = (cityMask * 1.15 + core * 0.95) * nightMask;
    gl_FragColor = vec4(col * glow, clamp(glow, 0.0, 1.0));
  }
`;

const GlobeCityLightsShell: React.FC<{
  radius: number;
  cityMap: THREE.DataTexture;
  designation: ColonyDesignation;
  empireColor?: string;
}> = ({ radius, cityMap, designation, empireColor }) => {
  const mat = useMemo(() => {
    const cfg = getColonyCityLightConfig(designation, empireColor);
    return new THREE.ShaderMaterial({
      vertexShader: CITY_LIGHTS_VERT,
      fragmentShader: CITY_LIGHTS_FRAG,
      uniforms: {
        uCityMap: { value: cityMap },
        uLightDir: { value: new THREE.Vector3(110, 84, 90).normalize() },
        uCityColor: { value: new THREE.Color(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]) },
        uIntensity: { value: cfg.intensity },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
  }, [cityMap, designation, empireColor]);

  React.useEffect(() => () => mat.dispose(), [mat]);

  return (
    <mesh material={mat} raycast={() => null}>
      <sphereGeometry args={[radius + 0.03, 96, 64]} />
    </mesh>
  );
};

const UP_VEC = new THREE.Vector3(0, 1, 0);

const RotatingGroup: React.FC<{
  autoSpin: boolean;
  groupRef: React.RefObject<THREE.Group | null>;
  children: React.ReactNode;
}> = ({ autoSpin, groupRef, children }) => {
  useFrame((_, delta) => {
    if (autoSpin && groupRef.current) {
      groupRef.current.rotation.y += delta * 0.22;
    }
  });
  return <group ref={groupRef}>{children}</group>;
};

const GlobeSelectionPointer: React.FC<{ lat: number; lon: number; radius: number }> = ({
  lat,
  lon,
  radius,
}) => {
  const { pos, quat } = useMemo(() => {
    const latRad = (lat * Math.PI) / 180;
    const lonRad = (lon * Math.PI) / 180;
    const normal = new THREE.Vector3(
      Math.cos(latRad) * Math.cos(lonRad),
      Math.sin(latRad),
      -Math.cos(latRad) * Math.sin(lonRad)
    ).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(UP_VEC, normal);
    return { pos: normal.multiplyScalar(radius + 0.15), quat: q };
  }, [lat, lon, radius]);

  return (
    <group position={pos} quaternion={quat}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]}>
        <ringGeometry args={[0.65, 1.05, 32]} />
        <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} transparent opacity={0.95} />
      </mesh>
      <mesh position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.08, 0.12, 2.2, 12]} />
        <meshBasicMaterial color="#38bdf8" />
      </mesh>
      <mesh position={[0, 2.55, 0]}>
        <octahedronGeometry args={[0.45, 0]} />
        <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={1.6} roughness={0.2} />
      </mesh>
    </group>
  );
};

const ChunkSelectionPointer: React.FC<{ position: [number, number, number] }> = ({ position }) => (
  <group position={position}>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.18, 0]}>
      <ringGeometry args={[0.9, 1.45, 32]} />
      <meshBasicMaterial color="#38bdf8" side={THREE.DoubleSide} transparent opacity={0.92} />
    </mesh>
    <mesh position={[0, 1.6, 0]}>
      <cylinderGeometry args={[0.1, 0.14, 3.0, 12]} />
      <meshBasicMaterial color="#38bdf8" />
    </mesh>
    <mesh position={[0, 3.35, 0]}>
      <octahedronGeometry args={[0.55, 0]} />
      <meshStandardMaterial color="#38bdf8" emissive="#0ea5e9" emissiveIntensity={1.6} roughness={0.2} />
    </mesh>
  </group>
);

export interface VoxelScene3DProps {
  subMode: VoxelSubMode;
  camDist: number;
  globeRadius: number;
  pressureBar: number;
  surfaceModel: PlanetarySurfaceModel;
  skyLighting: AtmoSkyAndLighting;
  activeSector: RenderedVoxelSector | null;
  globeTextures: {
    surfaceMap: THREE.DataTexture;
    bumpMap: THREE.DataTexture;
    normalMap: THREE.DataTexture;
    cloudMap: THREE.DataTexture;
    cityLightsMap?: THREE.DataTexture | null;
  };
  colonyDesignation?: ColonyDesignation;
  empireColor?: string;
  biomeTextures: {
    detailMap: THREE.DataTexture;
    bumpMap: THREE.DataTexture;
    waterBumpMap: THREE.DataTexture;
  };
  voxelBlockAtlas: THREE.Texture | null;
  texVersion: number;
  useBiomeTint: boolean;
  includeClouds: boolean;
  autoSpin: boolean;
  autoLod: boolean;
  lodLevel: number;
  verticalBoxIdx: number;
  isSectorLoading: boolean;
  selectedCoords: { lat: number; lon: number };
  chunkPinPos: [number, number, number] | null;
  groupRef: React.RefObject<THREE.Group | null>;
  onPointerMove: (e: ThreeEvent<PointerEvent>) => void;
  onPointerOut: () => void;
  onSurfaceClick: (e: ThreeEvent<MouseEvent>) => void;
  onChangeLod: (lod: number) => void;
  onChangeVerticalBox: (box: number) => void;
  onAutoExitToPlanet: () => void;
  onEdgeCrossSwap: (coords: { lat: number; lon: number }) => void;
  onAltitudeUpdate: (info: { aglM: number; aslM: number }) => void;
}

export const VoxelScene3D: React.FC<VoxelScene3DProps> = ({
  subMode,
  camDist,
  globeRadius,
  pressureBar,
  surfaceModel,
  skyLighting,
  activeSector,
  globeTextures,
  biomeTextures,
  colonyDesignation,
  empireColor,
  voxelBlockAtlas,
  texVersion,
  useBiomeTint,
  includeClouds,
  autoSpin,
  autoLod,
  lodLevel,
  verticalBoxIdx,
  isSectorLoading,
  selectedCoords,
  chunkPinPos,
  groupRef,
  onPointerMove,
  onPointerOut,
  onSurfaceClick,
  onChangeLod,
  onChangeVerticalBox,
  onAutoExitToPlanet,
  onEdgeCrossSwap,
  onAltitudeUpdate,
}) => {
  const voxelChunk = activeSector?.chunk ?? null;

  return (
    <Canvas
      key={`${subMode}`}
      camera={{ position: [camDist * 0.72, camDist * 0.44, camDist * 0.72], fov: 45, near: 0.2, far: 1600 }}
      dpr={[1, 2]}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <PlanetarySkyDome
        surfaceModel={surfaceModel}
        skyLighting={skyLighting}
        pressureBar={pressureBar}
        mode={subMode}
        globeRadius={globeRadius}
      />

      <hemisphereLight
        args={[
          skyLighting.hemiSkyHex,
          skyLighting.hemiGroundHex,
          0.55 + skyLighting.atmoDensity * 0.25,
        ]}
      />
      <ambientLight intensity={0.18 + skyLighting.atmoDensity * 0.14} color={skyLighting.hemiSkyHex} />
      <directionalLight position={[110, 84, 90]} intensity={1.95} color={skyLighting.sunLightHex} />
      <directionalLight
        position={[-65, -35, -55]}
        intensity={0.22 + skyLighting.atmoDensity * 0.18}
        color={skyLighting.horizonHex}
      />

      <RotatingGroup autoSpin={autoSpin} groupRef={groupRef}>
        {subMode === 'planet' ? (
          <>
            <mesh onPointerMove={onPointerMove} onPointerOut={onPointerOut} onClick={onSurfaceClick}>
              <sphereGeometry args={[globeRadius, 128, 96]} />
              <meshStandardMaterial
                map={globeTextures.surfaceMap}
                normalMap={globeTextures.normalMap}
                normalScale={new THREE.Vector2(surfaceModel.isNoSurface ? 0.35 : 1.15, surfaceModel.isNoSurface ? 0.35 : 1.15)}
                roughness={surfaceModel.isNoSurface ? 0.92 : surfaceModel.hasLiquid ? 0.65 : 0.88}
                metalness={0.05}
              />
            </mesh>

            {includeClouds && surfaceModel.cloudOpacity > 0.04 && (
              <mesh>
                <sphereGeometry args={[globeRadius + 0.35, 96, 64]} />
                <meshStandardMaterial
                  map={globeTextures.cloudMap}
                  transparent
                  opacity={0.85}
                  roughness={0.95}
                  depthWrite={false}
                />
              </mesh>
            )}

            {colonyDesignation && globeTextures.cityLightsMap && (
              <GlobeCityLightsShell
                radius={globeRadius}
                cityMap={globeTextures.cityLightsMap}
                designation={colonyDesignation}
                empireColor={empireColor}
              />
            )}

            <GlobeSelectionPointer lat={selectedCoords.lat} lon={selectedCoords.lon} radius={globeRadius} />
          </>
        ) : (
          voxelChunk && (
            <>
              {activeSector?.solid && (
                <mesh
                  geometry={activeSector.solid.geometry}
                  onPointerMove={onPointerMove}
                  onPointerOut={onPointerOut}
                  onClick={onSurfaceClick}
                >
                  <meshStandardMaterial
                    key={`solid-mat-${texVersion}-${useBiomeTint ? 'tint' : 'raw'}`}
                    vertexColors={useBiomeTint}
                    map={voxelChunk.isNoSurface ? undefined : voxelBlockAtlas || biomeTextures.detailMap}
                    roughness={voxelChunk.isNoSurface ? 0.95 : 0.86}
                    metalness={0.04}
                  />
                </mesh>
              )}

              {activeSector?.outerSkirt && (
                <mesh geometry={activeSector.outerSkirt} onClick={onSurfaceClick}>
                  <meshStandardMaterial
                    vertexColors
                    map={voxelChunk.isNoSurface ? undefined : biomeTextures.detailMap}
                    roughness={voxelChunk.isNoSurface ? 0.95 : 0.9}
                    metalness={0.02}
                    side={THREE.DoubleSide}
                  />
                </mesh>
              )}

              {activeSector?.emissive && (
                <mesh
                  geometry={activeSector.emissive.geometry}
                  onPointerMove={onPointerMove}
                  onPointerOut={onPointerOut}
                >
                  <meshStandardMaterial
                    vertexColors
                    map={voxelBlockAtlas || biomeTextures.detailMap}
                    emissive="#ff4d00"
                    emissiveIntensity={1.25}
                    roughness={0.4}
                  />
                </mesh>
              )}

              {activeSector?.liquid && (
                <mesh
                  geometry={activeSector.liquid.geometry}
                  renderOrder={1}
                  onPointerMove={onPointerMove}
                  onPointerOut={onPointerOut}
                  onClick={onSurfaceClick}
                >
                  <meshStandardMaterial
                    key={`liquid-mat-${texVersion}`}
                    vertexColors
                    map={voxelBlockAtlas || undefined}
                    bumpMap={biomeTextures.waterBumpMap}
                    bumpScale={0.08}
                    transparent
                    opacity={0.72}
                    roughness={0.12}
                    metalness={0.22}
                    depthWrite={false}
                    side={THREE.DoubleSide}
                  />
                </mesh>
              )}

              {activeSector?.algal && (
                <mesh
                  geometry={activeSector.algal.geometry}
                  renderOrder={2}
                  onPointerMove={onPointerMove}
                  onPointerOut={onPointerOut}
                  onClick={onSurfaceClick}
                >
                  <meshStandardMaterial
                    key={`algal-mat-${texVersion}`}
                    vertexColors
                    map={voxelBlockAtlas || undefined}
                    transparent
                    opacity={0.55}
                    roughness={0.48}
                    metalness={0.05}
                    depthWrite={false}
                    side={THREE.DoubleSide}
                  />
                </mesh>
              )}

              {activeSector?.clouds && (
                <mesh geometry={activeSector.clouds.geometry}>
                  <meshStandardMaterial
                    vertexColors
                    map={voxelBlockAtlas || undefined}
                    transparent
                    opacity={voxelChunk.isNoSurface ? 0.62 : 0.42}
                    roughness={0.96}
                    depthWrite={false}
                  />
                </mesh>
              )}

              <VoxelForest3D forest={activeSector?.forest ?? null} />

              {chunkPinPos && <ChunkSelectionPointer position={chunkPinPos} />}
            </>
          )
        )}
      </RotatingGroup>

      <VoxelCameraRig
        subMode={subMode}
        voxelChunk={voxelChunk}
        isSectorLoading={isSectorLoading}
        surfaceModel={surfaceModel}
        globeRadius={globeRadius}
        autoLod={autoLod}
        currentLod={lodLevel}
        verticalBoxIdx={verticalBoxIdx}
        onChangeLod={onChangeLod}
        onChangeVerticalBox={onChangeVerticalBox}
        onAutoExitToPlanet={onAutoExitToPlanet}
        onEdgeCrossSwap={onEdgeCrossSwap}
        onAltitudeUpdate={onAltitudeUpdate}
      />
    </Canvas>
  );
};
