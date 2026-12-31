/**
 * Zook Astro: Early Space Age — Interactive 3D Visual Ship Designer Preview
 *
 * Lightweight WebGL2 drydock preview reusing `ShipGeometryBody` and `shipGeometries.ts`
 * with standard Three.js materials (no conflict with the main WebGPU device).
 * Visibly attaches 3D hardware modules for all 5 customizable slot bays in real time.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Flame, Gauge } from 'lucide-react';
import * as THREE from 'three';
import { ShipGeometryBody } from '../../components/stargen/rendering/ShipGeometryBody';
import type { StationMaterials } from '../../components/stargen/rendering/stationMaterials';
import { getBaseShipSpeedAU } from '../sim/fleetTransit';
import type { ShipClassId, ShipSlotCategory } from '../sim/types';

export interface ShipDesignerPreview3DProps {
  hullId: ShipClassId;
  modules: Record<ShipSlotCategory, string>;
  empireColor: string;
  badge: 'ATMO' | 'ORBITAL' | 'FTL ONLY';
  speed: number;
  isFtl: boolean;
}

interface HardpointAnchor {
  aftZ: number;
  sideX: number;
  topY: number;
  bottomY: number;
  noseZ: number;
  scale: number;
}

const HULL_ANCHORS: Record<ShipClassId, HardpointAnchor> = {
  probe: { aftZ: -0.34, sideX: 0.42, topY: 0.34, bottomY: -0.28, noseZ: 0.48, scale: 0.85 },
  lander: { aftZ: -0.46, sideX: 0.56, topY: 0.48, bottomY: -0.42, noseZ: 0.54, scale: 0.82 },
  shuttle: { aftZ: -0.82, sideX: 0.58, topY: 0.34, bottomY: -0.26, noseZ: 1.04, scale: 0.92 },
  freighter: { aftZ: -1.26, sideX: 0.68, topY: 0.46, bottomY: -0.44, noseZ: 1.44, scale: 1.05 },
  colony_ark: { aftZ: -1.56, sideX: 0.72, topY: 0.56, bottomY: -0.56, noseZ: 1.62, scale: 1.12 },
  corvette: { aftZ: -1.06, sideX: 0.54, topY: 0.34, bottomY: -0.28, noseZ: 1.24, scale: 0.96 },
  frigate: { aftZ: -1.36, sideX: 0.68, topY: 0.44, bottomY: -0.38, noseZ: 1.56, scale: 1.08 },
  ftl_vessel: { aftZ: -1.56, sideX: 0.66, topY: 0.48, bottomY: -0.44, noseZ: 1.9, scale: 1.1 },
};

const HULL_CAMERA_DIST: Record<ShipClassId, number> = {
  probe: 3.9,
  lander: 3.9,
  shuttle: 4.3,
  freighter: 5.5,
  colony_ark: 6.4,
  corvette: 4.8,
  frigate: 5.6,
  ftl_vessel: 6.9,
};

function createPreviewMaterials(empireColor: string) {
  const hullMat = new THREE.MeshStandardMaterial({
    color: '#cbd5e1',
    metalness: 0.62,
    roughness: 0.34,
  });
  const ringHullMat = new THREE.MeshStandardMaterial({
    color: '#94a3b8',
    metalness: 0.72,
    roughness: 0.28,
  });
  const solarMat = new THREE.MeshStandardMaterial({
    color: '#1e3a8a',
    emissive: '#0c235c',
    emissiveIntensity: 0.65,
    metalness: 0.78,
    roughness: 0.2,
  });
  const trussMat = new THREE.MeshStandardMaterial({
    color: '#475569',
    metalness: 0.75,
    roughness: 0.42,
  });
  const biodomeMat = new THREE.MeshStandardMaterial({
    color: '#38bdf8',
    emissive: '#0284c7',
    emissiveIntensity: 0.45,
    metalness: 0.2,
    roughness: 0.14,
    transparent: true,
    opacity: 0.85,
  });
  const accentGlowMat = new THREE.MeshBasicMaterial({
    color: empireColor,
    transparent: true,
    opacity: 0.92,
  });
  const amberGlowMat = new THREE.MeshBasicMaterial({
    color: '#f97316',
    transparent: true,
    opacity: 0.94,
  });
  const cyanGlowMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.92,
  });
  const radiatorGlowMat = new THREE.MeshBasicMaterial({
    color: '#fb923c',
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
  });
  const fieldRingMat = new THREE.MeshBasicMaterial({
    color: '#7dd3fc',
    transparent: true,
    opacity: 0.85,
  });
  const strobeMat = new THREE.MeshBasicMaterial({
    color: '#fbbf24',
    transparent: true,
    opacity: 0.95,
  });
  const auraMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    transparent: true,
    opacity: 0.16,
    side: THREE.BackSide,
    depthWrite: false,
  });

  // Extra highlight materials for visible modular hardpoints
  const reactorGlowMat = new THREE.MeshBasicMaterial({
    color: '#4ade80',
    transparent: true,
    opacity: 0.95,
  });
  const rtgMat = new THREE.MeshStandardMaterial({
    color: '#7c2d12',
    emissive: '#f97316',
    emissiveIntensity: 0.7,
    metalness: 0.65,
    roughness: 0.35,
  });
  const cryoMat = new THREE.MeshStandardMaterial({
    color: '#e0f2fe',
    emissive: '#0369a1',
    emissiveIntensity: 0.32,
    metalness: 0.3,
    roughness: 0.25,
  });
  const gunmetalMat = new THREE.MeshStandardMaterial({
    color: '#334155',
    metalness: 0.86,
    roughness: 0.28,
  });

  const stationMats = {
    hullMat,
    ringHullMat,
    solarMat,
    trussMat,
    biodomeMat,
    accentGlowMat,
    amberGlowMat,
    cyanGlowMat,
    radiatorGlowMat,
    fieldRingMat,
    strobeMat,
    auraMat,
  } as unknown as StationMaterials;

  const disposeAll = () => {
    hullMat.dispose();
    ringHullMat.dispose();
    solarMat.dispose();
    trussMat.dispose();
    biodomeMat.dispose();
    accentGlowMat.dispose();
    amberGlowMat.dispose();
    cyanGlowMat.dispose();
    radiatorGlowMat.dispose();
    fieldRingMat.dispose();
    strobeMat.dispose();
    auraMat.dispose();
    reactorGlowMat.dispose();
    rtgMat.dispose();
    cryoMat.dispose();
    gunmetalMat.dispose();
  };

  return { stationMats, reactorGlowMat, rtgMat, cryoMat, gunmetalMat, disposeAll };
}

function ShipModuleHardpoints({
  hullId,
  modules,
  mats,
  burn,
}: {
  hullId: ShipClassId;
  modules: Record<ShipSlotCategory, string>;
  mats: ReturnType<typeof createPreviewMaterials>;
  burn: boolean;
}) {
  const a = HULL_ANCHORS[hullId];
  const s = a.scale;
  const sm = mats.stationMats;
  const plumeLen = burn ? 1.55 : 0.45;

  return (
    <group>
      {/* Propulsion Hardpoint (aft engine upgrade visibly bolted to stern) */}
      {modules.propulsion === 'ion_hall' && (
        <group position={[0, 0, a.aftZ - 0.12]} scale={s}>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={mats.gunmetalMat}>
            <torusGeometry args={[0.24, 0.045, 10, 24]} />
          </mesh>
          <mesh position={[0, 0, -0.05]} rotation={[Math.PI / 2, 0, 0]} material={sm.cyanGlowMat}>
            <torusGeometry args={[0.17, 0.032, 8, 24]} />
          </mesh>
          <mesh position={[0, 0, -0.26 * plumeLen]} rotation={[-Math.PI / 2, 0, 0]} scale={[1, plumeLen, 1]} material={sm.cyanGlowMat}>
            <coneGeometry args={[0.16, 0.55, 12]} />
          </mesh>
        </group>
      )}
      {modules.propulsion === 'ntr_core' && (
        <group position={[0, 0, a.aftZ - 0.24]} scale={s}>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={sm.ringHullMat}>
            <cylinderGeometry args={[0.22, 0.28, 0.46, 12]} />
          </mesh>
          <mesh position={[0, 0, 0.04]} rotation={[Math.PI / 2, 0, 0]} material={mats.reactorGlowMat}>
            <torusGeometry args={[0.26, 0.025, 8, 18]} />
          </mesh>
          <mesh position={[0, 0, -0.26]} rotation={[Math.PI / 2, 0, 0]} material={mats.gunmetalMat}>
            <cylinderGeometry args={[0.14, 0.24, 0.24, 14]} />
          </mesh>
          <mesh position={[0, 0, -0.45 - 0.22 * plumeLen]} rotation={[-Math.PI / 2, 0, 0]} scale={[1, plumeLen, 1]} material={sm.amberGlowMat}>
            <coneGeometry args={[0.2, 0.65, 12]} />
          </mesh>
        </group>
      )}

      {/* Power Hardpoint (lateral solar arrays / RTG booms / fission reactor spines) */}
      {modules.power === 'pv_wing' && hullId !== 'probe' && (
        <group scale={s}>
          <mesh position={[-a.sideX - 0.34, 0, -0.05]} material={sm.solarMat}>
            <boxGeometry args={[0.68, 0.024, 0.28]} />
          </mesh>
          <mesh position={[a.sideX + 0.34, 0, -0.05]} material={sm.solarMat}>
            <boxGeometry args={[0.68, 0.024, 0.28]} />
          </mesh>
          <mesh position={[-a.sideX, 0, -0.05]} material={sm.trussMat}>
            <boxGeometry args={[0.24, 0.035, 0.035]} />
          </mesh>
          <mesh position={[a.sideX, 0, -0.05]} material={sm.trussMat}>
            <boxGeometry args={[0.24, 0.035, 0.035]} />
          </mesh>
        </group>
      )}
      {modules.power === 'rtg_array' && (
        <group scale={s}>
          {([-1, 1] as const).map((side) => (
            <group key={`rtg-${side}`} position={[side * (a.sideX + 0.14), 0.14, -0.35]} rotation={[0, 0, side * -0.4]}>
              <mesh material={mats.rtgMat}>
                <cylinderGeometry args={[0.075, 0.075, 0.44, 8]} />
              </mesh>
              <mesh material={sm.radiatorGlowMat}>
                <boxGeometry args={[0.24, 0.34, 0.02]} />
              </mesh>
            </group>
          ))}
        </group>
      )}
      {modules.power === 'fission_bus' && (
        <group position={[0, a.bottomY - 0.12, -0.32]} scale={s}>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={mats.gunmetalMat}>
            <cylinderGeometry args={[0.14, 0.14, 0.56, 10]} />
          </mesh>
          <mesh position={[0, 0, 0]} material={mats.reactorGlowMat}>
            <sphereGeometry args={[0.11, 10, 8]} />
          </mesh>
          <mesh position={[-0.36, -0.02, -0.05]} rotation={[0, 0, 0.3]} material={sm.radiatorGlowMat}>
            <boxGeometry args={[0.52, 0.022, 0.38]} />
          </mesh>
          <mesh position={[0.36, -0.02, -0.05]} rotation={[0, 0, -0.3]} material={sm.radiatorGlowMat}>
            <boxGeometry args={[0.52, 0.022, 0.38]} />
          </mesh>
        </group>
      )}

      {/* Cargo / Habitat Hardpoint */}
      {modules.cargo === 'hab_ring' && hullId !== 'colony_ark' && (
        <group position={[0, 0, 0.1]} scale={s}>
          <mesh material={sm.ringHullMat}>
            <torusGeometry args={[0.62, 0.068, 10, 28]} />
          </mesh>
          <mesh material={sm.trussMat}>
            <boxGeometry args={[1.24, 0.04, 0.05]} />
          </mesh>
          <mesh rotation={[0, 0, Math.PI / 2]} material={sm.trussMat}>
            <boxGeometry args={[1.24, 0.04, 0.05]} />
          </mesh>
        </group>
      )}
      {modules.cargo === 'cryo_bay' && (
        <group scale={s}>
          {([-1, 1] as const).map((side) => (
            <group key={`cryo-${side}`} position={[side * (a.sideX * 0.72), -0.08, 0.12]}>
              <mesh rotation={[Math.PI / 2, 0, 0]} material={mats.cryoMat}>
                <cylinderGeometry args={[0.13, 0.13, 0.56, 12]} />
              </mesh>
              <mesh position={[0, 0, 0.28]} material={mats.cryoMat}>
                <sphereGeometry args={[0.13, 10, 8]} />
              </mesh>
              <mesh position={[0, 0, -0.28]} material={mats.cryoMat}>
                <sphereGeometry args={[0.13, 10, 8]} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {/* Sensors Hardpoint */}
      {modules.sensors === 'optical_mast' && (
        <group position={[0, a.topY + 0.16, 0.36]} scale={s}>
          <mesh material={sm.trussMat}>
            <cylinderGeometry args={[0.022, 0.03, 0.34, 8]} />
          </mesh>
          <mesh position={[0, 0.16, 0.03]} material={sm.cyanGlowMat}>
            <sphereGeometry args={[0.065, 10, 8]} />
          </mesh>
        </group>
      )}
      {modules.sensors === 'lidar_suite' && (
        <group position={[0, a.topY + 0.14, 0.38]} scale={s}>
          <mesh material={sm.trussMat}>
            <cylinderGeometry args={[0.03, 0.04, 0.28, 8]} />
          </mesh>
          <mesh position={[0, 0.16, 0.06]} rotation={[-Math.PI / 2, 0, 0]} material={sm.ringHullMat}>
            <coneGeometry args={[0.2, 0.1, 18, 1, true]} />
          </mesh>
          <mesh position={[0, 0.16, 0.11]} material={sm.cyanGlowMat}>
            <sphereGeometry args={[0.045, 8, 8]} />
          </mesh>
        </group>
      )}
      {modules.sensors === 'deep_relay' && (
        <group position={[0, a.topY + 0.24, 0.28]} scale={s}>
          <mesh material={sm.trussMat}>
            <cylinderGeometry args={[0.025, 0.04, 0.52, 8]} />
          </mesh>
          <mesh position={[0, 0.26, 0.08]} rotation={[-Math.PI / 2, 0, 0]} material={sm.ringHullMat}>
            <coneGeometry args={[0.34, 0.14, 24, 1, true]} />
          </mesh>
          <mesh position={[0, 0.26, 0.16]} material={sm.accentGlowMat}>
            <sphereGeometry args={[0.065, 10, 8]} />
          </mesh>
          <mesh position={[-0.22, 0.1, 0]} rotation={[0, 0, 0.55]} material={sm.trussMat}>
            <boxGeometry args={[0.32, 0.02, 0.02]} />
          </mesh>
          <mesh position={[0.22, 0.1, 0]} rotation={[0, 0, -0.55]} material={sm.trussMat}>
            <boxGeometry args={[0.32, 0.02, 0.02]} />
          </mesh>
        </group>
      )}

      {/* Armor / Weapons Hardpoint */}
      {modules.weapons === 'whipple_plate' && (
        <group position={[0, 0, a.noseZ * 0.72]} scale={s}>
          <mesh position={[-0.28, 0.06, 0]} rotation={[0, 0.35, 0]} material={sm.ringHullMat}>
            <boxGeometry args={[0.05, 0.24, 0.42]} />
          </mesh>
          <mesh position={[0.28, 0.06, 0]} rotation={[0, -0.35, 0]} material={sm.ringHullMat}>
            <boxGeometry args={[0.05, 0.24, 0.42]} />
          </mesh>
        </group>
      )}
      {modules.weapons === 'ciws_turret' && (
        <group position={[0, a.topY + 0.08, 0.08]} scale={s}>
          <mesh material={mats.gunmetalMat}>
            <cylinderGeometry args={[0.11, 0.14, 0.12, 10]} />
          </mesh>
          <mesh position={[-0.04, 0.04, 0.26]} rotation={[Math.PI / 2, 0, 0]} material={sm.trussMat}>
            <cylinderGeometry args={[0.02, 0.026, 0.46, 8]} />
          </mesh>
          <mesh position={[0.04, 0.04, 0.26]} rotation={[Math.PI / 2, 0, 0]} material={sm.trussMat}>
            <cylinderGeometry args={[0.02, 0.026, 0.46, 8]} />
          </mesh>
        </group>
      )}
      {modules.weapons === 'torpedo_rack' && (
        <group scale={s}>
          {([-1, 1] as const).map((side) => (
            <group key={`pod-${side}`} position={[side * (a.sideX * 0.62), 0.22, -0.02]}>
              <mesh material={mats.gunmetalMat}>
                <boxGeometry args={[0.18, 0.16, 0.44]} />
              </mesh>
              <mesh position={[-0.04, 0.02, 0.23]} material={sm.amberGlowMat}>
                <sphereGeometry args={[0.03, 8, 8]} />
              </mesh>
              <mesh position={[0.04, 0.02, 0.23]} material={sm.amberGlowMat}>
                <sphereGeometry args={[0.03, 8, 8]} />
              </mesh>
              <mesh position={[0, -0.03, 0.23]} material={sm.amberGlowMat}>
                <sphereGeometry args={[0.03, 8, 8]} />
              </mesh>
            </group>
          ))}
        </group>
      )}
    </group>
  );
}

function ShipDrydockScene({
  hullId,
  modules,
  empireColor,
  burn,
}: {
  hullId: ShipClassId;
  modules: Record<ShipSlotCategory, string>;
  empireColor: string;
  burn: boolean;
}) {
  const ringARef = useRef<THREE.Group | null>(null);
  const ringBRef = useRef<THREE.Group | null>(null);
  const mats = useMemo(() => createPreviewMaterials(empireColor), [empireColor]);
  const { camera } = useThree();
  const camDist = HULL_CAMERA_DIST[hullId];

  useEffect(() => {
    return () => mats.disposeAll();
  }, [mats]);

  // Reframe cleanly whenever the user switches hull class so the whole ship + Burn plume fits.
  useEffect(() => {
    const dir = camera.position.clone();
    if (dir.lengthSq() < 1e-4) {
      dir.set(0.72, 0.36, 0.78);
    }
    dir.normalize().multiplyScalar(camDist);
    camera.position.copy(dir);
    camera.updateProjectionMatrix();
  }, [hullId, camDist, camera]);

  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    if (ringARef.current) ringARef.current.rotation.z += dt * 0.48;
    if (ringBRef.current) ringBRef.current.rotation.z -= dt * 0.34;
  });

  return (
    <>
      <ambientLight intensity={0.62} />
      <directionalLight position={[4, 5, 4]} intensity={1.75} color="#f8fafc" />
      <directionalLight position={[-4, -2, -3]} intensity={0.65} color="#38bdf8" />
      <pointLight position={[0, 1.5, -3.5]} intensity={burn ? 2.2 : 0.85} color="#f59e0b" distance={9} />

      <group rotation={[0.05, 0, 0]}>
        <ShipGeometryBody
          shipClassId={hullId}
          mats={mats.stationMats}
          inTransit={burn}
          ringARef={ringARef}
          ringBRef={ringBRef}
        />
        <ShipModuleHardpoints hullId={hullId} modules={modules} mats={mats} burn={burn} />
      </group>

      {/* Subtle Orbital Drydock Reference Ring & Grid */}
      <group position={[0, -1.05, 0]}>
        <gridHelper args={[6.4, 12, '#1e3a5f', '#0f2238']} />
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.005, 0]}>
          <ringGeometry args={[1.65, 1.69, 48]} />
          <meshBasicMaterial color={empireColor} transparent opacity={0.38} side={THREE.DoubleSide} />
        </mesh>
      </group>

      <OrbitControls
        makeDefault
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        autoRotate
        autoRotateSpeed={0.85}
        minDistance={Math.max(1.9, camDist * 0.55)}
        maxDistance={camDist * 1.9}
      />
    </>
  );
}

export function ShipDesignerPreview3D({
  hullId,
  modules,
  empireColor,
  badge,
  speed,
  isFtl,
}: ShipDesignerPreview3DProps) {
  const [burn, setBurn] = useState(false);
  const baseSpeedAU = getBaseShipSpeedAU(hullId, { speed, isFtl });
  const initDist = HULL_CAMERA_DIST[hullId];

  return (
    <div className="relative h-[215px] w-full rounded-sm border border-rim/80 bg-[radial-gradient(circle_at_50%_40%,rgba(22,42,74,0.68),rgba(4,8,16,0.96))] overflow-hidden shrink-0">
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [initDist * 0.72, initDist * 0.36, initDist * 0.78], fov: 36, near: 0.1, far: 50 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'low-power' }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <ShipDrydockScene hullId={hullId} modules={modules} empireColor={empireColor} burn={burn} />
      </Canvas>

      {/* Corner Hull Badge + Base AU/mo Speed HUD */}
      <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5">
        <span
          className="px-1.5 py-0.5 rounded-[3px] border font-mono text-[9px] font-semibold backdrop-blur-sm"
          style={{
            borderColor: badge === 'FTL ONLY' ? 'rgba(245,184,76,0.6)' : badge === 'ATMO' ? 'rgba(79,214,162,0.55)' : 'rgba(56,189,248,0.55)',
            backgroundColor: badge === 'FTL ONLY' ? 'rgba(245,184,76,0.16)' : badge === 'ATMO' ? 'rgba(79,214,162,0.14)' : 'rgba(56,189,248,0.14)',
            color: badge === 'FTL ONLY' ? '#f5b84c' : badge === 'ATMO' ? '#4fd6a2' : '#7dd3fc',
          }}
        >
          {badge}
        </span>
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] border border-line bg-[rgb(6_10_18/0.72)] font-mono text-[9px] text-accent">
          <Gauge className="size-2.5" />
          {baseSpeedAU.toFixed(2)} AU/mo
        </span>
      </div>

      {/* Thruster Burn Test Toggle */}
      <button
        type="button"
        onClick={() => setBurn((v) => !v)}
        className={`absolute top-2 right-2 inline-flex items-center gap-1 h-6 px-2 rounded-sm border font-mono text-[9.5px] cursor-pointer transition-colors backdrop-blur-sm ${
          burn
            ? 'border-amber-400/70 bg-amber-500/25 text-amber-200'
            : 'border-line bg-[rgb(6_10_18/0.72)] text-ink-2 hover:text-ink hover:border-rim'
        }`}
      >
        <Flame className="size-3" />
        Burn
      </button>

      {/* Drag hint */}
      <div className="pointer-events-none absolute bottom-1.5 right-2 font-mono text-[8.5px] text-ink-3/80">
        Drag to Orbit · Scroll to Zoom
      </div>
    </div>
  );
}
