/**
 * Zook Astro — Stage 3 Unified WebGPU 3D Planetary Surface Globe (`SurfaceGlobe3D`)
 *
 * Samples the EXACT SAME `RGBA16F` mipmapped `texture_2d_array` tile atlas as
 * Orrery 3D and Telemetry Modal `Surface Live` via `UNIT_CUBESPHERE_HIGH` and
 * `createTSLAtlasPlanetMaterial`.
 *
 * Zero main-thread texture baking, zero `dispose()` / zero shader recompilation
 * on layer, cloud, overlay, world, or view switches (<1 ms uniform updates).
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { type ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { TrackpadOrbitControls } from '../../../../core/rendering/TrackpadOrbitControls';
import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../../types/astrophysics';
import type { SurfaceDisplayLayer } from '../data/surfaceModelData';
import { SURFACE_OVERLAY_FLAGS, hasOverlayFlag } from '../data/surfaceDisplayState';
import { createGlobeClimateFlowTexture } from '../../../../core/rendering/webgpu/planetGen/planetClimateFlowTexture';
import type { AlienPhenotypeId, ColonyDesignation } from '../../../../core/data/empireData';
import { getColonyCityLightConfig } from '../../rendering/cityLightsTextureGen';
import {
  UNIT_CUBESPHERE_HIGH,
  WebGPUCanvas,
  cityPlacementModeToFloat,
  createInstancedStarfield,
  createTSLAtlasCloudLayerMaterial,
  createTSLAtlasPlanetMaterial,
  createTSLFallbackCloudLayerMaterial,
  createTSLFallbackPlanetMaterial,
  createTSLPlanetAtmosphereMaterial,
  createTSLPlanetRingMaterial,
  createTSLVolumetricGlobeCloudsMaterial,
  createTSLVoronoiOverlayMaterial,
  VOLUMETRIC_CLOUD_R_OUTER,
  deriveMagnetosphericAurora,
  encodeRuralIntensity,
  getLoadedCustomAlbedoTexture,
  GslGlobeController,
  reportSplatTelemetry,
  resolveColonyCityPlacementMode,
  resolveColonyEconomyProfile,
  resolveSplatBudget,
  useCustomSurfaceMapsVersion,
  type ColonyCitySite,
  type GlobeVoronoiSiteData,
  type PlanetParams,
  type PlanetVisualPalette,
  type RoadSegment,
} from '../../../../core/rendering/webgpu';
import { useGraphicsSettings, type VolumetricSplatsMode } from '../../../../core/rendering/graphicsSettings';
import {
  resolveOrbitalSecondaryStar,
  type LightingScenario,
} from '../../../../core/rendering/webgpu/planetGen';
import { useRendererPlanetAtlas } from '../../rendering/orrerySurfaceSource';
import {
  SurfaceGlobeCityOverlay,
  buildGlobeCityMarkerSpecs,
  createGlobeMarkerDomRefs,
  projectGlobeCityMarkers,
  type GlobeBadgeOverride,
  type GlobeCityMarkerSpec,
  type GlobeMarkerDomRefs,
} from './SurfaceGlobeCityOverlay';

export type SurfaceGlobeLightingPreset = 'dayside' | 'term' | 'night';

export interface SurfaceGlobe3DProps {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  zone?: RealisticPlanetaryZone | null;
  stars?: RealisticStarNode[] | null;
  planetParams: PlanetParams;
  visualPalette: PlanetVisualPalette;
  displayLayer: SurfaceDisplayLayer;
  cloudCoverage: number;
  overlayFlags: number;
  selectedCoords: { lat: number; lon: number };
  lightingPreset: SurfaceGlobeLightingPreset;
  autoSpin: boolean;
  colonyDesignation?: ColonyDesignation;
  colonyPopulation?: number;
  colonyPhenotypeId?: AlienPhenotypeId;
  empireColor?: string;
  citySites?: readonly ColonyCitySite[];
  roadSegments?: readonly RoadSegment[];
  interCityRoadCount?: number;
  planetRadiusM?: number;
  customOverlayTexture?: THREE.Texture | null;
  voronoiSites?: readonly GlobeVoronoiSiteData[] | null;
  showVoronoiBorders?: boolean;
  useEarthRegions?: boolean;
  districtBadgeMode?: boolean;
  badgeByIndex?: readonly (GlobeBadgeOverride | undefined)[];
  disableGlobalRural?: boolean;
  rtsControlMode?: boolean;
  active?: boolean;
  /** Optional override forcing classic shells (`false`), hybrid (`true`/`'hybrid'`), or full surface surfels (`'full'`). */
  forceVolumetricSplats?: boolean | VolumetricSplatsMode;
  /** Optional override for magnetospheric polar aurora curtain intensity (`0` off, `0..2` HDR radiance). */
  auroraIntensity?: number;
  /** Optional gas-giant atmospheric chemistry archetype (`0`=Jupiter, `1`=Saturn, `2`=Ice Giant, `3`=Hot Jupiter). */
  gasGiantStyle?: number;
  /** Optional lighting showcase scenario (`'auto' | 'binary' | 'ringed-moon'`). */
  lightingScenario?: LightingScenario;
  onHoverCoords?: (coords: { lat: number; lon: number } | null) => void;
  onSelectCoords: (coords: { lat: number; lon: number }) => void;
  onDoubleClickCoords: (coords: { lat: number; lon: number }) => void;
  onUserInteract?: () => void;
  className?: string;
}

const PLANET_RADIUS = 1.0;
const DRAG_TOLERANCE_PX = 14;
const DOUBLE_TAP_WINDOW_MS = 450;

const LIGHTING_SUN_POSITIONS: Record<SurfaceGlobeLightingPreset, THREE.Vector3> = {
  dayside: new THREE.Vector3(24, 10, 14),
  term: new THREE.Vector3(4, 5, 28),
  night: new THREE.Vector3(-24, 5, -10),
};

function latLonToLocalVec3(lat: number, lon: number, r: number): THREE.Vector3 {
  const latRad = (lat * Math.PI) / 180;
  const lonRad = (lon * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  return new THREE.Vector3(
    r * cosLat * Math.sin(lonRad),
    r * Math.sin(latRad),
    r * cosLat * Math.cos(lonRad)
  );
}

function localUnitVecToLatLon(localDir: THREE.Vector3): { lat: number; lon: number } {
  const lat = +Math.max(
    -90,
    Math.min(90, (Math.asin(Math.max(-1, Math.min(1, localDir.y))) * 180) / Math.PI)
  ).toFixed(2);
  const lon = +Math.max(
    -180,
    Math.min(180, (Math.atan2(localDir.x, localDir.z) * 180) / Math.PI)
  ).toFixed(2);
  return { lat, lon };
}

const DeepSpaceStarfield: React.FC = () => {
  const starfield = useMemo(() => {
    const count = 1400;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    let s = 0x2c1b3c6d;
    const rand = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const r = 95 + rand() * 45;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      positions[i * 3] = r * sq * Math.cos(th);
      positions[i * 3 + 1] = r * u;
      positions[i * 3 + 2] = r * sq * Math.sin(th);
      const b = 0.35 + rand() * 0.55;
      colors[i * 3] = b * (0.86 + rand() * 0.14);
      colors[i * 3 + 1] = b * 0.92;
      colors[i * 3 + 2] = b * (0.92 + rand() * 0.08);
      sizes[i] = 0.8 + rand() * 1.1;
    }
    const sf = createInstancedStarfield({
      positions, colors, sizes, count,
      style: 'soft-glow', opacity: 0.78, distanceScale: 124,
      minDistance: 20, minPixelSize: 1.2, maxPixelSize: 2.8,
    });
    sf.sprite.raycast = () => null;
    return sf;
  }, []);

  useEffect(() => () => starfield.dispose(), [starfield]);
  return <primitive object={starfield.sprite} renderOrder={-5} raycast={() => null} />;
};

const CoordPinBeacon: React.FC<{ coords: { lat: number; lon: number } }> = ({ coords }) => {
  const { position, quaternion } = useMemo(() => {
    const pos = latLonToLocalVec3(coords.lat, coords.lon, PLANET_RADIUS * 1.007);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), pos.clone().normalize());
    return { position: pos, quaternion: q };
  }, [coords.lat, coords.lon]);

  const res = useMemo(() => ({
    coreGeo: new THREE.SphereGeometry(0.017, 14, 14),
    ringGeo: new THREE.RingGeometry(0.028, 0.04, 32),
    spireGeo: new THREE.CylinderGeometry(0.0025, 0.006, 0.09, 8, 1, true),
    coreMat: new THREE.MeshBasicMaterial({ color: '#58c4ff', depthWrite: false }),
    ringMat: new THREE.MeshBasicMaterial({
      color: '#f5b84c', transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
    spireMat: new THREE.MeshBasicMaterial({
      color: '#58c4ff', transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
  }), []);

  useEffect(() => () => {
    res.coreGeo.dispose(); res.ringGeo.dispose(); res.spireGeo.dispose();
    res.coreMat.dispose(); res.ringMat.dispose(); res.spireMat.dispose();
  }, [res]);

  return (
    <group position={position} quaternion={quaternion}>
      <mesh geometry={res.coreGeo} material={res.coreMat} raycast={() => null} />
      <mesh geometry={res.ringGeo} material={res.ringMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.003, 0]} raycast={() => null} />
      <mesh geometry={res.spireGeo} material={res.spireMat} position={[0, 0.048, 0]} raycast={() => null} />
    </group>
  );
};

interface GlobeSceneProps extends Omit<SurfaceGlobe3DProps, 'className'> {
  active: boolean;
  markerSpecs: readonly GlobeCityMarkerSpec[];
  markerDomRefs: React.MutableRefObject<GlobeMarkerDomRefs>;
}

const SurfaceGlobeScene: React.FC<GlobeSceneProps> = ({
  planet, moon, zone, stars, planetParams, visualPalette,
  displayLayer, cloudCoverage, overlayFlags,
  selectedCoords, lightingPreset, autoSpin, colonyDesignation, colonyPopulation, colonyPhenotypeId, empireColor, citySites, roadSegments, interCityRoadCount = 0, planetRadiusM = 637_100, customOverlayTexture = null, voronoiSites = null, showVoronoiBorders = true, useEarthRegions = false, disableGlobalRural = false, rtsControlMode = false, forceVolumetricSplats, auroraIntensity, gasGiantStyle, lightingScenario = 'auto', active,
  markerSpecs, markerDomRefs,
  onHoverCoords, onSelectCoords, onDoubleClickCoords, onUserInteract,
}) => {
  const spinGroupRef = useRef<THREE.Group | null>(null);
  const planetMeshRef = useRef<THREE.Mesh | null>(null);
  const cloudMeshRef = useRef<THREE.Mesh | null>(null);
  const gfx = useGraphicsSettings();
  const splatMode: VolumetricSplatsMode =
    forceVolumetricSplats === undefined
      ? gfx.globeVolumetricSplats
      : typeof forceVolumetricSplats === 'boolean'
        ? forceVolumetricSplats
          ? 'hybrid'
          : 'off'
        : forceVolumetricSplats;
  const useSplatClouds = splatMode !== 'off';
  const useFullPlanetSplats = splatMode === 'full';
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const isWebGpu = (gl as { backend?: { isWebGPUBackend?: boolean } })?.backend?.isWebGPUBackend === true;
  const gslControllerRef = useRef<GslGlobeController | null>(null);
  const gslLightDirRef = useRef(LIGHTING_SUN_POSITIONS.dayside.clone());
  const gslLightDir2Ref = useRef(new THREE.Vector3(0, 1, 0));
  const gslStarCol2Ref = useRef(new THREE.Vector3(0, 0, 0));
  const gslRingParamsRef = useRef(new THREE.Vector4(0, 0, 0, 0));
  const gslRingAxisRef = useRef(new THREE.Vector3(0, 1, 0));
  const gslCityColorRef = useRef(new THREE.Color('#ffcf75'));
  const lastAtlasLayersRef = useRef<readonly [number, number, number, number, number, number] | null>(null);
  const cloudDriftYRef = useRef<number>(0);
  const cloudTimeRef = useRef<number>(0);
  const [gslSurfaceReady, setGslSurfaceReady] = useState(false);
  const [gslGasGiantReady, setGslGasGiantReady] = useState(false);
  const rendererAtlas = useRendererPlanetAtlas(36);
  const customMaps = (moon ? moon.customSurfaceMaps : planet.customSurfaceMaps) ?? null;
  const customMapsVer = useCustomSurfaceMapsVersion(customMaps);
  const customAlbedoTex = useMemo(
    () => (customMaps?.albedoUrl ? getLoadedCustomAlbedoTexture(customMaps.albedoUrl) : null),
    [customMaps?.albedoUrl, customMapsVer]
  );
  const sunPos = LIGHTING_SUN_POSITIONS[lightingPreset];
  const isTidallyLocked = planetParams.rotationBands <= 0.25;
  const lockedBaseRotY =
    lightingPreset === 'term' ? 0.20 + Math.PI / 2 : lightingPreset === 'night' ? 0.20 + Math.PI : 0.20;

  // Lightweight pure-TSL fallback compiled ONLY on WebGL2 so WebGPU avoids double shader build.
  const fallbackHandle = useMemo(
    () =>
      isWebGpu
        ? null
        : createTSLFallbackPlanetMaterial({
            params: planetParams,
            palette: visualPalette,
            cloudCoverage,
            isWorldLight: true,
            lightDir: LIGHTING_SUN_POSITIONS.dayside,
          }),
    [isWebGpu]
  );
  useEffect(() => () => fallbackHandle?.dispose(), [fallbackHandle]);

  useEffect(() => {
    fallbackHandle?.applyBody(planetParams, visualPalette);
  }, [fallbackHandle, planetParams, visualPalette]);

  // Persistent shared-pipeline atlas material — created ONCE per renderer atlas.
  const atlasHandle = useMemo(() => {
    if (!rendererAtlas) return null;
    return createTSLAtlasPlanetMaterial({
      atlasTexture: rendererAtlas.threeTexture,
      params: planetParams,
      palette: visualPalette,
      displayLayer,
      cloudCoverage,
      overlayFlags,
      hasAtlas: false,
      isWorldLight: true,
      lightDir: LIGHTING_SUN_POSITIONS.dayside,
      bumpScale: 2.2,
      customAlbedoTexture: customAlbedoTex,
    });
  }, [rendererAtlas, customAlbedoTex]);
  useEffect(() => () => atlasHandle?.dispose(), [atlasHandle]);

  const cloudFallbackHandle = useMemo(
    () =>
      isWebGpu || visualPalette.isNoSurface
        ? null
        : createTSLFallbackCloudLayerMaterial({
            params: planetParams,
            palette: visualPalette,
            cloudCoverage,
            isWorldLight: true,
            lightDir: LIGHTING_SUN_POSITIONS.dayside,
          }),
    [isWebGpu, visualPalette.isNoSurface]
  );
  useEffect(() => () => cloudFallbackHandle?.dispose(), [cloudFallbackHandle]);

  useEffect(() => {
    cloudFallbackHandle?.applyBody?.(planetParams, visualPalette);
  }, [cloudFallbackHandle, planetParams, visualPalette]);

  const cloudAtlasHandle = useMemo(() => {
    if (!rendererAtlas || visualPalette.isNoSurface) return null;
    return createTSLAtlasCloudLayerMaterial({
      atlasTexture: rendererAtlas.threeTexture,
      palette: visualPalette,
      cloudCoverage,
      hasAtlas: false,
      isWorldLight: true,
      lightDir: LIGHTING_SUN_POSITIONS.dayside,
    });
  }, [rendererAtlas, visualPalette.isNoSurface]);
  useEffect(() => () => cloudAtlasHandle?.dispose(), [cloudAtlasHandle]);

  const volumetricCloudHandle = useMemo(() => {
    if (visualPalette.isNoSurface) return null;
    return createTSLVolumetricGlobeCloudsMaterial({
      atlasTexture: rendererAtlas?.threeTexture ?? null,
      params: planetParams,
      palette: visualPalette,
      cloudCoverage,
      hasAtlas: false,
      isWorldLight: true,
      lightDir: LIGHTING_SUN_POSITIONS.dayside,
      solidRadius: 1.001,
      steps: 18,
    });
  }, [rendererAtlas, visualPalette.isNoSurface]);
  useEffect(() => () => volumetricCloudHandle?.dispose(), [volumetricCloudHandle]);

  useEffect(() => {
    volumetricCloudHandle?.applyBody(planetParams, visualPalette);
  }, [volumetricCloudHandle, planetParams, visualPalette]);

  const splatBudget = useMemo(
    () =>
      resolveSplatBudget(
        {
          terrainDetail: gfx.terrainDetail,
          cloudsQuality: gfx.cloudsQuality,
          volumetricSplats: splatMode,
          splatCountTarget: gfx.splatCountTarget,
          splatSizeScale: gfx.splatSizeScale,
        },
        isWebGpu ? 'webgpu' : 'webgl2'
      ),
    [gfx.terrainDetail, gfx.cloudsQuality, gfx.splatCountTarget, gfx.splatSizeScale, splatMode, isWebGpu]
  );

  // Unified `gaussian-splat-lite` Orbital Globe controller (WebGPU + WebGL2 fallback).
  useEffect(() => {
    const spinGroup = spinGroupRef.current;
    if (!spinGroup || !gl) return;
    if ('initialized' in gl && !(gl as { initialized?: boolean }).initialized) return;
    const controller = new GslGlobeController({
      renderer: gl as unknown as ConstructorParameters<typeof GslGlobeController>[0]['renderer'],
      scene,
      spinGroup,
      isWebGpu,
      atlasTexture: rendererAtlas?.threeTexture ?? null,
      radius: PLANET_RADIUS,
      onSurfaceReadyChange: setGslSurfaceReady,
      onGasGiantReadyChange: setGslGasGiantReady,
    });
    gslControllerRef.current = controller;
    if (lastAtlasLayersRef.current) {
      controller.applyAtlasLayers(lastAtlasLayersRef.current, planetParamsRef.current, visualPalette);
    }
    return () => {
      gslControllerRef.current = null;
      setGslSurfaceReady(false);
      setGslGasGiantReady(false);
      controller.dispose();
    };
  }, [gl, scene, isWebGpu]);

  useEffect(() => {
    gslControllerRef.current?.setAtlasTexture(rendererAtlas?.threeTexture ?? null);
  }, [rendererAtlas]);

  const effectiveAurora = useMemo(
    () => deriveMagnetosphericAurora(planet, moon, planetParams, visualPalette, auroraIntensity),
    [auroraIntensity, planet, moon, planetParams, visualPalette]
  );

  useEffect(() => {
    const activeLight = isTidallyLocked
      ? gslLightDirRef.current.set(Math.sin(lockedBaseRotY) * 30, 0, Math.cos(lockedBaseRotY) * 30)
      : gslLightDirRef.current.copy(sunPos);
    gslControllerRef.current?.updateConfig({
      splatMode,
      globeSurfaceSplats: splatBudget.globeSurfaceSplats,
      globeCloudSplats: splatBudget.globeCloudSplats,
      splatSizeScale: gfx.splatSizeScale,
      cloudCoverage,
      displayLayer,
      dofEnabled: gfx.splatDof,
      params: planetParams,
      palette: visualPalette,
      lightDir: activeLight,
      auroraIntensity: effectiveAurora.intensity,
      auroraConfig: effectiveAurora,
      gasGiantStyle,
    });
    reportSplatTelemetry({
      globeCloudSplats: 0,
      globeSurfaceSplats:
        useFullPlanetSplats || (useSplatClouds && visualPalette.isNoSurface)
          ? Math.max(splatBudget.globeSurfaceSplats, visualPalette.isNoSurface ? 240_000 : 0)
          : 0,
    });
  }, [splatMode, splatBudget.globeCloudSplats, splatBudget.globeSurfaceSplats, gfx.splatSizeScale, gfx.splatDof, cloudCoverage, displayLayer, planetParams, visualPalette, sunPos, isTidallyLocked, lockedBaseRotY, useSplatClouds, useFullPlanetSplats, effectiveAurora, gasGiantStyle]);

  const hasVoronoiSites = Boolean(voronoiSites && voronoiSites.length > 0);
  const hasRuralTiles = useMemo(
    () => Boolean(voronoiSites?.some((s) => (s.ruralKind ?? 0) > 0)),
    [voronoiSites]
  );
  const voronoiHandle = useMemo(() => {
    if (!hasVoronoiSites) return null;
    return createTSLVoronoiOverlayMaterial({
      atlasTexture: rendererAtlas?.threeTexture ?? null,
      useEarthRegions,
      lightDir: LIGHTING_SUN_POSITIONS.dayside,
      displayLayer,
      planetSeedF: planetParams.planetSeed & 0xfff,
    });
  }, [rendererAtlas, hasVoronoiSites, useEarthRegions]);
  useEffect(() => () => voronoiHandle?.dispose(), [voronoiHandle]);

  useEffect(() => {
    voronoiHandle?.updateSites(voronoiSites ?? []);
  }, [voronoiHandle, voronoiSites]);

  useEffect(() => {
    if (!voronoiHandle) return;
    voronoiHandle.ruralUniforms.displayLayer.value = displayLayer;
    voronoiHandle.ruralUniforms.planetSeedF.value = planetParams.planetSeed & 0xfff;
  }, [voronoiHandle, displayLayer, planetParams.planetSeed]);

  // Populate/ensure root tiles in GPU atlas and update layer indices in-place.
  useEffect(() => {
    if (!rendererAtlas || !atlasHandle) return;
    const force = Boolean(customMaps?.heightmapUrl && customMapsVer > 0);
    const ensured = rendererAtlas.ensureBodyRootTiles(planet, moon, zone, stars, {
      pin: true,
      force,
    });
    lastAtlasLayersRef.current = ensured.layers;
    atlasHandle.applyAtlasLayers(ensured.layers, ensured.params, ensured.palette);
    cloudAtlasHandle?.applyAtlasLayers?.(ensured.layers, ensured.params, ensured.palette);
    volumetricCloudHandle?.applyAtlasLayers(ensured.layers, ensured.params, ensured.palette);
    gslControllerRef.current?.applyAtlasLayers(ensured.layers, ensured.params, ensured.palette);
    voronoiHandle?.applyAtlasLayers(
      ensured.layers,
      ensured.params.seaLevel,
      ensured.palette.hasLiquid && ensured.params.seaLevel > 0.001,
      useEarthRegions
    );
    const seed = ensured.params.planetSeed;
    return () => {
      rendererAtlas.unpinBodyRootTiles(seed);
    };
  }, [rendererAtlas, atlasHandle, cloudAtlasHandle, volumetricCloudHandle, voronoiHandle, planet, moon, zone, stars, planetParams.planetSeed, customMaps?.heightmapUrl, customMapsVer]);

  // Instant <1 ms uniform-only switches (zero dispose, zero shader recompile).
  useEffect(() => {
    if (atlasHandle) atlasHandle.uniforms.displayLayer.value = displayLayer >>> 0;
  }, [atlasHandle, displayLayer]);

  useEffect(() => {
    const cov = visualPalette.isNoSurface ? 0 : cloudCoverage;
    const shadowOn = useSplatClouds && displayLayer === 0 && !visualPalette.isNoSurface && cov > 0.005 ? 1.0 : 0.0;
    const cloudSteps = gfx.cloudsQuality === 'low' ? 12 : gfx.terrainDetail === 'ultra' ? 24 : 18;
    if (atlasHandle) {
      atlasHandle.uniforms.cloudCoverage.value = cov;
      atlasHandle.uniforms.cloudShadowEnabled.value = shadowOn;
    }
    if (fallbackHandle) fallbackHandle.uniforms.cloudCoverage.value = cov;
    if (cloudAtlasHandle) cloudAtlasHandle.uniforms.cloudCoverage.value = cov;
    if (cloudFallbackHandle) cloudFallbackHandle.uniforms.cloudCoverage.value = cov;
    if (volumetricCloudHandle) {
      volumetricCloudHandle.uniforms.cloudCoverage.value = cov;
      volumetricCloudHandle.uniforms.solidRadius.value = useFullPlanetSplats ? 1.008 : 1.001;
      volumetricCloudHandle.uniforms.steps.value = cloudSteps;
    }
  }, [atlasHandle, fallbackHandle, cloudAtlasHandle, cloudFallbackHandle, volumetricCloudHandle, visualPalette.isNoSurface, cloudCoverage, useSplatClouds, useFullPlanetSplats, displayLayer, gfx.cloudsQuality, gfx.terrainDetail]);

  useEffect(() => {
    if (atlasHandle) atlasHandle.uniforms.overlayFlags.value = overlayFlags >>> 0;
  }, [atlasHandle, overlayFlags]);

  const showClimateFlow =
    hasOverlayFlag(overlayFlags, SURFACE_OVERLAY_FLAGS.CLIMATE_FLOW) &&
    !visualPalette.isNoSurface &&
    planetParams.tectonicMode !== 4;
  const planetParamsRef = useRef(planetParams);
  planetParamsRef.current = planetParams;
  const [climateFlowTex, setClimateFlowTex] = useState<THREE.CanvasTexture | null>(null);
  const climateFlowTexRef = useRef<THREE.CanvasTexture | null>(null);
  const climateFlowGeo = useMemo(() => new THREE.SphereGeometry(PLANET_RADIUS * 1.022, 48, 32), []);
  useEffect(() => {
    return () => {
      climateFlowTexRef.current?.dispose();
      climateFlowTexRef.current = null;
      climateFlowGeo.dispose();
    };
  }, [climateFlowGeo]);
  useEffect(() => {
    if (!showClimateFlow) {
      if (climateFlowTexRef.current) {
        climateFlowTexRef.current.dispose();
        climateFlowTexRef.current = null;
        setClimateFlowTex(null);
      }
      return;
    }
    let cancelled = false;
    void createGlobeClimateFlowTexture(planetParamsRef.current, visualPalette.hasLiquid).then((tex) => {
      if (cancelled) {
        tex?.dispose();
        return;
      }
      if (climateFlowTexRef.current && climateFlowTexRef.current !== tex) {
        climateFlowTexRef.current.dispose();
      }
      climateFlowTexRef.current = tex;
      setClimateFlowTex(tex);
    });
    return () => {
      cancelled = true;
    };
  }, [showClimateFlow, planetParams.planetSeed, planetParams.seaLevel, planetParams.tectonicMode, visualPalette.hasLiquid]);

  const lastSettlementRef = useRef<{
    atlasHandle: ReturnType<typeof createTSLAtlasPlanetMaterial> | null;
    colonyDesignation?: ColonyDesignation;
    colonyPopulation?: number;
    colonyPhenotypeId?: AlienPhenotypeId;
    empireColor?: string;
    citySites?: readonly ColonyCitySite[];
    roadSegments?: readonly RoadSegment[];
    interCityRoadCount: number;
    planetRadiusM: number;
    disableGlobalRural: boolean;
    seaLevel: number;
    hasLiquid: boolean;
    isNoSurface: boolean;
  } | null>(null);

  useEffect(() => {
    if (!atlasHandle) return;
    const prev = lastSettlementRef.current;
    if (
      prev &&
      prev.atlasHandle === atlasHandle &&
      prev.colonyDesignation === colonyDesignation &&
      prev.colonyPopulation === colonyPopulation &&
      prev.colonyPhenotypeId === colonyPhenotypeId &&
      prev.empireColor === empireColor &&
      prev.citySites === citySites &&
      prev.roadSegments === roadSegments &&
      prev.interCityRoadCount === interCityRoadCount &&
      prev.planetRadiusM === planetRadiusM &&
      prev.disableGlobalRural === disableGlobalRural &&
      prev.seaLevel === planetParams.seaLevel &&
      prev.hasLiquid === visualPalette.hasLiquid &&
      prev.isNoSurface === visualPalette.isNoSurface
    ) {
      return;
    }
    if (!colonyDesignation && (!prev || prev.atlasHandle !== atlasHandle || !prev.colonyDesignation)) {
      lastSettlementRef.current = {
        atlasHandle,
        colonyDesignation,
        colonyPopulation,
        colonyPhenotypeId,
        empireColor,
        citySites,
        roadSegments,
        interCityRoadCount,
        planetRadiusM,
        disableGlobalRural,
        seaLevel: planetParams.seaLevel,
        hasLiquid: visualPalette.hasLiquid,
        isNoSurface: visualPalette.isNoSurface,
      };
      atlasHandle.uniforms.colonyIntensity.value = 0.0;
      gslControllerRef.current?.applyColonyLights(0.0);
      return;
    }
    lastSettlementRef.current = {
      atlasHandle,
      colonyDesignation,
      colonyPopulation,
      colonyPhenotypeId,
      empireColor,
      citySites,
      roadSegments,
      interCityRoadCount,
      planetRadiusM,
      disableGlobalRural,
      seaLevel: planetParams.seaLevel,
      hasLiquid: visualPalette.hasLiquid,
      isNoSurface: visualPalette.isNoSurface,
    };
    if (colonyDesignation) {
      const cfg = getColonyCityLightConfig(colonyDesignation, empireColor);
      atlasHandle.uniforms.colonyIntensity.value = cfg.intensity;
      atlasHandle.uniforms.cityColor.value.setRGB(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]);
      gslCityColorRef.current.setRGB(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]);
      gslControllerRef.current?.applyColonyLights(cfg.intensity, gslCityColorRef.current);
      const fMode = cityPlacementModeToFloat(
        resolveColonyCityPlacementMode(planetParams, visualPalette)
      );
      const popF = disableGlobalRural
        ? 0
        : encodeRuralIntensity(colonyPopulation, colonyDesignation, colonyPhenotypeId);
      const mineD = disableGlobalRural
        ? 0
        : resolveColonyEconomyProfile(colonyDesignation, colonyPhenotypeId).mineDensity;
      atlasHandle.applyCitySites(citySites ?? [], fMode, popF, mineD, roadSegments, interCityRoadCount, planetRadiusM);
    } else {
      atlasHandle.uniforms.colonyIntensity.value = 0.0;
      gslControllerRef.current?.applyColonyLights(0.0);
      atlasHandle.applyCitySites([], 0, 0);
    }
  }, [atlasHandle, colonyDesignation, colonyPopulation, colonyPhenotypeId, empireColor, citySites, roadSegments, interCityRoadCount, planetRadiusM, disableGlobalRural, planetParams, visualPalette]);

  useEffect(() => {
    if (isTidallyLocked && spinGroupRef.current) {
      spinGroupRef.current.rotation.y = lockedBaseRotY;
    }
    const rotY = isTidallyLocked ? lockedBaseRotY : 0;
    if (cloudMeshRef.current) cloudMeshRef.current.rotation.y = 0;
    cloudDriftYRef.current = 0;
    gslControllerRef.current?.resetCloudDrift();
    if (isTidallyLocked) {
      gslLightDirRef.current.set(Math.sin(rotY) * 30, 0, Math.cos(rotY) * 30);
      if (atlasHandle) atlasHandle.uniforms.lightDir.value.copy(gslLightDirRef.current);
      if (fallbackHandle) fallbackHandle.uniforms.lightDir.value.copy(gslLightDirRef.current);
      if (cloudAtlasHandle) cloudAtlasHandle.uniforms.lightDir.value.copy(gslLightDirRef.current);
      if (cloudFallbackHandle) cloudFallbackHandle.uniforms.lightDir.value.copy(gslLightDirRef.current);
      if (volumetricCloudHandle) volumetricCloudHandle.uniforms.lightDir.value.copy(gslLightDirRef.current);
      if (voronoiHandle) voronoiHandle.ruralUniforms.lightDir.value.copy(gslLightDirRef.current);
      gslControllerRef.current?.setLightDir(gslLightDirRef.current);
    } else {
      gslLightDirRef.current.copy(sunPos);
      if (atlasHandle) atlasHandle.uniforms.lightDir.value.copy(sunPos);
      if (fallbackHandle) fallbackHandle.uniforms.lightDir.value.copy(sunPos);
      if (cloudAtlasHandle) cloudAtlasHandle.uniforms.lightDir.value.copy(sunPos);
      if (cloudFallbackHandle) cloudFallbackHandle.uniforms.lightDir.value.copy(sunPos);
      if (volumetricCloudHandle) volumetricCloudHandle.uniforms.lightDir.value.copy(sunPos);
      if (voronoiHandle) voronoiHandle.ruralUniforms.lightDir.value.copy(sunPos);
      gslControllerRef.current?.setLightDir(sunPos);
    }
    const primaryL = isTidallyLocked ? gslLightDirRef.current : sunPos;
    const sec = resolveOrbitalSecondaryStar(stars, [primaryL.x, primaryL.y, primaryL.z], lightingScenario);
    gslLightDir2Ref.current.set(sec.dir[0], sec.dir[1], sec.dir[2]);
    gslStarCol2Ref.current.set(sec.colorRgb[0], sec.colorRgb[1], sec.colorRgb[2]);
    if (atlasHandle) {
      atlasHandle.uniforms.lightDir2.value.copy(gslLightDir2Ref.current);
      atlasHandle.uniforms.starColor2.value.copy(gslStarCol2Ref.current);
    }
    if (volumetricCloudHandle) {
      volumetricCloudHandle.uniforms.lightDir2.value.copy(gslLightDir2Ref.current);
      volumetricCloudHandle.uniforms.starColor2.value.copy(gslStarCol2Ref.current);
    }
    gslControllerRef.current?.setSecondaryLighting(
      gslLightDir2Ref.current,
      gslStarCol2Ref.current,
      gslRingParamsRef.current,
      gslRingAxisRef.current
    );
  }, [atlasHandle, fallbackHandle, cloudAtlasHandle, cloudFallbackHandle, volumetricCloudHandle, voronoiHandle, sunPos, isTidallyLocked, lockedBaseRotY, planetParams.planetSeed, stars, lightingScenario]);

  // Persistent Rayleigh atmosphere shell — updated in-place.
  const atmoHandle = useMemo(
    () => createTSLPlanetAtmosphereMaterial('#58acfc', 0.4, LIGHTING_SUN_POSITIONS.dayside),
    []
  );
  useEffect(() => () => atmoHandle.dispose(), [atmoHandle]);

  const hasAtmo = visualPalette.atmosphereOpacity > 0.01;
  useEffect(() => {
    atmoHandle.uniforms.color.value.set(visualPalette.atmoHex);
    atmoHandle.uniforms.opacity.value = Math.min(0.88, Math.max(0.22, visualPalette.atmosphereOpacity));
  }, [atmoHandle, visualPalette]);

  useEffect(() => {
    if (isTidallyLocked) {
      atmoHandle.uniforms.lightDir.value.set(Math.sin(lockedBaseRotY), 0, Math.cos(lockedBaseRotY));
    } else {
      atmoHandle.uniforms.lightDir.value.copy(sunPos).normalize();
    }
  }, [atmoHandle, sunPos, isTidallyLocked, lockedBaseRotY, planetParams.planetSeed]);

  const hasRings = Boolean(!moon && (planet.rings || planet.ringSystem));
  const effectiveHasRings = hasRings || (!moon && lightingScenario === 'ringed-moon');
  const ringBundle = useMemo(() => {
    if (!effectiveHasRings) return null;
    const isShowcase = !hasRings && lightingScenario === 'ringed-moon';
    const innerR = isShowcase ? 1.38 : Math.max(1.15, Math.min(2.20, planet.ringSystem?.innerRadiusRp ?? 1.28));
    const outerR = isShowcase ? 2.45 : Math.max(innerR + 0.20, Math.min(3.10, planet.ringSystem?.outerRadiusRp ?? 2.05));
    const tau = isShowcase ? 0.82 : (planet.ringSystem?.opticalDepth ?? 0.55);
    const opacity = Math.max(0.14, Math.min(0.92, 0.14 + Math.sqrt(Math.min(2.2, tau)) * 0.52));
    const ringIce = isShowcase ? 0.52 : (planet.ringSystem?.iceFrac ?? 0.6);
    const ringColor = ringIce > 0.55 ? '#dbeafe' : ringIce > 0.25 ? '#d6c3a5' : '#94a3b8';
    return {
      innerR,
      outerR,
      tau,
      geo: new THREE.RingGeometry(innerR, outerR, 128),
      handle: createTSLPlanetRingMaterial(ringColor, opacity, innerR, outerR),
    };
  }, [effectiveHasRings, hasRings, lightingScenario, planet.ringSystem]);
  useEffect(() => () => { ringBundle?.geo.dispose(); ringBundle?.handle.dispose(); }, [ringBundle]);

  const atmoGeo = useMemo(() => new THREE.SphereGeometry(PLANET_RADIUS * 1.048, 48, 48), []);
  useEffect(() => () => atmoGeo.dispose(), [atmoGeo]);

  const volumetricCloudGeo = useMemo(() => new THREE.SphereGeometry(PLANET_RADIUS * VOLUMETRIC_CLOUD_R_OUTER, 48, 32), []);
  useEffect(() => () => volumetricCloudGeo.dispose(), [volumetricCloudGeo]);

  const overlayGeo = useMemo(() => new THREE.SphereGeometry(PLANET_RADIUS * 1.006, 64, 48), []);
  useEffect(() => () => overlayGeo.dispose(), [overlayGeo]);

  const axialTiltRad = useMemo(() => {
    const rawDeg = (moon ? moon.axialTiltDeg : planet.axialTiltDeg) ?? 0;
    const clamped = effectiveHasRings
      ? Math.max(lightingScenario === 'ringed-moon' ? 22 : 14, Math.min(32, Math.abs(rawDeg) || 20))
      : Math.min(28, Math.abs(rawDeg));
    return (clamped * Math.PI) / 180;
  }, [planet.axialTiltDeg, moon, effectiveHasRings, lightingScenario]);

  useEffect(() => {
    if (ringBundle) {
      gslRingParamsRef.current.set(ringBundle.innerR, ringBundle.outerR, ringBundle.tau, 1.0);
      gslRingAxisRef.current.set(-Math.sin(axialTiltRad), Math.cos(axialTiltRad), 0);
    } else {
      gslRingParamsRef.current.set(0, 0, 0, 0);
      gslRingAxisRef.current.set(0, 1, 0);
    }
    if (atlasHandle) {
      atlasHandle.uniforms.ringShadowParams.value.copy(gslRingParamsRef.current);
      atlasHandle.uniforms.ringAxis.value.copy(gslRingAxisRef.current);
    }
    if (volumetricCloudHandle) {
      volumetricCloudHandle.uniforms.ringShadowParams.value.copy(gslRingParamsRef.current);
      volumetricCloudHandle.uniforms.ringAxis.value.copy(gslRingAxisRef.current);
    }
    gslControllerRef.current?.setSecondaryLighting(
      gslLightDir2Ref.current,
      gslStarCol2Ref.current,
      gslRingParamsRef.current,
      gslRingAxisRef.current
    );
  }, [ringBundle, axialTiltRad, atlasHandle, volumetricCloudHandle]);

  useFrame((state, delta) => {
    if (!active) return;
    const dt = Math.min(delta, 0.05);
    cloudTimeRef.current += dt;
    if (autoSpin && spinGroupRef.current) {
      spinGroupRef.current.rotation.y += dt * 0.14;
      if (!isTidallyLocked) {
        // Co-rotate tightly with planet (+0.14 rad/s): tiny -1.7% westward lag on Earth-like worlds;
        // gentle eastward super-rotation only on thick Venusian/Titan shrouds (> 88% coverage).
        const driftStep = dt * (cloudCoverage > 0.88 ? 0.036 : -0.0024);
        cloudDriftYRef.current += driftStep;
        if (cloudMeshRef.current) cloudMeshRef.current.rotation.y += driftStep;
      }
    }
    if (isTidallyLocked && spinGroupRef.current) {
      const rotY = spinGroupRef.current.rotation.y;
      const sx = Math.sin(rotY);
      const sz = Math.cos(rotY);
      gslLightDirRef.current.set(sx * 30, 0, sz * 30);
      if (atlasHandle) atlasHandle.uniforms.lightDir.value.copy(gslLightDirRef.current);
      if (fallbackHandle) fallbackHandle.uniforms.lightDir.value.copy(gslLightDirRef.current);
      if (cloudAtlasHandle) cloudAtlasHandle.uniforms.lightDir.value.copy(gslLightDirRef.current);
      if (cloudFallbackHandle) cloudFallbackHandle.uniforms.lightDir.value.copy(gslLightDirRef.current);
      if (volumetricCloudHandle) volumetricCloudHandle.uniforms.lightDir.value.copy(gslLightDirRef.current);
      if (voronoiHandle) voronoiHandle.ruralUniforms.lightDir.value.copy(gslLightDirRef.current);
      atmoHandle.uniforms.lightDir.value.set(sx, 0, sz);
    }
    if (atlasHandle) {
      atlasHandle.uniforms.time.value = cloudTimeRef.current;
      atlasHandle.uniforms.cloudDriftY.value = cloudDriftYRef.current;
    }
    if (volumetricCloudHandle) {
      volumetricCloudHandle.uniforms.time.value = cloudTimeRef.current;
      volumetricCloudHandle.uniforms.cloudDriftY.value = cloudDriftYRef.current;
    }
    gslControllerRef.current?.syncFrame(state.camera, dt, {
      autoSpin,
      isTidallyLocked,
      cloudCoverage,
      cloudDriftY: cloudDriftYRef.current,
      lightDir: isTidallyLocked ? gslLightDirRef.current : undefined,
    });
    if (planetMeshRef.current && markerSpecs.length > 0) {
      projectGlobeCityMarkers(
        planetMeshRef.current,
        state.camera,
        state.size,
        markerSpecs,
        markerDomRefs.current,
        PLANET_RADIUS * 1.007
      );
    }
  });

  const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
    pointerDownRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    const down = pointerDownRef.current;
    pointerDownRef.current = null;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > DRAG_TOLERANCE_PX) return;
    const mesh = planetMeshRef.current;
    if (!mesh) return;
    e.stopPropagation();

    const coords = localUnitVecToLatLon(mesh.worldToLocal(e.point.clone()).normalize());
    onSelectCoords(coords);

    const now = performance.now();
    if (now - lastTapRef.current <= DOUBLE_TAP_WINDOW_MS) {
      lastTapRef.current = 0;
      onDoubleClickCoords(coords);
    } else {
      lastTapRef.current = now;
    }
  };

  const showFullSplatSurface =
    useFullPlanetSplats && gslSurfaceReady && !visualPalette.isNoSurface && displayLayer === 0;
  const showFullSplatGasGiant =
    useFullPlanetSplats && gslGasGiantReady && visualPalette.isNoSurface && displayLayer === 0;
  const hideBasePlanetSphere = showFullSplatSurface || showFullSplatGasGiant;
  const handlePointerMove = onHoverCoords
    ? (e: ThreeEvent<PointerEvent>) => {
        const mesh = planetMeshRef.current;
        if (mesh) onHoverCoords(localUnitVecToLatLon(mesh.worldToLocal(e.point.clone()).normalize()));
      }
    : undefined;
  const handlePointerOut = onHoverCoords ? () => onHoverCoords(null) : undefined;

  return (
    <>
      <color attach="background" args={['#02040a']} />
      <DeepSpaceStarfield />

      <group rotation={[0, 0, axialTiltRad]}>
        <group ref={spinGroupRef}>
          {hideBasePlanetSphere && (
            <mesh
              geometry={UNIT_CUBESPHERE_HIGH}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerOut={handlePointerOut}
              onClick={handleClick}
            >
              <meshBasicMaterial visible={false} />
            </mesh>
          )}
          <mesh
            ref={planetMeshRef}
            geometry={UNIT_CUBESPHERE_HIGH}
            material={(atlasHandle ?? fallbackHandle)?.material}
            visible={Boolean(atlasHandle ?? fallbackHandle) && !hideBasePlanetSphere}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerOut={handlePointerOut}
            onClick={handleClick}
          />
          <CoordPinBeacon coords={selectedCoords} />
          {voronoiHandle && hasRuralTiles && displayLayer <= 1 && (
            <mesh
              geometry={UNIT_CUBESPHERE_HIGH}
              scale={PLANET_RADIUS * 1.003}
              material={voronoiHandle.ruralMaterial}
              renderOrder={0}
              raycast={() => null}
            />
          )}
          {(cloudAtlasHandle ?? cloudFallbackHandle) && (
            <mesh
              ref={cloudMeshRef}
              geometry={UNIT_CUBESPHERE_HIGH}
              scale={PLANET_RADIUS * 1.016}
              material={(cloudAtlasHandle ?? cloudFallbackHandle)?.material}
              visible={!useSplatClouds && displayLayer === 0 && !visualPalette.isNoSurface && cloudCoverage > 0.005}
              renderOrder={1}
              raycast={() => null}
            />
          )}
          {volumetricCloudHandle && (
            <mesh
              geometry={volumetricCloudGeo}
              material={volumetricCloudHandle.material}
              visible={useSplatClouds && displayLayer === 0 && !visualPalette.isNoSurface && cloudCoverage > 0.005}
              renderOrder={2}
              raycast={() => null}
            />
          )}
          {showClimateFlow && climateFlowTex && (
            <mesh geometry={climateFlowGeo} renderOrder={3} raycast={() => null}>
              <meshBasicMaterial
                map={climateFlowTex}
                transparent
                depthWrite={false}
                toneMapped={false}
              />
            </mesh>
          )}
          {customOverlayTexture && (
            <mesh geometry={overlayGeo} renderOrder={3} raycast={() => null}>
              <meshBasicMaterial
                map={customOverlayTexture}
                transparent
                depthWrite={false}
                toneMapped={false}
              />
            </mesh>
          )}
          {voronoiHandle && hasVoronoiSites && showVoronoiBorders && (
            <mesh
              geometry={UNIT_CUBESPHERE_HIGH}
              scale={PLANET_RADIUS * 1.018}
              material={voronoiHandle.material}
              renderOrder={4}
              raycast={() => null}
            />
          )}
        </group>
        <mesh geometry={atmoGeo} material={atmoHandle.material} visible={hasAtmo} raycast={() => null} />
        {ringBundle && (
          <mesh geometry={ringBundle.geo} material={ringBundle.handle.material} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null} />
        )}
      </group>

      <TrackpadOrbitControls
        enabled={active}
        enableDamping
        dampingFactor={0.07}
        enablePan={false}
        minDistance={1.55}
        maxDistance={hasRings ? 7.0 : 5.5}
        rotateSpeed={0.65}
        zoomSpeed={0.85}
        rtsControlMode={rtsControlMode}
        rtsDragAction="rotate"
        onInteract={onUserInteract}
      />
    </>
  );
};

export const SurfaceGlobe3D: React.FC<SurfaceGlobe3DProps> = ({
  active = true,
  className,
  ...rest
}) => {
  const markerDomRefs = useRef<GlobeMarkerDomRefs>(createGlobeMarkerDomRefs());
  const showCityMarkers = Boolean(rest.colonyDesignation && rest.citySites && rest.citySites.length > 0);
  const markerSpecs = useMemo(
    () => (showCityMarkers ? buildGlobeCityMarkerSpecs(rest.citySites) : []),
    [showCityMarkers, rest.citySites]
  );

  return (
    <div className={className ? `relative w-full h-full ${className}` : 'relative w-full h-full'}>
      <WebGPUCanvas
        frameloop={active ? 'always' : 'never'}
        dpr={[1, 2]}
        antialias
        camera={{ position: [0.65, 0.75, 3.25], fov: 38, near: 0.05, far: 1500 }}
      >
        <SurfaceGlobeScene
          {...rest}
          active={active}
          markerSpecs={markerSpecs}
          markerDomRefs={markerDomRefs}
        />
      </WebGPUCanvas>
      {showCityMarkers && (
        <SurfaceGlobeCityOverlay
          specs={markerSpecs}
          domRefs={markerDomRefs}
          empireColor={rest.empireColor}
          districtBadgeMode={rest.districtBadgeMode}
          badgeByIndex={rest.badgeByIndex}
          onSelectCoords={rest.onSelectCoords}
          onDoubleClickCoords={rest.onDoubleClickCoords}
        />
      )}
    </div>
  );
};
