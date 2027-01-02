/**
 * Zook Astro — Frustum-Forward Horizon 3DGS LOD & Dual-Octave PBR Mip Helpers
 *
 * Pure deterministic TypeScript math mirrored by WGSL shaders so scatter windows
 * anchor forward from the camera's lower lens edge toward the horizon rather than
 * forming a small circle around the Overview orbit target.
 */

export interface FrustumForwardAnchorOptions {
  cameraMode: 'first-person' | 'overview';
  camEastM: number;
  camNorthM: number;
  orbitTargetEastM: number;
  orbitTargetNorthM: number;
  camHeightAboveGroundM: number;
  lookDirLocal: readonly [number, number, number];
  orbitPitchRad: number;
  fovRad: number;
  scatterRadiusM: number;
  snapStepM?: number;
}

export interface ScatterAnchorResult {
  eastM: number;
  northM: number;
  shiftDistM: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(lo: number, hi: number, x: number): number {
  const t = clamp((x - lo) / Math.max(1e-6, hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Computes a quantized planet-anchored `(eastM, northM)` scatter center pushed forward
 * from the camera so 3DGS flora/rocks cover from the bottom edge of the lens toward
 * the distant horizon.
 *
 * - First-Person: shifted `+0.54 * R` forward (`~0.46 R` behind, `~1.54 R` ahead).
 * - Overview: computes ground intersection of the lower camera frustum edge and places
 *   the near rim just ahead of it, clamped within `2,800 m` of the orbit target so the
 *   window remains inside high-res clipmap Rings `0..8`.
 */
export function computeFrustumForwardScatterAnchor(
  opts: FrustumForwardAnchorOptions
): ScatterAnchorResult {
  const snapStepM = opts.snapStepM ?? 32;
  const R = Math.max(100, opts.scatterRadiusM);

  const fx = opts.lookDirLocal[0];
  const fn = -opts.lookDirLocal[2];
  const fLen = Math.hypot(fx, fn);
  const dirE = fLen > 1e-4 ? fx / fLen : 0;
  const dirN = fLen > 1e-4 ? fn / fLen : 1;

  let rawE: number;
  let rawN: number;

  if (opts.cameraMode === 'overview') {
    const botPitch = Math.min(Math.PI * 0.48, Math.max(0.12, opts.orbitPitchRad) + opts.fovRad * 0.5);
    const camAlt = Math.max(0, opts.camHeightAboveGroundM);
    const dNearGround = Math.max(0, camAlt / Math.tan(botPitch));
    const dCenter = dNearGround + R * 0.72;
    const candE = opts.camEastM + dirE * dCenter;
    const candN = opts.camNorthM + dirN * dCenter;

    // Keep scatter window inside high-resolution clipmap Rings 0..8 around the orbit target.
    const maxOffset = 2800;
    const offE = candE - opts.orbitTargetEastM;
    const offN = candN - opts.orbitTargetNorthM;
    const offLen = Math.hypot(offE, offN);
    if (offLen > maxOffset) {
      const s = maxOffset / offLen;
      rawE = opts.orbitTargetEastM + offE * s;
      rawN = opts.orbitTargetNorthM + offN * s;
    } else {
      rawE = candE;
      rawN = candN;
    }
  } else {
    const fpShift = R * 0.54;
    rawE = opts.camEastM + dirE * fpShift;
    rawN = opts.camNorthM + dirN * fpShift;
  }

  const eastM = Math.round(rawE / snapStepM) * snapStepM;
  const northM = Math.round(rawN / snapStepM) * snapStepM;
  const shiftDistM = Math.hypot(eastM - opts.camEastM, northM - opts.camNorthM);

  return { eastM, northM, shiftDistM };
}

export interface DualOctavePbrWeights {
  fineMip: number;
  fineW: number;
  macroMip: number;
  macroW: number;
  anyW: number;
}

/**
 * CPU mirror of the mean-normalized dual-octave hardware PBR mipmap schedule
 * shared between `terrainPatch.wgsl` and `terrainGroundCommon.wgsl`.
 */
export function evalDualOctavePbrWeightsCpu(distM: number): DualOctavePbrWeights {
  const d = Math.max(0, distM);
  const fineMip = clamp(Math.log2(Math.max(1, d * 0.22)), 0, 8);
  const fineW = 1 - smoothstep(75, 380, d);
  const macroMip = clamp(Math.log2(Math.max(1, d * 0.048)), 0, 8);
  const macroW = smoothstep(24, 110, d) * (1 - smoothstep(1000, 2800, d));
  return {
    fineMip,
    fineW,
    macroMip,
    macroW,
    anyW: Math.max(fineW, macroW),
  };
}
