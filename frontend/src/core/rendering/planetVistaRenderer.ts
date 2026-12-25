/**
 * Zook Astro — Panoramic Planetary Horizon & Cloud-Top Vista Canvas Renderer
 *
 * Rendering layer: pure 2D Canvas vista renderer decoupled from React UI.
 */
import { RealisticPlanetBody } from '../data/starSystemData';
import { RealisticMoon, RealisticStarNode, RealisticHydrosphere } from '../../types/astrophysics';
import { clamp, hash3 } from '../math/mathUtils';
import { fbm3D, ridgedFbm3D } from './planetPortraitRenderer';

export interface PlanetVistaRenderParams {
  planet: RealisticPlanetBody;
  moon?: RealisticMoon | null;
  isMoon: boolean;
  pClass: string;
  hydro: RealisticHydrosphere | null;
  gases: Record<string, number>;
  pBar: number | null;
  Tsurf: number;
  Teq: number;
  iceF: number;
  gasF: number;
  tilt: number;
  spinState: string;
  rings: string | null;
  sudarsky: string | null;
  isTidallyLockedPlanet: boolean;
  isGasOrFluidEnvelope: boolean;
  worldSeed: number;
  primaryStar?: RealisticStarNode;
  stars: RealisticStarNode[];
  starRgb: [number, number, number];
  solvent: string | null;
  hasBio: boolean;
  covPct: number;
  moonIndex: number;
}

export function renderPlanetHorizonVistaToCanvas(
  vCanvas: HTMLCanvasElement,
  params: PlanetVistaRenderParams
): void {
  const {
    planet, moon, isMoon, pClass, hydro, gases, pBar, Tsurf, Teq, iceF, gasF,
    tilt, spinState, rings, sudarsky, isTidallyLockedPlanet, isGasOrFluidEnvelope,
    worldSeed, primaryStar, stars, starRgb, solvent, hasBio, covPct, moonIndex
  } = params;
  void hydro; void gases; void Teq; void iceF; void gasF; void tilt; void spinState;
  void moonIndex; void hasBio; void covPct; void pClass; void rings; void starRgb;
    if (vCanvas) {
      const ctx = vCanvas.getContext('2d');
      if (ctx) {
        const W = vCanvas.width;
        const H = vCanvas.height;
        const horizonY = Math.round(H * 0.56);

        // 1. Sky Gradient based on atmosphere pressure & gas chemistry
        const hasSky = pBar === null || pBar > 0.004;
        let zenithCol = '#050811';
        let midSkyCol = '#0d192b';
        let horizonCol = '#1e3a5f';

        if (!hasSky) {
          zenithCol = '#02040a';
          midSkyCol = '#050914';
          horizonCol = '#0f172a';
        } else if (solvent === 'H2SO4' || pClass.includes('Venusian')) {
          zenithCol = '#3f3812';
          midSkyCol = '#786b1e';
          horizonCol = '#caba48';
        } else if (solvent === 'SO2') {
          zenithCol = '#3b280a';
          midSkyCol = '#855814';
          horizonCol = '#eab308';
        } else if (solvent === 'NH3-H2O') {
          zenithCol = '#161238';
          midSkyCol = '#3b2e7e';
          horizonCol = '#8b7ae8';
        } else if (solvent === 'CH4-C2H6' || pClass.includes('Titan')) {
          zenithCol = '#2b1808';
          midSkyCol = '#6e3f14';
          horizonCol = '#d98836';
        } else if (solvent === 'CO2') {
          zenithCol = '#0c292b';
          midSkyCol = '#1d585c';
          horizonCol = '#4db6ac';
        } else if (solvent === 'Silicate Magma' || pClass.includes('Molten') || Tsurf >= 800) {
          zenithCol = '#2a0804';
          midSkyCol = '#6e180b';
          horizonCol = '#f97316';
        } else if (isTidallyLockedPlanet) {
          // Eternal terminator sunset/twilight sky on tidally-locked worlds!
          zenithCol = '#09152b';
          midSkyCol = '#4c1d4b';
          horizonCol = '#f59e0b';
        } else if (hasBio) {
          zenithCol = '#09254a';
          midSkyCol = '#1b649c';
          horizonCol = '#7dd3fc';
        } else if (pBar !== null && pBar < 0.15) {
          zenithCol = '#1c1210';
          midSkyCol = '#4a2c24';
          horizonCol = '#9c634f';
        }

        const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
        skyGrad.addColorStop(0, zenithCol);
        skyGrad.addColorStop(0.55, midSkyCol);
        skyGrad.addColorStop(1, horizonCol);
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, W, horizonY);

        // Stars in upper sky (stronger on the anti-stellar nightside half of tidally-locked worlds!)
        const starVis = !hasSky ? 1.0 : clamp(1.0 - Math.log10(1 + (pBar || 10)) * 0.45, 0.18, 0.92);
        for (let si = 0; si < 95; si++) {
          const sx = hash3(si, 11, 1, worldSeed) * W;
          const sy = hash3(si, 23, 2, worldSeed) * (horizonY * 0.78);
          const nightBoost = isTidallyLockedPlanet ? clamp((sx / W) * 1.35, 0.3, 1.25) : 1.0;
          const sa = starVis * nightBoost * (1 - sy / horizonY) * 0.85;
          if (sa > 0.08) {
            ctx.fillStyle = `rgba(240, 248, 255, ${clamp(sa, 0, 1).toFixed(2)})`;
            ctx.fillRect(sx, sy, 1.4, 1.4);
          }
        }

        // Render Host Star(s) in the sky: on tidally-locked worlds, pinned low on the terminator horizon!
        const apparentSunRad = clamp(
          14 * Math.sqrt(Math.max(0.08, primaryStar?.radius || 1) / Math.max(0.08, planet.a)),
          6,
          44
        );
        const sunX = isTidallyLockedPlanet ? W * 0.22 : W * 0.26;
        const sunY = isTidallyLockedPlanet
          ? horizonY - apparentSunRad * 0.45
          : H * 0.22;
        const sunHalo = ctx.createRadialGradient(
          sunX,
          sunY,
          apparentSunRad * 0.2,
          sunX,
          sunY,
          apparentSunRad * 3.8
        );
        sunHalo.addColorStop(0, '#ffffff');
        sunHalo.addColorStop(0.28, primaryStar?.colorHex || '#fff4e6');
        sunHalo.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = sunHalo;
        ctx.beginPath();
        ctx.arc(sunX, sunY, apparentSunRad * 3.8, 0, Math.PI * 2);
        ctx.fill();

        // Companion binary/trinary stars in the sky!
        stars
          .filter((s) => s !== primaryStar)
          .forEach((compStar, cIdx) => {
            const cxSky = sunX + 58 + cIdx * 42;
            const cySky = Math.min(horizonY - 14, sunY - 12 + (cIdx % 2) * 22);
            const cRad = clamp(apparentSunRad * 0.55, 4, 18);
            const cHalo = ctx.createRadialGradient(cxSky, cySky, 1, cxSky, cySky, cRad * 3);
            cHalo.addColorStop(0, '#ffffff');
            cHalo.addColorStop(0.35, compStar.colorHex);
            cHalo.addColorStop(1, 'rgba(255,255,255,0)');
            ctx.fillStyle = cHalo;
            ctx.beginPath();
            ctx.arc(cxSky, cySky, cRad * 3, 0, Math.PI * 2);
            ctx.fill();
          });

        // If viewing a Moon: draw the giant Host Planet looming in the sky!
        if (isMoon && moon) {
          const hostX = W * 0.74;
          const hostY = H * 0.24;
          const hostAppRad = clamp((380 / Math.max(4, moon.a_Rp)) * 1.4, 22, 68);
          ctx.save();
          if (planet.rings) {
            ctx.strokeStyle = 'rgba(226, 232, 240, 0.42)';
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.ellipse(hostX, hostY, hostAppRad * 1.85, hostAppRad * 0.35, -0.28, 0, Math.PI * 2);
            ctx.stroke();
          }
          const hGrad = ctx.createRadialGradient(
            hostX - hostAppRad * 0.35,
            hostY - hostAppRad * 0.3,
            hostAppRad * 0.1,
            hostX,
            hostY,
            hostAppRad
          );
          hGrad.addColorStop(0, planet.gasFrac > 0.05 ? '#c4b5fd' : '#38bdf8');
          hGrad.addColorStop(0.7, '#1e293b');
          hGrad.addColorStop(1, '#020617');
          ctx.fillStyle = hGrad;
          ctx.beginPath();
          ctx.arc(hostX, hostY, hostAppRad, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (planet.rings) {
          ctx.save();
          ctx.strokeStyle = 'rgba(226, 232, 240, 0.28)';
          ctx.lineWidth = 14;
          ctx.beginPath();
          ctx.arc(W * 0.85, horizonY + 110, 220, Math.PI * 1.05, Math.PI * 1.68);
          ctx.stroke();
          ctx.restore();
        }

        // If Gas Giant / Ice Giant / Supercritical Fluid World (No solid/liquid surface!):
        if (isGasOrFluidEnvelope) {
          for (let layer = 0; layer < 4; layer++) {
            const baseY = horizonY - 12 + layer * 28;
            ctx.beginPath();
            ctx.moveTo(0, H);
            for (let x = 0; x <= W; x += 6) {
              const n = fbm3D(x * 0.012, layer * 3.1, 0, worldSeed + 701 + layer * 31, 4);
              const y = baseY + (n - 0.5) * 44;
              ctx.lineTo(x, y);
            }
            ctx.lineTo(W, H);
            ctx.lineTo(0, H);
            ctx.closePath();

            const cShade = 1 - layer * 0.18;
            if (pClass.includes('Supercritical')) {
              ctx.fillStyle = `rgba(${Math.round(38 * cShade)}, ${Math.round(
                148 * cShade
              )}, ${Math.round(192 * cShade)}, 0.92)`;
            } else if (sudarsky === 'I') {
              ctx.fillStyle = `rgba(${Math.round(218 * cShade)}, ${Math.round(
                162 * cShade
              )}, ${Math.round(98 * cShade)}, 0.92)`;
            } else if (sudarsky === 'V') {
              ctx.fillStyle = `rgba(${Math.round(212 * cShade)}, ${Math.round(
                74 * cShade
              )}, ${Math.round(32 * cShade)}, 0.92)`;
            } else {
              ctx.fillStyle = `rgba(${Math.round(98 * cShade)}, ${Math.round(
                156 * cShade
              )}, ${Math.round(224 * cShade)}, 0.92)`;
            }
            ctx.fill();
          }
          return;
        }

        // Solid / Liquid Surface Horizon Vista:
        // Distant mountain range silhouette along the horizon (with towering nightside glacier on tidally-locked eyeball worlds!)
        ctx.beginPath();
        ctx.moveTo(0, horizonY + 10);
        for (let x = 0; x <= W; x += 4) {
          const mHeight =
            covPct >= 100 && !isTidallyLockedPlanet
              ? 0
              : ridgedFbm3D(x * 0.014, 1.5, 0, worldSeed + 809, 4) *
                (isTidallyLockedPlanet && x > W * 0.55 ? 64 : 48);
          ctx.lineTo(x, horizonY - mHeight);
        }
        ctx.lineTo(W, H);
        ctx.lineTo(0, H);
        ctx.closePath();
        ctx.fillStyle =
          isTidallyLockedPlanet && Tsurf < 420
            ? '#93c5fd'
            : iceF >= 0.25
            ? '#6488a4'
            : solvent === 'H2SO4' || solvent === 'SO2'
            ? '#574c29'
            : solvent === 'CH4-C2H6'
            ? '#5c3d1e'
            : '#3b2f2f';
        ctx.fill();

        // Foreground Ground / Liquid Sea Basin
        const seaColors: Record<string, [string, string]> = {
          H2O: ['#0ea5e9', '#0369a1'],
          'H2O + NaCl-MgSO4 Brine': ['#0284c7', '#0c4a6e'],
          'H2O + Perchlorate-Cl Brine': ['#06b6d4', '#164e63'],
          'H2O + CO2': ['#0ea5e9', '#0f766e'],
          'NH3-H2O': ['#818cf8', '#3730a3'],
          'CH4-C2H6': ['#d97706', '#451a03'],
          CO2: ['#2dd4bf', '#115e59'],
          SO2: ['#facc15', '#854d0e'],
          H2SO4: ['#a3e635', '#3f6212'],
          'Silicate Magma': ['#fb923c', '#9a3412'],
        };

        if (covPct > 0 && solvent && seaColors[solvent]) {
          const [topSea, botSea] = seaColors[solvent];
          const seaGrad = ctx.createLinearGradient(0, horizonY, 0, H);
          seaGrad.addColorStop(0, topSea);
          seaGrad.addColorStop(1, botSea);
          ctx.fillStyle = seaGrad;
          ctx.fillRect(0, horizonY, W, H - horizonY);

          // Specular starlight wave reflections on the liquid sea
          ctx.fillStyle =
            solvent === 'Silicate Magma'
              ? 'rgba(254, 240, 138, 0.55)'
              : 'rgba(255, 255, 255, 0.28)';
          for (let wy = horizonY + 3; wy < H; wy += 4) {
            const prog = (wy - horizonY) / (H - horizonY);
            const spread = 12 + prog * 68;
            const wx = sunX + (hash3(wy, 7, 3, worldSeed) - 0.5) * spread;
            const ww = 8 + prog * 34;
            ctx.fillRect(wx - ww / 2, wy, ww, 1.5);
          }

          // If mixed solid + liquid surface (covPct < 100) OR tidally-locked terminator shore, draw coastal cliffs/glacier!
          if (covPct < 99 || isTidallyLockedPlanet) {
            const landShare = clamp((100 - covPct) / 100, 0.08, 0.95);
            ctx.beginPath();
            if (isTidallyLockedPlanet) {
              // Nightside glacier / basalt shelf encroaching from the right (anti-stellar side)
              ctx.moveTo(W, horizonY - 8);
              for (let y = horizonY - 8; y <= H; y += 5) {
                const prog = (y - horizonY) / (H - horizonY);
                const coastN = fbm3D(y * 0.03, 2.2, 0, worldSeed + 919, 3);
                const shoreX = W * (1.0 - (0.28 + prog * 0.22 + (coastN - 0.5) * 0.14));
                ctx.lineTo(shoreX, y);
              }
              ctx.lineTo(W, H);
            } else {
              ctx.moveTo(0, horizonY - 8);
              for (let y = horizonY - 8; y <= H; y += 5) {
                const prog = (y - horizonY) / (H - horizonY);
                const coastN = fbm3D(y * 0.03, 2.2, 0, worldSeed + 919, 3);
                const shoreX = W * (landShare * 0.85 + prog * (1.0 - landShare * 0.65) * 0.25 + (coastN - 0.5) * 0.14);
                ctx.lineTo(shoreX, y);
              }
              ctx.lineTo(0, H);
            }
            ctx.closePath();

            ctx.fillStyle =
              solvent === 'Silicate Magma' || Tsurf >= 800
                ? '#1c1917'
                : hasBio && solvent === 'NH3-H2O'
                ? '#581c87'
                : hasBio
                ? (primaryStar?.Teff || 5778) < 3900
                  ? '#3b1d4a'
                  : '#166534'
                : isTidallyLockedPlanet && Tsurf < 420
                ? '#dbeafe'
                : iceF >= 0.25
                ? '#94a3b8'
                : '#443730';
            ctx.fill();
          }
        } else {
          // Dry or Ice-Shell Surface Foreground
          const groundGrad = ctx.createLinearGradient(0, horizonY, 0, H);
          if (iceF >= 0.25) {
            groundGrad.addColorStop(0, '#93c5fd');
            groundGrad.addColorStop(1, '#1e3a5f');
          } else {
            groundGrad.addColorStop(0, '#78553a');
            groundGrad.addColorStop(1, '#291d14');
          }
          ctx.fillStyle = groundGrad;
          ctx.fillRect(0, horizonY, W, H - horizonY);
        }
      }
    }
}
