/**
 * Zook Astro: Early Space Age — Spore-Style 3D Sculptural Hull Block Meshes & Thumbnails
 *
 * Builds sleek, game-native aerospace multi-mesh 3D assemblies for all 12 sculptural
 * hull blocks using tapered `LatheGeometry` fuselages/nacelles/ogives and beveled
 * `ExtrudeGeometry` swept wings/stabilizers/chine hulls, plus bilateral X-mirror twins
 * (`mirrorX: true`) and lazy cached offscreen thumbnails.
 * Zero external assets, zero custom GLSL shaders (100% WebGPU/WGSL safe).
 */

import * as THREE from 'three';
import { SPORE_HULL_BLOCK_DEFS } from '../../sim/sporeHullBlocks';
import type {
  CraftHullBlock,
  ShipClassId,
  SporeBlockColorSlot,
  SporeHullBlockKind,
} from '../../sim/types';
import { createDrydockMaterials, type DrydockMaterials } from './drydockMaterials';
import { disposeGroupGeometries } from './drydockPartMeshes';

function addMesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  pos?: [number, number, number],
  rot?: [number, number, number],
  scale?: [number, number, number]
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) m.scale.set(scale[0], scale[1], scale[2]);
  parent.add(m);
  return m;
}

/** Revolving profile `(r, y)` monotonically from aft `-y` to fore `+y`, mapped to Z via rotX = +PI/2. */
function makeLatheZ(pts: ReadonlyArray<[number, number]>, segments = 24): THREE.LatheGeometry {
  const geo = new THREE.LatheGeometry(
    pts.map(([r, y]) => new THREE.Vector2(Math.max(0.002, r), y)),
    segments
  );
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

/** Centered beveled `ExtrudeGeometry` helper from a counter-clockwise 2D `THREE.Shape`. */
function makeBevelExtrude(
  shape: THREE.Shape,
  depth: number,
  bevelThickness = 0.018,
  bevelSize = 0.018,
  bevelSegments = 2
): THREE.ExtrudeGeometry {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
  });
  geo.translate(0, 0, -depth / 2);
  geo.computeVertexNormals();
  return geo;
}

export function resolveBlockMaterial(
  slot: SporeBlockColorSlot | undefined,
  mats: DrydockMaterials
): THREE.Material {
  switch (slot) {
    case 'dark':
      return mats.hullDarkMat;
    case 'accent':
      return mats.accentMat;
    case 'gold':
      return mats.goldFoilMat;
    case 'glass':
      return mats.biodomeMat;
    case 'primary':
    default:
      return mats.hullMat;
  }
}

export function buildSporeHullBlockGroup(
  kind: SporeHullBlockKind,
  mats: DrydockMaterials,
  colorSlot?: SporeBlockColorSlot
): THREE.Group {
  const g = new THREE.Group();
  const mainMat = resolveBlockMaterial(colorSlot, mats);

  switch (kind) {
    case 'body_fuselage': {
      // Smooth tapered aerospace fuselage barrel with chamfered fore & aft bulkheads
      const bodyGeo = makeLatheZ([
        [0.01, -0.54],
        [0.24, -0.54],
        [0.33, -0.44],
        [0.37, -0.22],
        [0.36, 0.24],
        [0.31, 0.44],
        [0.23, 0.54],
        [0.01, 0.54],
      ], 28);
      addMesh(g, bodyGeo, mainMat);

      // Subtle gunmetal structural clamp rings
      addMesh(g, new THREE.TorusGeometry(0.352, 0.024, 10, 28), mats.hullDarkMat, [0, 0, 0.28]);
      addMesh(g, new THREE.TorusGeometry(0.362, 0.024, 10, 28), mats.hullDarkMat, [0, 0, -0.28]);
      // Sleek painted metallic accent stripe ring
      addMesh(g, new THREE.TorusGeometry(0.368, 0.018, 10, 28), mats.accentMat, [0, 0, 0.04]);

      // Tapered dorsal spine fairing
      const spineShape = new THREE.Shape();
      spineShape.moveTo(-0.4, 0);
      spineShape.lineTo(0.4, 0);
      spineShape.lineTo(0.28, 0.09);
      spineShape.lineTo(-0.32, 0.11);
      spineShape.closePath();
      const spineGeo = makeBevelExtrude(spineShape, 0.12, 0.014, 0.014, 2);
      spineGeo.rotateY(Math.PI / 2);
      addMesh(g, spineGeo, mats.hullDarkMat, [0, 0.31, -0.02]);

      // Subtle keel strake
      addMesh(g, new THREE.BoxGeometry(0.08, 0.055, 0.72), mats.hullDarkMat, [0, -0.34, 0]);
      break;
    }

    case 'body_saucer': {
      // Sculpted starship saucer disc with beveled rim & ventral deflector
      const saucerGeo = new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.005, -0.15),
          new THREE.Vector2(0.18, -0.145),
          new THREE.Vector2(0.34, -0.09),
          new THREE.Vector2(0.55, -0.022),
          new THREE.Vector2(0.58, 0.0),
          new THREE.Vector2(0.55, 0.028),
          new THREE.Vector2(0.38, 0.095),
          new THREE.Vector2(0.22, 0.135),
          new THREE.Vector2(0.005, 0.14),
        ],
        36
      );
      saucerGeo.computeVertexNormals();
      addMesh(g, saucerGeo, mainMat);

      // Flush metallic rim accent band + impulse micro-vents
      addMesh(g, new THREE.TorusGeometry(0.575, 0.018, 10, 40), mats.accentMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        addMesh(
          g,
          new THREE.BoxGeometry(0.09, 0.022, 0.03),
          mats.cyanGlowMat,
          [Math.cos(a) * 0.545, 0, Math.sin(a) * 0.545],
          [0, -a + Math.PI / 2, 0]
        );
      }

      // Dorsal sensor cap & ventral glowing deflector
      addMesh(g, new THREE.CylinderGeometry(0.17, 0.24, 0.08, 20), mats.hullDarkMat, [0, 0.13, 0]);
      addMesh(g, new THREE.SphereGeometry(0.11, 16, 12), mats.cyanGlowMat, [0, -0.125, 0], undefined, [1, 0.42, 1]);
      break;
    }

    case 'body_pod': {
      // Streamlined pressurized capsule pod with chamfered collar ribs
      const podGeo = makeLatheZ([
        [0.01, -0.46],
        [0.18, -0.45],
        [0.29, -0.34],
        [0.33, -0.16],
        [0.33, 0.16],
        [0.28, 0.34],
        [0.16, 0.45],
        [0.01, 0.46],
      ], 24);
      addMesh(g, podGeo, mainMat);
      addMesh(g, new THREE.TorusGeometry(0.332, 0.02, 8, 24), mats.hullDarkMat, [0, 0, 0.16]);
      addMesh(g, new THREE.TorusGeometry(0.332, 0.02, 8, 24), mats.hullDarkMat, [0, 0, -0.16]);
      addMesh(g, new THREE.TorusGeometry(0.17, 0.026, 8, 18), mats.trussMat, [0, 0, -0.44]);
      addMesh(g, new THREE.CylinderGeometry(0.11, 0.13, 0.05, 16), mats.accentMat, [0, 0, 0.44], [Math.PI / 2, 0, 0]);
      break;
    }

    case 'body_armored_hull': {
      // Chamfered beveled octagonal chine warship hull core
      const chine = new THREE.Shape();
      chine.moveTo(-0.24, -0.22);
      chine.lineTo(0.24, -0.22);
      chine.lineTo(0.38, -0.09);
      chine.lineTo(0.38, 0.09);
      chine.lineTo(0.24, 0.22);
      chine.lineTo(-0.24, 0.22);
      chine.lineTo(-0.38, 0.09);
      chine.lineTo(-0.38, -0.09);
      chine.closePath();
      addMesh(g, makeBevelExtrude(chine, 0.96, 0.055, 0.032, 2), mainMat);

      // Sloped gunmetal glacis armor plates top & bottom
      addMesh(g, new THREE.BoxGeometry(0.42, 0.055, 0.78), mats.hullDarkMat, [0, 0.225, 0]);
      addMesh(g, new THREE.BoxGeometry(0.42, 0.05, 0.78), mats.hullDarkMat, [0, -0.225, 0]);

      // Recessed lateral accent armor strips
      addMesh(g, new THREE.BoxGeometry(0.032, 0.075, 0.84), mats.accentMat, [0.39, 0.0, 0]);
      addMesh(g, new THREE.BoxGeometry(0.032, 0.075, 0.84), mats.accentMat, [-0.39, 0.0, 0]);
      break;
    }

    case 'cockpit_fighter': {
      // Sculpted aerodynamic teardrop fuselage housing + sapphire glass canopy
      const baseShape = new THREE.Shape();
      baseShape.moveTo(-0.2, 0);
      baseShape.lineTo(0.2, 0);
      baseShape.lineTo(0.16, 0.09);
      baseShape.lineTo(-0.16, 0.09);
      baseShape.closePath();
      addMesh(g, makeBevelExtrude(baseShape, 0.7, 0.025, 0.02, 2), mats.hullDarkMat, [0, -0.06, 0]);

      // Glossy swept teardrop canopy dome
      addMesh(
        g,
        new THREE.SphereGeometry(0.21, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
        mainMat,
        [0, -0.005, 0.01],
        undefined,
        [0.84, 0.84, 1.72]
      );
      // Canopy sill frame + cross-arch bow
      addMesh(g, new THREE.TorusGeometry(0.185, 0.016, 8, 24), mats.hullDarkMat, [0, 0.005, 0.01], [Math.PI / 2, 0, 0], [0.95, 1.9, 1]);
      addMesh(g, new THREE.TorusGeometry(0.175, 0.013, 8, 16, Math.PI), mats.hullDarkMat, [0, 0.01, 0.14], [0.22, 0, 0], [0.95, 0.96, 1]);

      // Warm subtle cockpit HUD glow inside glass
      addMesh(g, new THREE.BoxGeometry(0.12, 0.04, 0.1), mats.amberGlowMat, [0, 0.028, 0.12]);
      // Fine forward pitot probes
      addMesh(g, new THREE.CylinderGeometry(0.008, 0.012, 0.16, 6), mats.trussMat, [0.14, -0.03, 0.42], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.008, 0.012, 0.16, 6), mats.trussMat, [-0.14, -0.03, 0.42], [Math.PI / 2, 0, 0]);
      break;
    }

    case 'cockpit_bridge': {
      // Stepped beveled warship bridge superstructure with panoramic glowing slit windows
      const deckShape = new THREE.Shape();
      deckShape.moveTo(-0.28, -0.09);
      deckShape.lineTo(0.28, -0.09);
      deckShape.lineTo(0.22, 0.11);
      deckShape.lineTo(-0.22, 0.11);
      deckShape.closePath();
      addMesh(g, makeBevelExtrude(deckShape, 0.48, 0.028, 0.024, 2), mainMat, [0, -0.04, 0]);

      const towerShape = new THREE.Shape();
      towerShape.moveTo(-0.21, -0.06);
      towerShape.lineTo(0.21, -0.06);
      towerShape.lineTo(0.16, 0.09);
      towerShape.lineTo(-0.16, 0.09);
      towerShape.closePath();
      addMesh(g, makeBevelExtrude(towerShape, 0.34, 0.022, 0.018, 2), mats.hullDarkMat, [0, 0.12, -0.05]);

      // Recessed glowing panoramic bridge slit
      addMesh(g, new THREE.BoxGeometry(0.32, 0.036, 0.028), mats.amberGlowMat, [0, 0.13, 0.14]);
      addMesh(g, new THREE.BoxGeometry(0.026, 0.036, 0.14), mats.amberGlowMat, [0.185, 0.13, 0.05]);
      addMesh(g, new THREE.BoxGeometry(0.026, 0.036, 0.14), mats.amberGlowMat, [-0.185, 0.13, 0.05]);

      // Twin fine comms aerials
      addMesh(g, new THREE.CylinderGeometry(0.008, 0.015, 0.34, 6), mats.trussMat, [0.1, 0.35, -0.1]);
      addMesh(g, new THREE.CylinderGeometry(0.006, 0.01, 0.24, 6), mats.trussMat, [-0.09, 0.3, -0.12]);
      addMesh(g, new THREE.SphereGeometry(0.02, 8, 8), mats.cyanGlowMat, [0.1, 0.52, -0.1]);
      break;
    }

    case 'cockpit_cupola': {
      // Chamfered observation collar + glossy sapphire dome + fine structural ribs
      const collarGeo = new THREE.LatheGeometry(
        [
          new THREE.Vector2(0.24, -0.12),
          new THREE.Vector2(0.36, -0.1),
          new THREE.Vector2(0.36, -0.02),
          new THREE.Vector2(0.31, 0.02),
          new THREE.Vector2(0.24, 0.02),
        ],
        28
      );
      collarGeo.computeVertexNormals();
      addMesh(g, collarGeo, mats.hullDarkMat);
      addMesh(g, new THREE.SphereGeometry(0.29, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.54), mainMat, [0, -0.01, 0]);
      addMesh(g, new THREE.TorusGeometry(0.305, 0.02, 8, 28), mats.accentMat, [0, -0.01, 0], [Math.PI / 2, 0, 0]);
      // Fine cross-ribs over glass dome
      addMesh(g, new THREE.TorusGeometry(0.292, 0.011, 6, 20, Math.PI), mats.hullDarkMat, [0, -0.01, 0]);
      addMesh(g, new THREE.TorusGeometry(0.292, 0.011, 6, 20, Math.PI), mats.hullDarkMat, [0, -0.01, 0], [0, Math.PI / 2, 0]);
      // Warm interior cabin glow ring
      addMesh(g, new THREE.TorusGeometry(0.18, 0.014, 8, 20), mats.amberGlowMat, [0, 0.02, 0], [Math.PI / 2, 0, 0]);
      break;
    }

    case 'wing_swept': {
      // True swept tapered beveled delta airfoil wing anchored at x = 0 extending outward along +X
      const wingShape = new THREE.Shape();
      wingShape.moveTo(0.0, 0.34);    // root leading edge
      wingShape.lineTo(0.86, -0.04);  // tip leading edge (swept back)
      wingShape.lineTo(0.86, -0.28);  // tip trailing edge
      wingShape.lineTo(0.0, -0.26);   // root trailing edge
      wingShape.closePath();

      const wingGeo = makeBevelExtrude(wingShape, 0.036, 0.014, 0.014, 2);
      wingGeo.rotateX(Math.PI / 2); // shape XY -> world XZ (X outward, -Z aft)
      addMesh(g, wingGeo, mainMat);

      // Dark thermal-composite leading edge strip
      const leadLen = Math.hypot(0.86, 0.38);
      const leadAngle = Math.atan2(0.38, 0.86);
      addMesh(
        g,
        new THREE.BoxGeometry(leadLen, 0.044, 0.055),
        mats.hullDarkMat,
        [0.43, 0, 0.15],
        [0, leadAngle, 0]
      );

      // Swept upturned beveled winglet + glowing tip nav beacon
      const wlShape = new THREE.Shape();
      wlShape.moveTo(-0.14, -0.02);
      wlShape.lineTo(0.14, -0.02);
      wlShape.lineTo(0.02, 0.24);
      wlShape.lineTo(-0.22, 0.24);
      wlShape.closePath();
      const wlGeo = makeBevelExtrude(wlShape, 0.024, 0.01, 0.01, 2);
      wlGeo.rotateY(-Math.PI / 2);
      addMesh(g, wlGeo, mats.accentMat, [0.855, 0.01, -0.16], [0, 0, -0.16]);
      addMesh(g, new THREE.SphereGeometry(0.022, 8, 8), mats.cyanGlowMat, [0.89, 0.25, -0.22]);
      break;
    }

    case 'wing_tail_fin': {
      // Swept tapered beveled aerospace vertical stabilizer (replaces boxy L-shape!)
      const finShape = new THREE.Shape();
      finShape.moveTo(-0.34, 0);      // root trailing edge
      finShape.lineTo(0.32, 0);       // root leading edge
      finShape.lineTo(-0.06, 0.72);   // tip leading edge (clean swept rake)
      finShape.lineTo(-0.28, 0.72);   // tip trailing edge
      finShape.closePath();

      const finGeo = makeBevelExtrude(finShape, 0.036, 0.016, 0.014, 2);
      finGeo.rotateY(Math.PI / 2); // +X of shape -> -Z or +Z; let's check: rotateY(+PI/2) maps +X -> -Z, so rotateY(-PI/2) maps +X -> +Z
      finGeo.rotateY(Math.PI);
      addMesh(g, finGeo, mainMat);

      // Dark thermal leading edge along front sweep
      const edgeLen = Math.hypot(0.38, 0.72);
      const sweepAng = Math.atan2(0.38, 0.72);
      addMesh(
        g,
        new THREE.BoxGeometry(0.048, edgeLen, 0.055),
        mats.hullDarkMat,
        [0, 0.36, 0.13],
        [-sweepAng, 0, 0]
      );

      // Accent dorsal stripe near tip + strobe beacon pip
      addMesh(g, new THREE.BoxGeometry(0.068, 0.085, 0.24), mats.accentMat, [0, 0.62, -0.16]);
      addMesh(g, new THREE.SphereGeometry(0.022, 8, 8), mats.amberGlowMat, [0, 0.73, -0.24]);
      break;
    }

    case 'wing_nacelle': {
      // Swept airfoil pylon strut + smooth tapered nacelle fuselage + intake cowl + plasma louvers
      const pylonShape = new THREE.Shape();
      pylonShape.moveTo(-0.22, -0.02);
      pylonShape.lineTo(0.18, -0.02);
      pylonShape.lineTo(0.12, 0.26);
      pylonShape.lineTo(-0.18, 0.26);
      pylonShape.closePath();
      const pylonGeo = makeBevelExtrude(pylonShape, 0.032, 0.01, 0.01, 1);
      pylonGeo.rotateZ(-Math.PI / 2);
      pylonGeo.rotateY(Math.PI / 2);
      addMesh(g, pylonGeo, mats.trussMat, [-0.26, 0, 0]);

      const nacGeo = makeLatheZ([
        [0.01, -0.58],
        [0.14, -0.56],
        [0.19, -0.42],
        [0.21, -0.08],
        [0.2, 0.32],
        [0.15, 0.52],
        [0.01, 0.56],
      ], 22);
      addMesh(g, nacGeo, mainMat, [0.06, 0, 0]);

      // Dark recessed forward intake cowl
      addMesh(g, new THREE.CylinderGeometry(0.14, 0.165, 0.16, 18), mats.hullDarkMat, [0.06, 0, 0.48], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.11, 14, 10), mats.cyanGlowMat, [0.06, 0, 0.53], undefined, [1, 1, 0.45]);

      // Recessed lateral plasma louver strips
      addMesh(g, new THREE.BoxGeometry(0.026, 0.045, 0.56), mats.cyanGlowMat, [0.258, 0.02, -0.08]);
      addMesh(g, new THREE.BoxGeometry(0.026, 0.045, 0.56), mats.cyanGlowMat, [-0.138, 0.02, -0.08]);

      // Aft thruster ring & metallic band
      addMesh(g, new THREE.TorusGeometry(0.155, 0.026, 8, 22), mats.cyanGlowMat, [0.06, 0, -0.56]);
      addMesh(g, new THREE.TorusGeometry(0.212, 0.018, 8, 22), mats.accentMat, [0.06, 0, 0.12]);
      break;
    }

    case 'nose_cone': {
      // Smooth ogive aerodynamic nose cone with dark reinforced tip & optic slit
      const ogiveGeo = makeLatheZ([
        [0.01, -0.34],
        [0.33, -0.34],
        [0.325, -0.22],
        [0.295, -0.06],
        [0.235, 0.12],
        [0.145, 0.28],
        [0.055, 0.4],
        [0.008, 0.44],
      ], 28);
      addMesh(g, ogiveGeo, mainMat);

      // Dark ablative nose cap
      const tipGeo = makeLatheZ([
        [0.14, 0.28],
        [0.056, 0.402],
        [0.008, 0.445],
      ], 22);
      addMesh(g, tipGeo, mats.hullDarkMat);

      // Flush mounting collar + forward optic sensor slit
      addMesh(g, new THREE.TorusGeometry(0.328, 0.024, 8, 28), mats.accentMat, [0, 0, -0.32]);
      addMesh(g, new THREE.BoxGeometry(0.12, 0.026, 0.03), mats.cyanGlowMat, [0, 0.18, 0.18]);
      break;
    }

    case 'trim_scoop': {
      // Beveled aerodynamic intake/radiator fairing pod with dark grille & glowing vents
      const scoopShape = new THREE.Shape();
      scoopShape.moveTo(-0.2, -0.11);
      scoopShape.lineTo(0.2, -0.11);
      scoopShape.lineTo(0.15, 0.12);
      scoopShape.lineTo(-0.15, 0.12);
      scoopShape.closePath();
      addMesh(g, makeBevelExtrude(scoopShape, 0.56, 0.028, 0.022, 2), mainMat);

      // Recessed dark intake face + glowing heat-exchanger louvers
      addMesh(g, new THREE.BoxGeometry(0.3, 0.15, 0.05), mats.hullDarkMat, [0, 0.0, 0.295]);
      addMesh(g, new THREE.BoxGeometry(0.24, 0.022, 0.06), mats.cyanGlowMat, [0, 0.036, 0.3]);
      addMesh(g, new THREE.BoxGeometry(0.24, 0.022, 0.06), mats.cyanGlowMat, [0, -0.028, 0.3]);
      addMesh(g, new THREE.BoxGeometry(0.28, 0.03, 0.36), mats.hullDarkMat, [0, 0.125, -0.04]);
      break;
    }
  }

  return g;
}

/**
 * Builds an entire Spore-sculpted ship hull assembly with exact bilateral X-mirror twins.
 * Preserves iconic `ftl_vessel` warp rings (`spinRingA` / `spinRingB`) and `lander` legs.
 */
export function buildSporeHullAssemblyGroup(
  blocks: readonly CraftHullBlock[],
  mats: DrydockMaterials,
  hullId?: ShipClassId
): THREE.Group {
  const root = new THREE.Group();

  for (const blk of blocks) {
    const primary = buildSporeHullBlockGroup(blk.kind, mats, blk.colorSlot);
    primary.position.set(blk.position[0], blk.position[1], blk.position[2]);
    primary.rotation.set(blk.rotation[0], blk.rotation[1], blk.rotation[2]);
    primary.scale.set(blk.scale[0], blk.scale[1], blk.scale[2]);
    primary.name = `spore-blk-${blk.id}`;
    root.add(primary);

    if (blk.mirrorX && Math.abs(blk.position[0]) > 0.04) {
      const twin = buildSporeHullBlockGroup(blk.kind, mats, blk.colorSlot);
      twin.position.set(-blk.position[0], blk.position[1], blk.position[2]);
      twin.rotation.set(blk.rotation[0], -blk.rotation[1], -blk.rotation[2]);
      twin.scale.set(-blk.scale[0], blk.scale[1], blk.scale[2]);
      twin.name = `spore-blk-mirror-${blk.id}`;
      root.add(twin);
    }
  }

  // Keep class-signature fixtures (landing struts / coaxial Alcubierre warp rings)
  if (hullId === 'lander') {
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      addMesh(root, new THREE.CylinderGeometry(0.03, 0.036, 0.68, 6), mats.trussMat, [Math.cos(a) * 0.56, -0.34, Math.sin(a) * 0.56], [Math.sin(a) * 0.42, 0, -Math.cos(a) * 0.42]);
      addMesh(root, new THREE.CylinderGeometry(0.1, 0.12, 0.04, 10), mats.hullMat, [Math.cos(a) * 0.72, -0.64, Math.sin(a) * 0.72]);
    }
  } else if (hullId === 'ftl_vessel') {
    for (const z of [0.42, -0.62]) {
      const ring = new THREE.Group();
      ring.position.set(0, 0, z);
      ring.name = z > 0 ? 'spinRingA' : 'spinRingB';
      addMesh(ring, new THREE.TorusGeometry(1.06, 0.11, 14, 48), mats.hullDarkMat);
      addMesh(ring, new THREE.TorusGeometry(0.95, 0.042, 10, 48), mats.cyanGlowMat);
      root.add(ring);
    }
  }

  return root;
}

let cachedSporeThumbs: Record<string, string> | null = null;

export function getCachedSporeBlockThumbnails(): Record<string, string> {
  if (cachedSporeThumbs) return cachedSporeThumbs;
  const out: Record<string, string> = {};
  if (typeof document === 'undefined') {
    cachedSporeThumbs = out;
    return out;
  }

  let renderer: THREE.WebGLRenderer | null = null;
  const mats = createDrydockMaterials('#38bdf8', '#d4dde8', { finish: 'brushed_titanium' });
  try {
    const size = 128;
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'low-power',
    });
    renderer.setSize(size, size, false);
    renderer.setClearColor(0x0b1424, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x16304f, 0.95));
    const key = new THREE.DirectionalLight(0xfff4e0, 2.2);
    key.position.set(3.4, 4.2, 4.0);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x38bdf8, 1.15);
    rim.position.set(-3.2, -1.2, -2.6);
    scene.add(rim);

    for (const def of SPORE_HULL_BLOCK_DEFS) {
      const grp = buildSporeHullBlockGroup(def.kind, mats, def.defaultColorSlot);
      scene.add(grp);
      const box = new THREE.Box3().setFromObject(grp);
      const center = new THREE.Vector3();
      const dim = new THREE.Vector3();
      box.getCenter(center);
      box.getSize(dim);
      grp.position.sub(center);
      const dist = Math.max(0.45, dim.x, dim.y, dim.z) * 2.15;
      camera.position.set(dist * 0.78, dist * 0.48, dist * 0.88);
      camera.lookAt(0, 0, 0);
      renderer.render(scene, camera);
      out[def.kind] = renderer.domElement.toDataURL('image/png');
      scene.remove(grp);
      disposeGroupGeometries(grp);
    }
  } catch {
    // Headless fallback
  } finally {
    mats.disposeAll();
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
    }
  }

  cachedSporeThumbs = out;
  return out;
}
