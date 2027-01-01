/**
 * Zook Astro — `gaussian-splat-lite` TSL `SplatModifier`s for Orbital Globes
 *
 * Strictly `three/tsl` nodes + integer `textureLoad(atlasTexture, ivec2(texelF)).depth(layerIdx)`
 * for identical execution on BOTH WebGPU compute and WebGL2 fallback.
 *
 *  - Surface Modifier (`'full'`): super-Gaussian `shapeAmount = 0.85` surfels,
 *    radial relief, biome/ocean/ice/lava/gas/night-city shading, ocean glints,
 *    Fresnel limb scattering, AND crisp moving 2-tap cast cloud shadows across
 *    continents and oceans!
 *  - Cloud Modifier (`'hybrid'` & `'full'`): silky satellite-photo 5-deck shells
 *    (`1.009..1.032 Rp`, up to 450k overlapping wispy puffs, `0.08..0.17` per-splat
 *    opacity), tight curl-sheared cyclone/trade-wind filaments, crisp 4-step
 *    vertical + sun-marching self-shadowing, and glowing silver-lined terminator fronts.
 */

import * as THREE from 'three';
import { SplatModifier } from 'gaussian-splat-lite';
import type { Node } from 'three/webgpu';
import {
  If, abs, clamp, cos, cross, dot, exp, float, floor, fract, int, ivec2,
  length, max, min, mix, normalize, pow, sin, smoothstep, step, textureLoad, uint,
  vec2, vec3, vec4,
} from 'three/tsl';
import { TILE_ALLOC_SIZE, TILE_INTERIOR_SIZE } from '../planetGen/tileAtlasAllocator';
import { evalOrbitalRingShadow } from './gslGlobeRingShadow';

function hash3(p: Node<'vec3'>): Node<'float'> {
  return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))).mul(43758.5453123));
}

function noise3(p: Node<'vec3'>): Node<'float'> {
  const i = floor(p);
  const f = fract(p);
  const u = f.mul(f).mul(vec3(3.0).sub(f.mul(2.0)));
  const nx00 = mix(hash3(i), hash3(i.add(vec3(1.0, 0.0, 0.0))), u.x);
  const nx10 = mix(hash3(i.add(vec3(0.0, 1.0, 0.0))), hash3(i.add(vec3(1.0, 1.0, 0.0))), u.x);
  const nx01 = mix(hash3(i.add(vec3(0.0, 0.0, 1.0))), hash3(i.add(vec3(1.0, 0.0, 1.0))), u.x);
  const nx11 = mix(hash3(i.add(vec3(0.0, 1.0, 1.0))), hash3(i.add(vec3(1.0, 1.0, 1.0))), u.x);
  return mix(mix(nx00, nx10, u.y), mix(nx01, nx11, u.y), u.z);
}

/** Rotates a 3D unit direction around local Y by `ang` radians. */
function rotY(v: Node<'vec3'>, ang: Node<'float'>): Node<'vec3'> {
  const ca = cos(ang);
  const sa = sin(ang);
  return vec3(v.x.mul(ca).sub(v.z.mul(sa)), v.y, v.x.mul(sa).add(v.z.mul(ca)));
}

/**
 * Samples Zook Astro's `RGBA16F` cube-sphere `DataArrayTexture` via integer
 * `textureLoad(atlasTexture, ivec2(texelF)).depth(layerIdx)` (WebGPU + WebGL2 safe).
 */
function loadCubeAtlasTexel(
  atlasTexture: THREE.DataArrayTexture,
  dir: Node<'vec3'>,
  uLayers0: Node<'vec4'>,
  uLayers1: Node<'vec4'>
): Node<'vec4'> {
  const ad = abs(dir);
  const isX = step(ad.y, ad.x).mul(step(ad.z, ad.x));
  const isY = float(1.0).sub(isX).mul(step(ad.z, ad.y));

  const fxNeg = step(dir.x, float(0.0));
  const fxMa = max(ad.x, float(1e-4));
  const fxU = mix(dir.z.negate(), dir.z, fxNeg).div(fxMa).mul(0.5).add(0.5);
  const fxV = dir.y.div(fxMa).mul(0.5).add(0.5);

  const fyNeg = step(dir.y, float(0.0));
  const fyMa = max(ad.y, float(1e-4));
  const fyU = dir.x.div(fyMa).mul(0.5).add(0.5);
  const fyV = mix(dir.z.negate(), dir.z, fyNeg).div(fyMa).mul(0.5).add(0.5);

  const fzNeg = step(dir.z, float(0.0));
  const fzMa = max(ad.z, float(1e-4));
  const fzU = mix(dir.x, dir.x.negate(), fzNeg).div(fzMa).mul(0.5).add(0.5);
  const fzV = dir.y.div(fzMa).mul(0.5).add(0.5);

  const faceF = mix(mix(float(4.0).add(fzNeg), float(2.0).add(fyNeg), isY), fxNeg, isX);
  const fu = clamp(mix(mix(fzU, fyU, isY), fxU, isX), float(0.0), float(1.0));
  const fv = clamp(mix(mix(fzV, fyV, isY), fxV, isX), float(0.0), float(1.0));

  const layerF = uLayers0.x.toVar();
  layerF.assign(mix(layerF, uLayers0.y, step(0.5, faceF)));
  layerF.assign(mix(layerF, uLayers0.z, step(1.5, faceF)));
  layerF.assign(mix(layerF, uLayers0.w, step(2.5, faceF)));
  layerF.assign(mix(layerF, uLayers1.x, step(3.5, faceF)));
  layerF.assign(mix(layerF, uLayers1.y, step(4.5, faceF)));
  const texelF = clamp(vec2(fu, fv).mul(TILE_INTERIOR_SIZE).add(1.0), vec2(0.0), vec2(TILE_ALLOC_SIZE - 1.0));
  return textureLoad(atlasTexture, ivec2(texelF)).depth(int(layerF.add(0.5))) as unknown as Node<'vec4'>;
}

/**
 * Evaluates tightly curl-sheared satellite-photo trade-wind & cyclone filament
 * weather fields on the unit sphere (shared by 5 cloud decks and cast shadows).
 */
function evalAdvectedCloudField(
  localDir: Node<'vec3'>,
  seedShift: Node<'float'>,
  bandFactor: Node<'float'>,
  timeSec: Node<'float'>
): Node<'float'> {
  const zonalSpeed = float(0.015).add(cos(localDir.y.mul(3.14159)).mul(0.013)).mul(float(0.65).add(bandFactor));
  const adv = rotY(localDir, timeSec.mul(zonalSpeed));

  // Tight dual-scale Coriolis curl / baroclinic cyclone spiral vortex warp
  const seedVec = vec3(seedShift, seedShift.mul(-0.42), seedShift.mul(0.71));
  const s1 = adv.mul(3.6).add(seedVec);
  const w1 = vec3(noise3(s1).sub(0.5), noise3(s1.add(vec3(5.2, -3.1, 4.7))).sub(0.5), noise3(s1.add(vec3(-4.4, 2.8, -5.3))).sub(0.5));
  const curl1 = cross(adv, w1);
  const s2 = adv.mul(8.4).add(curl1.mul(2.15)).add(seedVec.mul(1.6));
  const w2 = vec3(noise3(s2).sub(0.5), noise3(s2.add(vec3(3.7, -6.1, 2.9))).sub(0.5), noise3(s2.add(vec3(-2.5, 4.9, -3.8))).sub(0.5));
  const curl2 = cross(adv, w2);

  const coriolis = float(0.18).add(abs(localDir.y).mul(0.48));
  const warped = normalize(adv.add(curl1.mul(coriolis)).add(curl2.mul(0.18)));

  const bandY = mix(float(3.4), float(8.8), bandFactor);
  const p = vec3(warped.x.mul(3.7).add(seedShift), warped.y.mul(bandY).sub(seedShift.mul(0.35)), warped.z.mul(3.7).add(seedShift.mul(0.65)));
  const n0 = noise3(p);
  const n1 = noise3(p.mul(2.25).add(vec3(4.3, -2.7, 1.9)));
  const n2 = noise3(p.mul(4.85).add(vec3(-3.1, 6.2, -2.4)));
  const n3 = noise3(p.mul(10.2).add(vec3(2.4, -5.1, 4.8)));
  // Crisp satellite-photo spiral filament carving along cyclone arms & frontal ridges
  const rawFbm = n0.mul(0.44).add(n1.mul(0.28)).add(n2.mul(0.18)).add(n3.mul(0.10));
  const filament = float(1.0).sub(abs(n1.mul(2.0).sub(1.0))).mul(0.08)
    .add(float(1.0).sub(abs(n2.mul(2.0).sub(1.0))).mul(0.05));
  return clamp(rawFbm.add(filament).sub(0.045), 0.0, 1.0);
}

/**
 * Creates the Orbital Planet Surface `SplatModifier` (`'full'` 3DGS mode)
 * with crisp moving 2-tap cast cloud shadows across continents and oceans.
 */
export function createGslGlobeSurfaceModifier(
  atlasTexture: THREE.DataArrayTexture | null
) {
  return new SplatModifier({
    uniforms: {
      planetOrigin: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 0) },
      cameraPos: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 3.25) },
      invMeshRot: { type: 'mat3', value: new THREE.Matrix3() },
      layers0: { type: 'vec4', value: new THREE.Vector4(0, 1, 2, 3) },
      layers1: { type: 'vec4', value: new THREE.Vector4(4, 5, 0, 0) },
      hasAtlas: { type: 'float', value: 0 },
      lightDir: { type: 'vec3', value: new THREE.Vector3(24, 10, 14) },
      lightDir2: { type: 'vec3', value: new THREE.Vector3(0, 1, 0) },
      starColor2: { type: 'vec3', value: new THREE.Vector3(0, 0, 0) },
      ringShadowParams: { type: 'vec4', value: new THREE.Vector4(0, 0, 0, 0) },
      ringAxis: { type: 'vec3', value: new THREE.Vector3(0, 1, 0) },
      starColor: { type: 'vec3', value: new THREE.Color('#fff4e6') },
      oceanDeep: { type: 'vec3', value: new THREE.Color('#072452') },
      oceanShallow: { type: 'vec3', value: new THREE.Color('#1d7db8') },
      landLow: { type: 'vec3', value: new THREE.Color('#8a7154') },
      landHigh: { type: 'vec3', value: new THREE.Color('#5a504d') },
      flora: { type: 'vec3', value: new THREE.Color('#2f6e3c') },
      ice: { type: 'vec3', value: new THREE.Color('#dce9f7') },
      atmo: { type: 'vec3', value: new THREE.Color('#60a5fa') },
      cityColor: { type: 'vec3', value: new THREE.Color('#ffcf75') },
      /** `(seaLevel, freezingK, atmoOpacity, radius)` */
      physA: { type: 'vec4', value: new THREE.Vector4(0.48, 273.15, 0.35, 1.0) },
      /** `(hasBiosphere, hasLiquid, isMolten, colonyIntensity)` */
      flagsA: { type: 'vec4', value: new THREE.Vector4(1.0, 1.0, 0.0, 0.0) },
      /** `(sizeScale, seedLow, isNoSurface, timeSec)` */
      tuningA: { type: 'vec4', value: new THREE.Vector4(1.0, 42.0, 0.0, 0.0) },
      /** `(cloudCoverage, bandFactor, cloudDriftY, cloudShadowEnabled)` */
      cloudShadowA: { type: 'vec4', value: new THREE.Vector4(0.45, 0.12, 0.0, 1.0) },
    },
    tsl: (splat, u) => {
      const worldRel = splat.center.sub(u.planetOrigin);
      const worldN = normalize(worldRel);
      const toCamFromOrigin = normalize(u.cameraPos.sub(u.planetOrigin));
      const facing = dot(worldN, toCamFromOrigin);

      If(facing.lessThan(float(-0.38)), () => {
        splat.scale.assign(vec3(0.0));
        splat.color.a.assign(float(0.0));
      }).Else(() => {
        const seaLevel = u.physA.x;
        const freezingK = u.physA.y;
        const atmoOpacity = u.physA.z;
        const radius = u.physA.w;
        const hasBiosphere = u.flagsA.x;
        const hasLiquid = u.flagsA.y;
        const isMolten = u.flagsA.z;
        const colonyIntensity = u.flagsA.w;
        const sizeScale = clamp(u.tuningA.x, 0.5, 1.8);
        const seedLow = u.tuningA.y;
        const isNoSurface = u.tuningA.z;
        const timeSec = u.tuningA.w;

        const localDir = normalize(u.invMeshRot.mul(worldRel));
        const seedShift = seedLow.mul(0.017);
        const np = localDir.mul(3.1).add(vec3(seedShift, seedShift.mul(-0.5), seedShift.mul(0.7)));
        const n0 = noise3(np);
        const n1 = noise3(np.mul(2.3).add(vec3(4.1, -2.3, 1.7)));
        const n2 = noise3(np.mul(6.4).add(vec3(-2.8, 5.1, 3.4)));
        const fElev = clamp(n0.mul(0.56).add(n1.mul(0.30)).add(n2.mul(0.14)), 0.0, 1.0);
        const fTemp = float(288.0).sub(abs(localDir.y).mul(54.0));
        const fMoist = clamp(noise3(np.mul(1.8).add(vec3(7.1, -3.2, 2.5))), 0.0, 1.0);

        const raw = vec4(fElev, fTemp, fMoist, 0.0).toVar();
        if (atlasTexture) {
          If(u.hasAtlas.greaterThan(0.5), () => {
            raw.assign(loadCubeAtlasTexel(atlasTexture, localDir, u.layers0, u.layers1));
          });
        }

        const elev = clamp(raw.x, 0.0, 1.0);
        const tempK = raw.y;
        const moist = clamp(raw.z, 0.0, 1.0);
        const hasOcean = hasLiquid.mul(step(0.001, seaLevel)).mul(float(1.0).sub(isNoSurface));
        const isOcean = hasOcean.mul(smoothstep(seaLevel.add(0.008), seaLevel.sub(0.008), elev));
        const depthNorm = clamp(seaLevel.sub(elev).div(max(float(0.01), seaLevel)), 0.0, 1.0);
        const altNorm = clamp(
          elev.sub(seaLevel).div(max(float(0.01), float(1.0).sub(seaLevel))).mul(hasOcean)
            .add(elev.mul(float(1.0).sub(hasOcean))),
          0.0,
          1.0
        );

        const reliefR = radius.mul(float(1.0).add(altNorm.mul(0.024).mul(float(1.0).sub(isNoSurface))));
        splat.center.assign(u.planetOrigin.add(worldN.mul(reliefR)));
        splat.shapeAmount.assign(float(0.85));
        splat.scale.mulAssign(vec3(sizeScale, sizeScale, sizeScale));
        splat.color.a.assign(float(1.0));

        const hasFreeze = step(1.0, freezingK).mul(float(1.0).sub(isMolten)).mul(float(1.0).sub(isNoSurface));
        const seaIce = smoothstep(freezingK.add(2.0), freezingK.sub(12.0), tempK).mul(hasFreeze).mul(isOcean);
        const landSnow = smoothstep(freezingK.add(4.0), freezingK.sub(18.0), tempK).mul(hasFreeze).mul(float(1.0).sub(isOcean));
        const forest = smoothstep(0.36, 0.56, moist).mul(float(1.0).sub(smoothstep(0.38, 0.74, altNorm))).mul(hasBiosphere).mul(float(1.0).sub(isNoSurface));

        const shallowShelf = float(1.0).sub(smoothstep(0.0, 0.24, depthNorm));
        const oceanCol = mix(mix(u.oceanShallow, u.oceanDeep, smoothstep(0.02, 0.78, depthNorm)), u.oceanShallow.mul(1.14), shallowShelf.mul(0.42));
        const landCol = mix(u.landLow, u.landHigh, smoothstep(0.16, 0.76, altNorm)).mul(float(1.0).add(n2.sub(0.5).mul(0.16))).toVar();
        landCol.assign(mix(landCol, u.flora, forest.mul(0.86)));

        const beachMask = float(1.0).sub(smoothstep(0.0, 0.05, altNorm)).mul(hasOcean).mul(float(1.0).sub(isMolten));
        landCol.assign(mix(landCol, mix(u.landLow.mul(1.15), vec3(0.78, 0.72, 0.56), 0.40), beachMask.mul(0.62)));
        landCol.assign(mix(landCol, u.ice, landSnow.mul(0.95)));

        const surfCol = mix(landCol, mix(oceanCol, u.ice, seaIce), isOcean).toVar();
        const bandT = smoothstep(0.24, 0.76, sin(localDir.y.mul(16.0).add(n0.mul(3.4))).mul(0.5).add(0.5));
        surfCol.assign(mix(surfCol, mix(u.oceanDeep, u.landLow, bandT), isNoSurface));

        const seedF = float(splat.seed.bitAnd(uint(0xffff))).div(65535.0);
        const jittered = surfCol.mul(float(0.965).add(seedF.mul(0.07)));

        const L = normalize(u.lightDir);
        const V = normalize(u.cameraPos.sub(splat.center));
        const rawNdl = dot(worldN, L);
        const ndl = max(float(0.0), rawNdl);
        const H = normalize(L.add(V));
        const starTint = mix(vec3(1.0), u.starColor, 0.30);

        // Crisp 2-tap moving cast cloud shadows across continents and oceans along `localL`
        const cloudCov = clamp(u.cloudShadowA.x, 0.0, 1.0);
        const cloudShadowMul = float(1.0).toVar();
        If(
          cloudCov.greaterThan(float(0.015))
            .and(u.cloudShadowA.w.greaterThan(float(0.5)))
            .and(rawNdl.greaterThan(float(-0.04)))
            .and(isNoSurface.lessThan(float(0.5))),
          () => {
            const localL = normalize(u.invMeshRot.mul(L));
            const driftNeg = u.cloudShadowA.z.negate();
            const cDir = rotY(localDir, driftNeg);
            const cL = rotY(localL, driftNeg);
            const invSinSun = float(1.0).div(max(float(0.28), rawNdl));
            const shOffA = min(float(0.042), float(0.015).mul(invSinSun));
            const shOffB = min(float(0.068), float(0.026).mul(invSinSun));
            const shDirA = normalize(cDir.add(cL.mul(shOffA)));
            const shDirB = normalize(cDir.add(cL.mul(shOffB)));
            const shProcA = evalAdvectedCloudField(shDirA, seedLow.mul(0.013), u.cloudShadowA.y, timeSec);
            const shProcB = evalAdvectedCloudField(shDirB, seedLow.mul(0.013), u.cloudShadowA.y, timeSec);
            const shField = shProcA.mul(0.68).add(shProcB.mul(0.32)).toVar();
            if (atlasTexture) {
              If(u.hasAtlas.greaterThan(0.5), () => {
                const shAtlas = clamp(loadCubeAtlasTexel(atlasTexture, shDirA, u.layers0, u.layers1).a, 0.0, 1.0);
                shField.assign(mix(shAtlas, shField, float(0.38)));
              });
            }
            const shThresh = mix(float(0.84), float(0.20), cloudCov);
            const shDens = smoothstep(shThresh.sub(0.04), shThresh.add(0.16), shField);
            const shStrength = shDens
              .mul(smoothstep(float(0.015), float(0.20), cloudCov))
              .mul(smoothstep(float(-0.02), float(0.20), rawNdl))
              .mul(0.72);
            cloudShadowMul.assign(float(1.0).sub(shStrength));
          }
        );

        const ringMul = evalOrbitalRingShadow(worldN, L, u.ringAxis, u.ringShadowParams);
        const effSunMul = cloudShadowMul.mul(ringMul);
        const oceanSpec = isOcean.mul(float(1.0).sub(seaIce)).mul(float(1.0).sub(isMolten))
          .mul(pow(max(float(0.0), dot(worldN, H)), 36.0)).mul(0.68).mul(ndl).mul(effSunMul);

        const termBand = smoothstep(float(-0.18), float(0.04), rawNdl)
          .mul(float(1.0).sub(smoothstep(float(0.04), float(0.28), rawNdl)))
          .mul(clamp(atmoOpacity.mul(1.8), 0.0, 1.0));
        const termTint = mix(vec3(1.0), vec3(1.22, 0.78, 0.52), termBand.mul(0.35));

        const fresnel = pow(float(1.0).sub(max(float(0.0), dot(worldN, V))), 3.2);
        const atmoRim = u.atmo.mul(fresnel).mul(atmoOpacity).mul(0.64).mul(smoothstep(float(-0.22), float(0.45), rawNdl));

        const ridge = float(1.0).sub(abs(n1.mul(2.0).sub(1.0)));
        const lavaCrack = smoothstep(0.70, 0.92, ridge.mul(ridge)).mul(float(1.0).sub(isOcean));
        const magmaPulse = float(0.90).add(sin(timeSec.mul(1.4).add(n0.mul(6.28))).mul(0.10));
        const magmaGlow = mix(u.oceanShallow, u.oceanDeep, depthNorm).mul(isOcean)
          .add(vec3(1.0, 0.42, 0.08).mul(lavaCrack).mul(0.90))
          .mul(isMolten).mul(float(1.0).sub(isNoSurface)).mul(magmaPulse);

        const nightMask = smoothstep(float(0.06), float(-0.18), rawNdl)
          .mul(float(1.0).sub(smoothstep(float(-0.04), float(0.22), dot(worldN, normalize(u.lightDir2))).mul(step(0.02, length(u.starColor2))).mul(0.82)));
        const cityCluster = smoothstep(0.68, 0.88, noise3(localDir.mul(18.0).add(vec3(seedShift, 1.3, -2.1))));
        const citySparks = smoothstep(0.62, 0.90, noise3(localDir.mul(58.0).add(vec3(-1.7, seedShift, 3.3))));
        const cityEligible = float(1.0).sub(isOcean).mul(float(1.0).sub(landSnow))
          .mul(float(1.0).sub(isMolten)).mul(float(1.0).sub(isNoSurface))
          .mul(float(1.0).sub(smoothstep(0.32, 0.56, altNorm)));
        const cityGlow = u.cityColor.mul(cityCluster.mul(0.45).add(cityCluster.mul(citySparks).mul(1.35)))
          .mul(cityEligible).mul(nightMask).mul(colonyIntensity).mul(1.45);

        const L2 = normalize(u.lightDir2);
        const rawNdl2 = dot(worldN, L2);
        const ndl2 = max(float(0.0), rawNdl2);
        const H2 = normalize(L2.add(V));
        const spec2 = isOcean.mul(float(1.0).sub(seaIce)).mul(float(1.0).sub(isMolten))
          .mul(pow(max(float(0.0), dot(worldN, H2)), 36.0)).mul(0.55).mul(ndl2);
        const rim2 = fresnel.mul(atmoOpacity).mul(0.42).mul(smoothstep(float(-0.22), float(0.45), rawNdl2));
        const compLit = jittered.mul(ndl2.mul(1.12)).mul(u.starColor2)
          .add(u.starColor2.mul(spec2)).add(u.atmo.mul(u.starColor2).mul(rim2));

        const directLit = float(0.012).add(ndl.mul(1.24).mul(effSunMul));
        const shadowBounce = u.atmo.mul(float(1.0).sub(effSunMul)).mul(ndl).mul(0.09);
        const lit = jittered.mul(directLit).mul(starTint).mul(termTint)
          .add(shadowBounce).add(vec3(oceanSpec)).add(atmoRim).add(magmaGlow).add(cityGlow).add(compLit);

        splat.color.rgb.assign(lit);
      });
    },
  });
}

/**
 * Creates the Silky 5-Deck Orbital Volumetric Cloud `SplatModifier` (`'hybrid'` & `'full'`).
 *
 * Up to 450,000 fine overlapping wispy puffs across 5 vertical decks (`1.009..1.032 Rp`),
 * low per-splat opacity (`0.08..0.17`), tight curl-sheared cyclone/trade-wind filaments,
 * crisp 4-step vertical self-shadowing, and glowing silver-lined terminator fronts.
 */
export function createGslGlobeCloudModifier(
  atlasTexture: THREE.DataArrayTexture | null
) {
  return new SplatModifier({
    uniforms: {
      planetOrigin: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 0) },
      cameraPos: { type: 'worldPosition', value: new THREE.Vector3(0, 0, 3.25) },
      invMeshRot: { type: 'mat3', value: new THREE.Matrix3() },
      layers0: { type: 'vec4', value: new THREE.Vector4(0, 1, 2, 3) },
      layers1: { type: 'vec4', value: new THREE.Vector4(4, 5, 0, 0) },
      lightDir: { type: 'vec3', value: new THREE.Vector3(24, 10, 14) },
      lightDir2: { type: 'vec3', value: new THREE.Vector3(0, 1, 0) },
      starColor2: { type: 'vec3', value: new THREE.Vector3(0, 0, 0) },
      ringShadowParams: { type: 'vec4', value: new THREE.Vector4(0, 0, 0, 0) },
      ringAxis: { type: 'vec3', value: new THREE.Vector3(0, 1, 0) },
      starColor: { type: 'vec3', value: new THREE.Color('#fff4e6') },
      cloudColor: { type: 'vec3', value: new THREE.Color('#f1f5f9') },
      atmoColor: { type: 'vec3', value: new THREE.Color('#60a5fa') },
      /** `(cloudCoverage, opacityScale, sizeScale, hasAtlas)` */
      cloudParams: { type: 'vec4', value: new THREE.Vector4(0.45, 1.0, 1.0, 0.0) },
      /** `(radius, seedLow, bandFactor, timeSec)` */
      motionParams: { type: 'vec4', value: new THREE.Vector4(1.0, 42.0, 0.12, 0.0) },
    },
    tsl: (splat, u) => {
      const cov = clamp(u.cloudParams.x, 0.0, 1.0);
      const opacity = u.cloudParams.y;
      const sizeScale = clamp(u.cloudParams.z, 0.5, 1.8);
      const hasAtlas = u.cloudParams.w;

      const radius = max(float(0.01), u.motionParams.x);
      const seedShift = u.motionParams.y.mul(0.013);
      const bandFactor = u.motionParams.z;
      const timeSec = u.motionParams.w;

      const worldRel = splat.center.sub(u.planetOrigin);
      const rLen = length(worldRel);
      const worldN = worldRel.div(max(rLen, float(1e-4)));
      const toCamFromOrigin = normalize(u.cameraPos.sub(u.planetOrigin));
      const facing = dot(worldN, toCamFromOrigin);

      If(facing.lessThan(float(-0.20)).or(cov.lessThan(float(0.008))), () => {
        splat.scale.assign(vec3(0.0));
        splat.color.a.assign(float(0.0));
      }).Else(() => {
        const localDir = normalize(u.invMeshRot.mul(worldRel));
        // Normalized deck altitude [0 = low cumulus 1.009 .. 1 = upper cirrus 1.032]
        const shellT = clamp(rLen.div(radius).sub(1.009).div(0.023), 0.0, 1.0);

        const procField = evalAdvectedCloudField(localDir, seedShift, bandFactor, timeSec);
        const cloudVal = procField.toVar();

        if (atlasTexture) {
          If(hasAtlas.greaterThan(0.5), () => {
            const atlasCloud = clamp(loadCubeAtlasTexel(atlasTexture, localDir, u.layers0, u.layers1).a, 0.0, 1.0);
            cloudVal.assign(mix(atlasCloud, procField, float(0.36)));
          });
        }

        const seedF = float(splat.seed.bitAnd(uint(0xffff))).div(65535.0);
        const puffVar = float(0.82).add(seedF.mul(0.34));
        // Lower marine decks form broader continuous slabs; upper cirrus stays wispy & selective
        const deckBias = mix(float(-0.04), float(0.08), shellT);
        const thresh = mix(float(0.84), float(0.19), cov).add(deckBias);
        const softBand = mix(float(0.06), float(0.14), cov);
        const density = smoothstep(
          thresh.sub(softBand.mul(0.35)),
          thresh.add(softBand),
          cloudVal.mul(puffVar)
        );

        If(density.lessThan(float(0.02)), () => {
          splat.scale.assign(vec3(0.0));
          splat.color.a.assign(float(0.0));
        }).Else(() => {
          const L = normalize(u.lightDir);
          const localL = normalize(u.invMeshRot.mul(L));

          // Crisp 4-step vertical + sun-marching self-shadowing across all 5 altitude decks
          const vStepMul = float(1.0).sub(shellT.mul(0.55));
          const d1 = evalAdvectedCloudField(normalize(localDir.add(localL.mul(0.024).mul(vStepMul))), seedShift, bandFactor, timeSec);
          const d2 = evalAdvectedCloudField(normalize(localDir.add(localL.mul(0.064).mul(vStepMul))), seedShift, bandFactor, timeSec);
          const d3 = evalAdvectedCloudField(normalize(localDir.add(localL.mul(0.130).mul(vStepMul))), seedShift, bandFactor, timeSec);
          const d4 = evalAdvectedCloudField(normalize(localDir.add(localL.mul(0.225).mul(vStepMul))), seedShift, bandFactor, timeSec);
          const o1 = smoothstep(thresh.sub(0.04), thresh.add(0.16), d1);
          const o2 = smoothstep(thresh.sub(0.04), thresh.add(0.16), d2);
          const o3 = smoothstep(thresh.sub(0.04), thresh.add(0.16), d3);
          const o4 = smoothstep(thresh.sub(0.04), thresh.add(0.16), d4);
          const deckShadowMul = mix(float(1.75), float(0.46), shellT);
          const verticalColTau = float(1.0).sub(shellT).mul(density).mul(0.42);
          const tau = o1.add(o2.mul(0.92)).add(o3.mul(0.76)).add(o4.mul(0.58)).mul(deckShadowMul).add(verticalColTau);

          const transmittance = exp(tau.mul(-1.68));
          const powder = float(1.0).sub(exp(tau.mul(-3.1)).mul(0.38));
          const litFactor = clamp(transmittance.mul(powder).mul(mix(float(0.68), float(1.30), shellT)), 0.0, 1.32);

          // Glowing silver-lined terminator fronts & forward Mie scatter
          const rayFromCam = normalize(splat.center.sub(u.cameraPos));
          const cosScatter = max(float(0.0), dot(rayFromCam, L));
          const silverLining = pow(cosScatter, 16.0).mul(1.85).add(pow(cosScatter, 3.0).mul(0.32));

          const ndlGlobe = dot(worldN, L);
          const dayLit = smoothstep(float(-0.20), float(0.28), ndlGlobe);
          const termBand = smoothstep(float(-0.22), float(0.03), ndlGlobe)
            .mul(float(1.0).sub(smoothstep(float(0.03), float(0.28), ndlGlobe)));

          const starTint = mix(vec3(1.0), u.starColor, 0.34);
          // Crisp sunlit storm tops vs cool atmospheric blue-grey lower undersides
          const shadowUnder = mix(vec3(0.10, 0.15, 0.26), u.atmoColor.mul(0.36), float(0.38))
            .mul(float(0.62).add(shellT.mul(0.38)));
          const sunlitTop = u.cloudColor.mul(starTint).mul(float(1.18).add(shellT.mul(0.26)));
          const dayCol = mix(shadowUnder, sunlitTop, smoothstep(float(0.05), float(0.90), litFactor));

          // Glowing golden-crimson terminator fronts + bright silver-lined storm ridges
          const sunsetHue = mix(vec3(0.98, 0.26, 0.22), vec3(1.48, 0.72, 0.28), smoothstep(float(0.12), float(0.85), shellT.add(transmittance.mul(0.45))));
          const sunsetCol = mix(dayCol, sunsetHue.mul(starTint), float(0.76));
          const nightCol = vec3(0.004, 0.006, 0.014).add(u.atmoColor.mul(0.005));
          const termRimBoost = termBand.mul(float(0.75).add(shellT.mul(0.45)));
          const forwardGlow = mix(u.cloudColor.mul(1.25), vec3(1.52, 0.78, 0.34), termBand.mul(0.75))
            .mul(starTint)
            .mul(silverLining.mul(dayLit.mul(0.50).add(termRimBoost)).add(termBand.mul(transmittance).mul(0.36)))
            .mul(float(0.34).add(transmittance.mul(0.66)));

          const ringMulC = evalOrbitalRingShadow(worldN.mul(rLen.div(radius)), L, u.ringAxis, u.ringShadowParams);
          const L2c = normalize(u.lightDir2);
          const ndl2c = max(float(0.0), dot(worldN, L2c));
          const mie2 = pow(max(float(0.0), dot(rayFromCam, L2c)), 10.0).mul(1.10);
          const compCloud = u.cloudColor.mul(u.starColor2).mul(ndl2c.mul(0.88).add(mie2.mul(transmittance.mul(0.55).add(0.15))));
          const finalRgb = mix(nightCol, mix(dayCol, sunsetCol, termBand.mul(0.68)), dayLit.mul(ringMulC)).add(forwardGlow.mul(ringMulC)).add(compCloud);

          // Ultra-soft Gaussian kernel (`0.02..0.09`) + silky low per-splat opacity (`0.08..0.17`)
          splat.shapeAmount.assign(mix(float(0.09), float(0.02), shellT));
          const limbStack = float(1.0).add(pow(float(1.0).sub(clamp(facing, 0.0, 1.0)), 2.4).mul(0.26));
          const puffScale = sizeScale.mul(mix(float(0.82), float(1.32), density)).mul(limbStack);
          splat.scale.mulAssign(vec3(puffScale, puffScale, puffScale));

          const limbFade = smoothstep(float(-0.18), float(0.14), facing);
          const deckAlpha = mix(float(0.17), float(0.08), shellT);
          const outAlpha = clamp(density.mul(deckAlpha).mul(opacity).mul(limbFade), 0.0, 0.42);
          splat.color.rgb.assign(finalRgb);
          splat.color.a.assign(outAlpha);
        });
      });
    },
  });
}

export type GslGlobeSurfaceModifier = ReturnType<typeof createGslGlobeSurfaceModifier>;
export type GslGlobeCloudModifier = ReturnType<typeof createGslGlobeCloudModifier>;
