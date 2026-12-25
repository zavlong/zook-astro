/**
 * Shared color & polymer helpers for procedural botanical & mycological specimen SVGs.
 */

export interface BotanicalDrawContext {
  width: number;
  height: number;
  centerX: number;
  groundY: number;
  uniqueId: string;
  pigment: string;
  pigmentDark: string;
  pigmentLight: string;
  pigmentVibrant: string;
  stipeBase: string;
  stipeHighlight: string;
}

export function hashString(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let clean = hex.replace('#', '');
  if (clean.length === 3) {
    clean = clean.split('').map((c) => c + c).join('');
  }
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function adjustColorBrightness(hex: string, percent: number): string {
  const { r, g, b } = hexToRgb(hex);
  const factor = 1 + percent / 100;
  return rgbToHex(r * factor, g * factor, b * factor);
}

export function getPolymerColors(structuralPolymer: string): { stipeBase: string; stipeHighlight: string } {
  const lower = structuralPolymer.toLowerCase();
  if (lower.includes('silica') || lower.includes('mineral')) {
    return { stipeBase: '#334155', stipeHighlight: '#94a3b8' };
  }
  if (lower.includes('cryo') || lower.includes('gel')) {
    return { stipeBase: '#164e63', stipeHighlight: '#67e8f9' };
  }
  if (lower.includes('melanin') || lower.includes('melanized')) {
    return { stipeBase: '#18181b', stipeHighlight: '#52525b' };
  }
  if (lower.includes('fluoro') || lower.includes('chitin') || lower.includes('glucan')) {
    return { stipeBase: '#292524', stipeHighlight: '#78716c' };
  }
  if (lower.includes('hyphal') || lower.includes('rhizomorph')) {
    return { stipeBase: '#3f3f46', stipeHighlight: '#d4d4d8' };
  }
  if (lower.includes('slime') || lower.includes('poly')) {
    return { stipeBase: '#713f12', stipeHighlight: '#ca8a04' };
  }
  return { stipeBase: '#451a03', stipeHighlight: '#78350f' };
}
