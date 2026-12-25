import { describe, expect, it } from 'vitest';
import { PRNG, seedFromId } from './prng';

describe('PRNG determinism smoke test', () => {
  it('produces identical sequences for fixed numeric and string seeds', () => {
    const seedA = seedFromId('PARITY-UNARY-SOL');
    const seedB = seedFromId('PARITY-UNARY-SOL');
    expect(seedA).toBe(seedB);

    const rng1 = new PRNG(seedA);
    const rng2 = new PRNG(seedB);
    for (let i = 0; i < 16; i++) {
      expect(rng1.next()).toBe(rng2.next());
    }
    expect(rng1.nextGaussian(5.0, 1.5)).toBe(rng2.nextGaussian(5.0, 1.5));
  });
});
