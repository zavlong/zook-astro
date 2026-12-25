/**
 * Home hero: 180,000-particle Milky Way (Three.js, custom point shader + additive nebulae).
 * Pure imperative mount — returns a disposer. Visuals are intentionally unchanged from the
 * original ShowcaseHome; only extracted for modularity.
 */
import * as THREE from 'three';
import { createStarTexture, createNebulaCloudTexture } from './spaceTextures';

export function mountMilkyWayScene(container: HTMLDivElement): () => void {
  const width = container.clientWidth;
  const height = container.clientHeight;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x020409, 0.0006);

  const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 2500);
  camera.position.set(0, 35, 180);

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setSize(width, height);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.2;
  container.appendChild(renderer.domElement);

  const starTexture = createStarTexture();
  const cyanNebulaTex = createNebulaCloudTexture('rgba(56, 189, 248, 0.28)', 'rgba(14, 116, 144, 0.12)', 'rgba(3, 105, 161, 0.02)');
  const magentaNebulaTex = createNebulaCloudTexture('rgba(244, 63, 94, 0.28)', 'rgba(168, 85, 247, 0.12)', 'rgba(91, 33, 182, 0.02)');
  const goldNebulaTex = createNebulaCloudTexture('rgba(251, 191, 36, 0.25)', 'rgba(217, 119, 6, 0.10)', 'rgba(180, 83, 9, 0.02)');
  const violetNebulaTex = createNebulaCloudTexture('rgba(192, 132, 252, 0.24)', 'rgba(126, 34, 206, 0.09)', 'rgba(59, 7, 100, 0.02)');

  // 1.1 Galactic Disk Coordinate Frame (tilted 0.45 rad for authentic astronomical edge-on perspective)
  const galaxyDiskGroup = new THREE.Group();
  galaxyDiskGroup.rotation.x = 0.45;
  scene.add(galaxyDiskGroup);

  // Volumetric 3D Nebular Cloud System - Delicate, translucent celestial gas filaments
  const nebulaGroup = new THREE.Group();
  galaxyDiskGroup.add(nebulaGroup);

  interface NebulaCloud {
    mesh: THREE.Mesh;
    baseRotSpeed: number;
    orbitSpeed: number;
    orbitRadius: number;
    orbitAngle: number;
  }
  const nebulaClouds: NebulaCloud[] = [];

  const cloudDefs = [
    // Core Supermassive Accretion Nebula (Warm Gold & Violet) - Soft, ethereal core glow
    { tex: goldNebulaTex, scale: 200, dist: 25, color: 0xffd28a, opacity: 0.11 },
    { tex: violetNebulaTex, scale: 220, dist: 45, color: 0xc084fc, opacity: 0.09 },
    { tex: goldNebulaTex, scale: 180, dist: 70, color: 0xf59e0b, opacity: 0.08 },

    // Arm 1: Carina/Rosette Ionized Hydrogen (Magenta / Deep Crimson)
    { tex: magentaNebulaTex, scale: 250, dist: 110, color: 0xf43f5e, opacity: 0.10 },
    { tex: magentaNebulaTex, scale: 230, dist: 150, color: 0xe11d48, opacity: 0.09 },
    { tex: violetNebulaTex, scale: 260, dist: 190, color: 0x9333ea, opacity: 0.08 },
    { tex: magentaNebulaTex, scale: 240, dist: 240, color: 0xfb7185, opacity: 0.07 },

    // Arm 2: Cygnus/Orion Reflection Complex (Cyan / Aquamarine / Sky Blue)
    { tex: cyanNebulaTex, scale: 250, dist: 120, color: 0x38bdf8, opacity: 0.10 },
    { tex: cyanNebulaTex, scale: 230, dist: 170, color: 0x06b6d4, opacity: 0.09 },
    { tex: cyanNebulaTex, scale: 260, dist: 220, color: 0x0284c7, opacity: 0.08 },
    { tex: violetNebulaTex, scale: 250, dist: 260, color: 0x7c3aed, opacity: 0.07 },

    // Diffuse Interstellar Bridges & Veil Filaments
    { tex: cyanNebulaTex, scale: 270, dist: 85, color: 0x22d3ee, opacity: 0.08 },
    { tex: magentaNebulaTex, scale: 250, dist: 140, color: 0xf43f5e, opacity: 0.07 },
    { tex: goldNebulaTex, scale: 220, dist: 125, color: 0xfbbf24, opacity: 0.08 },
    { tex: violetNebulaTex, scale: 240, dist: 200, color: 0xa855f7, opacity: 0.06 },
  ];

  cloudDefs.forEach((def, idx) => {
    const mat = new THREE.MeshBasicMaterial({
      map: def.tex,
      color: new THREE.Color(def.color),
      transparent: true,
      opacity: def.opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide
    });

    const plane = new THREE.Mesh(new THREE.PlaneGeometry(def.scale, def.scale), mat);
    const angle = (idx / cloudDefs.length) * Math.PI * 2 + (idx % 2 ? 0.35 : 0);
    const x = Math.cos(angle) * def.dist;
    const z = Math.sin(angle) * def.dist;
    const y = (Math.random() - 0.5) * 16;

    plane.position.set(x, y, z);
    plane.rotation.x = Math.PI / 2 + (Math.random() - 0.5) * 0.15;
    plane.rotation.z = Math.random() * Math.PI * 2;
    nebulaGroup.add(plane);

    nebulaClouds.push({
      mesh: plane,
      baseRotSpeed: (Math.random() - 0.5) * 0.003,
      orbitSpeed: 0.008 / (1 + def.dist * 0.01),
      orbitRadius: def.dist,
      orbitAngle: angle
    });
  });

  // 1.2 Ultra-Dense High-Fidelity Milky Way Starfield (180,000 particles)
  // Features 14 dense star clusters (open clusters, globulars, and H-II starburst nurseries)
  // plus dense galactic bulge and tightly focused spiral arm spines
  const starCount = 180000;
  const starGeo = new THREE.BufferGeometry();
  const starPositions = new Float32Array(starCount * 3);
  const starColors = new Float32Array(starCount * 3);
  const starSizes = new Float32Array(starCount);
  const starAlphas = new Float32Array(starCount);

  // 14 Dense Stellar Clusters (Globular clusters, Pleiades-style open clusters, and Carina/Orion nurseries)
  const denseClusters = [
    // Core & Near-Bulge Globular Clusters & Sagittarius Star Clouds
    { x: 18, z: 12, r: 14, col: 0xffedd5 },
    { x: -18, z: -14, r: 12, col: 0xfef08a },
    { x: 28, z: -22, r: 15, col: 0xfcd34d },
    { x: -25, z: 20, r: 14, col: 0xffedd5 },
    // Carina & Orion Open Clusters / Bright Blue Supergiant swarms
    { x: 78, z: 58, r: 18, col: 0x38bdf8 },
    { x: -82, z: -62, r: 17, col: 0x60a5fa },
    { x: 128, z: -88, r: 20, col: 0x38bdf8 },
    { x: -122, z: 102, r: 19, col: 0x93c5fd },
    // Perseus Double Cluster & H-II Nursery Knots
    { x: 62, z: -118, r: 15, col: 0xf43f5e },
    { x: -68, z: 128, r: 16, col: 0xf43f5e },
    { x: 158, z: 78, r: 22, col: 0xffffff },
    { x: -162, z: -72, r: 20, col: 0xfef08a },
    { x: 192, z: -32, r: 22, col: 0x38bdf8 },
    { x: -188, z: 42, r: 20, col: 0x60a5fa }
  ];

  for (let i = 0; i < starCount; i++) {
    let x = 0, y = 0, z = 0;
    let col = new THREE.Color();
    let isBulge = false;

    const sectorRoll = Math.random();

    if (sectorRoll < 0.25) {
      // [ZONE 0] Dense Star Clusters & Stellar Nurseries (~25% of stars / 45,000 particles)
      // High localized density with Gaussian falloff, creating visible clusters
      const cl = denseClusters[i % denseClusters.length];
      const offset = Math.pow(Math.random(), 1.7) * cl.r;
      const angle = Math.random() * Math.PI * 2;

      x = cl.x + Math.cos(angle) * offset;
      z = cl.z + Math.sin(angle) * offset;
      y = (Math.random() - 0.5) * (cl.r * 0.45 * Math.exp(-offset / cl.r));

      col.setHex(cl.col);
      if (Math.random() < 0.25) {
        col.lerp(new THREE.Color(0xffffff), 0.5);
      }
    } else if (sectorRoll < 0.50) {
      // [ZONE A] Galactic Bulge & Central Sgr A* Nucleus (~25% of stars / 45,000 particles)
      // Packed central stellar core with warm Population II golden/amber stars
      isBulge = true;
      const dist = Math.pow(Math.random(), 1.7) * 48;
      const angle = Math.random() * Math.PI * 2;
      const barStretch = 1.35;

      x = (Math.cos(angle) * dist) * barStretch;
      z = Math.sin(angle) * dist;
      y = (Math.random() - 0.5) * (15 * Math.exp(-dist / 28));

      const rType = Math.random();
      if (rType < 0.42) {
        col.setHex(0xfef08a); // G-Class Warm Solar
      } else if (rType < 0.75) {
        col.setHex(0xfcd34d); // Amber Gold
      } else {
        col.setHex(0xfb923c); // K-Class Orange Giant
      }

      if (dist < 16) {
        col.lerp(new THREE.Color(0xfff7ed), 0.75); // Radiant central core
      }
    } else if (sectorRoll < 0.88) {
      // [ZONE B] The 4 Logarithmic Spiral Arm Spines of the Milky Way (~38% of stars / ~68,000 particles)
      // Tightly focused stellar arms (Perseus, Scutum-Centaurus, Sagittarius-Carina, Outer)
      const armIdx = i % 4;
      const armBase = armIdx * (Math.PI / 2);
      const dist = 18 + Math.pow(Math.random(), 0.65) * 360;

      // Logarithmic spiral pitch with tight Gaussian arm spine
      const spiralAngle = Math.log(dist / 16) * 2.1 + armBase;
      const dispersion = (Math.random() - 0.5) * (0.16 + dist * 0.0004);
      const angle = spiralAngle + dispersion;

      const rScatter = (Math.random() - 0.5) * (6 + dist * 0.06);
      const r = Math.max(8, dist + rScatter);

      x = Math.cos(angle) * r;
      z = Math.sin(angle) * r;

      // Milky Way Thin Disk exponential scale height
      const scaleHeight = 3.8 * Math.exp(-r / 200) + 1.4;
      y = (Math.random() - 0.5) * scaleHeight * 2;

      // Spiral arm stellar photometry (OBAFGKM + H-II Starbursts)
      const pType = Math.random();
      if (pType < 0.10) {
        col.setHex(0xf43f5e); // H-II Ionization nursery (Magenta/Crimson)
      } else if (pType < 0.40) {
        col.setHex(0x38bdf8); // Hot O/B Supergiants (Electric Cyan)
      } else if (pType < 0.70) {
        col.setHex(0xffffff); // Brilliant A/F Stars (Pure White)
      } else if (pType < 0.88) {
        col.setHex(0xfef08a); // Solar Analogs (Warm Yellow)
      } else {
        col.setHex(0xfb923c); // K/M Dwarfs (Warm Orange)
      }
    } else {
      // [ZONE C] Diffuse Inter-Arm Disk & Outer Galactic River (~12% of stars / ~22,000 particles)
      // Bridges between the arms to complete the continuous milky sheen
      const dist = 10 + Math.pow(Math.random(), 0.70) * 380;
      const angle = Math.random() * Math.PI * 2;

      x = Math.cos(angle) * dist;
      z = Math.sin(angle) * dist;
      y = (Math.random() - 0.5) * (7.5 * Math.exp(-dist / 220) + 2.2);

      const dType = Math.random();
      if (dType < 0.55) {
        col.setHex(0xffffff);
      } else if (dType < 0.82) {
        col.setHex(0xbae6fd);
      } else {
        col.setHex(0xfef08a);
      }
    }

    starPositions[i * 3] = x;
    starPositions[i * 3 + 1] = y;
    starPositions[i * 3 + 2] = z;

    starColors[i * 3] = col.r;
    starColors[i * 3 + 1] = col.g;
    starColors[i * 3 + 2] = col.b;

    // Multi-Tier Depth Hierarchy:
    // - 78% Pinpoint Micro-Stars (0.8px - 1.4px delicate diamond dust for dense milky river)
    // - 17% Intermediate Field Stars (1.5px - 2.5px distinct stellar points)
    // - 5% Luminous Foreground Beacons (2.8px - 4.2px bright gems)
    const tierRoll = Math.random();
    let baseSize: number;
    let alpha: number;

    if (tierRoll < 0.78) {
      baseSize = 0.85 + Math.random() * 0.50;
      alpha = 0.75 + Math.random() * 0.25;
    } else if (tierRoll < 0.95) {
      baseSize = 1.5 + Math.random() * 0.8;
      alpha = 0.88 + Math.random() * 0.12;
    } else {
      baseSize = 2.6 + Math.random() * 1.3;
      alpha = 1.0;
    }

    if (isBulge) {
      alpha = 1.0;
      baseSize *= 1.12;
    }

    starSizes[i] = baseSize;
    starAlphas[i] = alpha;
  }

  starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(starColors, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(starSizes, 1));
  starGeo.setAttribute('aAlpha', new THREE.BufferAttribute(starAlphas, 1));

  // Custom WebGL Points Shader Material with per-star size attenuation and alpha modulation
  const starShaderMat = new THREE.ShaderMaterial({
    uniforms: {
      pointTexture: { value: starTexture }
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize;
      attribute float aAlpha;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * (220.0 / -mvPosition.z);
        // Realistic astronomical point sizes: pinpoint 0.8px to crisp beacon 4.2px
        gl_PointSize = clamp(gl_PointSize, 0.8, 4.2);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D pointTexture;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 tex = texture2D(pointTexture, gl_PointCoord);
        gl_FragColor = vec4(vColor, 1.0) * tex.a * vAlpha;
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  const galaxyPoints = new THREE.Points(starGeo, starShaderMat);
  galaxyDiskGroup.add(galaxyPoints);

  // Interactive mouse parallax
  let mouse = { x: 0, y: 0 };
  let targetCamera = { x: 0, y: 35, z: 180 };

  const onMouseMove = (e: MouseEvent) => {
    mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    targetCamera.x = mouse.x * 35;
    targetCamera.y = 35 + mouse.y * 22;
    targetCamera.z = 180 + Math.abs(mouse.x) * 15;
  };

  window.addEventListener('mousemove', onMouseMove);

  const onResize = () => {
    if (!container || !renderer || !camera) return;
    const w = container.clientWidth;
    const h = container.clientHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };

  window.addEventListener('resize', onResize);

  // Animation Loop
  let animId = 0;
  let clock = new THREE.Clock();

  const animate = () => {
    animId = requestAnimationFrame(animate);
    const elapsed = clock.getElapsedTime();

    // Smooth galaxy rotation
    galaxyPoints.rotation.y = elapsed * 0.02;

    // Organic drift and rotation for volumetric nebulae
    nebulaClouds.forEach((cloud) => {
      cloud.orbitAngle += cloud.orbitSpeed * 0.02;
      cloud.mesh.position.x = Math.cos(cloud.orbitAngle) * cloud.orbitRadius;
      cloud.mesh.position.z = Math.sin(cloud.orbitAngle) * cloud.orbitRadius;
      cloud.mesh.rotation.z += cloud.baseRotSpeed;
    });

    // Smooth camera interpolation
    camera.position.x += (targetCamera.x - camera.position.x) * 0.04;
    camera.position.y += (targetCamera.y - camera.position.y) * 0.04;
    camera.position.z += (targetCamera.z - camera.position.z) * 0.04;
    camera.lookAt(0, 0, 0);

    renderer.render(scene, camera);
  };

  animate();

  return () => {
    cancelAnimationFrame(animId);
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('resize', onResize);
    if (renderer.domElement && container.contains(renderer.domElement)) {
      container.removeChild(renderer.domElement);
    }
    renderer.dispose();
    starGeo.dispose();
    starShaderMat.dispose();
    starTexture.dispose();
    cyanNebulaTex.dispose();
    magentaNebulaTex.dispose();
    goldNebulaTex.dispose();
    violetNebulaTex.dispose();
  };
}
