/**
 * Depth-sorted SVG Star node builder for SystemOrreryView.
 */

import React from 'react';
import type { RealisticStarSystemResult } from '../../../core/data/starSystemData';
import type { RealisticStarNode } from '../../../types/astrophysics';
import { getProceduralStarSpriteDataUrl } from '../../../core/rendering/starPortraitRenderer';
import { type SelectedMapEntity, type Vec2AU, clamp } from '../types';
import type { OrreryProjection } from './orrery2dTypes';
import type { DepthNode } from './Orrery2DPlanetNodes';

export function buildStarDepthNode(params: {
  st: RealisticStarNode;
  sIdx: number;
  res: RealisticStarSystemResult;
  starPosAU: Vec2AU;
  orreryPxPerAU: number;
  orreryTimeYr: number;
  showLabels: boolean;
  proj: OrreryProjection;
  handleTrackBody: (entity: SelectedMapEntity) => void;
  handleZoomToEntity: (entity: SelectedMapEntity) => void;
  setSelectedEntity: React.Dispatch<React.SetStateAction<SelectedMapEntity | null>>;
}): DepthNode | null {
  const {
    st,
    sIdx,
    res,
    starPosAU,
    orreryPxPerAU,
    orreryTimeYr,
    showLabels,
    proj,
    handleTrackBody,
    handleZoomToEntity,
    setSelectedEntity,
  } = params;

  const sProj = proj.project3D(starPosAU.x, starPosAU.y, 0);
  const starZone = res.zones.find((z) => z.title.startsWith(`Star ${st.label} `));
  const firstBody = starZone?.bodies[0];
  const minOrbitAU = firstBody
    ? firstBody.a * (1 - (firstBody.kind === 'planet' ? firstBody.e : 0))
    : res.hierarchy.splits[0]
      ? res.hierarchy.splits[0].a_AU * 0.35
      : 0.25;
  const starBaseRadAU = Math.max(
    0.012,
    Math.min(0.35, 0.035 * Math.sqrt(Math.max(0.08, st.radius || 1.0)))
  );
  const maxStarAU = Math.max(0.008, minOrbitAU * 0.42);
  const starRadAU = Math.min(starBaseRadAU, maxStarAU);
  const sRad = clamp(starRadAU * orreryPxPerAU * sProj.scale, 5.0, 260);
  if (!proj.isCircleInViewport(sProj.x, sProj.y, sRad * 2.4 + 32, 64)) return null;

  const catLower = (st.category || '').toLowerCase();
  const spLower = (st.spectralType || '').toLowerCase();
  const isSMBH = catLower.includes('supermassive') || spLower.includes('smbh') || st.mass > 999999;
  const isBH =
    isSMBH ||
    catLower.includes('black hole') ||
    spLower.includes('black hole') ||
    spLower === 'bh' ||
    spLower.startsWith('bh ');
  const isNeutron =
    catLower.includes('neutron') ||
    spLower.includes('neutron') ||
    spLower.includes('pulsar') ||
    spLower.includes('psr');

  const starImgSize = (sRad / 0.42) * 2;
  const starSpriteUrl = getProceduralStarSpriteDataUrl(st, 168);
  const jetLenNS = sRad * 4.2;
  const jetWNS = sRad * 0.78;
  const jetAngleDeg = 22 + Math.sin(orreryTimeYr * 6) * 18;

  return {
    zCam: sProj.zCam,
    key: `star-3d-${st.label}`,
    node: (
      <g
        key={`star-3d-${st.label}`}
        className="cursor-pointer"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          if (e.shiftKey) handleTrackBody({ kind: 'star', starIdx: sIdx });
          else handleZoomToEntity({ kind: 'star', starIdx: sIdx });
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setSelectedEntity({ kind: 'star', starIdx: sIdx });
        }}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setSelectedEntity({ kind: 'star', starIdx: sIdx });
        }}
      >
        <title>{`Star ${st.label} (${st.spectralType})`}</title>
        {isBH ? (
          (() => {
            const rH = isSMBH ? Math.max(12, sRad * 1.2) : Math.max(6, sRad * 0.9);
            const rxD = isSMBH ? rH * 2.4 : rH * 2.1;
            const ryD = isSMBH ? rH * 0.95 : rH * 0.8;
            const jetLen = rH * (isSMBH ? 4.4 : 3.8);
            const jetW = rH * (isSMBH ? 0.95 : 0.82);
            return (
              <g>
                <g transform={`translate(${sProj.x}, ${sProj.y}) rotate(-18)`} className="pointer-events-none">
                  <polygon points={`0,0 ${-jetW},${-jetLen} ${jetW},${-jetLen}`} fill="#c084fc" fillOpacity={0.28} />
                  <polygon points={`0,0 ${-jetW * 0.42},${-jetLen * 0.92} ${jetW * 0.42},${-jetLen * 0.92}`} fill="#f5d0fe" fillOpacity={0.58} />
                  <polygon points={`0,0 ${-jetW},${jetLen} ${jetW},${jetLen}`} fill="#c084fc" fillOpacity={0.28} />
                  <polygon points={`0,0 ${-jetW * 0.42},${jetLen * 0.92} ${jetW * 0.42},${jetLen * 0.92}`} fill="#f5d0fe" fillOpacity={0.58} />
                </g>
                <circle cx={sProj.x} cy={sProj.y} r={rxD * 1.4} fill="#a855f7" fillOpacity={0.25} />
                <ellipse
                  cx={sProj.x}
                  cy={sProj.y}
                  rx={rxD}
                  ry={ryD}
                  fill="none"
                  stroke="#c084fc"
                  strokeWidth={isSMBH ? 2.0 : 1.3}
                  opacity={0.88}
                  transform={`rotate(-18, ${sProj.x}, ${sProj.y})`}
                />
                <circle cx={sProj.x} cy={sProj.y} r={rH} fill="#000000" stroke="#c084fc" strokeWidth={isSMBH ? 1.6 : 1.0} />
              </g>
            );
          })()
        ) : (
          <g>
            {isNeutron && (
              <g
                transform={`translate(${sProj.x}, ${sProj.y}) rotate(${jetAngleDeg.toFixed(1)})`}
                className="pointer-events-none"
              >
                <polygon points={`0,0 ${-jetWNS},${-jetLenNS} ${jetWNS},${-jetLenNS}`} fill="#8db7dc" fillOpacity={0.3} />
                <polygon points={`0,0 ${-jetWNS},${jetLenNS} ${jetWNS},${jetLenNS}`} fill="#8db7dc" fillOpacity={0.3} />
              </g>
            )}
            <circle cx={sProj.x} cy={sProj.y} r={sRad * 2.2} fill={st.colorHex} fillOpacity={0.16} />
            <circle cx={sProj.x} cy={sProj.y} r={sRad * 1.38} fill={st.colorHex} fillOpacity={0.28} />
            <image
              href={starSpriteUrl}
              x={sProj.x - starImgSize / 2}
              y={sProj.y - starImgSize / 2}
              width={starImgSize}
              height={starImgSize}
              preserveAspectRatio="xMidYMid meet"
            />
          </g>
        )}
        {showLabels && (
          <text
            x={sProj.x}
            y={sProj.y + sRad + 10}
            fill="#ecedee"
            fontSize={clamp(8 + sRad * 0.1, 8, 10.5)}
            fontWeight="bold"
            fontFamily="monospace"
            textAnchor="middle"
          >
            Star {st.label} ({st.spectralType})
          </text>
        )}
      </g>
    ),
  };
}
