/**
 * Zook Astro — Interactive 3D Globe City & Spaceport Marker Overlay
 *
 * Projects city & spaceport markers directly from the rotating/tilted planet mesh's
 * `matrixWorld` onto screen pixels inside `useFrame` (zero React re-renders per frame).
 */

import React, { useMemo, useState } from 'react';
import * as THREE from 'three';
import { Anchor, Building2, Cpu, Crown, FlaskConical, Hexagon, Pickaxe, Rocket, Shield, Sprout, Waves, Zap } from 'lucide-react';
import {
  formatCityPopulation,
  type ColonyCitySite,
} from '../../../../core/rendering/webgpu/planetGen';

export interface GlobeCityMarkerSpec {
  id: string;
  kind: 'city' | 'spaceport';
  parentId?: string;
  rank: number;
  site: ColonyCitySite;
  lat: number;
  lon: number;
  localUnit: THREE.Vector3;
  showLabelCandidate: boolean;
}

export interface GlobeMarkerDomRefs {
  markers: Map<string, HTMLElement>;
  labels: Map<string, HTMLElement>;
}

export function createGlobeMarkerDomRefs(): GlobeMarkerDomRefs {
  return {
    markers: new Map(),
    labels: new Map(),
  };
}

function latLonToUnitVec3(lat: number, lon: number): THREE.Vector3 {
  const latRad = (lat * Math.PI) / 180;
  const lonRad = (lon * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  return new THREE.Vector3(
    cosLat * Math.sin(lonRad),
    Math.sin(latRad),
    cosLat * Math.cos(lonRad)
  );
}

function dirToLatLon(dir: readonly [number, number, number]): { lat: number; lon: number } {
  const lat = +(Math.asin(Math.max(-1, Math.min(1, dir[1]))) * (180 / Math.PI)).toFixed(2);
  const lon = +(Math.atan2(dir[0], dir[2]) * (180 / Math.PI)).toFixed(2);
  return { lat, lon };
}

export function buildGlobeCityMarkerSpecs(
  citySites: readonly ColonyCitySite[] | undefined
): GlobeCityMarkerSpec[] {
  if (!citySites || citySites.length === 0) return [];
  const specs: GlobeCityMarkerSpec[] = [];
  for (let i = 0; i < citySites.length; i++) {
    const site = citySites[i];
    const cityId = `c_${i}`;
    specs.push({
      id: cityId,
      kind: 'city',
      rank: i,
      site,
      lat: site.lat,
      lon: site.lon,
      localUnit: latLonToUnitVec3(site.lat, site.lon),
      showLabelCandidate: i < 8 && Boolean(site.name),
    });
    if (site.hasSpaceport && site.spaceportPos) {
      const sll = dirToLatLon(site.spaceportPos);
      specs.push({
        id: `sp_${i}`,
        kind: 'spaceport',
        parentId: cityId,
        rank: i,
        site,
        lat: sll.lat,
        lon: sll.lon,
        localUnit: latLonToUnitVec3(sll.lat, sll.lon),
        showLabelCandidate: false,
      });
    }
  }
  return specs;
}

const _worldPos = new THREE.Vector3();
const _worldN = new THREE.Vector3();
const _toCam = new THREE.Vector3();
const _ndc = new THREE.Vector3();

/**
 * Imperatively projects all city & spaceport markers to screen space inside `useFrame`.
 * Smoothly fades markers near the limb and hides far-hemisphere markers & overlapping labels.
 */
export function projectGlobeCityMarkers(
  planetMesh: THREE.Mesh,
  camera: THREE.Camera,
  size: { width: number; height: number },
  specs: readonly GlobeCityMarkerSpec[],
  domRefs: GlobeMarkerDomRefs,
  surfaceRadius = 1.007
): void {
  if (specs.length === 0 || size.width <= 0 || size.height <= 0) return;

  planetMesh.updateMatrixWorld();
  const matWorld = planetMesh.matrixWorld;
  const cityScreenPos = new Map<string, { x: number; y: number }>();
  const labelBoxes: Array<{ x0: number; y0: number; x1: number; y1: number }> = [];

  for (let i = 0; i < specs.length; i++) {
    const m = specs[i];
    const el = domRefs.markers.get(m.id);
    const labelEl = m.showLabelCandidate ? domRefs.labels.get(m.id) : undefined;

    _worldPos.copy(m.localUnit).multiplyScalar(surfaceRadius).applyMatrix4(matWorld);
    _worldN.copy(m.localUnit).transformDirection(matWorld).normalize();
    _toCam.copy(camera.position).sub(_worldPos).normalize();
    const facing = _worldN.dot(_toCam);

    if (facing <= 0.08) {
      if (el) {
        el.style.visibility = 'hidden';
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
      }
      if (labelEl) {
        labelEl.style.visibility = 'hidden';
        labelEl.style.opacity = '0';
      }
      continue;
    }

    _ndc.copy(_worldPos).project(camera);
    if (_ndc.z < -1 || _ndc.z > 1) {
      if (el) {
        el.style.visibility = 'hidden';
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
      }
      if (labelEl) {
        labelEl.style.visibility = 'hidden';
        labelEl.style.opacity = '0';
      }
      continue;
    }

    let px = (_ndc.x * 0.5 + 0.5) * size.width;
    let py = (-_ndc.y * 0.5 + 0.5) * size.height;

    if (m.kind === 'city') {
      cityScreenPos.set(m.id, { x: px, y: py });
    } else if (m.parentId) {
      const parentPos = cityScreenPos.get(m.parentId);
      if (parentPos && Math.hypot(px - parentPos.x, py - parentPos.y) < 18) {
        px = parentPos.x + 16;
        py = parentPos.y - 16;
      }
    }

    const alpha = facing >= 0.24 ? 1 : (facing - 0.08) / 0.16;

    if (el) {
      el.style.visibility = 'visible';
      el.style.opacity = alpha.toFixed(2);
      el.style.pointerEvents = alpha > 0.35 ? 'auto' : 'none';
      el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }

    if (labelEl) {
      const nameLen = m.site.name?.length ?? 6;
      const halfW = Math.min(72, Math.max(28, nameLen * 3.1 + 10));
      const lx0 = px - halfW;
      const lx1 = px + halfW;
      const ly0 = py + 12;
      const ly1 = ly0 + 18;
      const offScreen = lx0 < 4 || lx1 > size.width - 4 || ly1 > size.height - 4;
      const overlaps =
        offScreen ||
        labelBoxes.some((b) => lx0 < b.x1 && lx1 > b.x0 && ly0 < b.y1 && ly1 > b.y0);
      if (overlaps || alpha < 0.45) {
        labelEl.style.visibility = 'hidden';
        labelEl.style.opacity = '0';
      } else {
        labelBoxes.push({ x0: lx0, y0: ly0, x1: lx1, y1: ly1 });
        labelEl.style.visibility = 'visible';
        labelEl.style.opacity = (alpha * 0.96).toFixed(2);
        labelEl.style.transform = `translate3d(${px.toFixed(1)}px, ${(py + 13).toFixed(1)}px, 0) translate(-50%, 0)`;
      }
    }
  }
}

export interface GlobeBadgeOverride {
  district?: string;
  colorHex?: string;
  label?: string;
  isSelected?: boolean;
  status?: 'built' | 'building' | 'queued' | 'claimed';
}

export interface SurfaceGlobeCityOverlayProps {
  specs: readonly GlobeCityMarkerSpec[];
  domRefs: React.MutableRefObject<GlobeMarkerDomRefs>;
  empireColor?: string;
  districtBadgeMode?: boolean;
  badgeByIndex?: readonly (GlobeBadgeOverride | undefined)[];
  onSelectCoords: (coords: { lat: number; lon: number }) => void;
  onDoubleClickCoords: (coords: { lat: number; lon: number }) => void;
}

function DistrictBadgeIcon({ district, className }: { district?: string; className?: string }) {
  switch (district) {
    case 'spaceport':
      return <Rocket className={className} />;
    case 'extraction':
    case 'deep_mining':
      return <Pickaxe className={className} />;
    case 'energy':
      return <Zap className={className} />;
    case 'agriculture':
      return <Sprout className={className} />;
    case 'urban_research':
      return <FlaskConical className={className} />;
    case 'alloys':
      return <Shield className={className} />;
    case 'electronics':
      return <Cpu className={className} />;
    case 'polymers':
      return <Hexagon className={className} />;
    default:
      return <Building2 className={className} />;
  }
}

export const SurfaceGlobeCityOverlay: React.FC<SurfaceGlobeCityOverlayProps> = ({
  specs,
  domRefs,
  empireColor,
  districtBadgeMode = false,
  badgeByIndex,
  onSelectCoords,
  onDoubleClickCoords,
}) => {
  const [hoveredSpec, setHoveredSpec] = useState<GlobeCityMarkerSpec | null>(null);
  const [hoveredPos, setHoveredPos] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  const cityMarkers = useMemo(() => specs, [specs]);
  if (cityMarkers.length === 0) return null;

  const setMarkerRef = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) domRefs.current.markers.set(id, el);
    else domRefs.current.markers.delete(id);
  };

  const setLabelRef = (id: string) => (el: HTMLDivElement | null) => {
    if (el) domRefs.current.labels.set(id, el);
    else domRefs.current.labels.delete(id);
  };

  const handleHoverEnter = (spec: GlobeCityMarkerSpec, e: React.MouseEvent<HTMLButtonElement>) => {
    const parent = e.currentTarget.parentElement;
    if (parent) {
      const pr = parent.getBoundingClientRect();
      const br = e.currentTarget.getBoundingClientRect();
      setHoveredPos({
        x: br.left - pr.left + br.width * 0.5,
        y: br.top - pr.top + br.height * 0.5,
      });
    }
    setHoveredSpec(spec);
  };

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
      {cityMarkers.map((spec) => {
        if (spec.kind === 'spaceport') {
          return (
            <button
              key={spec.id}
              ref={setMarkerRef(spec.id)}
              type="button"
              aria-label={spec.site.spaceportName || `${spec.site.name || 'City'} Spaceport`}
              style={{ visibility: 'hidden', opacity: 0, left: 0, top: 0 }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectCoords({ lat: spec.lat, lon: spec.lon });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onDoubleClickCoords({ lat: spec.lat, lon: spec.lon });
              }}
              onMouseEnter={(e) => handleHoverEnter(spec, e)}
              onMouseLeave={() => setHoveredSpec((prev) => (prev?.id === spec.id ? null : prev))}
              className="absolute size-4 rounded-sm flex items-center justify-center bg-[#061826]/90 border border-cyan-400/90 text-cyan-300 shadow-[0_0_6px_rgba(34,211,238,0.45)] hover:scale-125 focus:outline-none focus:ring-2 focus:ring-cyan-400 cursor-pointer transition-opacity duration-75"
            >
              <Rocket className="size-2.5" />
            </button>
          );
        }

        const override = badgeByIndex?.[spec.rank];
        const isCapital = !districtBadgeMode && spec.rank === 0;
        const ringColor = override?.colorHex || (isCapital ? '#f5b84c' : empireColor || '#e2e8f0');
        const markerSize = districtBadgeMode ? 'size-[18px]' : isCapital ? 'size-5' : spec.rank < 4 ? 'size-4' : 'size-3.5';
        const iconSize = districtBadgeMode ? 'size-2.5' : isCapital ? 'size-2.5' : 'size-2';

        return (
          <React.Fragment key={spec.id}>
            <button
              ref={setMarkerRef(spec.id)}
              type="button"
              aria-label={override?.label || spec.site.name || `Site ${spec.rank + 1}`}
              style={{
                visibility: 'hidden',
                opacity: 0,
                left: 0,
                top: 0,
                borderColor: ringColor,
                color: ringColor,
                boxShadow: isCapital ? '0 0 8px rgba(245,184,76,0.55)' : undefined,
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectCoords({ lat: spec.lat, lon: spec.lon });
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onDoubleClickCoords({ lat: spec.lat, lon: spec.lon });
              }}
              onMouseEnter={(e) => handleHoverEnter(spec, e)}
              onMouseLeave={() => setHoveredSpec((prev) => (prev?.id === spec.id ? null : prev))}
              className={`absolute rounded-full flex items-center justify-center bg-[#060b16]/90 border hover:scale-125 focus:outline-none focus:ring-2 focus:ring-accent cursor-pointer shadow-[0_1px_6px_rgba(0,0,0,0.75)] transition-opacity duration-75 ${markerSize}`}
            >
              {districtBadgeMode ? (
                <DistrictBadgeIcon district={override?.district} className={iconSize} />
              ) : isCapital ? (
                <Crown className={iconSize} />
              ) : spec.site.isFloating ? (
                <Waves className={iconSize} />
              ) : spec.site.isDomed ? (
                <Shield className={iconSize} />
              ) : (
                <Building2 className={iconSize} />
              )}
            </button>

            {!districtBadgeMode && spec.showLabelCandidate && (
              <div
                ref={setLabelRef(spec.id)}
                style={{ visibility: 'hidden', opacity: 0, left: 0, top: 0 }}
                className="pointer-events-none absolute whitespace-nowrap px-1.5 py-0.5 rounded bg-[#050912]/80 border border-white/10 text-[9px] font-medium text-ink shadow-sm"
              >
                {spec.site.name}
              </div>
            )}
          </React.Fragment>
        );
      })}

      {hoveredSpec && (
        <div
          style={{
            left: hoveredPos.x + 14,
            top: Math.max(10, hoveredPos.y - 12),
          }}
          className="pointer-events-none absolute z-30 zk-overlay-panel px-2.5 py-2 text-[10px] min-w-[165px] max-w-[230px] shadow-lg"
        >
          <div className="flex items-center gap-1.5 font-semibold text-ink">
            {hoveredSpec.kind === 'spaceport' ? (
              <Rocket className="size-3 text-cyan-300 shrink-0" />
            ) : hoveredSpec.rank === 0 ? (
              <Crown className="size-3 text-accent shrink-0" />
            ) : (
              <Building2 className="size-3 text-ink-2 shrink-0" />
            )}
            <span className="truncate">
              {hoveredSpec.kind === 'spaceport'
                ? hoveredSpec.site.spaceportName || `${hoveredSpec.site.name || 'City'} Spaceport`
                : hoveredSpec.site.name || `City #${hoveredSpec.rank + 1}`}
            </span>
          </div>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-ink-2">
            {hoveredSpec.kind === 'city' ? (
              <>
                <span className="font-mono text-ink zk-num">
                  Pop {formatCityPopulation(hoveredSpec.site.population)}
                </span>
                <span>
                  {hoveredSpec.rank === 0
                    ? 'Capital'
                    : hoveredSpec.site.isFloating
                      ? 'Floating'
                      : hoveredSpec.site.isDomed
                        ? 'Domed'
                        : 'City'}
                </span>
              </>
            ) : (
              <span className="text-cyan-300">Orbital Spaceport</span>
            )}
            {hoveredSpec.kind === 'city' && hoveredSpec.site.hasOceanPort && (
              <span className="inline-flex items-center gap-0.5 text-teal-300">
                <Anchor className="size-2.5" /> Port
              </span>
            )}
            {hoveredSpec.kind === 'city' && hoveredSpec.site.hasSpaceport && (
              <span className="inline-flex items-center gap-0.5 text-cyan-300">
                <Rocket className="size-2.5" /> Starport
              </span>
            )}
          </div>
          <div className="mt-0.5 font-mono text-[9px] text-ink-3 zk-num">
            {hoveredSpec.lat.toFixed(1)}°, {hoveredSpec.lon.toFixed(1)}° · Click inspect · Dbl-click land
          </div>
        </div>
      )}
    </div>
  );
};
