/**
 * Zook Astro: Early Space Age — Spore-Style 3D Sculptural Hull Block Meshes & Thumbnails
 *
 * Builds crisp, PBR-textured multi-mesh 3D assemblies for all 12 sculptural hull blocks
 * plus bilateral X-mirror twins (`mirrorX: true`) and lazy cached offscreen thumbnails.
 * Zero external assets, zero WebGL-only shaders (100% WebGPU/WGSL safe).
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
      addMesh(g, new THREE.CylinderGeometry(0.32, 0.36, 0.96, 16), mainMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.TorusGeometry(0.34, 0.036, 8, 22), mats.hullDarkMat, [0, 0, 0.34]);
      addMesh(g, new THREE.TorusGeometry(0.36, 0.036, 8, 22), mats.accentMat, [0, 0, -0.34]);
      addMesh(g, new THREE.BoxGeometry(0.14, 0.12, 0.88), mats.hullDarkMat, [0, 0.32, 0]);
      break;
    }
    case 'body_saucer': {
      addMesh(g, new THREE.SphereGeometry(0.56, 24, 16), mainMat, [0, 0, 0], undefined, [1, 0.28, 1]);
      addMesh(g, new THREE.TorusGeometry(0.56, 0.038, 10, 32), mats.accentMat, [0, 0, 0], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.24, 0.28, 0.16, 16), mats.hullDarkMat, [0, 0.14, 0]);
      addMesh(g, new THREE.SphereGeometry(0.14, 12, 10), mats.cyanGlowMat, [0, -0.14, 0], undefined, [1, 0.5, 1]);
      break;
    }
    case 'body_pod': {
      addMesh(g, new THREE.SphereGeometry(0.34, 18, 14), mainMat, [0, 0, 0], undefined, [0.95, 0.95, 1.25]);
      addMesh(g, new THREE.TorusGeometry(0.34, 0.03, 8, 20), mats.hullDarkMat, [0, 0, 0.16]);
      addMesh(g, new THREE.TorusGeometry(0.34, 0.03, 8, 20), mats.hullDarkMat, [0, 0, -0.16]);
      addMesh(g, new THREE.CylinderGeometry(0.14, 0.18, 0.12, 12), mats.trussMat, [0, 0, -0.44], [Math.PI / 2, 0, 0]);
      break;
    }
    case 'body_armored_hull': {
      addMesh(g, new THREE.BoxGeometry(0.68, 0.46, 1.04), mainMat);
      addMesh(g, new THREE.BoxGeometry(0.74, 0.14, 0.88), mats.hullDarkMat, [0, 0.18, 0]);
      addMesh(g, new THREE.BoxGeometry(0.74, 0.12, 0.88), mats.hullDarkMat, [0, -0.18, 0]);
      addMesh(g, new THREE.BoxGeometry(0.08, 0.34, 0.92), mats.accentMat, [0.36, 0, 0]);
      addMesh(g, new THREE.BoxGeometry(0.08, 0.34, 0.92), mats.accentMat, [-0.36, 0, 0]);
      break;
    }
    case 'cockpit_fighter': {
      addMesh(g, new THREE.BoxGeometry(0.36, 0.16, 0.68), mats.hullDarkMat, [0, -0.08, 0]);
      addMesh(g, new THREE.SphereGeometry(0.22, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), mainMat, [0, -0.02, 0.02], undefined, [0.88, 0.9, 1.65]);
      addMesh(g, new THREE.TorusGeometry(0.21, 0.02, 8, 20), mats.hullDarkMat, [0, 0, 0], [Math.PI / 2, 0, 0], [0.88, 1.6, 1]);
      addMesh(g, new THREE.BoxGeometry(0.14, 0.05, 0.12), mats.cyanGlowMat, [0, 0.03, 0.14]);
      break;
    }
    case 'cockpit_bridge': {
      addMesh(g, new THREE.BoxGeometry(0.56, 0.24, 0.52), mainMat, [0, -0.06, 0]);
      addMesh(g, new THREE.BoxGeometry(0.46, 0.2, 0.4), mats.hullDarkMat, [0, 0.14, -0.04]);
      addMesh(g, new THREE.BoxGeometry(0.42, 0.08, 0.06), mats.amberGlowMat, [0, 0.16, 0.16]);
      addMesh(g, new THREE.CylinderGeometry(0.02, 0.032, 0.36, 8), mats.trussMat, [0.14, 0.4, -0.1]);
      addMesh(g, new THREE.SphereGeometry(0.04, 8, 8), mats.cyanGlowMat, [0.14, 0.58, -0.1]);
      break;
    }
    case 'cockpit_cupola': {
      addMesh(g, new THREE.CylinderGeometry(0.32, 0.36, 0.14, 16), mats.hullDarkMat, [0, -0.08, 0]);
      addMesh(g, new THREE.SphereGeometry(0.3, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.54), mainMat, [0, -0.02, 0]);
      addMesh(g, new THREE.TorusGeometry(0.31, 0.026, 8, 24), mats.accentMat, [0, -0.02, 0], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.BoxGeometry(0.6, 0.04, 0.04), mats.hullDarkMat, [0, 0.12, 0]);
      break;
    }
    case 'wing_swept': {
      // Swept thin delta wing airfoil anchored near x = 0 extending outward along +X
      addMesh(g, new THREE.BoxGeometry(0.92, 0.06, 0.58), mainMat, [0.36, 0, 0], [0, -0.26, 0]);
      addMesh(g, new THREE.BoxGeometry(0.94, 0.075, 0.12), mats.hullDarkMat, [0.36, 0, 0.25], [0, -0.26, 0]);
      addMesh(g, new THREE.BoxGeometry(0.06, 0.28, 0.42), mats.accentMat, [0.8, 0.1, -0.16]);
      break;
    }
    case 'wing_tail_fin': {
      addMesh(g, new THREE.BoxGeometry(0.065, 0.72, 0.48), mainMat, [0, 0.26, 0], [0.22, 0, 0]);
      addMesh(g, new THREE.BoxGeometry(0.08, 0.72, 0.1), mats.hullDarkMat, [0, 0.28, 0.2], [0.22, 0, 0]);
      addMesh(g, new THREE.BoxGeometry(0.085, 0.22, 0.52), mats.accentMat, [0, 0.62, -0.14], [0.22, 0, 0]);
      break;
    }
    case 'wing_nacelle': {
      addMesh(g, new THREE.BoxGeometry(0.42, 0.08, 0.18), mats.trussMat, [-0.18, 0, 0]);
      addMesh(g, new THREE.CylinderGeometry(0.18, 0.2, 1.05, 16), mainMat, [0.06, 0, 0], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.18, 14, 10), mats.hullDarkMat, [0.06, 0, 0.52]);
      addMesh(g, new THREE.TorusGeometry(0.19, 0.032, 8, 22), mats.cyanGlowMat, [0.06, 0, -0.5]);
      addMesh(g, new THREE.TorusGeometry(0.195, 0.025, 8, 22), mats.accentMat, [0.06, 0, 0.15]);
      break;
    }
    case 'nose_cone': {
      addMesh(g, new THREE.ConeGeometry(0.32, 0.78, 16), mainMat, [0, 0, 0.12], [Math.PI / 2, 0, 0]);
      addMesh(g, new THREE.SphereGeometry(0.09, 12, 10), mats.hullDarkMat, [0, 0, 0.48]);
      addMesh(g, new THREE.TorusGeometry(0.32, 0.034, 8, 22), mats.accentMat, [0, 0, -0.26]);
      break;
    }
    case 'trim_scoop': {
      addMesh(g, new THREE.BoxGeometry(0.42, 0.28, 0.56), mainMat);
      addMesh(g, new THREE.BoxGeometry(0.34, 0.18, 0.12), mats.hullDarkMat, [0, 0, 0.28]);
      addMesh(g, new THREE.BoxGeometry(0.3, 0.04, 0.14), mats.cyanGlowMat, [0, 0.04, 0.28]);
      addMesh(g, new THREE.BoxGeometry(0.3, 0.04, 0.14), mats.cyanGlowMat, [0, -0.04, 0.28]);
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
    scene.add(new THREE.AmbientLight(0xdbeafe, 0.85));
    const key = new THREE.DirectionalLight(0xf8fafc, 1.9);
    key.position.set(3.2, 4.0, 3.8);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x38bdf8, 0.9);
    rim.position.set(-3.0, -1.5, -2.5);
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
