/**
 * Adjacent sector prefetching helper for VoxelSurfaceView.
 */

import { makeSectorCacheKey, storeSectorInLru } from '../data/voxelSectorCache';
import { centidegToDeg } from './voxelSurfaceGen';
import type { VoxelSectorWorkerPool } from './voxelWorkerPool';
import { buildRenderedVoxelSector, disposeRenderedVoxelSector, type RenderedVoxelSector } from '../rendering/voxelMeshBuilder';

export function scheduleVoxelNeighborPrefetches(params: {
  pool: VoxelSectorWorkerPool;
  cache: Map<string, RenderedVoxelSector>;
  seed: number;
  snappedLatCd: number;
  snappedLonCd: number;
  lodLevel: number;
  verticalBoxIdx: number;
  includeClouds: boolean;
  smoothPasses: number;
  activeKey: string;
  isCancelled: () => boolean;
  onCacheSizeChange: (size: number) => void;
}): void {
  const {
    pool,
    cache,
    seed,
    snappedLatCd,
    snappedLonCd,
    lodLevel,
    verticalBoxIdx,
    includeClouds,
    smoothPasses,
    activeKey,
    isCancelled,
    onCacheSizeChange,
  } = params;

  const stepCd = lodLevel === 2 ? 0.2 : lodLevel === 1 ? 0.5 : 1.0;
  const strideCd = Math.max(1, Math.round(21 * stepCd));
  const wrapLonCd = (cd: number) => (cd > 18000 ? cd - 36000 : cd < -18000 ? cd + 36000 : cd);

  const targets = [
    ...(verticalBoxIdx < 5 ? [{ latCd: snappedLatCd, lonCd: snappedLonCd, boxIdx: verticalBoxIdx + 1 }] : []),
    ...(verticalBoxIdx > -1 ? [{ latCd: snappedLatCd, lonCd: snappedLonCd, boxIdx: verticalBoxIdx - 1 }] : []),
    { latCd: Math.max(-8900, Math.min(8900, snappedLatCd + strideCd)), lonCd: snappedLonCd, boxIdx: verticalBoxIdx },
    { latCd: Math.max(-8900, Math.min(8900, snappedLatCd - strideCd)), lonCd: snappedLonCd, boxIdx: verticalBoxIdx },
    { latCd: snappedLatCd, lonCd: wrapLonCd(snappedLonCd + strideCd), boxIdx: verticalBoxIdx },
    { latCd: snappedLatCd, lonCd: wrapLonCd(snappedLonCd - strideCd), boxIdx: verticalBoxIdx },
  ];

  for (const t of targets) {
    const nKey = makeSectorCacheKey(
      seed,
      t.latCd,
      t.lonCd,
      lodLevel,
      t.boxIdx,
      includeClouds,
      smoothPasses
    );
    if (cache.has(nKey)) continue;
    pool
      .requestSector(
        {
          cacheKey: nKey,
          centerLat: centidegToDeg(t.latCd),
          centerLon: centidegToDeg(t.lonCd),
          lodLevel,
          verticalBoxIdx: t.boxIdx,
          includeClouds,
          smoothPasses,
        },
        'low'
      )
      .then((raw) => {
        if (!raw || isCancelled()) return;
        storeSectorInLru(cache, nKey, buildRenderedVoxelSector(raw), disposeRenderedVoxelSector, activeKey);
        onCacheSizeChange(cache.size);
      });
  }
}
