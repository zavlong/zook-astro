/**
 * Zook Astro — High-Visibility Screen-Space Tactical Fleet Icons & Route ETA Badges
 *
 * Projects every fleet ship's 3D position, active/queued route midpoint ETA pill,
 * and live cursor order-preview ETA badge directly inside `useFrame` (zero React
 * re-renders per frame).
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
 * Imperatively positions one fleet marker DOM element from its camera-relative 3D position.
 * Applies a small radial screen-space fan offset when multiple ships orbit the same body
 * so tactical pills stay separated and never stack over the planet center.
 */
export function projectFleetIconToDom(
  domRefs: FleetOverlayDomRefs,
  shipId: string,
  relPos: THREE.Vector3,
  camera: THREE.Camera,
  size: { width: number; height: number },
  slotIndex: number,
  slotCount: number,
  inTransit: boolean
): void {
  const el = domRefs.markers.get(shipId);
  if (!el) return;

  _ndc.copy(relPos).project(camera);
  if (!Number.isFinite(_ndc.x) || !Number.isFinite(_ndc.y) || _ndc.z < -1 || _ndc.z > 1) {
    el.style.opacity = '0';
    el.style.pointerEvents = 'none';
    return;
  }

  let sx = (_ndc.x * 0.5 + 0.5) * size.width;
  let sy = (-_ndc.y * 0.5 + 0.5) * size.height;

  if (!inTransit) {
    const angle = slotCount > 1
      ? (slotIndex / slotCount) * Math.PI * 2 - Math.PI * 0.65
      : -Math.PI * 0.35;
    const dist = slotCount > 1 ? 52 + (slotIndex % 2) * 28 : 38;
    sx += Math.cos(angle) * dist * 1.35;
    sy += Math.sin(angle) * (dist * 0.92);
  } else {
    sy -= 14;
  }

  const offscreen = sx < -80 || sx > size.width + 80 || sy < -50 || sy > size.height + 50;
  if (offscreen) {
    el.style.opacity = '0';
    el.style.pointerEvents = 'none';
    return;
  }

  el.style.opacity = '1';
  el.style.pointerEvents = 'auto';
  el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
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

function ShipClassGlyph({ shipClassId, color }: { shipClassId: string; color: string }) {
  const props = { viewBox: '0 0 18 18', className: 'size-3.5 shrink-0', 'aria-hidden': true as const };
  switch (shipClassId) {
    case 'probe':
      return (
        <svg {...props} fill="none" stroke={color} strokeWidth="1.6">
          <circle cx="9" cy="9" r="3" fill={color} fillOpacity="0.35" />
          <path d="M9 2v3M9 13v3M2 9h3M13 9h3" strokeLinecap="round" />
        </svg>
      );
    case 'lander':
      return (
        <svg {...props} fill="none" stroke={color} strokeWidth="1.6">
          <polygon points="9,3 14,11 4,11" fill={color} fillOpacity="0.3" />
          <path d="M6 11l-2 4M12 11l2 4" strokeLinecap="round" />
        </svg>
      );
    case 'freighter':
      return (
        <svg {...props} fill="none" stroke={color} strokeWidth="1.5">
          <polygon points="9,2.5 15,9 9,15.5 3,9" fill={color} fillOpacity="0.28" />
          <rect x="7" y="7" width="4" height="4" fill={color} />
        </svg>
      );
    case 'colony_ark':
      return (
        <svg {...props} fill="none" stroke={color} strokeWidth="1.5">
          <circle cx="9" cy="9" r="5.5" strokeDasharray="3 1.5" />
          <path d="M9 2l2.2 7-2.2 7-2.2-7z" fill={color} fillOpacity="0.5" />
        </svg>
      );
    case 'corvette':
      return (
        <svg {...props} fill={color} stroke={color} strokeWidth="1.2">
          <path d="M16 9L5 3.5l2.5 5.5L5 14.5z" fillOpacity="0.4" />
          <path d="M11 9L4 6.5l1.2 2.5L4 11.5z" />
        </svg>
      );
    case 'frigate':
      return (
        <svg {...props} fill={color} stroke={color} strokeWidth="1.3">
          <path d="M16.5 9L6 2.5l1.8 4L2 9l5.8 2.5L6 15.5z" fillOpacity="0.42" />
        </svg>
      );
    case 'ftl_vessel':
      return (
        <svg {...props} fill={color} stroke="#ffffff" strokeWidth="0.9">
          <path d="M16.5 9L9 4l-7 5 7 5z" fillOpacity="0.55" />
          <circle cx="9" cy="9" r="2.2" fill="#ffffff" />
        </svg>
      );
    default:
      return (
        <svg {...props} fill={color} stroke={color} strokeWidth="1.3">
          <path d="M15.5 9L4.5 4l2.2 5-2.2 5z" fillOpacity="0.45" />
        </svg>
      );
  }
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
  onHoverBody,
  onSelectShip,
  onDoubleClickShip,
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

      {/* Fleet tactical pills */}
      {ships.map((ship) => {
        const isSel = Boolean(ship.isSelected);
        const shortClass =
          ship.shipClassId === 'colony_ark'
            ? 'Ark'
            : ship.shipClassId === 'ftl_vessel'
              ? 'FTL'
              : ship.shipClass;

        const hoverPayload: HoveredSystemBody = {
          kind: 'ship',
          name: ship.name,
          sublabel: `${ship.factionShortName} · ${ship.shipClass}`,
          colorHex: ship.colorHex,
          badges: [
            ship.isFtl
              ? 'FTL Deep-Space'
              : ship.transitTargetName
                ? `Transit → ${ship.transitTargetName}`
                : ship.queuedTargetName
                  ? `Queued → ${ship.queuedTargetName}`
                  : ship.originBodyKey
                    ? 'In Orbit'
                    : 'Deep Space',
            ...(ship.routeEtaLabel ? [ship.routeEtaLabel] : []),
            ...(ship.effectiveSpeedAU ? [`${ship.effectiveSpeedAU.toFixed(2)} AU/mo`] : []),
            `Hull ${Math.round(ship.hullPct)}%`,
            ...(ship.isPlayer ? ['RMB Move · Shift+RMB Waypoint'] : []),
          ],
        };

        return (
          <button
            key={ship.id}
            type="button"
            data-fleet-id={ship.id}
            data-player-fleet={ship.isPlayer ? '1' : '0'}
            ref={(el) => {
              if (el) domRefs.current.markers.set(ship.id, el);
              else domRefs.current.markers.delete(ship.id);
            }}
            style={{
              opacity: 0,
              willChange: 'transform',
              borderLeftColor: ship.colorHex,
              boxShadow: isSel
                ? `0 0 0 1.5px #f5b84c, 0 0 18px rgba(245, 184, 76, 0.55)`
                : `0 2px 10px rgba(0, 0, 0, 0.65)`,
            }}
            onClick={(e) => {
              e.stopPropagation();
              onSelectShip?.(ship.id);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onDoubleClickShip?.(ship.id);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onMouseEnter={() => onHoverBody(hoverPayload)}
            onMouseLeave={() => onHoverBody(null)}
            className={
              'absolute left-0 top-0 flex items-center gap-1.5 h-[22px] pl-1.5 pr-2 rounded-[4px] border border-l-[3px] ' +
              'bg-[#060b16]/90 backdrop-blur-md text-[9.5px] font-mono leading-none whitespace-nowrap cursor-pointer ' +
              'transition-[box-shadow,border-color,background-color] duration-150 ' +
              (isSel
                ? 'border-accent bg-[#141a28]/95 text-ink z-20'
                : 'border-white/20 text-ink/95 hover:border-white/45 hover:bg-[#0d1526]/95')
            }
          >
            {isSel && (
              <span
                aria-hidden
                className="size-1.5 rounded-full bg-accent animate-pulse shrink-0"
              />
            )}
            <ShipClassGlyph shipClassId={ship.shipClassId} color={ship.colorHex} />
            <span className="font-semibold tracking-[0.04em]" style={{ color: ship.colorHex }}>
              {ship.factionShortName}
            </span>
            <span className="text-ink/90">{shortClass}</span>
            {ship.transitTargetName ? (
              <span className="text-signal">
                → {ship.transitTargetName}
              </span>
            ) : ship.queuedTargetName ? (
              <span className="text-accent">
                ⇢ {ship.queuedTargetName}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
};
