import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import type { GalaxyGridData, GalaxySectorHex } from '../../../core/data/galaxyData';
import {
  GALAXY_3D_HEX_RADIUS,
  type Galaxy3DPointCloudData,
  buildHexRingPositions,
  sectorToWorldXZ,
  worldXZToSectorCoord,
} from '../generation/galaxy3DPointCloudGen';
import {
  createInstancedStarfield,
  createTSLCloudBillboardGeometry,
  createTSLDustCloudMaterial,
  createTSLGasCloudMaterial,
  createTSLGlowSpriteMaterial,
} from '../../../core/rendering/webgpu';
import { useOrbitKeyboardNav } from '../../../core/rendering/useOrbitKeyboardNav';
import { TrackpadOrbitControls } from '../../../core/rendering/TrackpadOrbitControls';
import { NOOP_RAYCAST, useSpatialPicking } from '../../../core/rendering/useSpatialPicking';
import { GalaxyVolumetricDisk } from './GalaxyVolumetricDisk';

export type Galaxy3DCameraPreset = 'oblique' | 'top' | 'edge';

export const GALAXY_PRESET_POSITIONS: Record<Galaxy3DCameraPreset, [number, number, number]> = {
  oblique: [0, 125, 165],
  top: [0, 225, 0.01],
  edge: [0, 18, 215],
};

export interface GalaxyScene3DProps {
  galaxyData: GalaxyGridData;
  pointCloud: Galaxy3DPointCloudData;
  sectorByCoordMap: Map<string, GalaxySectorHex>;
  selectedSector: GalaxySectorHex | null;
  hoveredSector: GalaxySectorHex | null;
  cachedSectorCoords?: Set<string>;
  showHexBoundaries: boolean;
  showGasAndDust?: boolean;
  sectorOpacity: number;
  glowOpacity: number;
  autoRotate: boolean;
  cameraPreset: Galaxy3DCameraPreset;
  presetNonce: number;
  onHoverSector: (sector: GalaxySectorHex | null) => void;
  onSelectSector: (sector: GalaxySectorHex) => void;
  onEnterSector: (sector: GalaxySectorHex) => void;
}

const CameraPresetController: React.FC<{
  cameraPreset: Galaxy3DCameraPreset;
  presetNonce: number;
  autoRotate: boolean;
}> = ({ cameraPreset, presetNonce, autoRotate }) => {
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const { camera } = useThree();
  const targetCamPos = useRef<THREE.Vector3 | null>(null);
  const targetLookAt = useRef<THREE.Vector3>(new THREE.Vector3(0, 0, 0));

  useOrbitKeyboardNav(controlsRef, {
    onUserMove: () => {
      targetCamPos.current = null;
    },
  });

  useEffect(() => {
    if (presetNonce === 0) return;
    const p = GALAXY_PRESET_POSITIONS[cameraPreset];
    targetCamPos.current = new THREE.Vector3(p[0], p[1], p[2]);
  }, [cameraPreset, presetNonce]);

  useFrame((_, delta) => {
    const ctrl = controlsRef.current;
    if (!ctrl || !targetCamPos.current) return;
    const k = 1 - Math.exp(-delta * 6.5);
    camera.position.lerp(targetCamPos.current, k);
    ctrl.target.lerp(targetLookAt.current, k);
    ctrl.update();
    if (camera.position.distanceTo(targetCamPos.current) < 0.8) {
      camera.position.copy(targetCamPos.current);
      ctrl.target.copy(targetLookAt.current);
      targetCamPos.current = null;
      ctrl.update();
    }
  });

  return (
    <TrackpadOrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.07}
      autoRotate={autoRotate}
      autoRotateSpeed={0.38}
      minDistance={24}
      maxDistance={420}
      onStart={() => { targetCamPos.current = null; }}
      onInteract={() => { targetCamPos.current = null; }}
    />
  );
};

const SectorReticle: React.FC<{
  sector: GalaxySectorHex;
  columns: number;
  rows: number;
  color: string;
  y: number;
  showBeacon?: boolean;
}> = ({ sector, columns, rows, color, y, showBeacon = false }) => {
  const { center, geo } = useMemo(() => {
    const c = sectorToWorldXZ(sector.col, sector.row, columns, rows);
    const pos = buildHexRingPositions(c.x, c.z, GALAXY_3D_HEX_RADIUS * 1.04, y);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return { center: c, geo: g };
  }, [sector.col, sector.row, columns, rows, y]);

  const beaconGlow = useMemo(
    () =>
      showBeacon
        ? createTSLGlowSpriteMaterial({
            colorHex: color,
            opacity: 0.45,
            falloffPower: 2.2,
            coreBoost: 0.5,
          })
        : null,
    [showBeacon, color]
  );

  useEffect(() => () => geo.dispose(), [geo]);
  useEffect(() => () => beaconGlow?.dispose(), [beaconGlow]);

  return (
    <group>
      <lineSegments geometry={geo} raycast={NOOP_RAYCAST}>
        <lineBasicMaterial color={color} transparent opacity={0.95} />
      </lineSegments>
      {showBeacon && (
        <>
          <mesh position={[center.x, 12, center.z]} raycast={NOOP_RAYCAST}>
            <cylinderGeometry args={[0.14, 0.35, 24, 12, 1, true]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={0.22}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              side={THREE.DoubleSide}
            />
          </mesh>
          {beaconGlow && (
            <sprite
              position={[center.x, 1.5, center.z]}
              material={beaconGlow.material}
              scale={[8, 8, 1]}
              raycast={NOOP_RAYCAST}
            />
          )}
        </>
      )}
    </group>
  );
};

export const GalaxySceneContent: React.FC<GalaxyScene3DProps> = ({
  galaxyData,
  pointCloud,
  sectorByCoordMap,
  selectedSector,
  hoveredSector,
  cachedSectorCoords,
  showHexBoundaries,
  showGasAndDust = true,
  sectorOpacity,
  glowOpacity,
  autoRotate,
  cameraPreset,
  presetNonce,
  onHoverSector,
  onSelectSector,
  onEnterSector,
}) => {
  const { gl } = useThree();
  const pixelRatio = Math.min(2, gl.getPixelRatio() || 1);
  const [volDiskReady, setVolDiskReady] = useState(false);

  // Cloud billboard & hex line geometries
  const geometries = useMemo(() => {
    const gasGeo = createTSLCloudBillboardGeometry(pointCloud.gasPositions, pointCloud.gasColors, pointCloud.gasSizes, pointCloud.gasSeeds, pointCloud.gasCount);
    const dustGeo = createTSLCloudBillboardGeometry(pointCloud.dustPositions, pointCloud.dustColors, pointCloud.dustSizes, pointCloud.dustSeeds, pointCloud.dustCount);
    const hexGeo = new THREE.BufferGeometry();
    hexGeo.setAttribute('position', new THREE.BufferAttribute(pointCloud.hexLinePositions, 3));
    return { gasGeo, dustGeo, hexGeo };
  }, [pointCloud]);

  useEffect(() => {
    return () => {
      geometries.gasGeo.dispose();
      geometries.dustGeo.dispose();
      geometries.hexGeo.dispose();
    };
  }, [geometries]);

  // Distant background starfield (WebGPU instanced billboard sprites)
  const bgStarfield = useMemo(() => {
    const count = 1600;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    let s = 0x517cc1b7;
    const rand = () => {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      return s / 4294967296;
    };
    for (let i = 0; i < count; i++) {
      const u = rand() * 2 - 1;
      const th = rand() * Math.PI * 2;
      const r = 820 + rand() * 140;
      const sq = Math.sqrt(Math.max(0, 1 - u * u));
      pos[i * 3] = r * sq * Math.cos(th);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * sq * Math.sin(th);
      const b = 0.35 + rand() * 0.5;
      col[i * 3] = b * (0.85 + rand() * 0.15);
      col[i * 3 + 1] = b * 0.9;
      col[i * 3 + 2] = b * (0.9 + rand() * 0.1);
      sizes[i] = 1.6 + rand() * 1.4;
    }
    return createInstancedStarfield({
      positions: pos, colors: col, sizes, count, style: 'soft-glow', opacity: 0.72,
      distanceScale: 240, minDistance: 50, minPixelSize: 1.2, maxPixelSize: 3.6, pixelRatio,
    });
  }, [pixelRatio]);

  useEffect(() => () => bgStarfield.dispose(), [bgStarfield]);

  // WebGPU instanced starfields (stars, disk glow, H-II nebula knots, hero giants)
  const starfields = useMemo(() => {
    const stars = createInstancedStarfield({
      positions: pointCloud.starPositions, colors: pointCloud.starColors, sizes: pointCloud.starSizes,
      count: pointCloud.starCount, style: 'soft-glow', distanceScale: 340, minDistance: 12,
      minPixelSize: 1.4, maxPixelSize: 28, pixelRatio,
    });
    const glows = createInstancedStarfield({
      positions: pointCloud.glowPositions, colors: pointCloud.glowColors, sizes: pointCloud.glowSizes,
      count: pointCloud.glowCount, style: 'galaxy-glow', distanceScale: 340, minDistance: 20,
      minPixelSize: 4, maxPixelSize: 110, pixelRatio,
    });
    const nebulae = createInstancedStarfield({
      positions: pointCloud.nebulaPositions, colors: pointCloud.nebulaColors, sizes: pointCloud.nebulaSizes,
      count: pointCloud.nebulaCount, style: 'nebula-wisp', distanceScale: 340, minDistance: 20,
      minPixelSize: 5, maxPixelSize: 92, pixelRatio,
    });
    const giants = createInstancedStarfield({
      positions: pointCloud.giantPositions, colors: pointCloud.giantColors, sizes: pointCloud.giantSizes,
      count: pointCloud.giantCount, style: 'diffraction-giant', distanceScale: 340, minDistance: 12,
      minPixelSize: 1.4, maxPixelSize: 28, pixelRatio,
    });
    return { stars, glows, nebulae, giants };
  }, [pointCloud, pixelRatio]);

  useEffect(() => {
    return () => {
      starfields.stars.dispose();
      starfields.glows.dispose();
      starfields.nebulae.dispose();
      starfields.giants.dispose();
    };
  }, [starfields]);

  const cloudMats = useMemo(() => {
    const gasMat = createTSLGasCloudMaterial(0.05);
    const dustMat = createTSLDustCloudMaterial(0.09);
    return { gasMat, dustMat };
  }, []);

  useEffect(() => {
    return () => {
      cloudMats.gasMat.dispose();
      cloudMats.dustMat.dispose();
    };
  }, [cloudMats]);

  useEffect(() => {
    starfields.stars.uniforms.opacity.value = Math.max(0.15, Math.min(1.0, sectorOpacity));
    starfields.giants.uniforms.opacity.value = Math.max(0.25, Math.min(1.0, sectorOpacity));
    starfields.glows.uniforms.opacity.value = volDiskReady
      ? Math.max(0, Math.min(0.14, glowOpacity * 0.10))
      : Math.max(0, Math.min(0.42, glowOpacity * 0.36));
    starfields.nebulae.uniforms.opacity.value =
      glowOpacity <= 0.01 ? 0 : volDiskReady
        ? Math.max(0.06, Math.min(0.22, glowOpacity * 0.18))
        : Math.max(0.18, Math.min(0.55, glowOpacity * 0.62));
    cloudMats.gasMat.setOpacity(Math.max(0, Math.min(0.22, glowOpacity * 0.14)));
    cloudMats.dustMat.setOpacity(Math.max(0.04, Math.min(0.28, glowOpacity * 0.24)));
  }, [starfields, cloudMats, sectorOpacity, glowOpacity, volDiskReady]);

  const { columns, rows } = galaxyData.config;

  // Green filled hex tiles + crisp emerald outlines for explored (cached) sectors
  const exploredGeo = useMemo(() => {
    if (!cachedSectorCoords || cachedSectorCoords.size === 0) {
      return { fillGeo: null, ringGeo: null, count: 0 };
    }
    const matched = galaxyData.sectors.filter((s) => cachedSectorCoords.has(s.coord));
    if (matched.length === 0) {
      return { fillGeo: null, ringGeo: null, count: 0 };
    }
    const fillVerts = new Float32Array(matched.length * 6 * 3 * 3);
    const ringVerts = new Float32Array(matched.length * 12 * 3);
    const fillR = GALAXY_3D_HEX_RADIUS * 0.96;
    const ringR = GALAXY_3D_HEX_RADIUS * 1.0;
    let fPtr = 0;
    let rPtr = 0;
    for (let sIdx = 0; sIdx < matched.length; sIdx++) {
      const s = matched[sIdx];
      const c = sectorToWorldXZ(s.col, s.row, columns, rows);
      for (let i = 0; i < 6; i++) {
        const a0 = ((60 * i - 30) * Math.PI) / 180;
        const a1 = ((60 * (i + 1) - 30) * Math.PI) / 180;
        fillVerts[fPtr++] = c.x;
        fillVerts[fPtr++] = 0.08;
        fillVerts[fPtr++] = c.z;
        fillVerts[fPtr++] = c.x + fillR * Math.cos(a0);
        fillVerts[fPtr++] = 0.08;
        fillVerts[fPtr++] = c.z + fillR * Math.sin(a0);
        fillVerts[fPtr++] = c.x + fillR * Math.cos(a1);
        fillVerts[fPtr++] = 0.08;
        fillVerts[fPtr++] = c.z + fillR * Math.sin(a1);
      }
      const ring = buildHexRingPositions(c.x, c.z, ringR, 0.14);
      ringVerts.set(ring, rPtr);
      rPtr += ring.length;
    }
    const fillGeo = new THREE.BufferGeometry();
    fillGeo.setAttribute('position', new THREE.BufferAttribute(fillVerts, 3));
    const ringGeo = new THREE.BufferGeometry();
    ringGeo.setAttribute('position', new THREE.BufferAttribute(ringVerts, 3));
    return { fillGeo, ringGeo, count: matched.length };
  }, [cachedSectorCoords, galaxyData.sectors, columns, rows]);

  useEffect(() => {
    return () => {
      exploredGeo.fillGeo?.dispose();
      exploredGeo.ringGeo?.dispose();
    };
  }, [exploredGeo]);

  const pickSector = (e: ThreeEvent<PointerEvent | MouseEvent>): GalaxySectorHex | null => {
    const coord = worldXZToSectorCoord(e.point.x, e.point.z, columns, rows);
    return coord ? sectorByCoordMap.get(coord) ?? null : null;
  };

  useEffect(() => {
    return () => {
      gl.domElement.style.cursor = '';
    };
  }, [gl]);

  const picking = useSpatialPicking<GalaxySectorHex>({
    getId: (s) => s.coord,
    focusedItem: selectedSector,
    enableEnterKey: true,
    onHover: (sector) => {
      onHoverSector(sector);
      gl.domElement.style.cursor = sector ? 'pointer' : '';
    },
    onSelect: (sector) => onSelectSector(sector),
    onEnter: (sector) => onEnterSector(sector),
  });

  const planeSpan = pointCloud.worldRadius * 2.4;

  return (
    <>
      <color attach="background" args={['#08090b']} />
      <primitive object={bgStarfield.sprite} renderOrder={0} raycast={NOOP_RAYCAST} />
      <GalaxyVolumetricDisk
        config={galaxyData.config}
        worldRadius={pointCloud.worldRadius}
        showGasAndDust={showGasAndDust}
        glowOpacity={glowOpacity}
        onReadyChange={setVolDiskReady}
      />
      {pointCloud.glowCount > 0 && glowOpacity > 0.01 && (
        <primitive object={starfields.glows.sprite} renderOrder={1} raycast={NOOP_RAYCAST} />
      )}
      {pointCloud.nebulaCount > 0 && glowOpacity > 0.01 && (
        <primitive object={starfields.nebulae.sprite} renderOrder={2} raycast={NOOP_RAYCAST} />
      )}
      {!volDiskReady && showGasAndDust && pointCloud.gasCount > 0 && glowOpacity > 0.01 && (
        <mesh
          geometry={geometries.gasGeo}
          material={cloudMats.gasMat.material}
          renderOrder={2}
          frustumCulled={false}
          raycast={NOOP_RAYCAST}
        />
      )}
      {pointCloud.starCount > 0 && (
        <primitive object={starfields.stars.sprite} renderOrder={3} raycast={NOOP_RAYCAST} />
      )}
      {pointCloud.giantCount > 0 && (
        <primitive object={starfields.giants.sprite} renderOrder={4} raycast={NOOP_RAYCAST} />
      )}
      {!volDiskReady && showGasAndDust && pointCloud.dustCount > 0 && glowOpacity > 0.01 && (
        <mesh
          geometry={geometries.dustGeo}
          material={cloudMats.dustMat.material}
          renderOrder={5}
          frustumCulled={false}
          raycast={NOOP_RAYCAST}
        />
      )}
      {showHexBoundaries && (
        <lineSegments geometry={geometries.hexGeo} renderOrder={6} raycast={NOOP_RAYCAST}>
          <lineBasicMaterial color="#8db7dc" transparent opacity={0.22} />
        </lineSegments>
      )}
      {exploredGeo.count > 0 && exploredGeo.fillGeo && exploredGeo.ringGeo && (
        <>
          <mesh geometry={exploredGeo.fillGeo} renderOrder={8} raycast={NOOP_RAYCAST}>
            <meshBasicMaterial
              color="#22c55e"
              transparent
              opacity={0.34}
              depthWrite={false}
              depthTest={false}
              side={THREE.DoubleSide}
            />
          </mesh>
          <lineSegments geometry={exploredGeo.ringGeo} renderOrder={9} raycast={NOOP_RAYCAST}>
            <lineBasicMaterial color="#4ade80" transparent opacity={0.96} depthTest={false} />
          </lineSegments>
        </>
      )}
      {selectedSector && (
        <SectorReticle
          sector={selectedSector}
          columns={columns}
          rows={rows}
          color="#e3a849"
          y={0.25}
          showBeacon
        />
      )}
      {hoveredSector && hoveredSector.coord !== selectedSector?.coord && (
        <SectorReticle
          sector={hoveredSector}
          columns={columns}
          rows={rows}
          color="#8db7dc"
          y={0.35}
        />
      )}

      {/* Invisible horizontal picking plane at y = 0 */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        onPointerMove={(e) => picking.handlePointerMove(e, pickSector(e))}
        onPointerOut={() => picking.clearHover()}
        onPointerDown={(e) => picking.handlePointerDown(e, pickSector(e))}
        onPointerUp={(e) => picking.handlePointerUp(e, pickSector(e))}
        onDoubleClick={(e) => picking.handleDoubleClick(e, pickSector(e))}
      >
        <planeGeometry args={[planeSpan, planeSpan]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>

      <CameraPresetController
        cameraPreset={cameraPreset}
        presetNonce={presetNonce}
        autoRotate={autoRotate}
      />
    </>
  );
};
