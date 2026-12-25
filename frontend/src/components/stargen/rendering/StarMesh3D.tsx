/**
 * WebGPU TSL stellar photosphere, brown dwarf, corona, glow sprite, pulsar jets,
 * and lensed black hole node renderer for SystemScene3D.
 *
 * Projects star positions from f64 `OrreryOriginStore` into camera-relative f32 space
 * and applies per-body `pixelDiameter` LOD (`< 4 px` Pass 1 sky billboard,
 * `4–12 px` crossfade, `> 12 px` full 3D photosphere + corona + jets).
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createTSLBrownDwarfMaterial,
  createTSLGlowSpriteMaterial,
  createTSLOrreryStarMaterial,
  createTSLStarCoronaMaterial,
} from '../../../core/rendering/webgpu';
import type { System3DStarSpec } from '../generation/system3DLayoutGen';
import type { SelectedMapEntity } from '../types';
import { BlackHoleLensed3D } from './BlackHoleLensed3D';
import { RelativisticJetCones3D } from './RelativisticJetCones3D';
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
  hexToRgbTuple,
  recordLocalBodyDist,
} from './orreryRenderPasses';
import {
  type HoveredSystemBody,
  UNIT_SPHERE_MED,
  UNIT_SPHERE_PICK,
  UNIT_SPHERE_PLANET,
  UNIT_SPHERE_STAR,
} from './systemSceneShared';
import { NOOP_RAYCAST, useSpatialPicking } from '../../../core/rendering/useSpatialPicking';

export const StarMesh3D: React.FC<{
  spec: System3DStarSpec;
  isPlaying: boolean;
  originStore: OrreryOriginStore;
  frameBoundsRef: React.MutableRefObject<OrreryFrameBounds>;
  dilationFactorRef?: React.MutableRefObject<number>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
}> = ({
  spec,
  isPlaying,
  originStore,
  frameBoundsRef,
  dilationFactorRef,
  onHoverBody,
  onSelectEntity,
  onTrackEntity,
}) => {
  const rootGroupRef = useRef<THREE.Group | null>(null);
  const visualGroupRef = useRef<THREE.Group | null>(null);
  const detailGroupRef = useRef<THREE.Group | null>(null);
  const pickMeshRef = useRef<THREE.Mesh | null>(null);

  const tmpRel = useRef<CameraRelativeResult>({ dx: 0, dy: 0, dz: 0, distance: 0 });
  const tmpSky = useRef<Vec3F64>({ x: 0, y: 0, z: 0 });
  const tmpLod = useRef<BodyLODClassification>({
    tier: 'full-3d',
    spriteAlpha: 0,
    meshOpacity: 1,
    simplified: false,
    renderMesh: true,
    enableAtmosphere: false,
    enableRings: false,
    enableDetailTextures: false,
  });

  const starKey = `s:${spec.starIdx}`;
  const isCompactLens = spec.isBlackHole || spec.isSMBH;
  const starRgb = useMemo(
    () => hexToRgbTuple(isCompactLens ? '#fb923c' : spec.colorHex, 1.0),
    [isCompactLens, spec.colorHex]
  );

  const starHandle = useMemo(() => createTSLOrreryStarMaterial(spec.colorHex), [spec.colorHex]);

  const brownDwarfHandle = useMemo(
    () =>
      spec.isBrownDwarf
        ? createTSLBrownDwarfMaterial({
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

  const coronaHandle = useMemo(
    () => createTSLStarCoronaMaterial(spec.colorHex, spec.isBrownDwarf ? 0.28 : 1.0),
    [spec.colorHex, spec.isBrownDwarf]
  );

  const glowSpriteHandle = useMemo(
    () =>
      createTSLGlowSpriteMaterial({
        colorHex: spec.colorHex,
        opacity: spec.isBrownDwarf ? 0.14 : 0.28,
        falloffPower: 2.6,
        coreBoost: 0.35,
      }),
    [spec.colorHex, spec.isBrownDwarf]
  );

  useEffect(() => {
    return () => {
      starHandle.dispose();
      brownDwarfHandle?.dispose();
      coronaHandle.dispose();
      glowSpriteHandle.dispose();
    };
  }, [starHandle, brownDwarfHandle, coronaHandle, glowSpriteHandle]);

  // Priority 2: runs after SystemCameraController (1), before two-pass render (3)
  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    starHandle.uniforms.time.value += dt;
    if (brownDwarfHandle) brownDwarfHandle.uniforms.time.value += dt;

    const root = rootGroupRef.current;
    const worldPos = originStore.getBodyWorldPos(starKey);
    if (!root || !worldPos) return;

    const rel = computeCameraRelativeF64(worldPos, originStore.cameraWorldPos, tmpRel.current);
    root.position.set(rel.dx, rel.dy, rel.dz);

    const fovDeg = (state.camera as THREE.PerspectiveCamera).fov || 46;
    const lodRadius = isCompactLens ? spec.visualRadius * 6.0 : spec.visualRadius;
    const pixelDiameter = computePixelDiameter(lodRadius, rel.distance, fovDeg, state.size.height);
    const lod = classifyBodyLOD(pixelDiameter, tmpLod.current);

    if (visualGroupRef.current) {
      visualGroupRef.current.visible = lod.renderMesh;
    }
    if (detailGroupRef.current) {
      detailGroupRef.current.visible = lod.tier === 'full-3d';
    }
    if (pickMeshRef.current) {
      pickMeshRef.current.visible = !lod.renderMesh;
    }

    if (lod.renderMesh) {
      const boundRadius = isCompactLens
        ? spec.visualRadius * 6.4
        : spec.visualRadius * (spec.isBrownDwarf ? 1.5 : 2.8);
      recordLocalBodyDist(frameBoundsRef.current, rel.distance, boundRadius);
    }

    if (lod.spriteAlpha > 0.001) {
      const sky = projectToSkySphereF64(
        worldPos,
        originStore.cameraWorldPos,
        originStore.skyRadius,
        tmpSky.current
      );
      const sizePx = Math.max(9.0, Math.min(48.0, pixelDiameter * 4.5 + 10.0));
      originStore.upsertSkySlot(
        starKey,
        sky.x,
        sky.y,
        sky.z,
        starRgb[0],
        starRgb[1],
        starRgb[2],
        sizePx,
        lod.spriteAlpha,
        1
      );
    }
  }, 2);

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
    radiusLabel:
      spec.isBlackHole || spec.isSMBH ? 'Event Horizon' : `${(spec.star.radius || 1).toFixed(2)} R☉`,
    tempK: spec.star.Teff,
    badges: starBadges.length > 0 ? starBadges : undefined,
  };

  const starPicking = useSpatialPicking<SelectedMapEntity>({
    getId: () => starKey,
    enableEnterKey: false,
    onHover: (hit) => onHoverBody(hit ? hoverPayload : null),
    onSelect: (hit) => onSelectEntity(hit),
    onEnter: (hit) => onTrackEntity(hit),
  });

  const pickHandlers = {
    onPointerOver: (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      starPicking.reportHover(ent);
    },
    onPointerOut: () => starPicking.clearHover(),
    onPointerDown: (e: { stopPropagation: () => void; clientX: number; clientY: number }) => {
      e.stopPropagation();
      starPicking.handlePointerDown(e as never, ent);
    },
    onPointerUp: (e: { stopPropagation: () => void; clientX: number; clientY: number }) => {
      e.stopPropagation();
      starPicking.handlePointerUp(e as never, ent);
    },
    onDoubleClick: (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      starPicking.handleDoubleClick(e as never, ent);
    },
  };

  return (
    <group ref={rootGroupRef}>
      {/* Lightweight invisible pick proxy when distant star is culled into Pass 1 sky billboard */}
      <mesh
        ref={pickMeshRef}
        visible={false}
        geometry={UNIT_SPHERE_PICK}
        scale={Math.max(spec.visualRadius * 1.4, 0.45)}
        {...pickHandlers}
      >
        <meshBasicMaterial transparent opacity={0} colorWrite={false} depthWrite={false} />
      </mesh>

      <group ref={visualGroupRef}>
        {isCompactLens ? (
          <BlackHoleLensed3D
            spec={spec}
            isPlaying={isPlaying}
            dilationFactorRef={dilationFactorRef}
            hoverPayload={hoverPayload}
            onHoverBody={onHoverBody}
            onSelectEntity={onSelectEntity}
            onTrackEntity={onTrackEntity}
          />
        ) : (
          <group {...pickHandlers}>
            <mesh
              geometry={brownDwarfHandle ? UNIT_SPHERE_PLANET : UNIT_SPHERE_STAR}
              scale={spec.visualRadius}
              material={brownDwarfHandle ? brownDwarfHandle.material : starHandle.material}
            />
            <group ref={detailGroupRef}>
              <mesh
                geometry={UNIT_SPHERE_MED}
                scale={spec.visualRadius * (spec.isBrownDwarf ? 1.38 : 2.65)}
                material={coronaHandle.material}
                raycast={NOOP_RAYCAST}
              />
              <sprite
                scale={spec.visualRadius * (spec.isBrownDwarf ? 2.6 : 4.8)}
                material={glowSpriteHandle.material}
                raycast={NOOP_RAYCAST}
              />
              {spec.isNeutron && (
                <RelativisticJetCones3D
                  mode="pulsar"
                  visualRadius={spec.visualRadius}
                  isPlaying={isPlaying}
                  seed={spec.jetSeed}
                />
              )}
            </group>
          </group>
        )}
      </group>

      {spec.hasLight && (
        <pointLight
          color={spec.colorHex}
          intensity={spec.isBrownDwarf ? 0.85 : 2.6}
          distance={480}
          decay={0.2}
        />
      )}
    </group>
  );
};
