/** Live mini previews used on the home sandbox cards (pure Three.js mounts → disposers). */
import * as THREE from 'three';

/** 3D Sector Sim preview: a star with corona and one orbiting planet. */
export function mountSectorPreview(container: HTMLDivElement): () => void {
  const w = container.clientWidth;
  const h = container.clientHeight;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100);
  camera.position.set(0, 8, 22);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  // Star
  const starGeo = new THREE.SphereGeometry(3.6, 32, 32);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xfff099 });
  const star = new THREE.Mesh(starGeo, starMat);
  scene.add(star);

  // Corona halo
  const haloGeo = new THREE.SphereGeometry(4.8, 32, 32);
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xffaa00,
    transparent: true,
    opacity: 0.35,
    blending: THREE.AdditiveBlending
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  scene.add(halo);

  // Orbit Ring
  const orbitGeo = new THREE.RingGeometry(11.8, 12.0, 64);
  const orbitMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.3 });
  const orbitRing = new THREE.Mesh(orbitGeo, orbitMat);
  orbitRing.rotation.x = Math.PI / 2;
  scene.add(orbitRing);

  // Orbiting Planet
  const planet = new THREE.Mesh(
    new THREE.SphereGeometry(1.2, 24, 24),
    new THREE.MeshStandardMaterial({ color: 0x22d3ee, roughness: 0.6, metalness: 0.2 })
  );
  scene.add(planet);

  const light = new THREE.PointLight(0xfff5cc, 2.5, 50);
  scene.add(light);
  scene.add(new THREE.AmbientLight(0xffffff, 0.2));

  let animId = 0;
  let t = 0;
  const animate = () => {
    animId = requestAnimationFrame(animate);
    t += 0.02;
    planet.position.x = Math.cos(t) * 12;
    planet.position.z = Math.sin(t) * 12;
    star.rotation.y = t * 0.5;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  };
  animate();

  return () => {
    cancelAnimationFrame(animId);
    if (renderer.domElement && container.contains(renderer.domElement)) {
      container.removeChild(renderer.domElement);
    }
    renderer.dispose();
  };
}

/** Astro-Architect preview: rotating hyperlane cluster. */
export function mountArchitectPreview(container: HTMLDivElement): () => void {
  const w = container.clientWidth;
  const h = container.clientHeight;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, w / h, 0.1, 100);
  camera.position.set(0, 10, 22);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setSize(w, h);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  container.appendChild(renderer.domElement);

  const clusterGroup = new THREE.Group();
  scene.add(clusterGroup);

  // Nodes
  const nodes = [
    { x: 0, y: 0, z: 0, col: 0xf59e0b, size: 2.2 },
    { x: -7, y: 2, z: 4, col: 0x38bdf8, size: 1.4 },
    { x: 6, y: -2, z: 5, col: 0x10b981, size: 1.6 },
    { x: 5, y: 3, z: -6, col: 0xa855f7, size: 1.5 },
    { x: -6, y: -2, z: -5, col: 0xf43f5e, size: 1.3 },
  ];

  nodes.forEach(n => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(n.size, 16, 16),
      new THREE.MeshBasicMaterial({ color: n.col })
    );
    mesh.position.set(n.x, n.y, n.z);
    clusterGroup.add(mesh);
  });

  // Hyperlanes
  const lines = [
    [0, 1], [0, 2], [0, 3], [0, 4], [1, 4], [2, 3]
  ];
  lines.forEach(([a, b]) => {
    const geom = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(nodes[a].x, nodes[a].y, nodes[a].z),
      new THREE.Vector3(nodes[b].x, nodes[b].y, nodes[b].z)
    ]);
    const mat = new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.5 });
    clusterGroup.add(new THREE.Line(geom, mat));
  });

  let animId = 0;
  let t = 0;
  const animate = () => {
    animId = requestAnimationFrame(animate);
    t += 0.015;
    clusterGroup.rotation.y = t * 0.6;
    clusterGroup.rotation.x = Math.sin(t * 0.4) * 0.2;
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  };
  animate();

  return () => {
    cancelAnimationFrame(animId);
    if (renderer.domElement && container.contains(renderer.domElement)) {
      container.removeChild(renderer.domElement);
    }
    renderer.dispose();
  };
}
