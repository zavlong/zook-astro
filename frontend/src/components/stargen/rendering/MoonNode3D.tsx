/**
 * WebGPU TSL moon orbital node renderer for SystemScene3D.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createTSLOrreryPlanetMaterial,
  createTSLPlanetAtmosphereMaterial,
} from '../../../core/rendering/webgpu';
import type { RealisticPlanetBody, RealisticPlanetaryZone } from '../../../core/data/starSystemData';
import type { RealisticStarNode } from '../../../types/astrophysics';
import { type System3DMoonSpec, sampleOrbitPoint3D } from '../generation/system3DLayoutGen';
import { DUMMY_ALBEDO_TEXTURE, DUMMY_DATA_TEXTURE } from './orreryPlanetTextures';
import type { SelectedMapEntity } from '../types';
import { OrbitalStation3D, type PlanetClaimInfo } from './OrbitalStation3D';
import { getColonyCityLightConfig } from './cityLightsTextureGen';
import { foldEffectiveObliquityDeg } from '../surface/generation/obliquityClimate';
import { useColonyStatusReport } from '../../../core/api/useColonyStatusReport';
import {
  type HoveredSystemBody,
  UNIT_SPHERE_MED,
  UNIT_SPHERE_PICK,
  UNIT_SPHERE_SMALL,
  useLazyBodyTexture,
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
  hostStarPosRef: React.MutableRefObject<THREE.Vector3>;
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
      createTSLOrreryPlanetMaterial({
        albedoMap: DUMMY_ALBEDO_TEXTURE,
        dataMap: DUMMY_DATA_TEXTURE,
        texelStep: new THREE.Vector2(1 / 360, 1 / 180),
        hasTexture: false,
        bumpScale: 0,
        atmoColorHex: m.atmosphereColorHex,
        atmoOpacity: m.atmosphereOpacity,
        baseColorHex: m.baseColorHex,
        secondColorHex: m.secondColorHex,
        oceanColorHex: m.oceanColorHex,
        iceCapColorHex: m.iceCapColorHex,
        cloudColorHex: m.cloudColorHex,
        cloudOpacity: m.cloudOpacity,
        oceanCoverage: m.oceanCoverage,
        isIcy: m.isIcyWorld,
        isIceGiant: false,
        isSupercritical: false,
        gasFrac: 0,
        iceFrac: m.moon.iceFrac || 0,
        hasOcean: m.hasOcean,
        hasLava: m.hasLava,
        hasClouds: m.hasClouds,
        seed: m.seed,
        colonyIntensity: 0,
        cityColorHex: '#ffbe5c',
        effectiveTiltDeg: foldEffectiveObliquityDeg(m.moon.axialTiltDeg),
        lightDir: new THREE.Vector3(1, 0.2, 0),
      }),
    [m]
  );

  useEffect(() => {
    if (claimInfo) {
      const cfg = getColonyCityLightConfig(claimInfo.designation, claimInfo.empire.color);
      moonHandle.uniforms.colonyIntensity.value = cfg.intensity;
      moonHandle.uniforms.cityColor.value.setRGB(cfg.rgb[0], cfg.rgb[1], cfg.rgb[2]);
    } else {
      moonHandle.uniforms.colonyIntensity.value = 0.0;
    }
  }, [moonHandle, claimInfo?.designation, claimInfo?.empire.color]);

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
      moonHandle.dispose();
      moonAtmoHandle?.dispose();
    };
  }, [registerBodyRef, m.zoneIdx, m.bodyIdx, m.moonIdx, moonHandle, moonAtmoHandle]);

  const updateZoomTexture = useLazyBodyTexture({
    handle: moonHandle,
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
    moonHandle.uniforms.lightDir.value.copy(tmpLight.current);
    if (moonAtmoHandle) {
      moonAtmoHandle.uniforms.lightDir.value.copy(tmpLight.current);
    }
    if (spinRef.current) {
      spinRef.current.rotation.y = Math.atan2(mz, -mx);
    }
    if (isPlaying) {
      moonHandle.uniforms.time.value += Math.min(delta, 0.05);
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
          material={moonHandle.material}
          onPointerOver={(e) => {
            e.stopPropagation();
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
        {moonAtmoHandle && (
          <mesh
            geometry={UNIT_SPHERE_SMALL}
            scale={m.visualRadius * 1.1}
            material={moonAtmoHandle.material}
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
