import { describe, expect, it } from 'vitest';
import {
  detectSweptCollisions,
  sweptClosestPointOfApproach,
  type SweptBodyInput,
} from './collision';

describe('collision (radial broadphase + swept CPA CCD)', () => {
  it('prevents tunneling at extreme brachistochrone speeds (10 AU sweep onto 0.001 AU target)', () => {
    const ship: SweptBodyInput = {
      id: 'ship-fast',
      kind: 'ship',
      factionId: 'usa',
      targetId: 'mars',
      posPrev: { x: 0, y: 0, z: 0 },
      posNow: { x: 10, y: 0, z: 0 },
      radius: 0.0005,
    };
    const mars: SweptBodyInput = {
      id: 'mars',
      kind: 'planet',
      posPrev: { x: 1.5, y: 0, z: 0 },
      posNow: { x: 1.5, y: 0, z: 0 },
      radius: 0.001,
    };

    const result = detectSweptCollisions([ship, mars], 10, 12);
    expect(result.events).toHaveLength(1);
    const ev = result.events[0];
    expect(ev.kind).toBe('arrival');
    expect(ev.aId).toBe('ship-fast');
    expect(ev.bId).toBe('mars');
    expect(ev.u).toBeCloseTo(0.15, 6);
    expect(ev.tHit).toBeCloseTo(10.3, 6);
    expect(ev.closestDistSq).toBeLessThanOrEqual(1e-12);
  });

  it('computes exact tHit interpolation for head-on combat and perpendicular crossing', () => {
    const headOnA: SweptBodyInput = {
      id: 'a',
      kind: 'ship',
      factionId: 'usa',
      posPrev: { x: -2, y: 0, z: 0 },
      posNow: { x: 2, y: 0, z: 0 },
      radius: 0.01,
    };
    const headOnB: SweptBodyInput = {
      id: 'b',
      kind: 'ship',
      factionId: 'chn',
      posPrev: { x: 6, y: 0, z: 0 },
      posNow: { x: 2, y: 0, z: 0 },
      radius: 0.01,
    };
    const rHeadOn = detectSweptCollisions([headOnA, headOnB], 0, 4);
    expect(rHeadOn.events).toHaveLength(1);
    expect(rHeadOn.events[0].kind).toBe('combat');
    expect(rHeadOn.events[0].u).toBeCloseTo(1, 6);
    expect(rHeadOn.events[0].tHit).toBeCloseTo(4, 6);

    const crossA: SweptBodyInput = {
      id: 'ca',
      kind: 'ship',
      factionId: 'usa',
      posPrev: { x: 0, y: 0, z: 0 },
      posNow: { x: 4, y: 0, z: 0 },
      radius: 0.01,
    };
    const crossB: SweptBodyInput = {
      id: 'cb',
      kind: 'ship',
      factionId: 'rus',
      posPrev: { x: 1, y: 0, z: -1 },
      posNow: { x: 1, y: 0, z: 3 },
      radius: 0.01,
    };
    const rCross = detectSweptCollisions([crossA, crossB], 10, 14);
    expect(rCross.events).toHaveLength(1);
    expect(rCross.events[0].kind).toBe('combat');
    expect(rCross.events[0].u).toBeCloseTo(0.25, 6);
    expect(rCross.events[0].tHit).toBeCloseTo(11, 6);
    expect(rCross.events[0].hitPosA.x).toBeCloseTo(1, 6);
    expect(rCross.events[0].hitPosB.z).toBeCloseTo(0, 6);
  });

  it('prunes distant outer-system pairs without false negatives on inward high-speed sweeps', () => {
    const bodies: SweptBodyInput[] = [
      {
        id: 'earth',
        kind: 'planet',
        posPrev: { x: 1, y: 0, z: 0 },
        posNow: { x: 1, y: 0, z: 0 },
        radius: 0.01,
      },
      {
        id: 'jupiter',
        kind: 'planet',
        posPrev: { x: 5.2, y: 0, z: 0 },
        posNow: { x: 5.2, y: 0, z: 0 },
        radius: 0.02,
      },
      {
        id: 'saturn',
        kind: 'planet',
        posPrev: { x: 9.5, y: 0, z: 0 },
        posNow: { x: 9.5, y: 0, z: 0 },
        radius: 0.02,
      },
      {
        id: 'neptune',
        kind: 'planet',
        posPrev: { x: 30, y: 0, z: 0 },
        posNow: { x: 30, y: 0, z: 0 },
        radius: 0.02,
      },
      {
        id: 'outer-patrol',
        kind: 'ship',
        factionId: 'eu',
        posPrev: { x: 29.8, y: 0, z: 0.5 },
        posNow: { x: 29.9, y: 0, z: 0.5 },
        radius: 0.005,
      },
      {
        id: 'inward-torch',
        kind: 'ship',
        factionId: 'usa',
        targetId: 'earth',
        posPrev: { x: 9.5, y: 0, z: 0 },
        posNow: { x: 0.8, y: 0, z: 0 },
        radius: 0.005,
      },
    ];

    const res = detectSweptCollisions(bodies, 0, 1);
    expect(res.pairsPruned).toBeGreaterThan(0);
    // Inward torch sweeps across Saturn (impact at u=0), Jupiter (impact), and Earth (arrival)
    const arrival = res.events.find((e) => e.bId === 'earth');
    expect(arrival).toBeDefined();
    expect(arrival?.kind).toBe('arrival');
    expect(res.events.find((e) => e.bId === 'jupiter')?.kind).toBe('impact');
    // Outer patrol & Neptune are safely unaffected
    expect(res.events.some((e) => e.aId === 'outer-patrol' || e.bId === 'neptune')).toBe(false);
    // Chronological sorting: Saturn (r=9.5) < Jupiter (r=5.2) < Earth (r=1.0)
    expect(res.events.map((e) => e.bId)).toEqual(['saturn', 'jupiter', 'earth']);
  });

  it('handles near-miss, exact tangent, stationary vRelSq===0, docking, and dummy ignoring', () => {
    const miss = sweptClosestPointOfApproach(
      { x: 0, y: 0, z: 0 },
      { x: 4, y: 0, z: 0 },
      { x: 2, y: 0.11, z: 0 },
      { x: 2, y: 0.11, z: 0 }
    );
    expect(miss.u).toBeCloseTo(0.5, 6);
    expect(miss.closestDistSq).toBeGreaterThan(0.1 * 0.1);

    const tangent = detectSweptCollisions(
      [
        {
          id: 's1',
          kind: 'ship',
          factionId: 'usa',
          posPrev: { x: 0, y: 0, z: 0 },
          posNow: { x: 4, y: 0, z: 0 },
          radius: 0.05,
        },
        {
          id: 's2',
          kind: 'ship',
          factionId: 'usa',
          posPrev: { x: 2, y: 0.1, z: 0 },
          posNow: { x: 2, y: 0.1, z: 0 },
          radius: 0.05,
        },
      ],
      0,
      1
    );
    expect(tangent.events).toHaveLength(1);
    expect(tangent.events[0].kind).toBe('docking');

    const stationaryOverlap = detectSweptCollisions(
      [
        {
          id: 'st1',
          kind: 'ship',
          factionId: 'usa',
          posPrev: { x: 1, y: 0, z: 0 },
          posNow: { x: 1, y: 0, z: 0 },
          radius: 0.1,
        },
        {
          id: 'st2',
          kind: 'ship',
          factionId: 'jpn',
          posPrev: { x: 1.05, y: 0, z: 0 },
          posNow: { x: 1.05, y: 0, z: 0 },
          radius: 0.1,
        },
      ],
      2,
      3
    );
    expect(stationaryOverlap.events).toHaveLength(1);
    expect(Number.isFinite(stationaryOverlap.events[0].tHit)).toBe(true);
    expect(stationaryOverlap.events[0].kind).toBe('combat');

    const dummyCheck = detectSweptCollisions(
      [
        {
          id: 's-other',
          kind: 'ship',
          factionId: 'usa',
          targetId: 'mars',
          posPrev: { x: 0, y: 0, z: 0 },
          posNow: { x: 2, y: 0, z: 0 },
          radius: 0.05,
        },
        {
          id: 'dummy:other-ship',
          kind: 'dummy',
          posPrev: { x: 1, y: 0, z: 0 },
          posNow: { x: 1, y: 0, z: 0 },
          radius: 0.05,
        },
      ],
      0,
      1
    );
    expect(dummyCheck.events).toHaveLength(0);
  });
});
