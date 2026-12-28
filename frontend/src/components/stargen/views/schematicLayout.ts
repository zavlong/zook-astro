/**
 * Shared types and logarithmic AU layout calculator for SystemSchematicView.
 */

import type {
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import type { ColonyDesignation, SectorEmpire } from '../../../core/data/empireData';
import type { RealisticBinarySplit, RealisticStarNode } from '../../../types/astrophysics';
import { type SelectedMapEntity, clamp, log10 } from '../types';
import type { ColonizationOverlayController } from '../ui/useColonizationOverlay';

export interface PlanetClaimInfo {
  empire: SectorEmpire | { name: string; color: string; [key: string]: unknown };
  key?: string;
  designation: ColonyDesignation | string;
  [key: string]: unknown;
}

export interface SystemSchematicViewProps {
  systemResult: RealisticStarSystemResult;
  mapZoom?: number;
  setMapZoom?: React.Dispatch<React.SetStateAction<number>>;
  selectedEntity?: SelectedMapEntity | null;
  setSelectedEntity?: (entity: SelectedMapEntity | null) => void;
  onSelectEntity?: (entity: SelectedMapEntity | null) => void;
  setMapMode?: (mode: 'schematic' | 'orrery2d' | 'surface') => void;
  onSetMapMode?: (mode: 'schematic' | 'orrery2d' | 'surface') => void;
  handleTrackBody?: (entity: SelectedMapEntity) => void;
  onTrackBody?: (entity: SelectedMapEntity) => void;
  getPlanetClaimInfo?: (
    b: RealisticPlanetBody,
    zoneIdx: number,
    bIdx: number,
    moonIdx?: number
  ) => PlanetClaimInfo | null;
  currentEmpire?: SectorEmpire | null;
  getEmpireColonizationReadiness?: (b: RealisticPlanetBody) => unknown;
  colonizationOverlay?: ColonizationOverlayController;
}

export type LinearRow =
  | {
      rowKind: 'star';
      starIdx: number;
      star: RealisticStarNode;
      zoneIdx: number | null;
      zone: RealisticPlanetaryZone | null;
      height: number;
    }
  | {
      rowKind: 'circumbinary';
      pairName: string;
      splitIdx: number;
      split: RealisticBinarySplit | null;
      zoneIdx: number;
      zone: RealisticPlanetaryZone;
      height: number;
    };

export function buildSchematicLayout(systemResult: RealisticStarSystemResult) {
  const h = systemResult.hierarchy;
  const zones = systemResult.zones;

  let minAU = 0.012;
  let maxAU = 80;
  zones.forEach((z) => {
    minAU = Math.min(minAU, z.a_in * 0.65);
    maxAU = Math.max(maxAU, z.a_out * 1.35);
  });
  h.splits.forEach((sp) => {
    minAU = Math.min(minAU, sp.a_AU * 0.45);
    maxAU = Math.max(maxAU, sp.a_AU * 1.6, sp.pMin * 1.3);
  });
  minAU = clamp(minAU, 0.004, 0.05);
  maxAU = clamp(maxAU, 30, 5000);

  const lMin = log10(minAU);
  const lMax = log10(maxAU);

  const findStarZoneIdx = (label: string) =>
    zones.findIndex((z) => z.title.startsWith(`Star ${label} `));
  const findPZoneIdx = (pairName: string) =>
    zones.findIndex((z) => z.title.startsWith(`Circumbinary ${pairName}`));
  const findSplitIdx = (pairName: string) => h.splits.findIndex((s) => s.pair === pairName);

  const addStarRow = (rows: LinearRow[], sIdx: number) => {
    const st = h.stars[sIdx];
    if (!st) return;
    const zIdx = findStarZoneIdx(st.label);
    const z = zIdx >= 0 ? zones[zIdx] : null;
    rows.push({
      rowKind: 'star',
      starIdx: sIdx,
      star: st,
      zoneIdx: zIdx >= 0 ? zIdx : null,
      zone: z,
      height: z ? 236 : 96,
    });
  };

  const addCircumbinaryRowIfPresent = (rows: LinearRow[], pairName: string) => {
    const zIdx = findPZoneIdx(pairName);
    if (zIdx < 0) return;
    const spIdx = findSplitIdx(pairName);
    rows.push({
      rowKind: 'circumbinary',
      pairName,
      splitIdx: spIdx >= 0 ? spIdx : 0,
      split: spIdx >= 0 ? h.splits[spIdx] : null,
      zoneIdx: zIdx,
      zone: zones[zIdx],
      height: 236,
    });
  };

  const linearRows: LinearRow[] = [];
  if (h.stars.length === 1) {
    addStarRow(linearRows, 0);
  } else if (h.stars.length === 2) {
    addStarRow(linearRows, 0);
    addCircumbinaryRowIfPresent(linearRows, 'AB');
    addStarRow(linearRows, 1);
  } else if (h.stars.length === 3) {
    const isAB_C = h.splits[0]?.pair === 'AB + C';
    if (isAB_C) {
      addStarRow(linearRows, 0);
      addCircumbinaryRowIfPresent(linearRows, 'AB');
      addStarRow(linearRows, 1);
      addCircumbinaryRowIfPresent(linearRows, 'AB + C');
      addStarRow(linearRows, 2);
    } else {
      addStarRow(linearRows, 0);
      addCircumbinaryRowIfPresent(linearRows, 'A + BC');
      addStarRow(linearRows, 1);
      addCircumbinaryRowIfPresent(linearRows, 'BC');
      addStarRow(linearRows, 2);
    }
  } else {
    addStarRow(linearRows, 0);
    addCircumbinaryRowIfPresent(linearRows, 'AB');
    addStarRow(linearRows, 1);
    addCircumbinaryRowIfPresent(linearRows, 'AB + CD');
    addStarRow(linearRows, 2);
    addCircumbinaryRowIfPresent(linearRows, 'CD');
    addStarRow(linearRows, 3);
  }

  const topHeaderH = 52;
  const bottomAxisH = 54;
  const W = 1520;
  const totalRowsH = linearRows.reduce((acc, r) => acc + r.height, 0);
  const H = topHeaderH + totalRowsH + bottomAxisH;

  const treeColW = 310;
  const padR = 45;
  const trackX1 = treeColW + 25;
  const trackX2 = W - padR;

  const mx = (au: number) =>
    trackX1 +
    ((log10(Math.max(minAU, Math.min(maxAU, au))) - lMin) / (lMax - lMin)) *
      (trackX2 - trackX1);

  const auTicks = [
    0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2500,
  ].filter((t) => t >= minAU * 1.05 && t <= maxAU * 0.95);

  let curY = topHeaderH;
  const rowYInfo = linearRows.map((r) => {
    const top = curY;
    const mid = curY + r.height * 0.52;
    curY += r.height;
    return { top, mid, height: r.height };
  });

  const starRowMidY: Record<string, number> = {};
  linearRows.forEach((r, idx) => {
    if (r.rowKind === 'star') {
      starRowMidY[r.star.label] = rowYInfo[idx].mid;
    }
  });

  return {
    h,
    zones,
    linearRows,
    minAU,
    maxAU,
    topHeaderH,
    bottomAxisH,
    W,
    H,
    treeColW,
    trackX1,
    trackX2,
    mx,
    auTicks,
    rowYInfo,
    starRowMidY,
  };
}
