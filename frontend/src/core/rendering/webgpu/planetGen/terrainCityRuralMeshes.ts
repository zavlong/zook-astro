/**
 * Zook Astro — Procedural Rural Farming, Mining, Port, Spaceport & Translucent Dome Meshes
 *
 * Variants `10..23` of the unified 24-archetype city/prop atlas plus translucent
 * geodesic dome shell geometry (`DOME_MAX_INSTANCES = 128`).
 */

import type { PropVariantRange } from './terrainRockIceMesh';
import {
  CITY_FLOATS_PER_VERT,
  MAT_BEACON,
  MAT_CONCRETE,
  MAT_CROP_WOOD,
  MAT_DOME,
  MAT_FACADE,
  MAT_METAL,
  MAT_ORE_SOIL,
  MAT_SOLAR_PANEL,
  MAT_WATER_HULL,
  PLINTH_Y,
  pushBox,
  pushConeHeap,
  pushDome,
  pushGableBox,
  pushPrism,
  pushTiltedPanel,
} from './terrainCityPrimitives';

export const DOME_MAX_INSTANCES = 128;

export function buildRuralAndInfrastructureVariant(
  verts: number[],
  inds: number[],
  v: number,
  simple: boolean
): void {
  switch (v) {
    case 10: {
      // Barn + hay bales / yard
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.06, 0.56, 0.48, MAT_CONCRETE, MAT_CONCRETE);
      pushGableBox(verts, inds, -0.08, 0.0, 0.06, 0.46, 0.78, 0.34, 0.24, MAT_CROP_WOOD, MAT_METAL);
      if (!simple) {
        pushPrism(verts, inds, 0.36, 0.16, 0.06, 0.20, 0.10, 0.10, 6, 0, MAT_CROP_WOOD, MAT_CROP_WOOD);
        pushPrism(verts, inds, 0.38, -0.10, 0.06, 0.20, 0.10, 0.10, 6, 0.4, MAT_CROP_WOOD, MAT_CROP_WOOD);
        pushBox(verts, inds, 0.36, -0.30, 0.06, 0.18, 0.12, 0.08, MAT_CROP_WOOD, MAT_METAL);
      }
      break;
    }
    case 11: {
      // Twin cylindrical grain silos + elevated water tank
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.06, 0.52, 0.46, MAT_CONCRETE, MAT_CONCRETE);
      const sides = simple ? 6 : 10;
      pushPrism(verts, inds, -0.22, 0.04, 0.06, 0.80, 0.16, 0.16, sides, 0, MAT_METAL, MAT_METAL, true);
      pushDome(verts, inds, -0.22, 0.04, 0.80, 0.16, 0.14, sides, simple ? 2 : 3, MAT_METAL);
      pushPrism(verts, inds, 0.10, 0.04, 0.06, 0.72, 0.14, 0.14, sides, 0, MAT_METAL, MAT_METAL, true);
      pushDome(verts, inds, 0.10, 0.04, 0.72, 0.14, 0.12, sides, simple ? 2 : 3, MAT_METAL);
      // Water tank on slender legs
      pushPrism(verts, inds, 0.34, -0.20, 0.06, 0.48, 0.04, 0.04, 4, 0, MAT_METAL, MAT_METAL);
      pushPrism(verts, inds, 0.34, -0.20, 0.48, 0.68, 0.13, 0.13, sides, 0, MAT_WATER_HULL, MAT_METAL, true);
      break;
    }
    case 12: {
      // Arched greenhouse / poly-tunnel / hydroponic bay
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.06, 0.54, 0.46, MAT_CONCRETE, MAT_CONCRETE);
      pushDome(verts, inds, 0, 0.16, 0.06, 0.36, 0.42, simple ? 8 : 12, simple ? 2 : 4, MAT_DOME);
      if (!simple) {
        pushBox(verts, inds, 0.0, -0.24, 0.06, 0.28, 0.40, 0.10, MAT_DOME, MAT_METAL);
        pushBox(verts, inds, 0.40, -0.24, 0.06, 0.30, 0.08, 0.08, MAT_METAL, MAT_METAL);
      }
      break;
    }
    case 13: {
      // High-tech vertical hydroponic agro-tower / parked harvester shed
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.48, 0.44, 6, 0, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.08, 0.86, 0.30, 0.24, simple ? 6 : 8, 0, MAT_DOME, MAT_METAL);
      pushPrism(verts, inds, 0, 0, 0.32, 0.38, 0.34, 0.34, 6, 0, MAT_METAL, MAT_METAL);
      pushPrism(verts, inds, 0, 0, 0.60, 0.66, 0.30, 0.30, 6, 0, MAT_METAL, MAT_METAL);
      if (!simple) {
        pushBox(verts, inds, 0, 0, 0.86, 0.96, 0.08, 0.08, MAT_BEACON, MAT_BEACON);
        pushBox(verts, inds, 0.36, 0.22, 0.08, 0.22, 0.12, 0.08, MAT_CROP_WOOD, MAT_METAL);
      }
      break;
    }
    case 14: {
      // Row-crop ridges & hay-bale cluster
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.04, 0.56, 0.52, MAT_ORE_SOIL, MAT_ORE_SOIL);
      const count = simple ? 2 : 4;
      for (let i = 0; i < count; i++) {
        const z = -0.34 + i * (0.68 / Math.max(1, count - 1));
        pushBox(verts, inds, 0, z, 0.04, 0.16, 0.48, 0.06, MAT_CROP_WOOD, MAT_CROP_WOOD);
      }
      pushPrism(verts, inds, 0.28, 0.22, 0.04, 0.26, 0.12, 0.12, 6, 0.3, MAT_CROP_WOOD, MAT_CROP_WOOD);
      break;
    }
    case 15: {
      // Mining headframe & lattice drill rig
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.48, 0.48, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.08, 0.88, 0.28, 0.10, 4, Math.PI * 0.25, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0, 0, 0.88, 0.95, 0.16, 0.10, MAT_METAL, MAT_METAL);
      if (!simple) {
        pushBox(verts, inds, 0, 0, 0.95, 1.00, 0.05, 0.05, MAT_BEACON, MAT_BEACON);
        pushBox(verts, inds, 0.30, 0.0, 0.08, 0.34, 0.14, 0.20, MAT_FACADE, MAT_METAL);
      }
      break;
    }
    case 16: {
      // Inclined conveyor truss & crusher processing shed
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.54, 0.44, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, -0.22, 0, 0.08, 0.52, 0.26, 0.28, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, 0.16, 0, 0.22, 0.44, 0.32, 0.08, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.38, 0, 0.08, 0.42, 0.10, 0.10, MAT_METAL, MAT_METAL);
      if (!simple) {
        pushBox(verts, inds, -0.22, 0.16, 0.52, 0.68, 0.10, 0.10, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    case 17: {
      // Spoil heap & ore stockpile mounds
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.05, 0.56, 0.52, MAT_ORE_SOIL, MAT_ORE_SOIL);
      pushConeHeap(verts, inds, -0.14, 0.08, 0.05, 0.58, 0.38, 0.34, simple ? 5 : 8, MAT_ORE_SOIL);
      pushConeHeap(verts, inds, 0.26, -0.18, 0.05, 0.38, 0.26, 0.24, simple ? 5 : 7, MAT_ORE_SOIL);
      if (!simple) {
        pushBox(verts, inds, 0.26, 0.24, 0.05, 0.18, 0.16, 0.10, MAT_METAL, MAT_METAL);
      }
      break;
    }
    case 18: {
      // Heavy ore storage silos & terraced pit collar
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.10, 0.54, 0.50, 8, 0, MAT_ORE_SOIL, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.10, 0.20, 0.42, 0.38, 8, 0, MAT_CONCRETE, MAT_CONCRETE);
      const sides = simple ? 6 : 10;
      pushPrism(verts, inds, -0.18, -0.06, 0.20, 0.80, 0.16, 0.16, sides, 0, MAT_METAL, MAT_METAL, true);
      pushPrism(verts, inds, 0.18, 0.08, 0.20, 0.68, 0.15, 0.15, sides, 0, MAT_METAL, MAT_METAL, true);
      if (!simple) {
        pushBox(verts, inds, 0, 0.01, 0.62, 0.68, 0.22, 0.06, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    case 19: {
      // Single Massive Hero Spaceport Megastructure Complex:
      // Wide octagonal reinforced deck apron + grand central terminal concourse & control spire +
      // dual heavy launch pads with tall lattice umbilical gantries + radial cryo-propellant tank farm.
      const padSides = simple ? 8 : 12;
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.72, 0.70, padSides, Math.PI * 0.125, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.08, 0.12, 0.60, 0.58, padSides, Math.PI * 0.125, MAT_FACADE, MAT_CONCRETE);

      // Grand central terminal concourse & soaring control spire
      pushBox(verts, inds, 0, 0, 0.12, 0.24, 0.26, 0.18, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, 0, 0, 0.24, 0.30, 0.20, 0.14, MAT_DOME, MAT_METAL);
      pushPrism(verts, inds, 0, 0, 0.30, 0.78, 0.075, 0.048, simple ? 6 : 8, 0, MAT_METAL, MAT_METAL, true);
      pushPrism(verts, inds, 0, 0, 0.78, 0.86, 0.10, 0.12, simple ? 6 : 8, 0, MAT_DOME, MAT_METAL, true);
      pushBox(verts, inds, 0, 0, 0.86, 1.00, 0.025, 0.025, MAT_BEACON, MAT_BEACON);

      // Dual heavy launch pads with tall umbilical gantry towers & swing arms
      const pads: ReadonlyArray<readonly [number, number, number]> = [[-0.40, 0.0, 1], [0.40, 0.0, -1]];
      for (const [px, pz, side] of pads) {
        pushPrism(verts, inds, px, pz, 0.08, 0.15, 0.24, 0.21, 8, Math.PI * 0.125, MAT_METAL, MAT_CONCRETE);
        pushPrism(verts, inds, px + side * 0.12, pz - 0.12, 0.15, 0.90, 0.055, 0.038, 4, Math.PI * 0.25, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, px + side * 0.02, pz - 0.06, 0.56, 0.61, 0.12, 0.03, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, px + side * 0.02, pz - 0.06, 0.74, 0.78, 0.10, 0.025, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, px + side * 0.12, pz - 0.12, 0.90, 0.97, 0.028, 0.028, MAT_BEACON, MAT_BEACON);
      }

      // Radial cryo-propellant tank farm & blast-deflector perimeter
      const tankSides = simple ? 6 : 10;
      const tanks: ReadonlyArray<readonly [number, number]> = [
        [-0.22, 0.42], [0.0, 0.46], [0.22, 0.42],
        [-0.22, -0.42], [0.22, -0.42],
      ];
      for (const [tx, tz] of tanks) {
        pushPrism(verts, inds, tx, tz, 0.08, 0.34, 0.085, 0.085, tankSides, 0, MAT_METAL, MAT_METAL, true);
        pushDome(verts, inds, tx, tz, 0.34, 0.085, 0.065, tankSides, simple ? 2 : 3, MAT_METAL);
      }
      if (!simple) {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI * 0.125;
          pushBox(verts, inds, Math.cos(a) * 0.64, Math.sin(a) * 0.64, 0.08, 0.18, 0.028, 0.028, MAT_BEACON, MAT_BEACON);
        }
      }
      break;
    }
    case 20: {
      // Spaceport cryo-propellant tanks & terminal box
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.56, 0.46, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, -0.18, -0.10, 0.08, 0.40, 0.28, 0.22, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, -0.18, -0.10, 0.40, 0.46, 0.20, 0.14, MAT_DOME, MAT_METAL);
      const sides = simple ? 6 : 10;
      pushPrism(verts, inds, 0.26, 0.16, 0.08, 0.66, 0.12, 0.12, sides, 0, MAT_METAL, MAT_METAL, true);
      pushDome(verts, inds, 0.26, 0.16, 0.66, 0.12, 0.10, sides, 2, MAT_METAL);
      pushPrism(verts, inds, 0.26, -0.18, 0.08, 0.62, 0.12, 0.12, sides, 0, MAT_METAL, MAT_METAL, true);
      if (!simple) {
        pushBox(verts, inds, -0.18, -0.10, 0.46, 0.52, 0.05, 0.05, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    case 21: {
      // OceanPort inland warehouse & cargo quay
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.58, 0.48, MAT_CONCRETE, MAT_CONCRETE);
      pushGableBox(verts, inds, -0.14, 0.0, 0.08, 0.36, 0.48, 0.32, 0.34, MAT_FACADE, MAT_METAL);
      if (!simple) {
        pushBox(verts, inds, 0.34, 0.18, 0.08, 0.24, 0.12, 0.20, MAT_CROP_WOOD, MAT_CROP_WOOD);
        pushBox(verts, inds, 0.34, -0.18, 0.08, 0.30, 0.12, 0.12, MAT_WATER_HULL, MAT_METAL);
      }
      break;
    }
    case 22: {
      // OceanPort narrow pier & thin maritime crane silhouette
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.16, 0.22, 0.64, MAT_WATER_HULL, MAT_CONCRETE);
      pushBox(verts, inds, -0.06, 0.12, 0.16, 0.78, 0.05, 0.05, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.18, 0.12, 0.72, 0.78, 0.30, 0.04, MAT_METAL, MAT_METAL);
      if (!simple) {
        pushBox(verts, inds, -0.06, 0.12, 0.78, 0.86, 0.04, 0.04, MAT_BEACON, MAT_BEACON);
        pushBox(verts, inds, 0.0, -0.48, 0.16, 0.24, 0.06, 0.06, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    case 23: {
      // Variant 23: Floating city wide octagonal/hexagonal buoyant platform skirt
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.16, 0.78, 0.72, 8, Math.PI * 0.125, MAT_WATER_HULL, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.16, 0.24, 0.64, 0.60, 6, 0, MAT_METAL, MAT_CONCRETE);
      if (!simple) {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
          pushBox(verts, inds, Math.cos(a) * 0.56, Math.sin(a) * 0.56, 0.16, 0.28, 0.05, 0.05, MAT_BEACON, MAT_BEACON);
        }
      }
      break;
    }
    case 24: {
      // Variant 24: Tilted photovoltaic panel rack array (2-3 rows on steel struts)
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.05, 0.56, 0.52, MAT_CONCRETE, MAT_CONCRETE);
      const rows = simple ? 2 : 3;
      const zStep = simple ? 0.46 : 0.34;
      const zStart = -((rows - 1) * zStep) * 0.5;
      for (let r = 0; r < rows; r++) {
        const rz = zStart + r * zStep;
        pushBox(verts, inds, -0.34, rz, 0.05, 0.34, 0.03, 0.03, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, 0.34, rz, 0.05, 0.34, 0.03, 0.03, MAT_METAL, MAT_METAL);
        pushTiltedPanel(verts, inds, 0, rz, 0.40, 0.48, 0.14, 0.03, 0.48, MAT_SOLAR_PANEL, MAT_METAL);
      }
      if (!simple) {
        pushBox(verts, inds, 0.48, 0.42, 0.05, 0.24, 0.04, 0.04, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    case 25: {
      // Variant 25: Heliostat ring & central thermal solar power tower
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.62, 0.58, 8, Math.PI * 0.125, MAT_CONCRETE, MAT_CONCRETE);
      const towerSides = simple ? 6 : 8;
      pushPrism(verts, inds, 0, 0, 0.08, 0.88, 0.13, 0.09, towerSides, 0, MAT_METAL, MAT_METAL, true);
      pushPrism(verts, inds, 0, 0, 0.88, 1.00, 0.10, 0.10, towerSides, 0, MAT_BEACON, MAT_BEACON, true);
      const mirrors = simple ? 4 : 6;
      for (let i = 0; i < mirrors; i++) {
        const a = (i / mirrors) * Math.PI * 2;
        const mx = Math.cos(a) * 0.42;
        const mz = Math.sin(a) * 0.42;
        pushBox(verts, inds, mx, mz, 0.08, 0.22, 0.03, 0.03, MAT_METAL, MAT_METAL);
        pushTiltedPanel(verts, inds, mx, mz, 0.25, 0.13, 0.10, 0.025, 0.62, MAT_SOLAR_PANEL, MAT_METAL, -a + Math.PI * 0.5);
      }
      break;
    }
    case 26: {
      // Variant 26: High-voltage substation box & transformer yard
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.06, 0.54, 0.48, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, -0.14, 0.0, 0.06, 0.48, 0.26, 0.30, MAT_METAL, MAT_FACADE);
      if (!simple) {
        pushBox(verts, inds, -0.44, 0.0, 0.12, 0.42, 0.04, 0.24, MAT_FACADE, MAT_METAL);
        pushBox(verts, inds, 0.18, 0.18, 0.06, 0.36, 0.05, 0.05, MAT_CONCRETE, MAT_CONCRETE);
        pushBox(verts, inds, 0.18, -0.18, 0.06, 0.36, 0.05, 0.05, MAT_CONCRETE, MAT_CONCRETE);
        pushBox(verts, inds, 0.36, 0.0, 0.06, 0.66, 0.05, 0.05, MAT_METAL, MAT_BEACON);
      }
      pushBox(verts, inds, -0.14, 0.0, 0.48, 0.54, 0.10, 0.10, MAT_BEACON, MAT_BEACON);
      break;
    }
    default: {
      // Variant 27: Modular grid battery bank
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.06, 0.56, 0.50, MAT_CONCRETE, MAT_CONCRETE);
      const units = simple ? 2 : 3;
      const zStep = simple ? 0.44 : 0.30;
      const zStart = -((units - 1) * zStep) * 0.5;
      for (let i = 0; i < units; i++) {
        const uz = zStart + i * zStep;
        pushBox(verts, inds, 0, uz, 0.06, 0.40, 0.44, 0.09, MAT_FACADE, MAT_METAL);
        if (!simple) {
          pushBox(verts, inds, 0.45, uz, 0.12, 0.36, 0.02, 0.04, MAT_BEACON, MAT_BEACON);
        }
      }
      break;
    }
  }
}

export interface DomeShellMeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
  variantRanges: ReadonlyArray<PropVariantRange>;
}

function buildDomeShell(slices: number, rings: number): DomeShellMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  pushDome(verts, inds, 0, 0, -0.04, 1.0, 1.0, slices, rings, MAT_DOME, false);
  // Subtle anchor collar skirt sunk below y = 0 so dome rims never float on slopes
  pushPrism(verts, inds, 0, 0, -0.22, 0.02, 1.01, 1.0, slices, 0, MAT_METAL, MAT_METAL, true);
  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / CITY_FLOATS_PER_VERT,
    indexCount: inds.length,
    variantRanges: [{ variantId: 0, firstIndex: 0, indexCount: inds.length }],
  };
}

export function createTranslucentDomeShellMeshes(): {
  lod0: DomeShellMeshData;
  lod1: DomeShellMeshData;
} {
  return {
    lod0: buildDomeShell(20, 8),
    lod1: buildDomeShell(12, 4),
  };
}
