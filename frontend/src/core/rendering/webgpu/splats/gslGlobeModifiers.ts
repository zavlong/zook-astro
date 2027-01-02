/**
 * Zook Astro — `gaussian-splat-lite` TSL `SplatModifier`s for Orbital Globes
 *
 * Strictly `three/tsl` nodes + integer `textureLoad(atlasTexture, ivec2(texelF)).depth(layerIdx)`
 * for identical execution on BOTH WebGPU compute and WebGL2 fallback.
 *
 *  - Surface Modifier (`'full'`): super-Gaussian `shapeAmount = 0.85` surfels,
 *    radial relief, biome/ocean/ice/lava/gas/night-city shading, ocean glints,
 *    Fresnel limb scattering, AND synchronized 2-tap cast cloud shadows shared
 *    with `tslVolumetricGlobeClouds.ts` and `tslAtlasPlanetMaterial.ts`!
 *  - Orbital clouds are now rendered via True 3D Volumetric Raymarching
 *    (`tslVolumetricGlobeClouds.ts`, 0 ms startup, ~0 MB VRAM).
 */

import * as THREE from 'three';
import { SplatModifier } from 'gaussian-splat-lite';
import {
  If, abs, clamp, dot, float,
  length, max, mix, normalize, pow, sin, smoothstep, step, uint,
  vec3, vec4,
} from 'three/tsl';
import {
  evalGlobeSurfaceRelief,
  loadCubeAtlasTexel,
  noise3,
} from './gslGlobeSurfaceRelief';
import { evalOrbitalRingShadow } from './gslGlobeRingShadow';
import { evalOrbitalCastCloudShadow } from '../planetGen/tslGlobeCloudField';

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
      fwdMeshRot: { type: 'mat3', value: new THREE.Matrix3() },
      layers0: { type: 'vec4', value: new THREE.Vector4(0, 1, 2, 3) },
      layers1: { type: 'vec4', value: new THREE.Vector4(4, 5, 0, 0) },
      hasAtlas: { type: 'float', value: 0 },
      isLocked: { type: 'float', value: 0 },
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

        const relief = evalGlobeSurfaceRelief({
          atlasTexture,
          localDir,
          seedShift,
          hasAtlas: u.hasAtlas,
          uLayers0: u.layers0,
          uLayers1: u.layers1,
          seaLevel,
          hasOcean,
          isNoSurface,
          centerElev: elev,
        });
        const worldReliefN = normalize(u.fwdMeshRot.mul(relief.localReliefN));

        const reliefR = radius.mul(float(1.0).add(altNorm.mul(0.008).mul(float(1.0).sub(isNoSurface))));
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
        // Exposed dark cliff rock on steep mountain slopes, crater walls & ridges + valley AO
        const cliffMask = smoothstep(0.016, 0.052, relief.slopeMag).mul(float(1.0).sub(isOcean)).mul(float(1.0).sub(isNoSurface));
        landCol.assign(mix(landCol, u.landHigh.mul(0.76), cliffMask.mul(0.68)));
        landCol.mulAssign(float(1.0).add(relief.ridgeMask.mul(0.14)).mul(relief.valleyAO));

        const beachMask = float(1.0).sub(smoothstep(0.0, 0.05, altNorm)).mul(hasOcean).mul(float(1.0).sub(isMolten));
        landCol.assign(mix(landCol, mix(u.landLow.mul(1.15), vec3(0.78, 0.72, 0.56), 0.40), beachMask.mul(0.62)));
        landCol.assign(mix(landCol, u.ice, landSnow.mul(0.95)));

        const surfCol = mix(landCol, mix(oceanCol, u.ice, seaIce), isOcean).toVar();
        const bandT = smoothstep(0.24, 0.76, sin(localDir.y.mul(16.0).add(n0.mul(3.4))).mul(0.5).add(0.5));
        surfCol.assign(mix(surfCol, mix(u.oceanDeep, u.landLow, bandT), isNoSurface));

        const seedF = float(splat.seed.bitAnd(uint(0xffff))).div(65535.0);
        const jittered = surfCol.mul(float(0.965).add(seedF.mul(0.07)));

        const L = normalize(u.lightDir);
        const localL = normalize(u.invMeshRot.mul(L));
        const V = normalize(u.cameraPos.sub(splat.center));
        const rawNdl = dot(worldN, L);
        const dayGate = smoothstep(float(-0.04), float(0.14), rawNdl);
        const ndl = max(float(0.0), dot(worldReliefN, L)).mul(dayGate);
        const H = normalize(L.add(V));
        const starTint = mix(vec3(1.0), u.starColor, 0.30);

        // Synchronized 2-tap cast cloud shadows matching `tslVolumetricGlobeClouds.ts`
        const cloudShadowMul = evalOrbitalCastCloudShadow({
          atlasTexture,
          localDir,
          localL,
          rawNdl,
          uLayers0: u.layers0,
          uLayers1: u.layers1,
          hasAtlas: u.hasAtlas,
          cloudCoverage: u.cloudShadowA.x,
          bandFactor: u.cloudShadowA.y,
          seedShift: seedLow.mul(0.013),
          timeSec,
          cloudDriftY: u.cloudShadowA.z,
          isLocked: u.isLocked,
          isNoSurface,
          shadowEnabled: u.cloudShadowA.w,
          seaLevel,
          hasLiquid,
        });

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
        const dayGate2 = smoothstep(float(-0.04), float(0.14), rawNdl2);
        const ndl2 = max(float(0.0), dot(worldReliefN, L2)).mul(dayGate2);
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

export type GslGlobeSurfaceModifier = ReturnType<typeof createGslGlobeSurfaceModifier>;
