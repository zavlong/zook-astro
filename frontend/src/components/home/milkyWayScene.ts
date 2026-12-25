/**
 * Home hero: 75,000-star pinpoint Milky Way rendered via WebGPU (`createWebGPURenderer` +
 * `createInstancedStarfield` + delicate additive nebulae). Pure imperative mount -> synchronous
 * disposer that safely cancels if unmounted before async renderer init resolves.
 */
import * as THREE from 'three';
import {
  createInstancedStarfield,
  createWebGPURenderer,
  type InstancedStarfieldResult,
  type ManagedWebGPURenderer,
} from '../../core/rendering/webgpu';
import { createStarTexture, createNebulaCloudTexture } from './spaceTextures';

interface NebulaCloud {
  mesh: THREE.Mesh;
  baseRotSpeed: number;
  orbitSpeed: number;
  orbitRadius: number;
  orbitAngle: number;
}

const CLOUD_DEFS = [
  { key: 'gold', scale: 145, dist: 22, color: 0xffd28a, opacity: 0.068 },
  { key: 'violet', scale: 160, dist: 48, color: 0xc084fc, opacity: 0.048 },
  { key: 'gold', scale: 135, dist: 68, color: 0xf59e0b, opacity: 0.045 },
  { key: 'magenta', scale: 175, dist: 112, color: 0xf43f5e, opacity: 0.052 },
  { key: 'magenta', scale: 165, dist: 152, color: 0xe11d48, opacity: 0.046 },
  { key: 'violet', scale: 185, dist: 192, color: 0x9333ea, opacity: 0.042 },
  { key: 'magenta', scale: 170, dist: 238, color: 0xfb7185, opacity: 0.036 },
  { key: 'cyan', scale: 180, dist: 118, color: 0x38bdf8, opacity: 0.056 },
  { key: 'cyan', scale: 165, dist: 172, color: 0x06b6d4, opacity: 0.048 },
  { key: 'cyan', scale: 190, dist: 222, color: 0x0284c7, opacity: 0.044 },
  { key: 'violet', scale: 180, dist: 258, color: 0x7c3aed, opacity: 0.035 },
  { key: 'cyan', scale: 185, dist: 86, color: 0x22d3ee, opacity: 0.045 },
  { key: 'magenta', scale: 170, dist: 142, color: 0xf43f5e, opacity: 0.038 },
  { key: 'gold', scale: 150, dist: 122, color: 0xfbbf24, opacity: 0.042 },
  { key: 'violet', scale: 170, dist: 202, color: 0xa855f7, opacity: 0.032 },
] as const;

const DENSE_CLUSTERS = [
  { x: 18, z: 12, r: 14, col: 0xffedd5 },
  { x: -18, z: -14, r: 12, col: 0xfef08a },
  { x: 28, z: -22, r: 15, col: 0xfcd34d },
  { x: -25, z: 20, r: 14, col: 0xffedd5 },
  { x: 78, z: 58, r: 18, col: 0x38bdf8 },
  { x: -82, z: -62, r: 17, col: 0x60a5fa },
  { x: 128, z: -88, r: 20, col: 0x38bdf8 },
  { x: -122, z: 102, r: 19, col: 0x93c5fd },
  { x: 62, z: -118, r: 15, col: 0xf43f5e },
  { x: -68, z: 128, r: 16, col: 0xf43f5e },
  { x: 158, z: 78, r: 22, col: 0xffffff },
  { x: -162, z: -72, r: 20, col: 0xfef08a },
  { x: 192, z: -32, r: 22, col: 0x38bdf8 },
  { x: -188, z: 42, r: 20, col: 0x60a5fa },
];

function buildMilkyWayStarArrays(starCount: number) {
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);
  const sizes = new Float32Array(starCount);
  const alphas = new Float32Array(starCount);
  const col = new THREE.Color();
  const white = new THREE.Color(0xffffff);
  const coreTint = new THREE.Color(0xfff7ed);

  for (let i = 0; i < starCount; i++) {
    let x = 0;
    let y = 0;
    let z = 0;
    let isBulge = false;
    const sectorRoll = Math.random();

    if (sectorRoll < 0.25) {
      const cl = DENSE_CLUSTERS[i % DENSE_CLUSTERS.length];
      const offset = Math.pow(Math.random(), 1.7) * cl.r;
      const angle = Math.random() * Math.PI * 2;
      x = cl.x + Math.cos(angle) * offset;
      z = cl.z + Math.sin(angle) * offset;
      y = (Math.random() - 0.5) * (cl.r * 0.45 * Math.exp(-offset / cl.r));
      col.setHex(cl.col);
      if (Math.random() < 0.25) col.lerp(white, 0.5);
    } else if (sectorRoll < 0.5) {
      isBulge = true;
      const dist = Math.pow(Math.random(), 1.7) * 48;
      const angle = Math.random() * Math.PI * 2;
      x = Math.cos(angle) * dist * 1.35;
      z = Math.sin(angle) * dist;
      y = (Math.random() - 0.5) * (15 * Math.exp(-dist / 28));
      const rType = Math.random();
      col.setHex(rType < 0.42 ? 0xfef08a : rType < 0.75 ? 0xfcd34d : 0xfb923c);
      if (dist < 16) col.lerp(coreTint, 0.75);
    } else if (sectorRoll < 0.88) {
      const armBase = (i % 4) * (Math.PI / 2);
      const dist = 18 + Math.pow(Math.random(), 0.65) * 360;
      const spiralAngle = Math.log(dist / 16) * 2.1 + armBase;
      const angle = spiralAngle + (Math.random() - 0.5) * (0.16 + dist * 0.0004);
      const r = Math.max(8, dist + (Math.random() - 0.5) * (6 + dist * 0.06));
      x = Math.cos(angle) * r;
      z = Math.sin(angle) * r;
      const scaleHeight = 3.8 * Math.exp(-r / 200) + 1.4;
      y = (Math.random() - 0.5) * scaleHeight * 2;
      const pType = Math.random();
      col.setHex(
        pType < 0.1
          ? 0xf43f5e
          : pType < 0.4
          ? 0x38bdf8
          : pType < 0.7
          ? 0xffffff
          : pType < 0.88
          ? 0xfef08a
          : 0xfb923c
      );
    } else {
      const dist = 10 + Math.pow(Math.random(), 0.7) * 380;
      const angle = Math.random() * Math.PI * 2;
      x = Math.cos(angle) * dist;
      z = Math.sin(angle) * dist;
      y = (Math.random() - 0.5) * (7.5 * Math.exp(-dist / 220) + 2.2);
      const dType = Math.random();
      col.setHex(dType < 0.55 ? 0xffffff : dType < 0.82 ? 0xbae6fd : 0xfef08a);
    }

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;

    const tierRoll = Math.random();
    let baseSize =
      tierRoll < 0.78
        ? 0.85 + Math.random() * 0.5
        : tierRoll < 0.95
        ? 1.5 + Math.random() * 0.8
        : 2.6 + Math.random() * 1.3;
    let alpha =
      tierRoll < 0.78
        ? 0.75 + Math.random() * 0.25
        : tierRoll < 0.95
        ? 0.88 + Math.random() * 0.12
        : 1.0;

    if (isBulge) {
      alpha = 1.0;
      baseSize *= 1.12;
    }
    sizes[i] = baseSize;
    alphas[i] = alpha;
  }

  return { positions, colors, sizes, alphas };
}

export function mountMilkyWayScene(container: HTMLDivElement): () => void {
  const width = container.clientWidth || 1280;
  const height = container.clientHeight || 720;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x020409, 0.0006);

  const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 2500);
  camera.position.set(0, 35, 180);

  const starTexture = createStarTexture();
  const nebulaTextures = {
    cyan: createNebulaCloudTexture('rgba(56, 189, 248, 0.20)', 'rgba(14, 116, 144, 0.08)', 'rgba(3, 105, 161, 0.01)'),
    magenta: createNebulaCloudTexture('rgba(244, 63, 94, 0.19)', 'rgba(168, 85, 247, 0.08)', 'rgba(91, 33, 182, 0.01)'),
    gold: createNebulaCloudTexture('rgba(251, 191, 36, 0.18)', 'rgba(217, 119, 6, 0.07)', 'rgba(180, 83, 9, 0.01)'),
    violet: createNebulaCloudTexture('rgba(192, 132, 252, 0.17)', 'rgba(126, 34, 206, 0.06)', 'rgba(59, 7, 100, 0.01)'),
  };

  const galaxyDiskGroup = new THREE.Group();
  galaxyDiskGroup.rotation.x = 0.45;
  scene.add(galaxyDiskGroup);

  const nebulaGroup = new THREE.Group();
  galaxyDiskGroup.add(nebulaGroup);

  const nebulaClouds: NebulaCloud[] = [];
  const planeGeoCache = new Map<number, THREE.PlaneGeometry>();
  const nebulaMats: THREE.MeshBasicMaterial[] = [];

  CLOUD_DEFS.forEach((def, idx) => {
    const mat = new THREE.MeshBasicMaterial({
      map: nebulaTextures[def.key],
      color: new THREE.Color(def.color),
      transparent: true,
      opacity: def.opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    nebulaMats.push(mat);

    let geo = planeGeoCache.get(def.scale);
    if (!geo) {
      geo = new THREE.PlaneGeometry(def.scale, def.scale);
      planeGeoCache.set(def.scale, geo);
    }

    const plane = new THREE.Mesh(geo, mat);
    const angle = (idx / CLOUD_DEFS.length) * Math.PI * 2 + (idx % 2 ? 0.35 : 0);
    plane.position.set(
      Math.cos(angle) * def.dist,
      (Math.random() - 0.5) * 16,
      Math.sin(angle) * def.dist
    );
    plane.rotation.x = Math.PI / 2 + (Math.random() - 0.5) * 0.15;
    plane.rotation.z = Math.random() * Math.PI * 2;
    nebulaGroup.add(plane);

    nebulaClouds.push({
      mesh: plane,
      baseRotSpeed: (Math.random() - 0.5) * 0.003,
      orbitSpeed: 0.008 / (1 + def.dist * 0.01),
      orbitRadius: def.dist,
      orbitAngle: angle,
    });
  });

  const starCount = 75000;
  const { positions, colors, sizes, alphas } = buildMilkyWayStarArrays(starCount);
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  const starfield: InstancedStarfieldResult = createInstancedStarfield({
    positions,
    colors,
    sizes,
    alphas,
    count: starCount,
    style: 'texture',
    map: starTexture,
    distanceScale: 240,
    minDistance: 2.0,
    minPixelSize: 1.25,
    maxPixelSize: 4.5,
    pixelRatio,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  starfield.sprite.raycast = () => null;
  galaxyDiskGroup.add(starfield.sprite);

  const targetCamera = { x: 0, y: 35, z: 180 };
  const onMouseMove = (e: MouseEvent) => {
    const mx = (e.clientX / window.innerWidth) * 2 - 1;
    const my = -(e.clientY / window.innerHeight) * 2 + 1;
    targetCamera.x = mx * 35;
    targetCamera.y = 35 + my * 22;
    targetCamera.z = 180 + Math.abs(mx) * 15;
  };
  window.addEventListener('mousemove', onMouseMove);

  let disposed = false;
  let managed: ManagedWebGPURenderer | null = null;
  let animId = 0;
  const clock = new THREE.Clock();

  const onResize = () => {
    if (disposed || !managed) return;
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    starfield.uniforms.pixelRatio.value = Math.min(window.devicePixelRatio || 1, 1.5);
    managed.resize(w, h, camera);
  };
  window.addEventListener('resize', onResize);

  void createWebGPURenderer({
    antialias: false,
    alpha: true,
    powerPreference: 'high-performance',
    toneMapping: THREE.ACESFilmicToneMapping,
    toneMappingExposure: 1.15,
    width,
    height,
    pixelRatio,
  })
    .then((res) => {
      if (disposed) {
        res.dispose();
        return;
      }
      managed = res;
      res.renderer.domElement.style.width = '100%';
      res.renderer.domElement.style.height = '100%';
      res.renderer.domElement.style.display = 'block';
      container.appendChild(res.renderer.domElement);
      onResize();

      const animate = () => {
        if (disposed || !managed) return;
        animId = requestAnimationFrame(animate);
        const elapsed = clock.getElapsedTime();

        starfield.sprite.rotation.y = elapsed * 0.02;
        nebulaClouds.forEach((cloud) => {
          cloud.orbitAngle += cloud.orbitSpeed * 0.02;
          cloud.mesh.position.x = Math.cos(cloud.orbitAngle) * cloud.orbitRadius;
          cloud.mesh.position.z = Math.sin(cloud.orbitAngle) * cloud.orbitRadius;
          cloud.mesh.rotation.z += cloud.baseRotSpeed;
        });

        camera.position.x += (targetCamera.x - camera.position.x) * 0.04;
        camera.position.y += (targetCamera.y - camera.position.y) * 0.04;
        camera.position.z += (targetCamera.z - camera.position.z) * 0.04;
        camera.lookAt(0, 0, 0);

        managed.renderer.render(scene, camera);
      };
      animate();
    })
    .catch(() => {
      // Renderer init error surfaced via useGpuBackend store
    });

  return () => {
    disposed = true;
    cancelAnimationFrame(animId);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('resize', onResize);
    // Dispose scene resources BEFORE tearing down the WebGPU renderer
    // so geometry `onDispose` listeners run against a live backend.
    starfield.dispose();
    planeGeoCache.forEach((g) => g.dispose());
    nebulaMats.forEach((m) => m.dispose());
    starTexture.dispose();
    Object.values(nebulaTextures).forEach((t) => t.dispose());
    if (managed) {
      const dom = managed.renderer.domElement;
      if (dom && container.contains(dom)) {
        container.removeChild(dom);
      }
      managed.dispose();
      managed = null;
    }
  };
}
