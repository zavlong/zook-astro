/**
 * Zook Astro — Pure 3D Star System Layout, Orbit & Belt Generator
 *
 * Pure generation layer: ZERO Three.js, ZERO React, ZERO DOM dependencies.
 * Transforms renderer-agnostic `RealisticStarSystemResult` into deterministic
 * 3D Keplerian orbital paths, disciplined hierarchical multi-star separations,
 * and strictly exterior P-type circumbinary zones.
 */

import type {
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { getStarSpectralPalette } from '../../../core/data/starPaletteData';
import type {
  System3DBlueprint,
  System3DScaleMode,
  System3DSplitKinematic,
  System3DStarSpec,
  System3DZoneSpec,
} from './system3DTypes';
import {
  GAME_SUN_VISUAL_RADIUS,
  auToSceneRadius,
  bodyEarthRadiiToScene,
  buildOrbitLinePositions,
  clamp3D,
  getSplitAngularVel,
  getStarPhysicalEarthRadii,
  hashString,
  isStarBlackHole,
  normalizePairKey,
  parseZoneAnchor,
} from './system3DMath';
import { buildZoneSpec } from './system3DZoneBuilder';

export type {
  System3DScaleMode,
  System3DStarSpec,
  System3DMoonSpec,
  System3DPlanetSpec,
  System3DBeltSpec,
  System3DZoneSpec,
  System3DSplitKinematic,
  System3DBlueprint,
} from './system3DTypes';

export {
  auToSceneRadius,
  sceneRadiusToAU,
  scenePointToAU,
  auPointToScene,
  solveKeplerE,
  sampleOrbitPoint3D,
  buildOrbitLinePositions,
  buildBeltCloudBuffers,
  evaluateBlueprintCenters3D,
  evaluateZoneAndStarCenters3D,
} from './system3DMath';

/**
 * Builds the complete hierarchical static blueprint for the 3D Star System Orrery.
 */
export function buildSystem3DBlueprint(
  systemResult: RealisticStarSystemResult,
  scaleMode: System3DScaleMode = 'true'
): System3DBlueprint {
  const sysSeed = hashString(systemResult.step1?.id || systemResult.step1?.name || 'system');
  const systemName = (systemResult.step1?.name || 'System').trim();
  const hStars = systemResult.hierarchy?.stars || [];
  const isMultiStar = hStars.length > 1;
  const splits = systemResult.hierarchy?.splits || [];
  const rawZones = systemResult.zones || [];

  const maxStarREarth = Math.max(
    10,
    ...hStars.map((s) => {
      const { isBH, isSMBH } = isStarBlackHole(s);
      return getStarPhysicalEarthRadii(s, isBH, isSMBH);
    })
  );
  const linearBodyScale = clamp3D(3.5 / maxStarREarth, 0.0008, 0.0075);
  const sqrtBodyScale = clamp3D(8.0 / Math.sqrt(maxStarREarth), 0.08, 0.22);

  const stars: System3DStarSpec[] = hStars.map((star, idx) => {
    const { isBH, isSMBH } = isStarBlackHole(star);
    const sp = (star.spectralType || '').toLowerCase();
    const cat = (star.category || '').toLowerCase();
    const isNeutron =
      cat.includes('neutron') ||
      sp.includes('neutron') ||
      sp.includes('pulsar') ||
      sp.includes('psr');
    const starLabelUpper = (star.label || String.fromCharCode(65 + idx)).toUpperCase();
    const hasZoneDebris = (systemResult.zones || []).some((z) => {
      const titleUpper = (z.title || '').toUpperCase();
      const matchesStar = titleUpper.includes(`STAR ${starLabelUpper}`) || hStars.length === 1;
      return (
        matchesStar &&
        (z.bodies || []).some((b) => b.kind === 'belt' || b.kind === 'planet')
      );
    });
    const isAccretingBH =
      isSMBH || (isBH && (hStars.length > 1 || hasZoneDebris || (star.Teff || 0) >= 20000));
    const isWhiteDwarf =
      cat.includes('white dwarf') || sp.includes('white dwarf') || /^d[abcoqz]/i.test(sp);
    const starPal = getStarSpectralPalette(star);
    const isBrownDwarf = !isBH && !isSMBH && !isNeutron && !isWhiteDwarf && starPal.isBrownDwarf;
    return {
      starIdx: idx,
      label: star.label || String.fromCharCode(65 + idx),
      star,
      colorHex: isBrownDwarf ? starPal.baseHex : star.colorHex || '#fff4ea',
      visualRadius: bodyEarthRadiiToScene(
        getStarPhysicalEarthRadii(star, isBH, isSMBH),
        scaleMode,
        linearBodyScale,
        sqrtBodyScale,
        isBH || isNeutron,
        true
      ),
      isBlackHole: isBH,
      isSMBH,
      isAccretingBH,
      isNeutron,
      isWhiteDwarf,
      isBrownDwarf,
      jetSeed: (((sysSeed ^ (idx * 6151 + 97)) >>> 0) % 1000) / 10,
      bdBeltHex: starPal.penumbraHex,
      bdDeepBeltHex: starPal.umbraHex,
      bdCoreHex: starPal.coreHex,
      bdLimbHex: starPal.limbHex,
      bdSeed: (((sysSeed ^ (idx * 7919 + 131)) >>> 0) % 1000) / 10,
      hasLight: !isBH && !isSMBH,
    };
  });

  let maxBodyAU = 0;
  for (const z of rawZones) {
    for (const b of z.bodies || []) {
      if (b.a > maxBodyAU) maxBodyAU = b.a;
    }
  }
  const baseLinearAU = clamp3D(
    360 / Math.max(0.35, Math.min(45, maxBodyAU > 0 ? maxBodyAU : 10)),
    14.0,
    220.0
  );
  const maxStarVisualLinear = maxStarREarth * linearBodyScale;
  const maxStarAU = Math.max(0.003, maxStarREarth / 23454.8);
  const minStarSafeLinearAU = clamp3D((maxStarVisualLinear / maxStarAU) * 0.3, 14.0, 180.0);
  const linearUnitsPerAU = Math.max(baseLinearAU, minStarSafeLinearAU);

  const sqrtUnitsPerSqrtAU =
    scaleMode === 'game'
      ? (stars[0]?.visualRadius || GAME_SUN_VISUAL_RADIUS) * 20
      : clamp3D(
          240 / Math.sqrt(Math.max(0.25, Math.min(50, maxBodyAU > 0 ? maxBodyAU : 10))),
          32.0,
          145.0
        );

  const starMass = (lbl: string) =>
    Math.max(0.05, stars.find((s) => s.label.toUpperCase() === lbl)?.star.mass || 1.0);
  const starRadius = (lbl: string) =>
    stars.find((s) => s.label.toUpperCase() === lbl)?.visualRadius || 1.8;

  const builtZones: (System3DZoneSpec | null)[] = new Array(rawZones.length).fill(null);
  const starOuterExtent: Record<string, number> = {};
  const circZonesByPair = new Map<string, { zone: RealisticPlanetaryZone; zoneIdx: number }[]>();

  for (const s of stars) {
    starOuterExtent[s.label.toUpperCase()] = s.visualRadius + 2.2;
  }

  rawZones.forEach((zone, zoneIdx) => {
    const { kind, anchorKey } = parseZoneAnchor(zone);
    if (kind === 'circumbinary') {
      const list = circZonesByPair.get(anchorKey) || [];
      list.push({ zone, zoneIdx });
      circZonesByPair.set(anchorKey, list);
      return;
    }
    const sr = starRadius(anchorKey);
    const { spec, outerExtent } = buildZoneSpec(
      zone,
      zoneIdx,
      'star',
      anchorKey,
      sr + 3.2,
      sr,
      scaleMode,
      linearUnitsPerAU,
      sqrtUnitsPerSqrtAU,
      linearBodyScale,
      sqrtBodyScale,
      sysSeed,
      hStars,
      systemName,
      isMultiStar
    );
    builtZones[zoneIdx] = spec;
    starOuterExtent[anchorKey] = Math.max(starOuterExtent[anchorKey] || 0, outerExtent);
  });

  const pairEnclosedRadius: Record<string, number> = {};
  const splitKinematics: System3DSplitKinematic[] = [];
  let maxExtentScene = 28;

  const buildCircZonesForPair = (pairKey: string) => {
    const entries = circZonesByPair.get(pairKey);
    if (!entries || entries.length === 0) return;
    const normKey = normalizePairKey(pairKey);
    let minInnerR = (pairEnclosedRadius[normKey] ?? 18) + 10.0;
    for (const { zone, zoneIdx } of entries) {
      if (builtZones[zoneIdx]) continue;
      const { spec, outerExtent } = buildZoneSpec(
        zone,
        zoneIdx,
        'circumbinary',
        normKey,
        minInnerR,
        0,
        scaleMode,
        linearUnitsPerAU,
        sqrtUnitsPerSqrtAU,
        linearBodyScale,
        sqrtBodyScale,
        sysSeed,
        hStars,
        systemName,
        isMultiStar
      );
      builtZones[zoneIdx] = spec;
      pairEnclosedRadius[normKey] = Math.max(pairEnclosedRadius[normKey] || 0, outerExtent);
      minInnerR = outerExtent + 4.0;
    }
  };

  const makeSplit = (
    pairKey: string,
    parentBaryKey: string | null,
    c1Key: string,
    c2Key: string,
    m1: number,
    m2: number,
    R1: number,
    R2: number,
    aAU: number,
    initialAngle: number
  ): System3DSplitKinematic => {
    const mTot = Math.max(0.05, m1 + m2);
    const sepScene = Math.max(
      auToSceneRadius(aAU, scaleMode, linearUnitsPerAU, sqrtUnitsPerSqrtAU),
      R1 + R2 + 6.5
    );
    const r1Scene = sepScene * (m2 / mTot);
    const r2Scene = sepScene * (m1 / mTot);
    pairEnclosedRadius[pairKey] = Math.max(r1Scene + R1, r2Scene + R2);
    return {
      pair: pairKey,
      parentBaryKey,
      child1Key: c1Key,
      child2Key: c2Key,
      r1Scene,
      r2Scene,
      angularVel: getSplitAngularVel(aAU, mTot),
      initialAngle,
      orbit1Positions: buildOrbitLinePositions(r1Scene, 0, 0, 0, 0, 128),
      orbit2Positions: buildOrbitLinePositions(r2Scene, 0, 0, 0, 0, 128),
    };
  };

  if (stars.length === 1) {
    maxExtentScene = Math.max(maxExtentScene, starOuterExtent['A'] || 24);
  } else if (stars.length === 2 && splits[0]) {
    const sp = splits[0];
    const kAB = makeSplit(
      'AB',
      null,
      'A',
      'B',
      starMass('A'),
      starMass('B'),
      starOuterExtent['A'] || 4,
      starOuterExtent['B'] || 4,
      sp.a_AU,
      -0.28
    );
    splitKinematics.push(kAB);
    buildCircZonesForPair('AB');
    maxExtentScene = Math.max(maxExtentScene, pairEnclosedRadius['AB'] || 30);
  } else if (stars.length === 3 && splits.length >= 2) {
    const outerSp = splits[0];
    const innerSp = splits[1];
    const mA = starMass('A');
    const mB = starMass('B');
    const mC = starMass('C');

    if (outerSp.pair === 'AB + C') {
      const kAB = makeSplit(
        'AB',
        'AB',
        'A',
        'B',
        mA,
        mB,
        starOuterExtent['A'] || 4,
        starOuterExtent['B'] || 4,
        innerSp.a_AU,
        1.15
      );
      buildCircZonesForPair('AB');
      const kOuter = makeSplit(
        'ABC',
        null,
        'AB',
        'C',
        mA + mB,
        mC,
        pairEnclosedRadius['AB'] || 14,
        starOuterExtent['C'] || 4,
        outerSp.a_AU,
        -0.18
      );
      splitKinematics.push(kOuter, kAB);
      buildCircZonesForPair('ABC');
      maxExtentScene = Math.max(maxExtentScene, pairEnclosedRadius['ABC'] || 40);
    } else {
      const kBC = makeSplit(
        'BC',
        'BC',
        'B',
        'C',
        mB,
        mC,
        starOuterExtent['B'] || 4,
        starOuterExtent['C'] || 4,
        innerSp.a_AU,
        1.15
      );
      buildCircZonesForPair('BC');
      const kOuter = makeSplit(
        'ABC',
        null,
        'A',
        'BC',
        mA,
        mB + mC,
        starOuterExtent['A'] || 4,
        pairEnclosedRadius['BC'] || 14,
        outerSp.a_AU,
        -0.18
      );
      splitKinematics.push(kOuter, kBC);
      buildCircZonesForPair('ABC');
      maxExtentScene = Math.max(maxExtentScene, pairEnclosedRadius['ABC'] || 40);
    }
  } else if (stars.length >= 4 && splits.length >= 3) {
    const outerSp = splits[0];
    const spAB = splits[1];
    const spCD = splits[2];
    const mA = starMass('A');
    const mB = starMass('B');
    const mC = starMass('C');
    const mD = starMass('D');

    const kAB = makeSplit(
      'AB',
      'AB',
      'A',
      'B',
      mA,
      mB,
      starOuterExtent['A'] || 4,
      starOuterExtent['B'] || 4,
      spAB.a_AU,
      1.1
    );
    buildCircZonesForPair('AB');

    const kCD = makeSplit(
      'CD',
      'CD',
      'C',
      'D',
      mC,
      mD,
      starOuterExtent['C'] || 4,
      starOuterExtent['D'] || 4,
      spCD.a_AU,
      -1.1
    );
    buildCircZonesForPair('CD');

    const kOuter = makeSplit(
      'ABCD',
      null,
      'AB',
      'CD',
      mA + mB,
      mC + mD,
      pairEnclosedRadius['AB'] || 14,
      pairEnclosedRadius['CD'] || 14,
      outerSp.a_AU,
      -0.15
    );
    splitKinematics.push(kOuter, kAB, kCD);
    buildCircZonesForPair('ABCD');
    maxExtentScene = Math.max(maxExtentScene, pairEnclosedRadius['ABCD'] || 50);
  }

  rawZones.forEach((zone, zoneIdx) => {
    if (builtZones[zoneIdx]) return;
    const { anchorKey } = parseZoneAnchor(zone);
    const minInnerR = (pairEnclosedRadius[anchorKey] ?? maxExtentScene) + 10.0;
    const { spec, outerExtent } = buildZoneSpec(
      zone,
      zoneIdx,
      'circumbinary',
      anchorKey,
      minInnerR,
      0,
      scaleMode,
      linearUnitsPerAU,
      sqrtUnitsPerSqrtAU,
      linearBodyScale,
      sqrtBodyScale,
      sysSeed,
      hStars,
      systemName,
      isMultiStar
    );
    builtZones[zoneIdx] = spec;
    maxExtentScene = Math.max(maxExtentScene, outerExtent);
  });

  const zones = builtZones.filter((z): z is System3DZoneSpec => z !== null);
  const defaultCameraDistance =
    scaleMode === 'game'
      ? clamp3D(Math.min(maxExtentScene * 1.15, sqrtUnitsPerSqrtAU * 4.5), 48, 250)
      : clamp3D(maxExtentScene * 1.15, 36, 1400);

  return {
    scaleMode,
    stars,
    zones,
    splitKinematics,
    defaultCameraDistance,
    maxExtentScene,
    linearUnitsPerAU,
    sqrtUnitsPerSqrtAU,
  };
}
