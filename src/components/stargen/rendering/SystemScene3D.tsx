/**
 * Zook Astro — GPU-Accelerated 3D Star System Orrery Renderer (Three.js / R3F)
 *
 * Pure rendering layer: consumes `System3DBlueprint` with animated GLSL
 * photosphere & black-hole shaders, star-lit procedural planet surfaces,
 * atmospheric Fresnel rims, multi-band planetary rings, orbiting moons,
 * 3D asteroid/Kuiper belts, habitable zones, tracking, and WASD/QE/RF flight.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import type { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import { useOrbitKeyboardNav } from '../../../core/rendering/useOrbitKeyboardNav';
import { createWebGPURenderer } from '../../../core/rendering/webgpuRenderer';
import {
  createAtmoNodeMaterial,
  createBrownDwarfNodeMaterial,
  createPlanetNodeMaterial,
  createRingNodeMaterial,
  createStarCoronaNodeMaterial,
  createStarNodeMaterial,
  type PlanetNodeMaterialHandle,
} from './systemSceneMaterials';
import {
  type System3DBeltSpec,
  type System3DBlueprint,
  type System3DMoonSpec,
  type System3DPlanetSpec,
  type System3DScaleMode,
  type System3DSplitKinematic,
  type System3DStarSpec,
  evaluateBlueprintCenters3D,
  sampleOrbitPoint3D,
} from '../generation/system3DLayoutGen';
import {
  type OrreryBodyTexturePack,
  getCachedOrreryBodyTexturePack,
  scheduleOrreryTexture,
} from './orreryPlanetTextures';
import { DAYS_PER_YEAR } from '../math/kepler';
import type { SelectedMapEntity } from '../types';
import { OrbitalStation3D, type PlanetClaimInfo } from './OrbitalStation3D';
import { RelativisticJetCones3D } from './RelativisticJetCones3D';
import { BlackHoleLensed3D } from './BlackHoleLensed3D';
import { PlanetaryNebulaShell3D } from './PlanetaryNebulaShell3D';
import {
  type BlackHoleTimeDilationState,
  computeBlackHoleTimeDilation,
} from '../math/blackHolePhysics';
import { getColonyCityLightConfig } from './cityLightsTextureGen';
import { foldEffectiveObliquityDeg } from '../surface/generation/obliquityClimate';
import { generateColonyStatusReport } from '../../../core/generation/colonyStatsGen';

export type System3DCameraPreset = 'oblique' | 'top' | 'edge';

export interface HoveredSystemBody {
  kind: 'star' | 'planet' | 'moon' | 'belt' | 'station';
  name: string;
  sublabel: string;
  colorHex: string;
  distanceAU?: number;
  periodDays?: number;
  tempK?: number;
  massLabel?: string;
  radiusLabel?: string;
  badges?: string[];
  stationStats?: {
    population: string;
    techLabel: string;
    gdp: string;
    stability: string;
    empireName: string;
    designation: string;
  };
}

export interface SystemScene3DProps {
  systemResult: RealisticStarSystemResult;
  blueprint: System3DBlueprint;
  scaleMode: System3DScaleMode;
  isPlaying: boolean;
  speedDaysPerSec: number;
  showOrbits: boolean;
  showBelts: boolean;
  showHZ: boolean;
  selectedEntity: SelectedMapEntity | null;
  trackedTarget: SelectedMapEntity | null;
  cameraPreset: System3DCameraPreset;
  presetNonce: number;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
  onClearTrack?: () => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  onTimeDilationChange?: (state: BlackHoleTimeDilationState | null) => void;
}

const UNIT_SPHERE_PLANET = new THREE.SphereGeometry(1, 64, 48);
const UNIT_SPHERE_STAR = new THREE.SphereGeometry(1, 40, 32);
const UNIT_SPHERE_MED = new THREE.SphereGeometry(1, 36, 28);
const UNIT_SPHERE_SMALL = new THREE.SphereGeometry(1, 28, 22);
const UNIT_SPHERE_PICK = new THREE.SphereGeometry(1, 12, 10);

function entityMatches(a: SelectedMapEntity | null, b: SelectedMapEntity): boolean {
  if (!a || a.kind !== b.kind) return false;
  if (a.kind === 'star' && b.kind === 'star') return a.starIdx === b.starIdx;
  if (a.kind === 'planet' && b.kind === 'planet')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx;
  if (a.kind === 'moon' && b.kind === 'moon')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx && a.moonIdx === b.moonIdx;
  if (a.kind === 'station' && b.kind === 'station')
    return a.zoneIdx === b.zoneIdx && a.bodyIdx === b.bodyIdx && a.moonIdx === b.moonIdx;
  return false;
}

function applyOrreryTexturePack(
  handle: PlanetNodeMaterialHandle,
  pack: OrreryBodyTexturePack,
  bumpScale: number
): void {
  handle.setTexturePack(pack, bumpScale);
}

interface LazyTextureState {
  hasLo: boolean;
  hasHi: boolean;
  disposed: boolean;
  cancelLo: (() => void) | null;
  cancelHi: (() => void) | null;
  isTracked: boolean;
  tmpCamDir: THREE.Vector3;
  tmpToBody: THREE.Vector3;
}

function useLazyBodyTexture(params: {
  material: PlanetNodeMaterialHandle;
  planet: RealisticPlanetBody;
  moon: RealisticMoon | null;
  zone: RealisticPlanetaryZone | undefined;
  stars: RealisticStarNode[];
  bumpScale: number;
  isTracked: boolean;
}): (
  camera: THREE.Camera,
  viewportHeight: number,
  worldPos: THREE.Vector3,
  visualRadius: number
) => void {
  const { material, planet, moon, zone, stars, bumpScale, isTracked } = params;
  const stateRef = useRef<LazyTextureState>({
    hasLo: false,
    hasHi: false,
    disposed: false,
    cancelLo: null,
    cancelHi: null,
    isTracked,
    tmpCamDir: new THREE.Vector3(),
    tmpToBody: new THREE.Vector3(),
  });
  stateRef.current.isTracked = isTracked;

  useEffect(() => {
    const s = stateRef.current;
    s.hasLo = false;
    s.hasHi = false;
    s.disposed = false;
    if (s.cancelLo) {
      s.cancelLo();
      s.cancelLo = null;
    }
    if (s.cancelHi) {
      s.cancelHi();
      s.cancelHi = null;
    }

    const cachedHi = getCachedOrreryBodyTexturePack(planet, moon, zone, stars, true);
    if (cachedHi) {
      applyOrreryTexturePack(material, cachedHi, bumpScale);
      s.hasLo = true;
      s.hasHi = true;
      return () => {
        s.disposed = true;
      };
    }

    const cachedLo = getCachedOrreryBodyTexturePack(planet, moon, zone, stars, false);
    if (cachedLo) {
      applyOrreryTexturePack(material, cachedLo, bumpScale);
      s.hasLo = true;
    }

    return () => {
      s.disposed = true;
      if (s.cancelLo) {
        s.cancelLo();
        s.cancelLo = null;
      }
      if (s.cancelHi) {
        s.cancelHi();
        s.cancelHi = null;
      }
    };
  }, [material, planet, moon, zone, stars, bumpScale]);

  return useMemo(
    () =>
      (
        camera: THREE.Camera,
        viewportHeight: number,
        worldPos: THREE.Vector3,
        visualRadius: number
      ) => {
        const s = stateRef.current;
        if (s.hasHi || s.disposed) return;

        const dist = camera.position.distanceTo(worldPos);
        const fovDeg = (camera as THREE.PerspectiveCamera).fov || 46;
        const tanHalfFov = Math.tan((fovDeg * Math.PI) / 360);
        const diameterPx =
          dist > 1e-6 ? (visualRadius * viewportHeight) / (dist * tanHalfFov) : 9999;

        camera.getWorldDirection(s.tmpCamDir);
        s.tmpToBody.subVectors(worldPos, camera.position);
        const inView =
          dist < visualRadius * 8 ||
          s.tmpToBody.dot(s.tmpCamDir) / Math.max(1e-6, dist) > 0.35;
        const tracked = s.isTracked;

        const wantLo = tracked || (inView && diameterPx >= 24);
        const dropLo = !tracked && (!inView || diameterPx < 16);
        if (!s.hasLo && wantLo && !s.cancelLo) {
          s.cancelLo = scheduleOrreryTexture(
            planet,
            moon,
            zone,
            stars,
            {
              highRes: false,
              priorityScore: (tracked ? 10000 : 1000) + Math.min(900, diameterPx),
            },
            (pack) => {
              s.cancelLo = null;
              s.hasLo = true;
              if (!s.disposed && !s.hasHi) {
                applyOrreryTexturePack(material, pack, bumpScale);
              }
            }
          );
        } else if (dropLo && s.cancelLo) {
          s.cancelLo();
          s.cancelLo = null;
        }

        const wantHi = tracked || (inView && diameterPx >= 72);
        const dropHi = !tracked && (!inView || diameterPx < 48);
        if (!s.hasHi && wantHi && !s.cancelHi) {
          s.cancelHi = scheduleOrreryTexture(
            planet,
            moon,
            zone,
            stars,
            {
              highRes: true,
              priorityScore: (tracked ? 500 : 0) + Math.min(450, diameterPx),
            },
            (pack) => {
              s.cancelHi = null;
              s.hasLo = true;
              s.hasHi = true;
              if (s.cancelLo) {
                s.cancelLo();
                s.cancelLo = null;
              }
              if (!s.disposed) {
                applyOrreryTexturePack(material, pack, bumpScale);
              }
            }
          );
        } else if (dropHi && s.cancelHi) {
          s.cancelHi();
          s.cancelHi = null;
        }
      },
    [material, planet, moon, zone, stars, bumpScale]
  );
}

const BeltCloud: React.FC<{
  belt: System3DBeltSpec;
  simTimeRef: React.MutableRefObject<number>;
}> = ({ belt, simTimeRef }) => {
  const ref = useRef<THREE.Points | null>(null);
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(belt.positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(belt.colors, 3));
    return g;
  }, [belt]);
  useEffect(() => () => geo.dispose(), [geo]);

  useFrame(() => {
    if (ref.current) {
      ref.current.rotation.y = -simTimeRef.current * belt.angularSpeedRadPerYr;
    }
  });

  return (
    <points ref={ref} geometry={geo}>
      <pointsMaterial size={1.6} vertexColors transparent opacity={0.72} sizeAttenuation={false} />
    </points>
  );
};

const StarMesh: React.FC<{
  spec: System3DStarSpec;
  isPlaying: boolean;
  dilationFactorRef?: React.MutableRefObject<number>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
}> = ({ spec, isPlaying, dilationFactorRef, onHoverBody, onSelectEntity, onTrackEntity }) => {
  const { mat: starMat, uTime: starTimeU } = useMemo(
    () => createStarNodeMaterial(spec.colorHex),
    [spec.colorHex]
  );

  const brownDwarfHandle = useMemo(
    () =>
      spec.isBrownDwarf
        ? createBrownDwarfNodeMaterial({
            colorHex: spec.colorHex,
            beltHex: spec.bdBeltHex || spec.colorHex,
            deepBeltHex: spec.bdDeepBeltHex || '#241218',
            coreHex: spec.bdCoreHex || spec.colorHex,
            limbHex: spec.bdLimbHex || spec.colorHex,
            seed: spec.bdSeed ?? 0,
          })
        : null,
    [
      spec.isBrownDwarf,
      spec.colorHex,
      spec.bdBeltHex,
      spec.bdDeepBeltHex,
      spec.bdCoreHex,
      spec.bdLimbHex,
      spec.bdSeed,
    ]
  );
  const brownDwarfMat = brownDwarfHandle?.mat ?? null;

  const coronaMat = useMemo(
    () => createStarCoronaNodeMaterial(spec.colorHex, spec.isBrownDwarf ? 0.28 : 1.0),
    [spec.colorHex, spec.isBrownDwarf]
  );

  useEffect(() => {
    return () => {
      starMat.dispose();
      brownDwarfHandle?.dispose();
      coronaMat.dispose();
    };
  }, [starMat, brownDwarfHandle, coronaMat]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    starTimeU.value += dt;
    if (brownDwarfHandle) brownDwarfHandle.uTime.value += dt;
  });

  const starBadges: string[] = [];
  if (spec.isNeutron) starBadges.push('Pulsar Jets');
  if (spec.isSMBH) starBadges.push('Active SMBH • Relativistic Jets');
  else if (spec.isBlackHole && spec.isAccretingBH) starBadges.push('Accreting • Relativistic Jets');

  const ent: SelectedMapEntity = { kind: 'star', starIdx: spec.starIdx };
  const hoverPayload: HoveredSystemBody = {
    kind: 'star',
    name: `Star ${spec.label}`,
    sublabel: spec.star.spectralType || spec.star.category || 'Star',
    colorHex: spec.colorHex,
    massLabel: spec.isSMBH ? '10⁶ M☉ SMBH' : `${spec.star.mass.toFixed(2)} M☉`,
    radiusLabel: spec.isBlackHole || spec.isSMBH ? 'Event Horizon' : `${(spec.star.radius || 1).toFixed(2)} R☉`,
    tempK: spec.star.Teff,
    badges: starBadges.length > 0 ? starBadges : undefined,
  };

  if (spec.isBlackHole || spec.isSMBH) {
    return (
      <BlackHoleLensed3D
        spec={spec}
        isPlaying={isPlaying}
        dilationFactorRef={dilationFactorRef}
        hoverPayload={hoverPayload}
        onHoverBody={onHoverBody}
        onSelectEntity={onSelectEntity}
        onTrackEntity={onTrackEntity}
      />
    );
  }

  return (
    <group
      onPointerOver={(e) => {
        e.stopPropagation();
        onHoverBody(hoverPayload);
      }}
      onPointerOut={() => onHoverBody(null)}
      onClick={(e) => {
        if (e.delta > 4) return;
        e.stopPropagation();
        onSelectEntity(ent);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onTrackEntity(ent);
      }}
    >
      <mesh
        geometry={brownDwarfMat ? UNIT_SPHERE_PLANET : UNIT_SPHERE_STAR}
        scale={spec.visualRadius}
        material={brownDwarfMat || starMat}
      />
      <mesh
        geometry={UNIT_SPHERE_MED}
        scale={spec.visualRadius * (spec.isBrownDwarf ? 1.38 : 2.65)}
        material={coronaMat}
        raycast={() => null}
      />
      {spec.isNeutron && (
        <RelativisticJetCones3D
          mode="pulsar"
          visualRadius={spec.visualRadius}
          isPlaying={isPlaying}
          seed={spec.jetSeed}
        />
      )}
      {spec.hasLight && (
        <pointLight
          color={spec.colorHex}
          intensity={spec.isBrownDwarf ? 0.55 : 1.35}
          distance={0}
          decay={0}
        />
      )}
    </group>
  );
};

const MoonNode: React.FC<{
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
  hostStarPosRef: React.MutableRefObject<THREE.Vector3>;
  hostStarColorHex: string;
  registerBodyRef: (key: string, group: THREE.Group | null) => void;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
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
  hostStarPosRef,
  hostStarColorHex,
  registerBodyRef,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
  claimInfo = null,
}) => {
  const groupRef = useRef<THREE.Group | null>(null);
  const spinRef = useRef<THREE.Mesh | null>(null);
  const tmpWorld = useRef(new THREE.Vector3());
  const tmpLight = useRef(new THREE.Vector3());

  const moonHandle = useMemo(
    () =>
      createPlanetNodeMaterial({
        baseColorHex: m.baseColorHex,
        secondColorHex: m.secondColorHex,
        oceanColorHex: m.oceanColorHex,
        iceCapColorHex: m.iceCapColorHex,
        cloudColorHex: m.cloudColorHex,
        cloudOpacity: m.cloudOpacity,
        atmoColorHex: m.atmosphereColorHex,
        atmoOpacity: m.atmosphereOpacity,
        lightColorHex: hostStarColorHex,
        oceanCoverage: m.oceanCoverage,
        isIcyWorld: m.isIcyWorld,
        isIceGiant: false,
        isSupercritical: false,
        gasFrac: 0,
        iceFrac: m.moon.iceFrac || 0,
        hasOcean: m.hasOcean,
        hasLava: m.hasLava,
        hasClouds: m.hasClouds,
        seed: m.seed,
        effectiveTiltDeg: foldEffectiveObliquityDeg(m.moon.axialTiltDeg),
      }),
    [m, hostStarColorHex]
  );
  const moonMat = moonHandle.material;

  useEffect(() => {
    if (claimInfo) {
      const cfg = getColonyCityLightConfig(claimInfo.designation, claimInfo.empire.color);
      moonHandle.uniforms.uColonyIntensity.value = cfg.intensity;
      moonHandle.uniforms.uCityColor.value.setRGB(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]);
    } else {
      moonHandle.uniforms.uColonyIntensity.value = 0.0;
    }
  }, [moonHandle, claimInfo?.designation, claimInfo?.empire.color]);

  const moonAtmoHandle = useMemo(
    () =>
      m.atmosphereOpacity > 0.01
        ? createAtmoNodeMaterial(m.atmosphereColorHex, m.atmosphereOpacity, hostStarColorHex)
        : null,
    [m.atmosphereColorHex, m.atmosphereOpacity, hostStarColorHex]
  );
  const moonAtmoMat = moonAtmoHandle?.mat ?? null;

  const moonStationReport = useMemo(() => {
    if (!claimInfo) return null;
    return generateColonyStatusReport({
      claimInfo,
      planet: parentPlanet,
      moon: m.moon,
      hostName: m.moon.name || `Moon ${moonIndex + 1}`,
    });
  }, [claimInfo, parentPlanet, m.moon, moonIndex]);

  const moonStationEnt: SelectedMapEntity = {
    kind: 'station',
    zoneIdx: m.zoneIdx,
    bodyIdx: m.bodyIdx,
    moonIdx: m.moonIdx,
  };

  useEffect(() => {
    registerBodyRef(`m:${m.zoneIdx}:${m.bodyIdx}:${m.moonIdx}`, groupRef.current);
    return () => {
      registerBodyRef(`m:${m.zoneIdx}:${m.bodyIdx}:${m.moonIdx}`, null);
      moonMat.dispose();
      moonAtmoMat?.dispose();
    };
  }, [registerBodyRef, m.zoneIdx, m.bodyIdx, m.moonIdx, moonMat, moonAtmoMat]);

  // Lazy zoom/track-triggered Surface View texture baking (360×180 preview -> 512×256 hi-res)
  const updateZoomTexture = useLazyBodyTexture({
    material: moonHandle,
    planet: parentPlanet,
    moon: m.moon,
    zone,
    stars,
    bumpScale: 2.6,
    isTracked,
  });

  useFrame((state, delta) => {
    const mg = groupRef.current;
    if (!mg) return;
    const t = simTimeRef.current;
    const [mx, my, mz] = sampleOrbitPoint3D(
      m.orbitRadiusScene,
      m.ecc,
      m.incDeg,
      m.omegaNodeDeg,
      m.argPeriDeg,
      m.initialMeanAnomaly + t * m.angularSpeedRadPerYr
    );
    mg.position.set(mx, my, mz);
    mg.getWorldPosition(tmpWorld.current);
    updateZoomTexture(state.camera, state.size.height, tmpWorld.current, m.visualRadius);
    tmpLight.current.subVectors(hostStarPosRef.current, tmpWorld.current).normalize();
    moonHandle.uniforms.uLightDir.value.copy(tmpLight.current);
    if (moonAtmoHandle) {
      moonAtmoHandle.uLightDir.value.copy(tmpLight.current);
    }
    // Lock moon's near-side toward its parent planet at local origin (even when paused)
    if (spinRef.current) {
      spinRef.current.rotation.y = Math.atan2(mz, -mx);
    }
    if (isPlaying) {
      const dt = Math.min(delta, 0.05);
      moonHandle.uniforms.uTime.value += dt;
    }
  });

  const mEnt: SelectedMapEntity = {
    kind: 'moon',
    zoneIdx: m.zoneIdx,
    bodyIdx: m.bodyIdx,
    moonIdx: m.moonIdx,
  };

  return (
    <>
      {showOrbit && (
        <lineSegments geometry={orbitGeo}>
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
          geometry={UNIT_SPHERE_MED}
          scale={m.visualRadius}
          material={moonMat}
          onPointerOver={(e) => {
            e.stopPropagation();
            const badges: string[] = [];
            if (claimInfo) {
              badges.push(
                `${claimInfo.designation === 'Capital' ? '👑 Capital' : `🛰 ${claimInfo.designation}`} (${claimInfo.empire.name})`
              );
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
        />
        {m.visualRadius < 0.06 && (
          <mesh
            geometry={UNIT_SPHERE_PICK}
            scale={Math.min(0.06, Math.max(m.visualRadius * 2.5, m.orbitRadiusScene * 0.18))}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverBody({
                kind: 'moon',
                name: m.moon.name || `Moon ${moonIndex + 1}`,
                sublabel: m.moon.moonClass || 'Moon',
                colorHex: m.baseColorHex,
                periodDays: m.moon.periodDays,
                tempK: m.moon.surfaceTempK,
                massLabel: `${m.moon.massLunar.toFixed(2)} M☽`,
                radiusLabel: `${Math.round(m.moon.radiusKm)} km`,
              });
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
          >
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
        {moonAtmoMat && (
          <mesh
            geometry={UNIT_SPHERE_SMALL}
            scale={m.visualRadius * 1.1}
            material={moonAtmoMat}
            raycast={() => null}
          />
        )}
        {claimInfo && (
          <OrbitalStation3D
            planetRadius={m.visualRadius}
            hasRings={false}
            ringOuterRadius={0}
            claimInfo={claimInfo}
            simTimeRef={simTimeRef}
            isPlaying={isPlaying}
            seed={m.seed}
            hostStarPosRef={hostStarPosRef}
            hostStarColorHex={hostStarColorHex}
            population={moonStationReport?.population.total}
            techTier={moonStationReport?.tech.tier}
            techLevel={moonStationReport?.tech.techLevel}
            registerStationRef={(g) =>
              registerBodyRef(`stm:${m.zoneIdx}:${m.bodyIdx}:${m.moonIdx}`, g)
            }
            onHover={
              moonStationReport
                ? () =>
                    onHoverBody({
                      kind: 'station',
                      name: moonStationReport.stationName,
                      sublabel: `${moonStationReport.stationArchetype} • ${moonStationReport.hostName}`,
                      colorHex: claimInfo.empire.color,
                      stationStats: {
                        population: moonStationReport.population.totalFormatted,
                        techLabel: `Tier ${moonStationReport.tech.tierRoman} (${moonStationReport.tech.techLevel.toFixed(1)})`,
                        gdp: moonStationReport.economy.gdpFormatted,
                        stability: `${moonStationReport.population.stabilityPct}%`,
                        empireName: claimInfo.empire.name,
                        designation: claimInfo.designation,
                      },
                    })
                : undefined
            }
            onHoverEnd={() => onHoverBody(null)}
            onClick={() => onSelectEntity(moonStationEnt)}
            onDoubleClick={() => onTrackEntity(moonStationEnt)}
          />
        )}
      </group>
    </>
  );
};

const PlanetNode: React.FC<{
  spec: System3DPlanetSpec;
  zone: RealisticPlanetaryZone | undefined;
  stars: RealisticStarNode[];
  showOrbits: boolean;
  isSelected: boolean;
  isTracked: boolean;
  trackedTarget: SelectedMapEntity | null;
  simTimeRef: React.MutableRefObject<number>;
  isPlaying: boolean;
  registerBodyRef: (key: string, group: THREE.Group | null) => void;
  hostStarPosRef: React.MutableRefObject<THREE.Vector3>;
  hostStarColorHex: string;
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
  registerBodyRef,
  hostStarPosRef,
  hostStarColorHex,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
  claimInfo = null,
  getMoonClaimInfo,
}) => {
  const groupRef = useRef<THREE.Group | null>(null);
  const spinRef = useRef<THREE.Mesh | null>(null);
  const tmpWorld = useRef(new THREE.Vector3());
  const tmpLight = useRef(new THREE.Vector3());

  const orbitGeo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(spec.orbitPositions, 3));
    return g;
  }, [spec.orbitPositions]);

  const planetHandle = useMemo(
    () =>
      createPlanetNodeMaterial({
        baseColorHex: spec.baseColorHex,
        secondColorHex: spec.secondColorHex,
        oceanColorHex: spec.oceanColorHex,
        iceCapColorHex: spec.iceCapColorHex,
        cloudColorHex: spec.cloudColorHex,
        cloudOpacity: spec.cloudOpacity,
        atmoColorHex: spec.atmosphereColorHex,
        atmoOpacity: spec.atmosphereOpacity,
        lightColorHex: hostStarColorHex,
        oceanCoverage: spec.oceanCoverage,
        isIcyWorld: spec.isIcyWorld,
        isIceGiant: spec.isIceGiant,
        isSupercritical: spec.isSupercritical,
        gasFrac: spec.gasFrac,
        iceFrac: spec.iceFrac,
        hasOcean: spec.hasOcean,
        hasLava: spec.hasLava,
        hasClouds: spec.hasClouds,
        seed: spec.seed,
        effectiveTiltDeg: foldEffectiveObliquityDeg(spec.planet.axialTiltDeg),
      }),
    [spec, hostStarColorHex]
  );
  const planetMat = planetHandle.material;

  useEffect(() => {
    if (claimInfo) {
      const cfg = getColonyCityLightConfig(claimInfo.designation, claimInfo.empire.color);
      planetHandle.uniforms.uColonyIntensity.value = cfg.intensity;
      planetHandle.uniforms.uCityColor.value.setRGB(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]);
    } else {
      planetHandle.uniforms.uColonyIntensity.value = 0.0;
    }
  }, [planetHandle, claimInfo?.designation, claimInfo?.empire.color]);

  const atmoHandle = useMemo(
    () =>
      spec.atmosphereOpacity > 0.01
        ? createAtmoNodeMaterial(spec.atmosphereColorHex, spec.atmosphereOpacity, hostStarColorHex)
        : null,
    [spec.atmosphereColorHex, spec.atmosphereOpacity, hostStarColorHex]
  );
  const atmoMat = atmoHandle?.mat ?? null;

  const ringMat = useMemo(
    () =>
      spec.hasRings
        ? createRingNodeMaterial({
            colorHex: spec.ringColorHex,
            lightColorHex: hostStarColorHex,
            opacity: spec.ringOpacity,
            innerR: spec.ringInnerRadius,
            outerR: spec.ringOuterRadius,
          })
        : null,
    [spec.hasRings, spec.ringColorHex, spec.ringOpacity, spec.ringInnerRadius, spec.ringOuterRadius, hostStarColorHex]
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

  const planetStationReport = useMemo(() => {
    if (!claimInfo) return null;
    return generateColonyStatusReport({
      claimInfo,
      planet: spec.planet,
      moon: null,
      hostName: spec.label,
    });
  }, [claimInfo, spec.planet, spec.label]);

  const planetStationEnt: SelectedMapEntity = {
    kind: 'station',
    zoneIdx: spec.zoneIdx,
    bodyIdx: spec.bodyIdx,
  };

  useEffect(() => {
    registerBodyRef(`p:${spec.zoneIdx}:${spec.bodyIdx}`, groupRef.current);
    return () => {
      registerBodyRef(`p:${spec.zoneIdx}:${spec.bodyIdx}`, null);
      orbitGeo.dispose();
      planetMat.dispose();
      atmoMat?.dispose();
      ringMat?.dispose();
      moonOrbits.forEach((g) => g.dispose());
    };
  }, [registerBodyRef, spec.zoneIdx, spec.bodyIdx, orbitGeo, planetMat, atmoMat, ringMat, moonOrbits]);

  // Lazy zoom/track-triggered Surface View texture baking (360×180 preview -> 720×360 hi-res)
  const updateZoomTexture = useLazyBodyTexture({
    material: planetHandle,
    planet: spec.planet,
    moon: null,
    zone,
    stars,
    bumpScale: 2.4,
    isTracked,
  });

  useFrame((state, delta) => {
    const g = groupRef.current;
    if (!g) return;
    const t = simTimeRef.current;
    const [ox, oy, oz] = sampleOrbitPoint3D(
      spec.orbitRadiusScene,
      spec.ecc,
      spec.incDeg,
      spec.omegaNodeDeg,
      spec.argPeriDeg,
      spec.initialMeanAnomaly + t * spec.angularSpeedRadPerYr
    );
    g.position.set(ox, oy, oz);

    // Update star-direction light vector so day/night terminator tracks host star
    g.getWorldPosition(tmpWorld.current);
    updateZoomTexture(state.camera, state.size.height, tmpWorld.current, spec.visualRadius);
    tmpLight.current.subVectors(hostStarPosRef.current, tmpWorld.current).normalize();
    planetHandle.uniforms.uLightDir.value.copy(tmpLight.current);
    if (atmoHandle) {
      atmoHandle.uLightDir.value.copy(tmpLight.current);
    }

    if (spec.isTidallyLocked && spinRef.current) {
      // Substellar (lat=0, lon=0) sits on local +X of SphereGeometry; rotate to always face host star
      spinRef.current.rotation.y = Math.atan2(-tmpLight.current.z, tmpLight.current.x);
    } else if (isPlaying && spinRef.current) {
      spinRef.current.rotation.y += Math.min(delta, 0.05) * spec.rotationSpeedRadPerSec;
    }

    if (isPlaying) {
      planetHandle.uniforms.uTime.value += Math.min(delta, 0.05);
    }
  });

  const ent: SelectedMapEntity = { kind: 'planet', zoneIdx: spec.zoneIdx, bodyIdx: spec.bodyIdx };
  const badges: string[] = [];
  if (claimInfo) {
    badges.push(
      `${claimInfo.designation === 'Capital' ? '👑 Capital' : `🛰 ${claimInfo.designation}`} (${claimInfo.empire.name})`
    );
  }
  if (spec.habitableKind === 'water') badges.push('Habitable');
  else if (spec.habitableKind === 'ammonia') badges.push('Ammonia HZ');
  if (spec.hasRings) badges.push('Ringed');
  if (spec.moons.length > 0) badges.push(`${spec.moons.length} Moon${spec.moons.length > 1 ? 's' : ''}`);

  const hoverPayload: HoveredSystemBody = {
    kind: 'planet',
    name: spec.label,
    sublabel: spec.planet.planetClass || 'Planet',
    colorHex: spec.baseColorHex,
    distanceAU: spec.planet.a,
    periodDays: spec.planet.orbitalPeriodDays,
    tempK: spec.planet.surfaceTempK,
    massLabel: `${spec.planet.massEarth.toFixed(2)} M⊕`,
    radiusLabel: `${spec.planet.radiusEarth.toFixed(2)} R⊕`,
    badges,
  };

  return (
    <>
      {showOrbits && (
        <lineSegments geometry={orbitGeo}>
          <lineBasicMaterial
            color={
              isSelected
                ? '#22d3ee'
                : claimInfo
                ? claimInfo.empire.color
                : spec.habitableKind === 'water'
                ? '#34d399'
                : spec.habitableKind === 'ammonia'
                ? '#60a5fa'
                : '#64748b'
            }
            transparent
            opacity={isSelected ? 0.92 : claimInfo ? 0.58 : spec.isHabitable ? 0.45 : 0.28}
          />
        </lineSegments>
      )}
      <group ref={groupRef}>
        <group rotation={[0, 0, spec.axialTiltRad]}>
          <mesh
            ref={spinRef}
            geometry={UNIT_SPHERE_PLANET}
            scale={spec.visualRadius}
            material={planetMat}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHoverBody(hoverPayload);
            }}
            onPointerOut={() => onHoverBody(null)}
            onClick={(e) => {
              if (e.delta > 4) return;
              e.stopPropagation();
              onSelectEntity(ent);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onTrackEntity(ent);
            }}
          />
          {spec.visualRadius < 0.22 && (
            <mesh
              geometry={UNIT_SPHERE_PICK}
              scale={Math.min(
                spec.moons.length > 0 ? Math.min(0.24, spec.moons[0].orbitRadiusScene * 0.45) : 0.24,
                Math.max(spec.visualRadius * 1.15, spec.orbitRadiusScene * 0.028)
              )}
              onPointerOver={(e) => {
                e.stopPropagation();
                onHoverBody(hoverPayload);
              }}
              onPointerOut={() => onHoverBody(null)}
              onClick={(e) => {
                if (e.delta > 4) return;
                e.stopPropagation();
                onSelectEntity(ent);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onTrackEntity(ent);
              }}
            >
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          )}
          {atmoMat && (
            <mesh
              geometry={UNIT_SPHERE_STAR}
              scale={spec.visualRadius * 1.1}
              material={atmoMat}
              raycast={() => null}
            />
          )}
          {ringMat && (
            <mesh rotation={[Math.PI * 0.5, 0, 0]} material={ringMat}>
              <planeGeometry args={[spec.ringOuterRadius * 2, spec.ringOuterRadius * 2]} />
            </mesh>
          )}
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
            hostStarPosRef={hostStarPosRef}
            hostStarColorHex={hostStarColorHex}
            population={planetStationReport?.population.total}
            techTier={planetStationReport?.tech.tier}
            techLevel={planetStationReport?.tech.techLevel}
            registerStationRef={(g) =>
              registerBodyRef(`st:${spec.zoneIdx}:${spec.bodyIdx}`, g)
            }
            onHover={
              planetStationReport
                ? () =>
                    onHoverBody({
                      kind: 'station',
                      name: planetStationReport.stationName,
                      sublabel: `${planetStationReport.stationArchetype} • ${planetStationReport.hostName}`,
                      colorHex: claimInfo.empire.color,
                      stationStats: {
                        population: planetStationReport.population.totalFormatted,
                        techLabel: `Tier ${planetStationReport.tech.tierRoman} (${planetStationReport.tech.techLevel.toFixed(1)})`,
                        gdp: planetStationReport.economy.gdpFormatted,
                        stability: `${planetStationReport.population.stabilityPct}%`,
                        empireName: claimInfo.empire.name,
                        designation: claimInfo.designation,
                      },
                    })
                : undefined
            }
            onHoverEnd={() => onHoverBody(null)}
            onClick={() => onSelectEntity(planetStationEnt)}
            onDoubleClick={() => onTrackEntity(planetStationEnt)}
          />
        )}

        {spec.moons.map((m, mi) => (
          <MoonNode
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
            hostStarPosRef={hostStarPosRef}
            hostStarColorHex={hostStarColorHex}
            registerBodyRef={registerBodyRef}
            onHoverBody={onHoverBody}
            onSelectEntity={onSelectEntity}
            onTrackEntity={onTrackEntity}
            claimInfo={getMoonClaimInfo ? getMoonClaimInfo(m.moonIdx) : null}
          />
        ))}
      </group>
    </>
  );
};

const SplitOrbitNode: React.FC<{ split: System3DSplitKinematic }> = ({ split }) => {
  const geo1 = useMemo(() => {
    if (split.r1Scene <= 0.05) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(split.orbit1Positions, 3));
    return g;
  }, [split.r1Scene, split.orbit1Positions]);

  const geo2 = useMemo(() => {
    if (split.r2Scene <= 0.05 || Math.abs(split.r2Scene - split.r1Scene) <= 0.08) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(split.orbit2Positions, 3));
    return g;
  }, [split.r1Scene, split.r2Scene, split.orbit2Positions]);

  useEffect(() => {
    return () => {
      geo1?.dispose();
      geo2?.dispose();
    };
  }, [geo1, geo2]);

  const opacity = split.parentBaryKey ? 0.42 : 0.32;

  return (
    <>
      {geo1 && (
        <lineSegments geometry={geo1}>
          <lineBasicMaterial color="#f59e0b" transparent opacity={opacity} depthWrite={false} />
        </lineSegments>
      )}
      {geo2 && (
        <lineSegments geometry={geo2}>
          <lineBasicMaterial color="#f59e0b" transparent opacity={opacity} depthWrite={false} />
        </lineSegments>
      )}
    </>
  );
};

const ZoneOverlayRings: React.FC<{
  hzInner: number;
  hzOuter: number;
  ammoniaHzInner: number;
  ammoniaHzOuter: number;
  snowLine: number;
}> = ({ hzInner, hzOuter, ammoniaHzInner, ammoniaHzOuter, snowLine }) => {
  const hzGeo = useMemo(
    () => (hzOuter > hzInner ? new THREE.RingGeometry(hzInner, hzOuter, 128) : null),
    [hzInner, hzOuter]
  );
  const ammoniaHzGeo = useMemo(
    () =>
      ammoniaHzOuter > ammoniaHzInner && ammoniaHzInner > 0
        ? new THREE.RingGeometry(ammoniaHzInner, ammoniaHzOuter, 128)
        : null,
    [ammoniaHzInner, ammoniaHzOuter]
  );
  const snowGeo = useMemo(() => {
    if (snowLine <= 2) return null;
    const halfW = Math.max(0.14, Math.min(0.45, snowLine * 0.006));
    return new THREE.RingGeometry(Math.max(0.5, snowLine - halfW), snowLine + halfW, 128);
  }, [snowLine]);

  useEffect(() => {
    return () => {
      hzGeo?.dispose();
      ammoniaHzGeo?.dispose();
      snowGeo?.dispose();
    };
  }, [hzGeo, ammoniaHzGeo, snowGeo]);

  return (
    <>
      {hzGeo && (
        <mesh geometry={hzGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}>
          <meshBasicMaterial
            color="#10b981"
            transparent
            opacity={0.17}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {ammoniaHzGeo && (
        <mesh geometry={ammoniaHzGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.06, 0]}>
          <meshBasicMaterial
            color="#3b82f6"
            transparent
            opacity={0.16}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
      {snowGeo && (
        <mesh geometry={snowGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]}>
          <meshBasicMaterial
            color="#bae6fd"
            transparent
            opacity={0.22}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      )}
    </>
  );
};

const CameraController: React.FC<{
  blueprint: System3DBlueprint;
  defaultDistance: number;
  cameraPreset: System3DCameraPreset;
  presetNonce: number;
  trackedTarget: SelectedMapEntity | null;
  bodyRefsMap: React.MutableRefObject<Map<string, THREE.Object3D>>;
  onClearTrack?: () => void;
}> = ({
  blueprint,
  defaultDistance,
  cameraPreset,
  presetNonce,
  trackedTarget,
  bodyRefsMap,
  onClearTrack,
}) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();
  const targetCamPos = useRef<THREE.Vector3 | null>(null);
  const targetLookAt = useRef<THREE.Vector3 | null>(null);
  const lastTrackPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const tmpPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const tmpDelta = useRef<THREE.Vector3>(new THREE.Vector3());
  const tmpOffset = useRef<THREE.Vector3>(new THREE.Vector3());
  const trackInitialized = useRef<boolean>(false);
  const trackZoomTargetDist = useRef<number | null>(null);

  useOrbitKeyboardNav(controlsRef, {
    minSpeed: 0.015,
    maxSpeed: 240,
    yawSpeed: 1.35,
    onUserMove: () => {
      targetCamPos.current = null;
      targetLookAt.current = null;
      trackZoomTargetDist.current = null;
      if (trackedTarget && onClearTrack) onClearTrack();
    },
  });

  useEffect(() => {
    if (presetNonce === 0) return;
    const d = defaultDistance;
    const p: [number, number, number] =
      cameraPreset === 'top'
        ? [0, d * 1.15, 0.01]
        : cameraPreset === 'edge'
        ? [0, d * 0.08, d * 1.05]
        : [0, d * 0.56, d * 0.85];
    targetCamPos.current = new THREE.Vector3(p[0], p[1], p[2]);
    targetLookAt.current = new THREE.Vector3(0, 0, 0);
  }, [cameraPreset, presetNonce, defaultDistance]);

  useEffect(() => {
    trackInitialized.current = false;
    if (!trackedTarget) {
      trackZoomTargetDist.current = null;
      return;
    }
    let trackedRadius: number | null = null;
    if (trackedTarget.kind === 'star') {
      trackedRadius = blueprint.stars[trackedTarget.starIdx]?.visualRadius ?? null;
    } else if (trackedTarget.kind === 'planet') {
      const z = blueprint.zones.find((zn) => zn.zoneIdx === trackedTarget.zoneIdx);
      trackedRadius =
        z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx)?.visualRadius ?? null;
    } else if (trackedTarget.kind === 'moon') {
      const z = blueprint.zones.find((zn) => zn.zoneIdx === trackedTarget.zoneIdx);
      const p = z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx);
      trackedRadius =
        p?.moons.find((mn) => mn.moonIdx === trackedTarget.moonIdx)?.visualRadius ?? null;
    } else if (trackedTarget.kind === 'station') {
      const z = blueprint.zones.find((zn) => zn.zoneIdx === trackedTarget.zoneIdx);
      const p = z?.planets.find((pl) => pl.bodyIdx === trackedTarget.bodyIdx);
      if (trackedTarget.moonIdx !== undefined) {
        const mr = p?.moons.find((mn) => mn.moonIdx === trackedTarget.moonIdx)?.visualRadius ?? null;
        trackedRadius = mr !== null ? mr * 0.25 : null;
      } else {
        trackedRadius = p ? p.visualRadius * 0.25 : null;
      }
    }
    trackZoomTargetDist.current =
      trackedRadius !== null ? Math.max(0.005, trackedRadius * 6.0) : null;
  }, [trackedTarget, blueprint]);

  useFrame((_, delta) => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    const dt = Math.min(delta, 0.05);

    const camDist = camera.position.distanceTo(ctrl.target);
    const desiredNear = Math.max(0.00015, Math.min(0.5, camDist * 0.05));
    const desiredFar = Math.max(10000, camDist * 20, defaultDistance * 18, blueprint.maxExtentScene * 6.0);
    if (
      Math.abs(camera.near - desiredNear) / Math.max(1e-6, camera.near) > 0.15 ||
      Math.abs(camera.far - desiredFar) / Math.max(1e-6, camera.far) > 0.15
    ) {
      camera.near = desiredNear;
      camera.far = desiredFar;
      camera.updateProjectionMatrix();
    }

    if (targetCamPos.current && targetLookAt.current) {
      const k = 1 - Math.exp(-dt * 6.5);
      camera.position.lerp(targetCamPos.current, k);
      ctrl.target.lerp(targetLookAt.current, k);
      ctrl.update();
      if (camera.position.distanceTo(targetCamPos.current) < 0.6) {
        camera.position.copy(targetCamPos.current);
        ctrl.target.copy(targetLookAt.current);
        targetCamPos.current = null;
        targetLookAt.current = null;
        ctrl.update();
      }
      return;
    }

    if (trackedTarget) {
      const key =
        trackedTarget.kind === 'star'
          ? `s:${trackedTarget.starIdx}`
          : trackedTarget.kind === 'planet'
          ? `p:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}`
          : trackedTarget.kind === 'moon'
          ? `m:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}:${trackedTarget.moonIdx}`
          : trackedTarget.kind === 'station'
          ? trackedTarget.moonIdx !== undefined
            ? `stm:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}:${trackedTarget.moonIdx}`
            : `st:${trackedTarget.zoneIdx}:${trackedTarget.bodyIdx}`
          : '';
      const obj = bodyRefsMap.current.get(key);
      if (obj) {
        obj.getWorldPosition(tmpPos.current);
        if (!trackInitialized.current) {
          trackInitialized.current = true;
          lastTrackPos.current.copy(tmpPos.current);
        }
        tmpDelta.current.subVectors(tmpPos.current, lastTrackPos.current);
        camera.position.add(tmpDelta.current);
        if (trackZoomTargetDist.current !== null) {
          const curDist = camera.position.distanceTo(tmpPos.current);
          const goalDist = trackZoomTargetDist.current;
          if (curDist > goalDist * 1.4) {
            tmpOffset.current.subVectors(camera.position, tmpPos.current);
            if (tmpOffset.current.lengthSq() < 1e-6) {
              tmpOffset.current.set(0, 0.56, 0.85).normalize();
            } else {
              tmpOffset.current.normalize();
            }
            const nextDist = curDist + (goalDist - curDist) * (1 - Math.exp(-dt * 5.5));
            camera.position.copy(tmpPos.current).addScaledVector(tmpOffset.current, nextDist);
          } else {
            trackZoomTargetDist.current = null;
          }
        }
        ctrl.target.lerp(tmpPos.current, 1 - Math.exp(-dt * 8));
        lastTrackPos.current.copy(tmpPos.current);
        ctrl.update();
      }
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.07}
      minDistance={0.0006}
      maxDistance={Math.max(4500, defaultDistance * 4.5)}
      onStart={() => {
        targetCamPos.current = null;
        targetLookAt.current = null;
        trackZoomTargetDist.current = null;
      }}
    />
  );
};

const SystemSceneContent: React.FC<SystemScene3DProps> = ({
  systemResult,
  blueprint,
  scaleMode: _scaleMode,
  isPlaying,
  speedDaysPerSec,
  showOrbits,
  showBelts,
  showHZ,
  selectedEntity,
  trackedTarget,
  cameraPreset,
  presetNonce,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
  onClearTrack,
  getPlanetClaimInfo,
  onTimeDilationChange,
}) => {
  const simTimeRef = useRef<number>(0);
  const starGroupRefs = useRef<Record<string, THREE.Group | null>>({});
  const splitGroupRefs = useRef<Record<string, THREE.Group | null>>({});
  const zoneGroupRefs = useRef<(THREE.Group | null)[]>([]);
  const zoneHostPosRefs = useRef<THREE.Vector3[]>([]);
  const bodyRefsMap = useRef<Map<string, THREE.Object3D>>(new Map());
  const dilationFactorRef = useRef<number>(1);
  const tmpBhWorldPos = useRef<THREE.Vector3>(new THREE.Vector3());
  const lastReportedDilationRef = useRef<{ active: boolean; factor: number }>({
    active: false,
    factor: 1,
  });

  const blackHoleStars = useMemo(
    () => blueprint.stars.filter((s) => s.isBlackHole || s.isSMBH),
    [blueprint.stars]
  );

  const primaryAmbientColor = useMemo(() => {
    const baseHex =
      blueprint.zones[0]?.hostStarColorHex ||
      (blueprint.stars[0] && !blueprint.stars[0].isBlackHole ? blueprint.stars[0].colorHex : '#fff4e6');
    return new THREE.Color(baseHex).lerp(new THREE.Color('#ffffff'), 0.65);
  }, [blueprint]);

  useEffect(() => {
    dilationFactorRef.current = 1;
    lastReportedDilationRef.current = { active: false, factor: 1 };
    onTimeDilationChange?.(null);
  }, [blueprint, onTimeDilationChange]);

  const registerBodyRef = useMemo(
    () => (key: string, obj: THREE.Object3D | null) => {
      if (obj) bodyRefsMap.current.set(key, obj);
      else bodyRefsMap.current.delete(key);
    },
    []
  );

  // Deep-space background starfield
  const bgStarGeo = useMemo(() => {
    const count = 1500;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    let s = 0x517cc1b7;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const bgR = Math.max(4200, blueprint.maxExtentScene * 3.2);
      const r = bgR + rand() * bgR * 0.25;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = r * sq * Math.cos(th);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * sq * Math.sin(th);
      const b = 0.3 + rand() * 0.52;
      col[i * 3] = b * (0.85 + rand() * 0.15);
      col[i * 3 + 1] = b * 0.9;
      col[i * 3 + 2] = b * (0.9 + rand() * 0.1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, [blueprint.maxExtentScene]);
  useEffect(() => () => bgStarGeo.dispose(), [bgStarGeo]);

  // Animate star/barycenter positions directly on refs (zero React re-renders!)
  useFrame((state, delta) => {
    let bestDilation: BlackHoleTimeDilationState | null = null;
    if (blackHoleStars.length > 0) {
      for (let i = 0; i < blackHoleStars.length; i++) {
        const bh = blackHoleStars[i];
        const grp = starGroupRefs.current[bh.label];
        if (!grp) continue;
        grp.getWorldPosition(tmpBhWorldPos.current);
        const dist = state.camera.position.distanceTo(tmpBhWorldPos.current);
        const dState = computeBlackHoleTimeDilation(dist, bh.visualRadius, bh.isSMBH, bh.label);
        if (!bestDilation || dState.factor > bestDilation.factor) {
          bestDilation = dState;
        }
      }
    }

    const nextFactor = bestDilation ? bestDilation.factor : 1;
    dilationFactorRef.current = nextFactor;

    if (onTimeDilationChange) {
      const nextActive = Boolean(bestDilation?.active);
      const prev = lastReportedDilationRef.current;
      const relDiff = Math.abs(nextFactor - prev.factor) / Math.max(1, prev.factor);
      if (nextActive !== prev.active || (nextActive && relDiff > 0.04)) {
        lastReportedDilationRef.current = { active: nextActive, factor: nextFactor };
        onTimeDilationChange(nextActive ? bestDilation : null);
      }
    }

    if (isPlaying) {
      simTimeRef.current +=
        (Math.min(delta, 0.05) * speedDaysPerSec * dilationFactorRef.current) / DAYS_PER_YEAR;
    }
    const { starPos3D, zoneCenters3D, baryPos3D } = evaluateBlueprintCenters3D(
      blueprint,
      simTimeRef.current
    );
    for (const sp of blueprint.splitKinematics) {
      const spg = splitGroupRefs.current[sp.pair];
      if (!spg) continue;
      const pPos = sp.parentBaryKey ? baryPos3D[sp.parentBaryKey] || [0, 0, 0] : [0, 0, 0];
      spg.position.set(pPos[0], pPos[1], pPos[2]);
    }
    for (const [label, pos] of Object.entries(starPos3D)) {
      const sg = starGroupRefs.current[label];
      if (sg) sg.position.set(pos[0], pos[1], pos[2]);
    }
    for (let z = 0; z < zoneCenters3D.length; z++) {
      const zg = zoneGroupRefs.current[z];
      const pos = zoneCenters3D[z];
      if (zg) zg.position.set(pos[0], pos[1], pos[2]);
      if (!zoneHostPosRefs.current[z]) {
        zoneHostPosRefs.current[z] = new THREE.Vector3();
      }
      zoneHostPosRefs.current[z].set(pos[0], pos[1], pos[2]);
    }
  });

  return (
    <>
      <color attach="background" args={['#02040b']} />
      <ambientLight color={primaryAmbientColor} intensity={0.20} />

      <points geometry={bgStarGeo} renderOrder={-5}>
        <pointsMaterial size={1.25} vertexColors transparent opacity={0.7} sizeAttenuation={false} />
      </points>

      {systemResult.planetaryNebula && (
        <PlanetaryNebulaShell3D
          nebula={systemResult.planetaryNebula}
          maxExtentScene={blueprint.maxExtentScene}
          isPlaying={isPlaying}
        />
      )}

      {showOrbits &&
        blueprint.splitKinematics.map((sp) => (
          <group
            key={`split-orbit-${sp.pair}`}
            ref={(el) => {
              splitGroupRefs.current[sp.pair] = el;
            }}
          >
            <SplitOrbitNode split={sp} />
          </group>
        ))}

      {blueprint.stars.map((star) => (
        <group
          key={star.label}
          ref={(el) => {
            starGroupRefs.current[star.label] = el;
            registerBodyRef(`s:${star.starIdx}`, el);
          }}
        >
          <StarMesh
            spec={star}
            isPlaying={isPlaying}
            dilationFactorRef={dilationFactorRef}
            onHoverBody={onHoverBody}
            onSelectEntity={onSelectEntity}
            onTrackEntity={onTrackEntity}
          />
        </group>
      ))}

      {blueprint.zones.map((zone, zIdx) => {
        if (!zoneHostPosRefs.current[zIdx]) {
          zoneHostPosRefs.current[zIdx] = new THREE.Vector3();
        }
        const hostPosRef = { current: zoneHostPosRefs.current[zIdx] };
        return (
          <group
            key={zone.title}
            ref={(el) => {
              zoneGroupRefs.current[zIdx] = el;
            }}
          >
            {showHZ && (
              <ZoneOverlayRings
                hzInner={zone.hzInnerScene}
                hzOuter={zone.hzOuterScene}
                ammoniaHzInner={zone.ammoniaHzInnerScene}
                ammoniaHzOuter={zone.ammoniaHzOuterScene}
                snowLine={zone.snowLineScene}
              />
            )}

            {showBelts &&
              zone.belts.map((belt) => (
                <BeltCloud
                  key={`${zIdx}-belt-${belt.bodyIdx}`}
                  belt={belt}
                  simTimeRef={simTimeRef}
                />
              ))}

            {zone.planets.map((p) => (
              <PlanetNode
                key={`${zIdx}-p-${p.bodyIdx}`}
                spec={p}
                zone={systemResult.zones?.[zIdx]}
                stars={systemResult.hierarchy?.stars || []}
                showOrbits={showOrbits}
                isSelected={entityMatches(selectedEntity, {
                  kind: 'planet',
                  zoneIdx: p.zoneIdx,
                  bodyIdx: p.bodyIdx,
                })}
                isTracked={entityMatches(trackedTarget, {
                  kind: 'planet',
                  zoneIdx: p.zoneIdx,
                  bodyIdx: p.bodyIdx,
                })}
                trackedTarget={trackedTarget}
                simTimeRef={simTimeRef}
                isPlaying={isPlaying}
                registerBodyRef={registerBodyRef}
                hostStarPosRef={hostPosRef}
                hostStarColorHex={zone.hostStarColorHex}
                onHoverBody={onHoverBody}
                onSelectEntity={onSelectEntity}
                onTrackEntity={onTrackEntity}
                claimInfo={getPlanetClaimInfo ? getPlanetClaimInfo(p.planet, p.zoneIdx, p.bodyIdx) : null}
                getMoonClaimInfo={
                  getPlanetClaimInfo
                    ? (moonIdx: number) => getPlanetClaimInfo(p.planet, p.zoneIdx, p.bodyIdx, moonIdx)
                    : undefined
                }
              />
            ))}
          </group>
        );
      })}

      <CameraController
        blueprint={blueprint}
        defaultDistance={blueprint.defaultCameraDistance}
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        trackedTarget={trackedTarget}
        bodyRefsMap={bodyRefsMap}
        onClearTrack={onClearTrack}
      />
    </>
  );
};

export const SystemScene3D: React.FC<SystemScene3DProps> = (props) => {
  const d = props.blueprint.defaultCameraDistance;
  return (
    <Canvas
      className="w-full h-full absolute inset-0"
      camera={{
        position: [0, d * 0.56, d * 0.85],
        fov: 46,
        near: 0.0015,
        far: Math.max(10000, d * 16, props.blueprint.maxExtentScene * 6.0),
      }}
      dpr={[1, 2]}
      gl={createWebGPURenderer()}
    >
      <SystemSceneContent {...props} />
    </Canvas>
  );
};
