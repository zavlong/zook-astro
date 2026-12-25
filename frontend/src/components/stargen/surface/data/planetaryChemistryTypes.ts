/**
 * Types & deterministic math helpers for planetary surface & interior geochemistry.
 */

export type GeoActivityLevel = 'None' | 'Low' | 'Moderate' | 'High' | 'Extreme';

export interface SurfaceChemicalRow {
  name: string;
  formula: string;
  pct: number;
  color: string;
}

export interface InteriorLayerRow {
  layerName: string;
  depthRangeKm: string;
  massPct: number;
  composition: string;
  state: string;
  color: string;
}

export interface BulkElementItem {
  symbol: string;
  name: string;
  pct: number;
  color: string;
}

export interface PlanetaryChemistryProfile {
  surfaceTitle: string;
  coreMassPct: number;
  coreTempK: number;
  volcanismLevel: GeoActivityLevel;
  volcanismDesc: string;
  tectonicsLevel: GeoActivityLevel;
  tectonicsDesc: string;
  surfaceRows: SurfaceChemicalRow[];
  interiorRows: InteriorLayerRow[];
  bulkElements: BulkElementItem[];
}

export function seededNoise(seed: number, offset: number): number {
  let h = Math.imul(seed ^ (offset * 374761393), 668265263);
  h = (h ^ (h >>> 13)) * 1274126177;
  return (((h ^ (h >>> 16)) >>> 0) / 4294967295) - 0.5;
}

export function normalizeRows(rows: SurfaceChemicalRow[]): SurfaceChemicalRow[] {
  const positive = rows.map((r) => ({ ...r, pct: Math.max(0.5, r.pct) }));
  const sum = positive.reduce((acc, r) => acc + r.pct, 0) || 1;
  const scaled = positive.map((r) => ({
    ...r,
    pct: +(r.pct * (100 / sum)).toFixed(1),
  }));
  const diff = +(100 - scaled.reduce((acc, r) => acc + r.pct, 0)).toFixed(1);
  if (scaled.length > 0 && Math.abs(diff) >= 0.1) {
    scaled[0].pct = +(scaled[0].pct + diff).toFixed(1);
  }
  return scaled.sort((a, b) => b.pct - a.pct);
}

export function normalizeElements(items: BulkElementItem[]): BulkElementItem[] {
  const positive = items.map((r) => ({ ...r, pct: Math.max(0.5, r.pct) }));
  const sum = positive.reduce((acc, r) => acc + r.pct, 0) || 1;
  const scaled = positive.map((r) => ({
    ...r,
    pct: +(r.pct * (100 / sum)).toFixed(1),
  }));
  const diff = +(100 - scaled.reduce((acc, r) => acc + r.pct, 0)).toFixed(1);
  if (scaled.length > 0 && Math.abs(diff) >= 0.1) {
    scaled[0].pct = +(scaled[0].pct + diff).toFixed(1);
  }
  return scaled.sort((a, b) => b.pct - a.pct);
}
