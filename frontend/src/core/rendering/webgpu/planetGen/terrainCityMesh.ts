/**
 * Zook Astro — Procedural 24-Archetype Colony Building & Rural Prop Atlas
 *
 * Species & General Architectural Styles (`v = 0..9`, `y ∈ [-0.32, 1.0]`):
 *   0: Hivemind              (hexagonal beehive spires)
 *   1: Synthetic             (cantilevered blocks + radiator fins + cyan/amber LED strips)
 *   2: Plantoid              (flared organic towers + canopy roofs)
 *   3: Fungoid               (bulbous cap-topped stalks + bioluminescent accents)
 *   4: Aquatic               (streamlined domed shells + utilitarian drydock frames)
 *   5: BrutalistBlock        (monolithic terraced concrete slabs)
 *   6: TerracedStepped       (ziggurat setbacks & plaza ledges)
 *   7: GlassSpire            (tapered chamfered curtain-wall spire)
 *   8: ModularHex            (interlocking hexagonal pods)
 *   9: NeoclassicalColonnade (pillared podium + pediment crown)
 *
 * Rural, Mining, Port, Spaceport & Floating Variants (`v = 10..23`):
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
  pushPrism,
} from './terrainCityPrimitives';
import {
  DOME_MAX_INSTANCES,
  buildRuralAndInfrastructureVariant,
  createTranslucentDomeShellMeshes,
} from './terrainCityRuralMeshes';

export const CITY_VARIANT_COUNT = 28;
export const CITY_GRID_DIM = 160;
export const CITY_MAX_PER_VARIANT = CITY_GRID_DIM * CITY_GRID_DIM; // 25,600 (full grid ceiling — zero building drops)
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
      // Hivemind: hexagonal beehive spires
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.14, 0.44, 0.40, 6, 0, MAT_ORGANIC, MAT_ORGANIC);
      pushPrism(verts, inds, 0, 0, 0.14, 0.62, 0.36, 0.24, 6, 0, MAT_ORGANIC, MAT_FACADE);
      pushPrism(verts, inds, 0, 0, 0.62, 0.94, 0.20, 0.08, 6, Math.PI / 6, MAT_ORGANIC, MAT_ORGANIC);
      if (!simple) {
        pushPrism(verts, inds, 0.26, 0.14, 0.14, 0.46, 0.15, 0.10, 6, 0, MAT_ORGANIC, MAT_FACADE);
        pushPrism(verts, inds, -0.24, -0.14, 0.14, 0.54, 0.16, 0.11, 6, 0, MAT_ORGANIC, MAT_FACADE);
        pushBox(verts, inds, 0, 0, 0.94, 1.00, 0.04, 0.04, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    case 1: {
      // Synthetic: stacked cantilevered blocks + radiator fins + emissive strips
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.10, 0.34, 0.34, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, -0.06, 0, 0.10, 0.40, 0.26, 0.26, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, 0.08, 0.02, 0.40, 0.72, 0.28, 0.22, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, -0.04, 0, 0.72, 0.94, 0.18, 0.18, MAT_METAL, MAT_METAL);
      if (!simple) {
        pushBox(verts, inds, 0.32, 0, 0.24, 0.88, 0.03, 0.18, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, -0.32, 0, 0.18, 0.76, 0.03, 0.16, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, 0.08, 0.24, 0.50, 0.56, 0.26, 0.02, MAT_BEACON, MAT_BEACON);
        pushBox(verts, inds, -0.04, 0, 0.94, 1.00, 0.10, 0.04, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    case 2: {
      // Plantoid: flared organic towers + canopy roofs
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.18, 0.42, 0.24, simple ? 6 : 8, 0, MAT_ORGANIC, MAT_ORGANIC, true);
      pushPrism(verts, inds, 0, 0, 0.18, 0.72, 0.22, 0.34, simple ? 6 : 8, 0, MAT_FACADE, MAT_ORGANIC, true);
      pushDome(verts, inds, 0, 0, 0.72, 0.40, 0.26, simple ? 6 : 10, simple ? 2 : 3, MAT_ORGANIC);
      if (!simple) {
        pushPrism(verts, inds, 0.24, 0.12, 0.12, 0.42, 0.10, 0.16, 6, 0, MAT_ORGANIC, MAT_ORGANIC);
        pushBox(verts, inds, 0, 0, 0.96, 1.00, 0.03, 0.03, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    case 3: {
      // Fungoid: bulbous cap-topped stalks + bioluminescent accents
      const sides = simple ? 6 : 10;
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.20, 0.36, 0.20, sides, 0, MAT_ORGANIC, MAT_ORGANIC, true);
      pushPrism(verts, inds, 0, 0, 0.20, 0.66, 0.17, 0.22, sides, 0, MAT_ORGANIC, MAT_ORGANIC, true);
      pushDome(verts, inds, 0, 0, 0.60, 0.44, 0.36, sides, simple ? 2 : 4, MAT_FACADE, true);
      if (!simple) {
        pushPrism(verts, inds, 0, 0, 0.56, 0.60, 0.26, 0.36, sides, 0, MAT_BEACON, MAT_BEACON, true);
        pushPrism(verts, inds, 0.28, -0.14, PLINTH_Y, 0.38, 0.08, 0.07, 6, 0, MAT_ORGANIC, MAT_ORGANIC, true);
        pushDome(verts, inds, 0.28, -0.14, 0.34, 0.18, 0.16, 6, 2, MAT_BEACON, true);
      }
      break;
    }
    case 4: {
      // Aquatic: streamlined domed shells + utilitarian drydock struts
      const sides = simple ? 8 : 12;
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.14, 0.46, 0.42, sides, 0, MAT_WATER_HULL, MAT_WATER_HULL, true);
      pushDome(verts, inds, 0, 0, 0.14, 0.38, 0.72, sides, simple ? 3 : 5, MAT_DOME);
      if (!simple) {
        pushBox(verts, inds, 0.42, 0, 0.06, 0.42, 0.05, 0.18, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, -0.42, 0, 0.06, 0.42, 0.05, 0.18, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, 0, 0, 0.86, 0.94, 0.05, 0.05, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    case 5: {
      // BrutalistBlock: monolithic concrete slabs
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.10, 0.42, 0.40, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, 0.10, 0.78, 0.36, 0.28, MAT_CONCRETE, MAT_METAL);
      pushBox(verts, inds, 0, 0.08, 0.26, 0.64, 0.38, 0.18, MAT_FACADE, MAT_CONCRETE);
      if (!simple) {
        pushBox(verts, inds, 0, 0, 0.78, 0.90, 0.20, 0.18, MAT_CONCRETE, MAT_METAL);
        pushBox(verts, inds, 0.14, 0, 0.90, 0.96, 0.03, 0.03, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    case 6: {
      // TerracedStepped: ziggurat setbacks
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.44, 0.44, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, 0.08, 0.32, 0.38, 0.38, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, 0, 0, 0.32, 0.56, 0.28, 0.28, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, 0, 0, 0.56, 0.80, 0.18, 0.18, MAT_FACADE, MAT_METAL);
      if (!simple) {
        pushBox(verts, inds, 0, 0, 0.80, 0.94, 0.10, 0.10, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, 0, 0, 0.94, 1.00, 0.03, 0.03, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    case 7: {
      // GlassSpire: tapered chamfered curtain-wall spire
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.34, 0.34, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.08, 0.78, 0.30, 0.14, simple ? 4 : 8, Math.PI * 0.125, MAT_FACADE, MAT_METAL);
      pushPrism(verts, inds, 0, 0, 0.78, 0.96, 0.06, 0.015, 6, 0, MAT_METAL, MAT_METAL, true);
      if (!simple) {
        pushBox(verts, inds, 0, 0, 0.96, 1.00, 0.025, 0.025, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    case 8: {
      // ModularHex: interlocking hexagonal pods
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.10, 0.44, 0.42, 6, 0, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, -0.14, 0.0, 0.10, 0.82, 0.22, 0.22, 6, 0, MAT_FACADE, MAT_METAL);
      pushPrism(verts, inds, 0.20, 0.12, 0.10, 0.58, 0.19, 0.19, 6, 0, MAT_FACADE, MAT_METAL);
      if (!simple) {
        pushPrism(verts, inds, 0.18, -0.16, 0.10, 0.42, 0.17, 0.17, 6, 0, MAT_DOME, MAT_METAL);
        pushBox(verts, inds, -0.14, 0, 0.82, 0.90, 0.04, 0.04, MAT_BEACON, MAT_BEACON);
      }
      break;
    }
    default: {
      // NeoclassicalColonnade: pillared podium + pediment crown
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.16, 0.46, 0.40, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, 0.16, 0.66, 0.30, 0.26, MAT_FACADE, MAT_CONCRETE);
      pushGableBox(verts, inds, 0, 0, 0.66, 0.78, 0.94, 0.38, 0.32, MAT_CONCRETE, MAT_METAL);
      if (!simple) {
        const cols = [-0.32, -0.11, 0.11, 0.32];
        for (const cx of cols) {
          pushPrism(verts, inds, cx, 0.32, 0.16, 0.66, 0.036, 0.032, 6, 0, MAT_CONCRETE, MAT_CONCRETE, true);
          pushPrism(verts, inds, cx, -0.32, 0.16, 0.66, 0.036, 0.032, 6, 0, MAT_CONCRETE, MAT_CONCRETE, true);
        }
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
    else buildRuralAndInfrastructureVariant(verts, inds, v, simple);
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
