/**
 * WebGPU TSL planet orbital node renderer for SystemScene3D.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createTSLOrreryPlanetMaterial,
  createTSLPlanetAtmosphereMaterial,
  createTSLPlanetRingMaterial,
} from '../../../core/rendering/webgpu';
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
  type HoveredSystemBody,
  UNIT_SPHERE_PICK,
  UNIT_SPHERE_PLANET,
  UNIT_SPHERE_STAR,
  entityMatches,
  useLazyBodyTexture,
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
  registerBodyRef: (key: string, group: THREE.Group | null) => void;
  hostStarPosRef: React.MutableRefObject<THREE.Vector3>;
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
      }),
    [spec]
  );

  useEffect(() => {
    if (claimInfo) {
      const cfg = getColonyCityLightConfig(claimInfo.designation, claimInfo.empire.color);
      planetHandle.uniforms.colonyIntensity.value = cfg.intensity;
      planetHandle.uniforms.cityColor.value.setRGB(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]);
    } else {
      planetHandle.uniforms.colonyIntensity.value = 0.0;
    }
  }, [planetHandle, claimInfo?.designation, claimInfo?.empire.color]);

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
    registerBodyRef(`p:${spec.zoneIdx}:${spec.bodyIdx}`, groupRef.current);
    return () => {
      registerBodyRef(`p:${spec.zoneIdx}:${spec.bodyIdx}`, null);
      orbitGeo.dispose();
      planetHandle.dispose();
      atmoHandle?.dispose();
      ringHandle?.dispose();
      moonOrbits.forEach((g) => g.dispose());
    };
  }, [
    registerBodyRef,
    spec.zoneIdx,
    spec.bodyIdx,
    orbitGeo,
    planetHandle,
    atmoHandle,
    ringHandle,
    moonOrbits,
  ]);

  const updateZoomTexture = useLazyBodyTexture({
    handle: planetHandle,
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

    g.getWorldPosition(tmpWorld.current);
    updateZoomTexture(state.camera, state.size.height, tmpWorld.current, spec.visualRadius);
    tmpLight.current.subVectors(hostStarPosRef.current, tmpWorld.current).normalize();
    planetHandle.uniforms.lightDir.value.copy(tmpLight.current);
    if (atmoHandle) {
      atmoHandle.uniforms.lightDir.value.copy(tmpLight.current);
    }

    if (spec.isTidallyLocked && spinRef.current) {
      spinRef.current.rotation.y = Math.atan2(-tmpLight.current.z, tmpLight.current.x);
    } else if (isPlaying && spinRef.current) {
      spinRef.current.rotation.y += Math.min(delta, 0.05) * spec.rotationSpeedRadPerSec;
    }

    if (isPlaying) {
      planetHandle.uniforms.time.value += Math.min(delta, 0.05);
    }
  });

  const ent: SelectedMapEntity = { kind: 'planet', zoneIdx: spec.zoneIdx, bodyIdx: spec.bodyIdx };
  const badges: string[] = [];
  if (claimInfo) {
    badges.push(`${claimInfo.designation} (${claimInfo.empire.name})`);
  }
  if (spec.habitableKind === 'water') badges.push('Habitable');
  else if (spec.habitableKind === 'ammonia') badges.push('Ammonia HZ');
  if (spec.hasRings) badges.push('Ringed');
  if (spec.moons.length > 0)
    badges.push(`${spec.moons.length} Moon${spec.moons.length > 1 ? 's' : ''}`);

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

  const planetId = `p:${spec.zoneIdx}:${spec.bodyIdx}`;
  const planetPicking = useSpatialPicking<SelectedMapEntity>({
    getId: () => planetId,
    enableEnterKey: false,
    onHover: (hit) => onHoverBody(hit ? hoverPayload : null),
    onSelect: (hit) => onSelectEntity(hit),
    onEnter: (hit) => onTrackEntity(hit),
  });

  return (
    <>
      {showOrbits && (
        <lineSegments geometry={orbitGeo} raycast={NOOP_RAYCAST}>
          <lineBasicMaterial
            color={
              isSelected
                ? '#e3a849'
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
            material={planetHandle.material}
            onPointerOver={(e) => {
              e.stopPropagation();
              planetPicking.reportHover(ent);
            }}
            onPointerOut={() => planetPicking.clearHover()}
            onPointerDown={(e) => {
              e.stopPropagation();
              planetPicking.handlePointerDown(e, ent);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              planetPicking.handlePointerUp(e, ent);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              planetPicking.handleDoubleClick(e, ent);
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
                planetPicking.reportHover(ent);
              }}
              onPointerOut={() => planetPicking.clearHover()}
              onPointerDown={(e) => {
                e.stopPropagation();
                planetPicking.handlePointerDown(e, ent);
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                planetPicking.handlePointerUp(e, ent);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                planetPicking.handleDoubleClick(e, ent);
              }}
            >
              <meshBasicMaterial transparent opacity={0} depthWrite={false} />
            </mesh>
          )}
          {atmoHandle && (
            <mesh
              geometry={UNIT_SPHERE_STAR}
              scale={spec.visualRadius * 1.1}
              material={atmoHandle.material}
              raycast={NOOP_RAYCAST}
            />
          )}
          {ringHandle && (
            <mesh
              rotation={[Math.PI * 0.5, 0, 0]}
              material={ringHandle.material}
              raycast={NOOP_RAYCAST}
            >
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
            population={planetStationReport?.population.total}
            techTier={planetStationReport?.tech.tier}
            techLevel={planetStationReport?.tech.techLevel}
            registerStationRef={(g) => registerBodyRef(`st:${spec.zoneIdx}:${spec.bodyIdx}`, g)}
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
            hostStarPosRef={hostStarPosRef}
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
