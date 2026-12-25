/**
 * Zook Astro — Stellar Surface Data Contracts (Pure Types Only)
 *
 * Zero React, zero Three.js, zero generation logic.
 */

export type StarViewMode = 'globe' | 'photosphere';

export type StellarSurfaceRegime =
  | 'black_hole'
  | 'neutron_star'
  | 'white_dwarf'
  | 'brown_dwarf'
  | 'radiative_star'
  | 'convective_star';

export interface GeneratedStarPhotosphereData {
  width: number;
  height: number;
  colorRgba: Uint8Array;
  bumpRgba: Uint8Array;
  coronaHex: string;
}

export interface GeneratedStarPatchData {
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  indices: Uint32Array;
}
