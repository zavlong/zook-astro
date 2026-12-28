/**
 * Zook Astro — Lightweight Screen-Space Colonization Badges for 3D Orrery
 *
 * Updates DOM `transform` directly inside a passive `requestAnimationFrame`
 * synced to `OrreryOriginStore` + camera matrices (ZERO React re-renders per frame,
 * ZERO habitability calls per frame).
 */

import React, { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { ECONOMY_FOCUS_OPTIONS, type PlanetSuitabilityResult } from '../../../core/economy';
import type { OrreryOriginStore } from '../rendering/orreryFloatingOrigin';
import type { ColonizationTargetRef } from './useColonizationOverlay';

export interface ProjectedBadgePos {
  x: number;
  y: number;
  visible: boolean;
}

export type BadgePositionMapRef = React.MutableRefObject<Map<string, ProjectedBadgePos>>;

/**
 * Invisible R3F helper that projects cached planet world coordinates into screen-space
 * coordinates in-place inside `positionsRef` (no React state updates!).
 */
export const ColonizationBadgeProjector3D: React.FC<{
  active: boolean;
  planetKeys: ReadonlyArray<{ id: string; storeKey: string }>;
  originStore: OrreryOriginStore;
  positionsRef: BadgePositionMapRef;
}> = ({ active, planetKeys, originStore, positionsRef }) => {
  const { camera, size } = useThree();
  const tmpVec = useRef(new THREE.Vector3());

  useEffect(() => {
    if (!active) {
      positionsRef.current.clear();
      return;
    }
    let rafId = 0;
    const tick = () => {
      const camW = originStore.cameraWorldPos;
      const w = size.width;
      const h = size.height;
      const v = tmpVec.current;
      const map = positionsRef.current;

      for (let i = 0; i < planetKeys.length; i++) {
        const { id, storeKey } = planetKeys[i];
        const worldPos = originStore.getBodyWorldPos(storeKey);
        if (!worldPos) {
          map.set(id, { x: -9999, y: -9999, visible: false });
          continue;
        }
        v.set(worldPos.x - camW.x, worldPos.y - camW.y, worldPos.z - camW.z);
        v.project(camera);
        const visible = v.z >= -1 && v.z <= 1 && v.x >= -1.05 && v.x <= 1.05 && v.y >= -1.05 && v.y <= 1.05;
        map.set(id, {
          x: (v.x * 0.5 + 0.5) * w,
          y: (-v.y * 0.5 + 0.5) * h,
          visible,
        });
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [active, planetKeys, originStore, camera, size.width, size.height, positionsRef]);

  return null;
};

export interface ColonizationBadgesOverlayProps {
  active: boolean;
  bestFit: boolean;
  resultsMap: Map<string, PlanetSuitabilityResult>;
  targetsMap: Map<string, ColonizationTargetRef>;
  positionsRef: BadgePositionMapRef;
  pinnedKey: string | null;
  onHoverKey: (key: string | null) => void;
  onPinKey: (key: string | null) => void;
}

export const ColonizationBadgesOverlay: React.FC<ColonizationBadgesOverlayProps> = React.memo(
  ({ active, bestFit, resultsMap, targetsMap, positionsRef, pinnedKey, onHoverKey, onPinKey }) => {
    const elRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());

    useEffect(() => {
      if (!active) return;
      let rafId = 0;
      const sync = () => {
        elRefs.current.forEach((el, id) => {
          if (!el) return;
          const p = positionsRef.current.get(id);
          if (!p || !p.visible) {
            el.style.opacity = '0';
            el.style.pointerEvents = 'none';
            return;
          }
          el.style.opacity = '1';
          el.style.pointerEvents = 'auto';
          el.style.transform = `translate3d(${Math.round(p.x)}px, ${Math.round(p.y - 26)}px, 0) translate(-50%, -100%)`;
        });
        rafId = requestAnimationFrame(sync);
      };
      rafId = requestAnimationFrame(sync);
      return () => cancelAnimationFrame(rafId);
    }, [active, positionsRef]);

    if (!active || resultsMap.size === 0) return null;

    const entries = Array.from(resultsMap.entries());

    return (
      <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
        {entries.map(([id, res]) => {
          const target = targetsMap.get(id);
          if (!target) return null;
          const focusMeta = ECONOMY_FOCUS_OPTIONS.find((f) => f.id === res.focus);
          const isPinned = pinnedKey === id;
          return (
            <button
              key={id}
              ref={(el) => {
                if (el) elRefs.current.set(id, el);
                else elRefs.current.delete(id);
              }}
              type="button"
              onMouseEnter={() => onHoverKey(id)}
              onMouseLeave={() => onHoverKey(null)}
              onClick={(e) => {
                e.stopPropagation();
                onPinKey(isPinned ? null : id);
              }}
              className="absolute top-0 left-0 px-1.5 py-0.5 rounded-full text-[9.5px] font-mono font-semibold whitespace-nowrap border backdrop-blur-sm shadow-lg cursor-pointer transition-colors"
              style={{
                opacity: 0,
                backgroundColor: 'rgba(10, 12, 18, 0.84)',
                borderColor: isPinned ? '#ffffff' : res.colorHex,
                color: res.borderHex,
                boxShadow: isPinned ? `0 0 10px ${res.colorHex}` : `0 0 6px ${res.colorHex}44`,
              }}
            >
              {bestFit ? (
                <span>
                  {focusMeta?.icon} {res.isSolarArraySwap ? 'Solar' : focusMeta?.shortLabel} · {res.disqualified ? 'N/A' : res.score}
                </span>
              ) : res.disqualified ? (
                <span>Hab {res.habitabilityPct}% | N/A</span>
              ) : (
                <span>
                  {res.habitabilityPct}% | {res.prodMult.toFixed(1)}× | {res.score}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }
);

ColonizationBadgesOverlay.displayName = 'ColonizationBadgesOverlay';
