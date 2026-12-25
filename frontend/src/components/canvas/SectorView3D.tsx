import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { OrbitKeyboardNav } from '../../core/rendering/useOrbitKeyboardNav';
import { TrackpadOrbitControls } from '../../core/rendering/TrackpadOrbitControls';
import { NOOP_RAYCAST, useSpatialPicking } from '../../core/rendering/useSpatialPicking';
import { FilterCategory, StarSystem } from '../../types/astrophysics';
import { SectorControlsOverlay, SectorTooltip } from './sector';
import {
  WebGPUCanvas,
  createInstancedStarfield,
  createTSLReticleSphereMaterial,
} from '../../core/rendering/webgpu';
import { GpuBackendBadge } from '../ui/inspector/GpuBackendBadge';

interface SectorView3DProps {
  stars: StarSystem[];
  selectedStar: StarSystem | null;
  onSelectStar: (star: StarSystem) => void;
  activeFilter: FilterCategory;
  radiusLy: number;
  showUI?: boolean;
}

// Concentric Metric Range Rings (Light-Years Metric)
const RangeRings: React.FC<{ radiusLy: number }> = ({ radiusLy }) => {
  const lineObjects = useMemo(() => {
    return [0.25, 0.5, 0.75, 1.0, 1.25].map((rf) => {
      const segs = 64;
      const r = radiusLy * rf;
      const pts: THREE.Vector3[] = [];
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      const geom = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color: 0x8db7dc, transparent: true, opacity: 0.16 });
      return new THREE.Line(geom, mat);
    });
  }, [radiusLy]);

  useEffect(() => {
    return () => {
      for (const l of lineObjects) {
        l.geometry.dispose();
        (l.material as THREE.Material).dispose();
      }
    };
  }, [lineObjects]);

  return (
    <group>
      {lineObjects.map((line, i) => (
        <primitive key={i} object={line} raycast={NOOP_RAYCAST} />
      ))}
    </group>
  );
};

// Selection Indicator Reticle
const SelectionMarker: React.FC<{ selectedStar: StarSystem | null }> = ({ selectedStar }) => {
  const reticleHandle = useMemo(() => createTSLReticleSphereMaterial('#e3a849'), []);
  useEffect(() => () => reticleHandle.dispose(), [reticleHandle]);

  if (!selectedStar) return null;

  return (
    <mesh
      position={[selectedStar.x, selectedStar.z, selectedStar.y]}
      material={reticleHandle.material}
      raycast={NOOP_RAYCAST}
    >
      <sphereGeometry args={[3.1, 20, 14]} />
    </mesh>
  );
};

function starMatchesFilter(star: StarSystem, activeFilter: FilterCategory): boolean {
  if (activeFilter === 'ob') return star.colorData.cat === 'ob';
  if (activeFilter === 'g') return star.colorData.cat === 'g';
  if (activeFilter === 'km') return star.colorData.cat === 'km';
  if (activeFilter === 'remnant') return star.starState.isRemnant;
  if (activeFilter === 'hz') return star.hasHZPlanet;
  return true;
}

// WebGPU-native Instanced Starfield + O(1) GPU-friendly sphere picking
const StarPoints: React.FC<{
  stars: StarSystem[];
  activeFilter: FilterCategory;
  onHoverStar: (star: StarSystem | null, event?: ThreeEvent<PointerEvent>) => void;
  onSelectStar: (star: StarSystem) => void;
}> = ({ stars, activeFilter, onHoverStar, onSelectStar }) => {
  const { gl } = useThree();
  const pixelRatio = Math.min(2, gl.getPixelRatio() || 1);
  const hitMeshRef = useRef<THREE.InstancedMesh | null>(null);

  const starfield = useMemo(() => {
    const count = stars.length;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const star = stars[i];
      positions[i * 3] = star.x;
      positions[i * 3 + 1] = star.z;
      positions[i * 3 + 2] = star.y;

      colors[i * 3] = star.colorData.r / 255;
      colors[i * 3 + 1] = star.colorData.g / 255;
      colors[i * 3 + 2] = star.colorData.b / 255;

      sizes[i] = star.starState.isRemnant ? 5.2 : star.colorData.cat === 'ob' ? 7.5 : 5.8;
      alphas[i] = starMatchesFilter(star, activeFilter) ? 1.0 : 0.16;
    }

    return createInstancedStarfield({
      positions,
      colors,
      sizes,
      alphas,
      count,
      style: 'soft-glow',
      distanceScale: 340,
      minDistance: 14,
      minPixelSize: 2.5,
      maxPixelSize: 26,
      pixelRatio,
    });
  }, [stars, pixelRatio]);

  useEffect(() => () => starfield.dispose(), [starfield]);

  useEffect(() => {
    const next = new Float32Array(stars.length);
    for (let i = 0; i < stars.length; i++) {
      next[i] = starMatchesFilter(stars[i], activeFilter) ? 1.0 : 0.16;
    }
    starfield.updateAlphas(next);
  }, [stars, activeFilter, starfield]);

  useFrame(() => {
    starfield.uniforms.pixelRatio.value = Math.min(2, gl.getPixelRatio() || 1);
  });

  const hitSphereGeo = useMemo(() => new THREE.SphereGeometry(1, 8, 6), []);
  const hitMat = useMemo(
    () => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }),
    []
  );
  useEffect(() => {
    return () => {
      hitSphereGeo.dispose();
      hitMat.dispose();
    };
  }, [hitSphereGeo, hitMat]);

  useEffect(() => {
    const mesh = hitMeshRef.current;
    if (!mesh || stars.length === 0) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      dummy.position.set(s.x, s.z, s.y);
      dummy.scale.setScalar(2.8);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [stars]);

  const lastPointerEventRef = useRef<ThreeEvent<PointerEvent> | undefined>(undefined);
  const starPicking = useSpatialPicking<StarSystem>({
    getId: (s) => String(s.id),
    enableEnterKey: false,
    onHover: (star) => {
      onHoverStar(star, star ? lastPointerEventRef.current : undefined);
      gl.domElement.style.cursor = star ? 'pointer' : '';
    },
    onSelect: (star) => onSelectStar(star),
  });

  useEffect(() => {
    return () => {
      gl.domElement.style.cursor = '';
    };
  }, [gl]);

  const getHitStar = (e: ThreeEvent<PointerEvent | MouseEvent>): StarSystem | null => {
    if (e.instanceId === undefined) return null;
    return stars[e.instanceId] ?? null;
  };

  return (
    <group>
      {stars.length > 0 && (
        <primitive object={starfield.sprite} renderOrder={2} raycast={NOOP_RAYCAST} />
      )}
      {stars.length > 0 && (
        <instancedMesh
          key={`sector3d-hit-${stars.length}`}
          ref={hitMeshRef}
          args={[hitSphereGeo, hitMat, stars.length]}
          onPointerMove={(e) => {
            e.stopPropagation();
            lastPointerEventRef.current = e;
            starPicking.handlePointerMove(e, getHitStar(e));
          }}
          onPointerOut={() => {
            lastPointerEventRef.current = undefined;
            starPicking.clearHover();
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            starPicking.handlePointerDown(e, getHitStar(e));
          }}
          onPointerUp={(e) => {
            e.stopPropagation();
            starPicking.handlePointerUp(e, getHitStar(e));
          }}
        />
      )}
    </group>
  );
};

export const SectorView3D: React.FC<SectorView3DProps> = ({
  stars,
  selectedStar,
  onSelectStar,
  activeFilter,
  radiusLy,
  showUI = true,
}) => {
  const [hoveredStar, setHoveredStar] = useState<StarSystem | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleHover = (star: StarSystem | null, e?: ThreeEvent<PointerEvent>) => {
    setHoveredStar(star);
    if (star && e && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      setTooltipPos({
        x: e.clientX - rect.left + 12,
        y: e.clientY - rect.top + 12,
      });
    } else {
      setTooltipPos(null);
    }
  };

  const handleResetCamera = () => {
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0);
      controlsRef.current.object.position.set(
        radiusLy * 1.5,
        radiusLy * 1.8,
        radiusLy * 1.5
      );
      controlsRef.current.update();
    }
  };

  const handleZoom = (factor: number) => {
    if (controlsRef.current) {
      const cam = controlsRef.current.object;
      cam.position.multiplyScalar(factor);
      controlsRef.current.update();
    }
  };

  return (
    <div
      ref={containerRef}
      id="section-03-galactic-sector-3d"
      data-section="3D Galactic Sector Viewport"
      className="w-full h-full relative overflow-hidden bg-canvas"
    >
      <WebGPUCanvas
        camera={{
          fov: 45,
          near: 0.1,
          far: radiusLy * 25,
          position: [radiusLy * 1.5, radiusLy * 1.8, radiusLy * 1.5],
        }}
        dpr={[1, 1.5]}
        antialias={false}
        alpha={false}
        style={{ background: '#08090b' }}
      >
        <TrackpadOrbitControls
          ref={controlsRef}
          makeDefault
          enableDamping
          dampingFactor={0.06}
          minDistance={8}
          maxDistance={radiusLy * 12}
        />
        <OrbitKeyboardNav controlsRef={controlsRef} />
        <RangeRings radiusLy={radiusLy} />
        <SelectionMarker selectedStar={selectedStar} />
        <StarPoints
          stars={stars}
          activeFilter={activeFilter}
          onHoverStar={handleHover}
          onSelectStar={onSelectStar}
        />
      </WebGPUCanvas>

      {/* 3D Navigation Controls HUD */}
      {showUI && (
        <SectorControlsOverlay
          radiusLy={radiusLy}
          onZoomIn={() => handleZoom(0.8)}
          onZoomOut={() => handleZoom(1.25)}
          onResetCamera={handleResetCamera}
        />
      )}

      {/* Hover Tooltip */}
      {hoveredStar && tooltipPos && (
        <SectorTooltip
          hoveredStar={hoveredStar}
          position={tooltipPos}
        />
      )}

      {/* Bottom HUD: Navigation Hint + GPU Backend Badge */}
      {showUI && (
        <div className="absolute bottom-[var(--zk-hud-inset)] left-[var(--zk-hud-inset)] right-[var(--zk-hud-inset)] flex items-center justify-between gap-2 pointer-events-none z-20">
          <div className="zk-overlay-panel px-2.5 h-6 flex items-center gap-2 text-[11px] font-mono text-ink-3">
            <span className="hidden sm:inline">Two-finger pan · Pinch zoom · Drag rotate</span>
            <span className="sm:hidden">Drag to orbit · Scroll to zoom</span>
          </div>
          <GpuBackendBadge />
        </div>
      )}
    </div>
  );
};
