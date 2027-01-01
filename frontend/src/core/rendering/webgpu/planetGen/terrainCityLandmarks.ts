/**
 * Zook Astro — Procedural Hero Landmark Meshes (`v = 28..34`)
 *
 * Unique articulated 3D megastructures for every discrete SimCity building so
 * universities, data centers, trade exchanges, foundries, fabs, polymer plants,
 * and deep-core mines NEVER reuse generic downtown skyscraper boxes:
 *   28: University / Research Hub (quad campus, pillared rotunda, observatory dome, clock spire)
 *   29: Data Center (3 cooling-finned compute halls, twin liquid-cooling towers, cyan LED bands)
 *   30: Trade Exchange (octagonal plaza, twin glass towers, skybridge, geodesic atrium dome)
 *   31: Alloy Foundry (pitched smelter hall, 3 blast furnaces, skip-hoist conveyors, twin stacks)
 *   32: Electronics Fab (stepped cleanroom bay, rooftop scrubbers, 4 pure-gas spheres, R&D wing)
 *   33: Polymer Chemical Plant (containment berm, 5 distillation towers, pipe racks, flare stack)
 *   34: Deep Core Mining Rig (circular borehole collar, lattice drill derrick, crusher & silos)
 *   35: Deepwater Seaport (concrete wharf, twin cargo piers, 3 gantry cranes, container stacks, harbor tower)
 *   36: Planetary Capital (monumental stepped civic plaza, 4 buttressed wings, supertall admin spire, sky-deck, crown rotunda)
 *   37: Nuclear Fission Power Plant (twin hyperbolic cooling towers, reactor containment dome, turbine hall, switchyard)
 *   38: Fusion Power Plant (hexagonal pad, toroidal tokamak containment hall, glass dome, 4 cryo-radiator wings, cryo-spheres)
 *
 * Every landmark uses a deep `-0.82` retaining skirt so it seats solidly on slopes.
 */

import {
  MAT_BEACON,
  MAT_CONCRETE,
  MAT_DOME,
  MAT_FACADE,
  MAT_METAL,
  MAT_ORE_SOIL,
  pushBox,
  pushConeHeap,
  pushDome,
  pushGableBox,
  pushLatticeTower,
  pushPilasterBox,
  pushPrism,
  pushRibbedTank,
  pushSpireMast,
  pushStrut,
} from './terrainCityPrimitives';

const LANDMARK_BASE_Y = -0.82;

export function buildLandmarkVariant(
  verts: number[],
  inds: number[],
  v: number,
  simple: boolean
): void {
  const apronY = 0.08;

  switch (v) {
    case 28: {
      // University / Research Hub: neoclassical U-quad campus + rotunda skylight dome + observatory + bell tower
      pushPrism(verts, inds, 0, 0, LANDMARK_BASE_Y, apronY, 0.72, 0.68, simple ? 8 : 12, Math.PI * 0.125, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, apronY, 0.12, 0.56, 0.52, MAT_CONCRETE, MAT_CONCRETE);

      // Central pillared rotunda library with ribbed glass skylight dome
      const rotSides = simple ? 8 : 16;
      pushPrism(verts, inds, 0, -0.04, 0.12, 0.42, 0.24, 0.23, rotSides, 0, MAT_FACADE, MAT_CONCRETE, true);
      pushPrism(verts, inds, 0, -0.04, 0.42, 0.46, 0.26, 0.25, rotSides, 0, MAT_CONCRETE, MAT_CONCRETE, true);
      pushDome(verts, inds, 0, -0.04, 0.45, 0.21, 0.22, rotSides, simple ? 3 : 5, MAT_DOME);

      // Flanking U-shaped collegiate wings (east, west, south hall)
      pushGableBox(verts, inds, -0.34, 0.02, 0.12, 0.30, 0.38, 0.11, 0.32, MAT_FACADE, MAT_CONCRETE);
      pushGableBox(verts, inds, 0.34, 0.02, 0.12, 0.30, 0.38, 0.11, 0.32, MAT_FACADE, MAT_CONCRETE);
      pushGableBox(verts, inds, 0, -0.34, 0.12, 0.32, 0.41, 0.34, 0.10, MAT_FACADE, MAT_CONCRETE);

      // Astronomical observatory dome perched on the north-west wing
      pushPrism(verts, inds, -0.34, -0.24, 0.30, 0.44, 0.10, 0.095, simple ? 8 : 12, 0, MAT_CONCRETE, MAT_CONCRETE, true);
      pushDome(verts, inds, -0.34, -0.24, 0.44, 0.098, 0.11, simple ? 8 : 12, 3, MAT_METAL);

      // Academic clock / bell tower spire on north-east corner
      pushBox(verts, inds, 0.34, -0.28, 0.12, 0.72, 0.075, 0.075, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0.34, -0.28, 0.72, 0.86, 0.085, 0.02, 4, Math.PI * 0.25, MAT_METAL, MAT_METAL);
      pushSpireMast(verts, inds, 0.34, -0.28, 0.86, 0.96, 0.012, MAT_METAL, MAT_BEACON);

      if (!simple) {
        // Colonnade pillars in front of the central rotunda
        for (const cx of [-0.16, -0.08, 0.0, 0.08, 0.16]) {
          pushPrism(verts, inds, cx, 0.21, 0.12, 0.42, 0.018, 0.016, 8, 0, MAT_CONCRETE, MAT_CONCRETE, true);
        }
        // Entrance portico pediment
        pushGableBox(verts, inds, 0, 0.22, 0.40, 0.43, 0.49, 0.20, 0.05, MAT_CONCRETE, MAT_CONCRETE);
      }
      break;
    }

    case 29: {
      // Data Center: 3 monolithic windowless compute halls + cooling-fin rows + twin cooling towers + cyan LED bands
      pushBox(verts, inds, 0, 0, LANDMARK_BASE_Y, apronY, 0.72, 0.64, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, apronY, 0.11, 0.66, 0.58, MAT_METAL, MAT_CONCRETE);

      const hallXs = [-0.34, 0.0, 0.34];
      for (let i = 0; i < hallXs.length; i++) {
        const hx = hallXs[i];
        const hallH = i === 1 ? 0.50 : 0.44;
        pushBox(verts, inds, hx, 0.04, 0.11, hallH, 0.13, 0.36, MAT_METAL, MAT_CONCRETE);
        // Horizontal recessed cyan telemetry LED status bands
        pushBox(verts, inds, hx, 0.404, 0.30, 0.33, 0.12, 0.008, MAT_BEACON, MAT_BEACON);
        pushBox(verts, inds, hx, -0.324, 0.30, 0.33, 0.12, 0.008, MAT_BEACON, MAT_BEACON);
        if (!simple) {
          // Parallel rooftop chiller / heatsink fin units
          for (const fz of [-0.20, -0.06, 0.08, 0.22]) {
            pushBox(verts, inds, hx, fz, hallH, hallH + 0.09, 0.09, 0.04, MAT_METAL, MAT_METAL);
          }
        }
      }

      // Twin cylindrical liquid-cooling towers on north utility yard
      const tSides = simple ? 8 : 14;
      pushRibbedTank(verts, inds, -0.24, -0.44, 0.11, 0.58, 0.11, tSides, MAT_METAL, MAT_CONCRETE, simple);
      pushRibbedTank(verts, inds, 0.24, -0.44, 0.11, 0.58, 0.11, tSides, MAT_METAL, MAT_CONCRETE, simple);

      // Overhead power busbar conduits connecting halls and cooling towers
      pushStrut(verts, inds, [-0.34, 0.46, -0.24], [0.34, 0.46, -0.24], 0.022, MAT_METAL);
      if (!simple) {
        pushStrut(verts, inds, [-0.24, 0.46, -0.44], [-0.24, 0.46, -0.24], 0.020, MAT_METAL);
        pushStrut(verts, inds, [0.24, 0.46, -0.44], [0.24, 0.46, -0.24], 0.020, MAT_METAL);
        pushSpireMast(verts, inds, 0, 0.04, 0.58, 0.80, 0.014, MAT_METAL, MAT_BEACON);
      }
      break;
    }

    case 30: {
      // Trade Exchange: octagonal grand plaza + twin glass towers + elevated skybridge + central geodesic atrium dome
      pushPrism(verts, inds, 0, 0, LANDMARK_BASE_Y, 0.10, 0.72, 0.68, 8, Math.PI * 0.125, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.10, 0.15, 0.60, 0.56, 8, Math.PI * 0.125, MAT_METAL, MAT_CONCRETE);

      // Twin chamfered 8-sided financial glass towers
      const sides = simple ? 6 : 8;
      pushPrism(verts, inds, -0.28, 0, 0.15, 0.78, 0.17, 0.13, sides, Math.PI * 0.125, MAT_FACADE, MAT_METAL);
      pushPrism(verts, inds, 0.28, 0, 0.15, 0.84, 0.17, 0.13, sides, Math.PI * 0.125, MAT_FACADE, MAT_METAL);
      pushSpireMast(verts, inds, -0.28, 0, 0.78, 0.96, 0.016, MAT_METAL, MAT_BEACON);
      pushSpireMast(verts, inds, 0.28, 0, 0.84, 0.99, 0.016, MAT_METAL, MAT_BEACON);

      // Elevated double-deck skybridge concourse connecting twin towers
      pushBox(verts, inds, 0, 0, 0.44, 0.52, 0.20, 0.075, MAT_DOME, MAT_METAL);
      pushBox(verts, inds, 0, 0, 0.42, 0.44, 0.22, 0.085, MAT_METAL, MAT_METAL);

      // Gleaming central crystalline trading-floor atrium dome
      pushPrism(verts, inds, 0, 0, 0.15, 0.24, 0.24, 0.22, simple ? 8 : 14, 0, MAT_CONCRETE, MAT_METAL, true);
      pushDome(verts, inds, 0, 0, 0.23, 0.23, 0.20, simple ? 8 : 14, simple ? 3 : 5, MAT_DOME);

      if (!simple) {
        // Horizontal architectural sky-garden rings on both towers
        for (const h of [0.34, 0.56, 0.74]) {
          pushPrism(verts, inds, -0.28, 0, h, h + 0.025, 0.165, 0.16, sides, Math.PI * 0.125, MAT_METAL, MAT_METAL);
          pushPrism(verts, inds, 0.28, 0, h, h + 0.025, 0.165, 0.16, sides, Math.PI * 0.125, MAT_METAL, MAT_METAL);
        }
      }
      break;
    }

    case 31: {
      // Alloy Foundry: pitched-roof smelter hall + 3 blast furnaces + skip-hoist conveyors + twin smokestacks + slag heaps
      pushBox(verts, inds, 0, 0, LANDMARK_BASE_Y, apronY, 0.74, 0.64, MAT_CONCRETE, MAT_CONCRETE);
      pushGableBox(verts, inds, -0.10, 0.14, apronY, 0.36, 0.49, 0.42, 0.24, MAT_FACADE, MAT_METAL);

      // 3 heavy blast-furnace towers along north apron
      const fSides = simple ? 8 : 14;
      pushRibbedTank(verts, inds, -0.34, -0.26, apronY, 0.70, 0.12, fSides, MAT_METAL, MAT_CONCRETE, simple);
      pushRibbedTank(verts, inds, -0.02, -0.26, apronY, 0.76, 0.13, fSides, MAT_METAL, MAT_CONCRETE, simple);
      pushRibbedTank(verts, inds, 0.30, -0.26, apronY, 0.64, 0.11, fSides, MAT_METAL, MAT_CONCRETE, simple);

      // Dual tall industrial smokestacks with fiery orange furnace flare beacons
      pushPrism(verts, inds, 0.44, 0.18, apronY, 0.90, 0.068, 0.044, simple ? 8 : 12, 0, MAT_CONCRETE, MAT_METAL, true);
      pushPrism(verts, inds, 0.44, -0.04, apronY, 0.84, 0.062, 0.040, simple ? 8 : 12, 0, MAT_CONCRETE, MAT_METAL, true);
      pushSpireMast(verts, inds, 0.44, 0.18, 0.90, 0.97, 0.020, MAT_METAL, MAT_BEACON);
      pushSpireMast(verts, inds, 0.44, -0.04, 0.84, 0.91, 0.018, MAT_METAL, MAT_BEACON);

      // Angled ore skip-hoist conveyors & slag hopper mound
      pushStrut(verts, inds, [-0.52, 0.14, 0.04], [-0.34, 0.62, -0.26], 0.032, MAT_METAL);
      pushStrut(verts, inds, [-0.02, 0.40, 0.04], [-0.02, 0.66, -0.26], 0.030, MAT_METAL);
      pushConeHeap(verts, inds, -0.44, -0.42, apronY, 0.28, 0.20, 0.16, simple ? 6 : 10, MAT_ORE_SOIL);
      break;
    }

    case 32: {
      // Electronics Fab: stepped white/silver cleanroom mega-hall + rooftop scrubbers + 4 pure-gas spheres + glazed R&D wing
      pushBox(verts, inds, 0, 0, LANDMARK_BASE_Y, apronY, 0.74, 0.62, MAT_CONCRETE, MAT_CONCRETE);
      pushPilasterBox(verts, inds, -0.08, -0.02, apronY, 0.36, 0.46, 0.34, 4, 2, MAT_CONCRETE, MAT_METAL, MAT_CONCRETE);
      pushBox(verts, inds, -0.08, -0.02, 0.36, 0.44, 0.38, 0.26, MAT_METAL, MAT_CONCRETE);

      // Rooftop HVAC air scrubbers & cylindrical cleanroom exhaust stacks
      if (!simple) {
        for (const sx of [-0.30, -0.14, 0.02, 0.16]) {
          pushBox(verts, inds, sx, -0.02, 0.44, 0.54, 0.055, 0.14, MAT_METAL, MAT_METAL);
        }
      }
      pushPrism(verts, inds, -0.34, -0.24, 0.44, 0.76, 0.045, 0.036, simple ? 8 : 12, 0, MAT_METAL, MAT_METAL, true);
      pushPrism(verts, inds, -0.18, -0.24, 0.44, 0.72, 0.042, 0.034, simple ? 8 : 12, 0, MAT_METAL, MAT_METAL, true);
      pushSpireMast(verts, inds, -0.34, -0.24, 0.76, 0.86, 0.012, MAT_METAL, MAT_BEACON);

      // Row of 4 gleaming ultra-pure gas storage spheres on pedestals
      const sphSides = simple ? 8 : 12;
      for (const gz of [-0.34, -0.12, 0.10, 0.32]) {
        pushPrism(verts, inds, 0.50, gz, apronY, 0.18, 0.055, 0.045, sphSides, 0, MAT_METAL, MAT_METAL, true);
        pushDome(verts, inds, 0.50, gz, 0.17, 0.088, 0.15, sphSides, simple ? 2 : 4, MAT_DOME);
      }

      // Glazed R&D administration wing along south edge
      pushBox(verts, inds, -0.14, 0.42, apronY, 0.30, 0.34, 0.09, MAT_FACADE, MAT_METAL);
      pushDome(verts, inds, -0.14, 0.42, 0.30, 0.09, 0.06, sphSides, 2, MAT_DOME);
      break;
    }

    case 33: {
      // Polymer Chemical Plant: containment berm + 5 tall ribbed distillation towers + pipe racks + flare stack
      pushBox(verts, inds, 0, 0, LANDMARK_BASE_Y, apronY, 0.72, 0.66, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, -0.26, 0.24, apronY, 0.34, 0.24, 0.20, MAT_FACADE, MAT_METAL);

      // 5 staggered tall slender catalytic distillation/fractionation columns
      const cSides = simple ? 8 : 12;
      const cols: ReadonlyArray<readonly [number, number, number, number]> = [
        [-0.36, -0.18, 0.86, 0.082],
        [-0.14, -0.24, 0.92, 0.090],
        [0.08, -0.18, 0.78, 0.078],
        [0.26, -0.26, 0.68, 0.074],
        [-0.02, 0.04, 0.62, 0.076],
      ];
      for (const [cx, cz, ch, cr] of cols) {
        pushRibbedTank(verts, inds, cx, cz, apronY, ch, cr, cSides, MAT_METAL, MAT_CONCRETE, simple);
      }

      // Elevated pipe-rack manifolds interconnecting distillation towers
      pushStrut(verts, inds, [-0.36, 0.48, -0.18], [0.26, 0.48, -0.26], 0.022, MAT_METAL);
      pushStrut(verts, inds, [-0.14, 0.36, -0.24], [-0.02, 0.36, 0.04], 0.022, MAT_METAL);
      pushStrut(verts, inds, [-0.02, 0.28, 0.04], [-0.26, 0.28, 0.24], 0.020, MAT_METAL);

      // 3 chemical feed tanks on east apron
      pushRibbedTank(verts, inds, 0.30, 0.14, apronY, 0.36, 0.105, cSides, MAT_METAL, MAT_CONCRETE, simple);
      pushRibbedTank(verts, inds, 0.32, 0.38, apronY, 0.32, 0.095, cSides, MAT_METAL, MAT_CONCRETE, simple);
      pushRibbedTank(verts, inds, 0.06, 0.34, apronY, 0.34, 0.098, cSides, MAT_METAL, MAT_CONCRETE, simple);

      // Tall refinery flare stack
      pushPrism(verts, inds, -0.46, -0.40, apronY, 0.90, 0.036, 0.020, 8, 0, MAT_METAL, MAT_METAL, true);
      pushSpireMast(verts, inds, -0.46, -0.40, 0.90, 0.98, 0.018, MAT_METAL, MAT_BEACON);
      break;
    }

    case 34: {
      // 34 — Deep Core Mining Rig: massive circular borehole collar + lattice drill derrick + crusher + twin silos + spoil heap
      const colSides = simple ? 8 : 16;
      pushPrism(verts, inds, 0, 0, LANDMARK_BASE_Y, 0.12, 0.72, 0.66, colSides, 0, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, -0.08, -0.04, 0.12, 0.22, 0.34, 0.28, colSides, 0, MAT_ORE_SOIL, MAT_CONCRETE);

      // Towering heavy 4-legged lattice drill derrick
      pushLatticeTower(verts, inds, -0.08, -0.04, 0.22, 0.94, 0.22, 0.075, simple ? 3 : 6, MAT_METAL, 0.022);
      pushBox(verts, inds, -0.08, -0.04, 0.92, 0.96, 0.11, 0.08, MAT_METAL, MAT_METAL);
      pushSpireMast(verts, inds, -0.08, -0.04, 0.96, 1.00, 0.018, MAT_METAL, MAT_BEACON);

      // Inclined ore conveyor truss feeding crusher mill + twin ribbed ore silos
      pushStrut(verts, inds, [-0.08, 0.30, -0.04], [0.34, 0.56, 0.10], 0.036, MAT_METAL);
      pushBox(verts, inds, 0.34, 0.10, 0.12, 0.44, 0.16, 0.18, MAT_FACADE, MAT_METAL);
      const sSides = simple ? 8 : 14;
      pushRibbedTank(verts, inds, 0.34, -0.26, 0.12, 0.70, 0.12, sSides, MAT_METAL, MAT_CONCRETE, simple);
      pushRibbedTank(verts, inds, 0.10, -0.40, 0.12, 0.62, 0.11, sSides, MAT_METAL, MAT_CONCRETE, simple);

      // Excavated ore spoil heap
      pushConeHeap(verts, inds, -0.38, 0.28, 0.12, 0.46, 0.24, 0.22, simple ? 6 : 10, MAT_ORE_SOIL);
      break;
    }

    case 35: {
      // 35 — Deepwater Seaport: concrete wharf apron + twin projecting cargo piers + 3 gantry cranes + container stacks + harbor tower
      pushBox(verts, inds, 0, -0.26, LANDMARK_BASE_Y, apronY, 0.74, 0.36, MAT_CONCRETE, MAT_CONCRETE);
      // Twin deepwater cargo piers projecting forward (+Z)
      pushBox(verts, inds, -0.36, 0.34, LANDMARK_BASE_Y, apronY, 0.20, 0.36, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.32, 0.34, LANDMARK_BASE_Y, apronY, 0.20, 0.36, MAT_CONCRETE, MAT_CONCRETE);
      // Maritime transit warehouses along rear apron
      pushGableBox(verts, inds, -0.32, -0.36, apronY, 0.26, 0.35, 0.30, 0.16, MAT_FACADE, MAT_METAL);
      pushGableBox(verts, inds, 0.18, -0.38, apronY, 0.24, 0.32, 0.24, 0.14, MAT_FACADE, MAT_METAL);

      // 3 container gantry cranes (A-frame lattice + cantilevered sea boom + spreader)
      const craneCoords: ReadonlyArray<readonly [number, number]> = [
        [-0.36, 0.16],
        [-0.36, 0.48],
        [0.32, 0.30],
      ];
      for (const [cx, cz] of craneCoords) {
        pushLatticeTower(verts, inds, cx, cz, apronY, 0.72, 0.11, 0.06, simple ? 2 : 4, MAT_METAL, 0.018);
        pushStrut(verts, inds, [cx - 0.24, 0.68, cz], [cx + 0.30, 0.68, cz], 0.026, MAT_METAL);
        pushStrut(verts, inds, [cx, 0.86, cz], [cx + 0.28, 0.68, cz], 0.014, MAT_METAL);
        pushStrut(verts, inds, [cx, 0.86, cz], [cx - 0.20, 0.68, cz], 0.014, MAT_METAL);
        pushStrut(verts, inds, [cx + 0.18, 0.67, cz], [cx + 0.18, 0.46, cz], 0.010, MAT_METAL);
        pushBox(verts, inds, cx + 0.18, cz, 0.44, 0.47, 0.065, 0.032, MAT_CONCRETE, MAT_METAL);
      }

      // Stacked shipping container rows on piers and yard
      pushBox(verts, inds, -0.36, 0.32, apronY, 0.24, 0.075, 0.10, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, -0.36, 0.60, apronY, 0.22, 0.07, 0.07, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.32, 0.12, apronY, 0.26, 0.08, 0.09, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, 0.32, 0.54, apronY, 0.22, 0.07, 0.08, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.02, -0.06, apronY, 0.20, 0.14, 0.08, MAT_FACADE, MAT_METAL);

      // Harbor control tower + beacon on east wharf corner
      pushBox(verts, inds, 0.56, -0.34, apronY, 0.58, 0.085, 0.085, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0.56, -0.34, 0.58, 0.72, 0.12, 0.10, simple ? 6 : 10, 0, MAT_DOME, MAT_METAL, true);
      pushSpireMast(verts, inds, 0.56, -0.34, 0.72, 0.94, 0.016, MAT_METAL, MAT_BEACON);
      break;
    }

    case 36: {
      // 36 — Planetary Capital: monumental stepped octagonal civic plaza + 4 buttressed wings + supertall admin skyscraper + sky-deck + crown rotunda + spire
      const pSides = simple ? 8 : 16;
      pushPrism(verts, inds, 0, 0, LANDMARK_BASE_Y, 0.08, 0.76, 0.72, pSides, 0, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.08, 0.14, 0.62, 0.58, 8, Math.PI * 0.125, MAT_CONCRETE, MAT_CONCRETE);

      // 4 monumental corner buttress wings rising to 0.48 with diagonal steel bracing struts
      const wingDirs: ReadonlyArray<readonly [number, number]> = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      for (const [dx, dz] of wingDirs) {
        pushPilasterBox(verts, inds, dx * 0.28, dz * 0.28, 0.14, 0.46, 0.15, 0.15, simple ? 1 : 2, simple ? 1 : 2, MAT_FACADE, MAT_CONCRETE, MAT_CONCRETE);
        pushBox(verts, inds, dx * 0.28, dz * 0.28, 0.46, 0.49, 0.17, 0.17, MAT_CONCRETE, MAT_METAL);
        pushStrut(verts, inds, [dx * 0.42, 0.14, dz * 0.42], [dx * 0.16, 0.54, dz * 0.16], 0.024, MAT_METAL);
      }

      // Massive tapered faceted supertall central administrative tower (0.14..0.80)
      pushPrism(verts, inds, 0, 0, 0.14, 0.54, 0.26, 0.21, 8, Math.PI * 0.125, MAT_FACADE, MAT_CONCRETE, true);
      // Cantilevered mid-height executive sky-deck ring (0.54..0.58)
      pushPrism(verts, inds, 0, 0, 0.54, 0.58, 0.30, 0.28, pSides, 0, MAT_METAL, MAT_CONCRETE, true);
      // Upper supertall tier
      pushPrism(verts, inds, 0, 0, 0.58, 0.80, 0.19, 0.14, 8, Math.PI * 0.125, MAT_FACADE, MAT_METAL, true);
      // Vertical steel pilaster fins around lower & upper core
      if (!simple) {
        for (let i = 0; i < 4; i++) {
          const ang = (i * Math.PI) / 2 + Math.PI * 0.25;
          const fx = Math.cos(ang) * 0.22;
          const fz = Math.sin(ang) * 0.22;
          pushStrut(verts, inds, [fx, 0.14, fz], [fx * 0.62, 0.80, fz * 0.62], 0.018, MAT_METAL);
        }
      }

      // Ribbed executive glass rotunda crown dome (0.80..0.88)
      pushPrism(verts, inds, 0, 0, 0.80, 0.83, 0.16, 0.15, pSides, 0, MAT_CONCRETE, MAT_METAL, true);
      pushDome(verts, inds, 0, 0, 0.83, 0.135, 0.075, pSides, simple ? 3 : 5, MAT_DOME);

      // Soaring communications / sovereignty spire + beacon reaching 1.00
      pushSpireMast(verts, inds, 0, 0, 0.90, 1.00, 0.018, MAT_METAL, MAT_BEACON);
      break;
    }

    case 37: {
      // 37 — Nuclear Fission Power Plant: concrete apron + twin hyperbolic cooling towers + containment dome + turbine hall + switchyard
      const tSides = simple ? 8 : 16;
      pushBox(verts, inds, 0, 0, LANDMARK_BASE_Y, apronY, 0.72, 0.64, MAT_CONCRETE, MAT_CONCRETE);

      // Twin iconic hyperbolic natural-draft cooling towers (wide base -> narrow waist -> flared rim)
      const towers: ReadonlyArray<readonly [number, number, number]> = [
        [-0.36, -0.22, 0.90],
        [-0.02, -0.34, 0.84],
      ];
      for (const [tx, tz, th] of towers) {
        pushPrism(verts, inds, tx, tz, apronY, th * 0.62, 0.205, 0.135, tSides, 0, MAT_CONCRETE, MAT_CONCRETE, true);
        pushPrism(verts, inds, tx, tz, th * 0.62, th, 0.135, 0.168, tSides, 0, MAT_CONCRETE, MAT_CONCRETE, true);
        pushPrism(verts, inds, tx, tz, th - 0.04, th + 0.01, 0.150, 0.150, tSides, 0, MAT_METAL, MAT_METAL, true);
      }

      // Heavy cylindrical reactor containment building + hemispherical concrete/steel dome
      pushPrism(verts, inds, 0.30, -0.10, apronY, 0.44, 0.21, 0.205, tSides, 0, MAT_CONCRETE, MAT_CONCRETE, true);
      pushPrism(verts, inds, 0.30, -0.10, 0.44, 0.48, 0.22, 0.215, tSides, 0, MAT_METAL, MAT_METAL, true);
      pushDome(verts, inds, 0.30, -0.10, 0.48, 0.195, 0.19, tSides, simple ? 3 : 5, MAT_CONCRETE);

      // Turbine generator hall + auxiliary pump bay
      pushBox(verts, inds, 0.14, 0.28, apronY, 0.30, 0.32, 0.15, MAT_FACADE, MAT_METAL);
      pushBox(verts, inds, -0.28, 0.28, apronY, 0.22, 0.18, 0.13, MAT_FACADE, MAT_CONCRETE);

      // Steam-line conduit connecting containment to turbine hall + switchyard gantry & beacon
      pushStrut(verts, inds, [0.30, 0.22, 0.02], [0.24, 0.22, 0.22], 0.032, MAT_METAL);
      pushLatticeTower(verts, inds, 0.56, 0.32, apronY, 0.52, 0.075, 0.042, simple ? 2 : 3, MAT_METAL, 0.015);
      pushSpireMast(verts, inds, 0.30, -0.10, 0.67, 0.80, 0.016, MAT_METAL, MAT_BEACON);
      break;
    }

    default: {
      // 38 — Fusion Power Plant: hexagonal hi-tech pad + toroidal tokamak hall + glass dome + 4 cryo-radiator wings + twin cryo-spheres
      const fSides = simple ? 8 : 16;
      pushPrism(verts, inds, 0, 0, LANDMARK_BASE_Y, apronY, 0.78, 0.74, 6, Math.PI / 6, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, apronY, 0.14, 0.56, 0.52, fSides, 0, MAT_METAL, MAT_CONCRETE);

      // Central toroidal tokamak magnetic coil ring + ribbed glass dome + glowing core beacon
      pushPrism(verts, inds, 0, 0, 0.14, 0.34, 0.36, 0.34, fSides, 0, MAT_FACADE, MAT_METAL, true);
      pushPrism(verts, inds, 0, 0, 0.34, 0.40, 0.39, 0.37, fSides, 0, MAT_METAL, MAT_METAL, true);
      pushDome(verts, inds, 0, 0, 0.40, 0.31, 0.24, fSides, simple ? 3 : 5, MAT_DOME);
      pushSpireMast(verts, inds, 0, 0, 0.64, 0.94, 0.022, MAT_METAL, MAT_BEACON);

      // 4 radial cryogenic radiator / magnetic bus wings with cooling fins
      const dirs: ReadonlyArray<readonly [number, number]> = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ];
      for (const [dx, dz] of dirs) {
        pushBox(verts, inds, dx * 0.48, dz * 0.48, apronY, 0.28, dx !== 0 ? 0.18 : 0.09, dz !== 0 ? 0.18 : 0.09, MAT_FACADE, MAT_METAL);
        pushStrut(verts, inds, [dx * 0.32, 0.32, dz * 0.32], [dx * 0.60, 0.28, dz * 0.60], 0.022, MAT_METAL);
      }

      // Twin liquid-helium cryo-spheres & HVDC converter bay on diagonals
      const spSides = simple ? 8 : 12;
      pushPrism(verts, inds, 0.42, 0.42, apronY, 0.18, 0.08, 0.075, spSides, 0, MAT_CONCRETE, MAT_METAL, true);
      pushDome(verts, inds, 0.42, 0.42, 0.18, 0.135, 0.15, spSides, simple ? 3 : 4, MAT_METAL);
      pushPrism(verts, inds, -0.42, -0.42, apronY, 0.18, 0.08, 0.075, spSides, 0, MAT_CONCRETE, MAT_METAL, true);
      pushDome(verts, inds, -0.42, -0.42, 0.18, 0.135, 0.15, spSides, simple ? 3 : 4, MAT_METAL);
      break;
    }
  }
}
