/**
 * Zook Astro — Cached High-DPI 2D GPU Billboard Textures for Surface Tile Economies
 *
 * Mirrors `fleetIconTexture.ts`: renders crisp `128×128` Canvas2D circular tactical
 * medallions (obsidian disc, faction ring, soft outer radial glow, bold centered
 * district glyph, top-right status dot) into cached `THREE.Texture` instances
 * consumed directly by WebGPU `THREE.Mesh` billboards inside `SurfaceGlobe3D`.
 *
 * Safely falls back to a 1×1 `DataTexture` under headless Node/Vitest environments.
 */

import * as THREE from 'three';

export type DistrictIconStatus = 'built' | 'building' | 'queued' | 'claimed';

const ICON_SIZE = 128;
const CENTER = ICON_SIZE / 2;
const DISC_RADIUS = 44;

const textureCache = new Map<string, THREE.Texture>();

function hexToRgba(hex: string, alpha: number): string {
  const c = new THREE.Color(hex);
  const r = Math.round(c.r * 255);
  const g = Math.round(c.g * 255);
  const b = Math.round(c.b * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawDistrictGlyph(
  ctx: CanvasRenderingContext2D,
  district: string | undefined,
  colorHex: string
): void {
  ctx.save();
  ctx.strokeStyle = colorHex;
  ctx.fillStyle = colorHex;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.translate(CENTER, CENTER);

  switch (district) {
    case 'spaceport': {
      // Rocket silhouette
      ctx.beginPath();
      ctx.moveTo(0, -24);
      ctx.quadraticCurveTo(13, -10, 12, 10);
      ctx.lineTo(0, 18);
      ctx.lineTo(-12, 10);
      ctx.quadraticCurveTo(-13, -10, 0, -24);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(colorHex, 0.35);
      ctx.fill();
      ctx.lineWidth = 4.6;
      ctx.stroke();
      // Fins
      ctx.beginPath();
      ctx.moveTo(-12, 4);
      ctx.lineTo(-20, 16);
      ctx.lineTo(-10, 12);
      ctx.moveTo(12, 4);
      ctx.lineTo(20, 16);
      ctx.lineTo(10, 12);
      ctx.stroke();
      // Window
      ctx.beginPath();
      ctx.arc(0, -5, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = colorHex;
      ctx.fill();
      break;
    }

    case 'extraction':
    case 'deep_mining': {
      // Crossed pickaxe
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-17, 17);
      ctx.lineTo(12, -12);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-6, -20);
      ctx.quadraticCurveTo(12, -16, 20, 4);
      ctx.stroke();
      if (district === 'deep_mining') {
        ctx.beginPath();
        ctx.arc(13, 13, 5, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(colorHex, 0.65);
        ctx.fill();
      }
      break;
    }

    case 'energy': {
      // Lightning bolt
      ctx.beginPath();
      ctx.moveTo(4, -24);
      ctx.lineTo(-15, 3);
      ctx.lineTo(0, 3);
      ctx.lineTo(-4, 24);
      ctx.lineTo(15, -3);
      ctx.lineTo(0, -3);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(colorHex, 0.45);
      ctx.fill();
      ctx.lineWidth = 4.2;
      ctx.stroke();
      break;
    }

    case 'agriculture': {
      // Sprout / twin leaf
      ctx.lineWidth = 4.8;
      ctx.beginPath();
      ctx.moveTo(0, 22);
      ctx.lineTo(0, -4);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 4);
      ctx.quadraticCurveTo(-22, -4, -18, -18);
      ctx.quadraticCurveTo(-2, -18, 0, 4);
      ctx.fillStyle = hexToRgba(colorHex, 0.4);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.quadraticCurveTo(22, -10, 18, -22);
      ctx.quadraticCurveTo(2, -22, 0, -2);
      ctx.fillStyle = hexToRgba(colorHex, 0.4);
      ctx.fill();
      ctx.stroke();
      break;
    }

    case 'urban_research': {
      // Conical lab flask
      ctx.beginPath();
      ctx.moveTo(-7, -21);
      ctx.lineTo(7, -21);
      ctx.moveTo(-6, -21);
      ctx.lineTo(-6, -6);
      ctx.lineTo(-19, 17);
      ctx.quadraticCurveTo(-20, 21, -15, 21);
      ctx.lineTo(15, 21);
      ctx.quadraticCurveTo(20, 21, 19, 17);
      ctx.lineTo(6, -6);
      ctx.lineTo(6, -21);
      ctx.lineWidth = 4.6;
      ctx.stroke();
      // Liquid band
      ctx.beginPath();
      ctx.moveTo(-12, 6);
      ctx.lineTo(12, 6);
      ctx.lineTo(17, 19);
      ctx.lineTo(-17, 19);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(colorHex, 0.42);
      ctx.fill();
      break;
    }

    case 'data_center': {
      // Stacked server blades
      for (const yOff of [-17, -4, 9]) {
        ctx.fillStyle = hexToRgba(colorHex, 0.26);
        ctx.fillRect(-18, yOff, 36, 10);
        ctx.lineWidth = 3.8;
        ctx.strokeRect(-18, yOff, 36, 10);
        ctx.beginPath();
        ctx.arc(-10, yOff + 5, 2.5, 0, Math.PI * 2);
        ctx.fillStyle = colorHex;
        ctx.fill();
      }
      break;
    }

    case 'alloys': {
      // Shield / anvil armor plate
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(18, -14);
      ctx.lineTo(16, 4);
      ctx.quadraticCurveTo(10, 17, 0, 23);
      ctx.quadraticCurveTo(-10, 17, -16, 4);
      ctx.lineTo(-18, -14);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(colorHex, 0.35);
      ctx.fill();
      ctx.lineWidth = 4.6;
      ctx.stroke();
      break;
    }

    case 'electronics': {
      // Microchip / CPU
      ctx.fillStyle = hexToRgba(colorHex, 0.32);
      ctx.fillRect(-12, -12, 24, 24);
      ctx.lineWidth = 4.4;
      ctx.strokeRect(-12, -12, 24, 24);
      ctx.beginPath();
      for (const p of [-6, 6]) {
        ctx.moveTo(p, -21);
        ctx.lineTo(p, -12);
        ctx.moveTo(p, 12);
        ctx.lineTo(p, 21);
        ctx.moveTo(-21, p);
        ctx.lineTo(-12, p);
        ctx.moveTo(12, p);
        ctx.lineTo(21, p);
      }
      ctx.stroke();
      break;
    }

    case 'polymers': {
      // Hexagon ring
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 6;
        const px = Math.cos(a) * 19;
        const py = Math.sin(a) * 19;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = hexToRgba(colorHex, 0.32);
      ctx.fill();
      ctx.lineWidth = 4.6;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = colorHex;
      ctx.fill();
      break;
    }

    default: {
      // Claimed empty territory diamond
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(14, 0);
      ctx.lineTo(0, 16);
      ctx.lineTo(-14, 0);
      ctx.closePath();
      ctx.fillStyle = hexToRgba(colorHex, 0.3);
      ctx.fill();
      ctx.lineWidth = 4.2;
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

export function buildDistrictIconCacheKey(
  district: string | undefined,
  colorHex: string,
  isSelected: boolean,
  status: DistrictIconStatus
): string {
  return `${district || 'claimed'}|${colorHex.toLowerCase()}|${isSelected ? 1 : 0}|${status}`;
}

/**
 * Returns a cached `THREE.Texture` containing the 2D GPU tactical medallion for
 * a surface Voronoi tile's economy district. Do NOT dispose returned textures on
 * individual billboard unmount.
 */
export function getDistrictIconTexture(
  district: string | undefined,
  colorHex: string,
  isSelected: boolean,
  status: DistrictIconStatus
): THREE.Texture {
  const key = buildDistrictIconCacheKey(district, colorHex, isSelected, status);
  const cached = textureCache.get(key);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    textureCache.set(key, fallback);
    return fallback;
  }

  const canvas = document.createElement('canvas');
  canvas.width = ICON_SIZE;
  canvas.height = ICON_SIZE;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, ICON_SIZE, ICON_SIZE);

    const glowColor = isSelected ? '#f5b84c' : colorHex;
    const grad = ctx.createRadialGradient(CENTER, CENTER, DISC_RADIUS - 4, CENTER, CENTER, 62);
    grad.addColorStop(0, hexToRgba(glowColor, isSelected ? 0.58 : 0.28));
    grad.addColorStop(1, hexToRgba(glowColor, 0));
    ctx.beginPath();
    ctx.arc(CENTER, CENTER, 62, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(CENTER, CENTER, DISC_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = isSelected ? 'rgba(20, 26, 40, 0.96)' : 'rgba(7, 13, 26, 0.92)';
    ctx.fill();

    ctx.lineWidth = isSelected ? 7 : 6;
    ctx.strokeStyle = isSelected ? '#f5b84c' : colorHex;
    ctx.stroke();

    drawDistrictGlyph(ctx, district, isSelected ? '#f5b84c' : colorHex);

    if (status === 'building' || status === 'queued') {
      const dotX = 96;
      const dotY = 32;
      const dotR = 11;
      ctx.beginPath();
      ctx.arc(dotX, dotY, dotR + 4, 0, Math.PI * 2);
      ctx.fillStyle = '#070d1a';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(dotX, dotY, dotR, 0, Math.PI * 2);
      ctx.fillStyle = status === 'building' ? '#58c4ff' : '#f5b84c';
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;

  textureCache.set(key, tex);
  return tex;
}
