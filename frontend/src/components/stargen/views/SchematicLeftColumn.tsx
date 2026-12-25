/**
 * Left hierarchy spine, binary split connectors, and star / circumbinary row cards
 * for SystemSchematicView.
 */

import React from 'react';
import type { RealisticHierarchyResult } from '../../../core/data/starSystemData';
import type { RealisticBinarySplit } from '../../../types/astrophysics';
import { getProceduralStarSpriteDataUrl } from '../../../core/rendering/starPortraitRenderer';
import { type SelectedMapEntity, clamp, log10 } from '../types';
import type { LinearRow } from './schematicLayout';

export const SchematicBinaryConnectors: React.FC<{
  h: RealisticHierarchyResult;
  topHeaderH: number;
  H: number;
  starRowMidY: Record<string, number>;
  selectEntity: (entity: SelectedMapEntity | null) => void;
}> = ({ h, topHeaderH, H, starRowMidY, selectEntity }) => {
  if (h.stars.length < 2) return null;

  return (
    <g>
      <line
        x1={26}
        y1={starRowMidY[h.stars[0].label] || topHeaderH + 40}
        x2={26}
        y2={starRowMidY[h.stars[h.stars.length - 1].label] || H - 80}
        stroke="#8db7dc"
        strokeWidth={2}
        strokeDasharray="4,3"
      />
      {h.stars.map((st) => {
        const y = starRowMidY[st.label];
        if (y == null) return null;
        return (
          <line
            key={`branch-${st.label}`}
            x1={26}
            y1={y}
            x2={42}
            y2={y}
            stroke="#8db7dc"
            strokeWidth={1.5}
          />
        );
      })}
      {h.stars.slice(0, -1).map((st1, i) => {
        const st2 = h.stars[i + 1];
        const y1 = starRowMidY[st1.label];
        const y2 = starRowMidY[st2.label];
        if (y1 == null || y2 == null) return null;
        const yMid = (y1 + y2) / 2;

        let split: RealisticBinarySplit | undefined;
        if (h.stars.length === 2) {
          split = h.splits.find((s) => s.pair === 'AB') || h.splits[0];
        } else if (h.stars.length === 3) {
          split =
            i === 0
              ? h.splits.find((s) => s.pair === 'AB' || s.pair === 'A + BC') || h.splits[0]
              : h.splits.find((s) => s.pair === 'BC' || s.pair === 'AB + C') || h.splits[1];
        } else if (h.stars.length === 4) {
          split =
            i === 0
              ? h.splits.find((s) => s.pair === 'AB')
              : i === 1
                ? h.splits.find((s) => s.pair === 'AB + CD')
                : h.splits.find((s) => s.pair === 'CD');
        }

        if (!split) return null;
        const distLabel =
          split.a_AU >= 100
            ? `${Math.round(split.a_AU)} AU`
            : split.a_AU < 1
              ? `${split.a_AU.toFixed(2)} AU`
              : `${split.a_AU.toFixed(1)} AU`;
        const spIdx = h.splits.findIndex((s) => s === split);

        return (
          <g
            key={`split-gap-${i}`}
            className="cursor-pointer"
            onClick={() => {
              if (spIdx >= 0) selectEntity({ kind: 'split', splitIdx: spIdx });
            }}
          >
            <circle cx={26} cy={yMid} r={3} fill="#8db7dc" />
            <line x1={26} y1={yMid} x2={44} y2={yMid} stroke="#8db7dc" strokeWidth={1.5} />
            <rect
              x={44}
              y={yMid - 11}
              width={80}
              height={22}
              rx={5}
              fill="#0f1013"
              stroke="#8db7dc"
              strokeWidth={1.2}
            />
            <text
              x={84}
              y={yMid + 4}
              fill="#8db7dc"
              fontSize={10}
              fontWeight="bold"
              fontFamily="monospace"
              textAnchor="middle"
            >
              {distLabel}
            </text>
          </g>
        );
      })}
    </g>
  );
};

export const SchematicRowLeftNode: React.FC<{
  row: LinearRow;
  midY: number;
  selectedEntity: SelectedMapEntity | null;
  selectEntity: (entity: SelectedMapEntity | null) => void;
  changeMapMode: (mode: 'schematic' | 'orrery2d' | 'surface') => void;
  trackBody: (entity: SelectedMapEntity) => void;
}> = ({ row, midY, selectedEntity, selectEntity, changeMapMode, trackBody }) => {
  if (row.rowKind === 'circumbinary') {
    return (
      <g
        className="cursor-pointer"
        onClick={() => selectEntity({ kind: 'split', splitIdx: row.splitIdx })}
      >
        <line x1={26} y1={midY} x2={42} y2={midY} stroke="#e3a849" strokeWidth={2} />
        <rect
          x={42}
          y={midY - 28}
          width={262}
          height={56}
          rx={8}
          fill="#15161a"
          stroke="#e3a849"
          strokeWidth={1.4}
          strokeDasharray="5,3"
        />
        <text
          x={173}
          y={midY - 6}
          fill="#e3a849"
          fontSize={11.5}
          fontWeight="bold"
          fontFamily="monospace"
          textAnchor="middle"
        >
          Circumbinary {row.pairName}
        </text>
        <text
          x={173}
          y={midY + 12}
          fill="#a3a6ad"
          fontSize={9.5}
          fontFamily="monospace"
          textAnchor="middle"
        >
          {row.split ? `a = ${row.split.a_AU} AU · e = ${row.split.e}` : 'Circumbinary'}
        </text>
      </g>
    );
  }

  const st = row.star;
  const sIdx = row.starIdx;
  const sRad = clamp(12 + 4 * log10(Math.max(0.08, st.mass)), 9, 20);
  const isSelected = selectedEntity?.kind === 'star' && selectedEntity.starIdx === sIdx;

  const catLower = (st.category || '').toLowerCase();
  const spLower = (st.spectralType || '').toLowerCase();
  const isSMBH =
    catLower.includes('supermassive') || spLower.includes('smbh') || st.mass > 999999;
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

  const starSpriteSize = (sRad / 0.42) * 2;
  const starSpriteUrl = getProceduralStarSpriteDataUrl(st, 96);

  return (
    <g
      className="cursor-pointer"
      onClick={(e) => {
        if (e.shiftKey) {
          changeMapMode('orrery2d');
          trackBody({ kind: 'star', starIdx: sIdx });
        } else {
          selectEntity({ kind: 'star', starIdx: sIdx });
        }
      }}
    >
      <rect
        x={42}
        y={midY - 34}
        width={262}
        height={68}
        rx={8}
        fill={isSelected ? '#1c1e23' : '#15161a'}
        stroke={isSelected ? '#e3a849' : '#2a2d36'}
        strokeWidth={isSelected ? 1.8 : 1.1}
      />
      {isBH ? (
        <g>
          <g transform={`translate(74, ${midY}) rotate(-18)`} className="pointer-events-none">
            <polygon
              points={`0,0 ${-(isSMBH ? 5.2 : 3.6)},${-(isSMBH ? 26 : 18)} ${isSMBH ? 5.2 : 3.6},${-(isSMBH ? 26 : 18)}`}
              fill="#c084fc"
              fillOpacity={0.3}
            />
            <polygon
              points={`0,0 ${-(isSMBH ? 5.2 : 3.6)},${isSMBH ? 26 : 18} ${isSMBH ? 5.2 : 3.6},${isSMBH ? 26 : 18}`}
              fill="#c084fc"
              fillOpacity={0.3}
            />
          </g>
          <ellipse
            cx={74}
            cy={midY}
            rx={isSMBH ? 15 : 9.5}
            ry={isSMBH ? 5.5 : 3.5}
            stroke="#c084fc"
            strokeWidth={1.2}
            fill="none"
            transform={`rotate(-18, 74, ${midY})`}
          />
          <circle
            cx={74}
            cy={midY}
            r={isSMBH ? 8.0 : 4.2}
            fill="#000000"
            stroke="#c084fc"
            strokeWidth={1}
          />
        </g>
      ) : (
        <g>
          {isNeutron && (
            <g transform={`translate(74, ${midY}) rotate(24)`} className="pointer-events-none">
              <polygon points="0,0 -4,-20 4,-20" fill="#8db7dc" fillOpacity={0.32} />
              <polygon points="0,0 -4,20 4,20" fill="#8db7dc" fillOpacity={0.32} />
            </g>
          )}
          <circle cx={74} cy={midY} r={sRad * 1.55} fill={st.colorHex} fillOpacity={0.22} />
          <image
            href={starSpriteUrl}
            x={74 - starSpriteSize / 2}
            y={midY - starSpriteSize / 2}
            width={starSpriteSize}
            height={starSpriteSize}
            preserveAspectRatio="xMidYMid meet"
          />
        </g>
      )}
      <text
        x={104}
        y={midY - 4}
        fill="#ecedee"
        fontSize={13}
        fontWeight="bold"
        fontFamily="sans-serif"
      >
        Star {st.label} &middot; {st.spectralType}
      </text>
      <text x={104} y={midY + 14} fill="#a3a6ad" fontSize={10.5} fontFamily="monospace">
        {st.mass} M&#8857; &middot; {st.lum} L&#8857; &middot; {st.Teff}K
      </text>
    </g>
  );
};
