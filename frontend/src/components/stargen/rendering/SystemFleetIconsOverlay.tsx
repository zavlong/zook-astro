/**
 * Zook Astro — Fleet Route ETA Badges, Live Preview Pill & Invisible Marquee Anchors
 *
 * Fleet icons themselves are now native 2D GPU billboard meshes rendered inside
 * `SystemShips3D.tsx` (`fleetIconTexture.ts`) so they stay locked in WebGPU frame
 * sync with every ship's exact 3D orbit. This overlay keeps only the floating route
 * ETA badges, the live cursor preview pill, and zero-size invisible DOM anchors used
 * by Shift+Left-drag marquee multi-selection in `GameSystemOrrery3D.tsx`.
 */

import React from 'react';
import * as THREE from 'three';
import type { HoveredSystemBody, System3DShipMarker } from './systemSceneShared';

export interface FleetOverlayDomRefs {
  markers: Map<string, HTMLElement>;
  etaBadges: Map<string, HTMLElement>;
  previewBadge: HTMLElement | null;
}

export function createFleetOverlayDomRefs(): FleetOverlayDomRefs {
  return {
    markers: new Map(),
    etaBadges: new Map(),
    previewBadge: null,
  };
}

const _ndc = new THREE.Vector3();

/**
 * Imperatively updates an invisible 1×1px marquee-selection anchor from its ship's
 * live camera-relative 3D position with zero React re-renders per frame.
 */
export function projectFleetIconToDom(
  domRefs: FleetOverlayDomRefs,
  shipId: string,
  relPos: THREE.Vector3,
  camera: THREE.Camera,
  size: { width: number; height: number },
  _slotIndex: number,
  _slotCount: number,
  _inTransit: boolean,
  _hostRelPos?: THREE.Vector3 | null
): void {
  const el = domRefs.markers.get(shipId);
  if (!el) return;

  _ndc.copy(relPos).project(camera);
  if (!Number.isFinite(_ndc.x) || !Number.isFinite(_ndc.y) || _ndc.z < -1 || _ndc.z > 1) {
    el.dataset.onscreen = '0';
    return;
  }

  const sx = (_ndc.x * 0.5 + 0.5) * size.width;
  const sy = (-_ndc.y * 0.5 + 0.5) * size.height;
  const offscreen = sx < -40 || sx > size.width + 40 || sy < -40 || sy > size.height + 40;
  el.dataset.onscreen = offscreen ? '0' : '1';
  if (!offscreen) {
    el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
  }
}

/** Projects a persistent remaining ETA badge to the midpoint of an active/queued route leg. */
export function projectRouteEtaToDom(
  domRefs: FleetOverlayDomRefs,
  shipId: string,
  relPos: THREE.Vector3 | null,
  camera: THREE.Camera,
  size: { width: number; height: number },
  visible: boolean,
  labelOverride?: string | null
): void {
  const el = domRefs.etaBadges.get(shipId);
  if (!el) return;
  if (!visible || !relPos) {
    el.style.opacity = '0';
    return;
  }
  _ndc.copy(relPos).project(camera);
  if (!Number.isFinite(_ndc.x) || !Number.isFinite(_ndc.y) || _ndc.z < -1 || _ndc.z > 1) {
    el.style.opacity = '0';
    return;
  }
  const sx = (_ndc.x * 0.5 + 0.5) * size.width;
  const sy = (-_ndc.y * 0.5 + 0.5) * size.height;
  if (sx < -60 || sx > size.width + 60 || sy < -40 || sy > size.height + 40) {
    el.style.opacity = '0';
    return;
  }
  if (labelOverride && el.textContent !== labelOverride) {
    el.textContent = labelOverride;
  }
  el.style.opacity = '1';
  el.style.transform = `translate3d(${sx.toFixed(1)}px, ${(sy - 14).toFixed(1)}px, 0) translate(-50%, -50%)`;
}

/** Projects the live cursor-following order preview ETA pill with zero React re-renders. */
export function projectPreviewEtaToDom(
  domRefs: FleetOverlayDomRefs,
  relPos: THREE.Vector3 | null,
  camera: THREE.Camera,
  size: { width: number; height: number },
  label: string | null
): void {
  const el = domRefs.previewBadge;
  if (!el) return;
  if (!label || !relPos) {
    el.style.opacity = '0';
    return;
  }
  _ndc.copy(relPos).project(camera);
  if (!Number.isFinite(_ndc.x) || !Number.isFinite(_ndc.y) || _ndc.z < -1 || _ndc.z > 1) {
    el.style.opacity = '0';
    return;
  }
  const sx = (_ndc.x * 0.5 + 0.5) * size.width;
  const sy = (-_ndc.y * 0.5 + 0.5) * size.height;
  if (sx < -80 || sx > size.width + 80 || sy < -40 || sy > size.height + 40) {
    el.style.opacity = '0';
    return;
  }
  el.textContent = label;
  el.style.opacity = '1';
  el.style.transform = `translate3d(${(sx + 14).toFixed(1)}px, ${(sy - 20).toFixed(1)}px, 0)`;
}

export interface SystemFleetIconsOverlayProps {
  ships: readonly System3DShipMarker[];
  domRefs: React.MutableRefObject<FleetOverlayDomRefs>;
  onHoverBody: (body: HoveredSystemBody | null) => void;
  onSelectShip?: (shipId: string) => void;
  onDoubleClickShip?: (shipId: string) => void;
}

export const SystemFleetIconsOverlay: React.FC<SystemFleetIconsOverlayProps> = ({
  ships,
  domRefs,
}) => {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden select-none">
      {/* Persistent remaining ETA badges anchored to route midpoints */}
      {ships.map((ship) =>
        ship.routeEtaLabel ? (
          <div
            key={`eta-${ship.id}`}
            data-eta-ship-id={ship.id}
            ref={(el) => {
              if (el) domRefs.current.etaBadges.set(ship.id, el);
              else domRefs.current.etaBadges.delete(ship.id);
            }}
            style={{ opacity: 0, willChange: 'transform' }}
            className="pointer-events-none absolute left-0 top-0 px-1.5 py-0.5 rounded-[4px] bg-[#060b16]/88 border border-accent/55 font-mono text-[9px] font-medium text-accent whitespace-nowrap shadow-[0_2px_10px_rgba(0,0,0,0.65)] backdrop-blur-sm"
          >
            {ship.routeEtaLabel}
          </div>
        ) : null
      )}

      {/* Live cursor order-preview ETA badge */}
      <div
        data-testid="live-eta-badge"
        ref={(el) => {
          domRefs.current.previewBadge = el;
        }}
        style={{ opacity: 0, willChange: 'transform' }}
        className="pointer-events-none absolute left-0 top-0 z-30 px-2 py-0.5 rounded-[4px] bg-[#061224]/92 border border-signal/80 font-mono text-[10px] font-semibold text-signal whitespace-nowrap shadow-[0_0_16px_rgba(88,196,255,0.28)] backdrop-blur-md"
      />

      {/* Invisible 1×1px anchors solely for Shift+Left-drag marquee box selection */}
      {ships.map((ship) => (
        <span
          key={ship.id}
          data-fleet-id={ship.id}
          data-player-fleet={ship.isPlayer ? '1' : '0'}
          data-onscreen="0"
          aria-hidden="true"
          ref={(el) => {
            if (el) domRefs.current.markers.set(ship.id, el);
            else domRefs.current.markers.delete(ship.id);
          }}
          style={{ willChange: 'transform' }}
          className="pointer-events-none absolute left-0 top-0 size-px opacity-0"
        />
      ))}
    </div>
  );
};
