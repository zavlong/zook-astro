import { describe, expect, it } from 'vitest';
import {
  buildFleetIconCacheKey,
  getFleetIconTexture,
} from './fleetIconTexture';

describe('fleetIconTexture (2D GPU billboard icon texture cache)', () => {
  it('returns the exact same cached texture instance for identical key parameters', () => {
    const a = getFleetIconTexture('shuttle', '#58c4ff', false, 'idle');
    const b = getFleetIconTexture('shuttle', '#58C4FF', false, 'idle');
    expect(a).toBe(b);
  });

  it('produces distinct textures for selection state, status, and ship class', () => {
    const idle = getFleetIconTexture('shuttle', '#58c4ff', false, 'idle');
    const selected = getFleetIconTexture('shuttle', '#58c4ff', true, 'idle');
    const transit = getFleetIconTexture('shuttle', '#58c4ff', false, 'transit');
    const queued = getFleetIconTexture('shuttle', '#58c4ff', false, 'queued');
    const frigate = getFleetIconTexture('frigate', '#58c4ff', false, 'idle');

    expect(selected).not.toBe(idle);
    expect(transit).not.toBe(idle);
    expect(queued).not.toBe(transit);
    expect(frigate).not.toBe(idle);
    expect(buildFleetIconCacheKey('probe', '#FF0000', true, 'transit')).toBe(
      'probe|#ff0000|1|transit'
    );
  });
});
