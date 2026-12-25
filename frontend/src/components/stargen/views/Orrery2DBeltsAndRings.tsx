/**
 * SVG asteroid belt swarms and planetary micro-asteroid rings (back/front split)
 * for SystemOrreryView.
 */

import React from 'react';
import type {
  RealisticBeltBody,
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../core/data/starSystemData';
import { keplerAngularVelRadPerYr } from '../math/kepler';
import { type SelectedMapEntity, type Vec2AU, clamp } from '../types';
import type { OrreryProjection } from './orrery2dTypes';

export function renderBelt2DNode(params: {
  b: RealisticBeltBody;
  z: RealisticPlanetaryZone;
  zIdx: number;
  bIdx: number;
  centerAU: Vec2AU;
  theta: number;
  orreryTimeYr: number;
  orreryPxPerAU: number;
  orreryIncScale: number;
  showLabels: boolean;
  proj: OrreryProjection;
  handleTrackBody: (entity: SelectedMapEntity) => void;
  handleZoomToEntity: (entity: SelectedMapEntity) => void;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
}): React.ReactNode {
  const {
    b,
    z,
    zIdx,
    bIdx,
    centerAU,
    theta,
    orreryTimeYr,
    orreryPxPerAU,
    orreryIncScale,
    showLabels,
    proj,
    handleTrackBody,
    handleZoomToEntity,
    setSelectedEntity,
  } = params;

  const rOrbitPx = b.a * orreryPxPerAU;
  if (rOrbitPx > 90000) return null;
  const beltHalfWidthAU = Math.max(b.a * 0.06, b.beltWidth);
  if (
    !proj.doesRadialBandIntersectViewport(
      centerAU,
      Math.max(0, b.a - beltHalfWidthAU * 1.3),
      b.a + beltHalfWidthAU * 1.3
    )
  ) {
    return null;
  }

  const beltHitWidthPx = clamp(beltHalfWidthAU * 2 * orreryPxPerAU, 10, 80);
  const beltInc = b.incDeg ?? 1.8;
  const beltNode = ((b.omegaNodeDeg ?? bIdx * 15) * Math.PI) / 180;
  const beltIncRad = (clamp(beltInc * orreryIncScale, 0, 75) * Math.PI) / 180;
  const beltLblPos3 = proj.evalKepler3D(centerAU, b.a, 0.02, beltIncRad, beltNode, 0, theta);
  const bLblPt = proj.project3D(beltLblPos3.wx, beltLblPos3.wy, beltLblPos3.wz);
  const isIceBelt =
    b.role.toLowerCase().includes('kuiper') ||
    b.role.toLowerCase().includes('icy') ||
    b.a >= z.a_snow;
  const rockPalette = isIceBelt
    ? ['#cbd5e1', '#94a3b8', '#bae6fd', '#64748b']
    : ['#a8a29e', '#78716c', '#cbd5e1', '#94a3b8'];

  const numAsteroids = 165;
  const asteroidNodes: React.ReactNode[] = [];
  const beltSpanPx = beltHalfWidthAU * orreryPxPerAU;
  const beltScaleFactor = clamp(Math.pow(beltSpanPx / 18, 0.35), 0.55, 1.55);

  for (let k = 0; k < numAsteroids; k++) {
    const h1 = Math.sin(k * 127.1 + bIdx * 311.7 + zIdx * 74.7) * 43758.5453;
    const u1 = h1 - Math.floor(h1);
    const h2 = Math.sin(k * 269.5 + bIdx * 183.3 + zIdx * 19.1) * 43758.5453;
    const u2 = h2 - Math.floor(h2);
    const h3 = Math.sin(k * 419.2 + bIdx * 97.1 + zIdx * 53.3) * 43758.5453;
    const u3 = h3 - Math.floor(h3);

    const radialFrac = (u1 + u2 - 1.0) * 0.95;
    const aAst = Math.max(0.02, b.a + radialFrac * beltHalfWidthAU);
    const astAngle =
      (k / numAsteroids) * Math.PI * 2 +
      (u3 - 0.5) * 0.08 +
      orreryTimeYr * keplerAngularVelRadPerYr(aAst, z.mass);
    const astPos3 = proj.evalKepler3D(centerAU, aAst, 0.02, beltIncRad, beltNode, 0, astAngle);
    const zScatterAU =
      astPos3.wz + (u2 - 0.5) * 0.04 * aAst * Math.sin(astAngle + k * 0.7);
    const astProj = proj.project3D(astPos3.wx, astPos3.wy, zScatterAU);

    if (!proj.isCircleInViewport(astProj.x, astProj.y, 4, 16)) continue;

    const baseRockSz = 0.35 + Math.pow(u3, 2.6) * 0.58;
    const rockRad = clamp(baseRockSz * beltScaleFactor * astProj.scale, 0.35, 1.4);
    const col = rockPalette[k % rockPalette.length];
    const rotDeg = Math.round(u1 * 360 + orreryTimeYr * 90);
    asteroidNodes.push(
      <ellipse
        key={k}
        cx={astProj.x}
        cy={astProj.y}
        rx={rockRad * (1.12 + (k % 3) * 0.18)}
        ry={rockRad * (0.72 + ((k + 1) % 3) * 0.12)}
        transform={`rotate(${rotDeg} ${astProj.x.toFixed(1)} ${astProj.y.toFixed(1)})`}
        fill={col}
        fillOpacity={0.5 + u3 * 0.4}
      />
    );
  }

  const beltPath =
    rOrbitPx <= 3200
      ? proj.buildKepler3DPath(centerAU, b.a, 0.02, beltIncRad, beltNode, 0, 60)
      : '';
  if (!beltPath && asteroidNodes.length === 0) return null;

  return (
    <g
      key={`belt-3d-${zIdx}-${bIdx}`}
      className="cursor-pointer"
      onClick={(e) => {
        e.stopPropagation();
        if (e.shiftKey) handleTrackBody({ kind: 'belt', zoneIdx: zIdx, bodyIdx: bIdx });
        else handleZoomToEntity({ kind: 'belt', zoneIdx: zIdx, bodyIdx: bIdx });
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setSelectedEntity({ kind: 'belt', zoneIdx: zIdx, bodyIdx: bIdx });
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        setSelectedEntity({ kind: 'belt', zoneIdx: zIdx, bodyIdx: bIdx });
      }}
    >
      <title>{`${b.role || 'Asteroid Belt'} (${b.a.toFixed(2)} AU)`}</title>
      {beltPath && (
        <path
          d={beltPath}
          fill="none"
          stroke={isIceBelt ? 'rgba(186, 230, 253, 0.04)' : 'rgba(168, 162, 158, 0.04)'}
          strokeWidth={beltHitWidthPx}
        />
      )}
      {asteroidNodes}
      {showLabels && rOrbitPx > 36 && proj.isCircleInViewport(bLblPt.x, bLblPt.y, 48, 24) && (
        <text
          x={bLblPt.x}
          y={bLblPt.y - 6}
          fill="#94a3b8"
          fontSize={8.5}
          fontFamily="monospace"
          textAnchor="middle"
        >
          #{bIdx + 1} ({b.a.toFixed(2)} AU)
        </text>
      )}
    </g>
  );
}

export function buildPlanetRings2D(params: {
  b: RealisticPlanetBody;
  zIdx: number;
  bIdx: number;
  pRad: number;
  px: number;
  py: number;
  orreryPitch: number;
  orreryTimeYr: number;
}): { ringBackNodes: React.ReactNode[]; ringFrontNodes: React.ReactNode[] } {
  const { b, zIdx, bIdx, pRad, px, py, orreryPitch, orreryTimeYr } = params;
  const ringBackNodes: React.ReactNode[] = [];
  const ringFrontNodes: React.ReactNode[] = [];
  if (!b.ringSystem || pRad <= 2.6) return { ringBackNodes, ringFrontNodes };

  const rSys = b.ringSystem;
  const tau = rSys.opticalDepth;
  const densityNorm = clamp(Math.sqrt(tau / 1.45), 0.14, 1.15);
  const isMajorRing = tau >= 0.9 || rSys.ringClass.includes('Major');
  const isDenseRing =
    !isMajorRing &&
    (tau >= 0.28 || rSys.ringClass.includes('Silicate') || rSys.ringClass.includes('Roche'));

  const rInnerPx = pRad * rSys.innerRadiusRp;
  const rOuterPx = pRad * Math.min(2.38, rSys.outerRadiusRp);
  const tiltY = Math.max(0.24, Math.abs(Math.cos(orreryPitch)));
  const ringFrontSign = Math.sin(orreryPitch) < 0 ? -1 : 1;
  const ringSeed = zIdx * 997 + bIdx * 313 + Math.round(b.a * 1000);
  const speckCount = Math.round(clamp(22 + tau * 115, 26, 195));

  const baseRingRgb =
    rSys.iceFrac >= 0.5
      ? '186, 230, 253'
      : rSys.metalFrac >= 0.28
        ? '212, 212, 216'
        : '214, 190, 156';

  const pushRingletArcs = (keyPrefix: string, rx: number, strokeW: number, opacity: number) => {
    if (rx <= 0 || strokeW <= 0.1 || opacity <= 0.01) return;
    const ry = rx * tiltY;
    const xL = (px - rx).toFixed(2);
    const xR = (px + rx).toFixed(2);
    const yC = py.toFixed(2);
    const rxS = rx.toFixed(2);
    const ryS = ry.toFixed(2);
    const upperArc = (
      <path
        key={`${keyPrefix}-upper`}
        d={`M ${xL} ${yC} A ${rxS} ${ryS} 0 0 1 ${xR} ${yC}`}
        fill="none"
        stroke={`rgba(${baseRingRgb}, ${opacity.toFixed(3)})`}
        strokeWidth={strokeW}
      />
    );
    const lowerArc = (
      <path
        key={`${keyPrefix}-lower`}
        d={`M ${xR} ${yC} A ${rxS} ${ryS} 0 0 1 ${xL} ${yC}`}
        fill="none"
        stroke={`rgba(${baseRingRgb}, ${opacity.toFixed(3)})`}
        strokeWidth={strokeW}
      />
    );
    if (ringFrontSign >= 0) {
      ringBackNodes.push(upperArc);
      ringFrontNodes.push(lowerArc);
    } else {
      ringFrontNodes.push(upperArc);
      ringBackNodes.push(lowerArc);
    }
  };

  const spanPx = Math.max(1.2, rOuterPx - rInnerPx);
  if (isMajorRing) {
    const bandAlpha = clamp(0.24 + 0.16 * densityNorm, 0.26, 0.44);
    pushRingletArcs('ring-major-B', rInnerPx + spanPx * 0.3, spanPx * 0.48, bandAlpha);
    pushRingletArcs('ring-major-A', rInnerPx + spanPx * 0.81, spanPx * 0.28, bandAlpha * 0.78);
  } else if (isDenseRing) {
    pushRingletArcs(
      'ring-dense-main',
      rInnerPx + spanPx * 0.5,
      spanPx * 0.68,
      clamp(0.11 + 0.14 * densityNorm, 0.14, 0.25)
    );
  } else {
    pushRingletArcs(
      'ring-faint-dust',
      rInnerPx + spanPx * 0.5,
      spanPx * 0.45,
      clamp(0.03 + 0.06 * densityNorm, 0.035, 0.085)
    );
  }

  for (let k = 0; k < speckCount; k++) {
    const u1 = (((Math.sin((k + 1) * 12.9898 + ringSeed) * 43758.5453) % 1) + 1) % 1;
    const u2 = (((Math.sin((k + 1) * 78.233 + ringSeed * 1.7) * 43758.5453) % 1) + 1) % 1;
    const u3 = (((Math.sin((k + 1) * 39.425 + ringSeed * 2.3) * 43758.5453) % 1) + 1) % 1;

    let uRad = u2;
    if (isMajorRing && Math.abs(uRad - 0.62) < 0.045) uRad = uRad < 0.62 ? 0.56 : 0.68;
    else if (isDenseRing && Math.abs(uRad - 0.62) < 0.025) uRad = uRad < 0.62 ? 0.59 : 0.65;

    const rPx = rInnerPx + uRad * (rOuterPx - rInnerPx);
    const keplerRate = 22 / Math.pow(1 + uRad * 0.8, 1.5);
    const ang = u1 * Math.PI * 2 + orreryTimeYr * keplerRate;
    const sx = px + rPx * Math.cos(ang);
    const sy = py + rPx * Math.sin(ang) * tiltY;
    const isIce = u3 < rSys.iceFrac;
    const isMetal = !isIce && u3 < rSys.iceFrac + rSys.metalFrac;
    const col = isIce ? '#e0f2fe' : isMetal ? '#d4d4d8' : '#c7b299';
    const densitySizeScale = isMajorRing ? 1.15 : isDenseRing ? 0.98 : 0.78;
    const speckSz = clamp(
      (0.42 + (k % 3) * 0.24) * clamp(pRad / 14, 0.65, 1.65) * densitySizeScale,
      0.32,
      1.65
    );
    const speckAlpha = clamp(0.22 + 0.52 * densityNorm + u3 * 0.24, 0.24, 0.98);
    const rotDeg = Math.round(u1 * 360 + orreryTimeYr * 120);
    const node = (
      <ellipse
        key={`ring-speck-${k}`}
        cx={sx}
        cy={sy}
        rx={speckSz * 1.25}
        ry={speckSz * 0.78}
        transform={`rotate(${rotDeg} ${sx.toFixed(1)} ${sy.toFixed(1)})`}
        fill={col}
        fillOpacity={speckAlpha}
      />
    );
    if (Math.sin(ang) * ringFrontSign < 0) ringBackNodes.push(node);
    else ringFrontNodes.push(node);
  }

  return { ringBackNodes, ringFrontNodes };
}
