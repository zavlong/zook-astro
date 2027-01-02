/**
 * Zook Astro — Specialized 3D Volumetric Field Builders:
 *   - `sector-hii` (`morphology = 5`): Localized wispy 3D H-II clouds & dark
 *     carved Bok dust ribbons with NO solid floor slab (~70% open dark space).
 *   - `galaxy-disk` (`morphology = 6`): Thin logarithmic spiral arms, dark
 *     trailing inner-edge dust lanes, glowing core bulge, and all 7 Zook Astro
 *     galaxy morphologies (`spiral`, `barred-spiral`, `ring`, `elliptical`,
 *     `lenticular`, `irregular`, `empty`).
 */

import type { Node } from 'three/webgpu';
import {
  If,
  abs,
  atan,
  clamp,
  cos,
  exp,
  float,
  int,
  length,
  log,
  max,
  pow,
  sin,
  smoothstep,
  vec3,
} from 'three/tsl';

export interface SpaceBakeUniformsLike {
  uSeed: { value: number };
  uBlob0: Node<'vec4'>;
  uBlob1: Node<'vec4'>;
  uBlob2: Node<'vec4'>;
  uBlob3: Node<'vec4'>;
  uGalaxy0: Node<'vec4'>;
  uGalaxy1: Node<'vec4'>;
}

export interface FieldOutputs {
  rho: Node<'float'>;
  xi: Node<'float'>;
  sdf: Node<'float'>;
  temp: Node<'float'>;
}

/**
 * Localized 3D H-II emission lobes + dark carved Bok dust ribbons (`morphology = 5`).
 * Zero floor slab — clear dark space between clouds keeps stars/hyperlanes razor sharp.
 */
export function buildSectorHiiField(
  p: Node<'vec3'>,
  pw: Node<'vec3'>,
  fbm: Node<'float'>,
  ridged: Node<'float'>,
  dustPits: Node<'float'>,
  nMacro: Node<'vec4'>,
  nMid: Node<'vec4'>,
  nHi: Node<'vec4'>,
  u: SpaceBakeUniformsLike,
  out: FieldOutputs
): void {
  const rhoVar = out.rho as ReturnType<typeof float>;
  const xiVar = out.xi as ReturnType<typeof float>;
  const sdfVar = out.sdf as ReturnType<typeof float>;
  const tempVar = out.temp as ReturnType<typeof float>;

  const totalIon = float(0.0).toVar();
  const totalDust = float(0.0).toVar();
  const totalTempW = float(0.0).toVar();
  const tempSum = float(0.0).toVar();
  const hasAnyBlob = float(0.0).toVar();

  const evalLobe = (
    center: Node<'vec3'>,
    weight: Node<'float'>,
    radiusXZ: number,
    heightScale: number,
    tempBias: number
  ) => {
    const dp = pw.sub(center).toConst();
    const scaled = vec3(dp.x.div(float(radiusXZ)), dp.y.mul(float(heightScale)), dp.z.div(float(radiusXZ))).toConst();
    const dist = length(scaled).toConst();
    const wispNoise = fbm.mul(0.56).add(ridged.mul(0.44)).toConst();
    const env = smoothstep(float(1.18), float(0.18), dist.add(wispNoise.sub(0.48).mul(0.68))).toConst();
    const coreGlow = exp(dist.mul(dist).mul(-2.8)).mul(weight).toConst();
    const filament = env.mul(pow(clamp(ridged, 0.0, 1.0), float(1.55))).mul(weight).toConst();

    totalIon.addAssign(coreGlow.mul(0.38).add(filament.mul(0.95)));
    totalTempW.addAssign(coreGlow.add(filament));
    tempSum.addAssign(coreGlow.add(filament).mul(float(tempBias)));

    // Dark Bok dust filaments curling along outer edges & mid-clefts
    const dustRibbon = env
      .mul(smoothstep(0.44, 0.78, nMid.g.mul(0.58).add(nHi.b.mul(0.42))))
      .mul(smoothstep(0.12, 0.55, dist))
      .mul(weight)
      .toConst();
    totalDust.addAssign(dustRibbon.mul(2.85));
  };

  // Seeded sector nebula blob anchors (if provided)
  const addAnchor = (b: SpaceBakeUniformsLike['uBlob0'], tempBias: number) => {
    If(b.w.greaterThan(0.02), () => {
      hasAnyBlob.assign(1.0);
      evalLobe(b.xyz, b.w, 0.42, 1.75, tempBias);
    });
  };
  addAnchor(u.uBlob0, 0.85);
  addAnchor(u.uBlob1, 0.42);
  addAnchor(u.uBlob2, 0.65);
  addAnchor(u.uBlob3, 0.28);

  // Fallback for ambient / unseeded sectors: 3 separated subtle wisps, vast clear space
  If(hasAnyBlob.lessThan(0.5), () => {
    evalLobe(vec3(-0.42, 0.04, -0.26), float(0.65), 0.36, 2.0, 0.72);
    evalLobe(vec3(0.38, -0.06, 0.28), float(0.60), 0.34, 2.1, 0.34);
    evalLobe(vec3(0.08, 0.08, -0.44), float(0.48), 0.30, 2.2, 0.55);
  });

  // Thin vertical plane fade keeps sectors crisp from Oblique/Top without covering stars
  const slabFade = exp(p.y.mul(p.y).mul(-5.8)).toConst();
  // Gently erode dust cores with porous pits so bright stars sparkle cleanly
  const carvedDust = max(0.0, totalDust.sub(dustPits.mul(0.28))).mul(slabFade).toConst();
  const wispyIon = totalIon.mul(float(0.62).add(nMacro.r.mul(0.52))).mul(slabFade).toConst();

  rhoVar.assign(carvedDust);
  xiVar.assign(wispyIon);
  sdfVar.assign(clamp(float(0.38).sub(wispyIon.mul(0.42)), -0.35, 0.65));
  tempVar.assign(clamp(tempSum.div(max(totalTempW, float(0.001))), 0.0, 1.0));
}

/**
 * Thin 3D Volumetric Galactic Disk across all 7 morphologies (`morphology = 6`).
 */
export function buildGalaxyDiskField(
  p: Node<'vec3'>,
  pw: Node<'vec3'>,
  fbm: Node<'float'>,
  ridged: Node<'float'>,
  dustPits: Node<'float'>,
  nMacro: Node<'vec4'>,
  nMid: Node<'vec4'>,
  nHi: Node<'vec4'>,
  u: SpaceBakeUniformsLike,
  out: FieldOutputs
): void {
  const rhoVar = out.rho as ReturnType<typeof float>;
  const xiVar = out.xi as ReturnType<typeof float>;
  const sdfVar = out.sdf as ReturnType<typeof float>;
  const tempVar = out.temp as ReturnType<typeof float>;

  const morphId = u.uGalaxy0.x.toConst(); // 0=spiral,1=barred,2=ring,3=ellip,4=lent,5=irreg,6=empty
  const armCount = max(float(2.0), u.uGalaxy0.y).toConst();
  const armWinding = max(float(0.35), u.uGalaxy0.z).toConst();
  const armWidth = clamp(u.uGalaxy0.w, 0.45, 2.2).toConst();
  const armStrength = clamp(u.uGalaxy1.x, 0.2, 2.0).toConst();
  const coreFrac = clamp(u.uGalaxy1.y, 0.08, 0.42).toConst();
  const densityScale = clamp(u.uGalaxy1.z, 0.15, 2.0).toConst();
  const seedPhase = u.uGalaxy1.w.toConst();

  const rXZ = length(vec3(p.x, 0.0, p.z)).toConst();
  const theta = atan(p.z, p.x).toConst();
  const absY = abs(p.y).toConst();

  // Realistic galactic vertical profile (razor-thin disk + warm oblate central bulge)
  const hDisk = float(0.055).add(exp(rXZ.mul(-4.8)).mul(0.14)).toConst();
  const diskVert = exp(absY.div(hDisk).mul(absY.div(hDisk)).mul(-1.85)).toConst();
  const bulgeVert = exp(absY.div(float(0.19)).mul(absY.div(float(0.19))).mul(-1.7)).toConst();
  const radialEnv = smoothstep(float(0.96), float(0.16), rXZ).toConst();

  const coreBulge = exp(rXZ.div(coreFrac.mul(1.22)).mul(rXZ.div(coreFrac.mul(1.22))).mul(-2.2))
    .mul(bulgeVert)
    .toConst();

  const gasOut = float(0.0).toVar();
  const dustOut = float(0.0).toVar();
  const tempOut = float(0.5).toVar();

  // Winding logarithmic spiral arms (shared by spiral & barred-spiral)
  const warpAng = fbm.sub(0.5).mul(0.75).add(nMacro.a.sub(0.5).mul(0.45)).toConst();
  const armArg = armCount
    .mul(theta)
    .sub(armWinding.mul(4.1).mul(log(rXZ.add(0.085))))
    .add(warpAng)
    .add(seedPhase)
    .toConst();
  const armPower = float(2.9).div(armWidth).toConst();
  const armWave = pow(max(0.0, cos(armArg).mul(0.5).add(0.5)), armPower).toConst();

  // Sharp dark dust lanes hugging the concave trailing inner edge of each spiral arm
  const dustPhase = armArg.add(float(0.62)).toConst();
  const dustLaneRaw = pow(max(0.0, cos(dustPhase).mul(0.5).add(0.5)), float(4.2)).toConst();
  const dustSpurs = dustLaneRaw
    .mul(float(0.38).add(pow(clamp(ridged, 0.0, 1.0), float(1.4)).mul(1.25)))
    .mul(smoothstep(coreFrac.mul(0.45), coreFrac.mul(1.25), rXZ))
    .mul(smoothstep(0.92, 0.28, rXZ))
    .toConst();

  // 0: Grand Design Spiral
  If(morphId.lessThan(float(0.5)), () => {
    const h2Knots = pow(max(0.0, nMid.g.mul(0.65).add(nHi.r.mul(0.35))), float(2.4)).toConst();
    const armGas = armWave
      .mul(armStrength)
      .mul(float(0.42).add(fbm.mul(0.62)).add(h2Knots.mul(1.1)))
      .mul(radialEnv)
      .mul(smoothstep(0.04, 0.18, rXZ))
      .toConst();
    gasOut.assign(coreBulge.mul(1.32).add(armGas.mul(diskVert)));
    dustOut.assign(dustSpurs.mul(diskVert).mul(3.9));
    tempOut.assign(clamp(coreBulge.mul(1.25).add(smoothstep(0.75, 0.18, rXZ).mul(0.42)).sub(h2Knots.mul(0.28)), 0.0, 1.0));
  })
    // 1: Barred Spiral
    .ElseIf(morphId.lessThan(float(1.5)), () => {
      const barX = p.x.mul(cos(seedPhase)).sub(p.z.mul(sin(seedPhase))).toConst();
      const barZ = p.x.mul(sin(seedPhase)).add(p.z.mul(cos(seedPhase))).toConst();
      const bar = exp(barZ.mul(barZ).mul(-52.0)).mul(smoothstep(0.44, 0.10, abs(barX))).mul(diskVert).toConst();
      const outerMask = smoothstep(0.24, 0.42, rXZ).toConst();
      const outerArms = armWave.mul(outerMask).mul(radialEnv).mul(armStrength).mul(float(0.55).add(ridged.mul(0.85))).toConst();
      const barDust = exp(barZ.sub(0.04).mul(barZ.sub(0.04)).mul(-110.0)).mul(smoothstep(0.38, 0.08, abs(barX))).mul(diskVert).toConst();
      gasOut.assign(coreBulge.mul(1.25).add(bar.mul(0.85)).add(outerArms.mul(diskVert)));
      dustOut.assign(dustSpurs.mul(outerMask).add(barDust.mul(0.85)).mul(diskVert).mul(3.6));
      tempOut.assign(clamp(coreBulge.mul(1.2).add(bar.mul(0.65)).add(float(0.18)), 0.0, 1.0));
    })
    // 2: Ring Galaxy
    .ElseIf(morphId.lessThan(float(2.5)), () => {
      const dRing = abs(rXZ.sub(float(0.56).add(fbm.sub(0.5).mul(0.08)))).toConst();
      const outerRing = exp(dRing.mul(dRing).mul(-85.0)).mul(float(0.55).add(ridged.mul(1.1))).mul(diskVert).toConst();
      const innerDust = exp(rXZ.sub(0.44).mul(rXZ.sub(0.44)).mul(-130.0)).mul(ridged).mul(diskVert).toConst();
      gasOut.assign(coreBulge.mul(1.2).add(outerRing.mul(1.15)));
      dustOut.assign(innerDust.mul(4.2));
      tempOut.assign(clamp(coreBulge.mul(1.2).add(smoothstep(0.65, 0.45, rXZ).mul(0.2)), 0.0, 1.0));
    })
    // 3: Elliptical
    .ElseIf(morphId.lessThan(float(3.5)), () => {
      const rEll = length(vec3(p.x, p.y.mul(1.45), p.z)).toConst();
      const spheroid = exp(rEll.mul(rEll).mul(-6.2)).mul(float(0.82).add(fbm.mul(0.28))).toConst();
      gasOut.assign(spheroid.mul(1.18));
      dustOut.assign(float(0.0));
      tempOut.assign(clamp(smoothstep(0.75, 0.08, rEll).mul(0.9).add(0.15), 0.0, 1.0));
    })
    // 4: Lenticular
    .ElseIf(morphId.lessThan(float(4.5)), () => {
      const smoothDisk = exp(rXZ.mul(rXZ).mul(-3.2)).mul(diskVert).toConst();
      const dustRing = exp(rXZ.sub(0.38).mul(rXZ.sub(0.38)).mul(-140.0)).mul(exp(absY.mul(absY).mul(-240.0))).toConst();
      gasOut.assign(coreBulge.mul(1.28).add(smoothDisk.mul(0.46)));
      dustOut.assign(dustRing.mul(3.4));
      tempOut.assign(clamp(coreBulge.mul(1.15).add(0.28), 0.0, 1.0));
    })
    // 5: Irregular
    .ElseIf(morphId.lessThan(float(5.5)), () => {
      const clumps = pow(max(0.0, fbm.mul(0.62).add(ridged.mul(0.38))), float(1.75)).toConst();
      const irregEnv = smoothstep(0.88, 0.20, length(vec3(pw.x, pw.y.mul(1.9), pw.z))).toConst();
      gasOut.assign(clumps.mul(irregEnv).mul(1.25));
      dustOut.assign(smoothstep(0.42, 0.78, dustPits).mul(irregEnv).mul(2.8));
      tempOut.assign(clamp(fbm.mul(0.75).add(0.15), 0.0, 1.0));
    })
    // 6: Empty
    .Else(() => {
      gasOut.assign(0.0);
      dustOut.assign(0.0);
    });

  // Suppress noise far above/below the disk plane
  const verticalCutoff = smoothstep(float(0.68), float(0.22), absY).toConst();
  rhoVar.assign(max(0.0, dustOut.mul(densityScale).mul(verticalCutoff)));
  xiVar.assign(max(0.0, gasOut.mul(densityScale).mul(verticalCutoff).mul(0.78)));
  sdfVar.assign(float(0.65)); // Smooth volumetric disk — zero thin-sheet ribbon lines
  tempVar.assign(tempOut);
}

// Keep `int` imported clean if needed by callers
export { int };
