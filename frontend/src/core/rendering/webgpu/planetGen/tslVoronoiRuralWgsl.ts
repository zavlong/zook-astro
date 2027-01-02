/**
 * Zook Astro — Pure Native WGSL Tile-Scoped Rural Zone Shader (`wgslFn`)
 *
 * Renders procedural Agriculture (1), Mining/Extraction (2), and Solar/Energy (3)
 * rural surface zones strictly inside Voronoi tiles that actually contain those
 * districts, clipped cleanly against tile boundaries and land coastlines.
 * Matches `tslAtlasPlanetWgslHelpers.ts` aesthetics with zero global sprawl.
 */

import { wgslFn } from 'three/tsl';
import { typedWgslFn } from '../tslCompat';

type WgslFnIncludeParam = NonNullable<Parameters<typeof wgslFn>[1]>[number];

function incOf(fn: unknown): WgslFnIncludeParam {
  return ((fn as { functionNode?: WgslFnIncludeParam }).functionNode ?? fn) as WgslFnIncludeParam;
}

const ruralHash31Fn = wgslFn(`
  fn ruralHash31(p: vec3<f32>) -> f32 {
    return fract(sin(dot(p, vec3<f32>(127.1, 311.7, 74.7))) * 43758.5453123);
  }
`);

const ruralNoise3DFn = wgslFn(
  `
  fn ruralNoise3D(p: vec3<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let u = f * f * (vec3<f32>(3.0) - f * 2.0);
    let n000 = ruralHash31(i);
    let n100 = ruralHash31(i + vec3<f32>(1.0, 0.0, 0.0));
    let n010 = ruralHash31(i + vec3<f32>(0.0, 1.0, 0.0));
    let n110 = ruralHash31(i + vec3<f32>(1.0, 1.0, 0.0));
    let n001 = ruralHash31(i + vec3<f32>(0.0, 0.0, 1.0));
    let n101 = ruralHash31(i + vec3<f32>(1.0, 0.0, 1.0));
    let n011 = ruralHash31(i + vec3<f32>(0.0, 1.0, 1.0));
    let n111 = ruralHash31(i + vec3<f32>(1.0, 1.0, 1.0));
    let nx00 = mix(n000, n100, u.x);
    let nx10 = mix(n010, n110, u.x);
    let nx01 = mix(n001, n101, u.x);
    let nx11 = mix(n011, n111, u.x);
    return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
  }
  `,
  [incOf(ruralHash31Fn)]
);

const ruralFbm3DFn = wgslFn(
  `
  fn ruralFbm3D(p: vec3<f32>) -> f32 {
    let o0 = ruralNoise3D(p) * 0.5;
    let o1 = ruralNoise3D(p * 2.03 + vec3<f32>(5.3, 1.7, 9.2)) * 0.25;
    let o2 = ruralNoise3D(p * 4.12 + vec3<f32>(11.1, 7.4, 3.8)) * 0.125;
    return (o0 + o1 + o2) / 0.875;
  }
  `,
  [incOf(ruralNoise3DFn)]
);

const ruralVoronoi3DFn = wgslFn(
  `
  fn ruralVoronoi3D(p: vec3<f32>) -> vec3<f32> {
    let ip = floor(p);
    let fp = fract(p);
    var d1: f32 = 1e9;
    var d2: f32 = 1e9;
    var id1: f32 = 0.0;
    var id2: f32 = 0.0;
    for (var dz: i32 = -1; dz <= 1; dz = dz + 1) {
      for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
        for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
          let off = vec3<f32>(f32(dx), f32(dy), f32(dz));
          let cell = ip + off;
          let jx = 0.12 + ruralHash31(cell + vec3<f32>(1.1, 2.3, 3.7)) * 0.76;
          let jy = 0.12 + ruralHash31(cell + vec3<f32>(5.9, 1.7, 4.3)) * 0.76;
          let jz = 0.12 + ruralHash31(cell + vec3<f32>(2.9, 7.1, 6.1)) * 0.76;
          let dist = length(off + vec3<f32>(jx, jy, jz) - fp);
          let cid = ruralHash31(cell + vec3<f32>(13.7, 9.2, 4.1));
          if (dist < d1) {
            d2 = d1; id2 = id1; d1 = dist; id1 = cid;
          } else if (dist < d2) {
            d2 = dist; id2 = cid;
          }
        }
      }
    }
    return vec3<f32>(id1, clamp(d2 - d1, 0.0, 1.0), id2);
  }
  `,
  [incOf(ruralHash31Fn)]
);

/**
 * Evaluates tile-scoped rural & urban ground overlay (`rgba`):
 * - `siteDir`: unit sphere vector of owning Voronoi tile anchor (centers city grids/beltways)
 * - `meta4`: (ruralKind [0=none,1=agri,2=mine,3=solar,4=urban,5=industrial], edgeDistRad, elev, seaLevel)
 * - `cfg4`:  (hasOcean [0/1], pxFoot, displayLayerF, seedF)
 * - `lit4`:  (ndl [0..1], nightMask [0..1], _pad, _pad)
 */
export const wgslEvalTileRural = typedWgslFn<'vec4'>(
  `
  fn evalTileRural(
    p: vec3<f32>,
    siteDir: vec3<f32>,
    meta4: vec4<f32>,
    cfg4: vec4<f32>,
    lit4: vec4<f32>
  ) -> vec4<f32> {
    let ruralKind = meta4.x;
    let displayLayerF = cfg4.z;
    if (ruralKind < 0.5 || displayLayerF >= 1.5) {
      return vec4<f32>(0.0);
    }

    let edgeDist = meta4.y;
    let elev = meta4.z;
    let seaLevel = meta4.w;
    let hasOcean = cfg4.x;
    let pxFoot = cfg4.y;
    let seedF = cfg4.w;
    let ndl = lit4.x;
    let nightMask = lit4.y;

    let landMask = select(1.0, smoothstep(seaLevel, seaLevel + 0.010, elev), hasOcean > 0.5);
    let innerTile = smoothstep(0.001, 0.011, edgeDist);
    if (landMask <= 0.005 || innerTile <= 0.005) {
      return vec4<f32>(0.0);
    }

    let isBiomeLayer = displayLayerF > 0.5 && displayLayerF < 1.5;
    let vorFade = 1.0 - smoothstep(0.004, 0.022, pxFoot);
    var rgb = vec3<f32>(0.0);
    var glow = vec3<f32>(0.0);
    var alpha = 0.0;

    if (ruralKind >= 3.5) {
      // Urbanized tiles: 4 = Metropolis (University / Data Center), 5 = Industrial / Launch Complex
      let isInd = ruralKind >= 4.5;
      let upRef = select(vec3<f32>(0.0, 1.0, 0.0), vec3<f32>(1.0, 0.0, 0.0), abs(siteDir.y) > 0.92);
      let east0 = normalize(cross(upRef, siteDir));
      let north0 = cross(siteDir, east0);
      let tileSeed = ruralHash31(siteDir * 17.3 + vec3<f32>(seedF * 0.071, 3.1, 7.9));
      let angOff = tileSeed * 6.2831853;
      let ca = cos(angOff);
      let sa = sin(angOff);
      let east = east0 * ca + north0 * sa;
      let north = north0 * ca - east0 * sa;

      let dp = p - siteDir;
      let tx = dot(dp, east);
      let ty = dot(dp, north);
      let dC = length(vec2<f32>(tx, ty));
      let ang = atan2(ty, tx);

      // Organic metropolitan sprawl concentrated around siteDir, feathered with arterial fingers
      let sprawlN = ruralFbm3D(p * 19.0 + vec3<f32>(seedF * 0.043 + 1.9, 4.7, 2.3));
      let spokeMod = 0.78 + 0.22 * cos(ang * select(6.0, 4.0, isInd) + tileSeed * 4.0);
      let outerR = select(0.095, 0.072, isInd) * spokeMod;
      let foot = (1.0 - smoothstep(outerR * 0.42, outerR * 1.18, dC)) * smoothstep(0.18, 0.56, sprawlN + (1.0 - dC / max(0.02, outerR)) * 0.42);
      let coreM = 1.0 - smoothstep(select(0.014, 0.012, isInd), select(0.042, 0.032, isInd), dC);
      let covU = clamp(max(foot, coreM), 0.0, 1.0) * landMask * innerTile;
      if (covU <= 0.01) {
        return vec4<f32>(0.0);
      }

      if (isBiomeLayer) {
        rgb = select(vec3<f32>(0.62, 0.64, 0.70), vec3<f32>(0.52, 0.55, 0.60), isInd);
        alpha = covU * 0.88;
      } else {
        // Multi-scale street grid + city blocks
        let gridFreq = select(175.0, 130.0, isInd);
        let gu = fract(tx * gridFreq);
        let gv = fract(ty * gridFreq);
        let blockId = ruralHash31(vec3<f32>(floor(tx * gridFreq), floor(ty * gridFreq), tileSeed * 91.0));
        let stLine = max(
          1.0 - smoothstep(0.04, 0.14, min(gu, 1.0 - gu)),
          1.0 - smoothstep(0.04, 0.14, min(gv, 1.0 - gv))
        );
        // Coarse arterial grid
        let artFreq = select(58.0, 44.0, isInd);
        let au = fract(tx * artFreq);
        let av = fract(ty * artFreq);
        let artGrid = max(
          1.0 - smoothstep(0.02, 0.085, min(au, 1.0 - au)),
          1.0 - smoothstep(0.02, 0.085, min(av, 1.0 - av))
        );

        // Radial arterial avenues & concentric beltways
        let radDist = abs(sin(ang * select(4.0, 3.0, isInd) + tileSeed * 2.0)) * dC;
        let radialRoad = (1.0 - smoothstep(0.0009, 0.0028, radDist)) * (1.0 - smoothstep(0.006, 0.115, dC));
        let ringA = 1.0 - smoothstep(0.0008, 0.0026, abs(dC - select(0.028, 0.022, isInd)));
        let ringB = 1.0 - smoothstep(0.0008, 0.0024, abs(dC - select(0.056, 0.044, isInd)));
        let roadMask = clamp(max(max(radialRoad, max(ringA, ringB)), max(artGrid * 0.85, stLine * 0.65 * vorFade)), 0.0, 1.0);

        // City block roofs (high-rise glass/steel downtown, mid-rise concrete suburbs, occasional parks)
        let parkMask = select(step(0.86, blockId) * (1.0 - coreM * 0.85), 0.0, isInd);
        let roofBase = select(
          mix(vec3<f32>(0.36, 0.38, 0.42), vec3<f32>(0.64, 0.66, 0.70), smoothstep(0.15, 0.85, blockId)),
          mix(vec3<f32>(0.30, 0.33, 0.38), vec3<f32>(0.54, 0.56, 0.60), smoothstep(0.15, 0.85, blockId)),
          isInd
        );
        let coreTint = select(vec3<f32>(0.72, 0.76, 0.82), vec3<f32>(0.58, 0.53, 0.48), isInd);
        var blkCol = mix(roofBase, coreTint, coreM * 0.55);
        blkCol = mix(blkCol, vec3<f32>(0.24, 0.36, 0.22), parkMask * 0.75);

        let asphalt = vec3<f32>(0.13, 0.15, 0.19);
        rgb = mix(blkCol, asphalt, roadMask * 0.78);

        // Crisp warm night city lights along downtown core, blocks, beltways, and arterials
        let winN = ruralNoise3D(p * 260.0 + vec3<f32>(seedF * 0.17, 2.3, 4.9));
        let winSpark = smoothstep(0.38, 0.84, winN) * (1.0 - parkMask * 0.85);
        let litCore = mix(vec3<f32>(1.0, 0.82, 0.48), vec3<f32>(1.0, 0.94, 0.78), coreM);
        let litInd = mix(vec3<f32>(1.0, 0.68, 0.30), vec3<f32>(0.45, 0.86, 1.0), smoothstep(0.62, 0.95, blockId) * 0.55);
        let litTone = select(litCore, litInd, isInd);
        let roadGlow = clamp(max(radialRoad, max(ringA, ringB)) * 0.9 + artGrid * 0.55, 0.0, 1.0);
        let glowAmp = coreM * 0.95 + foot * 0.52 * winSpark + roadGlow * 0.72;
        glow = litTone * glowAmp * nightMask * 0.92;
        alpha = clamp(covU * 0.92 + roadGlow * landMask * innerTile * 0.45, 0.0, 0.95);
      }

      let litGainU = select(0.10 + ndl * 1.16, 0.68 + ndl * 0.36, isBiomeLayer);
      return vec4<f32>(rgb * litGainU + glow, clamp(alpha, 0.0, 1.0));
    }

    let patchN = ruralFbm3D(p * 11.0 + vec3<f32>(seedF * 0.031 + 3.7, 2.3, 5.1));
    let patchMask = smoothstep(0.22, 0.62, patchN);
    let cov = patchMask * landMask * innerTile;
    if (cov <= 0.01) {
      return vec4<f32>(0.0);
    }

    if (ruralKind < 1.5) {
      // 1 = Agriculture: olive / gold / pasture / fallow patchwork fields + hedges
      if (isBiomeLayer) {
        rgb = vec3<f32>(0.72, 0.66, 0.29);
      } else {
        var fCol = vec3<f32>(0.55, 0.52, 0.26);
        if (vorFade > 0.01) {
          let vor = ruralVoronoi3D(p * 95.0 + vec3<f32>(seedF * 0.017, 0.0, 0.0));
          var fb = mix(vec3<f32>(0.54, 0.53, 0.24), vec3<f32>(0.68, 0.59, 0.27), smoothstep(0.15, 0.85, vor.x));
          fb = mix(fb, vec3<f32>(0.44, 0.50, 0.24), smoothstep(0.62, 0.92, vor.z) * 0.55);
          fb = mix(fb, vec3<f32>(0.55, 0.47, 0.30), (1.0 - smoothstep(0.05, 0.26, vor.x)) * 0.55);
          fb = mix(fCol, fb, vorFade);
          let hedge = 1.0 - smoothstep(0.0, 0.14, vor.y);
          fCol = mix(fb, vec3<f32>(0.29, 0.35, 0.19), hedge * 0.28 * vorFade);
        }
        rgb = fCol;
        let r1 = ruralNoise3D(p * 145.0 + vec3<f32>(seedF * 0.11, 2.7, 5.1));
        let r2 = ruralNoise3D(p * 320.0 + vec3<f32>(4.3, seedF * 0.19, 8.2));
        let rp = smoothstep(0.72, 0.92, r1 * 0.55 + r2 * 0.45);
        glow = vec3<f32>(1.0, 0.84, 0.52) * (rp * rp * 0.28) * nightMask;
      }
      alpha = cov * 0.88;
    } else if (ruralKind < 2.5) {
      // 2 = Mining / Extraction: rust & slate terraced open-pit quarry benches
      if (isBiomeLayer) {
        rgb = vec3<f32>(0.61, 0.40, 0.27);
      } else {
        var qCol = vec3<f32>(0.42, 0.31, 0.25);
        if (vorFade > 0.01) {
          let vor = ruralVoronoi3D(p * 85.0 + vec3<f32>(seedF * 0.029, 1.3, 0.0));
          let terr = abs(fract(vor.y * 5.0) - 0.5) * 2.0;
          let qBase = mix(vec3<f32>(0.30, 0.28, 0.27), vec3<f32>(0.54, 0.34, 0.22), smoothstep(0.18, 0.85, vor.x));
          qCol = mix(qBase, mix(vec3<f32>(0.21, 0.17, 0.15), qBase * 1.14, smoothstep(0.25, 0.78, terr)), vorFade * 0.85);
        }
        rgb = qCol;
        let m1 = ruralNoise3D(p * 165.0 + vec3<f32>(seedF * 0.13, 4.1, 2.3));
        let m2 = ruralNoise3D(p * 350.0 + vec3<f32>(3.1, seedF * 0.21, 6.5));
        let mp = smoothstep(0.66, 0.88, m1 * 0.52 + m2 * 0.48);
        glow = vec3<f32>(1.0, 0.68, 0.34) * (mp * mp * 0.52) * nightMask;
      }
      alpha = cov * 0.90;
    } else {
      // 3 = Solar / Energy: cobalt & obsidian photovoltaic arrays with bus-bar borders
      if (isBiomeLayer) {
        rgb = vec3<f32>(0.12, 0.23, 0.38);
      } else {
        var sCol = vec3<f32>(0.07, 0.14, 0.25);
        if (vorFade > 0.01) {
          let vor = ruralVoronoi3D(p * 95.0 + vec3<f32>(seedF * 0.037, 2.1, 0.7));
          let sBase = mix(vec3<f32>(0.04, 0.07, 0.13), vec3<f32>(0.08, 0.16, 0.30), smoothstep(0.12, 0.85, vor.x));
          let sSlate = mix(sBase, vec3<f32>(0.11, 0.21, 0.36), smoothstep(0.58, 0.94, vor.z) * 0.55);
          sCol = mix(sCol, sSlate, vorFade);
          let busBorder = 1.0 - smoothstep(0.0, 0.11, vor.y);
          sCol = mix(sCol, vec3<f32>(0.24, 0.30, 0.38), busBorder * 0.45 * vorFade);
        }
        rgb = sCol + vec3<f32>(0.06, 0.12, 0.20) * pow(max(0.0, ndl), 4.0);
        let s1 = ruralNoise3D(p * 160.0 + vec3<f32>(seedF * 0.15, 2.1, 6.7));
        let s2 = ruralNoise3D(p * 340.0 + vec3<f32>(5.3, seedF * 0.19, 1.9));
        let sp = smoothstep(0.68, 0.90, s1 * 0.54 + s2 * 0.46);
        let sGlowCol = mix(vec3<f32>(0.25, 0.82, 1.0), vec3<f32>(1.0, 0.78, 0.32), 0.25);
        glow = sGlowCol * (sp * sp * 0.48) * nightMask;
      }
      alpha = cov * 0.92;
    }

    let litGain = select(0.06 + ndl * 1.18, 0.65 + ndl * 0.38, isBiomeLayer);
    let finalRgb = rgb * litGain + glow;
    return vec4<f32>(finalRgb, clamp(alpha, 0.0, 1.0));
  }
  `,
  [incOf(ruralFbm3DFn), incOf(ruralVoronoi3DFn), incOf(ruralNoise3DFn)]
);
