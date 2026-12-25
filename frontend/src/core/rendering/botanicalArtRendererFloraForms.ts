/**
 * SVG generators for botanical flora growth forms (Tree, Frond, Cushion, Spire, Mat, Kelp).
 */

import { adjustColorBrightness, type BotanicalDrawContext } from './botanicalArtRendererHelpers';

export function renderBotanicalFloraFormSvg(
  formCategory: 'Tree' | 'Frond' | 'Cushion' | 'Spire' | 'Mat' | 'Kelp',
  ctx: BotanicalDrawContext
): string {
  const {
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
  } = ctx;

  switch (formCategory) {
    case 'Tree': {
      const trunkBaseW = width * 0.12;
      const trunkTopW = width * 0.04;
      const trunkTopY = height * 0.38;

      const rootPath = `M ${centerX - trunkBaseW * 1.6} ${groundY + 4} 
        Q ${centerX - trunkBaseW * 0.6} ${groundY - 12} ${centerX - trunkTopW} ${trunkTopY + (groundY - trunkTopY) * 0.5}
        L ${centerX + trunkTopW} ${trunkTopY + (groundY - trunkTopY) * 0.5}
        Q ${centerX + trunkBaseW * 0.6} ${groundY - 12} ${centerX + trunkBaseW * 1.6} ${groundY + 4} Z`;

      const branches = [
        `M ${centerX} ${trunkTopY + 20} Q ${centerX - width * 0.18} ${trunkTopY + 5} ${centerX - width * 0.28} ${trunkTopY - 20}`,
        `M ${centerX} ${trunkTopY + 25} Q ${centerX + width * 0.18} ${trunkTopY + 8} ${centerX + width * 0.28} ${trunkTopY - 15}`,
        `M ${centerX} ${trunkTopY + 10} Q ${centerX - width * 0.08} ${trunkTopY - 15} ${centerX - width * 0.14} ${trunkTopY - 45}`,
        `M ${centerX} ${trunkTopY + 10} Q ${centerX + width * 0.08} ${trunkTopY - 15} ${centerX + width * 0.14} ${trunkTopY - 42}`,
      ];

      const canopyClusters = [
        { cx: centerX - width * 0.24, cy: trunkTopY - 22, rx: width * 0.18, ry: height * 0.14 },
        { cx: centerX + width * 0.24, cy: trunkTopY - 18, rx: width * 0.18, ry: height * 0.14 },
        { cx: centerX - width * 0.12, cy: trunkTopY - 48, rx: width * 0.19, ry: height * 0.15 },
        { cx: centerX + width * 0.12, cy: trunkTopY - 46, rx: width * 0.19, ry: height * 0.15 },
        { cx: centerX, cy: trunkTopY - 58, rx: width * 0.22, ry: height * 0.17 },
      ];

      const pods = [
        { cx: centerX - width * 0.22, cy: trunkTopY - 5, r: 3 },
        { cx: centerX - width * 0.14, cy: trunkTopY + 4, r: 3.5 },
        { cx: centerX + width * 0.16, cy: trunkTopY + 2, r: 3 },
        { cx: centerX + width * 0.23, cy: trunkTopY - 2, r: 3.5 },
      ];

      return `
        <path d="${rootPath}" fill="url(#${uniqueId}_stipe)" />
        <path d="M ${centerX - trunkBaseW * 0.5} ${groundY} L ${centerX - trunkTopW} ${trunkTopY} L ${centerX + trunkTopW} ${trunkTopY} L ${centerX + trunkBaseW * 0.5} ${groundY} Z" fill="url(#${uniqueId}_stipe)" />
        <path d="M ${centerX - trunkBaseW * 0.2} ${groundY - 2} Q ${centerX - 2} ${(trunkTopY + groundY) / 2} ${centerX - trunkTopW * 0.4} ${trunkTopY}" stroke="${stipeHighlight}" stroke-width="1.2" fill="none" opacity="0.6" />
        <path d="M ${centerX + trunkBaseW * 0.2} ${groundY - 2} Q ${centerX + 2} ${(trunkTopY + groundY) / 2} ${centerX + trunkTopW * 0.4} ${trunkTopY}" stroke="${stipeBase}" stroke-width="1.2" fill="none" opacity="0.8" />
        ${branches.map((d) => `<path d="${d}" stroke="url(#${uniqueId}_stipe)" stroke-width="${Math.max(2, width * 0.018)}" stroke-linecap="round" fill="none" />`).join('\n')}
        ${canopyClusters.map((c) => `
          <g>
            <ellipse cx="${c.cx}" cy="${c.cy + 3}" rx="${c.rx}" ry="${c.ry}" fill="${pigmentDark}" opacity="0.65" />
            <ellipse cx="${c.cx}" cy="${c.cy}" rx="${c.rx}" ry="${c.ry}" fill="url(#${uniqueId}_pigment)" />
            <ellipse cx="${c.cx}" cy="${c.cy - 2}" rx="${c.rx * 0.88}" ry="${c.ry * 0.75}" fill="${pigmentLight}" opacity="0.25" />
          </g>
        `).join('\n')}
        ${pods.map((p) => `
          <line x1="${p.cx}" y1="${p.cy - 7}" x2="${p.cx}" y2="${p.cy}" stroke="${stipeHighlight}" stroke-width="0.8" />
          <circle cx="${p.cx}" cy="${p.cy}" r="${p.r}" fill="${pigmentLight}" stroke="${pigmentDark}" stroke-width="0.8" />
          <circle cx="${p.cx - 0.7}" cy="${p.cy - 0.7}" r="${p.r * 0.4}" fill="#ffffff" opacity="0.7" />
        `).join('\n')}
      `;
    }

    case 'Frond': {
      const frondCount = 7;
      let frondPaths = '';

      for (let i = 0; i < frondCount; i++) {
        const angleNorm = (i / (frondCount - 1) - 0.5) * 1.5;
        const len = height * (0.42 + (1 - Math.abs(angleNorm) * 0.3) * 0.16);
        const endX = centerX + Math.sin(angleNorm) * len * 0.95;
        const endY = groundY - Math.cos(angleNorm) * len * 0.8;
        const ctrlX = centerX + Math.sin(angleNorm) * len * 0.4;
        const ctrlY = groundY - len * 0.9;

        let leaflets = '';
        const leafSteps = 9;
        for (let s = 2; s < leafSteps; s++) {
          const t = s / leafSteps;
          const lx = (1 - t) * (1 - t) * centerX + 2 * (1 - t) * t * ctrlX + t * t * endX;
          const ly = (1 - t) * (1 - t) * groundY + 2 * (1 - t) * t * ctrlY + t * t * endY;
          const leafW = (1 - t * 0.5) * width * 0.07;
          const leafH = leafW * 0.45;
          const rotL = angleNorm * 50 - 35;
          const rotR = angleNorm * 50 + 35;

          leaflets += `
            <ellipse cx="${lx - leafW * 0.6}" cy="${ly}" rx="${leafW}" ry="${leafH}" transform="rotate(${rotL} ${lx} ${ly})" fill="url(#${uniqueId}_pigment)" opacity="0.88" />
            <ellipse cx="${lx + leafW * 0.6}" cy="${ly}" rx="${leafW}" ry="${leafH}" transform="rotate(${rotR} ${lx} ${ly})" fill="url(#${uniqueId}_pigment)" opacity="0.88" />
          `;
        }

        frondPaths += `
          <g>
            <path d="M ${centerX} ${groundY} Q ${ctrlX} ${ctrlY} ${endX} ${endY}" stroke="url(#${uniqueId}_stipe)" stroke-width="2.0" fill="none" stroke-linecap="round" />
            ${leaflets}
            <circle cx="${endX}" cy="${endY}" r="2.5" fill="${pigmentLight}" />
          </g>
        `;
      }

      return `
        <ellipse cx="${centerX}" cy="${groundY}" rx="${width * 0.08}" ry="6" fill="url(#${uniqueId}_stipe)" />
        ${frondPaths}
        <circle cx="${centerX}" cy="${groundY - 14}" r="${width * 0.05}" fill="${pigmentVibrant}" opacity="0.9" />
        <circle cx="${centerX}" cy="${groundY - 14}" r="${width * 0.025}" fill="#ffffff" opacity="0.6" />
      `;
    }

    case 'Cushion': {
      const lobes = [
        { cx: centerX, cy: groundY - height * 0.16, rx: width * 0.28, ry: height * 0.16, fill: pigmentDark },
        { cx: centerX - width * 0.14, cy: groundY - height * 0.10, rx: width * 0.18, ry: height * 0.12, fill: pigment },
        { cx: centerX + width * 0.14, cy: groundY - height * 0.10, rx: width * 0.18, ry: height * 0.12, fill: pigment },
        { cx: centerX - width * 0.06, cy: groundY - height * 0.18, rx: width * 0.16, ry: height * 0.13, fill: pigmentVibrant },
        { cx: centerX + width * 0.06, cy: groundY - height * 0.19, rx: width * 0.16, ry: height * 0.13, fill: pigmentLight },
        { cx: centerX, cy: groundY - height * 0.23, rx: width * 0.12, ry: height * 0.11, fill: pigmentVibrant },
      ];

      let veins = '';
      for (let a = 0; a < 8; a++) {
        const rad = (a / 8) * Math.PI * 2;
        const x2 = centerX + Math.cos(rad) * width * 0.22;
        const y2 = groundY - height * 0.15 + Math.sin(rad) * height * 0.10;
        veins += `<line x1="${centerX}" y1="${groundY - height * 0.15}" x2="${x2}" y2="${y2}" stroke="${adjustColorBrightness(pigment, -30)}" stroke-width="0.8" opacity="0.5" />`;
      }

      return `
        <ellipse cx="${centerX}" cy="${groundY + 2}" rx="${width * 0.32}" ry="8" fill="rgba(0,0,0,0.5)" />
        ${lobes.map((l) => `
          <g>
            <ellipse cx="${l.cx}" cy="${l.cy}" rx="${l.rx}" ry="${l.ry}" fill="${l.fill}" stroke="${stipeHighlight}" stroke-width="0.6" />
            <ellipse cx="${l.cx - l.rx * 0.2}" cy="${l.cy - l.ry * 0.3}" rx="${l.rx * 0.4}" ry="${l.ry * 0.35}" fill="#ffffff" opacity="0.18" />
          </g>
        `).join('\n')}
        ${veins}
        <circle cx="${centerX}" cy="${groundY - height * 0.28}" r="5" fill="${adjustColorBrightness(pigment, 60)}" stroke="#ffffff" stroke-width="0.8" />
        <circle cx="${centerX}" cy="${groundY - height * 0.28}" r="2" fill="#ffffff" />
      `;
    }

    case 'Spire': {
      const spireH = height * 0.62;
      const spireBaseW = width * 0.11;
      const spireTopW = width * 0.025;
      const topY = groundY - spireH;

      const rings = [];
      const numRings = 9;
      for (let r = 0; r < numRings; r++) {
        const t = r / numRings;
        rings.push({ y: groundY - spireH * t, w: spireBaseW * (1 - t * 0.7) });
      }

      let quills = '';
      for (let q = 1; q < numRings; q++) {
        const ring = rings[q];
        const qLen = (1 - (q / numRings) * 0.6) * width * 0.12;
        quills += `
          <line x1="${centerX - ring.w}" y1="${ring.y}" x2="${centerX - ring.w - qLen}" y2="${ring.y - 6}" stroke="${pigmentLight}" stroke-width="1.2" stroke-linecap="round" />
          <line x1="${centerX + ring.w}" y1="${ring.y}" x2="${centerX + ring.w + qLen}" y2="${ring.y - 6}" stroke="${pigmentLight}" stroke-width="1.2" stroke-linecap="round" />
        `;
      }

      return `
        <polygon points="${centerX - spireBaseW * 1.5},${groundY + 3} ${centerX + spireBaseW * 1.5},${groundY + 3} ${centerX + spireBaseW},${groundY - 10} ${centerX - spireBaseW},${groundY - 10}" fill="url(#${uniqueId}_stipe)" />
        <polygon points="${centerX - spireBaseW},${groundY} ${centerX + spireBaseW},${groundY} ${centerX + spireTopW},${topY} ${centerX - spireTopW},${topY}" fill="url(#${uniqueId}_stipe)" />
        <polygon points="${centerX},${groundY} ${centerX + spireBaseW},${groundY} ${centerX + spireTopW},${topY} ${centerX},${topY}" fill="rgba(0,0,0,0.3)" />
        ${rings.map((ring) => `<ellipse cx="${centerX}" cy="${ring.y}" rx="${ring.w * 1.05}" ry="2.2" fill="${pigmentVibrant}" stroke="${stipeHighlight}" stroke-width="0.6" />`).join('\n')}
        ${quills}
        <ellipse cx="${centerX}" cy="${topY - 8}" rx="6" ry="10" fill="url(#${uniqueId}_plume)" opacity="0.8" />
        <ellipse cx="${centerX}" cy="${topY - 20}" rx="10" ry="14" fill="url(#${uniqueId}_plume)" opacity="0.5" />
        <ellipse cx="${centerX}" cy="${topY - 34}" rx="15" ry="18" fill="url(#${uniqueId}_plume)" opacity="0.25" />
        <circle cx="${centerX}" cy="${topY}" r="2" fill="#ffffff" />
      `;
    }

    case 'Mat': {
      const matLayers = [
        { cx: centerX, cy: groundY + 1, rx: width * 0.42, ry: height * 0.08, fill: adjustColorBrightness(pigment, -50) },
        { cx: centerX, cy: groundY - 4, rx: width * 0.38, ry: height * 0.07, fill: pigmentDark },
        { cx: centerX + width * 0.03, cy: groundY - 9, rx: width * 0.32, ry: height * 0.065, fill: pigment },
        { cx: centerX - width * 0.04, cy: groundY - 14, rx: width * 0.25, ry: height * 0.055, fill: pigmentVibrant },
        { cx: centerX, cy: groundY - 18, rx: width * 0.17, ry: height * 0.045, fill: pigmentLight },
      ];

      const cups = [
        { cx: centerX - width * 0.18, cy: groundY - 6, r: 4.5 },
        { cx: centerX + width * 0.14, cy: groundY - 8, r: 5.0 },
        { cx: centerX - width * 0.05, cy: groundY - 16, r: 4.0 },
        { cx: centerX + width * 0.08, cy: groundY - 14, r: 3.5 },
      ];

      return `
        ${matLayers.map((l) => `
          <ellipse cx="${l.cx}" cy="${l.cy}" rx="${l.rx}" ry="${l.ry}" fill="${l.fill}" stroke="${stipeHighlight}" stroke-width="0.5" />
          <ellipse cx="${l.cx}" cy="${l.cy - l.ry * 0.3}" rx="${l.rx * 0.85}" ry="${l.ry * 0.5}" fill="#ffffff" opacity="0.08" />
        `).join('\n')}
        ${cups.map((c) => `
          <circle cx="${c.cx}" cy="${c.cy}" r="${c.r}" fill="${stipeBase}" stroke="${stipeHighlight}" stroke-width="0.8" />
          <circle cx="${c.cx}" cy="${c.cy}" r="${c.r * 0.7}" fill="${adjustColorBrightness(pigment, 50)}" />
          <circle cx="${c.cx}" cy="${c.cy}" r="${c.r * 0.3}" fill="#ffffff" opacity="0.85" />
        `).join('\n')}
      `;
    }

    case 'Kelp': {
      const holdfastW = width * 0.14;
      const kelpNodes = 8;
      let stipeD = `M ${centerX} ${groundY}`;
      const stipePoints: { x: number; y: number }[] = [{ x: centerX, y: groundY }];

      for (let k = 1; k <= kelpNodes; k++) {
        const t = k / kelpNodes;
        const sy = groundY - height * 0.65 * t;
        const wave = Math.sin(t * Math.PI * 3.5) * width * 0.14;
        stipePoints.push({ x: centerX + wave, y: sy });
      }

      for (let p = 1; p < stipePoints.length; p++) {
        const prev = stipePoints[p - 1];
        const curr = stipePoints[p];
        const midY = (prev.y + curr.y) / 2;
        stipeD += ` Q ${prev.x} ${midY} ${curr.x} ${curr.y}`;
      }

      let bladdersAndRibbons = '';
      for (let b = 1; b < stipePoints.length; b++) {
        const pt = stipePoints[b];
        const side = b % 2 === 0 ? 1 : -1;
        const rLen = width * 0.18 * (1 - (b / kelpNodes) * 0.3);
        const rEnd = pt.x + side * rLen;
        const rMidX = pt.x + side * (rLen * 0.6);
        const rMidY = pt.y - 12;

        bladdersAndRibbons += `
          <circle cx="${pt.x}" cy="${pt.y}" r="3.2" fill="${adjustColorBrightness(pigment, 50)}" stroke="${pigmentDark}" stroke-width="0.8" />
          <circle cx="${pt.x - 0.8}" cy="${pt.y - 0.8}" r="1.0" fill="#ffffff" opacity="0.8" />
          <path d="M ${pt.x} ${pt.y} Q ${rMidX} ${rMidY} ${rEnd} ${pt.y - 18} Q ${rMidX} ${rMidY - 6} ${pt.x} ${pt.y - 3} Z" fill="url(#${uniqueId}_pigment)" opacity="0.75" />
        `;
      }

      return `
        <rect x="0" y="0" width="${width}" height="${height}" fill="url(#${uniqueId}_caustic)" opacity="0.15" />
        <path d="M ${centerX - holdfastW} ${groundY + 4} Q ${centerX} ${groundY - 12} ${centerX + holdfastW} ${groundY + 4} Z" fill="url(#${uniqueId}_stipe)" />
        <path d="M ${centerX - holdfastW * 0.8} ${groundY + 2} Q ${centerX - 5} ${groundY - 6} ${centerX} ${groundY}" stroke="${stipeHighlight}" stroke-width="1.2" fill="none" />
        <path d="M ${centerX + holdfastW * 0.8} ${groundY + 2} Q ${centerX + 5} ${groundY - 6} ${centerX} ${groundY}" stroke="${stipeHighlight}" stroke-width="1.2" fill="none" />
        <path d="${stipeD}" stroke="url(#${uniqueId}_stipe)" stroke-width="2.5" fill="none" stroke-linecap="round" />
        ${bladdersAndRibbons}
      `;
    }
  }
}
