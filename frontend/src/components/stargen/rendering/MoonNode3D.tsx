/**
 * WebGPU TSL moon orbital node renderer for SystemScene3D.
 *
 * Computes orbital position in f64 inside `OrreryOriginStore`, positions its GPU group
 * via CPU camera-relative subtraction (`moonPos_f64 - camPos_f64`), and applies
 * per-body `pixelDiameter` LOD (`< 4 px` Pass 1 sky billboard, `4–12 px` simplified
 * crossfade, `> 12 px` full 3D + atmosphere `>= 16 px` + lazy async texture streaming).
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  UNIT_CUBESPHERE_MED,
  buildPlanetParamsForBody,
  cityPlacementModeToFloat,
  compressSurfaceRadiusM,
  createTSLAtlasCloudLayerMaterial,
  createTSLAtlasPlanetMaterial,
  createTSLFallbackCloudLayerMaterial,
  createTSLFallbackPlanetMaterial,
  createTSLPlanetAtmosphereMaterial,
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
import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../core/data/starSystemData';
import type { RealisticStarNode } from '../../../types/astrophysics';
import { type System3DMoonSpec, sampleOrbitPoint3D } from '../generation/system3DLayoutGen';
import type { SelectedMapEntity } from '../types';
import { OrbitalStation3D, type PlanetClaimInfo } from './OrbitalStation3D';
import { getColonyCityLightConfig } from './cityLightsTextureGen';
import { useColonyStatusReport } from '../../../core/api/useColonyStatusReport';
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
  hexToRgbTuple,
  recordLocalBodyDist,
} from './orreryRenderPasses';
import {
  type HoveredSystemBody,
  UNIT_SPHERE_PICK,
  UNIT_SPHERE_SMALL,
  buildStationHoverPayload,
} from './systemSceneShared';

export const MoonNode3D: React.FC<{
  m: System3DMoonSpec;
  parentPlanet: RealisticPlanetBody;
  zone: RealisticPlanetaryZone | undefined;
  stars: RealisticStarNode[];
  planetIndexInZone: number;
  moonIndex: number;
  showOrbit: boolean;
  isTracked: boolean;
  orbitGeo: THREE.BufferGeometry;
  simTimeRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  originStore: OrreryOriginStore;
  parentPlanetKey: string;
  hostZoneKey: string;
  frameBoundsRef: React.MutableRefObject<OrreryFrameBounds>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  onRightClickEntity?: (entity: SelectedMapEntity, opts?: { shiftKey?: boolean }) => void;
  claimInfo?: PlanetClaimInfo | null;
}> = ({
  m,
  parentPlanet,
  zone,
  stars,
  planetIndexInZone: _planetIndexInZone,
  moonIndex,
  showOrbit,
  isTracked,
  orbitGeo,
  simTimeRef,
  isPlaying,
  originStore,
  parentPlanetKey,
  hostZoneKey,
  frameBoundsRef,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
  onRightClickEntity,
  claimInfo = null,
}) => {
  const orbitLineRef = useRef<THREE.LineSegments | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const spinRef = useRef<THREE.Mesh | null>(null);
  const cloudRef = useRef<THREE.Mesh | null>(null);
  const atmoRef = useRef<THREE.Mesh | null>(null);
  const pickRef = useRef<THREE.Mesh | null>(null);
  const stationVisibleRef = useRef<boolean>(false);

  const localOrbitOffset = useRef<{ x: number; y: number; z: number }>({ x: 0, y: 0, z: 0 });
  const tmpRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const tmpParentRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const tmpSky = useRef<Vec3F64>({ x: 0, y: 0, z: 0 });
  const tmpLod = useRef<BodyLODClassification>({
    tier: 'sky-sprite',
    spriteAlpha: 1,
    meshOpacity: 0,
    simplified: true,
    renderMesh: false,
    enableAtmosphere: false,
    enableRings: false,
    enableDetailTextures: false,
  });

  const moonKey = `m:${m.zoneIdx}:${m.bodyIdx}:${m.moonIdx}`;
  const stationKey = `stm:${m.zoneIdx}:${m.bodyIdx}:${m.moonIdx}`;
  const skyRgb = useMemo(() => hexToRgbTuple(m.baseColorHex, 0.72), [m.baseColorHex]);

  const gl = useThree((s) => s.gl);
  const isWebGpu = (gl as { backend?: { isWebGPUBackend?: boolean } })?.backend?.isWebGPUBackend === true;
  const rendererAtlas = useRendererPlanetAtlas();
  const tilesBakedKeyRef = useRef<string>('');
  const bakedLayersRef = useRef<[number, number, number, number, number, number] | null>(null);
  const customMaps = m.moon.customSurfaceMaps ?? null;
  const customMapsVer = useCustomSurfaceMapsVersion(customMaps);
  const customAlbedoTex = useMemo(
    () => (customMaps?.albedoUrl ? getLoadedCustomAlbedoTexture(customMaps.albedoUrl) : null),
    [customMaps?.albedoUrl, customMapsVer]
  );

  const bodyParamsAndPalette = useMemo(
    () => ({
      params: buildPlanetParamsForBody(parentPlanet, m.moon, zone, stars),
      palette: derivePlanetVisualPalette(parentPlanet, m.moon, zone, stars),
    }),
    [parentPlanet, m.moon, zone, stars]
  );
  const bodyTileKey = `${bodyParamsAndPalette.params.planetSeed}`;

  const fallbackHandle = useMemo(
    () =>
      isWebGpu
        ? null
        : createTSLFallbackPlanetMaterial({
            params: bodyParamsAndPalette.params,
            palette: bodyParamsAndPalette.palette,
            baseColorHex: m.baseColorHex,
            lightDir: new THREE.Vector3(1, 0.2, 0),
            opacity: 1.0,
          }),
    [isWebGpu, m.baseColorHex]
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
      baseColorHex: m.baseColorHex,
      bumpScale: 2.4,
      lightDir: new THREE.Vector3(1, 0.2, 0),
      opacity: 1.0,
      simplified: 0.0,
      customAlbedoTexture: customAlbedoTex,
    });
  }, [rendererAtlas, parentPlanet, m.moon, m.baseColorHex, zone, stars, customAlbedoTex]);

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
  }, [rendererAtlas, hasCloudShell, parentPlanet, m.moon, zone, stars]);
  useEffect(() => () => cloudAtlasHandle?.dispose(), [cloudAtlasHandle]);

  useEffect(() => () => atlasHandle?.dispose(), [atlasHandle]);

  useEffect(() => {
    if (!rendererAtlas || !customMaps?.heightmapUrl || customMapsVer <= 0) return;
    const ensured = rendererAtlas.ensureBodyRootTiles(parentPlanet, m.moon, zone, stars, {
      pin: false,
      force: true,
    });
    if (atlasHandle) {
      atlasHandle.applyAtlasLayers(ensured.layers, ensured.params, ensured.palette);
      cloudAtlasHandle?.applyAtlasLayers?.(ensured.layers, ensured.params, ensured.palette);
      tilesBakedKeyRef.current = bodyTileKey;
      bakedLayersRef.current = ensured.layers;
    }
  }, [rendererAtlas, atlasHandle, cloudAtlasHandle, customMaps?.heightmapUrl, customMapsVer, parentPlanet, m.moon, zone, stars, bodyTileKey]);

  useEffect(() => {
    if (!rendererAtlas || !isTracked) return;
    const seed = bodyParamsAndPalette.params.planetSeed;
    let pinned = false;
    if (rendererAtlas.hasBodyRootTilesCached(seed)) {
      pinned = rendererAtlas.pinBodyRootTiles(seed);
    } else {
      const ensured = rendererAtlas.ensureBodyRootTiles(parentPlanet, m.moon, zone, stars, {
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
  }, [rendererAtlas, atlasHandle, cloudAtlasHandle, isTracked, bodyTileKey, bodyParamsAndPalette.params.planetSeed, parentPlanet, m.moon, zone, stars]);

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

  const moonAtmoHandle = useMemo(
    () =>
      m.atmosphereOpacity > 0.01
        ? createTSLPlanetAtmosphereMaterial(
            m.atmosphereColorHex,
            m.atmosphereOpacity,
            new THREE.Vector3(1, 0.2, 0)
          )
        : null,
    [m.atmosphereColorHex, m.atmosphereOpacity]
  );

  const moonStationReport = useColonyStatusReport(
    claimInfo,
    parentPlanet,
    m.moon,
    m.moon.name || `Moon ${moonIndex + 1}`
  );

  useEffect(() => {
    if (!atlasHandle) return;
    if (!claimInfo) {
      atlasHandle.applyCitySites([]);
      return;
    }
    let cancelled = false;
    const pParams = buildPlanetParamsForBody(parentPlanet, m.moon, zone, stars);
    const pPal = derivePlanetVisualPalette(parentPlanet, m.moon, zone, stars);
    const rM = compressSurfaceRadiusM(Math.max(150_000, (m.moon.radiusKm || 1737) * 1000));
    resolveColonySettlementGpu(
      pParams,
      pPal,
      parentPlanet,
      m.moon,
      claimInfo.designation,
      moonStationReport?.population.total,
      queryPlanetPointsBatchGpu,
      { phenotypeId: claimInfo.empire.phenotype?.id }
    )
      .then((net) => {
        if (!cancelled) {
          atlasHandle.applyCitySites(
            net.sites,
            cityPlacementModeToFloat(resolveColonyCityPlacementMode(pParams, pPal)),
            encodeRuralIntensity(
              moonStationReport?.population.total,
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
  }, [atlasHandle, claimInfo?.designation, moonStationReport?.population.total, parentPlanet, m.moon, zone, stars]);

  const moonStationEnt: SelectedMapEntity = {
    kind: 'station',
    zoneIdx: m.zoneIdx,
    bodyIdx: m.bodyIdx,
    moonIdx: m.moonIdx,
  };

  useEffect(() => {
    return () => {
      originStore.removeBodyWorldPos(moonKey);
      moonAtmoHandle?.dispose();
    };
  }, [originStore, moonKey, moonAtmoHandle]);

  // Stage 3: Powered directly by the shared RGBA16F tile atlas (legacy worker loop removed).

  // Priority -3: compute exact f64 moon world position after parent planet (-4)
  useFrame(() => {
    const parentPos = originStore.getBodyWorldPos(parentPlanetKey);
    if (!parentPos) return;
    const t = simTimeRef.current;
    const [mx, my, mz] = sampleOrbitPoint3D(
      m.orbitRadiusScene,
      m.ecc,
      m.incDeg,
      m.omegaNodeDeg,
      m.argPeriDeg,
      m.initialMeanAnomaly + t * m.angularSpeedRadPerYr
    );
    localOrbitOffset.current.x = mx;
    localOrbitOffset.current.y = my;
    localOrbitOffset.current.z = mz;
    originStore.setBodyWorldPos(moonKey, parentPos.x + mx, parentPos.y + my, parentPos.z + mz);
  }, -3);

  // Priority 2: camera-relative f32 transform + pixelDiameter LOD + Pass 1 sky billboard
  useFrame((state, delta) => {
    const mg = groupRef.current;
    const moonWorld = originStore.getBodyWorldPos(moonKey);
    if (!mg || !moonWorld) return;

    const parentPos = originStore.getBodyWorldPos(parentPlanetKey);
    if (orbitLineRef.current && parentPos) {
      const pRel = computeCameraRelativeF64(
        parentPos,
        originStore.cameraWorldPos,
        tmpParentRel.current
      );
      orbitLineRef.current.position.set(pRel.dx, pRel.dy, pRel.dz);
    }

    const rel = computeCameraRelativeF64(moonWorld, originStore.cameraWorldPos, tmpRel.current);
    mg.position.set(rel.dx, rel.dy, rel.dz);

    const fovDeg = (state.camera as THREE.PerspectiveCamera).fov || 46;
    const pixelDiameter = computePixelDiameter(
      m.visualRadius,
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
    if (pickRef.current) {
      pickRef.current.visible = !lod.renderMesh || m.visualRadius < 0.06;
    }
    stationVisibleRef.current = lod.tier === 'full-3d';

    // Lazy frame-budgeted GPU tile generation for moons (skip distant simplified dots)
    const needsAtlas = (lod.renderMesh && !lod.simplified) || isTracked;
    if (atlasHandle && rendererAtlas && needsAtlas) {
      const seed = bodyParamsAndPalette.params.planetSeed;
      const resident =
        tilesBakedKeyRef.current === bodyTileKey &&
        bakedLayersRef.current !== null &&
        rendererAtlas.areBodyRootTilesResident(seed, bakedLayersRef.current);
      if (!resident) {
        if (
          rendererAtlas.hasBodyRootTilesCached(seed) ||
          rendererAtlas.tryConsumeTileBudget(isTracked || lod.tier === 'full-3d')
        ) {
          const ensured = rendererAtlas.ensureBodyRootTiles(parentPlanet, m.moon, zone, stars, {
            pin: false,
          });
          atlasHandle.applyAtlasLayers(ensured.layers, ensured.params, ensured.palette);
          cloudAtlasHandle?.applyAtlasLayers?.(ensured.layers, ensured.params, ensured.palette);
          tilesBakedKeyRef.current = bodyTileKey;
          bakedLayersRef.current = ensured.layers;
        } else {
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

      const starWorld = originStore.getBodyWorldPos(hostZoneKey);
      if (starWorld && computeUnitLightDirF64(moonWorld, starWorld, activeMat.uniforms.lightDir.value)) {
        const lDir = activeMat.uniforms.lightDir.value;
        if (activeCloudMat) {
          activeCloudMat.uniforms.lightDir.value.copy(lDir);
        }
        if (moonAtmoHandle) {
          moonAtmoHandle.uniforms.lightDir.value.copy(lDir);
        }
        if (atlasHandle) {
          if (stars.length > 1) {
            const sec = resolveOrbitalSecondaryStar(stars, [lDir.x, lDir.y, lDir.z], 'auto');
            atlasHandle.uniforms.lightDir2.value.set(sec.dir[0], sec.dir[1], sec.dir[2]);
            atlasHandle.uniforms.starColor2.value.set(sec.colorRgb[0], sec.colorRgb[1], sec.colorRgb[2]);
          } else {
            atlasHandle.uniforms.starColor2.value.set(0, 0, 0);
          }
        }
      }

      if (spinRef.current) {
        // Align tidally locked moon local +Z toward its host planet (-localOrbitOffset).
        const lockAngle = Math.atan2(
          -localOrbitOffset.current.x,
          -localOrbitOffset.current.z
        );
        spinRef.current.rotation.y = lockAngle;
        if (cloudRef.current) {
          cloudRef.current.rotation.y = lockAngle;
        }
      }
      if (isPlaying && atlasHandle) {
        atlasHandle.uniforms.time.value += Math.min(delta, 0.05);
      }

      recordLocalBodyDist(frameBoundsRef.current, rel.distance, m.visualRadius * 1.15);
    }

    if (lod.spriteAlpha > 0.001) {
      const sky = projectToSkySphereF64(
        moonWorld,
        originStore.cameraWorldPos,
        originStore.skyRadius,
        tmpSky.current
      );
      const sizePx = Math.max(1.8, Math.min(4.8, pixelDiameter * 0.9 + 1.6));
      originStore.upsertSkySlot(
        moonKey,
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

  const mEnt: SelectedMapEntity = {
    kind: 'moon',
    zoneIdx: m.zoneIdx,
    bodyIdx: m.bodyIdx,
    moonIdx: m.moonIdx,
  };

  const hoverMoon = () => {
    const badges: string[] = [];
    if (claimInfo) {
      badges.push(`${claimInfo.designation} (${claimInfo.empire.name})`);
    }
    onHoverBody({
      kind: 'moon',
      name: m.moon.name || `Moon ${moonIndex + 1}`,
      sublabel: m.moon.moonClass || 'Moon',
      colorHex: m.baseColorHex,
      periodDays: m.moon.periodDays,
      tempK: m.moon.surfaceTempK,
      massLabel: `${m.moon.massLunar.toFixed(2)} M☽`,
      radiusLabel: `${Math.round(m.moon.radiusKm)} km`,
      badges: badges.length > 0 ? badges : undefined,
    });
  };

  return (
    <>
      {showOrbit && (
        <lineSegments ref={orbitLineRef} geometry={orbitGeo} raycast={() => null}>
          <lineBasicMaterial
            color={claimInfo ? claimInfo.empire.color : '#94a3b8'}
            transparent
            opacity={claimInfo ? 0.55 : 0.18}
          />
        </lineSegments>
      )}
      <group ref={groupRef}>
        <mesh
          ref={spinRef}
          geometry={UNIT_CUBESPHERE_MED}
          scale={m.visualRadius}
          material={(atlasHandle ?? fallbackHandle)?.material}
          visible={Boolean(atlasHandle ?? fallbackHandle)}
          onPointerOver={(e) => {
            e.stopPropagation();
            hoverMoon();
          }}
          onPointerOut={() => onHoverBody(null)}
          onClick={(e) => {
            if (e.delta > 4) return;
            e.stopPropagation();
            onSelectEntity(mEnt);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onTrackEntity(mEnt);
          }}
          onContextMenu={(e) => {
            if (!onRightClickEntity) return;
            e.stopPropagation();
            e.nativeEvent?.preventDefault?.();
            if ((e.delta ?? 0) <= 10) onRightClickEntity(mEnt, { shiftKey: Boolean(e.shiftKey) });
          }}
        />
        {(cloudAtlasHandle ?? cloudFallbackHandle) && (
          <mesh
            ref={cloudRef}
            geometry={UNIT_CUBESPHERE_MED}
            scale={m.visualRadius * 1.016}
            material={(cloudAtlasHandle ?? cloudFallbackHandle)?.material}
            renderOrder={1}
            raycast={() => null}
          />
        )}
        <mesh
          ref={pickRef}
          visible={m.visualRadius < 0.06}
          geometry={UNIT_SPHERE_PICK}
          scale={Math.max(
            m.visualRadius * 1.2,
            Math.min(0.06, Math.max(m.visualRadius * 2.5, m.orbitRadiusScene * 0.18))
          )}
          onPointerOver={(e) => {
            e.stopPropagation();
            hoverMoon();
          }}
          onPointerOut={() => onHoverBody(null)}
          onClick={(e) => {
            if (e.delta > 4) return;
            e.stopPropagation();
            onSelectEntity(mEnt);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onTrackEntity(mEnt);
          }}
          onContextMenu={(e) => {
            if (!onRightClickEntity) return;
            e.stopPropagation();
            e.nativeEvent?.preventDefault?.();
            if ((e.delta ?? 0) <= 10) onRightClickEntity(mEnt, { shiftKey: Boolean(e.shiftKey) });
          }}
        >
          <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} />
        </mesh>
        {moonAtmoHandle && (
          <mesh
            ref={atmoRef}
            geometry={UNIT_SPHERE_SMALL}
            scale={m.visualRadius * 1.1}
            material={moonAtmoHandle.material}
            raycast={() => null}
          />
        )}
      </group>
      {claimInfo && (
        <OrbitalStation3D
          planetRadius={m.visualRadius}
          hasRings={false}
          ringOuterRadius={0}
          claimInfo={claimInfo}
          simTimeRef={simTimeRef}
          isPlaying={isPlaying}
          seed={m.seed}
          originStore={originStore}
          hostBodyKey={moonKey}
          hostZoneKey={hostZoneKey}
          stationKey={stationKey}
          frameBoundsRef={frameBoundsRef}
          lodVisibleRef={stationVisibleRef}
          population={moonStationReport?.population.total}
          techTier={moonStationReport?.tech.tier}
          techLevel={moonStationReport?.tech.techLevel}
          onHover={
            moonStationReport
              ? () => onHoverBody(buildStationHoverPayload(moonStationReport, claimInfo))
              : undefined
          }
          onHoverEnd={() => onHoverBody(null)}
          onClick={() => onSelectEntity(moonStationEnt)}
          onDoubleClick={() => onTrackEntity(moonStationEnt)}
        />
      )}
    </>
  );
};
