/**
 * Live mini previews used on the home sandbox cards.
 * Rendered via WebGPU (`createWebGPURenderer`) with TSL star/corona/glow materials
 * and StrictMode-safe async unmount cancellation.
 */
import * as THREE from 'three';
import {
  createTSLGlowSpriteMaterial,
  createTSLStarCoronaMaterial,
  createTSLStarMaterial,
  createWebGPURenderer,
  type ManagedWebGPURenderer,
} from '../../core/rendering/webgpu';

/** 3D Sector Sim preview: a TSL star with corona and one orbiting planet. */
export function mountSectorPreview(container: HTMLDivElement): () => void {
  const w = container.clientWidth || 320;
  const h = container.clientHeight || 144;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100);
  camera.position.set(0, 8, 22);

  const starGeo = new THREE.SphereGeometry(3.6, 32, 32);
  const starHandle = createTSLStarMaterial({
    teff: 5800,
    phase: 'Main Sequence',
    spectralCat: 'g',
    spectralMK: 'G2V',
    baseHex: '#fbbf24',
  });
  const star = new THREE.Mesh(starGeo, starHandle.material);
  scene.add(star);

  const haloGeo = new THREE.SphereGeometry(4.8, 32, 32);
  const haloHandle = createTSLStarCoronaMaterial('#ffaa00', 0.55);
  const halo = new THREE.Mesh(haloGeo, haloHandle.material);
  scene.add(halo);

  const orbitGeo = new THREE.RingGeometry(11.8, 12.0, 64);
  const orbitMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.3,
  });
  const orbitRing = new THREE.Mesh(orbitGeo, orbitMat);
  orbitRing.rotation.x = Math.PI / 2;
  scene.add(orbitRing);

  const planetGeo = new THREE.SphereGeometry(1.2, 24, 24);
  const planetMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    roughness: 0.6,
    metalness: 0.2,
  });
  const planet = new THREE.Mesh(planetGeo, planetMat);
  scene.add(planet);

  scene.add(new THREE.PointLight(0xfff5cc, 2.5, 50));
  scene.add(new THREE.AmbientLight(0xffffff, 0.25));

  let disposed = false;
  let managed: ManagedWebGPURenderer | null = null;
  let animId = 0;
  let t = 0;

  void createWebGPURenderer({
    antialias: true,
    alpha: true,
    width: w,
    height: h,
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

      const animate = () => {
        if (disposed || !managed) return;
        animId = requestAnimationFrame(animate);
        t += 0.02;
        starHandle.updateTime(t);
        planet.position.x = Math.cos(t) * 12;
        planet.position.z = Math.sin(t) * 12;
        star.rotation.y = t * 0.5;
        camera.lookAt(0, 0, 0);
        managed.renderer.render(scene, camera);
      };
      animate();
    })
    .catch(() => {});

  return () => {
    disposed = true;
    cancelAnimationFrame(animId);
    // Dispose scene resources BEFORE tearing down the WebGPU renderer
    // so geometry `onDispose` listeners run against a live backend.
    starGeo.dispose();
    starHandle.dispose();
    haloGeo.dispose();
    haloHandle.dispose();
    orbitGeo.dispose();
    orbitMat.dispose();
    planetGeo.dispose();
    planetMat.dispose();
    if (managed) {
      const dom = managed.renderer.domElement;
      if (dom && container.contains(dom)) container.removeChild(dom);
      managed.dispose();
      managed = null;
    }
  };
}

/** Astro-Architect preview: rotating hyperlane cluster with TSL glow nodes. */
export function mountArchitectPreview(container: HTMLDivElement): () => void {
  const w = container.clientWidth || 320;
  const h = container.clientHeight || 144;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100);
  camera.position.set(0, 10, 22);

  const clusterGroup = new THREE.Group();
  scene.add(clusterGroup);

  const nodes = [
    { x: 0, y: 0, z: 0, col: '#f59e0b', size: 2.2 },
    { x: -7, y: 2, z: 4, col: '#38bdf8', size: 1.4 },
    { x: 6, y: -2, z: 5, col: '#10b981', size: 1.6 },
    { x: 5, y: 3, z: -6, col: '#a855f7', size: 1.5 },
    { x: -6, y: -2, z: -5, col: '#f43f5e', size: 1.3 },
  ];

  const disposables: Array<{ dispose: () => void }> = [];

  nodes.forEach((n) => {
    const geom = new THREE.SphereGeometry(n.size, 16, 16);
    const mat = new THREE.MeshBasicMaterial({ color: n.col });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(n.x, n.y, n.z);
    clusterGroup.add(mesh);

    const glowHandle = createTSLGlowSpriteMaterial({ colorHex: n.col, opacity: 0.55 });
    const sprite = new THREE.Sprite(glowHandle.material);
    sprite.position.set(n.x, n.y, n.z);
    sprite.scale.set(n.size * 3.4, n.size * 3.4, 1);
    clusterGroup.add(sprite);

    // Never dispose `sprite.geometry`: THREE.Sprite shares a module-level geometry.
    disposables.push(geom, mat, glowHandle);
  });

  const lineMat = new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.5 });
  disposables.push(lineMat);

  const lines = [
    [0, 1],
    [0, 2],
    [0, 3],
    [0, 4],
    [1, 4],
    [2, 3],
  ];
  lines.forEach(([a, b]) => {
    const geom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(nodes[a].x, nodes[a].y, nodes[a].z),
      new THREE.Vector3(nodes[b].x, nodes[b].y, nodes[b].z),
    ]);
    clusterGroup.add(new THREE.Line(geom, lineMat));
    disposables.push(geom);
  });

  let disposed = false;
  let managed: ManagedWebGPURenderer | null = null;
  let animId = 0;
  let t = 0;

  void createWebGPURenderer({
    antialias: true,
    alpha: true,
    width: w,
    height: h,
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

      const animate = () => {
        if (disposed || !managed) return;
        animId = requestAnimationFrame(animate);
        t += 0.015;
        clusterGroup.rotation.y = t * 0.6;
        clusterGroup.rotation.x = Math.sin(t * 0.4) * 0.2;
        camera.lookAt(0, 0, 0);
        managed.renderer.render(scene, camera);
      };
      animate();
    })
    .catch(() => {});

  return () => {
    disposed = true;
    cancelAnimationFrame(animId);
    // Dispose scene resources BEFORE tearing down the WebGPU renderer.
    disposables.forEach((d) => d.dispose());
    if (managed) {
      const dom = managed.renderer.domElement;
      if (dom && container.contains(dom)) container.removeChild(dom);
      managed.dispose();
      managed = null;
    }
  };
}
