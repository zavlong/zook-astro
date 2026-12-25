import React, { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createInstancedStarfield,
  createTSLCloudBillboardGeometry,
  createTSLGasCloudMaterial,
} from '../../../core/rendering/webgpu';
import type {
  AdjacentSectorDescriptor,
  AdjacentSectors3DBuffers,
} from '../generation/adjacentSectorsGen';
import { NOOP_RAYCAST, useSpatialPicking } from '../../../core/rendering/useSpatialPicking';

export const SectorCenterLabel3D: React.FC<{
  coord: string;
  position: [number, number, number];
  size: number;
  opacity: number;
}> = ({ coord, position, size, opacity }) => {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 112px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
      ctx.fillStyle = '#ecedee';
      ctx.fillText(coord, 256, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }, [coord]);

  useEffect(() => () => texture.dispose(), [texture]);

  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} renderOrder={3} raycast={NOOP_RAYCAST}>
      <planeGeometry args={[size, size * 0.5]} />
      <meshBasicMaterial
        map={texture}
        transparent
        opacity={opacity}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
};

export interface SectorAdjacentLayerProps {
  adjacentBuffers: AdjacentSectors3DBuffers;
  showNebulae: boolean;
  hoveredAdjacentCoord: string | null;
  setHoveredAdjacentCoord: React.Dispatch<React.SetStateAction<string | null>>;
  onSelectAdjacentSector?: (neighbor: AdjacentSectorDescriptor) => void;
  onHoverAdjacentSector?: (neighbor: AdjacentSectorDescriptor | null) => void;
}

export const SectorAdjacentLayer: React.FC<SectorAdjacentLayerProps> = ({
  adjacentBuffers,
  showNebulae,
  hoveredAdjacentCoord,
  setHoveredAdjacentCoord,
  onSelectAdjacentSector,
  onHoverAdjacentSector,
}) => {
  const { gl } = useThree();
  const pixelRatio = Math.min(2, gl.getPixelRatio() || 1);

  const adjStarfield = useMemo(() => {
    if (adjacentBuffers.starCount <= 0) return null;
    return createInstancedStarfield({
      positions: adjacentBuffers.starPositions,
      colors: adjacentBuffers.starColors,
      sizes: adjacentBuffers.starSizes,
      alphas: adjacentBuffers.starAlphas,
      count: adjacentBuffers.starCount,
      style: 'soft-glow',
      distanceScale: 280,
      minDistance: 20,
      minPixelSize: 1.4,
      maxPixelSize: 24,
      pixelRatio,
    });
  }, [adjacentBuffers, pixelRatio]);

  useEffect(() => () => adjStarfield?.dispose(), [adjStarfield]);

  const adjGeos = useMemo(() => {
    const hexGeo = new THREE.BufferGeometry();
    hexGeo.setAttribute('position', new THREE.BufferAttribute(adjacentBuffers.hexLinePositions, 3));
    const gasGeo =
      adjacentBuffers.gasCount > 0
        ? createTSLCloudBillboardGeometry(
            adjacentBuffers.gasPositions,
            adjacentBuffers.gasColors,
            adjacentBuffers.gasSizes,
            adjacentBuffers.gasSeeds,
            adjacentBuffers.gasCount
          )
        : null;
    const hitHexGeo = new THREE.CircleGeometry(1, 6);
    return { hexGeo, gasGeo, hitHexGeo };
  }, [adjacentBuffers]);

  useEffect(() => {
    return () => {
      adjGeos.hexGeo.dispose();
      adjGeos.gasGeo?.dispose();
      adjGeos.hitHexGeo.dispose();
    };
  }, [adjGeos]);

  const adjGasMat = useMemo(() => createTSLGasCloudMaterial(0.11), []);
  useEffect(() => () => adjGasMat.dispose(), [adjGasMat]);

  const hoveredAdjHexGeo = useMemo(() => {
    if (!hoveredAdjacentCoord) return null;
    const nb = adjacentBuffers.neighbors3D.find((n) => n.descriptor.coord === hoveredAdjacentCoord);
    if (!nb) return null;
    const pts = new Float32Array(12 * 3);
    let ptr = 0;
    for (let e = 0; e < 6; e++) {
      const a0 = ((60 * e - 30) * Math.PI) / 180;
      const a1 = ((60 * (e + 1) - 30) * Math.PI) / 180;
      pts[ptr++] = nb.worldX + nb.hexR * Math.cos(a0);
      pts[ptr++] = 0.08;
      pts[ptr++] = nb.worldZ + nb.hexR * Math.sin(a0);
      pts[ptr++] = nb.worldX + nb.hexR * Math.cos(a1);
      pts[ptr++] = 0.08;
      pts[ptr++] = nb.worldZ + nb.hexR * Math.sin(a1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    return g;
  }, [hoveredAdjacentCoord, adjacentBuffers]);

  useEffect(() => () => hoveredAdjHexGeo?.dispose(), [hoveredAdjHexGeo]);

  const adjacentPicking = useSpatialPicking<AdjacentSectorDescriptor>({
    getId: (nb) => nb.coord,
    enableEnterKey: false,
    onHover: (nb) => {
      setHoveredAdjacentCoord(nb ? nb.coord : null);
      onHoverAdjacentSector?.(nb);
      gl.domElement.style.cursor = nb ? 'pointer' : '';
    },
    onSelect: (nb) => {
      onSelectAdjacentSector?.(nb);
    },
  });

  return (
    <group>
      {showNebulae && adjGeos.gasGeo && (
        <mesh
          geometry={adjGeos.gasGeo}
          material={adjGasMat.material}
          renderOrder={0}
          frustumCulled={false}
          raycast={NOOP_RAYCAST}
        />
      )}
      <lineSegments geometry={adjGeos.hexGeo} renderOrder={1} raycast={NOOP_RAYCAST}>
        <lineBasicMaterial color="#8db7dc" transparent opacity={0.14} />
      </lineSegments>
      {adjStarfield && (
        <primitive object={adjStarfield.sprite} renderOrder={2} raycast={NOOP_RAYCAST} />
      )}
      {hoveredAdjHexGeo && (
        <lineSegments geometry={hoveredAdjHexGeo} renderOrder={2} raycast={NOOP_RAYCAST}>
          <lineBasicMaterial color="#8db7dc" transparent opacity={0.45} />
        </lineSegments>
      )}
      {onSelectAdjacentSector &&
        adjacentBuffers.neighbors3D.map((nb) => (
          <mesh
            key={nb.descriptor.coord}
            geometry={adjGeos.hitHexGeo}
            position={[nb.worldX, -0.1, nb.worldZ]}
            rotation={[-Math.PI / 2, 0, Math.PI / 6]}
            scale={nb.hexR * 0.96}
            onPointerMove={(e) => {
              e.stopPropagation();
              adjacentPicking.handlePointerMove(e, nb.descriptor);
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              adjacentPicking.reportHover(nb.descriptor);
            }}
            onPointerOut={() => {
              adjacentPicking.clearHover();
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              adjacentPicking.handlePointerDown(e, nb.descriptor);
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              adjacentPicking.handlePointerUp(e, nb.descriptor);
            }}
          >
            <meshBasicMaterial transparent opacity={0} depthWrite={false} side={THREE.DoubleSide} />
          </mesh>
        ))}
    </group>
  );
};
