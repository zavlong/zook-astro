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
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  UNIT_CUBESPHERE_HIGH,
  createTSLAtlasPlanetMaterial,
  createTSLOrreryPlanetMaterial,
  createTSLPlanetAtmosphereMaterial,
  createTSLPlanetRingMaterial,
} from '../../../core/rendering/webgpu';
import { useRendererPlanetAtlas } from './orrerySurfaceSource';
import type { RealisticPlanetaryZone } from '../../../core/data/starSystemData';
import type { RealisticStarNode } from '../../../types/astrophysics';
import { type System3DPlanetSpec, sampleOrbitPoint3D } from '../generation/system3DLayoutGen';
import { DUMMY_ALBEDO_TEXTURE, DUMMY_DATA_TEXTURE } from './orreryPlanetTextures';
import type { SelectedMapEntity } from '../types';
import { OrbitalStation3D, type PlanetClaimInfo } from './OrbitalStation3D';
import { getColonyCityLightConfig } from './cityLightsTextureGen';
import { foldEffectiveObliquityDeg } from '../surface/generation/obliquityClimate';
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
  UNIT_SPHERE_PLANET,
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
  originStore: OrreryOriginStore;
  hostZoneKey: string;
  frameBoundsRef: React.MutableRefObject<OrreryFrameBounds>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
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
  originStore,
  hostZoneKey,
  frameBoundsRef,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
  claimInfo = null,
  getMoonClaimInfo,
}) => {
  const orbitLineRef = useRef<THREE.LineSegments | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const spinRef = useRef<THREE.Mesh | null>(null);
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

  const planetHandle = useMemo(
    () =>
      createTSLOrreryPlanetMaterial({
        albedoMap: DUMMY_ALBEDO_TEXTURE,
        dataMap: DUMMY_DATA_TEXTURE,
        texelStep: new THREE.Vector2(1 / 360, 1 / 180),
        hasTexture: false,
        bumpScale: 0,
        atmoColorHex: spec.atmosphereColorHex,
        atmoOpacity: spec.atmosphereOpacity,
        baseColorHex: spec.baseColorHex,
        secondColorHex: spec.secondColorHex,
        oceanColorHex: spec.oceanColorHex,
        iceCapColorHex: spec.iceCapColorHex,
        cloudColorHex: spec.cloudColorHex,
        cloudOpacity: spec.cloudOpacity,
        oceanCoverage: spec.oceanCoverage,
        isIcy: spec.isIcyWorld,
        isIceGiant: spec.isIceGiant,
        isSupercritical: spec.isSupercritical,
        gasFrac: spec.gasFrac,
        iceFrac: spec.iceFrac,
        hasOcean: spec.hasOcean,
        hasLava: spec.hasLava,
        hasClouds: spec.hasClouds,
        seed: spec.seed,
        colonyIntensity: 0,
        cityColorHex: '#ffbe5c',
        effectiveTiltDeg: foldEffectiveObliquityDeg(spec.planet.axialTiltDeg),
        lightDir: new THREE.Vector3(1, 0.2, 0),
        opacity: 1.0,
        simplified: 0.0,
      }),
    [spec]
  );

  const rendererAtlas = useRendererPlanetAtlas();

  const atlasHandle = useMemo(() => {
    if (!rendererAtlas) return null;
    const ensured = rendererAtlas.ensureBodyRootTiles(spec.planet, null, zone, stars, {
      pin: isTracked,
    });
    return createTSLAtlasPlanetMaterial({
      atlasTexture: rendererAtlas.threeTexture,
      faceLayers: ensured.layers,
      params: ensured.params,
      palette: ensured.palette,
      displayLayer: 0,
      overlayFlags: 0,
      hasAtlas: true,
      baseColorHex: spec.baseColorHex,
      bumpScale: 2.2,
      lightDir: new THREE.Vector3(1, 0.2, 0),
      opacity: 1.0,
      simplified: 0.0,
    });
  }, [rendererAtlas, spec.planet, spec.baseColorHex, zone, stars]);

  useEffect(() => () => atlasHandle?.dispose(), [atlasHandle]);

  useEffect(() => {
    const active = atlasHandle ?? planetHandle;
    if (claimInfo) {
      const cfg = getColonyCityLightConfig(claimInfo.designation, claimInfo.empire.color);
      active.uniforms.colonyIntensity.value = cfg.intensity;
      active.uniforms.cityColor.value.setRGB(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]);
    } else {
      active.uniforms.colonyIntensity.value = 0.0;
    }
  }, [atlasHandle, planetHandle, claimInfo?.designation, claimInfo?.empire.color]);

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

  const planetStationEnt: SelectedMapEntity = {
    kind: 'station',
    zoneIdx: spec.zoneIdx,
    bodyIdx: spec.bodyIdx,
  };

  useEffect(() => {
    return () => {
      originStore.removeBodyWorldPos(planetKey);
      orbitGeo.dispose();
      planetHandle.dispose();
      atmoHandle?.dispose();
      ringHandle?.dispose();
      moonOrbits.forEach((g) => g.dispose());
    };
  }, [originStore, planetKey, orbitGeo, planetHandle, atmoHandle, ringHandle, moonOrbits]);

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

    if (spinRef.current) {
      spinRef.current.visible = lod.renderMesh;
    }
    if (atmoRef.current) {
      atmoRef.current.visible = lod.enableAtmosphere;
    }
    if (ringRef.current) {
      ringRef.current.visible = lod.enableRings;
    }
    if (pickRef.current) {
      pickRef.current.visible = !lod.renderMesh || spec.visualRadius < 0.22;
    }
    stationVisibleRef.current = lod.tier === 'full-3d';

    if (lod.renderMesh) {
      const activeHandle = atlasHandle ?? planetHandle;
      activeHandle.uniforms.opacity.value = lod.meshOpacity;
      activeHandle.uniforms.simplified.value = lod.simplified ? 1.0 : 0.0;

      if (zoneWorld && computeUnitLightDirF64(planetWorld, zoneWorld, activeHandle.uniforms.lightDir.value)) {
        const lDir = activeHandle.uniforms.lightDir.value;
        if (atmoHandle) {
          atmoHandle.uniforms.lightDir.value.copy(lDir);
        }
        if (spec.isTidallyLocked && spinRef.current) {
          spinRef.current.rotation.y = Math.atan2(-lDir.z, lDir.x);
        }
      }

      if (!spec.isTidallyLocked && isPlaying && spinRef.current) {
        spinRef.current.rotation.y += Math.min(delta, 0.05) * spec.rotationSpeedRadPerSec;
      }
      if (isPlaying) {
        activeHandle.uniforms.time.value += Math.min(delta, 0.05);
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
            geometry={atlasHandle ? UNIT_CUBESPHERE_HIGH : UNIT_SPHERE_PLANET}
            scale={spec.visualRadius}
            material={atlasHandle ? atlasHandle.material : planetHandle.material}
            {...pickHandlers}
          />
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
          claimInfo={getMoonClaimInfo ? getMoonClaimInfo(m.moonIdx) : null}
        />
      ))}
    </>
  );
};
