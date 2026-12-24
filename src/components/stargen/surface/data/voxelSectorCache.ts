/**
 * Zook Astro — Generic LRU Cache for Generated Voxel Sectors
 *
 * Pure data structure (zero React, zero Three.js, zero generation logic).
 */

export const MAX_SECTOR_CACHE = 24;

export function makeSectorCacheKey(
  seed: number,
  latCd: number,
  lonCd: number,
  lodLevel: number,
  verticalBoxIdx: number,
  includeClouds: boolean,
  smoothPasses: number
): string {
  return `${seed}_${latCd}_${lonCd}_${lodLevel}_${verticalBoxIdx}_${includeClouds ? 1 : 0}_${smoothPasses}`;
}

export function storeSectorInLru<T>(
  cache: Map<string, T>,
  key: string,
  entry: T,
  disposeFn: (item: T) => void,
  activeKey?: string
): void {
  const existing = cache.get(key);
  if (existing && existing !== entry) {
    disposeFn(entry);
    cache.delete(key);
    cache.set(key, existing);
    return;
  }
  cache.delete(key);
  cache.set(key, entry);
  while (cache.size > MAX_SECTOR_CACHE) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    if (oldestKey === activeKey) {
      const pinned = cache.get(oldestKey);
      cache.delete(oldestKey);
      if (pinned !== undefined) cache.set(oldestKey, pinned);
      if (cache.size <= MAX_SECTOR_CACHE) break;
      continue;
    }
    const oldest = cache.get(oldestKey);
    if (oldest !== undefined) disposeFn(oldest);
    cache.delete(oldestKey);
  }
}
