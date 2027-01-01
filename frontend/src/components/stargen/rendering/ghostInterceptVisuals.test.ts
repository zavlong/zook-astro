import { describe, expect, it } from 'vitest';
import {
  buildOrbitLinePositions,
  sampleOrbitPoint3D,
  type System3DBlueprint,
  type System3DPlanetSpec,
} from '../generation/system3DLayoutGen';
import {
  ORBIT_TUBE_RADIAL_SEGMENTS,
  buildOrbitCylinderGeometry,
  createGhostPlanetRig,
  createOrbitArcCylinderGeometry,
  evaluatePlanetInterceptScenePos,
  findPlanetSpecByKey,
  updateOrbitArcCylinderGeometry,
} from './ghostInterceptVisuals';

function makePlanetSpec(overrides: Partial<System3DPlanetSpec> = {}): System3DPlanetSpec {
  return {
    zoneIdx: 0,
    bodyIdx: 2,
    planetIndexInZone: 2,
    planet: {} as System3DPlanetSpec['planet'],
    label: 'Mars',
    orbitRadiusScene: 18,
    ecc: 0.093,
    incDeg: 1.85,
    omegaNodeDeg: 49.5,
    argPeriDeg: 286.5,
    initialMeanAnomaly: 0.4,
    angularSpeedRadPerYr: 3.34,
    axialTiltRad: 0.44,
    rotationSpeedRadPerSec: 0.1,
    isTidallyLocked: false,
    visualRadius: 0.65,
    baseColorHex: '#c86a42',
    secondColorHex: '#8d4329',
    oceanColorHex: '#000000',
    iceCapColorHex: '#f0f0f0',
    cloudColorHex: '#ffffff',
    cloudOpacity: 0,
    oceanCoverage: 0,
    isIcyWorld: false,
    isIceGiant: false,
    isSupercritical: false,
    gasFrac: 0,
    iceFrac: 0,
    rockFrac: 1,
    hasOcean: false,
    hasLava: false,
    hasClouds: false,
    atmosphereColorHex: '#e0a080',
    atmosphereOpacity: 0.2,
    hasRings: false,
    ringInnerRadius: 0,
    ringOuterRadius: 0,
    ringColorHex: '#ffffff',
    ringOpacity: 0,
    isHabitable: false,
    habitableKind: 'none',
    orbitPositions: buildOrbitLinePositions(18, 0.093, 1.85, 49.5, 286.5, 32),
    moons: [],
    seed: 42,
    ...overrides,
  };
}

describe('ghostInterceptVisuals', () => {
  it('extrudes orbit segments into an exact ribbon geometry with finite coordinates', () => {
    const orbitPositions = buildOrbitLinePositions(18, 0.093, 1.85, 49.5, 286.5, 32);
    const halfHeight = 1.25;
    const geo = buildOrbitCylinderGeometry(orbitPositions, halfHeight);
    const pos = geo.getAttribute('position');

    const expectedVertices = (orbitPositions.length / 6) * 6;
    expect(pos.count).toBe(expectedVertices);

    let minY = Infinity;
    let maxY = -Infinity;
    let segMinDiff = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
      expect(Number.isFinite(z)).toBe(true);
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }

    // Check vertical span of the first extruded segment equals exactly 2 * halfHeight
    const baseY0 = orbitPositions[1];
    const quadYMin = Math.min(pos.getY(0), pos.getY(5));
    const quadYMax = Math.max(pos.getY(0), pos.getY(5));
    segMinDiff = quadYMax - quadYMin;
    expect(quadYMin).toBeCloseTo(baseY0 - halfHeight, 5);
    expect(quadYMax).toBeCloseTo(baseY0 + halfHeight, 5);
    expect(segMinDiff).toBeCloseTo(2 * halfHeight, 5);
    expect(maxY - minY).toBeGreaterThanOrEqual(2 * halfHeight - 1e-5);

    geo.dispose();
  });

  it('falls back to a 64-segment circular ribbon when orbitPositions is missing or empty', () => {
    const geo = buildOrbitCylinderGeometry(new Float32Array(0), 0.75, 10);
    const pos = geo.getAttribute('position');
    expect(pos.count).toBe(64 * 6);
    expect(pos.getY(0)).toBeCloseTo(-0.75, 5);
    expect(pos.getY(5)).toBeCloseTo(0.75, 5);
    expect(Math.hypot(pos.getX(0), pos.getZ(0))).toBeCloseTo(10, 4);
    geo.dispose();
  });

  it('matches sampleOrbitPoint3D exactly at arrivalTimeMonths', () => {
    const spec = makePlanetSpec();
    const arrivalTimeMonths = 18.5;
    const got = evaluatePlanetInterceptScenePos(spec, arrivalTimeMonths);
    const expected = sampleOrbitPoint3D(
      spec.orbitRadiusScene,
      spec.ecc,
      spec.incDeg,
      spec.omegaNodeDeg,
      spec.argPeriDeg,
      spec.initialMeanAnomaly + spec.angularSpeedRadPerYr * (arrivalTimeMonths / 12)
    );
    expect(got[0]).toBeCloseTo(expected[0], 6);
    expect(got[1]).toBeCloseTo(expected[1], 6);
    expect(got[2]).toBeCloseTo(expected[2], 6);
  });

  it('resolves both planet keys and moon keys to the parent planet spec', () => {
    const mars = makePlanetSpec({ zoneIdx: 0, bodyIdx: 3, label: 'Mars' });
    const blueprint = {
      scaleMode: 'game',
      stars: [],
      zones: [
        {
          zoneIdx: 0,
          title: 'Sol',
          hostStarLabel: 'A',
          kind: 'star',
          anchorKey: 'A',
          hzInnerScene: 1,
          hzOuterScene: 2,
          ammoniaHzInnerScene: 3,
          ammoniaHzOuterScene: 4,
          snowLineScene: 5,
          planets: [mars],
          belts: [],
        },
      ],
      splitKinematics: [],
      defaultCameraDistance: 50,
      maxExtentScene: 100,
      linearUnitsPerAU: 10,
      sqrtUnitsPerSqrtAU: 10,
    } as System3DBlueprint;

    expect(findPlanetSpecByKey(blueprint, 'p:0:3')).toBe(mars);
    expect(findPlanetSpecByKey(blueprint, 'm:0:3:1')).toBe(mars);
    expect(findPlanetSpecByKey(blueprint, 'p:0:99')).toBeNull();
    expect(findPlanetSpecByKey(blueprint, 's:0')).toBeNull();
    expect(findPlanetSpecByKey(blueprint, null)).toBeNull();
  });

  it('creates a non-pickable ghost planet rig with opacity scaling', () => {
    const rig = createGhostPlanetRig();
    expect(rig.group.visible).toBe(false);
    expect(rig.group.children.length).toBe(3);

    rig.setAppearance('#4aa3ff', 1.4, 0.5);
    expect(rig.group.scale.x).toBeCloseTo(1.4, 5);
    expect(rig.coreMat.opacity).toBeCloseTo(0.14, 5);
    expect(rig.wireMat.opacity).toBeCloseTo(0.17, 5);
    expect(rig.ringMat.opacity).toBeCloseTo(0.39, 5);
    expect(rig.coreMat.depthWrite).toBe(false);
    expect(rig.wireMat.depthWrite).toBe(false);
    expect(rig.ringMat.depthWrite).toBe(false);

    rig.dispose();
  });

  it('sweeps a true 3D circular transparent tube from now to the ghost planet intercept', () => {
    const spec = makePlanetSpec({ angularSpeedRadPerYr: Math.PI * 2 }); // 1 orbit per 12 months
    const geo = createOrbitArcCylinderGeometry();
    const tubeRadius = 0.72;
    const ok = updateOrbitArcCylinderGeometry(geo, spec, 2, 5, tubeRadius); // 0.25 orbit

    expect(ok).toBe(true);
    const ringVerts = ORBIT_TUBE_RADIAL_SEGMENTS * 6;
    expect(geo.drawRange.count).toBeGreaterThan(0);
    expect(geo.drawRange.count % ringVerts).toBe(0);

    const pos = geo.getAttribute('position');
    const startCenter = evaluatePlanetInterceptScenePos(spec, 2);
    const endCenter = evaluatePlanetInterceptScenePos(spec, 5);

    // Every vertex on the first ring (triangle vertex a = k*6) sits at exact radius from startCenter
    let startMinY = Infinity;
    let startMaxY = -Infinity;
    let startMinXZ = Infinity;
    let startMaxXZ = -Infinity;
    for (let k = 0; k < ORBIT_TUBE_RADIAL_SEGMENTS; k++) {
      const idx = k * 6;
      const vx = pos.getX(idx);
      const vy = pos.getY(idx);
      const vz = pos.getZ(idx);
      const dx = vx - startCenter[0];
      const dy = vy - startCenter[1];
      const dz = vz - startCenter[2];
      expect(Math.hypot(dx, dy, dz)).toBeCloseTo(tubeRadius, 4);
      startMinY = Math.min(startMinY, dy);
      startMaxY = Math.max(startMaxY, dy);
      const rXZ = Math.hypot(dx, dz);
      startMinXZ = Math.min(startMinXZ, rXZ);
      startMaxXZ = Math.max(startMaxXZ, rXZ);

      // Verify outward-facing CCW triangle normal for triangle (a, d, b)
      const ux = pos.getX(idx + 1) - vx;
      const uy = pos.getY(idx + 1) - vy;
      const uz = pos.getZ(idx + 1) - vz;
      const wx = pos.getX(idx + 2) - vx;
      const wy = pos.getY(idx + 2) - vy;
      const wz = pos.getZ(idx + 2) - vz;
      const nx = uy * wz - uz * wy;
      const ny = uz * wx - ux * wz;
      const nz = ux * wy - uy * wx;
      expect(nx * dx + ny * dy + nz * dz).toBeGreaterThan(0);
    }
    // True 3D circular cross-section spans both vertical (Y) and horizontal (XZ) axes
    expect(startMaxY - startMinY).toBeGreaterThan(tubeRadius * 1.8);
    expect(startMaxXZ - startMinXZ).toBeGreaterThan(tubeRadius * 0.8);

    // Every vertex on the final ring (triangle vertex b = base + 2) sits at exact radius from endCenter
    const lastRingBase = geo.drawRange.count - ringVerts;
    for (let k = 0; k < ORBIT_TUBE_RADIAL_SEGMENTS; k++) {
      const idx = lastRingBase + k * 6 + 2;
      const dist = Math.hypot(
        pos.getX(idx) - endCenter[0],
        pos.getY(idx) - endCenter[1],
        pos.getZ(idx) - endCenter[2]
      );
      expect(dist).toBeCloseTo(tubeRadius, 4);
    }

    geo.dispose();
  });

  it('strips complete extra revolutions for multi-orbit transfers', () => {
    const spec = makePlanetSpec({ angularSpeedRadPerYr: Math.PI * 2 }); // 1 orbit per 12 months
    const geoShort = createOrbitArcCylinderGeometry();
    const geoMulti = createOrbitArcCylinderGeometry();
    const r = 0.65;

    expect(updateOrbitArcCylinderGeometry(geoShort, spec, 0, 3, r)).toBe(true); // 0.25 orbit
    expect(updateOrbitArcCylinderGeometry(geoMulti, spec, 0, 15, r)).toBe(true); // 1.25 orbits

    expect(geoMulti.drawRange.count).toBe(geoShort.drawRange.count);
    const pShort = geoShort.getAttribute('position');
    const pMulti = geoMulti.getAttribute('position');
    const lastIdx = geoShort.drawRange.count - ORBIT_TUBE_RADIAL_SEGMENTS * 6 + 2;
    expect(pMulti.getX(0)).toBeCloseTo(pShort.getX(0), 5);
    expect(pMulti.getY(0)).toBeCloseTo(pShort.getY(0), 5);
    expect(pMulti.getZ(0)).toBeCloseTo(pShort.getZ(0), 5);
    expect(pMulti.getX(lastIdx)).toBeCloseTo(pShort.getX(lastIdx), 5);
    expect(pMulti.getY(lastIdx)).toBeCloseTo(pShort.getY(lastIdx), 5);
    expect(pMulti.getZ(lastIdx)).toBeCloseTo(pShort.getZ(lastIdx), 5);

    geoShort.dispose();
    geoMulti.dispose();
  });

  it('collapses draw range when arrival time is at or before current time', () => {
    const spec = makePlanetSpec();
    const geo = createOrbitArcCylinderGeometry();
    expect(updateOrbitArcCylinderGeometry(geo, spec, 10, 10, 0.7)).toBe(false);
    expect(geo.drawRange.count).toBe(0);
    expect(updateOrbitArcCylinderGeometry(geo, spec, 12, 8, 0.7)).toBe(false);
    expect(geo.drawRange.count).toBe(0);
    geo.dispose();
  });

  it('preserves negative sweep direction for retrograde orbits', () => {
    const spec = makePlanetSpec({ angularSpeedRadPerYr: -Math.PI * 2 }); // retrograde 1 orbit / 12 mo
    const geo = createOrbitArcCylinderGeometry();
    const r = 0.65;
    expect(updateOrbitArcCylinderGeometry(geo, spec, 1, 16, r)).toBe(true); // -1.25 -> -0.25

    const pos = geo.getAttribute('position');
    const startCenter = evaluatePlanetInterceptScenePos(spec, 1);
    const endCenter = evaluatePlanetInterceptScenePos(spec, 16);
    const lastIdx = geo.drawRange.count - ORBIT_TUBE_RADIAL_SEGMENTS * 6 + 2;

    expect(
      Math.hypot(
        pos.getX(0) - startCenter[0],
        pos.getY(0) - startCenter[1],
        pos.getZ(0) - startCenter[2]
      )
    ).toBeCloseTo(r, 4);
    expect(
      Math.hypot(
        pos.getX(lastIdx) - endCenter[0],
        pos.getY(lastIdx) - endCenter[1],
        pos.getZ(lastIdx) - endCenter[2]
      )
    ).toBeCloseTo(r, 4);
    geo.dispose();
  });
});
