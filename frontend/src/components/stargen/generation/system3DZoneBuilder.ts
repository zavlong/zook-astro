/**
 * Pure zone builder for 3D Star System blueprints (planets, moons, belts, HZ rings).
 */

import type { RealisticPlanetaryZone } from '../../../core/data/starSystemData';
import { getMoonVisualColor, getPlanetVisualColor } from '../../../core/data/starSystemHelpers';
import type { RealisticStarNode } from '../../../types/astrophysics';
import { derivePlanetarySurfaceVisualPalette } from '../surface/surfaceGenMath';
import {
  getMoonAngularVelRadPerYr,
  getZoneBodyAngularVelRadPerYr,
  keplerAngularVelRadPerYr,
} from '../math/kepler';
import type {
  System3DBeltSpec,
  System3DMoonSpec,
  System3DPlanetSpec,
  System3DScaleMode,
  System3DZoneSpec,
} from './system3DTypes';
import {
  auToSceneRadius,
  bodyEarthRadiiToScene,
  buildBeltCloudBuffers,
  buildOrbitLinePositions,
  clamp3D,
  mulberry32,
  planetIndexToLetter,
} from './system3DMath';

export function buildZoneSpec(
  zone: RealisticPlanetaryZone,
  zoneIdx: number,
  kind: 'star' | 'circumbinary',
  anchorKey: string,
  minInnerR: number,
  hostRadius: number,
  scaleMode: System3DScaleMode,
  linearUnitsPerAU: number,
  sqrtUnitsPerSqrtAU: number,
  linearBodyScale: number,
  sqrtBodyScale: number,
  sysSeed: number,
  hStars: RealisticStarNode[],
  systemName: string,
  isMultiStar: boolean
): { spec: System3DZoneSpec; outerExtent: number } {
  const hostStarLabel =
    zone.starLabel || (zone.title.startsWith('Star ') ? zone.title.charAt(5) : 'A');
  const rawBodies = zone.bodies || [];
  const firstBodyA = rawBodies.reduce(
    (mn, b) => (b.a > 0 && b.a < mn ? b.a : mn),
    zone.a_in > 0 ? zone.a_in : Infinity
  );
  const aRefAU =
    kind === 'circumbinary'
      ? Math.max(
          0.01,
          Math.min(zone.a_in || firstBodyA || 0.5, Number.isFinite(firstBodyA) ? firstBodyA : 0.5)
        )
      : 0;
  const aRefScene =
    kind === 'circumbinary'
      ? auToSceneRadius(aRefAU, scaleMode, linearUnitsPerAU, sqrtUnitsPerSqrtAU)
      : 0;

  const mapRadius = (aAU: number): number => {
    const base = auToSceneRadius(aAU, scaleMode, linearUnitsPerAU, sqrtUnitsPerSqrtAU);
    if (kind === 'circumbinary') {
      return Math.max(base, minInnerR + Math.max(0, base - aRefScene));
    }
    return Math.max(
      scaleMode === 'true' || scaleMode === 'game'
        ? hostRadius + 0.35
        : scaleMode === 'sqrt'
          ? hostRadius + 1.2
          : minInnerR,
      base
    );
  };

  const lum = Math.max(1e-4, zone.lum || 1);
  const sqrtLum = Math.sqrt(lum);
  const hzInAU = Math.max(0.01, 0.85 * sqrtLum);
  const hzOutAU = Math.max(0.02, 1.65 * sqrtLum);
  const nh3InAU = Math.max(0.02, 1.7 * sqrtLum);
  const nh3OutAU = Math.max(0.04, 4.2 * sqrtLum);
  const snowAU = Math.max(0.02, zone.a_snow || 2.7 * sqrtLum);

  let hzInnerScene = 0;
  let hzOuterScene = 0;
  if (!(kind === 'circumbinary' && hzOutAU < (zone.a_in || 0) * 0.85)) {
    hzInnerScene = mapRadius(hzInAU);
    hzOuterScene = mapRadius(hzOutAU);
    if (kind === 'circumbinary') {
      hzInnerScene = Math.max(minInnerR - 1.5, hzInnerScene);
      hzOuterScene = Math.max(hzInnerScene + 1.2, hzOuterScene);
    } else if (hzOuterScene < hzInnerScene + 0.45) {
      hzOuterScene = hzInnerScene + 0.45;
    }
  }

  let ammoniaHzInnerScene = 0;
  let ammoniaHzOuterScene = 0;
  if (!(kind === 'circumbinary' && nh3OutAU < (zone.a_in || 0) * 0.85)) {
    ammoniaHzInnerScene = mapRadius(nh3InAU);
    ammoniaHzOuterScene = mapRadius(nh3OutAU);
    if (kind === 'circumbinary') {
      ammoniaHzInnerScene = Math.max(minInnerR - 1.5, ammoniaHzInnerScene);
      ammoniaHzOuterScene = Math.max(ammoniaHzInnerScene + 1.2, ammoniaHzOuterScene);
    } else if (ammoniaHzOuterScene < ammoniaHzInnerScene + 0.45) {
      ammoniaHzOuterScene = ammoniaHzInnerScene + 0.45;
    }
    if (hzOuterScene > 0 && ammoniaHzInnerScene < hzOuterScene + 0.08) {
      ammoniaHzInnerScene = hzOuterScene + 0.08;
      if (ammoniaHzOuterScene < ammoniaHzInnerScene + 0.45) {
        ammoniaHzOuterScene = ammoniaHzInnerScene + 0.45;
      }
    }
  }

  let snowLineScene = 0;
  if (!(kind === 'circumbinary' && snowAU < (zone.a_in || 0) * 0.85)) {
    snowLineScene = mapRadius(snowAU);
  }

  const indexedBodies = rawBodies
    .map((body, bodyIdx) => ({ body, bodyIdx }))
    .sort((a, b) => (a.body.a || 0) - (b.body.a || 0));

  const planets: System3DPlanetSpec[] = [];
  const belts: System3DBeltSpec[] = [];
  const isTrueScale = scaleMode === 'true';
  const isGameScale = scaleMode === 'game';
  const isSqrtScale = scaleMode === 'sqrt';
  let prevReach =
    kind === 'circumbinary'
      ? minInnerR - 1.5
      : hostRadius + (isTrueScale || isGameScale ? 0.35 : isSqrtScale ? 1.0 : 1.4);
  let outerExtent = Math.max(hostRadius + 2.2, kind === 'circumbinary' ? minInnerR : 0);
  let pCounter = 0;

  for (const { body, bodyIdx } of indexedBodies) {
    if (body.kind === 'belt') {
      const mappedA = mapRadius(body.a);
      const wScene = clamp3D(mappedA * 0.075, 0.9, 3.8);
      const aScene = Math.max(mappedA, prevReach + wScene * 0.5 + 1.2);
      const isIcy =
        body.role.toLowerCase().includes('kuiper') ||
        body.role.toLowerCase().includes('icy') ||
        body.a >= (zone.a_snow || 2.7);
      const buf = buildBeltCloudBuffers(
        aScene,
        wScene,
        body.incDeg || 0,
        (sysSeed ^ (zoneIdx * 7919 + bodyIdx * 104729)) >>> 0,
        isIcy
      );
      belts.push({
        zoneIdx,
        bodyIdx,
        belt: body,
        label: body.role || (isIcy ? 'Kuiper Belt' : 'Asteroid Belt'),
        ...buf,
        angularSpeedRadPerYr: keplerAngularVelRadPerYr(body.a, zone.mass || 1),
        isIcy,
      });
      prevReach = Math.max(prevReach, aScene + wScene * 0.5);
      outerExtent = Math.max(outerExtent, aScene + wScene * 0.5 + 0.8);
      continue;
    }

    pCounter++;
    const pRand = mulberry32((sysSeed ^ (zoneIdx * 4099 + bodyIdx * 2654435761)) >>> 0);
    const palette = derivePlanetarySurfaceVisualPalette(body, null, zone, hStars);
    const rEarth = Math.max(0.15, body.radiusEarth || 1);
    const isGiantVisual =
      palette.isGasGiant ||
      palette.isIceGiant ||
      palette.isSupercritical ||
      (body.gasFrac ?? 0) >= 0.15;
    const visualRadius = bodyEarthRadiiToScene(
      rEarth,
      scaleMode,
      linearBodyScale,
      sqrtBodyScale
    );

    const hasRings = Boolean(body.ringSystem || body.rings);
    const ringInnerRp = clamp3D(body.ringSystem?.innerRadiusRp ?? 1.42, 1.15, 2.20);
    const ringOuterRp = Math.max(
      ringInnerRp + 0.20,
      clamp3D(body.ringSystem?.outerRadiusRp ?? 2.35, 1.40, 3.40)
    );
    const ringOuterRadius = visualRadius * ringOuterRp;
    const ringIce = body.ringSystem?.iceFrac ?? 0.6;
    const ringColorHex =
      ringIce > 0.55 ? '#cbd5e1' : ringIce > 0.25 ? '#d6c3a5' : '#94a3b8';

    const moons: System3DMoonSpec[] = (body.moons || []).slice(0, 6).map((moon, moonIdx) => {
      const mRand = mulberry32((sysSeed ^ (zoneIdx * 997 + bodyIdx * 131 + moonIdx * 8191)) >>> 0);
      const mPalette = derivePlanetarySurfaceVisualPalette(body, moon, zone, hStars);
      const moonREarth =
        moon.radiusKm > 0 ? moon.radiusKm / 6371 : Math.max(0.005, moon.radiusEarth || 0.2);
      const mRad = bodyEarthRadiiToScene(
        moonREarth,
        scaleMode,
        linearBodyScale,
        sqrtBodyScale
      );
      const moonBaseR = hasRings
        ? ringOuterRadius +
          Math.max(isTrueScale ? 0.04 : 0.18, visualRadius * (isTrueScale ? 0.75 : 0.55))
        : visualRadius * (isTrueScale ? 2.4 : 1.9) + mRad * 1.8 + (isTrueScale ? 0.02 : 0.12);
      const moonStepR = Math.max(
        mRad * 3.0,
        visualRadius * (isTrueScale ? 1.45 : 0.75) + (isTrueScale ? 0.02 : 0.14)
      );
      // Enforce a minimum visual orbit-radius floor for close moons so they clear inflated meshes
      const moonFloorR = hasRings
        ? ringOuterRadius + mRad * 1.6 + 0.12
        : visualRadius * 2.1 + mRad * 1.6 + 0.15;
      const moonOrbitR = Math.max(moonBaseR + moonIdx * moonStepR, moonFloorR + moonIdx * moonStepR);
      return {
        zoneIdx,
        bodyIdx,
        moonIdx,
        moon,
        orbitRadiusScene: moonOrbitR,
        ecc: Math.max(0, Math.min(0.3, moon.e || 0)),
        incDeg: Math.max(-18, Math.min(18, moon.incDeg || (mRand() - 0.5) * 10)),
        omegaNodeDeg: mRand() * 360,
        argPeriDeg: mRand() * 360,
        initialMeanAnomaly: mRand() * Math.PI * 2,
        angularSpeedRadPerYr: getMoonAngularVelRadPerYr(moon, moonIdx),
        visualRadius: mRad,
        baseColorHex: mPalette.baseColorHex || getMoonVisualColor(moon),
        secondColorHex: mPalette.secondColorHex,
        oceanColorHex: mPalette.oceanColorHex,
        iceCapColorHex: mPalette.iceCapColorHex,
        cloudColorHex: mPalette.cloudColorHex,
        cloudOpacity: mPalette.cloudOpacity,
        oceanCoverage: mPalette.oceanCoverage,
        isIcyWorld: mPalette.isIcyWorld,
        isSupercritical: mPalette.isSupercritical,
        hasOcean: mPalette.hasOcean,
        hasLava: mPalette.hasLava,
        hasClouds: mPalette.hasClouds,
        atmosphereColorHex: mPalette.atmosphereColorHex,
        atmosphereOpacity: mPalette.atmosphereOpacity,
        orbitPositions: buildOrbitLinePositions(
          moonOrbitR,
          Math.max(0, Math.min(0.3, moon.e || 0)),
          Math.max(-18, Math.min(18, moon.incDeg || 0)),
          0,
          0,
          64
        ),
        seed: mRand() * 100,
      };
    });

    const moonMaxReach =
      moons.length > 0
        ? moons[moons.length - 1].orbitRadiusScene +
          moons[moons.length - 1].visualRadius +
          Math.max(0.04, visualRadius * 0.4)
        : hasRings
          ? ringOuterRadius + Math.max(0.04, visualRadius * 0.25)
          : visualRadius * 1.25 + 0.04;

    const ecc = Math.max(0, Math.min(0.65, body.e || 0));
    const periFactor = Math.max(0.18, 1 - ecc);
    const minPeriFromStar =
      hostRadius * (isTrueScale ? 1.85 : isSqrtScale ? 1.75 : 1.65) + visualRadius * 1.4;
    const minSemiMajorFromStar = minPeriFromStar / periFactor;

    const minClearance = Math.max(
      mapRadius(body.a),
      kind === 'circumbinary'
        ? minInnerR + visualRadius
        : Math.max(
            minSemiMajorFromStar,
            hostRadius +
              visualRadius +
              (isGameScale
                ? 0.6
                : isTrueScale
                  ? Math.max(0.15, visualRadius * 0.5)
                  : isSqrtScale
                    ? 1.2
                    : 2.4)
          ),
      prevReach +
        (isGameScale
          ? visualRadius + 0.4
          : isTrueScale
            ? Math.max(visualRadius, 0.04) + Math.max(0.12, visualRadius * 0.6)
            : isSqrtScale
              ? Math.max(visualRadius, 0.4) + 0.9
              : Math.max(visualRadius, 0.5) + 1.5)
    );
    const orbitRadiusScene = minClearance;
    prevReach = Math.max(
      prevReach,
      orbitRadiusScene +
        Math.min(
          moonMaxReach,
          isGameScale
            ? Math.max(visualRadius * 3, 2.2)
            : isTrueScale
              ? Math.max(visualRadius * 3, 0.6)
              : 2.6
        )
    );
    outerExtent = Math.max(outerExtent, orbitRadiusScene + moonMaxReach);

    const incDeg = Math.max(-25, Math.min(25, body.incDeg || 0));
    const omegaNodeDeg = body.omegaNodeDeg ?? pRand() * 360;
    const argPeriDeg = body.argPeriDeg ?? pRand() * 360;

    const bio = (body.hydrosphere?.biosphere || '').toLowerCase();
    const pClassLower = (body.planetClass || '').toLowerCase();
    const isAmmoniaSolvent =
      body.hydrosphere?.solvent === 'NH3-H2O' || pClassLower.includes('ammonia');
    const hasActiveBio =
      bio.length > 0 && bio !== 'none' && !bio.includes('barren') && !bio.includes('sterile');
    const habitableKind: 'none' | 'water' | 'ammonia' =
      palette.hasOcean && isAmmoniaSolvent
        ? 'ammonia'
        : palette.hasOcean &&
            (hasActiveBio || (body.surfaceTempK >= 220 && body.surfaceTempK <= 330))
          ? 'water'
          : 'none';
    const isHabitable = habitableKind !== 'none';

    const rawName = (body as { name?: string }).name?.trim();
    const letter = planetIndexToLetter(pCounter);
    const planetLabel =
      rawName ||
      (!isMultiStar
        ? `${systemName} ${letter}`
        : kind === 'circumbinary'
          ? `${systemName} ${anchorKey} ${letter}`
          : `${systemName} ${hostStarLabel} ${letter}`);

    const isTidallyLocked = Boolean(
      body.spinState?.toLowerCase().includes('locked') || body.spinState?.includes('1:1')
    );
    const spinSign = (body.rotationHours ?? 24) < 0 ? -1 : 1;

    planets.push({
      zoneIdx,
      bodyIdx,
      planetIndexInZone: pCounter,
      planet: body,
      label: planetLabel,
      orbitRadiusScene,
      ecc,
      incDeg,
      omegaNodeDeg,
      argPeriDeg,
      initialMeanAnomaly: pRand() * Math.PI * 2,
      angularSpeedRadPerYr: getZoneBodyAngularVelRadPerYr(body, zone.mass || 1),
      axialTiltRad: ((body.axialTiltDeg || 0) * Math.PI) / 180,
      rotationSpeedRadPerSec: isTidallyLocked
        ? 0
        : spinSign * clamp3D(8 / Math.max(6, Math.abs(body.rotationHours || 24)), 0.12, 1.4),
      isTidallyLocked,
      visualRadius,
      baseColorHex: palette.baseColorHex || getPlanetVisualColor(body),
      secondColorHex: palette.secondColorHex,
      oceanColorHex: palette.oceanColorHex,
      iceCapColorHex: palette.iceCapColorHex,
      cloudColorHex: palette.cloudColorHex,
      cloudOpacity: palette.cloudOpacity,
      oceanCoverage: palette.oceanCoverage,
      isIcyWorld: palette.isIcyWorld,
      isIceGiant: palette.isIceGiant,
      isSupercritical: palette.isSupercritical,
      gasFrac: isGiantVisual ? Math.max(body.gasFrac || 0, 0.2) : body.gasFrac || 0,
      iceFrac: body.iceFrac || 0,
      rockFrac: body.rockFrac || 0,
      hasOcean: palette.hasOcean,
      hasLava: palette.hasLava,
      hasClouds: palette.hasClouds,
      atmosphereColorHex: palette.atmosphereColorHex,
      atmosphereOpacity: palette.atmosphereOpacity,
      hasRings,
      ringInnerRadius: visualRadius * ringInnerRp,
      ringOuterRadius,
      ringColorHex,
      ringOpacity: clamp3D(
        0.14 + Math.sqrt(Math.min(2.2, body.ringSystem?.opticalDepth ?? 0.55)) * 0.52,
        0.14,
        0.92
      ),
      isHabitable,
      habitableKind,
      orbitPositions: buildOrbitLinePositions(
        orbitRadiusScene,
        ecc,
        incDeg,
        omegaNodeDeg,
        argPeriDeg,
        128
      ),
      moons,
      seed: pRand() * 100,
    });
  }

  return {
    spec: {
      zoneIdx,
      title: zone.title,
      hostStarLabel,
      kind,
      anchorKey,
      hzInnerScene,
      hzOuterScene,
      ammoniaHzInnerScene,
      ammoniaHzOuterScene,
      snowLineScene,
      planets,
      belts,
    },
    outerExtent,
  };
}
