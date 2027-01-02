/**
 * Zook Astro — Procedural Rural Farming, Mining, Port, Spaceport & Translucent Dome Meshes
 *
 * Variants `10..27` of the unified 28-archetype city/prop atlas plus translucent
 * geodesic dome shell geometry (`DOME_MAX_INSTANCES = 128`).
 * Hero Spaceport (Variant `19`) features a deep `-0.82` armored retaining skirt,
 * real 4-legged lattice gantry towers, blast-deflector pads, ribbed cryo tanks
 * with pipeline manifolds, ATC observation cab, and restrained pinpoint beacons.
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
  pushLatticeTower,
  pushPrism,
  pushRibbedTank,
  pushSpireMast,
  pushStrut,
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
      // Barn + hay bales / fenced yard
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.06, 0.56, 0.48, MAT_CONCRETE, MAT_CONCRETE);
      pushGableBox(verts, inds, -0.08, 0.0, 0.06, 0.46, 0.78, 0.34, 0.24, MAT_CROP_WOOD, MAT_METAL);
      if (!simple) {
        pushBox(verts, inds, -0.08, 0.245, 0.08, 0.34, 0.11, 0.012, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, -0.08, 0.0, 0.76, 0.84, 0.06, 0.06, MAT_METAL, MAT_METAL);
        pushPrism(verts, inds, 0.36, 0.16, 0.06, 0.20, 0.10, 0.10, 10, 0, MAT_CROP_WOOD, MAT_CROP_WOOD, true);
        pushPrism(verts, inds, 0.38, -0.10, 0.06, 0.20, 0.10, 0.10, 10, 0.4, MAT_CROP_WOOD, MAT_CROP_WOOD, true);
        pushBox(verts, inds, 0.36, -0.30, 0.06, 0.18, 0.12, 0.08, MAT_CROP_WOOD, MAT_METAL);
      }
      break;
    }
    case 11: {
      // Twin ribbed cylindrical grain silos + elevated water tower
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.06, 0.52, 0.46, MAT_CONCRETE, MAT_CONCRETE);
      const sides = simple ? 8 : 14;
      pushRibbedTank(verts, inds, -0.22, 0.04, 0.06, 0.94, 0.16, sides, MAT_METAL, MAT_CONCRETE, simple);
      pushRibbedTank(verts, inds, 0.10, 0.04, 0.06, 0.84, 0.14, sides, MAT_METAL, MAT_CONCRETE, simple);
      // Water tank on lattice frame legs
      pushLatticeTower(verts, inds, 0.34, -0.20, 0.06, 0.48, 0.10, 0.085, 2, MAT_METAL, 0.014);
      pushPrism(verts, inds, 0.34, -0.20, 0.48, 0.68, 0.13, 0.13, sides, 0, MAT_WATER_HULL, MAT_METAL, true);
      if (!simple) {
        pushDome(verts, inds, 0.34, -0.20, 0.68, 0.13, 0.07, sides, 2, MAT_METAL);
        pushStrut(verts, inds, [-0.22, 0.62, 0.04], [0.10, 0.62, 0.04], 0.022, MAT_METAL);
      }
      break;
    }
    case 12: {
      // Ribbed arched greenhouse / hydroponic bay
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.06, 0.54, 0.46, MAT_CONCRETE, MAT_CONCRETE);
      pushDome(verts, inds, 0, 0.14, 0.06, 0.36, 0.42, simple ? 8 : 14, simple ? 2 : 5, MAT_DOME);
      if (!simple) {
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2;
          pushStrut(verts, inds, [Math.cos(a) * 0.36, 0.06, 0.14 - Math.sin(a) * 0.36], [0, 0.48, 0.14], 0.014, MAT_METAL);
        }
        pushBox(verts, inds, 0.0, -0.24, 0.06, 0.28, 0.40, 0.10, MAT_DOME, MAT_METAL);
        pushBox(verts, inds, 0.40, -0.24, 0.06, 0.32, 0.08, 0.08, MAT_METAL, MAT_METAL);
      }
      break;
    }
    case 13: {
      // High-tech vertical hydroponic agro-tower
      const sides = simple ? 6 : 12;
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.48, 0.44, sides, 0, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.08, 0.86, 0.30, 0.24, sides, 0, MAT_DOME, MAT_METAL, true);
      pushPrism(verts, inds, 0, 0, 0.32, 0.37, 0.34, 0.34, sides, 0, MAT_METAL, MAT_METAL, true);
      pushPrism(verts, inds, 0, 0, 0.60, 0.65, 0.30, 0.30, sides, 0, MAT_METAL, MAT_METAL, true);
      if (!simple) {
        pushDome(verts, inds, 0, 0, 0.86, 0.24, 0.08, sides, 2, MAT_DOME);
        pushSpireMast(verts, inds, 0, 0, 0.94, 1.00, 0.014, MAT_METAL, MAT_BEACON);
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
      pushPrism(verts, inds, 0.28, 0.22, 0.04, 0.26, 0.12, 0.12, 10, 0.3, MAT_CROP_WOOD, MAT_CROP_WOOD, true);
      break;
    }
    case 15: {
      // Articulated lattice mining headframe & drill rig
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.48, 0.48, MAT_CONCRETE, MAT_CONCRETE);
      pushLatticeTower(verts, inds, 0, 0, 0.08, 0.88, 0.24, 0.09, simple ? 2 : 4, MAT_METAL, 0.020);
      pushBox(verts, inds, 0, 0, 0.88, 0.93, 0.14, 0.09, MAT_METAL, MAT_METAL);
      if (!simple) {
        pushSpireMast(verts, inds, 0, 0, 0.93, 1.00, 0.015, MAT_METAL, MAT_BEACON);
        pushBox(verts, inds, 0.30, 0.0, 0.08, 0.34, 0.14, 0.20, MAT_FACADE, MAT_METAL);
      }
      break;
    }
    case 16: {
      // Inclined conveyor truss & crusher processing shed
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.54, 0.44, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, -0.22, 0, 0.08, 0.52, 0.26, 0.28, MAT_FACADE, MAT_METAL);
      pushStrut(verts, inds, [-0.08, 0.20, 0], [0.40, 0.44, 0], 0.055, MAT_METAL);
      pushBox(verts, inds, 0.38, 0, 0.08, 0.42, 0.10, 0.10, MAT_METAL, MAT_METAL);
      if (!simple) {
        pushPrism(verts, inds, -0.22, 0.16, 0.52, 0.72, 0.075, 0.065, 10, 0, MAT_METAL, MAT_METAL, true);
        pushSpireMast(verts, inds, -0.22, 0.16, 0.72, 0.82, 0.012, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    case 17: {
      // Spoil heap & ore stockpile mounds
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.05, 0.56, 0.52, MAT_ORE_SOIL, MAT_ORE_SOIL);
      pushConeHeap(verts, inds, -0.14, 0.08, 0.05, 0.58, 0.38, 0.34, simple ? 6 : 10, MAT_ORE_SOIL);
      pushConeHeap(verts, inds, 0.26, -0.18, 0.05, 0.38, 0.26, 0.24, simple ? 6 : 9, MAT_ORE_SOIL);
      if (!simple) {
        pushBox(verts, inds, 0.26, 0.24, 0.05, 0.18, 0.16, 0.10, MAT_METAL, MAT_METAL);
      }
      break;
    }
    case 18: {
      // Heavy ribbed ore storage silos & terraced pit collar
      const sides = simple ? 8 : 14;
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.10, 0.54, 0.50, 10, 0, MAT_ORE_SOIL, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.10, 0.20, 0.44, 0.40, 10, 0, MAT_CONCRETE, MAT_CONCRETE);
      pushRibbedTank(verts, inds, -0.18, -0.06, 0.20, 0.84, 0.16, sides, MAT_METAL, MAT_CONCRETE, simple);
      pushRibbedTank(verts, inds, 0.18, 0.08, 0.20, 0.72, 0.15, sides, MAT_METAL, MAT_CONCRETE, simple);
      if (!simple) {
        pushStrut(verts, inds, [-0.18, 0.62, -0.06], [0.18, 0.62, 0.08], 0.025, MAT_METAL);
        pushSpireMast(verts, inds, -0.18, -0.06, 0.84, 0.94, 0.014, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    case 19: {
      // Single Massive Hero Spaceport Megastructure Complex:
      // Deep armored retaining foundation (`y = -0.82`) so it NEVER floats on slopes!
      // Dual blast-deflector launch pads + real lattice umbilical gantries + glazed terminal
      // concourse + ribbed ATC control tower + 5 ribbed cryo tanks & fuel manifolds + crisp strobes.
      const padSides = simple ? 8 : 12;
      const apronY = 0.08;
      // Deep retaining foundation skirt down to y = -0.82
      pushPrism(verts, inds, 0, 0, -0.82, apronY, 0.76, 0.72, padSides, Math.PI * 0.125, MAT_CONCRETE, MAT_CONCRETE);
      if (!simple) {
        // Sloped armored retaining buttresses around perimeter
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          pushStrut(verts, inds, [Math.cos(a) * 0.80, -0.78, -Math.sin(a) * 0.80], [Math.cos(a) * 0.70, apronY - 0.01, -Math.sin(a) * 0.70], 0.036, MAT_CONCRETE);
        }
      }
      // Upper reinforced concrete deck apron
      pushPrism(verts, inds, 0, 0, apronY, 0.115, 0.62, 0.60, padSides, Math.PI * 0.125, MAT_METAL, MAT_CONCRETE);

      // Grand central passenger terminal concourse & glazed departure hall
      pushBox(verts, inds, 0, 0, 0.115, 0.22, 0.25, 0.18, MAT_FACADE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, 0.22, 0.265, 0.27, 0.19, MAT_METAL, MAT_CONCRETE);
      pushDome(verts, inds, 0, 0, 0.24, 0.19, 0.075, simple ? 8 : 12, simple ? 2 : 3, MAT_DOME);

      // Ribbed cylindrical ATC control tower with flared panoramic observation cab & radar spire
      const atcSides = simple ? 8 : 14;
      pushPrism(verts, inds, 0, -0.02, 0.265, 0.72, 0.070, 0.048, atcSides, 0, MAT_CONCRETE, MAT_METAL, true);
      if (!simple) {
        pushPrism(verts, inds, 0, -0.02, 0.44, 0.46, 0.068, 0.068, atcSides, 0, MAT_METAL, MAT_METAL, true);
      }
      pushPrism(verts, inds, 0, -0.02, 0.72, 0.77, 0.062, 0.115, atcSides, 0, MAT_METAL, MAT_METAL, true);
      pushPrism(verts, inds, 0, -0.02, 0.77, 0.84, 0.115, 0.125, atcSides, 0, MAT_DOME, MAT_METAL, true);
      pushPrism(verts, inds, 0, -0.02, 0.84, 0.87, 0.130, 0.090, atcSides, 0, MAT_METAL, MAT_METAL, true);
      pushSpireMast(verts, inds, 0, -0.02, 0.87, 1.00, 0.018, MAT_METAL, MAT_BEACON);

      // Dual recessed blast-deflector launch pads + real 4-legged lattice umbilical gantry towers
      const pads: ReadonlyArray<readonly [number, number, number]> = [[-0.41, 0.0, 1], [0.41, 0.0, -1]];
      for (const [px, pz, side] of pads) {
        pushPrism(verts, inds, px, pz, apronY, 0.15, 0.23, 0.20, 10, Math.PI * 0.1, MAT_METAL, MAT_CONCRETE);
        // Flame trench collar & raised blast-deflector wall
        pushBox(verts, inds, px - side * 0.15, pz, 0.15, 0.23, 0.025, 0.14, MAT_CONCRETE, MAT_METAL);
        // Articulated lattice gantry tower (replaces dark flat slab!)
        const gx = px + side * 0.11;
        const gz = pz - 0.11;
        pushLatticeTower(verts, inds, gx, gz, 0.15, 0.86, 0.056, 0.036, simple ? 3 : 6, MAT_METAL, 0.010);
        // Service bridge swing arms
        pushStrut(verts, inds, [gx, 0.44, gz], [px - side * 0.04, 0.44, pz], 0.014, MAT_METAL);
        pushStrut(verts, inds, [gx, 0.62, gz], [px - side * 0.03, 0.62, pz], 0.013, MAT_METAL);
        pushStrut(verts, inds, [gx, 0.78, gz], [px - side * 0.02, 0.78, pz], 0.011, MAT_METAL);
        // Slender lightning arrestor mast + tiny pinpoint aviation strobe
        pushSpireMast(verts, inds, gx, gz, 0.86, 0.96, 0.014, MAT_METAL, MAT_BEACON);
      }

      // 5 high-res ribbed cryo-propellant tanks + elevated pipeline manifolds
      const tankSides = simple ? 8 : 14;
      const tanks: ReadonlyArray<readonly [number, number]> = [
        [-0.22, 0.42], [0.0, 0.46], [0.22, 0.42],
        [-0.22, -0.42], [0.22, -0.42],
      ];
      for (const [tx, tz] of tanks) {
        pushRibbedTank(verts, inds, tx, tz, apronY, 0.39, 0.084, tankSides, MAT_METAL, MAT_CONCRETE, simple);
      }
      if (!simple) {
        // Horizontal cryo manifolds connecting tanks toward launch pads
        pushStrut(verts, inds, [-0.22, 0.16, 0.42], [0.22, 0.16, 0.42], 0.016, MAT_METAL);
        pushStrut(verts, inds, [-0.22, 0.16, 0.42], [-0.41, 0.16, 0.14], 0.015, MAT_METAL);
        pushStrut(verts, inds, [0.22, 0.16, 0.42], [0.41, 0.16, 0.14], 0.015, MAT_METAL);
        // Slender perimeter floodlight stanchions with tiny crisp marker lights (NO giant white cubes!)
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + Math.PI * 0.125;
          const sx = Math.cos(a) * 0.65;
          const sz = Math.sin(a) * 0.65;
          pushPrism(verts, inds, sx, sz, apronY, apronY + 0.08, 0.012, 0.008, 6, 0, MAT_METAL, MAT_METAL, true);
          pushBox(verts, inds, sx, sz, apronY + 0.08, apronY + 0.098, 0.010, 0.010, MAT_BEACON, MAT_BEACON);
        }
      }
      break;
    }
    case 20: {
      // Spaceport cryo-propellant tanks & terminal box
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.56, 0.46, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, -0.18, -0.10, 0.08, 0.40, 0.28, 0.22, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, -0.18, -0.10, 0.40, 0.46, 0.20, 0.14, MAT_DOME, MAT_METAL);
      const sides = simple ? 8 : 14;
      pushRibbedTank(verts, inds, 0.26, 0.16, 0.08, 0.74, 0.12, sides, MAT_METAL, MAT_CONCRETE, simple);
      pushRibbedTank(verts, inds, 0.26, -0.18, 0.08, 0.68, 0.12, sides, MAT_METAL, MAT_CONCRETE, simple);
      if (!simple) {
        pushSpireMast(verts, inds, -0.18, -0.10, 0.46, 0.58, 0.012, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    case 21: {
      // OceanPort inland warehouse, shipping containers & cargo quay
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.58, 0.48, MAT_CONCRETE, MAT_CONCRETE);
      pushGableBox(verts, inds, -0.14, 0.0, 0.08, 0.36, 0.48, 0.32, 0.34, MAT_FACADE, MAT_METAL);
      if (!simple) {
        pushBox(verts, inds, 0.34, 0.18, 0.08, 0.22, 0.12, 0.20, MAT_CROP_WOOD, MAT_METAL);
        pushBox(verts, inds, 0.34, 0.18, 0.22, 0.34, 0.11, 0.18, MAT_WATER_HULL, MAT_METAL);
        pushBox(verts, inds, 0.34, -0.18, 0.08, 0.28, 0.12, 0.12, MAT_WATER_HULL, MAT_METAL);
      }
      break;
    }
    case 22: {
      // OceanPort narrow pier & articulated lattice maritime gantry crane
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.16, 0.22, 0.64, MAT_WATER_HULL, MAT_CONCRETE);
      pushLatticeTower(verts, inds, -0.05, 0.12, 0.16, 0.78, 0.065, 0.042, simple ? 2 : 4, MAT_METAL, 0.012);
      pushStrut(verts, inds, [-0.14, 0.74, 0.12], [0.46, 0.78, 0.12], 0.024, MAT_METAL);
      if (!simple) {
        pushStrut(verts, inds, [-0.05, 0.88, 0.12], [0.42, 0.78, 0.12], 0.008, MAT_METAL);
        pushSpireMast(verts, inds, -0.05, 0.78, 0.78, 0.90, 0.012, MAT_METAL, MAT_BEACON);
        // Mooring bollard marker
        pushPrism(verts, inds, 0.0, -0.50, 0.16, 0.24, 0.032, 0.028, 8, 0, MAT_METAL, MAT_BEACON, true);
      }
      break;
    }
    case 23: {
      // Floating city wide beveled octagonal buoyant platform skirt
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.16, 0.78, 0.72, 12, Math.PI * 0.083, MAT_WATER_HULL, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.16, 0.24, 0.64, 0.60, 8, 0, MAT_METAL, MAT_CONCRETE);
      if (!simple) {
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
          pushPrism(verts, inds, Math.cos(a) * 0.56, Math.sin(a) * 0.56, 0.16, 0.26, 0.018, 0.012, 6, 0, MAT_METAL, MAT_METAL, true);
          pushBox(verts, inds, Math.cos(a) * 0.56, Math.sin(a) * 0.56, 0.26, 0.285, 0.014, 0.014, MAT_BEACON, MAT_BEACON);
        }
      }
      break;
    }
    case 24: {
      // Tilted photovoltaic panel rack array (2-3 rows on steel struts)
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.05, 0.56, 0.52, MAT_CONCRETE, MAT_CONCRETE);
      const rows = simple ? 2 : 3;
      const zStep = simple ? 0.46 : 0.34;
      const zStart = -((rows - 1) * zStep) * 0.5;
      for (let r = 0; r < rows; r++) {
        const rz = zStart + r * zStep;
        pushBox(verts, inds, -0.34, rz, 0.05, 0.34, 0.025, 0.025, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, 0.34, rz, 0.05, 0.34, 0.025, 0.025, MAT_METAL, MAT_METAL);
        pushTiltedPanel(verts, inds, 0, rz, 0.40, 0.48, 0.14, 0.03, 0.48, MAT_SOLAR_PANEL, MAT_METAL);
      }
      if (!simple) {
        pushSpireMast(verts, inds, 0.48, 0.42, 0.05, 0.24, 0.012, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    case 25: {
      // Heliostat ring & central thermal solar power tower
      pushPrism(verts, inds, 0, 0, PLINTH_Y, 0.08, 0.62, 0.58, 12, Math.PI * 0.083, MAT_CONCRETE, MAT_CONCRETE);
      const towerSides = simple ? 8 : 14;
      pushPrism(verts, inds, 0, 0, 0.08, 0.88, 0.13, 0.09, towerSides, 0, MAT_METAL, MAT_METAL, true);
      pushPrism(verts, inds, 0, 0, 0.88, 1.00, 0.095, 0.095, towerSides, 0, MAT_BEACON, MAT_BEACON, true);
      const mirrors = simple ? 4 : 8;
      for (let i = 0; i < mirrors; i++) {
        const a = (i / mirrors) * Math.PI * 2;
        const mx = Math.cos(a) * 0.42;
        const mz = Math.sin(a) * 0.42;
        pushBox(verts, inds, mx, mz, 0.08, 0.22, 0.024, 0.024, MAT_METAL, MAT_METAL);
        pushTiltedPanel(verts, inds, mx, mz, 0.25, 0.12, 0.095, 0.022, 0.62, MAT_SOLAR_PANEL, MAT_METAL, -a + Math.PI * 0.5);
      }
      break;
    }
    case 26: {
      // High-voltage substation box & transformer yard
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.06, 0.54, 0.48, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, -0.14, 0.0, 0.06, 0.48, 0.26, 0.30, MAT_METAL, MAT_FACADE);
      if (!simple) {
        pushBox(verts, inds, -0.44, 0.0, 0.12, 0.42, 0.035, 0.24, MAT_FACADE, MAT_METAL);
        pushPrism(verts, inds, 0.18, 0.18, 0.06, 0.36, 0.045, 0.035, 8, 0, MAT_CONCRETE, MAT_CONCRETE, true);
        pushPrism(verts, inds, 0.18, -0.18, 0.06, 0.36, 0.045, 0.035, 8, 0, MAT_CONCRETE, MAT_CONCRETE, true);
        pushSpireMast(verts, inds, 0.36, 0.0, 0.06, 0.66, 0.015, MAT_METAL, MAT_BEACON);
      }
      break;
    }
    default: {
      // Modular grid battery bank
      pushBox(verts, inds, 0, 0, PLINTH_Y, 0.06, 0.56, 0.50, MAT_CONCRETE, MAT_CONCRETE);
      const units = simple ? 2 : 3;
      const zStep = simple ? 0.44 : 0.30;
      const zStart = -((units - 1) * zStep) * 0.5;
      for (let i = 0; i < units; i++) {
        const uz = zStart + i * zStep;
        pushBox(verts, inds, 0, uz, 0.06, 0.40, 0.44, 0.09, MAT_FACADE, MAT_METAL);
        if (!simple) {
          pushBox(verts, inds, 0.45, uz, 0.14, 0.34, 0.012, 0.02, MAT_BEACON, MAT_BEACON);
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
  // Range 0: Hollow steel/concrete foundation collar sunk below y = 0 (opaque, depth-writing)
  const collarStart = inds.length;
  pushPrism(verts, inds, 0, 0, -0.28, 0.035, 1.018, 1.003, slices, 0, MAT_METAL, MAT_METAL, true, false);
  const collarCount = inds.length - collarStart;
  // Range 1: Smooth Fresnel glass/energy hemisphere (rendered back-faces then front-faces)
  const glassStart = inds.length;
  pushDome(verts, inds, 0, 0, -0.04, 1.0, 1.0, slices, rings, MAT_DOME, false);
  const glassCount = inds.length - glassStart;
  return {
    vertices: new Float32Array(verts),
    indices: new Uint32Array(inds),
    vertexCount: verts.length / CITY_FLOATS_PER_VERT,
    indexCount: inds.length,
    variantRanges: [
      { variantId: 0, firstIndex: collarStart, indexCount: collarCount },
      { variantId: 1, firstIndex: glassStart, indexCount: glassCount },
    ],
  };
}

export function createTranslucentDomeShellMeshes(): {
  lod0: DomeShellMeshData;
  lod1: DomeShellMeshData;
} {
  return {
    lod0: buildDomeShell(64, 20),
    lod1: buildDomeShell(36, 10),
  };
}
