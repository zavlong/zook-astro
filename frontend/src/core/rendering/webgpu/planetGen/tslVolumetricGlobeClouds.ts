/**
 * Zook Astro — True 3D Volumetric Raymarched Orbital Globe Clouds (WebGPU + WebGL2)
 *
 * Replaces discrete 450k orbital cloud splats with a continuous spherical-shell
 * Perlin-Worley raymarcher (`R_INNER = 1.007`, `R_OUTER = 1.015`):
 *   - 0 ms worker startup, ~0 MB VRAM, zero sorting overhead
 *   - Analytical ray-sphere intersection with screen-space IGN jitter & empty-space skip
 *   - 4-step Beer-Lambert sun-march + multi-scatter + powder effect + eclipse darkening
 *   - Dual-lobe Henyey-Greenstein silver linings, golden-crimson terminator sunsets,
 *     companion binary-star scatter, and planetary ring shadows
 *   - Premultiplied-alpha compositing over both Hybrid meshes & Full 2DGS relief globes
 */

import * as THREE from 'three';
import { MeshBasicNodeMaterial } from 'three/webgpu';
import {
  Break, Continue, Fn, If, Loop, cameraPosition, clamp, dot, exp, float,
  fract, int, length, max, min, mix, modelNormalMatrix, modelWorldMatrixInverse,
  normalize, positionLocal, positionWorld, pow, screenCoordinate, select,
  smoothstep, sqrt, step, vec2, vec3, vec4,
} from 'three/tsl';
import type Node from 'three/src/nodes/core/Node.js';
import { matRef } from '../tslCompat';
import { loadCubeAtlasTexel } from '../splats/gslGlobeSurfaceRelief';
import { evalOrbitalRingShadow } from '../splats/gslGlobeRingShadow';
import { evalOrbitalCloudMacro, rotY3, worley3Fast } from './tslGlobeCloudField';
import {
  evalOrbitalCyclonesAtDir,
  prepareOrbitalCyclones,
  type PreparedCycloneSlot,
} from './tslGlobeCyclones';
import type { PlanetParams } from './planetParams';
import type { PlanetVisualPalette } from './planetParamsBuilder';

export const VOLUMETRIC_CLOUD_R_INNER = 1.007;
export const VOLUMETRIC_CLOUD_R_OUTER = 1.015;
export const VOLUMETRIC_CLOUD_THICKNESS = VOLUMETRIC_CLOUD_R_OUTER - VOLUMETRIC_CLOUD_R_INNER;

export interface TSLVolCloudValueRef<T> {
  value: T;
}

export interface TSLVolumetricGlobeCloudsHandle {
  material: MeshBasicNodeMaterial;
  uniforms: {
    hasAtlas: TSLVolCloudValueRef<number>;
    cloudColor: TSLVolCloudValueRef<THREE.Color>;
    atmoColor: TSLVolCloudValueRef<THREE.Color>;
    starColor: TSLVolCloudValueRef<THREE.Color>;
    lightDir: TSLVolCloudValueRef<THREE.Vector3>;
    lightDir2: TSLVolCloudValueRef<THREE.Vector3>;
    starColor2: TSLVolCloudValueRef<THREE.Vector3>;
    ringShadowParams: TSLVolCloudValueRef<THREE.Vector4>;
    ringAxis: TSLVolCloudValueRef<THREE.Vector3>;
    cloudCoverage: TSLVolCloudValueRef<number>;
    opacity: TSLVolCloudValueRef<number>;
    time: TSLVolCloudValueRef<number>;
    cloudDriftY: TSLVolCloudValueRef<number>;
    solidRadius: TSLVolCloudValueRef<number>;
    steps: TSLVolCloudValueRef<number>;
  };
  applyAtlasLayers: (
    layers: readonly [number, number, number, number, number, number],
    params: PlanetParams,
    palette: PlanetVisualPalette
  ) => void;
  applyBody: (params: PlanetParams, palette: PlanetVisualPalette) => void;
  dispose: () => void;
}

export interface TSLVolumetricGlobeCloudsOptions {
  atlasTexture: THREE.DataArrayTexture | null;
  faceLayers?: readonly [number, number, number, number, number, number];
  params?: PlanetParams;
  palette?: PlanetVisualPalette;
  cloudCoverage?: number;
  lightDir?: THREE.Vector3;
  starColorHex?: string;
  opacity?: number;
  hasAtlas?: boolean;
  isWorldLight?: boolean;
  solidRadius?: number;
  steps?: number;
}

function makeRef<T>(ud: Record<string, unknown>, key: string): TSLVolCloudValueRef<T> {
  return {
    get value(): T { return ud[key] as T; },
    set value(v: T) { ud[key] = v; },
  };
}

function hgPhase(cosT: Node<'float'>, g: number): Node<'float'> {
  const g2 = g * g;
  const denom = max(float(0.04), float(1.0 + g2).sub(cosT.mul(2.0 * g)));
  return float(1.0 - g2).div(pow(denom, 1.5));
}

function sampleShellDensity(
  atlasTexture: THREE.DataArrayTexture | null,
  bodyDir: Node<'vec3'>,
  cDir: Node<'vec3'>,
  hFrac: Node<'float'>,
  cov: Node<'float'>,
  seedShift: Node<'float'>,
  bandFactor: Node<'float'>,
  timeSec: Node<'float'>,
  isLocked: Node<'float'>,
  shroudW: Node<'float'>,
  hasAtlas: Node<'float'>,
  uLayers0: Node<'vec4'>,
  uLayers1: Node<'vec4'>,
  cyclones: readonly PreparedCycloneSlot[],
  detailed: boolean
): Node<'float'> {
  const macro = evalOrbitalCloudMacro(cDir, seedShift, bandFactor, timeSec, isLocked, shroudW, detailed).toVar();
  if (atlasTexture) {
    If(hasAtlas.greaterThan(0.5), () => {
      const aCol = clamp(loadCubeAtlasTexel(atlasTexture, cDir, uLayers0, uLayers1).a, 0.0, 1.0);
      macro.assign(clamp(macro.mul(mix(float(0.58), float(1.36), aCol)), 0.0, 1.0));
    });
  }

  // Blend ocean-born poleward hurricanes softly into surrounding decks with pinhole eye & towering CDO/eyewall.
  const cyc = evalOrbitalCyclonesAtDir(cyclones, bodyDir, seedShift, detailed);
  const baseMacro = macro.mul(cyc.eyeCarve);
  macro.assign(clamp(baseMacro.add(cyc.density.mul(float(1.0).sub(baseMacro.mul(0.65)))), 0.0, 1.0));

  // Cumulus / storm deck (0.04..0.82) with variable tower height
  const towerH = clamp(mix(float(0.48), float(0.86), smoothstep(0.32, 0.85, macro)).add(cyc.towerBoost), 0.45, 0.97);
  const cumProf = smoothstep(0.02, 0.16, hFrac).mul(float(1.0).sub(smoothstep(towerH.mul(0.46), towerH, hFrac)));
  const cumThresh = mix(float(0.76), float(0.22), cov);
  const cumRaw = smoothstep(cumThresh.sub(0.09), min(float(0.99), cumThresh.add(0.36)), macro).toVar();

  if (detailed) {
    const wBillow = worley3Fast(cDir.mul(22.0).add(vec3(0.0, hFrac.mul(3.4), seedShift.mul(1.8))));
    const erode = float(1.0).sub(wBillow).mul(mix(float(0.18), float(0.38), hFrac)).mul(float(1.0).sub(cumRaw.mul(0.55)));
    cumRaw.assign(clamp(cumRaw.sub(erode).add(wBillow.mul(0.12).mul(hFrac)), 0.0, 1.0));
  }
  const cumDens = cumRaw.mul(cumProf);

  // High wispy cirrus veil (0.70..0.98)
  const cirProf = smoothstep(0.68, 0.82, hFrac).mul(float(1.0).sub(smoothstep(0.90, 0.99, hFrac)));
  const cirDens = smoothstep(mix(float(0.82), float(0.36), cov), float(0.98), macro).mul(cirProf).mul(0.44);

  // Venusian / Titan super-rotating global multi-deck shroud
  const shroudProf = smoothstep(0.05, 0.25, hFrac).mul(float(1.0).sub(smoothstep(0.75, 0.98, hFrac)));
  const shroudDens = macro.mul(shroudProf).mul(1.55);

  const normalDens = max(cumDens.mul(mix(float(1.25), float(1.75), cov)), cirDens);
  return mix(normalDens, shroudDens, shroudW);
}

const atlasVolCloudCache = new WeakMap<THREE.DataArrayTexture, Node<'vec4'>>();
let fallbackVolCloudNode: Node<'vec4'> | null = null;

function buildVolCloudNode(atlasTexture: THREE.DataArrayTexture | null): Node<'vec4'> {
  return Fn(() => {
    const uLayers0 = matRef('userData.layers0', 'vec4');
    const uLayers1 = matRef('userData.layers1', 'vec4');
    const uHasAtlas = matRef('userData.hasAtlas', 'float');
    const uCloudColor = matRef('userData.cloudColor', 'color');
    const uAtmoColor = matRef('userData.atmoColor', 'color');
    const uStarColor = matRef('userData.starColor', 'color');
    const uLightDir = matRef('userData.lightDir', 'vec3');
    const uLightDir2 = matRef('userData.lightDir2', 'vec3');
    const uStarColor2 = matRef('userData.starColor2', 'vec3');
    const uRingShadowParams = matRef('userData.ringShadowParams', 'vec4');
    const uRingAxis = matRef('userData.ringAxis', 'vec3');
    const uIsWorldLight = matRef('userData.isWorldLight', 'float');
    const uCloudCoverage = matRef('userData.cloudCoverage', 'float');
    const uOpacity = matRef('userData.opacity', 'float');
    const uTime = matRef('userData.time', 'float');
    const uCloudDriftY = matRef('userData.cloudDriftY', 'float');
    const uPlanetSeedF = matRef('userData.planetSeedF', 'float');
    const uBandFactor = matRef('userData.bandFactor', 'float');
    const uIsLocked = matRef('userData.isLocked', 'float');
    const uSeaLevel = matRef('userData.seaLevel', 'float');
    const uHasLiquid = matRef('userData.hasLiquid', 'float');
    const uSolidRadius = matRef('userData.solidRadius', 'float');
    const uSteps = matRef('userData.steps', 'float');

    const cov = clamp(uCloudCoverage, 0.0, 1.0);
    const outCol = vec4(0.0).toVar();

    If(cov.greaterThan(float(0.008)).and(uOpacity.greaterThan(float(0.005))), () => {
      const ro = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.toConst();
      const rd = normalize(positionLocal.sub(ro)).toConst();
      const b = dot(ro, rd);
      const ro2 = dot(ro, ro);

      // Outer shell intersection (R_OUTER = 1.048)
      const discOut = b.mul(b).sub(ro2.sub(VOLUMETRIC_CLOUD_R_OUTER * VOLUMETRIC_CLOUD_R_OUTER));
      If(discOut.greaterThan(float(0.0)), () => {
        const sOut = sqrt(discOut);
        const tOut0 = max(float(0.0), b.negate().sub(sOut));
        const tOut1 = b.negate().add(sOut);

        // Inner shell (R_INNER = 1.016) & solid planet occluder (`uSolidRadius`)
        const discIn = b.mul(b).sub(ro2.sub(VOLUMETRIC_CLOUD_R_INNER * VOLUMETRIC_CLOUD_R_INNER));
        const discSolid = b.mul(b).sub(ro2.sub(uSolidRadius.mul(uSolidRadius)));
        const hitsSolid = discSolid.greaterThan(float(0.0)).and(b.negate().sub(sqrt(max(float(0.0), discSolid))).greaterThan(float(0.0)));
        const tIn0 = b.negate().sub(sqrt(max(float(0.0), discIn)));
        const tSolidHit = b.negate().sub(sqrt(max(float(0.0), discSolid)));
        const tNearStop = min(tOut1, max(tOut0, mix(tSolidHit, tIn0, step(float(0.0), discIn))));
        const tEnd = select(hitsSolid, tNearStop, tOut1).toConst();

        const pathLen = min(float(0.055), tEnd.sub(tOut0)).toConst();
        If(pathLen.greaterThan(float(0.001)), () => {
          const stepsF = clamp(uSteps, 8.0, 24.0);
          const stepsI = int(stepsF.add(0.5));
          const dt = pathLen.div(stepsF).toConst();
          const ign = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
          const tCur = tOut0.add(ign.mul(dt)).toVar();

          // Smooth grazing limb fade eliminates floating bright rings at outer silhouette.
          const hitNorm = normalize(ro.add(rd.mul(tOut0)));
          const limbSoft = smoothstep(float(0.02), float(0.28), max(float(0.0), dot(hitNorm, rd.negate()))).toConst();

          const worldL = normalize(mix(uLightDir, uLightDir.sub(positionWorld), uIsWorldLight)).toConst();
          const localL = normalize(modelWorldMatrixInverse.mul(vec4(worldL, 0.0)).xyz).toConst();
          const worldL2 = normalize(uLightDir2).toConst();
          const localL2 = normalize(modelWorldMatrixInverse.mul(vec4(worldL2, 0.0)).xyz).toConst();

          const seedShift = uPlanetSeedF.mul(0.013);
          const shroudW = smoothstep(0.88, 0.96, cov);
          const starTint = mix(vec3(1.0), vec3(uStarColor), 0.28);

          const cyclones = prepareOrbitalCyclones({
            atlasTexture,
            probeDir: hitNorm,
            uLayers0,
            uLayers1,
            hasAtlas: uHasAtlas,
            seaLevel: uSeaLevel,
            hasLiquid: uHasLiquid,
            cloudCoverage: cov,
            seedShift,
            bandFactor: uBandFactor,
            timeSec: uTime,
            isLocked: uIsLocked,
            shroudW,
          });

          const cosT = dot(rd, localL);
          const silverLobe = pow(max(float(0.0), cosT), 14.0).mul(1.35).add(hgPhase(cosT, 0.72).mul(0.22));
          const cosT2 = dot(rd, localL2);
          const phase2 = pow(max(float(0.0), cosT2), 10.0).mul(0.85);

          const accRgb = vec3(0.0).toVar();
          const trans = float(1.0).toVar();

          Loop({ start: int(0), end: int(24), type: 'int', condition: '<' }, ({ i }) => {
            If(i.greaterThanEqual(stepsI).or(tCur.greaterThanEqual(tEnd)).or(trans.lessThan(float(0.015))), () => {
              Break();
            });
            const pos = ro.add(rd.mul(tCur));
            const r = length(pos);
            const hFrac = r.sub(VOLUMETRIC_CLOUD_R_INNER).div(VOLUMETRIC_CLOUD_THICKNESS);
            If(hFrac.lessThanEqual(float(0.0)).or(hFrac.greaterThanEqual(float(1.0))), () => {
              tCur.addAssign(dt);
              Continue();
            });

            const dir = pos.div(max(r, float(1e-4)));
            const cDir = rotY3(dir, uCloudDriftY);
            const dens = sampleShellDensity(
              atlasTexture, dir, cDir, hFrac, cov, seedShift, uBandFactor, uTime,
              uIsLocked, shroudW, uHasAtlas, uLayers0, uLayers1, cyclones, true
            );
            If(dens.greaterThan(float(0.008)), () => {
              // 4-step sun-march tuned for high-albedo white sunlit cumulus + subtle crevice shadows.
              const tau = float(0.0).toVar();
              const sunOffs = [0.003, 0.007, 0.013, 0.022] as const;
              const sunWs = [0.18, 0.28, 0.38, 0.50] as const;
              for (let j = 0; j < 4; j++) {
                const sp = pos.add(localL.mul(sunOffs[j]));
                const sr = length(sp);
                If(sr.lessThan(uSolidRadius), () => {
                  tau.addAssign(float(2.2));
                }).ElseIf(sr.lessThan(float(VOLUMETRIC_CLOUD_R_OUTER + 0.002)), () => {
                  const sH = clamp(sr.sub(VOLUMETRIC_CLOUD_R_INNER).div(VOLUMETRIC_CLOUD_THICKNESS), 0.0, 1.0);
                  const spDir = sp.div(max(sr, float(1e-4)));
                  const sDir = rotY3(spDir, uCloudDriftY);
                  const sDens = sampleShellDensity(
                    atlasTexture, spDir, sDir, sH, cov, seedShift, uBandFactor, uTime,
                    uIsLocked, shroudW, uHasAtlas, uLayers0, uLayers1, cyclones, false
                  );
                  tau.addAssign(sDens.mul(sunWs[j]));
                });
              }

              const ndlGlobe = dot(dir, localL);
              const dayWrap = smoothstep(float(-0.18), float(0.32), ndlGlobe);
              const termBand = smoothstep(float(-0.20), float(0.04), ndlGlobe)
                .mul(float(1.0).sub(smoothstep(float(0.04), float(0.28), ndlGlobe)));

              // Clouds have single-scattering albedo ~0.999: sunlit tops stay crisp bright white!
              const directBeer = exp(tau.mul(-0.92));
              const multiScatter = exp(tau.mul(-0.24)).mul(0.56);
              const litFactor = clamp(directBeer.mul(0.62).add(multiScatter).add(hFrac.mul(0.18)), 0.0, 1.25);

              const worldDir = normalize(modelNormalMatrix.mul(dir));
              const ringMul = evalOrbitalRingShadow(worldDir, worldL, uRingAxis, uRingShadowParams);

              const shroudTint = mix(vec3(0.78, 0.70, 0.56), vec3(1.10), smoothstep(0.35, 0.90, hFrac));
              const baseTop = vec3(uCloudColor).mul(mix(vec3(mix(float(0.98), float(1.26), hFrac)), shroudTint, shroudW));
              const litTop = baseTop.mul(starTint);
              const shadowBase = vec3(uCloudColor).mul(mix(vec3(0.46, 0.53, 0.66), vec3(uAtmoColor).mul(0.72), 0.25));
              const shadowCol = mix(vec3(0.05, 0.07, 0.12), shadowBase, dayWrap);
              const directCol = mix(shadowCol, litTop, clamp(litFactor.mul(ringMul), 0.0, 1.0));

              const sunsetCol = vec3(1.38, 0.60, 0.30).mul(starTint).mul(float(1.0).sub(shroudW.mul(0.45)));
              const termCol = mix(directCol, sunsetCol, termBand.mul(float(0.58).sub(hFrac.mul(0.18))).mul(ringMul));

              const edgeTrans = exp(tau.mul(-0.62));
              const silver = mix(starTint.mul(1.1), vec3(1.48, 0.78, 0.36).mul(starTint), termBand.mul(0.72))
                .mul(silverLobe).mul(edgeTrans).mul(dayWrap.mul(0.30).add(termBand.mul(0.85))).mul(ringMul);

              const ndl2 = max(float(0.0), dot(dir, localL2));
              const comp = vec3(uCloudColor).mul(uStarColor2).mul(ndl2.mul(0.78).add(phase2.mul(edgeTrans.mul(0.55).add(0.15))));

              const nightCol = vec3(0.005, 0.008, 0.016).add(vec3(uAtmoColor).mul(0.006));
              const stepCol = mix(nightCol, termCol, dayWrap).add(silver).add(comp);

              const densityGain = mix(float(92.0), float(146.0), shroudW);
              const stepAlpha = float(1.0).sub(exp(dens.mul(dt).mul(densityGain).negate()));
              accRgb.addAssign(stepCol.mul(trans).mul(stepAlpha));
              trans.mulAssign(float(1.0).sub(stepAlpha));
            });

            tCur.addAssign(dt);
          });

          const outAlpha = clamp(float(1.0).sub(trans).mul(clamp(uOpacity, 0.0, 1.0)).mul(limbSoft), 0.0, 1.0);
          outCol.assign(vec4(accRgb.mul(limbSoft), outAlpha));
        });
      });
    });

    return outCol;
  })();
}

function getSharedVolCloudNode(atlasTexture: THREE.DataArrayTexture | null): Node<'vec4'> {
  if (!atlasTexture) {
    if (!fallbackVolCloudNode) fallbackVolCloudNode = buildVolCloudNode(null);
    return fallbackVolCloudNode;
  }
  const cached = atlasVolCloudCache.get(atlasTexture);
  if (cached) return cached;
  const node = buildVolCloudNode(atlasTexture);
  atlasVolCloudCache.set(atlasTexture, node);
  return node;
}

export function createTSLVolumetricGlobeCloudsMaterial(
  options: TSLVolumetricGlobeCloudsOptions
): TSLVolumetricGlobeCloudsHandle {
  const material = new MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.FrontSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendEquationAlpha: THREE.AddEquation,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
  });

  const ud = material.userData;
  const layers = options.faceLayers ?? [0, 1, 2, 3, 4, 5];
  const params = options.params;
  const pal = options.palette;

  ud.layers0 = new THREE.Vector4(layers[0], layers[1], layers[2], layers[3]);
  ud.layers1 = new THREE.Vector4(layers[4], layers[5], 0, 0);
  ud.hasAtlas = options.hasAtlas && options.atlasTexture ? 1.0 : 0.0;
  ud.cloudColor = new THREE.Color(pal?.cloudHex || '#f1f5f9');
  ud.atmoColor = new THREE.Color(pal?.atmoHex || '#60a5fa');
  ud.starColor = new THREE.Color(options.starColorHex || pal?.starColorHex || '#fff4e6');
  ud.lightDir = options.lightDir?.clone() ?? new THREE.Vector3(24, 10, 14);
  ud.lightDir2 = new THREE.Vector3(0, 1, 0);
  ud.starColor2 = new THREE.Vector3(0, 0, 0);
  ud.ringShadowParams = new THREE.Vector4(0, 0, 0, 0);
  ud.ringAxis = new THREE.Vector3(0, 1, 0);
  ud.isWorldLight = options.isWorldLight ? 1.0 : 0.0;
  ud.cloudCoverage = Math.max(0, Math.min(1, options.cloudCoverage ?? pal?.defaultCloudCoverage ?? 0));
  ud.opacity = options.opacity ?? 1.0;
  ud.time = 0.0;
  ud.cloudDriftY = 0.0;
  ud.planetSeedF = ((params?.planetSeed ?? 0) & 0xfff) * 1.0;
  ud.bandFactor = Math.min(1, Math.max(0, ((params?.rotationBands ?? 3.0) - 1) / 8));
  ud.isLocked = (params?.rotationBands ?? 3.0) <= 0.25 ? 1.0 : 0.0;
  ud.seaLevel = params?.seaLevel ?? 0.48;
  ud.hasLiquid = pal?.hasLiquid ? 1.0 : 0.0;
  ud.solidRadius = options.solidRadius ?? 1.001;
  ud.steps = options.steps ?? 18.0;

  material.colorNode = getSharedVolCloudNode(options.atlasTexture);

  const applyBody: TSLVolumetricGlobeCloudsHandle['applyBody'] = (nextParams, nextPal) => {
    (ud.cloudColor as THREE.Color).set(nextPal.cloudHex);
    (ud.atmoColor as THREE.Color).set(nextPal.atmoHex);
    (ud.starColor as THREE.Color).set(nextPal.starColorHex);
    ud.planetSeedF = (nextParams.planetSeed & 0xfff) * 1.0;
    ud.bandFactor = Math.min(1, Math.max(0, (nextParams.rotationBands - 1) / 8));
    ud.isLocked = nextParams.rotationBands <= 0.25 ? 1.0 : 0.0;
    ud.seaLevel = nextParams.seaLevel;
    ud.hasLiquid = nextPal.hasLiquid ? 1.0 : 0.0;
  };

  const applyAtlasLayers: TSLVolumetricGlobeCloudsHandle['applyAtlasLayers'] = (nextLayers, nextParams, nextPal) => {
    (ud.layers0 as THREE.Vector4).set(nextLayers[0], nextLayers[1], nextLayers[2], nextLayers[3]);
    (ud.layers1 as THREE.Vector4).set(nextLayers[4], nextLayers[5], 0, 0);
    applyBody(nextParams, nextPal);
    ud.hasAtlas = options.atlasTexture ? 1.0 : 0.0;
  };

  return {
    material,
    uniforms: {
      hasAtlas: makeRef<number>(ud, 'hasAtlas'),
      cloudColor: makeRef<THREE.Color>(ud, 'cloudColor'),
      atmoColor: makeRef<THREE.Color>(ud, 'atmoColor'),
      starColor: makeRef<THREE.Color>(ud, 'starColor'),
      lightDir: makeRef<THREE.Vector3>(ud, 'lightDir'),
      lightDir2: makeRef<THREE.Vector3>(ud, 'lightDir2'),
      starColor2: makeRef<THREE.Vector3>(ud, 'starColor2'),
      ringShadowParams: makeRef<THREE.Vector4>(ud, 'ringShadowParams'),
      ringAxis: makeRef<THREE.Vector3>(ud, 'ringAxis'),
      cloudCoverage: makeRef<number>(ud, 'cloudCoverage'),
      opacity: makeRef<number>(ud, 'opacity'),
      time: makeRef<number>(ud, 'time'),
      cloudDriftY: makeRef<number>(ud, 'cloudDriftY'),
      solidRadius: makeRef<number>(ud, 'solidRadius'),
      steps: makeRef<number>(ud, 'steps'),
    },
    applyAtlasLayers,
    applyBody,
    dispose: () => material.dispose(),
  };
}
