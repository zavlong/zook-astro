/** Procedural canvas textures for the home Milky Way (star sprite + nebula lobes). */
import * as THREE from 'three';

// Create soft circular star sprite texture programmatically with crisp optical core
export const createStarTexture = () => {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.25, 'rgba(255, 255, 255, 1)');
  grad.addColorStop(0.45, 'rgba(240, 248, 255, 0.9)');
  grad.addColorStop(0.7, 'rgba(180, 220, 255, 0.4)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
};

// Create subtle, ethereal organic fractal nebula cloud texture
export const createNebulaCloudTexture = (centerHex: string, midHex: string, edgeHex: string) => {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  // Background transparent
  ctx.clearRect(0, 0, 256, 256);

  // Render 24 overlapping soft organic gas lobes with random offsets
  const seedRng = [
    { x: 128, y: 128, r: 100, a: 0.30 },
    { x: 105, y: 110, r: 80, a: 0.22 },
    { x: 155, y: 120, r: 85, a: 0.22 },
    { x: 120, y: 150, r: 75, a: 0.18 },
    { x: 145, y: 145, r: 70, a: 0.18 },
    { x: 90, y: 140, r: 65, a: 0.15 },
    { x: 165, y: 105, r: 60, a: 0.15 },
    { x: 130, y: 85, r: 60, a: 0.12 },
    { x: 80, y: 95, r: 50, a: 0.12 },
    { x: 175, y: 145, r: 55, a: 0.12 },
  ];

  seedRng.forEach(lobe => {
    const grad = ctx.createRadialGradient(lobe.x, lobe.y, 0, lobe.x, lobe.y, lobe.r);
    grad.addColorStop(0, centerHex);
    grad.addColorStop(0.4, midHex);
    grad.addColorStop(0.8, edgeHex);
    grad.addColorStop(1, 'rgba(0,0,0,0)');

    ctx.globalAlpha = lobe.a;
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(lobe.x, lobe.y, lobe.r, 0, Math.PI * 2);
    ctx.fill();
  });

  // Ensure outer perimeter feathers seamlessly to 100% transparent zero alpha
  const borderVignette = ctx.createRadialGradient(128, 128, 65, 128, 128, 128);
  borderVignette.addColorStop(0, 'rgba(0,0,0,1)');
  borderVignette.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = borderVignette;
  ctx.fillRect(0, 0, 256, 256);
  ctx.globalCompositeOperation = 'source-over';

  const texture = new THREE.CanvasTexture(c);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
};

