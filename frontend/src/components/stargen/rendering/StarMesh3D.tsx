/**
 * WebGPU TSL stellar photosphere, brown dwarf, corona, glow sprite, pulsar jets,
 * and lensed black hole node renderer for SystemScene3D.
 */

import React, { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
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
  type HoveredSystemBody,
  UNIT_SPHERE_MED,
  UNIT_SPHERE_PLANET,
  UNIT_SPHERE_STAR,
} from './systemSceneShared';
import { NOOP_RAYCAST, useSpatialPicking } from '../../../core/rendering/useSpatialPicking';

export const StarMesh3D: React.FC<{
  spec: System3DStarSpec;
  isPlaying: boolean;
  dilationFactorRef?: React.MutableRefObject<number>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectEntity: (entity: SelectedMapEntity) => void;
  onTrackEntity: (entity: SelectedMapEntity) => void;
}> = ({ spec, isPlaying, dilationFactorRef, onHoverBody, onSelectEntity, onTrackEntity }) => {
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

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    starHandle.uniforms.time.value += dt;
    if (brownDwarfHandle) brownDwarfHandle.uniforms.time.value += dt;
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
    radiusLabel:
      spec.isBlackHole || spec.isSMBH ? 'Event Horizon' : `${(spec.star.radius || 1).toFixed(2)} R☉`,
    tempK: spec.star.Teff,
    badges: starBadges.length > 0 ? starBadges : undefined,
  };

  const starId = `s:${spec.starIdx}`;
  const starPicking = useSpatialPicking<SelectedMapEntity>({
    getId: () => starId,
    enableEnterKey: false,
    onHover: (hit) => onHoverBody(hit ? hoverPayload : null),
    onSelect: (hit) => onSelectEntity(hit),
    onEnter: (hit) => onTrackEntity(hit),
  });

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
        starPicking.reportHover(ent);
      }}
      onPointerOut={() => starPicking.clearHover()}
      onPointerDown={(e) => {
        e.stopPropagation();
        starPicking.handlePointerDown(e, ent);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        starPicking.handlePointerUp(e, ent);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        starPicking.handleDoubleClick(e, ent);
      }}
    >
      <mesh
        geometry={brownDwarfHandle ? UNIT_SPHERE_PLANET : UNIT_SPHERE_STAR}
        scale={spec.visualRadius}
        material={brownDwarfHandle ? brownDwarfHandle.material : starHandle.material}
      />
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
