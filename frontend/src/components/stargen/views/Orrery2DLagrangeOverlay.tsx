/**
 * Lagrange Points (L1-L5), Hill Sphere, and Hohmann Transfer Orbit SVG overlay
 * for SystemOrreryView.
 */

import React from 'react';
import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
} from '../../../core/data/starSystemData';
import type { RealisticStarNode } from '../../../types/astrophysics';
import type { Vec2AU } from '../types';
import type { OrreryProjection } from './orrery2dTypes';

export function renderLagrangeOverlay2D(params: {
  b: RealisticPlanetBody;
  z: RealisticPlanetaryZone;
  bIdx: number;
  navDestIdx: number;
  zoneStar: RealisticStarNode | undefined;
  centerAU: Vec2AU;
  pos3: { wx: number; wy: number; wz: number };
  pProj: { x: number; y: number; scale: number };
  starProj: { x: number; y: number };
  pRad: number;
  visualPlanetRadAU: number;
  orreryPxPerAU: number;
  incRad: number;
  omegaNode: number;
  argPeri: number;
  theta: number;
  proj: OrreryProjection;
}): React.ReactNode {
  const {
    b,
    z,
    bIdx,
    navDestIdx,
    zoneStar,
    centerAU,
    pos3,
    pProj,
    starProj,
    pRad,
    visualPlanetRadAU,
    orreryPxPerAU,
    incRad,
    omegaNode,
    argPeri,
    theta,
    proj,
  } = params;

  const mStar = Math.max(0.08, zoneStar?.mass || 1.0);
  const qRatio = (b.massEarth * 3.003e-6) / mStar;
  const rHillPhysAU = b.a * (1 - b.e) * Math.cbrt(qRatio / 3);
  const rHillVisAU = Math.max(rHillPhysAU, visualPlanetRadAU * 2.4, b.a * 0.075);
  const rHillPx = Math.max(pRad + 9, rHillVisAU * orreryPxPerAU * pProj.scale);

  const dx3 = pos3.wx - centerAU.x;
  const dy3 = pos3.wy - centerAU.y;
  const dz3 = pos3.wz;
  const dist3 = Math.max(1e-6, Math.hypot(dx3, dy3, dz3));
  const ux = dx3 / dist3;
  const uy = dy3 / dist3;
  const uz = dz3 / dist3;

  const l1Proj = proj.project3D(
    pos3.wx - ux * rHillVisAU,
    pos3.wy - uy * rHillVisAU,
    pos3.wz - uz * rHillVisAU
  );
  const l2Proj = proj.project3D(
    pos3.wx + ux * rHillVisAU,
    pos3.wy + uy * rHillVisAU,
    pos3.wz + uz * rHillVisAU
  );
  const l3Pos = proj.evalKepler3D(centerAU, b.a, b.e, incRad, omegaNode, argPeri, theta + Math.PI);
  const l4Pos = proj.evalKepler3D(
    centerAU,
    b.a,
    b.e,
    incRad,
    omegaNode,
    argPeri,
    theta + Math.PI / 3
  );
  const l5Pos = proj.evalKepler3D(
    centerAU,
    b.a,
    b.e,
    incRad,
    omegaNode,
    argPeri,
    theta - Math.PI / 3
  );
  const l3Proj = proj.project3D(l3Pos.wx, l3Pos.wy, l3Pos.wz);
  const l4Proj = proj.project3D(l4Pos.wx, l4Pos.wy, l4Pos.wz);
  const l5Proj = proj.project3D(l5Pos.wx, l5Pos.wy, l5Pos.wz);

  const neighborPlanet = (() => {
    const selDest = z.bodies[navDestIdx];
    if (navDestIdx !== bIdx && selDest && selDest.kind === 'planet') {
      return { body: selDest, idx: navDestIdx };
    }
    for (let i = bIdx + 1; i < z.bodies.length; i++) {
      const cand = z.bodies[i];
      if (cand.kind === 'planet') return { body: cand, idx: i };
    }
    for (let i = bIdx - 1; i >= 0; i--) {
      const cand = z.bodies[i];
      if (cand.kind === 'planet') return { body: cand, idx: i };
    }
    return null;
  })();

  let hohmannPath = '';
  let hohmannMid = { x: 0, y: 0 };
  let hohmannDvTotal = 0;

  if (neighborPlanet) {
    const r1 = b.a;
    const r2 = neighborPlanet.body.a;
    const aTrans = (r1 + r2) / 2;
    const v1 = 29.784 * Math.sqrt(mStar / r1);
    const v2 = 29.784 * Math.sqrt(mStar / r2);
    const vTrans1 = 29.784 * Math.sqrt(mStar * (2 / r1 - 1 / aTrans));
    const vTrans2 = 29.784 * Math.sqrt(mStar * (2 / r2 - 1 / aTrans));
    hohmannDvTotal = Math.abs(vTrans1 - v1) + Math.abs(v2 - vTrans2);

    const steps = 28;
    const pts: string[] = [];
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const dTheta = u * Math.PI;
      const eTrans = Math.abs(r2 - r1) / (r1 + r2);
      const pSemi = aTrans * (1 - eTrans * eTrans);
      const cosNu = r2 >= r1 ? Math.cos(dTheta) : -Math.cos(dTheta);
      const rStep = pSemi / Math.max(0.05, 1 + eTrans * cosNu);
      const pt3 = proj.evalKepler3D(centerAU, rStep, 0, incRad, omegaNode, argPeri, theta + dTheta);
      const pr = proj.project3D(pt3.wx, pt3.wy, pt3.wz);
      pts.push(`${s === 0 ? 'M' : 'L'}${pr.x.toFixed(1)},${pr.y.toFixed(1)}`);
      if (s === Math.floor(steps / 2)) hohmannMid = { x: pr.x, y: pr.y };
    }
    hohmannPath = pts.join(' ');
  }

  const lagrangePts = [
    { id: 'L1', p: l1Proj, stable: false },
    { id: 'L2', p: l2Proj, stable: false },
    { id: 'L3', p: l3Proj, stable: false },
    { id: 'L4', p: l4Proj, stable: true },
    { id: 'L5', p: l5Proj, stable: true },
  ];

  return (
    <g className="pointer-events-none">
      <polygon
        points={`${starProj.x.toFixed(1)},${starProj.y.toFixed(1)} ${pProj.x.toFixed(1)},${pProj.y.toFixed(1)} ${l4Proj.x.toFixed(1)},${l4Proj.y.toFixed(1)}`}
        fill="rgba(95, 191, 146, 0.035)"
        stroke="rgba(95, 191, 146, 0.28)"
        strokeWidth={1}
        strokeDasharray="3,3"
      />
      <polygon
        points={`${starProj.x.toFixed(1)},${starProj.y.toFixed(1)} ${pProj.x.toFixed(1)},${pProj.y.toFixed(1)} ${l5Proj.x.toFixed(1)},${l5Proj.y.toFixed(1)}`}
        fill="rgba(95, 191, 146, 0.035)"
        stroke="rgba(95, 191, 146, 0.28)"
        strokeWidth={1}
        strokeDasharray="3,3"
      />
      <circle
        cx={pProj.x}
        cy={pProj.y}
        r={rHillPx}
        fill="rgba(141, 183, 220, 0.04)"
        stroke="rgba(141, 183, 220, 0.45)"
        strokeWidth={1.1}
        strokeDasharray="2,2"
      />
      {hohmannPath && (
        <g>
          <path
            d={hohmannPath}
            fill="none"
            stroke="#e3a849"
            strokeWidth={1.6}
            strokeDasharray="5,3"
            opacity={0.88}
          />
          <rect
            x={hohmannMid.x - 42}
            y={hohmannMid.y - 9}
            width={84}
            height={16}
            rx={4}
            fill="rgba(15, 16, 19, 0.88)"
            stroke="rgba(227, 168, 73, 0.55)"
            strokeWidth={0.9}
          />
          <text
            x={hohmannMid.x}
            y={hohmannMid.y + 2.5}
            fill="#e3a849"
            fontSize={8.5}
            fontFamily="monospace"
            fontWeight="bold"
            textAnchor="middle"
          >
            dV {hohmannDvTotal.toFixed(1)} km/s
          </text>
        </g>
      )}
      {lagrangePts.map((lp) => (
        <g key={lp.id} transform={`translate(${lp.p.x.toFixed(1)}, ${lp.p.y.toFixed(1)})`}>
          {lp.stable ? (
            <polygon points="0,-4.5 4.2,3.2 -4.2,3.2" fill="#5fbf92" stroke="#08090b" strokeWidth={1} />
          ) : (
            <polygon points="0,-4 4,0 0,4 -4,0" fill="#8db7dc" stroke="#08090b" strokeWidth={1} />
          )}
          <text
            x={0}
            y={-6.5}
            fill={lp.stable ? '#5fbf92' : '#8db7dc'}
            fontSize={8.5}
            fontFamily="monospace"
            fontWeight="bold"
            textAnchor="middle"
          >
            {lp.id}
          </text>
        </g>
      ))}
    </g>
  );
}
