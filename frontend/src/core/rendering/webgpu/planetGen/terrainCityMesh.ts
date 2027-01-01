/**
 * Zook Astro — Procedural 28-Archetype Colony Building & Rural Prop Atlas
 *
 * High-resolution articulated species & general architectural styles (`v = 0..9`, `y ∈ [-0.32, 1.0]`):
 *   0: Hivemind              (multi-chamber hexagonal chitin spires + buttress ribs)
 *   1: Synthetic             (armored cantilevered modules + heatsink fins + recessed cyan/amber conduits)
 *   2: Plantoid              (fluted bio-tower + hanging terrace rings + ribbed canopy glass dome)
 *   3: Fungoid               (ribbed bulbous mycelium stalk + gill rim + spore-pod cluster)
 *   4: Aquatic               (16-sided pressurized hydro-dome + seawall caisson + radial ribs)
 *   5: BrutalistBlock        (articulated poured-concrete megablock + fin mullions + skybridge)
 *   6: TerracedStepped       (Art-Deco ziggurat setbacks + pilasters + cornices + slender spire)
 *   7: GlassSpire            (8-sided chamfered curtain-wall spire + exo-frame fins + needle mast)
 *   8: ModularHex            (staggered hexagonal habitat pods + linking skyways + parapet rims)
 *   9: NeoclassicalColonnade (stepped podium + fluted colonnade + architrave + pediment skylight)
 *
 * Rural, Mining, Port, Spaceport & Floating Variants (`v = 10..27`):
 *   Delegated to `terrainCityRuralMeshes.ts`.
 */

import type { PropVariantRange } from './terrainRockIceMesh';
import {
  CITY_FLOATS_PER_VERT,
  MAT_BEACON,
  MAT_CONCRETE,
  MAT_DOME,
  MAT_FACADE,
  MAT_METAL,
  MAT_ORGANIC,
  MAT_WATER_HULL,
  PLINTH_Y,
  pushBox,
  pushDome,
  pushGableBox,
  pushPilasterBox,
  pushPrism,
  pushSpireMast,
  pushSteppedRoofCap,
  pushStrut,
} from './terrainCityPrimitives';
import {
  DOME_MAX_INSTANCES,
  buildRuralAndInfrastructureVariant,
  createTranslucentDomeShellMeshes,
} from './terrainCityRuralMeshes';
import { buildLandmarkVariant } from './terrainCityLandmarks';

export const CITY_VARIANT_COUNT = 53;
export const CITY_GRID_DIM = 256;
export const CITY_MAX_PER_VARIANT = CITY_GRID_DIM * CITY_GRID_DIM; // 65,536 (full grid ceiling — zero building drops)
export const CITY_INSTANCE_STRIDE = 32; // 2 × vec4<f32>
export const CITY_VERTEX_STRIDE = 32;   // pos(3) + nrm(3) + uv(2)

export { DOME_MAX_INSTANCES, createTranslucentDomeShellMeshes };

export interface CityAtlasMeshData {
  vertices: Float32Array;
  indices: Uint32Array;
  vertexCount: number;
  indexCount: number;
  variantRanges: ReadonlyArray<PropVariantRange>;
}

function buildSpeciesVariant(verts: number[], inds: number[], v: number, simple: boolean): void {
  switch (v) {
    case 0: {
      // Hivemind: multi-chamber hexagonal chitin spire with ribbed buttresses & crown alveoli
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.14, 0.46, 0.41, 6, 0, MAT_ORGANIC, MAT_ORGANIC);
      pushPrism(verts, inds, 0, 0, 0.14, 0.60, 0.36, 0.24, 6, 0, MAT_FACADE, MAT_ORGANIC);
      pushPrism(verts, inds, 0, 0, 0.60, 0.90, 0.21, 0.09, 6, Math.PI / 6, MAT_ORGANIC, MAT_ORGANIC);
      if (!simple) {
        // Horizontal hive collar ribs & flanking hexagonal chambers
        pushPrism(verts, inds, 0, 0, 0.34, 0.38, 0.34, 0.33, 6, 0, MAT_ORGANIC, MAT_ORGANIC);
        pushPrism(verts, inds, 0, 0, 0.57, 0.61, 0.27, 0.25, 6, Math.PI / 6, MAT_ORGANIC, MAT_ORGANIC);
        pushPrism(verts, inds, 0.25, 0.15, 0.10, 0.48, 0.16, 0.10, 6, 0, MAT_ORGANIC, MAT_FACADE);
        pushPrism(verts, inds, -0.25, -0.14, 0.10, 0.56, 0.17, 0.11, 6, 0, MAT_ORGANIC, MAT_FACADE);
        pushPrism(verts, inds, -0.12, 0.24, 0.10, 0.36, 0.13, 0.09, 6, Math.PI / 6, MAT_ORGANIC, MAT_FACADE);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          pushStrut(verts, inds, [Math.cos(a) * 0.43, 0.06, -Math.sin(a) * 0.43], [Math.cos(a) * 0.24, 0.56, -Math.sin(a) * 0.24], 0.014, MAT_ORGANIC);
        }
        pushSpireMast(verts, inds, 0, 0, 0.90, 1.00, 0.022, MAT_ORGANIC, MAT_BEACON);
      }
      break;
    }
    case 1: {
      // Synthetic: precision-machined cantilevered tower + heatsink fins + thin emissive conduits
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.10, 0.38, 0.38, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, -0.05, 0, 0.10, 0.38, 0.26, 0.26, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, 0.07, 0.02, 0.38, 0.68, 0.28, 0.22, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, -0.04, 0, 0.68, 0.90, 0.19, 0.19, MAT_METAL, MAT_METAL);
      if (!simple) {
        // Horizontal mechanical collar shrouds
        pushBox(verts, inds, 0, 0, 0.36, 0.40, 0.31, 0.28, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, 0.02, 0.01, 0.66, 0.70, 0.27, 0.24, MAT_METAL, MAT_METAL);
        // Vertical heatsink radiator fin array
        for (const fz of [-0.12, 0.0, 0.12]) {
          pushBox(verts, inds, 0.36, fz, 0.16, 0.84, 0.018, 0.022, MAT_METAL, MAT_METAL);
          pushBox(verts, inds, -0.34, fz, 0.14, 0.72, 0.018, 0.022, MAT_METAL, MAT_METAL);
        }
        // Thin recessed emissive conduit slits (no chunky white blocks!)
        pushBox(verts, inds, 0.07, 0.244, 0.40, 0.66, 0.012, 0.008, MAT_BEACON, MAT_BEACON);
        pushBox(verts, inds, -0.04, 0.194, 0.70, 0.88, 0.012, 0.008, MAT_BEACON, MAT_BEACON);
        pushBox(verts, inds, 0.07, -0.204, 0.40, 0.66, 0.012, 0.008, MAT_BEACON, MAT_BEACON);
        pushSpireMast(verts, inds, -0.04, 0, 0.90, 1.00, 0.018, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    case 2: {
      // Plantoid: fluted organic bio-tower with flared root buttresses & hanging terrace rings
      const sides = simple ? 6 : 12;
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.18, 0.43, 0.24, sides, 0, MAT_ORGANIC, MAT_ORGANIC, true);
      pushPrism(verts, inds, 0, 0, 0.18, 0.70, 0.22, 0.34, sides, 0, MAT_FACADE, MAT_ORGANIC, true);
      pushDome(verts, inds, 0, 0, 0.70, 0.40, 0.26, sides, simple ? 2 : 4, MAT_DOME);
      if (!simple) {
        // Hanging botanical terrace rings
        pushPrism(verts, inds, 0, 0, 0.34, 0.38, 0.30, 0.33, sides, 0, MAT_ORGANIC, MAT_ORGANIC, true);
        pushPrism(verts, inds, 0, 0, 0.56, 0.60, 0.36, 0.39, sides, 0, MAT_ORGANIC, MAT_ORGANIC, true);
        // External organic vine/root ribs
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          pushStrut(verts, inds, [Math.cos(a) * 0.40, 0.02, -Math.sin(a) * 0.40], [Math.cos(a) * 0.32, 0.70, -Math.sin(a) * 0.32], 0.014, MAT_ORGANIC);
        }
        pushPrism(verts, inds, 0.24, 0.12, 0.06, 0.42, 0.10, 0.15, 8, 0, MAT_ORGANIC, MAT_ORGANIC, true);
        pushDome(verts, inds, 0.24, 0.12, 0.42, 0.16, 0.10, 8, 2, MAT_ORGANIC);
        pushSpireMast(verts, inds, 0, 0, 0.94, 1.00, 0.015, MAT_ORGANIC, MAT_BEACON);
      }
      break;
    }
    case 3: {
      // Fungoid: ribbed bulbous mycelium stalk + gill rim + domed cap & spore pods
      const sides = simple ? 8 : 14;
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.18, 0.36, 0.21, sides, 0, MAT_ORGANIC, MAT_ORGANIC, true);
      pushPrism(verts, inds, 0, 0, 0.18, 0.64, 0.18, 0.23, sides, 0, MAT_ORGANIC, MAT_ORGANIC, true);
      pushDome(verts, inds, 0, 0, 0.60, 0.45, 0.36, sides, simple ? 2 : 5, MAT_FACADE, true);
      if (!simple) {
        // Sculpted bioluminescent gill ring under cap & daughter spore pods
        pushPrism(verts, inds, 0, 0, 0.56, 0.60, 0.24, 0.40, sides, 0, MAT_BEACON, MAT_BEACON, true);
        pushPrism(verts, inds, 0, 0, 0.34, 0.38, 0.21, 0.21, sides, 0, MAT_ORGANIC, MAT_ORGANIC, true);
        pushPrism(verts, inds, 0.28, -0.14, PLINTH_Y, 0.36, 0.08, 0.07, 8, 0, MAT_ORGANIC, MAT_ORGANIC, true);
        pushDome(verts, inds, 0.28, -0.14, 0.33, 0.18, 0.16, 8, 3, MAT_BEACON, true);
        pushPrism(verts, inds, -0.26, 0.18, PLINTH_Y, 0.28, 0.07, 0.06, 8, 0, MAT_ORGANIC, MAT_ORGANIC, true);
        pushDome(verts, inds, -0.26, 0.18, 0.25, 0.14, 0.12, 8, 3, MAT_FACADE, true);
      }
      break;
    }
    case 4: {
      // Aquatic: 16-sided pressurized hydro-dome on seawall caisson with radial support ribs
      const sides = simple ? 8 : 16;
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.14, 0.48, 0.44, sides, 0, MAT_WATER_HULL, MAT_CONCRETE, true);
      pushPrism(verts, inds, 0, 0, 0.14, 0.20, 0.42, 0.40, sides, 0, MAT_METAL, MAT_CONCRETE, true);
      pushDome(verts, inds, 0, 0, 0.18, 0.39, 0.68, sides, simple ? 3 : 6, MAT_DOME);
      if (!simple) {
        // External radial pressure ribs & cupola
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          pushStrut(verts, inds, [Math.cos(a) * 0.41, 0.18, -Math.sin(a) * 0.41], [Math.cos(a) * 0.16, 0.80, -Math.sin(a) * 0.16], 0.015, MAT_METAL);
        }
        pushPrism(verts, inds, 0, 0, 0.82, 0.88, 0.11, 0.09, 10, 0, MAT_METAL, MAT_DOME, true);
        pushBox(verts, inds, 0.44, 0, 0.04, 0.40, 0.04, 0.16, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, -0.44, 0, 0.04, 0.40, 0.04, 0.16, MAT_METAL, MAT_METAL);
        pushSpireMast(verts, inds, 0, 0, 0.88, 0.99, 0.015, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    case 5: {
      // BrutalistBlock: articulated poured-concrete megablock with fin mullions & skybridge
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.10, 0.44, 0.42, MAT_CONCRETE, MAT_CONCRETE);
      if (!simple) {
        pushPilasterBox(verts, inds, -0.02, -0.02, 0.10, 0.78, 0.34, 0.27, 3, 2, MAT_FACADE, MAT_CONCRETE, MAT_CONCRETE);
        pushPilasterBox(verts, inds, 0.05, 0.14, 0.22, 0.62, 0.30, 0.14, 2, 1, MAT_FACADE, MAT_CONCRETE, MAT_CONCRETE);
        // Cantilevered brutalist ledge & recessed lobby canopy
        pushBox(verts, inds, -0.02, 0.30, 0.12, 0.15, 0.28, 0.09, MAT_CONCRETE, MAT_CONCRETE);
        pushSteppedRoofCap(verts, inds, -0.02, -0.02, 0.78, 0.34, 0.27, 0.035, MAT_CONCRETE, MAT_CONCRETE, true);
        pushSpireMast(verts, inds, 0.12, -0.06, 0.85, 0.99, 0.015, MAT_METAL, MAT_BEACON);
      } else {
        pushBox(verts, inds, 0, 0, 0.10, 0.78, 0.35, 0.28, MAT_FACADE, MAT_CONCRETE);
        pushBox(verts, inds, 0, 0.10, 0.24, 0.62, 0.36, 0.16, MAT_CONCRETE, MAT_METAL);
        pushBox(verts, inds, 0, 0, 0.78, 0.88, 0.20, 0.16, MAT_CONCRETE, MAT_METAL);
      }
      break;
    }
    case 6: {
      // TerracedStepped: Art-Deco ziggurat setbacks with pilasters, cornices & slender spire
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.45, 0.45, MAT_CONCRETE, MAT_CONCRETE);
      if (!simple) {
        pushPilasterBox(verts, inds, 0, 0, 0.08, 0.34, 0.38, 0.38, 3, 3, MAT_FACADE, MAT_CONCRETE, MAT_CONCRETE);
        pushPilasterBox(verts, inds, 0, 0, 0.34, 0.58, 0.29, 0.29, 2, 2, MAT_FACADE, MAT_METAL, MAT_CONCRETE);
        pushPilasterBox(verts, inds, 0, 0, 0.58, 0.79, 0.19, 0.19, 2, 2, MAT_FACADE, MAT_METAL, MAT_CONCRETE);
        pushSteppedRoofCap(verts, inds, 0, 0, 0.79, 0.19, 0.19, 0.025, MAT_METAL, MAT_CONCRETE, false);
        pushPrism(verts, inds, 0, 0, 0.79, 0.88, 0.10, 0.07, 8, Math.PI * 0.125, MAT_METAL, MAT_METAL, true);
        pushSpireMast(verts, inds, 0, 0, 0.88, 1.00, 0.020, MAT_METAL, MAT_BEACON);
      } else {
        pushBox(verts, inds, 0, 0, 0.08, 0.34, 0.38, 0.38, MAT_FACADE, MAT_METAL);
        pushBox(verts, inds, 0, 0, 0.34, 0.58, 0.28, 0.28, MAT_FACADE, MAT_METAL);
        pushBox(verts, inds, 0, 0, 0.58, 0.80, 0.18, 0.18, MAT_FACADE, MAT_METAL);
        pushSpireMast(verts, inds, 0, 0, 0.80, 0.99, 0.018, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    case 7: {
      // GlassSpire: sleek 8-sided chamfered curtain-wall spire with exo-frame fins & needle mast
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.42, 0.39, 8, Math.PI * 0.125, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.08, 0.76, 0.31, 0.15, simple ? 4 : 8, Math.PI * 0.125, MAT_FACADE, MAT_METAL);
      if (!simple) {
        // Horizontal sky-garden collars & structural exo-frame fins
        pushPrism(verts, inds, 0, 0, 0.30, 0.33, 0.28, 0.27, 8, Math.PI * 0.125, MAT_METAL, MAT_METAL);
        pushPrism(verts, inds, 0, 0, 0.54, 0.57, 0.22, 0.21, 8, Math.PI * 0.125, MAT_METAL, MAT_METAL);
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + Math.PI * 0.25;
          pushStrut(verts, inds, [Math.cos(a) * 0.33, 0.08, -Math.sin(a) * 0.33], [Math.cos(a) * 0.16, 0.76, -Math.sin(a) * 0.16], 0.013, MAT_METAL);
        }
        // Sculpted angled glass crown
        pushPrism(verts, inds, 0, 0, 0.76, 0.88, 0.15, 0.04, 8, Math.PI * 0.125, MAT_DOME, MAT_METAL);
        pushSpireMast(verts, inds, 0, 0, 0.88, 1.00, 0.018, MAT_METAL, MAT_BEACON);
      } else {
        pushPrism(verts, inds, 0, 0, 0.76, 0.90, 0.13, 0.03, 6, 0, MAT_METAL, MAT_METAL, true);
        pushSpireMast(verts, inds, 0, 0, 0.90, 1.00, 0.015, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    case 8: {
      // ModularHex: staggered interlocking hexagonal habitat towers + skyway bridge + parapet rims
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.10, 0.45, 0.43, 6, 0, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, -0.15, 0.0, 0.10, 0.82, 0.22, 0.22, 6, 0, MAT_FACADE, MAT_CONCRETE);
      pushPrism(verts, inds, 0.20, 0.12, 0.10, 0.58, 0.19, 0.19, 6, 0, MAT_FACADE, MAT_CONCRETE);
      if (!simple) {
        pushPrism(verts, inds, 0.18, -0.16, 0.10, 0.40, 0.17, 0.17, 6, 0, MAT_DOME, MAT_METAL);
        // Mechanical/parapet collars & skyway bridge
        pushPrism(verts, inds, -0.15, 0.0, 0.44, 0.47, 0.235, 0.235, 6, 0, MAT_METAL, MAT_METAL);
        pushPrism(verts, inds, -0.15, 0.0, 0.80, 0.85, 0.235, 0.225, 6, 0, MAT_METAL, MAT_CONCRETE);
        pushPrism(verts, inds, 0.20, 0.12, 0.56, 0.61, 0.205, 0.195, 6, 0, MAT_METAL, MAT_CONCRETE);
        pushStrut(verts, inds, [-0.04, 0.36, 0.04], [0.10, 0.36, 0.09], 0.036, MAT_METAL);
        pushSpireMast(verts, inds, -0.15, 0.0, 0.85, 0.99, 0.015, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    default: {
      // NeoclassicalColonnade: stepped podium + fluted colonnade + architrave + pediment skylight cupola
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.12, 0.48, 0.42, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, 0.12, 0.18, 0.44, 0.38, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, 0.18, 0.64, 0.31, 0.26, MAT_FACADE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, 0.64, 0.70, 0.40, 0.36, MAT_CONCRETE, MAT_CONCRETE);
      pushGableBox(verts, inds, 0, 0, 0.70, 0.76, 0.90, 0.38, 0.33, MAT_CONCRETE, MAT_METAL);
      if (!simple) {
        const cols = [-0.32, -0.16, 0.0, 0.16, 0.32];
        for (const cx of cols) {
          pushPrism(verts, inds, cx, 0.32, 0.18, 0.64, 0.030, 0.026, 10, 0, MAT_CONCRETE, MAT_CONCRETE, true);
          pushPrism(verts, inds, cx, -0.32, 0.18, 0.64, 0.030, 0.026, 10, 0, MAT_CONCRETE, MAT_CONCRETE, true);
        }
        // Central skylight cupola
        pushPrism(verts, inds, 0, 0, 0.84, 0.91, 0.11, 0.10, 10, 0, MAT_CONCRETE, MAT_METAL, true);
        pushDome(verts, inds, 0, 0, 0.91, 0.10, 0.075, 10, 3, MAT_DOME);
      }
      break;
    }
  }
}

function buildAtlas(simple: boolean): CityAtlasMeshData {
  const verts: number[] = [];
  const inds: number[] = [];
  const variantRanges: PropVariantRange[] = [];
  for (let v = 0; v < CITY_VARIANT_COUNT; v++) {
    const firstIndex = inds.length;
    if (v < 10) buildSpeciesVariant(verts, inds, v, simple);
    else if (v < 28) buildRuralAndInfrastructureVariant(verts, inds, v, simple);
    else buildLandmarkVariant(verts, inds, v, simple);
    variantRanges.push({ variantId: v, firstIndex, indexCount: inds.length - firstIndex });
  }
  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / CITY_FLOATS_PER_VERT,
    indexCount: inds.length,
    variantRanges,
  };
}

export function createProceduralCityAtlasMeshes(): {
  lod0: CityAtlasMeshData;
  lod1: CityAtlasMeshData;
} {
  return {
    lod0: buildAtlas(false),
    lod1: buildAtlas(true),
  };
}
