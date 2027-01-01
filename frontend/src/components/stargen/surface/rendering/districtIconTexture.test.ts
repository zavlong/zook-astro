import { describe, expect, it } from 'vitest';
import {
  buildDistrictIconCacheKey,
  getDistrictIconTexture,
} from './districtIconTexture';

describe('districtIconTexture (2D GPU tile economy icon cache)', () => {
  it('returns the exact same cached texture for matching key parameters', () => {
    const a = getDistrictIconTexture('energy', '#58c4ff', false, 'built');
    const b = getDistrictIconTexture('energy', '#58C4FF', false, 'built');
    expect(a).toBe(b);
  });

  it('produces distinct textures for district type, selection, and status', () => {
    const energy = getDistrictIconTexture('energy', '#58c4ff', false, 'built');
    const selected = getDistrictIconTexture('energy', '#58c4ff', true, 'built');
    const building = getDistrictIconTexture('energy', '#58c4ff', false, 'building');
    const queued = getDistrictIconTexture('energy', '#58c4ff', false, 'queued');
    const port = getDistrictIconTexture('spaceport', '#58c4ff', false, 'built');
    const claimed = getDistrictIconTexture(undefined, '#58c4ff', false, 'claimed');

    expect(selected).not.toBe(energy);
    expect(building).not.toBe(energy);
    expect(queued).not.toBe(building);
    expect(port).not.toBe(energy);
    expect(claimed).not.toBe(energy);
    expect(buildDistrictIconCacheKey(undefined, '#FF0000', true, 'queued')).toBe(
      'claimed|#ff0000|1|queued'
    );
  });
});
