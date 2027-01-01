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
 *   39: Floating Farm (hexagonal buoyant pontoon ring, aqua-cage frame, 4 hydroponic biodomes, nutrient tower)
 *   40: Floating Habitat (octagonal floating ocean arcology, stepped terraced residential wings, marina deck, crown dome)
 *   41: Floating Factory (semisubmersible twin-pontoon barge, twin assembly hangars, lattice gantry crane, stacks)
 *   42: Offshore Oil Rig (4 submerged legs with cross-braces, elevated deck, drilling derrick, flare boom, helipad)
 *   43: Tidal Power Platform (submerged ballast columns, 3 radial turbine arms, condenser dome, wave-collector spire)
 *   44: Modular Steel-Truss / Arch Bridge Span (box-girder deck, parapet curbs, Warren trusses, under-deck arch, deep piers)
 *   45: Cable-Stayed Bridge Pylon Tower (twin H-frame concrete legs, portal beams, fanned stay cables, warning beacons)
 *   46: Reinforced-Concrete Tunnel Portal (flared wing-walls, ribbed vault barrel, dark recessed bore, vent box, clearance beacons)
 *   47: High-Voltage Transmission Pylon (concrete footing, tapered lattice tower, dual cross-arms, insulators, amber crown beacon)
 *
 * Every landmark uses a deep `-0.82` retaining skirt so it seats solidly on slopes (bridge piers reach `-1.80`).
 */

import {
  MAT_BEACON,
  MAT_CONCRETE,
  MAT_CROP_WOOD,
  MAT_DOME,
  MAT_FACADE,
  MAT_METAL,
  MAT_ORE_SOIL,
  MAT_ORGANIC,
  MAT_SOLAR_PANEL,
  MAT_WATER_HULL,
  pushBox,
  pushConeHeap,
  pushDome,
  pushGableBox,
  pushLatticeTower,
  pushPilasterBox,
  pushPrism,
  pushQuad,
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

    case 38: {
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

    case 39: {
      // 39 — Floating Farm: hexagonal marine pontoon with patchwork green/gold crop beds, row ridges, red barn, twin silos & greenhouse
      pushPrism(verts, inds, 0, 0, -0.58, 0.05, 0.78, 0.74, 6, Math.PI / 6, MAT_WATER_HULL, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.05, 0.08, 0.71, 0.69, 6, Math.PI / 6, MAT_CONCRETE, MAT_CONCRETE);
      // Patchwork agricultural soil & lush green crop beds inside the hexagon
      pushBox(verts, inds, -0.22, -0.02, 0.08, 0.10, 0.24, 0.34, MAT_ORE_SOIL, MAT_ORGANIC);
      pushBox(verts, inds, 0.20, 0.18, 0.08, 0.10, 0.20, 0.21, MAT_ORE_SOIL, MAT_ORGANIC);
      pushBox(verts, inds, 0.20, -0.22, 0.08, 0.10, 0.19, 0.17, MAT_ORE_SOIL, MAT_ORE_SOIL);
      if (!simple) {
        // Raised parallel crop-row ridges
        for (const rx of [-0.40, -0.31, -0.22, -0.13, -0.04]) {
          pushBox(verts, inds, rx, -0.02, 0.10, 0.125, 0.025, 0.30, MAT_ORGANIC, MAT_ORGANIC);
        }
        for (const rz of [0.06, 0.14, 0.22, 0.30]) {
          pushBox(verts, inds, 0.20, rz, 0.10, 0.125, 0.17, 0.022, MAT_ORGANIC, MAT_ORGANIC);
        }
        // Corner mooring bollards on the seawall rim
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
          pushPrism(verts, inds, Math.cos(a) * 0.64, Math.sin(a) * 0.64, 0.08, 0.14, 0.032, 0.026, 6, 0, MAT_METAL, MAT_METAL);
        }
      }
      // Classic rural farmstead: pitched-roof barn, twin grain silos, small glass greenhouse shed
      pushGableBox(verts, inds, 0.22, -0.22, 0.08, 0.24, 0.33, 0.14, 0.11, MAT_CROP_WOOD, MAT_METAL);
      pushPrism(verts, inds, 0.04, -0.32, 0.08, 0.36, 0.048, 0.048, simple ? 6 : 10, 0, MAT_METAL, MAT_METAL, true);
      pushDome(verts, inds, 0.04, -0.32, 0.36, 0.048, 0.042, simple ? 6 : 10, 2, MAT_METAL);
      pushPrism(verts, inds, 0.04, -0.20, 0.08, 0.32, 0.044, 0.044, simple ? 6 : 10, 0, MAT_METAL, MAT_METAL, true);
      pushDome(verts, inds, 0.04, -0.20, 0.32, 0.044, 0.038, simple ? 6 : 10, 2, MAT_METAL);
      pushGableBox(verts, inds, -0.02, 0.30, 0.08, 0.16, 0.21, 0.12, 0.065, MAT_DOME, MAT_DOME);
      // Small farmhouse cottage beside barn
      pushGableBox(verts, inds, 0.38, -0.06, 0.08, 0.16, 0.22, 0.075, 0.065, MAT_FACADE, MAT_CROP_WOOD);
      break;
    }

    case 40: {
      // 40 — Floating Habitat (Suburb): hexagonal marine platform with green lawn, concrete lanes, trees & cozy pitched-roof houses
      pushPrism(verts, inds, 0, 0, -0.60, 0.05, 0.78, 0.74, 6, Math.PI / 6, MAT_WATER_HULL, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.05, 0.08, 0.71, 0.69, 6, Math.PI / 6, MAT_CONCRETE, MAT_CONCRETE);
      // Landscaped suburban green lawn covering interior hexagon
      pushPrism(verts, inds, 0, 0, 0.075, 0.092, 0.63, 0.62, 6, Math.PI / 6, MAT_ORGANIC, MAT_ORGANIC);
      // Intersecting suburban concrete lane strips
      pushBox(verts, inds, 0, 0, 0.086, 0.098, 0.56, 0.042, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, 0.086, 0.098, 0.042, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      // Cozy pitched-roof suburban houses & low townhomes arranged neatly along the lanes
      const houses: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
        [-0.36, -0.22, 0.09, 0.19, 0.26, 0.085, 0.068],
        [-0.17, -0.24, 0.09, 0.18, 0.24, 0.075, 0.062],
        [-0.32, 0.20, 0.09, 0.20, 0.27, 0.082, 0.068],
        [-0.15, 0.22, 0.09, 0.17, 0.23, 0.072, 0.058],
        [0.18, -0.22, 0.09, 0.21, 0.28, 0.088, 0.068],
        [0.37, -0.18, 0.09, 0.17, 0.23, 0.074, 0.058],
        [0.18, 0.20, 0.09, 0.18, 0.25, 0.080, 0.062],
        [0.36, 0.22, 0.09, 0.19, 0.26, 0.078, 0.064],
        [-0.16, -0.40, 0.09, 0.17, 0.23, 0.075, 0.058],
        [0.16, 0.40, 0.09, 0.17, 0.23, 0.075, 0.058],
      ];
      const hStep = simple ? 2 : 1;
      for (let i = 0; i < houses.length; i += hStep) {
        const [hx, hz, y0, yEave, yPeak, hw, hd] = houses[i];
        const roofMat = i % 3 === 0 ? MAT_METAL : MAT_CROP_WOOD;
        pushGableBox(verts, inds, hx, hz, y0, yEave, yPeak, hw, hd, MAT_FACADE, roofMat);
      }
      // Small central neighborhood park pavilion & lush yard tree canopies
      pushPrism(verts, inds, 0, 0, 0.095, 0.17, 0.065, 0.058, 6, 0, MAT_FACADE, MAT_CROP_WOOD);
      pushDome(verts, inds, 0, 0, 0.17, 0.072, 0.045, 6, 2, MAT_CROP_WOOD);
      if (!simple) {
        const trees: ReadonlyArray<readonly [number, number, number]> = [
          [-0.48, -0.09, 0.048],
          [-0.46, 0.12, 0.042],
          [0.48, 0.09, 0.046],
          [0.47, -0.09, 0.040],
          [0.09, -0.42, 0.044],
          [-0.10, 0.41, 0.045],
          [-0.26, -0.10, 0.036],
          [0.26, 0.09, 0.038],
        ];
        for (const [tx, tz, tr] of trees) {
          pushDome(verts, inds, tx, tz, 0.095, tr, tr * 1.15, 6, 2, MAT_ORGANIC);
        }
        // Subtle perimeter bollards
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
          pushPrism(verts, inds, Math.cos(a) * 0.65, Math.sin(a) * 0.65, 0.08, 0.13, 0.025, 0.022, 6, 0, MAT_METAL, MAT_BEACON);
        }
      }
      break;
    }

    case 41: {
      // 41 — Floating Factory: semisubmersible twin-pontoon industrial barge + twin assembly hangars + gantry crane + stacks
      // Twin deep submerged pontoons + steel cross-deck
      pushBox(verts, inds, 0, -0.38, -0.68, 0.06, 0.72, 0.19, MAT_WATER_HULL, MAT_METAL);
      pushBox(verts, inds, 0, 0.38, -0.68, 0.06, 0.72, 0.19, MAT_WATER_HULL, MAT_METAL);
      pushBox(verts, inds, 0, 0, -0.10, 0.10, 0.68, 0.56, MAT_METAL, MAT_CONCRETE);
      // Twin assembly hangars
      pushGableBox(verts, inds, -0.18, -0.22, 0.10, 0.38, 0.48, 0.36, 0.19, MAT_FACADE, MAT_METAL);
      pushGableBox(verts, inds, -0.18, 0.22, 0.10, 0.34, 0.44, 0.34, 0.18, MAT_FACADE, MAT_METAL);
      // Heavy lattice gantry crane + jib boom on starboard apron
      pushLatticeTower(verts, inds, 0.44, -0.02, 0.10, 0.78, 0.12, 0.065, simple ? 2 : 4, MAT_METAL, 0.018);
      pushStrut(verts, inds, [0.44, 0.70, -0.02], [0.76, 0.80, 0.28], 0.024, MAT_METAL);
      pushStrut(verts, inds, [0.44, 0.78, -0.02], [0.76, 0.80, 0.28], 0.012, MAT_METAL);
      // Twin exhaust stacks + modular deck containers
      pushPrism(verts, inds, -0.56, -0.24, 0.10, 0.84, 0.055, 0.042, simple ? 8 : 10, 0, MAT_METAL, MAT_BEACON, true);
      pushPrism(verts, inds, -0.56, 0.24, 0.10, 0.78, 0.055, 0.042, simple ? 8 : 10, 0, MAT_METAL, MAT_BEACON, true);
      pushBox(verts, inds, 0.28, 0.36, 0.10, 0.24, 0.18, 0.10, MAT_ORE_SOIL, MAT_METAL);
      pushBox(verts, inds, 0.28, -0.36, 0.10, 0.22, 0.16, 0.10, MAT_FACADE, MAT_METAL);
      break;
    }

    case 42: {
      // 42 — Offshore Oil Rig: 4 submerged steel legs w/ cross-braces + elevated main deck + drilling derrick + flare boom + helipad
      const legs: ReadonlyArray<readonly [number, number]> = [
        [-0.36, -0.32],
        [0.36, -0.32],
        [-0.36, 0.32],
        [0.36, 0.32],
      ];
      for (const [lx, lz] of legs) {
        pushPrism(verts, inds, lx, lz, -0.82, 0.24, 0.085, 0.072, simple ? 6 : 10, 0, MAT_METAL, MAT_METAL, true);
      }
      // Underwater X-bracing between legs
      if (!simple) {
        pushStrut(verts, inds, [-0.36, -0.52, -0.32], [0.36, 0.06, -0.32], 0.022, MAT_METAL);
        pushStrut(verts, inds, [0.36, -0.52, -0.32], [-0.36, 0.06, -0.32], 0.022, MAT_METAL);
        pushStrut(verts, inds, [-0.36, -0.52, 0.32], [0.36, 0.06, 0.32], 0.022, MAT_METAL);
        pushStrut(verts, inds, [0.36, -0.52, 0.32], [-0.36, 0.06, 0.32], 0.022, MAT_METAL);
        pushStrut(verts, inds, [-0.36, -0.52, -0.32], [-0.36, 0.06, 0.32], 0.022, MAT_METAL);
        pushStrut(verts, inds, [0.36, -0.52, -0.32], [0.36, 0.06, 0.32], 0.022, MAT_METAL);
      }
      // Elevated steel main deck
      pushBox(verts, inds, 0, 0, 0.22, 0.34, 0.48, 0.44, MAT_METAL, MAT_CONCRETE);
      // Central pyramidal lattice drilling derrick (0.34..0.95)
      pushLatticeTower(verts, inds, 0.02, -0.02, 0.34, 0.95, 0.16, 0.055, simple ? 2 : 5, MAT_METAL, 0.02);
      // Angled flare boom + fiery flare beacon tip
      pushStrut(verts, inds, [0.42, 0.34, -0.32], [0.80, 0.78, -0.56], 0.024, MAT_METAL);
      pushPrism(verts, inds, 0.80, -0.56, 0.76, 0.86, 0.052, 0.025, 8, 0, MAT_BEACON, MAT_BEACON, true);
      // Crew accommodation block + cantilevered circular helipad
      pushBox(verts, inds, -0.26, 0.18, 0.34, 0.56, 0.18, 0.20, MAT_FACADE, MAT_CONCRETE);
      pushPrism(verts, inds, -0.52, -0.22, 0.46, 0.52, 0.20, 0.20, simple ? 8 : 12, 0, MAT_CONCRETE, MAT_CONCRETE);
      pushStrut(verts, inds, [-0.36, 0.34, -0.22], [-0.52, 0.46, -0.22], 0.024, MAT_METAL);
      break;
    }

    case 43: {
      // 43 — Tidal Power Platform: submerged ballast columns + 3 radial turbine arms at 120° + condenser dome + wave-collector spire
      pushPrism(verts, inds, 0, 0, -0.78, 0.06, 0.32, 0.28, simple ? 8 : 12, 0, MAT_WATER_HULL, MAT_METAL, true);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const ax = Math.cos(a) * 0.54;
        const az = Math.sin(a) * 0.54;
        pushPrism(verts, inds, ax, az, -0.72, 0.12, 0.14, 0.12, simple ? 8 : 10, 0, MAT_WATER_HULL, MAT_METAL, true);
        pushStrut(verts, inds, [0, 0.08, 0], [ax, 0.08, az], 0.055, MAT_METAL);
        pushStrut(verts, inds, [0, 0.32, 0], [ax * 0.85, 0.12, az * 0.85], 0.018, MAT_METAL);
        pushPrism(verts, inds, ax, az, 0.12, 0.26, 0.09, 0.075, simple ? 6 : 8, 0, MAT_FACADE, MAT_BEACON);
      }
      // Central desalination / condenser hall & glass dome
      pushPrism(verts, inds, 0, 0, 0.06, 0.34, 0.30, 0.27, simple ? 8 : 14, 0, MAT_FACADE, MAT_METAL, true);
      pushDome(verts, inds, 0, 0, 0.34, 0.26, 0.22, simple ? 8 : 14, simple ? 3 : 5, MAT_DOME);
      pushSpireMast(verts, inds, 0, 0, 0.56, 0.92, 0.020, MAT_METAL, MAT_BEACON);
      break;
    }

    case 44: {
      // 44 — Modular Steel-Truss / Arch Bridge Span (Z ∈ [-0.54, +0.54], X ∈ [-0.24, +0.24], Y ∈ [-1.80, +0.34], Y=0 roadway top)
      // Box-girder deck
      pushBox(verts, inds, 0, 0, -0.10, 0.0, 0.22, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      // Left & right parapet curbs
      pushBox(verts, inds, -0.21, 0, 0.0, 0.055, 0.025, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.21, 0, 0.0, 0.055, 0.025, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      // Twin deep reinforced-concrete piers at z = -0.44 anchoring into seafloor/valley
      pushBox(verts, inds, -0.13, -0.44, -1.80, -0.10, 0.055, 0.075, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.13, -0.44, -1.80, -0.10, 0.055, 0.075, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, -0.44, -0.18, -0.09, 0.21, 0.095, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, -0.44, -0.65, -0.56, 0.16, 0.06, MAT_CONCRETE, MAT_CONCRETE);

      // Side steel Warren trusses + portal cross-beams + under-deck arch ribs
      if (!simple) {
        // Top chords
        pushBox(verts, inds, -0.22, 0, 0.23, 0.27, 0.022, 0.54, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, 0.22, 0, 0.23, 0.27, 0.022, 0.54, MAT_METAL, MAT_METAL);
        const zs = [-0.50, -0.25, 0.0, 0.25, 0.50];
        for (const sx of [-0.22, 0.22]) {
          for (let i = 0; i < zs.length; i++) {
            pushStrut(verts, inds, [sx, 0.04, zs[i]], [sx, 0.25, zs[i]], 0.015, MAT_METAL);
            if (i < zs.length - 1) {
              const even = i % 2 === 0;
              pushStrut(
                verts,
                inds,
                [sx, even ? 0.04 : 0.25, zs[i]],
                [sx, even ? 0.25 : 0.04, zs[i + 1]],
                0.013,
                MAT_METAL
              );
            }
          }
          // Under-deck arch ribs springing from pier
          pushStrut(verts, inds, [sx * 0.72, -0.52, -0.44], [sx * 0.85, -0.10, 0.0], 0.018, MAT_METAL);
          pushStrut(verts, inds, [sx * 0.85, -0.10, 0.0], [sx * 0.72, -0.52, 0.44], 0.018, MAT_METAL);
        }
        // Overhead portal cross-beams
        for (const pz of [-0.34, 0.0, 0.34]) {
          pushBox(verts, inds, 0, pz, 0.235, 0.27, 0.23, 0.022, MAT_METAL, MAT_METAL);
        }
      } else {
        // LOD1 simplified side girder rails
        pushBox(verts, inds, -0.22, 0, 0.14, 0.22, 0.022, 0.54, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, 0.22, 0, 0.14, 0.22, 0.022, 0.54, MAT_METAL, MAT_METAL);
      }
      // Deck highway light beacons
      pushBox(verts, inds, -0.22, 0, 0.27, 0.32, 0.025, 0.025, MAT_BEACON, MAT_BEACON);
      pushBox(verts, inds, 0.22, 0, 0.27, 0.32, 0.025, 0.025, MAT_BEACON, MAT_BEACON);
      break;
    }

    case 45: {
      // 45 — Cable-Stayed Bridge Pylon Tower (H-frame concrete legs, portal beams, fanned steel stay cables, beacons)
      // Twin soaring tapered concrete pylon legs straddling the deck at x = ±0.25
      pushBox(verts, inds, -0.25, 0, -1.80, 0.08, 0.058, 0.072, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.25, 0, -1.80, 0.08, 0.058, 0.072, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, -0.25, 0, 0.08, 0.96, 0.044, 0.056, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.25, 0, 0.08, 0.96, 0.044, 0.056, MAT_CONCRETE, MAT_CONCRETE);
      // Under-deck pier cap + upper portal beam + crown beam
      pushBox(verts, inds, 0, 0, -0.16, -0.07, 0.31, 0.095, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, 0.58, 0.64, 0.28, 0.055, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, 0.90, 0.95, 0.28, 0.052, MAT_CONCRETE, MAT_CONCRETE);
      // Fanned diagonal steel stay cables radiating fore & aft from upper tower to deck edges
      const cableZs = [0.28, 0.56, 0.84, 1.10];
      const anchorYs = [0.66, 0.74, 0.83, 0.92];
      const cableStep = simple ? 2 : 1;
      for (let i = 0; i < cableZs.length; i += cableStep) {
        const cz = cableZs[i];
        const ay = anchorYs[i];
        pushStrut(verts, inds, [-0.24, ay, 0], [-0.21, 0.02, cz], 0.0085, MAT_METAL);
        pushStrut(verts, inds, [-0.24, ay, 0], [-0.21, 0.02, -cz], 0.0085, MAT_METAL);
        pushStrut(verts, inds, [0.24, ay, 0], [0.21, 0.02, cz], 0.0085, MAT_METAL);
        pushStrut(verts, inds, [0.24, ay, 0], [0.21, 0.02, -cz], 0.0085, MAT_METAL);
      }
      // Twin aviation warning beacons
      pushBox(verts, inds, -0.25, 0, 0.96, 1.00, 0.028, 0.028, MAT_BEACON, MAT_BEACON);
      pushBox(verts, inds, 0.25, 0, 0.96, 1.00, 0.028, 0.028, MAT_BEACON, MAT_BEACON);
      break;
    }

    case 46: {
      // 46 — Reinforced-Concrete Tunnel Portal (headwall, flared wing-walls, ribbed vault barrel, dark recessed bore, vent box, beacons)
      // Heavy concrete headwall flanking the bore mouth
      pushBox(verts, inds, -0.33, 0.05, -0.78, 0.52, 0.11, 0.09, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.33, 0.05, -0.78, 0.52, 0.11, 0.09, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0.05, 0.36, 0.52, 0.44, 0.09, MAT_CONCRETE, MAT_CONCRETE);
      // Sub-deck concrete threshold foundation
      pushBox(verts, inds, 0, 0.05, -0.78, 0.02, 0.44, 0.09, MAT_CONCRETE, MAT_CONCRETE);
      // Flared retaining wing-walls angled out along entry approach
      pushBox(verts, inds, -0.46, -0.18, -0.78, 0.34, 0.048, 0.16, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.46, -0.18, -0.78, 0.34, 0.048, 0.16, MAT_CONCRETE, MAT_CONCRETE);
      // Ribbed concrete tunnel vault barrel extending backward into hillside
      pushBox(verts, inds, 0, 0.35, -0.20, 0.46, 0.29, 0.27, MAT_CONCRETE, MAT_CONCRETE);
      if (!simple) {
        for (const rz of [0.16, 0.32, 0.48]) {
          pushBox(verts, inds, 0, rz, 0.0, 0.48, 0.31, 0.026, MAT_METAL, MAT_METAL);
        }
      }
      // Pitch-dark recessed bore mouth interior (tinted dark in fs_city for lmVarId == 46u)
      pushBox(verts, inds, 0, 0.05, 0.0, 0.36, 0.22, 0.11, MAT_ORE_SOIL, MAT_ORE_SOIL);
      // Paved concrete approach apron extending outward
      pushBox(verts, inds, 0, -0.23, -0.12, 0.02, 0.24, 0.25, MAT_CONCRETE, MAT_CONCRETE);
      // Overhead ventilation louver box & twin portal clearance beacons
      pushBox(verts, inds, 0, 0.05, 0.52, 0.64, 0.22, 0.075, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, -0.22, -0.05, 0.44, 0.50, 0.028, 0.025, MAT_BEACON, MAT_BEACON);
      pushBox(verts, inds, 0.22, -0.05, 0.44, 0.50, 0.028, 0.025, MAT_BEACON, MAT_BEACON);
      break;
    }

    case 47: {
      // 47 — High-Voltage Transmission Pylon: concrete footing, tapered lattice tower, dual cross-arms, insulators & amber beacon
      pushBox(verts, inds, 0, 0, -0.78, 0.06, 0.18, 0.18, MAT_CONCRETE, MAT_CONCRETE);
      pushLatticeTower(verts, inds, 0, 0, 0.06, 0.96, 0.15, 0.048, simple ? 2 : 5, MAT_METAL, 0.016);
      // Lower & upper transmission cross-arms spanning perpendicular to line (+X / -X)
      pushBox(verts, inds, 0, 0, 0.62, 0.66, 0.44, 0.025, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0, 0, 0.80, 0.84, 0.34, 0.022, MAT_METAL, MAT_METAL);
      if (!simple) {
        pushStrut(verts, inds, [-0.11, 0.50, 0], [-0.36, 0.62, 0], 0.012, MAT_METAL);
        pushStrut(verts, inds, [0.11, 0.50, 0], [0.36, 0.62, 0], 0.012, MAT_METAL);
        pushStrut(verts, inds, [-0.08, 0.72, 0], [-0.28, 0.80, 0], 0.011, MAT_METAL);
        pushStrut(verts, inds, [0.08, 0.72, 0], [0.28, 0.80, 0], 0.011, MAT_METAL);
        // Hanging ceramic/amber insulators
        for (const ix of [-0.40, 0.40]) {
          pushBox(verts, inds, ix, 0, 0.54, 0.62, 0.020, 0.020, MAT_BEACON, MAT_BEACON);
        }
        for (const ix of [-0.31, 0.31]) {
          pushBox(verts, inds, ix, 0, 0.73, 0.80, 0.018, 0.018, MAT_BEACON, MAT_BEACON);
        }
      }
      // Crown amber aviation warning beacon
      pushBox(verts, inds, 0, 0, 0.96, 1.00, 0.032, 0.032, MAT_BEACON, MAT_BEACON);
      break;
    }

    case 48: {
      // 48 — Steel Tied-Arch Bridge Span (parabolic overhead arch ribs, vertical hanger rods, wind bracing, asphalt deck Y=0)
      pushBox(verts, inds, 0, 0, -0.10, 0.0, 0.22, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, -0.21, 0, 0.0, 0.055, 0.024, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.21, 0, 0.0, 0.055, 0.024, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      // Twin deep piers at z = -0.46 anchoring into seafloor/valley
      pushBox(verts, inds, -0.13, -0.46, -1.80, -0.10, 0.056, 0.072, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.13, -0.46, -1.80, -0.10, 0.056, 0.072, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, -0.46, -0.19, -0.09, 0.22, 0.092, MAT_CONCRETE, MAT_CONCRETE);

      const archSegs = simple ? 4 : 6;
      const archY = (z: number) => 0.04 + 0.54 * Math.max(0, 1 - (z / 0.50) * (z / 0.50));
      for (const sx of [-0.22, 0.22]) {
        for (let i = 0; i < archSegs; i++) {
          const z0 = -0.50 + (i / archSegs) * 1.0;
          const z1 = -0.50 + ((i + 1) / archSegs) * 1.0;
          const y0 = archY(z0);
          const y1 = archY(z1);
          pushStrut(verts, inds, [sx, y0, z0], [sx, y1, z1], 0.028, MAT_METAL);
          if (i > 0) {
            // Vertical tension hanger rod down to deck edge
            pushStrut(verts, inds, [sx, y0, z0], [sx * 0.96, 0.02, z0], simple ? 0.011 : 0.008, MAT_METAL);
          }
        }
      }
      // Lateral overhead wind-bracing struts near the crown
      const braceZs = simple ? [0.0] : [-0.22, 0.0, 0.22];
      for (const bz of braceZs) {
        const by = archY(bz);
        pushStrut(verts, inds, [-0.22, by, bz], [0.22, by, bz], 0.016, MAT_METAL);
        if (!simple && bz < 0.2) {
          const bz2 = bz + 0.22;
          pushStrut(verts, inds, [-0.22, by, bz], [0.22, archY(bz2), bz2], 0.011, MAT_METAL);
          pushStrut(verts, inds, [0.22, by, bz], [-0.22, archY(bz2), bz2], 0.011, MAT_METAL);
        }
      }
      // Warm sodium deck beacons
      pushBox(verts, inds, -0.22, 0, 0.56, 0.61, 0.024, 0.024, MAT_BEACON, MAT_BEACON);
      pushBox(verts, inds, 0.22, 0, 0.56, 0.61, 0.024, 0.024, MAT_BEACON, MAT_BEACON);
      break;
    }

    case 49: {
      // 49 — Precast Concrete Highway Viaduct Span (sleek cantilevered deck, central box spine, hammerhead T-pier, median LEDs — no towers!)
      pushBox(verts, inds, 0, 0, -0.07, 0.0, 0.23, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, 0, -0.18, -0.07, 0.13, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      // Solid concrete crash barriers
      pushBox(verts, inds, -0.22, 0, 0.0, 0.065, 0.022, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.22, 0, 0.0, 0.065, 0.022, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      // Single central hammerhead concrete T-pier at z = -0.44
      pushBox(verts, inds, 0, -0.44, -1.80, -0.18, 0.075, 0.088, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, -0.44, -0.24, -0.15, 0.18, 0.095, MAT_CONCRETE, MAT_CONCRETE);
      if (!simple) {
        pushBox(verts, inds, 0, -0.44, -0.32, -0.24, 0.125, 0.082, MAT_CONCRETE, MAT_CONCRETE);
        pushBox(verts, inds, 0, -0.44, -0.62, -0.54, 0.105, 0.098, MAT_CONCRETE, MAT_CONCRETE);
      }
      // Sleek median streetlamp posts with warm LED fixtures
      for (const lz of [-0.22, 0.22]) {
        pushBox(verts, inds, 0, lz, 0.0, 0.15, 0.011, 0.011, MAT_METAL, MAT_METAL);
        pushBox(verts, inds, 0, lz, 0.15, 0.175, 0.045, 0.016, MAT_BEACON, MAT_BEACON);
      }
      break;
    }

    case 50: {
      // 50 — Heavy Industrial Steel Through-Truss Bridge Span (tall steel truss cage, X-diagonals, overhead X-braced portals, amber beacons)
      pushBox(verts, inds, 0, 0, -0.10, 0.0, 0.22, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, -0.21, 0, 0.0, 0.055, 0.024, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.21, 0, 0.0, 0.055, 0.024, 0.54, MAT_CONCRETE, MAT_CONCRETE);
      // Heavy twin masonry/concrete piers at z = -0.46 + pier cap & cross-beam
      pushBox(verts, inds, -0.13, -0.46, -1.80, -0.10, 0.064, 0.084, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0.13, -0.46, -1.80, -0.10, 0.064, 0.084, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, -0.46, -0.20, -0.09, 0.24, 0.105, MAT_CONCRETE, MAT_CONCRETE);
      pushBox(verts, inds, 0, -0.46, -0.68, -0.58, 0.17, 0.072, MAT_CONCRETE, MAT_CONCRETE);

      // Beefy top steel truss chords
      pushBox(verts, inds, -0.225, 0, 0.43, 0.48, 0.026, 0.54, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.225, 0, 0.43, 0.48, 0.026, 0.54, MAT_METAL, MAT_METAL);
      const zs = [-0.50, -0.25, 0.0, 0.25, 0.50];
      for (const sx of [-0.225, 0.225]) {
        for (let i = 0; i < zs.length; i++) {
          pushStrut(verts, inds, [sx, 0.04, zs[i]], [sx, 0.45, zs[i]], 0.020, MAT_METAL);
          if (i < zs.length - 1) {
            pushStrut(verts, inds, [sx, 0.04, zs[i]], [sx, 0.45, zs[i + 1]], 0.015, MAT_METAL);
            if (!simple) {
              pushStrut(verts, inds, [sx, 0.45, zs[i]], [sx, 0.04, zs[i + 1]], 0.015, MAT_METAL);
            }
          }
        }
      }
      // Overhead X-braced portal frames at z = -0.50, 0.0, 0.50
      const portalZs = simple ? [-0.50, 0.50] : [-0.50, 0.0, 0.50];
      for (const pz of portalZs) {
        pushBox(verts, inds, 0, pz, 0.44, 0.48, 0.24, 0.028, MAT_METAL, MAT_METAL);
        if (!simple) {
          pushStrut(verts, inds, [-0.225, 0.34, pz], [0.225, 0.46, pz], 0.013, MAT_METAL);
          pushStrut(verts, inds, [0.225, 0.34, pz], [-0.225, 0.46, pz], 0.013, MAT_METAL);
        }
      }
      // Amber clearance beacons on overhead crown
      pushBox(verts, inds, -0.225, 0, 0.48, 0.53, 0.026, 0.026, MAT_BEACON, MAT_BEACON);
      pushBox(verts, inds, 0.225, 0, 0.48, 0.53, 0.026, 0.026, MAT_BEACON, MAT_BEACON);
      break;
    }

    case 51: {
      // 51 — Oxygen / MOXIE Electrolysis Plant: octagonal containment pad, 4 cryo liquid-O₂ spheres,
      //      3 ribbed MOXIE reactor towers, intake compressor hall, overhead manifold pipes & cyan mast
      pushPrism(verts, inds, 0, 0, -0.82, 0.08, 0.88, 0.82, 8, Math.PI / 8, MAT_CONCRETE, MAT_CONCRETE);
      // Recessed central equipment plinth
      pushBox(verts, inds, -0.10, 0.0, 0.08, 0.14, 0.48, 0.50, MAT_CONCRETE, MAT_CONCRETE);
      // Central atmospheric CO₂ intake compressor hall
      pushPilasterBox(verts, inds, -0.02, -0.04, 0.14, 0.46, 0.22, 0.28, 2, 2, MAT_FACADE, MAT_METAL, MAT_METAL);
      // 4 Cryogenic Liquid-O₂ Storage Spheres arranged on the front/port apron
      const spheres: ReadonlyArray<readonly [number, number]> = [
        [0.44, -0.34],
        [0.44, 0.02],
        [0.44, 0.38],
        [0.10, 0.44],
      ];
      const segs = simple ? 8 : 12;
      const rings = simple ? 2 : 4;
      for (const [sx, sz] of spheres) {
        // Support ring collar + legs
        pushPrism(verts, inds, sx, sz, 0.08, 0.24, 0.135, 0.125, segs, 0, MAT_METAL, MAT_METAL, true);
        // Upper cryo dome + lower hemisphere band
        pushDome(verts, inds, sx, sz, 0.24, 0.145, 0.16, segs, rings, MAT_DOME);
        pushPrism(verts, inds, sx, sz, 0.18, 0.25, 0.125, 0.145, segs, 0, MAT_DOME, MAT_METAL, true);
        if (!simple) {
          pushPrism(verts, inds, sx, sz, 0.23, 0.255, 0.155, 0.155, segs, 0, MAT_METAL, MAT_METAL, true);
        }
      }
      // 3 vertical ribbed MOXIE solid-oxide electrolysis reactor towers
      const towers: ReadonlyArray<readonly [number, number, number]> = [
        [-0.44, -0.30, 0.78],
        [-0.44, 0.04, 0.68],
        [-0.44, 0.36, 0.60],
      ];
      for (const [tx, tz, topY] of towers) {
        pushRibbedTank(verts, inds, tx, tz, 0.14, topY, 0.115, simple ? 8 : 12, MAT_METAL, MAT_CONCRETE, simple);
        // Glowing cyan status collar cap on each electrolysis column
        pushPrism(verts, inds, tx, tz, topY - 0.04, topY + 0.015, 0.095, 0.075, 8, 0, MAT_BEACON, MAT_BEACON, true);
      }
      // Overhead cryogenic manifold pipe rack linking reactor towers to intake hall and O₂ spheres
      pushStrut(verts, inds, [-0.44, 0.42, -0.30], [-0.44, 0.42, 0.36], 0.028, MAT_METAL);
      pushStrut(verts, inds, [-0.44, 0.38, -0.04], [-0.02, 0.38, -0.04], 0.032, MAT_METAL);
      pushStrut(verts, inds, [0.14, 0.32, -0.04], [0.44, 0.28, -0.04], 0.028, MAT_METAL);
      pushStrut(verts, inds, [0.44, 0.26, -0.34], [0.44, 0.26, 0.38], 0.024, MAT_METAL);
      // Tall atmospheric intake mast & cyan beacon
      pushSpireMast(verts, inds, -0.02, -0.04, 0.46, 0.96, 0.026, MAT_METAL, MAT_BEACON);
      // Corner intake scrubber beacons
      if (!simple) {
        pushBox(verts, inds, -0.58, -0.46, 0.08, 0.22, 0.035, 0.035, MAT_METAL, MAT_BEACON);
        pushBox(verts, inds, 0.62, 0.16, 0.08, 0.22, 0.035, 0.035, MAT_METAL, MAT_BEACON);
      }
      break;
    }

    case 52: {
      // 52 — 3D Pressurized Transit Tube Span (Z ∈ [-0.53, +0.53], X ∈ [-0.21, +0.21], Y ∈ [-0.36, +0.62])
      // Foundation concrete roadbed plinth seats solidly into uneven terrain
      pushBox(verts, inds, 0, 0, -0.36, 0.06, 0.21, 0.53, MAT_CONCRETE, MAT_CONCRETE);

      // Arched pressurized glass barrel vault (outward-CCW winding)
      const z0 = -0.53;
      const z1 = 0.53;
      const yBase = 0.06;
      const rX = 0.195;
      const rY = 0.48;
      const segs = simple ? 5 : 8;
      for (let i = 0; i < segs; i++) {
        const a0 = (i / segs) * Math.PI;
        const a1 = ((i + 1) / segs) * Math.PI;
        const p00 = [Math.cos(a0) * rX, yBase + Math.sin(a0) * rY, z0] as const;
        const p10 = [Math.cos(a1) * rX, yBase + Math.sin(a1) * rY, z0] as const;
        const p11 = [Math.cos(a1) * rX, yBase + Math.sin(a1) * rY, z1] as const;
        const p01 = [Math.cos(a0) * rX, yBase + Math.sin(a0) * rY, z1] as const;
        pushQuad(verts, inds, p00, p10, p11, p01, MAT_DOME);
      }

      // External titanium structural rib arches wrapping the glass canopy
      const ribZs = simple ? [-0.44, 0.44] : [-0.44, 0.0, 0.44];
      const ribRx = 0.212;
      const ribRy = 0.505;
      const ribSegs = simple ? 5 : 8;
      for (const rz of ribZs) {
        for (let i = 0; i < ribSegs; i++) {
          const a0 = (i / ribSegs) * Math.PI;
          const a1 = ((i + 1) / ribSegs) * Math.PI;
          pushStrut(
            verts,
            inds,
            [Math.cos(a0) * ribRx, yBase + Math.sin(a0) * ribRy, rz],
            [Math.cos(a1) * ribRx, yBase + Math.sin(a1) * ribRy, rz],
            0.024,
            MAT_METAL
          );
        }
      }

      // Longitudinal side sill rails & top crown pressure spine conduit
      pushBox(verts, inds, -0.205, 0, 0.04, 0.13, 0.022, 0.53, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.205, 0, 0.04, 0.13, 0.022, 0.53, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0, 0, 0.53, 0.59, 0.032, 0.53, MAT_METAL, MAT_METAL);

      // Electric-cyan crown guide strip & side knee marker beacons
      pushBox(verts, inds, 0, 0, 0.59, 0.615, 0.016, 0.53, MAT_BEACON, MAT_BEACON);
      if (!simple) {
        pushBox(verts, inds, -0.21, 0, 0.13, 0.17, 0.020, 0.038, MAT_BEACON, MAT_BEACON);
        pushBox(verts, inds, 0.21, 0, 0.13, 0.17, 0.020, 0.038, MAT_BEACON, MAT_BEACON);
      }
      break;
    }

    default: {
      // 53 — Modular Frontier Initial Outpost Base Megastructure (Y ∈ [-0.82, 0.69])
      // Inspired by Mars expedition base architecture: central ribbed rotunda + faceted geodesic
      // glass skylight dome, curved Quonset hangar vault w/ solar strips, secondary dome, front
      // cylindrical airlock vestibule w/ crimson collar, radiating modular hab/lab wings connected
      // by pressurized corridors, rover garage + cargo yard, comms lattice tower, cryo tanks & lamps.

      // 1. Graded octagonal foundation pad & inner apron curb
      pushPrism(verts, inds, 0, 0, LANDMARK_BASE_Y, 0.04, 0.96, 0.92, 8, Math.PI / 8, MAT_CONCRETE, MAT_CONCRETE);
      pushPrism(verts, inds, 0, 0, 0.04, 0.058, 0.85, 0.83, 8, Math.PI / 8, MAT_CONCRETE, MAT_CONCRETE);

      // 2. Central ribbed habitat rotunda + large faceted geodesic glass skylight dome
      const rotSides = simple ? 8 : 16;
      pushPrism(verts, inds, 0, 0, 0.04, 0.34, 0.295, 0.285, rotSides, 0, MAT_METAL, MAT_METAL, true);
      pushPrism(verts, inds, 0, 0, 0.22, 0.245, 0.312, 0.310, rotSides, 0, MAT_METAL, MAT_METAL, true);
      pushPrism(verts, inds, 0, 0, 0.275, 0.30, 0.312, 0.310, rotSides, 0, MAT_METAL, MAT_METAL, true);
      pushPrism(verts, inds, 0, 0, 0.32, 0.35, 0.316, 0.302, rotSides, 0, MAT_CONCRETE, MAT_CONCRETE, true);
      if (!simple) {
        // Exterior vertical buttress pilasters around the lower habitat drum
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
          const bx = Math.cos(a) * 0.295;
          const bz = Math.sin(a) * 0.295;
          pushStrut(verts, inds, [bx * 1.07, 0.04, bz * 1.07], [bx * 0.98, 0.31, bz * 0.98], 0.018, MAT_CONCRETE);
        }
      }
      pushDome(verts, inds, 0, 0, 0.34, 0.275, 0.34, rotSides, simple ? 3 : 6, MAT_DOME);

      // 3. Secondary pressurized white dome (north-west) + pressurized corridor to central rotunda
      const d2Sides = simple ? 8 : 12;
      pushPrism(verts, inds, -0.28, -0.38, 0.04, 0.19, 0.165, 0.160, d2Sides, 0, MAT_METAL, MAT_METAL, true);
      pushDome(verts, inds, -0.28, -0.38, 0.19, 0.165, 0.165, d2Sides, simple ? 2 : 4, MAT_METAL);
      pushStrut(verts, inds, [-0.19, 0.11, -0.28], [-0.11, 0.11, -0.18], 0.068, MAT_METAL);

      // 4. Large curved Quonset hangar / greenhouse vault (west flank) w/ solar skylight strips
      const hX = -0.54;
      const hZ0 = -0.20;
      const hZ1 = 0.26;
      const hY0 = 0.04;
      const hRx = 0.165;
      const hRy = 0.265;
      const hSegs = simple ? 6 : 12;
      for (let i = 0; i < hSegs; i++) {
        const a0 = (i / hSegs) * Math.PI;
        const a1 = ((i + 1) / hSegs) * Math.PI;
        const x0 = hX + Math.cos(a0) * hRx;
        const y0 = hY0 + Math.sin(a0) * hRy;
        const x1 = hX + Math.cos(a1) * hRx;
        const y1 = hY0 + Math.sin(a1) * hRy;
        const midA = (a0 + a1) * 0.5;
        const isSolarStrip = midA > 0.38 && midA < 1.18;
        const p00 = [x0, y0, hZ0] as const;
        const p10 = [x1, y1, hZ0] as const;
        const p11 = [x1, y1, hZ1] as const;
        const p01 = [x0, y0, hZ1] as const;
        if (isSolarStrip) {
          const zm = (hZ0 + hZ1) * 0.5;
          pushQuad(verts, inds, [x0, y0, hZ0 + 0.05], [x1, y1, hZ0 + 0.05], [x1, y1, zm - 0.025], [x0, y0, zm - 0.025], MAT_SOLAR_PANEL);
          pushQuad(verts, inds, [x0, y0, zm + 0.025], [x1, y1, zm + 0.025], [x1, y1, hZ1 - 0.05], [x0, y0, hZ1 - 0.05], MAT_SOLAR_PANEL);
          pushQuad(verts, inds, [x0, y0, hZ0], [x1, y1, hZ0], [x1, y1, hZ0 + 0.05], [x0, y0, hZ0 + 0.05], MAT_METAL);
          pushQuad(verts, inds, [x0, y0, zm - 0.025], [x1, y1, zm - 0.025], [x1, y1, zm + 0.025], [x0, y0, zm + 0.025], MAT_METAL);
          pushQuad(verts, inds, [x0, y0, hZ1 - 0.05], [x1, y1, hZ1 - 0.05], [x1, y1, hZ1], [x0, y0, hZ1], MAT_METAL);
        } else {
          pushQuad(verts, inds, p00, p10, p11, p01, MAT_METAL);
        }
        // Close front (+Z) & rear (-Z) vertical gable end walls with outward normals
        pushQuad(verts, inds, [hX, hY0, hZ1], [x0, y0, hZ1], [x1, y1, hZ1], [hX, hY0, hZ1], MAT_METAL);
        pushQuad(verts, inds, [hX, hY0, hZ0], [x1, y1, hZ0], [x0, y0, hZ0], [hX, hY0, hZ0], MAT_METAL);
      }
      // Front hangar recessed dark bay door
      pushBox(verts, inds, hX, hZ1 + 0.008, hY0, hY0 + 0.145, 0.088, 0.012, MAT_FACADE, MAT_CONCRETE);
      // External structural concrete rib arches spanning the hangar vault
      const ribZs = simple ? [-0.16, 0.22] : [-0.17, 0.03, 0.23];
      for (const rz of ribZs) {
        for (let i = 0; i < hSegs; i++) {
          const a0 = (i / hSegs) * Math.PI;
          const a1 = ((i + 1) / hSegs) * Math.PI;
          pushStrut(
            verts,
            inds,
            [hX + Math.cos(a0) * (hRx + 0.012), hY0 + Math.sin(a0) * (hRy + 0.012), rz],
            [hX + Math.cos(a1) * (hRx + 0.012), hY0 + Math.sin(a1) * (hRy + 0.012), rz],
            0.013,
            MAT_CONCRETE
          );
        }
      }
      // Pressurized connector corridor linking hangar to central rotunda + rear auxiliary module
      pushBox(verts, inds, -0.34, 0.03, 0.04, 0.19, 0.10, 0.068, MAT_METAL, MAT_METAL);
      pushPrism(verts, inds, -0.56, -0.34, 0.04, 0.21, 0.095, 0.090, simple ? 6 : 10, 0, MAT_METAL, MAT_CONCRETE, true);

      // 5. Front airlock entry vestibule (south) + protruding cylindrical docking collar w/ accent trim
      pushBox(verts, inds, 0.02, 0.43, 0.04, 0.215, 0.13, 0.155, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.02, 0.43, 0.215, 0.235, 0.095, 0.135, MAT_CONCRETE, MAT_SOLAR_PANEL);
      // Horizontal cylindrical airlock hatch tunnel pointing +Z
      const alX = 0.02;
      const alY = 0.125;
      const alZ0 = 0.56;
      const alZ1 = 0.65;
      const alR = 0.088;
      const alSegs = simple ? 8 : 12;
      for (let i = 0; i < alSegs; i++) {
        const a0 = (i / alSegs) * Math.PI * 2;
        const a1 = ((i + 1) / alSegs) * Math.PI * 2;
        const c0 = Math.cos(a0), s0 = Math.sin(a0);
        const c1 = Math.cos(a1), s1 = Math.sin(a1);
        const q00 = [alX + c0 * alR, alY + s0 * alR, alZ0] as const;
        const q10 = [alX + c1 * alR, alY + s1 * alR, alZ0] as const;
        const q11 = [alX + c1 * alR, alY + s1 * alR, alZ1] as const;
        const q01 = [alX + c0 * alR, alY + s0 * alR, alZ1] as const;
        pushQuad(verts, inds, q00, q10, q11, q01, MAT_METAL);
        // Crimson aerospace trim collar at outer mouth (z: 0.65..0.675)
        const tR = alR * 1.07;
        pushQuad(
          verts,
          inds,
          [alX + c0 * tR, alY + s0 * tR, alZ1],
          [alX + c1 * tR, alY + s1 * tR, alZ1],
          [alX + c1 * tR, alY + s1 * tR, alZ1 + 0.026],
          [alX + c0 * tR, alY + s0 * tR, alZ1 + 0.026],
          MAT_CROP_WOOD
        );
      }
      pushBox(verts, inds, alX, alZ1 + 0.026, 0.06, 0.19, 0.056, 0.012, MAT_FACADE, MAT_FACADE);
      pushBox(verts, inds, alX, alZ1 + 0.032, 0.195, 0.215, 0.065, 0.010, MAT_BEACON, MAT_BEACON);

      // 6. Radiating habitat/lab wings & pressurized corridors (east & northeast)
      // Corridor east from central rotunda -> Ops Wing
      pushBox(verts, inds, 0.36, 0.12, 0.04, 0.18, 0.14, 0.064, MAT_METAL, MAT_METAL);
      // East Ops Wing + rooftop solar strip + side window bands
      pushBox(verts, inds, 0.56, 0.18, 0.04, 0.24, 0.125, 0.20, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.56, 0.18, 0.24, 0.258, 0.085, 0.165, MAT_CONCRETE, MAT_SOLAR_PANEL);
      pushBox(verts, inds, 0.688, 0.18, 0.13, 0.18, 0.008, 0.14, MAT_FACADE, MAT_FACADE);

      // Mid-East Control Pod
      pushBox(verts, inds, 0.44, -0.06, 0.04, 0.19, 0.092, 0.092, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.44, -0.06, 0.19, 0.205, 0.068, 0.068, MAT_CONCRETE, MAT_SOLAR_PANEL);

      // Northeast Lab Wing + corridor to central rotunda
      pushStrut(verts, inds, [0.22, 0.11, -0.18], [0.34, 0.11, -0.28], 0.062, MAT_METAL);
      pushBox(verts, inds, 0.42, -0.32, 0.04, 0.23, 0.175, 0.115, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.42, -0.32, 0.23, 0.248, 0.135, 0.075, MAT_CONCRETE, MAT_SOLAR_PANEL);

      // Outer Dormitory Annex linked by pressurized corridor tunnel
      pushBox(verts, inds, 0.62, -0.31, 0.04, 0.17, 0.07, 0.056, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.74, -0.30, 0.04, 0.205, 0.098, 0.145, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.74, -0.30, 0.205, 0.22, 0.068, 0.11, MAT_CONCRETE, MAT_CONCRETE);

      // 7. South-East Rover Garage + Cargo Yard
      pushBox(verts, inds, 0.30, 0.52, 0.04, 0.185, 0.115, 0.098, MAT_METAL, MAT_METAL);
      pushBox(verts, inds, 0.30, 0.622, 0.04, 0.155, 0.082, 0.010, MAT_FACADE, MAT_FACADE);
      // Grouped frontier cargo crates
      pushBox(verts, inds, 0.48, 0.50, 0.04, 0.105, 0.036, 0.052, MAT_CROP_WOOD, MAT_CONCRETE);
      pushBox(verts, inds, 0.56, 0.53, 0.04, 0.095, 0.032, 0.042, MAT_CONCRETE, MAT_METAL);
      pushBox(verts, inds, 0.49, 0.61, 0.04, 0.098, 0.044, 0.030, MAT_CROP_WOOD, MAT_METAL);

      // 8. North communications lattice tower + dish + beacon spire & twin cryo utility tanks
      pushLatticeTower(verts, inds, 0.08, -0.58, 0.04, 0.54, 0.065, 0.024, simple ? 2 : 5, MAT_METAL, 0.012);
      pushSpireMast(verts, inds, 0.08, -0.58, 0.54, 0.68, 0.012, MAT_METAL, MAT_BEACON);
      pushBox(verts, inds, 0.11, -0.55, 0.44, 0.50, 0.052, 0.012, MAT_CONCRETE, MAT_CONCRETE);
      // Twin ribbed cryogenic utility tanks
      const tSides = simple ? 8 : 12;
      pushRibbedTank(verts, inds, -0.12, -0.60, 0.04, 0.25, 0.054, tSides, MAT_METAL, MAT_CONCRETE, simple);
      pushRibbedTank(verts, inds, -0.25, -0.60, 0.04, 0.23, 0.050, tSides, MAT_METAL, MAT_CONCRETE, simple);

      // 9. Perimeter floodlight masts (LOD0 only)
      if (!simple) {
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + 0.35;
          const lx = Math.cos(a) * 0.84;
          const lz = Math.sin(a) * 0.84;
          pushBox(verts, inds, lx, lz, 0.04, 0.175, 0.008, 0.008, MAT_METAL, MAT_METAL);
          pushBox(verts, inds, lx, lz, 0.175, 0.195, 0.022, 0.022, MAT_BEACON, MAT_BEACON);
        }
      }
      break;
    }
  }
}
