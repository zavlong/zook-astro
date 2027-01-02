/**
 * WebGPU TSL planet orbital node renderer for SystemScene3D.
 *
 * Computes orbital position in f64 inside `OrreryOriginStore`, positions its GPU group
 * via CPU camera-relative subtraction (`planetPos_f64 - camPos_f64`), and applies
 * per-body `pixelDiameter` LOD (`< 4 px` Pass 1 sky billboard, `4–12 px` simplified
 * crossfade, `> 12 px` full 3D + rings `>= 12 px` + atmosphere `>= 16 px` + lazy async
 * worker texture streaming `>= 44 px`).
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  UNIT_CUBESPHERE_HIGH,
  buildPlanetParamsForBody,
  cityPlacementModeToFloat,
  compressSurfaceRadiusM,
  createTSLAtlasCloudLayerMaterial,
  createTSLAtlasPlanetMaterial,
  createTSLFallbackCloudLayerMaterial,
  createTSLFallbackPlanetMaterial,
  createTSLPlanetAtmosphereMaterial,
  createTSLPlanetRingMaterial,
  derivePlanetVisualPalette,
  encodeRuralIntensity,
  getLoadedCustomAlbedoTexture,
  queryPlanetPointsBatchGpu,
  resolveColonyCityPlacementMode,
  resolveColonyEconomyProfile,
  resolveColonySettlementGpu,
  useCustomSurfaceMapsVersion,
} from '../../../core/rendering/webgpu';
import { useRendererPlanetAtlas } from './orrerySurfaceSource';
import { resolveOrbitalSecondaryStar } from '../../../core/rendering/webgpu/planetGen';
import type { RealisticPlanetaryZone } from '../../../core/data/starSystemData';
import type { RealisticStarNode } from '../../../types/astrophysics';
import { type System3DPlanetSpec, sampleOrbitPoint3D } from '../generation/system3DLayoutGen';
import type { SelectedMapEntity } from '../types';
import { OrbitalStation3D, type PlanetClaimInfo } from './OrbitalStation3D';
import { getColonyCityLightConfig } from './cityLightsTextureGen';
import { useColonyStatusReport } from '../../../core/api/useColonyStatusReport';
import { MoonNode3D } from './MoonNode3D';
import {
  type BodyLODClassification,
  type CameraRelativeResult,
  type OrreryOriginStore,
  type Vec3F64,
  classifyBodyLOD,
  computeCameraRelativeF64,
  computePixelDiameter,
  projectToSkySphereF64,
} from './orreryFloatingOrigin';
import {
  type OrreryFrameBounds,
  computeUnitLightDirF64,
  createDefaultBodyLOD,
  hexToRgbTuple,
  recordLocalBodyDist,
} from './orreryRenderPasses';
import {
  type HoveredSystemBody,
  UNIT_SPHERE_PICK,
  UNIT_SPHERE_STAR,
  buildPlanetHoverPayload,
  buildStationHoverPayload,
  entityMatches,
} from './systemSceneShared';
import { NOOP_RAYCAST, useSpatialPicking } from '../../../core/rendering/useSpatialPicking';

export const PlanetNode3D: React.FC<{
  spec: System3DPlanetSpec;
  zone: RealisticPlanetaryZone | undefined;
  stars: RealisticStarNode[];
  showOrbits: boolean;
  isSelected: boolean;
  isTracked: boolean;
  trackedTarget: SelectedMapEntity | null;
  simTimeRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  spinWhilePaused?: boolean;
  originStore: OrreryOriginStore;
  hostZoneKey: string;
  frameBoundsRef: React.MutableRefObject<OrreryFrameBounds>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  onRightClickEntity?: (entity: SelectedMapEntity, opts?: { shiftKey?: boolean }) => void;
  claimInfo?: PlanetClaimInfo | null;
  getMoonClaimInfo?: (moonIdx: number) => PlanetClaimInfo | null;
}> = ({
  spec,
  zone,
  stars,
  showOrbits,
  isSelected,
  isTracked,
  trackedTarget,
  simTimeRef,
  isPlaying,
  spinWhilePaused = false,
  originStore,
  hostZoneKey,
  frameBoundsRef,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
  onRightClickEntity,
  claimInfo = null,
  getMoonClaimInfo,
}) => {
  const orbitLineRef = useRef<THREE.LineSegments | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const spinRef = useRef<THREE.Mesh | null>(null);
  const cloudRef = useRef<THREE.Mesh | null>(null);
  const atmoRef = useRef<THREE.Mesh | null>(null);
  const ringRef = useRef<THREE.Mesh | null>(null);
  const pickRef = useRef<THREE.Mesh | null>(null);
  const stationVisibleRef = useRef<boolean>(false);

  const tmpRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const tmpZoneRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const tmpSky = useRef<Vec3F64>({ x: 0, y: 0, z: 0 });
  const tmpLod = useRef<BodyLODClassification>(createDefaultBodyLOD());

  const planetKey = `p:${spec.zoneIdx}:${spec.bodyIdx}`;
  const stationKey = `st:${spec.zoneIdx}:${spec.bodyIdx}`;
  const skyRgb = useMemo(() => hexToRgbTuple(spec.baseColorHex, 1.0), [spec.baseColorHex]);

  const orbitGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(spec.orbitPositions, 3));
    return g;
  }, [spec.orbitPositions]);

  const gl = useThree((s) => s.gl);
  const isWebGpu = (gl as { backend?: { isWebGPUBackend?: boolean } })?.backend?.isWebGPUBackend === true;
  const rendererAtlas = useRendererPlanetAtlas();
  const tilesBakedKeyRef = useRef<string>('');
  const bakedLayersRef = useRef<[number, number, number, number, number, number] | null>(null);
  const customMaps = spec.planet.customSurfaceMaps ?? null;
  const customMapsVer = useCustomSurfaceMapsVersion(customMaps);
  const customAlbedoTex = useMemo(
    () => (customMaps?.albedoUrl ? getLoadedCustomAlbedoTexture(customMaps.albedoUrl) : null),
    [customMaps?.albedoUrl, customMapsVer]
  );

  const bodyParamsAndPalette = useMemo(
    () => ({
      params: buildPlanetParamsForBody(spec.planet, null, zone, stars),
      palette: derivePlanetVisualPalette(spec.planet, null, zone, stars),
    }),
    [spec.planet, zone, stars]
  );
  const bodyTileKey = `${bodyParamsAndPalette.params.planetSeed}`;

  const fallbackHandle = useMemo(
    () =>
      isWebGpu
        ? null
        : createTSLFallbackPlanetMaterial({
            params: bodyParamsAndPalette.params,
            palette: bodyParamsAndPalette.palette,
            baseColorHex: spec.baseColorHex,
            lightDir: new THREE.Vector3(1, 0.2, 0),
            opacity: 1.0,
          }),
    [isWebGpu, spec.baseColorHex]
  );
  useEffect(() => {
    fallbackHandle?.applyBody(bodyParamsAndPalette.params, bodyParamsAndPalette.palette);
  }, [fallbackHandle, bodyParamsAndPalette]);
  useEffect(() => () => fallbackHandle?.dispose(), [fallbackHandle]);

  const atlasHandle = useMemo(() => {
    if (!rendererAtlas) return null;
    tilesBakedKeyRef.current = '';
    bakedLayersRef.current = null;
    return createTSLAtlasPlanetMaterial({
      atlasTexture: rendererAtlas.threeTexture,
      params: bodyParamsAndPalette.params,
      palette: bodyParamsAndPalette.palette,
      displayLayer: 0,
      overlayFlags: 0,
      hasAtlas: false,
      baseColorHex: spec.baseColorHex,
      bumpScale: 2.2,
      lightDir: new THREE.Vector3(1, 0.2, 0),
      opacity: 1.0,
      simplified: 0.0,
      customAlbedoTexture: customAlbedoTex,
    });
  }, [rendererAtlas, spec.planet, spec.baseColorHex, zone, stars, customAlbedoTex]);

  const hasCloudShell =
    !bodyParamsAndPalette.palette.isNoSurface &&
    bodyParamsAndPalette.palette.defaultCloudCoverage > 0.01;

  const cloudFallbackHandle = useMemo(
    () =>
      isWebGpu || !hasCloudShell
        ? null
        : createTSLFallbackCloudLayerMaterial({
            params: bodyParamsAndPalette.params,
            palette: bodyParamsAndPalette.palette,
            lightDir: new THREE.Vector3(1, 0.2, 0),
            opacity: 1.0,
          }),
    [isWebGpu, hasCloudShell]
  );
  useEffect(() => {
    cloudFallbackHandle?.applyBody?.(bodyParamsAndPalette.params, bodyParamsAndPalette.palette);
    if (cloudFallbackHandle) {
      cloudFallbackHandle.uniforms.cloudCoverage.value = bodyParamsAndPalette.palette.defaultCloudCoverage;
    }
  }, [cloudFallbackHandle, bodyParamsAndPalette]);
  useEffect(() => () => cloudFallbackHandle?.dispose(), [cloudFallbackHandle]);

  const cloudAtlasHandle = useMemo(() => {
    if (!rendererAtlas || !hasCloudShell) return null;
    return createTSLAtlasCloudLayerMaterial({
      atlasTexture: rendererAtlas.threeTexture,
      palette: bodyParamsAndPalette.palette,
      cloudCoverage: bodyParamsAndPalette.palette.defaultCloudCoverage,
      lightDir: new THREE.Vector3(1, 0.2, 0),
      opacity: 1.0,
      hasAtlas: false,
    });
  }, [rendererAtlas, hasCloudShell, spec.planet, zone, stars]);
  useEffect(() => () => cloudAtlasHandle?.dispose(), [cloudAtlasHandle]);

  useEffect(() => () => atlasHandle?.dispose(), [atlasHandle]);

  useEffect(() => {
    if (!rendererAtlas || !customMaps?.heightmapUrl || customMapsVer <= 0) return;
    const ensured = rendererAtlas.ensureBodyRootTiles(spec.planet, null, zone, stars, {
      pin: false,
      force: true,
    });
    if (atlasHandle) {
      atlasHandle.applyAtlasLayers(ensured.layers, ensured.params, ensured.palette);
      cloudAtlasHandle?.applyAtlasLayers?.(ensured.layers, ensured.params, ensured.palette);
      tilesBakedKeyRef.current = bodyTileKey;
      bakedLayersRef.current = ensured.layers;
    }
  }, [rendererAtlas, atlasHandle, cloudAtlasHandle, customMaps?.heightmapUrl, customMapsVer, spec.planet, zone, stars, bodyTileKey]);

  useEffect(() => {
    if (!rendererAtlas || !isTracked) return;
    const seed = bodyParamsAndPalette.params.planetSeed;
    let pinned = false;
    if (rendererAtlas.hasBodyRootTilesCached(seed)) {
      pinned = rendererAtlas.pinBodyRootTiles(seed);
    } else {
      const ensured = rendererAtlas.ensureBodyRootTiles(spec.planet, null, zone, stars, {
        pin: false,
      });
      pinned = rendererAtlas.pinBodyRootTiles(ensured.params.planetSeed);
      if (atlasHandle) {
        atlasHandle.applyAtlasLayers(ensured.layers, ensured.params, ensured.palette);
        cloudAtlasHandle?.applyAtlasLayers?.(ensured.layers, ensured.params, ensured.palette);
        tilesBakedKeyRef.current = bodyTileKey;
        bakedLayersRef.current = ensured.layers;
      }
    }
    return () => {
      if (pinned) {
        rendererAtlas.unpinBodyRootTiles(seed);
      }
    };
  }, [rendererAtlas, atlasHandle, cloudAtlasHandle, isTracked, bodyTileKey, bodyParamsAndPalette.params.planetSeed, spec.planet, zone, stars]);

  useEffect(() => {
    if (!atlasHandle) return;
    if (claimInfo) {
      const cfg = getColonyCityLightConfig(claimInfo.designation, claimInfo.empire.color);
      atlasHandle.uniforms.colonyIntensity.value = cfg.intensity;
      atlasHandle.uniforms.cityColor.value.setRGB(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]);
    } else {
      atlasHandle.uniforms.colonyIntensity.value = 0.0;
    }
  }, [atlasHandle, claimInfo?.designation, claimInfo?.empire.color]);

  const atmoHandle = useMemo(
    () =>
      spec.atmosphereOpacity > 0.01
        ? createTSLPlanetAtmosphereMaterial(
            spec.atmosphereColorHex,
            spec.atmosphereOpacity,
            new THREE.Vector3(1, 0.2, 0)
          )
        : null,
    [spec.atmosphereColorHex, spec.atmosphereOpacity]
  );

  const ringHandle = useMemo(
    () =>
      spec.hasRings
        ? createTSLPlanetRingMaterial(
            spec.ringColorHex,
            spec.ringOpacity,
            spec.ringInnerRadius,
            spec.ringOuterRadius
          )
        : null,
    [spec.hasRings, spec.ringColorHex, spec.ringOpacity, spec.ringInnerRadius, spec.ringOuterRadius]
  );

  const moonOrbits = useMemo(
    () =>
      spec.moons.map((m) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(m.orbitPositions, 3));
        return g;
      }),
    [spec.moons]
  );

  const planetStationReport = useColonyStatusReport(claimInfo, spec.planet, null, spec.label);

  useEffect(() => {
    if (!atlasHandle) return;
    if (!claimInfo) {
      atlasHandle.applyCitySites([]);
      return;
    }
    let cancelled = false;
    const pParams = buildPlanetParamsForBody(spec.planet, null, zone, stars);
    const pPal = derivePlanetVisualPalette(spec.planet, null, zone, stars);
    const rM = compressSurfaceRadiusM(Math.max(1_000_000, (spec.planet.radiusEarth || 1.0) * 6_371_000));
    resolveColonySettlementGpu(
      pParams,
      pPal,
      spec.planet,
      null,
      claimInfo.designation,
      planetStationReport?.population.total,
      queryPlanetPointsBatchGpu,
      { phenotypeId: claimInfo.empire.phenotype?.id }
    )
      .then((net) => {
        if (!cancelled) {
          atlasHandle.applyCitySites(
            net.sites,
            cityPlacementModeToFloat(resolveColonyCityPlacementMode(pParams, pPal)),
            encodeRuralIntensity(
              planetStationReport?.population.total,
              claimInfo.designation,
              claimInfo.empire.phenotype?.id
            ),
            resolveColonyEconomyProfile(claimInfo.designation, claimInfo.empire.phenotype?.id).mineDensity,
            net.roads,
            net.interCityCount,
            rM
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [atlasHandle, claimInfo?.designation, planetStationReport?.population.total, spec.planet, zone, stars]);

  const planetStationEnt: SelectedMapEntity = {
    kind: 'station',
    zoneIdx: spec.zoneIdx,
    bodyIdx: spec.bodyIdx,
  };

  useEffect(() => {
    return () => {
      originStore.removeBodyWorldPos(planetKey);
      orbitGeo.dispose();
      atmoHandle?.dispose();
      ringHandle?.dispose();
      moonOrbits.forEach((g) => g.dispose());
    };
  }, [originStore, planetKey, orbitGeo, atmoHandle, ringHandle, moonOrbits]);

  // Stage 3: Powered directly by the shared RGBA16F tile atlas (legacy worker loop removed).

  // Priority -4: compute exact f64 planet world position after host zone (-5)
  useFrame(() => {
    const zonePos = originStore.getBodyWorldPos(hostZoneKey);
    if (!zonePos) return;
    const t = simTimeRef.current;
    const [ox, oy, oz] = sampleOrbitPoint3D(
      spec.orbitRadiusScene,
      spec.ecc,
      spec.incDeg,
      spec.omegaNodeDeg,
      spec.argPeriDeg,
      spec.initialMeanAnomaly + t * spec.angularSpeedRadPerYr
    );
    originStore.setBodyWorldPos(planetKey, zonePos.x + ox, zonePos.y + oy, zonePos.z + oz);
  }, -4);

  // Priority 2: camera-relative f32 transform + pixelDiameter LOD + Pass 1 sky billboard
  useFrame((state, delta) => {
    const g = groupRef.current;
    const planetWorld = originStore.getBodyWorldPos(planetKey);
    if (!g || !planetWorld) return;

    const zoneWorld = originStore.getBodyWorldPos(hostZoneKey);
    if (orbitLineRef.current && zoneWorld) {
      const zRel = computeCameraRelativeF64(
        zoneWorld,
        originStore.cameraWorldPos,
        tmpZoneRel.current
      );
      orbitLineRef.current.position.set(zRel.dx, zRel.dy, zRel.dz);
    }

    const rel = computeCameraRelativeF64(planetWorld, originStore.cameraWorldPos, tmpRel.current);
    g.position.set(rel.dx, rel.dy, rel.dz);

    const fovDeg = (state.camera as THREE.PerspectiveCamera).fov || 46;
    const pixelDiameter = computePixelDiameter(
      spec.visualRadius,
      rel.distance,
      fovDeg,
      state.size.height
    );
    const lod = classifyBodyLOD(pixelDiameter, tmpLod.current);

    const activeMat = atlasHandle ?? fallbackHandle;
    const activeCloudMat = cloudAtlasHandle ?? cloudFallbackHandle;
    if (spinRef.current) {
      spinRef.current.visible = Boolean(activeMat) && lod.renderMesh;
    }
    if (cloudRef.current) {
      cloudRef.current.visible = Boolean(activeCloudMat) && lod.renderMesh && !lod.simplified;
    }
    if (atmoRef.current) {
      atmoRef.current.visible = Boolean(activeMat) && lod.enableAtmosphere;
    }
    if (ringRef.current) {
      ringRef.current.visible = lod.enableRings;
    }
    if (pickRef.current) {
      pickRef.current.visible = !lod.renderMesh || spec.visualRadius < 0.22;
    }
    stationVisibleRef.current = lod.tier === 'full-3d';

    // Lazy frame-budgeted GPU tile generation (skip distant simplified dots to avoid LRU thrashing)
    const needsAtlas = (lod.renderMesh && !lod.simplified) || isTracked || isSelected;
    if (atlasHandle && rendererAtlas && needsAtlas) {
      const seed = bodyParamsAndPalette.params.planetSeed;
      const resident =
        tilesBakedKeyRef.current === bodyTileKey &&
        bakedLayersRef.current !== null &&
        rendererAtlas.areBodyRootTilesResident(seed, bakedLayersRef.current);
      if (!resident) {
        if (
          rendererAtlas.hasBodyRootTilesCached(seed) ||
          rendererAtlas.tryConsumeTileBudget(isTracked || isSelected || lod.tier === 'full-3d')
        ) {
          const ensured = rendererAtlas.ensureBodyRootTiles(spec.planet, null, zone, stars, {
            pin: false,
          });
          atlasHandle.applyAtlasLayers(ensured.layers, ensured.params, ensured.palette);
          cloudAtlasHandle?.applyAtlasLayers?.(ensured.layers, ensured.params, ensured.palette);
          tilesBakedKeyRef.current = bodyTileKey;
          bakedLayersRef.current = ensured.layers;
        } else {
          // Never sample another body's evicted layer while waiting for the next tile budget slot.
          atlasHandle.uniforms.hasAtlas.value = 0.0;
          if (cloudAtlasHandle) {
            cloudAtlasHandle.uniforms.hasAtlas.value = 0.0;
          }
        }
      }
    }

    if (lod.renderMesh && activeMat) {
      activeMat.uniforms.opacity.value = lod.meshOpacity;
      if (activeCloudMat) {
        activeCloudMat.uniforms.opacity.value = lod.meshOpacity;
      }
      if (atlasHandle) {
        atlasHandle.uniforms.simplified.value = lod.simplified ? 1.0 : 0.0;
      }

      if (zoneWorld && computeUnitLightDirF64(planetWorld, zoneWorld, activeMat.uniforms.lightDir.value)) {
        const lDir = activeMat.uniforms.lightDir.value;
        if (activeCloudMat) {
          activeCloudMat.uniforms.lightDir.value.copy(lDir);
        }
        if (atmoHandle) {
          atmoHandle.uniforms.lightDir.value.copy(lDir);
        }
        if (atlasHandle) {
          if (stars.length > 1) {
            const sec = resolveOrbitalSecondaryStar(stars, [lDir.x, lDir.y, lDir.z], 'auto');
            atlasHandle.uniforms.lightDir2.value.set(sec.dir[0], sec.dir[1], sec.dir[2]);
            atlasHandle.uniforms.starColor2.value.set(sec.colorRgb[0], sec.colorRgb[1], sec.colorRgb[2]);
          } else {
            atlasHandle.uniforms.starColor2.value.set(0, 0, 0);
          }
          if (spec.hasRings && spec.visualRadius > 1e-4) {
            const innerRp = spec.ringInnerRadius / spec.visualRadius;
            const outerRp = spec.ringOuterRadius / spec.visualRadius;
            const tau = spec.planet.ringSystem?.opticalDepth ?? 0.65;
            atlasHandle.uniforms.ringShadowParams.value.set(innerRp, outerRp, tau, 1.0);
            atlasHandle.uniforms.ringAxis.value.set(-Math.sin(spec.axialTiltRad), Math.cos(spec.axialTiltRad), 0);
          } else {
            atlasHandle.uniforms.ringShadowParams.value.set(0, 0, 0, 0);
          }
        }
        if (spec.isTidallyLocked && spinRef.current) {
          // `samplePlanet.wgsl` places the substellar dayside at local +Z; under Three.js rotation.y = θ, +Z -> (sin θ, 0, cos θ).
          const lockAngle = Math.atan2(lDir.x, lDir.z);
          spinRef.current.rotation.y = lockAngle;
          if (cloudRef.current) {
            cloudRef.current.rotation.y = lockAngle;
          }
        }
      }

      const shouldSpin = isPlaying || spinWhilePaused;
      if (!spec.isTidallyLocked && shouldSpin) {
        const dt = Math.min(delta, 0.05);
        if (spinRef.current) {
          spinRef.current.rotation.y += dt * spec.rotationSpeedRadPerSec;
        }
        if (cloudRef.current) {
          const cloudMult = bodyParamsAndPalette.palette.defaultCloudCoverage > 0.88 ? 1.26 : 0.98;
          cloudRef.current.rotation.y += dt * spec.rotationSpeedRadPerSec * cloudMult;
        }
      }
      if (shouldSpin && atlasHandle) {
        atlasHandle.uniforms.time.value += Math.min(delta, 0.05);
      }

      const boundRadius = Math.max(
        spec.visualRadius * 1.15,
        spec.hasRings && lod.enableRings ? spec.ringOuterRadius : 0
      );
      recordLocalBodyDist(frameBoundsRef.current, rel.distance, boundRadius);
    }

    if (lod.spriteAlpha > 0.001) {
      const sky = projectToSkySphereF64(
        planetWorld,
        originStore.cameraWorldPos,
        originStore.skyRadius,
        tmpSky.current
      );
      const sizePx = Math.max(2.6, Math.min(8.5, pixelDiameter * 1.2 + 2.4));
      originStore.upsertSkySlot(
        planetKey,
        sky.x,
        sky.y,
        sky.z,
        skyRgb[0],
        skyRgb[1],
        skyRgb[2],
        sizePx,
        lod.spriteAlpha,
        0
      );
    }
  }, 2);

  const ent: SelectedMapEntity = { kind: 'planet', zoneIdx: spec.zoneIdx, bodyIdx: spec.bodyIdx };
  const hoverPayload = buildPlanetHoverPayload(spec, claimInfo);

  const planetPicking = useSpatialPicking<SelectedMapEntity>({
    getId: () => planetKey,
    enableEnterKey: false,
    onHover: (hit) => onHoverBody(hit ? hoverPayload : null),
    onSelect: (hit) => onSelectEntity(hit),
    onEnter: (hit) => onTrackEntity(hit),
  });

  const pickScale = Math.max(
    spec.visualRadius * 1.15,
    Math.min(
      spec.moons.length > 0 ? Math.min(0.24, spec.moons[0].orbitRadiusScene * 0.45) : 0.24,
      Math.max(spec.visualRadius * 1.15, spec.orbitRadiusScene * 0.028)
    )
  );

  const pickHandlers = {
    onPointerOver: (e: { stopPropagation: () => void }) => { e.stopPropagation(); planetPicking.reportHover(ent); },
    onPointerOut: () => planetPicking.clearHover(),
    onPointerDown: (e: { stopPropagation: () => void; clientX: number; clientY: number }) => { e.stopPropagation(); planetPicking.handlePointerDown(e as never, ent); },
    onPointerUp: (e: { stopPropagation: () => void; clientX: number; clientY: number }) => { e.stopPropagation(); planetPicking.handlePointerUp(e as never, ent); },
    onDoubleClick: (e: { stopPropagation: () => void }) => { e.stopPropagation(); planetPicking.handleDoubleClick(e as never, ent); },
    onContextMenu: (e: { stopPropagation: () => void; delta?: number; nativeEvent?: MouseEvent }) => {
      if (!onRightClickEntity) return;
      e.stopPropagation();
      e.nativeEvent?.preventDefault?.();
      if ((e.delta ?? 0) <= 10) onRightClickEntity(ent, { shiftKey: Boolean(e.nativeEvent?.shiftKey) });
    },
  };
  const orbitColor = isSelected
    ? '#e3a849'
    : claimInfo
      ? claimInfo.empire.color
      : spec.habitableKind === 'water'
        ? '#34d399'
        : spec.habitableKind === 'ammonia'
          ? '#60a5fa'
          : '#64748b';

  return (
    <>
      {showOrbits && (
        <lineSegments ref={orbitLineRef} geometry={orbitGeo} raycast={NOOP_RAYCAST}>
          <lineBasicMaterial
            color={orbitColor}
            transparent
            opacity={isSelected ? 0.92 : claimInfo ? 0.58 : spec.isHabitable ? 0.45 : 0.28}
          />
        </lineSegments>
      )}
      <group ref={groupRef}>
        <group rotation={[0, 0, spec.axialTiltRad]}>
          <mesh
            ref={spinRef}
            geometry={UNIT_CUBESPHERE_HIGH}
            scale={spec.visualRadius}
            material={(atlasHandle ?? fallbackHandle)?.material}
            visible={Boolean(atlasHandle ?? fallbackHandle)}
            {...pickHandlers}
          />
          {(cloudAtlasHandle ?? cloudFallbackHandle) && (
            <mesh
              ref={cloudRef}
              geometry={UNIT_CUBESPHERE_HIGH}
              scale={spec.visualRadius * 1.016}
              material={(cloudAtlasHandle ?? cloudFallbackHandle)?.material}
              renderOrder={1}
              raycast={NOOP_RAYCAST}
            />
          )}
          <mesh
            ref={pickRef}
            visible={spec.visualRadius < 0.22}
            geometry={UNIT_SPHERE_PICK}
            scale={pickScale}
            {...pickHandlers}
          >
            <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} />
          </mesh>
          {atmoHandle && (
            <mesh
              ref={atmoRef}
              geometry={UNIT_SPHERE_STAR}
              scale={spec.visualRadius * 1.1}
              material={atmoHandle.material}
              raycast={NOOP_RAYCAST}
            />
          )}
          {ringHandle && (
            <mesh
              ref={ringRef}
              rotation={[Math.PI * 0.5, 0, 0]}
              material={ringHandle.material}
              raycast={NOOP_RAYCAST}
            >
              <planeGeometry args={[spec.ringOuterRadius * 2, spec.ringOuterRadius * 2]} />
            </mesh>
          )}
        </group>
      </group>

      {claimInfo && (
        <OrbitalStation3D
          planetRadius={spec.visualRadius}
          hasRings={spec.hasRings}
          ringOuterRadius={spec.ringOuterRadius}
          firstMoonOrbitRadius={spec.moons[0]?.orbitRadiusScene}
          claimInfo={claimInfo}
          simTimeRef={simTimeRef}
          isPlaying={isPlaying}
          seed={spec.seed}
          originStore={originStore}
          hostBodyKey={planetKey}
          hostZoneKey={hostZoneKey}
          stationKey={stationKey}
          frameBoundsRef={frameBoundsRef}
          lodVisibleRef={stationVisibleRef}
          population={planetStationReport?.population.total}
          techTier={planetStationReport?.tech.tier}
          techLevel={planetStationReport?.tech.techLevel}
          onHover={
            planetStationReport
              ? () => onHoverBody(buildStationHoverPayload(planetStationReport, claimInfo))
              : undefined
          }
          onHoverEnd={() => onHoverBody(null)}
          onClick={() => onSelectEntity(planetStationEnt)}
          onDoubleClick={() => onTrackEntity(planetStationEnt)}
        />
      )}

      {spec.moons.map((m, mi) => (
        <MoonNode3D
          key={m.moon.id || `${spec.bodyIdx}-m-${mi}`}
          m={m}
          parentPlanet={spec.planet}
          zone={zone}
          stars={stars}
          planetIndexInZone={spec.planetIndexInZone}
          moonIndex={mi}
          showOrbit={showOrbits}
          isTracked={entityMatches(trackedTarget, {
            kind: 'moon',
            zoneIdx: m.zoneIdx,
            bodyIdx: m.bodyIdx,
            moonIdx: m.moonIdx,
          })}
          orbitGeo={moonOrbits[mi]}
          simTimeRef={simTimeRef}
          isPlaying={isPlaying}
          originStore={originStore}
          parentPlanetKey={planetKey}
          hostZoneKey={hostZoneKey}
          frameBoundsRef={frameBoundsRef}
          onHoverBody={onHoverBody}
          onSelectEntity={onSelectEntity}
          onTrackEntity={onTrackEntity}
          onRightClickEntity={onRightClickEntity}
          claimInfo={getMoonClaimInfo ? getMoonClaimInfo(m.moonIdx) : null}
        />
      ))}
    </>
  );
};
