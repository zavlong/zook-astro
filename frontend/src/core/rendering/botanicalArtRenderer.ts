/**
 * Procedural Botanical Illustration & Xenoflora Specimen Art Generator
 */

import type {
  BotanicalArtOptions,
  SpecimenFormCategory,
  SpecimenSpecies,
} from '../data/botanicalSpecimenData';
import {
  adjustColorBrightness,
  getPolymerColors,
  hashString,
  type BotanicalDrawContext,
} from './botanicalArtRendererHelpers';
import { renderBotanicalFloraFormSvg } from './botanicalArtRendererFloraForms';
import { renderBotanicalFungiFormSvg } from './botanicalArtRendererFungiForms';

export type { BotanicalArtOptions, SpecimenFormCategory, SpecimenSpecies };

export function generateBotanicalSvg(
  species: SpecimenSpecies,
  options: BotanicalArtOptions = {}
): string {
  const width = options.width || 240;
  const height = options.height || 240;
  const showScaleBar = options.showScaleBar ?? true;
  const showGrid = options.showGrid ?? true;
  const showLabels = options.showLabels ?? true;

  const seed = hashString(species.id + species.scientificName);
  const formCategory: SpecimenFormCategory = (species.formCategory as SpecimenFormCategory) || 'Tree';
  const pigment = species.pigmentColorHex || '#10b981';
  const pigmentDark = adjustColorBrightness(pigment, -45);
  const pigmentLight = adjustColorBrightness(pigment, 40);
  const pigmentVibrant = adjustColorBrightness(pigment, 20);
  const { stipeBase, stipeHighlight } = getPolymerColors(species.structuralPolymer);

  const uniqueId = `specimen_${seed.toString(36)}`;
  const groundY = height * 0.82;
  const centerX = width * 0.5;

  const ctx: BotanicalDrawContext = {
    width,
    height,
    centerX,
    groundY,
    uniqueId,
    pigment,
    pigmentDark,
    pigmentLight,
    pigmentVibrant,
    stipeBase,
    stipeHighlight,
  };

  let floraShapesSvg = '';
  if (
    formCategory === 'Tree' ||
    formCategory === 'Frond' ||
    formCategory === 'Cushion' ||
    formCategory === 'Spire' ||
    formCategory === 'Mat' ||
    formCategory === 'Kelp'
  ) {
    floraShapesSvg = renderBotanicalFloraFormSvg(formCategory, ctx);
  } else {
    floraShapesSvg = renderBotanicalFungiFormSvg(formCategory, ctx);
  }

  const heightStr =
    species.averageHeightM < 0.01
      ? `${(species.averageHeightM * 1000).toFixed(1)}mm`
      : species.averageHeightM < 0.1
      ? `${(species.averageHeightM * 100).toFixed(1)}cm`
      : species.averageHeightM >= 1000
      ? `${(species.averageHeightM / 1000).toFixed(1)}km`
      : `${species.averageHeightM.toFixed(1)}m`;

  const scaleBarSvg = showScaleBar
    ? `
    <g transform="translate(14, ${height - 14})">
      <line x1="0" y1="0" x2="36" y2="0" stroke="#94a3b8" stroke-width="1.2" />
      <line x1="0" y1="-3" x2="0" y2="3" stroke="#94a3b8" stroke-width="1.2" />
      <line x1="36" y1="-3" x2="36" y2="3" stroke="#94a3b8" stroke-width="1.2" />
      <text x="18" y="-4" fill="#cbd5e1" font-size="7" font-family="monospace" text-anchor="middle" font-weight="bold">
        ${heightStr}
      </text>
    </g>
  `
    : '';

  const isFungi = 'kingdom' in species && species.kingdom === 'Fungi';
  const labelsSvg = showLabels
    ? `
    <g transform="translate(12, 16)">
      <text x="0" y="0" fill="${isFungi ? '#f472b6' : '#38bdf8'}" font-size="7.5" font-family="monospace" font-weight="bold" letter-spacing="0.5">
        ${isFungi ? 'MYCOTA' : 'SPECIMEN'} EX-${seed.toString(16).substring(0, 4).toUpperCase()}
      </text>
      <text x="0" y="9" fill="#94a3b8" font-size="7" font-family="sans-serif" font-style="italic">
        ${species.scientificName}
      </text>
    </g>
    <g transform="translate(${width - 20}, 14)">
      <circle cx="0" cy="0" r="5" fill="${pigment}" stroke="#ffffff" stroke-width="1" />
      <circle cx="-1.5" cy="-1.5" r="1.5" fill="#ffffff" opacity="0.7" />
    </g>
  `
    : '';

  const gridSvg = showGrid
    ? `
    <g stroke="rgba(255,255,255,0.04)" stroke-width="0.8">
      <line x1="${centerX}" y1="12" x2="${centerX}" y2="${height - 12}" stroke-dasharray="2,4" />
      <line x1="12" y1="${height * 0.5}" x2="${width - 12}" y2="${height * 0.5}" stroke-dasharray="2,4" />
      <circle cx="${centerX}" cy="${height * 0.5}" r="${width * 0.38}" fill="none" stroke-dasharray="2,6" />
    </g>
  `
    : '';

  return `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" className="rounded-xl overflow-hidden select-none">
      <defs>
        <radialGradient id="${uniqueId}_bg" cx="50%" cy="40%" r="65%">
          <stop offset="0%" stop-color="#0e1726" />
          <stop offset="60%" stop-color="#080e1a" />
          <stop offset="100%" stop-color="#04070d" />
        </radialGradient>
        <linearGradient id="${uniqueId}_pigment" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="${pigmentLight}" />
          <stop offset="45%" stop-color="${pigment}" />
          <stop offset="100%" stop-color="${pigmentDark}" />
        </linearGradient>
        <linearGradient id="${uniqueId}_stipe" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="${stipeHighlight}" />
          <stop offset="50%" stop-color="${stipeBase}" />
          <stop offset="100%" stop-color="${adjustColorBrightness(stipeBase, -30)}" />
        </linearGradient>
        <radialGradient id="${uniqueId}_plume" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="${pigmentLight}" stop-opacity="0.9" />
          <stop offset="60%" stop-color="${pigment}" stop-opacity="0.4" />
          <stop offset="100%" stop-color="${pigmentDark}" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="${uniqueId}_caustic" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#38bdf8" />
          <stop offset="50%" stop-color="#0284c7" />
          <stop offset="100%" stop-color="#0369a1" />
        </linearGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="url(#${uniqueId}_bg)" />
      ${gridSvg}
      <rect x="0" y="${groundY}" width="${width}" height="${height - groundY}" fill="#090e17" />
      <line x1="0" y1="${groundY}" x2="${width}" y2="${groundY}" stroke="rgba(255,255,255,0.12)" stroke-width="1" />
      <line x1="0" y1="${groundY + 1}" x2="${width}" y2="${groundY + 1}" stroke="${pigment}" stroke-width="0.8" opacity="0.25" />
      ${floraShapesSvg}
      ${scaleBarSvg}
      ${labelsSvg}
      <rect x="0" y="0" width="${width}" height="${height}" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1.5" rx="8" />
    </svg>
  `.trim();
}

export function getBotanicalDataUrl(
  species: SpecimenSpecies,
  options: BotanicalArtOptions = {}
): string {
  const svg = generateBotanicalSvg(species, options);
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
