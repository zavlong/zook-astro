/**
 * Zook Astro — TSL NodeMaterial Shader Factory Unit Tests
 */

import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import {
  createTSLStarMaterial,
  createTSLOrreryStarMaterial,
  createTSLBrownDwarfMaterial,
  createTSLStarCoronaMaterial,
  createTSLPlanetMaterial,
  createTSLOrreryPlanetMaterial,
  DUMMY_PLANET_DIFFUSE_TEX,
  DUMMY_PLANET_SPECULAR_TEX,
  DUMMY_PLANET_CLOUD_TEX,
  DUMMY_PLANET_NIGHT_TEX,
  createTSLPlanetAtmosphereMaterial,
  createTSLPlanetRingMaterial,
  createTSLCityLightsShellMaterial,
  createTSLCloudBillboardGeometry,
  createTSLGasCloudMaterial,
  createTSLDustCloudMaterial,
  createTSLBlackHoleLensedMaterial,
  createTSLBlackHoleRelativisticMaterial,
  createTSLPlanetaryNebulaMaterial,
  createTSLRelativisticJetMaterial,
  createTSLStationHullMaterial,
  createTSLStationSolarMaterial,
  createTSLStationTrussMaterial,
  createTSLStationBiodomeMaterial,
  createTSLStationAuraMaterial,
  createTSLStationMaterialSet,
  createTSLSkyDomeMaterial,
  createTSLAtmosphereLimbMaterial,
  createTSLSkyBillboard,
  DEFAULT_SKY_BILLBOARD_MAX_COUNT,
  createTSLEmpireBubbleMaterial,
  createTSLReticleSphereMaterial,
  createTSLBlackHoleMarkerMaterial,
  createTSLPlanetaryNebulaMarkerMaterial,
  createTSLColonyBadgeMaterial,
  createTSLHyperlaneMaterial,
  createTSLGlowSpriteMaterial,
  createTSLZoneRingMaterial,
  PROCEDURAL_NOISE_TEXTURE,
} from './index';
import {
  DUMMY_ALBEDO_TEXTURE,
  DUMMY_DATA_TEXTURE,
} from '../../../components/stargen/rendering/orreryPlanetTextures';

function makeDummyDataTexture(): THREE.DataTexture {
  const data = new Uint8Array([255, 128, 64, 255]);
  const tex = new THREE.DataTexture(data, 1, 1);
  tex.needsUpdate = true;
  return tex;
}

describe('TSL Stellar, Planetary & Cloud Materials', () => {
  it('constructs all stellar NodeMaterials across spectral classes & remnants', () => {
    const samples = [
      { teff: 5778, phase: 'Main Sequence', spectralCat: 'g' as const, spectralMK: 'G2V', baseHex: '#fbbf24' },
      { teff: 3100, phase: 'Main Sequence', spectralCat: 'km' as const, spectralMK: 'M4V', baseHex: '#dc2626' },
      { teff: 18000, phase: 'Main Sequence', spectralCat: 'ob' as const, spectralMK: 'B2V', baseHex: '#38bdf8' },
      { teff: 0, phase: 'Black Hole', spectralCat: 'remnant' as const, spectralMK: 'BH', baseHex: '#000000' },
    ];
    for (const opts of samples) {
      const handle = createTSLStarMaterial(opts);
      expect(handle.material.isNodeMaterial).toBe(true);
      expect(handle.material.colorNode).toBeTruthy();
      handle.updateTime(3.25);
      expect(handle.uniforms.time.value).toBe(3.25);
      handle.dispose();
    }

    const orreryStar = createTSLOrreryStarMaterial('#fbbf24');
    const brownDwarf = createTSLBrownDwarfMaterial({ colorHex: '#92400e', seed: 42 });
    const corona = createTSLStarCoronaMaterial('#fbbf24', 0.9);
    expect(orreryStar.material.isNodeMaterial).toBe(true);
    expect(brownDwarf.material.isNodeMaterial).toBe(true);
    expect(corona.material.isNodeMaterial).toBe(true);
    orreryStar.dispose();
    brownDwarf.dispose();
    corona.dispose();
  });

  it('constructs planetary, orrery planet, atmosphere, ring, and city lights NodeMaterials', () => {
    const tex = makeDummyDataTexture();

    const planet = createTSLPlanetMaterial({
      diffuseTexture: tex,
      specularTexture: tex,
      nightTexture: tex,
      cloudTexture: tex,
      cloudCoverage: 0.6,
      displayLayer: 0,
      overlayFlags: 0,
      starColorHex: '#fff5d6',
      planetType: 'Habitable Ocean',
    });
    const planet2 = createTSLPlanetMaterial({
      diffuseTexture: tex,
      displayLayer: 3,
      overlayFlags: 3,
      cloudCoverage: 0.25,
      starColorHex: '#ffd7a8',
      planetType: 'Gas Giant',
    });
    expect(planet.material.isNodeMaterial).toBe(true);
    // Shared module-level pipeline — zero recompile across layer/type/overlay switches.
    expect(planet.material.colorNode).toBe(planet2.material.colorNode);
    planet.updateSunPosition(new THREE.Vector3(10, 0, 0));
    expect(planet.uniforms.sunPosition.value.x).toBe(10);
    planet.uniforms.displayLayer.value = 2;
    planet.uniforms.cloudCoverage.value = 0.42;
    planet.uniforms.overlayFlags.value = 3;
    expect(planet.material.userData.displayLayer).toBe(2);
    expect(planet.material.userData.cloudCoverage).toBe(0.42);
    expect(planet.uniforms.cloudOpacity.value).toBe(0.42);
    expect(planet.material.userData.overlayFlags).toBe(3);

    // Anti-aliasing guard: all 4 texture slots must hold strictly distinct UUIDs even when same tex passed.
    const slotUuids = [
      (planet.material.userData.diffuseMap as THREE.Texture).uuid,
      (planet.material.userData.specularMap as THREE.Texture).uuid,
      (planet.material.userData.cloudMap as THREE.Texture).uuid,
      (planet.material.userData.nightMap as THREE.Texture).uuid,
    ];
    expect(new Set(slotUuids).size).toBe(4);

    const dummyUuids = [
      DUMMY_PLANET_DIFFUSE_TEX.uuid,
      DUMMY_PLANET_SPECULAR_TEX.uuid,
      DUMMY_PLANET_CLOUD_TEX.uuid,
      DUMMY_PLANET_NIGHT_TEX.uuid,
    ];
    expect(new Set(dummyUuids).size).toBe(4);

    planet.dispose();
    planet2.dispose();

    const orreryPlanet = createTSLOrreryPlanetMaterial({
      albedoMap: tex,
      dataMap: tex,
      baseColorHex: '#3b82f6',
      secondColorHex: '#15803d',
      hasOcean: true,
      hasClouds: true,
      colonyIntensity: 0.7,
    });
    expect(orreryPlanet.material.isNodeMaterial).toBe(true);
    expect(orreryPlanet.material.transparent).toBe(true);
    expect(orreryPlanet.material.depthWrite).toBe(true);
    expect(orreryPlanet.uniforms.opacity.value).toBe(1.0);
    expect(orreryPlanet.uniforms.simplified.value).toBe(0.0);
    orreryPlanet.uniforms.opacity.value = 0.45;
    orreryPlanet.uniforms.simplified.value = 1.0;
    expect(orreryPlanet.material.userData.opacity).toBe(0.45);
    expect(orreryPlanet.material.userData.simplified).toBe(1.0);
    expect(orreryPlanet.material.userData.albedoMap).not.toBe(orreryPlanet.material.userData.dataMap);
    expect((orreryPlanet.material.userData.albedoMap as THREE.Texture).uuid).not.toBe(
      (orreryPlanet.material.userData.dataMap as THREE.Texture).uuid
    );
    orreryPlanet.applyTexturePack(tex, tex, 256, 128, 0.35);
    expect(orreryPlanet.uniforms.hasTexture.value).toBe(1.0);
    expect(orreryPlanet.material.userData.albedoMap).not.toBe(orreryPlanet.material.userData.dataMap);
    orreryPlanet.dispose();

    expect(DUMMY_ALBEDO_TEXTURE).not.toBe(DUMMY_DATA_TEXTURE);
    expect(DUMMY_ALBEDO_TEXTURE.uuid).not.toBe(DUMMY_DATA_TEXTURE.uuid);
    expect(DUMMY_ALBEDO_TEXTURE.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(DUMMY_DATA_TEXTURE.colorSpace).toBe(THREE.NoColorSpace);

    const atmo = createTSLPlanetAtmosphereMaterial('#38bdf8', 0.65);
    const ring = createTSLPlanetRingMaterial('#d6c7b2', 0.8, 1.3, 2.4);
    const city = createTSLCityLightsShellMaterial({
      cityMap: tex,
      cityColor: '#fbbf24',
      intensity: 0.8,
    });
    expect(atmo.material.isNodeMaterial).toBe(true);
    expect(ring.material.isNodeMaterial).toBe(true);
    expect(city.material.isNodeMaterial).toBe(true);

    atmo.dispose();
    ring.dispose();
    city.dispose();
    tex.dispose();
  });

  it('constructs volumetric gas and dust cloud billboard geometries & NodeMaterials', () => {
    const count = 8;
    const geo = createTSLCloudBillboardGeometry(
      new Float32Array(count * 3),
      new Float32Array(count * 3).fill(0.8),
      new Float32Array(count).fill(12),
      new Float32Array(count).fill(1.2),
      count
    );
    expect(geo.instanceCount).toBe(count);
    expect(geo.getAttribute('aCenter')).toBeTruthy();

    const gas = createTSLGasCloudMaterial(0.18);
    const dust = createTSLDustCloudMaterial(0.22);
    expect(gas.material.isNodeMaterial).toBe(true);
    expect(gas.material.vertexNode).toBeTruthy();
    expect(dust.material.isNodeMaterial).toBe(true);
    expect(dust.material.vertexNode).toBeTruthy();

    gas.setOpacity(0.12);
    expect(gas.uniforms.opacity.value).toBe(0.12);

    geo.dispose();
    gas.dispose();
    dust.dispose();
  });
});

describe('TSL Black Hole, Nebula, Jets, Station, SkyDome & Sector Materials', () => {
  it('constructs both Schwarzschild black hole ray-marching NodeMaterials', () => {
    const lensed = createTSLBlackHoleLensedMaterial({ isSMBH: true, isAccreting: true, seed: 3.1 });
    const relativistic = createTSLBlackHoleRelativisticMaterial({ isSMBH: false });

    expect(lensed.material.isNodeMaterial).toBe(true);
    expect(lensed.material.side).toBe(THREE.BackSide);
    expect(relativistic.material.isNodeMaterial).toBe(true);
    expect(relativistic.material.vertexNode).toBeTruthy();

    lensed.dispose();
    relativistic.dispose();
  });

  it('constructs planetary nebula shells and relativistic jet cone NodeMaterials', () => {
    for (const morphology of ['ring', 'bipolar', 'cats-eye', 'crab-snr'] as const) {
      const pn = createTSLPlanetaryNebulaMaterial({
        innerColorHex: '#38bdf8',
        outerColorHex: '#f43f5e',
        accentColorHex: '#fbbf24',
        morphology,
        seed: 7,
        layer: 0,
      });
      expect(pn.material.isNodeMaterial).toBe(true);
      pn.updateTime(1.5);
      expect(pn.uniforms.time.value).toBe(1.5);
      pn.dispose();
    }

    for (const mode of ['pulsar', 'blackhole', 'smbh'] as const) {
      const jet = createTSLRelativisticJetMaterial({ mode, seed: 2 });
      expect(jet.material.isNodeMaterial).toBe(true);
      jet.dispose();
    }
  });

  it('constructs all 5 orbital station materials and shared material set', () => {
    const hull = createTSLStationHullMaterial({ baseColorHex: '#cbd5e1', trimColorHex: '#e3a849' });
    const solar = createTSLStationSolarMaterial();
    const truss = createTSLStationTrussMaterial();
    const biodome = createTSLStationBiodomeMaterial();
    const aura = createTSLStationAuraMaterial('#e3a849');
    const set = createTSLStationMaterialSet({
      empireColorHex: '#e3a849',
      hullBaseHex: '#cbd5e1',
      ringBaseHex: '#e2e8f0',
      windowDensity: 0.65,
      conduitGlow: 0.4,
      fresnelBoost: 0.3,
    });

    expect(hull.material.isNodeMaterial).toBe(true);
    expect(solar.material.isNodeMaterial).toBe(true);
    expect(truss.material.isNodeMaterial).toBe(true);
    expect(biodome.material.isNodeMaterial).toBe(true);
    expect(aura.material.isNodeMaterial).toBe(true);
    expect(set.hullMat.isNodeMaterial).toBe(true);
    expect(set.ringHullMat.isNodeMaterial).toBe(true);

    set.updateLightDir(new THREE.Vector3(0, 1, 0));
    expect(set.lightDirUniform.value.y).toBeCloseTo(1);

    hull.dispose();
    solar.dispose();
    truss.dispose();
    biodome.dispose();
    aura.dispose();
    set.dispose();
  });

  it('constructs sky dome, limb halo, and all galaxy/sector NodeMaterials', () => {
    const sky = createTSLSkyDomeMaterial({
      zenithHex: '#0b1e48',
      horizonHex: '#7fb3e8',
      sunColorHex: '#fff5dc',
      atmoDensity: 0.85,
      sunCosHalfAngle: Math.cos(0.01),
    });
    const limb = createTSLAtmosphereLimbMaterial('#7fb3e8', 0.65);
    const bubble = createTSLEmpireBubbleMaterial({ baseFill: 0.06, rimStrength: 0.45 });
    const reticle = createTSLReticleSphereMaterial('#e3a849');
    const bhMarker = createTSLBlackHoleMarkerMaterial({
      positions: new Float32Array([0, 0, 0]),
      colors: new Float32Array([1, 0.7, 0.3]),
      sizes: new Float32Array([8]),
      tilts: new Float32Array([0.4]),
      count: 1,
    });
    const pnMarker = createTSLPlanetaryNebulaMarkerMaterial({
      positions: new Float32Array([0, 0, 0]),
      innerColors: new Float32Array([0.2, 0.8, 1]),
      outerColors: new Float32Array([1, 0.3, 0.5]),
      sizes: new Float32Array([10]),
      morphs: new Float32Array([1]),
      count: 1,
    });
    const badge = createTSLColonyBadgeMaterial({
      positions: new Float32Array([0, 0, 0]),
      colors: new Float32Array([0.9, 0.6, 0.2]),
      kinds: new Float32Array([1]),
      counts: new Float32Array([3]),
      count: 1,
    });
    const lane = createTSLHyperlaneMaterial({ opacity: 0.5 });
    const glow = createTSLGlowSpriteMaterial({ colorHex: '#fbbf24' });

    expect(sky.material.isNodeMaterial).toBe(true);
    expect(limb.material.isNodeMaterial).toBe(true);
    expect(bubble.material.isNodeMaterial).toBe(true);
    expect(reticle.material.isNodeMaterial).toBe(true);
    expect(bhMarker.material.isSpriteNodeMaterial).toBe(true);
    expect(pnMarker.material.isSpriteNodeMaterial).toBe(true);
    expect(badge.material.isSpriteNodeMaterial).toBe(true);
    expect(lane.material.isNodeMaterial).toBe(true);
    expect(glow.material.isSpriteNodeMaterial).toBe(true);

    sky.dispose();
    limb.dispose();
    bubble.dispose();
    reticle.dispose();
    bhMarker.dispose();
    pnMarker.dispose();
    badge.dispose();
    lane.dispose();
    glow.dispose();
  });

  it('shares identical compiled WGSL pipeline cache keys across material instances', () => {
    const texA = makeDummyDataTexture();
    const texB = makeDummyDataTexture();

    const p1 = createTSLOrreryPlanetMaterial({
      albedoMap: texA, dataMap: texA, baseColorHex: '#ff6633', secondColorHex: '#221100', hasLava: true, seed: 1, opacity: 0.35, simplified: 1.0,
    });
    const p2 = createTSLOrreryPlanetMaterial({
      albedoMap: texB, dataMap: texB, baseColorHex: '#3399ff', secondColorHex: '#115522', hasOcean: true, seed: 99, opacity: 1.0, simplified: 0.0,
    });
    expect(p1.material.customProgramCacheKey()).toBe(p2.material.customProgramCacheKey());
    expect(p1.uniforms.opacity.value).toBe(0.35);
    expect(p1.uniforms.simplified.value).toBe(1.0);
    expect(p2.uniforms.opacity.value).toBe(1.0);
    expect(p2.uniforms.simplified.value).toBe(0.0);

    const a1 = createTSLPlanetAtmosphereMaterial('#38bdf8', 0.4);
    const a2 = createTSLPlanetAtmosphereMaterial('#f59e0b', 0.9);
    expect(a1.material.customProgramCacheKey()).toBe(a2.material.customProgramCacheKey());

    const r1 = createTSLPlanetRingMaterial('#cbd5e1', 0.5, 1.3, 2.1);
    const r2 = createTSLPlanetRingMaterial('#f5d0a9', 0.8, 1.5, 2.8);
    expect(r1.material.customProgramCacheKey()).toBe(r2.material.customProgramCacheKey());

    const s1 = createTSLOrreryStarMaterial('#ff8844');
    const s2 = createTSLOrreryStarMaterial('#88ccff');
    expect(s1.material.customProgramCacheKey()).toBe(s2.material.customProgramCacheKey());

    const c1 = createTSLStarCoronaMaterial('#ff8844', 0.5);
    const c2 = createTSLStarCoronaMaterial('#88ccff', 1.2);
    expect(c1.material.customProgramCacheKey()).toBe(c2.material.customProgramCacheKey());

    const z1 = createTSLZoneRingMaterial({ colorHex: '#10b981', innerRadius: 10, outerRadius: 20 });
    const z2 = createTSLZoneRingMaterial({ colorHex: '#3b82f6', innerRadius: 22, outerRadius: 48 });
    expect(z1.material.customProgramCacheKey()).toBe(z2.material.customProgramCacheKey());

    const st1 = createTSLStationMaterialSet({
      empireColorHex: '#f5b84c', hullBaseHex: '#cbd5e1', ringBaseHex: '#e2e8f0', windowDensity: 0.4, conduitGlow: 0.2, fresnelBoost: 0.1,
    });
    const st2 = createTSLStationMaterialSet({
      empireColorHex: '#38bdf8', hullBaseHex: '#94a3b8', ringBaseHex: '#cbd5e1', windowDensity: 0.8, conduitGlow: 0.7, fresnelBoost: 0.5,
    });
    expect(st1.hullMat.customProgramCacheKey()).toBe(st2.hullMat.customProgramCacheKey());
    expect(st1.ringHullMat.customProgramCacheKey()).toBe(st2.ringHullMat.customProgramCacheKey());
    expect(st1.solarMat.customProgramCacheKey()).toBe(st2.solarMat.customProgramCacheKey());
    expect(st1.trussMat.customProgramCacheKey()).toBe(st2.trussMat.customProgramCacheKey());
    expect(st1.biodomeMat.customProgramCacheKey()).toBe(st2.biodomeMat.customProgramCacheKey());
    expect(st1.auraMat.customProgramCacheKey()).toBe(st2.auraMat.customProgramCacheKey());

    p1.dispose(); p2.dispose();
    a1.dispose(); a2.dispose();
    r1.dispose(); r2.dispose();
    s1.dispose(); s2.dispose();
    c1.dispose(); c2.dispose();
    z1.dispose(); z2.dispose();
    st1.dispose(); st2.dispose();
    texA.dispose(); texB.dispose();

    const g1 = createTSLGasCloudMaterial(0.28);
    const g2 = createTSLGasCloudMaterial(0.11);
    expect(g1.material.customProgramCacheKey()).toBe(g2.material.customProgramCacheKey());
    const d1 = createTSLDustCloudMaterial(0.26);
    const d2 = createTSLDustCloudMaterial(0.09);
    expect(d1.material.customProgramCacheKey()).toBe(d2.material.customProgramCacheKey());
    const b1 = createTSLEmpireBubbleMaterial({ baseFill: 0.13, rimStrength: 0.58 });
    const b2 = createTSLEmpireBubbleMaterial({ baseFill: 0.04, rimStrength: 0.48 });
    expect(b1.material.customProgramCacheKey()).toBe(b2.material.customProgramCacheKey());
    const ret1 = createTSLReticleSphereMaterial('#e3a849');
    const ret2 = createTSLReticleSphereMaterial('#8db7dc');
    expect(ret1.material.customProgramCacheKey()).toBe(ret2.material.customProgramCacheKey());
    const hl1 = createTSLHyperlaneMaterial({ opacity: 0.34, pulseStrength: 0.0 });
    const hl2 = createTSLHyperlaneMaterial({ opacity: 0.95, pulseStrength: 0.4 });
    expect(hl1.material.customProgramCacheKey()).toBe(hl2.material.customProgramCacheKey());
    const gl1 = createTSLGlowSpriteMaterial({ colorHex: '#fbbf24', opacity: 0.3 });
    const gl2 = createTSLGlowSpriteMaterial({ colorHex: '#38bdf8', opacity: 0.8 });
    expect(gl1.material.customProgramCacheKey()).toBe(gl2.material.customProgramCacheKey());

    g1.dispose(); g2.dispose();
    d1.dispose(); d2.dispose();
    b1.dispose(); b2.dispose();
    ret1.dispose(); ret2.dispose();
    hl1.dispose(); hl2.dispose();
    gl1.dispose(); gl2.dispose();

    expect(PROCEDURAL_NOISE_TEXTURE).toBeInstanceOf(THREE.DataTexture);
    expect(PROCEDURAL_NOISE_TEXTURE.image.width).toBe(128);
    expect(PROCEDURAL_NOISE_TEXTURE.image.height).toBe(128);
    expect(PROCEDURAL_NOISE_TEXTURE.colorSpace).toBe(THREE.NoColorSpace);
    expect(PROCEDURAL_NOISE_TEXTURE.wrapS).toBe(THREE.RepeatWrapping);
    expect(PROCEDURAL_NOISE_TEXTURE.wrapT).toBe(THREE.RepeatWrapping);

    const bd1 = createTSLBrownDwarfMaterial({ colorHex: '#9a3412', seed: 1.5 });
    const bd2 = createTSLBrownDwarfMaterial({ colorHex: '#4c1d95', seed: 42.0 });
    expect(bd1.material.customProgramCacheKey()).toBe(bd2.material.customProgramCacheKey());
    bd1.dispose();
    bd2.dispose();

    const pn1 = createTSLPlanetaryNebulaMaterial({
      innerColorHex: '#38bdf8',
      outerColorHex: '#ec4899',
      accentColorHex: '#f59e0b',
      morphology: 'ring',
      seed: 1,
      layer: 0,
    });
    const pn2 = createTSLPlanetaryNebulaMaterial({
      innerColorHex: '#22c55e',
      outerColorHex: '#6366f1',
      accentColorHex: '#f43f5e',
      morphology: 'bipolar',
      seed: 9,
      layer: 1,
    });
    expect(pn1.material.customProgramCacheKey()).toBe(pn2.material.customProgramCacheKey());
    pn1.dispose();
    pn2.dispose();
  });

  it('constructs Pass 1 TSL sky billboards with zero-alloc slot updates, shared cache key, and safe disposal', () => {
    const referenceSprite = new THREE.Sprite();
    const sharedGeometry = referenceSprite.geometry;
    const onGeometryDispose = vi.fn();
    sharedGeometry.addEventListener('dispose', onGeometryDispose);

    try {
      const sky1 = createTSLSkyBillboard();
      const sky2 = createTSLSkyBillboard({ opacity: 0.75 });

      expect(sky1.maxCount).toBe(DEFAULT_SKY_BILLBOARD_MAX_COUNT);
      expect(sky1.material.isSpriteNodeMaterial).toBe(true);
      expect(sky1.material.transparent).toBe(true);
      expect(sky1.material.depthWrite).toBe(false);
      expect(sky1.material.depthTest).toBe(false);
      expect(sky1.material.blending).toBe(THREE.AdditiveBlending);
      expect(sky1.sprite.frustumCulled).toBe(false);
      expect(sky1.sprite.raycast(new THREE.Raycaster(), [])).toBeNull();
      expect(sky1.sprite.geometry).toBe(sharedGeometry);
      expect((sky1.sprite as THREE.Sprite & { count: number }).count).toBe(0);
      expect(sky1.sprite.visible).toBe(false);
      expect(sky1.material.customProgramCacheKey()).toBe(sky2.material.customProgramCacheKey());

      const prevPosVersion = sky1.positionAttribute.version;
      sky1.updateSlot(0, 100, 200, -300, 1.0, 0.85, 0.55, 22, 0.95, 1);
      sky1.updateSlot(1, -40, 12, 398, 0.35, 0.65, 1.0, 3.5, 0.6, 0);
      sky1.updateSlot(-1, 1, 1, 1, 1, 1, 1, 5, 1, 0);
      sky1.updateSlot(999, 1, 1, 1, 1, 1, 1, 5, 1, 0);
      sky1.commit(2);

      expect((sky1.sprite as THREE.Sprite & { count: number }).count).toBe(2);
      expect(sky1.sprite.visible).toBe(true);
      expect(sky1.positionAttribute.version).toBeGreaterThan(prevPosVersion);
      expect(Array.from((sky1.positionAttribute.array as Float32Array).slice(0, 6))).toEqual([
        100, 200, -300, -40, 12, 398,
      ]);
      expect((sky1.sizeAttribute.array as Float32Array)[0]).toBe(22);
      expect((sky1.alphaAttribute.array as Float32Array)[1]).toBeCloseTo(0.6);
      expect((sky1.kindAttribute.array as Float32Array)[0]).toBe(1);
      expect((sky1.kindAttribute.array as Float32Array)[1]).toBe(0);

      sky1.commit(0);
      expect((sky1.sprite as THREE.Sprite & { count: number }).count).toBe(0);
      expect(sky1.sprite.visible).toBe(false);

      const matDispose1 = vi.spyOn(sky1.material, 'dispose');
      const matDispose2 = vi.spyOn(sky2.material, 'dispose');
      sky1.dispose();
      sky2.dispose();

      expect(onGeometryDispose).not.toHaveBeenCalled();
      expect(matDispose1).toHaveBeenCalledTimes(1);
      expect(matDispose2).toHaveBeenCalledTimes(1);
    } finally {
      sharedGeometry.removeEventListener('dispose', onGeometryDispose);
    }
  });

  it('uses one shared pipeline for untextured planet-class shaded fallbacks', () => {
    const classes = [
      { baseColorHex: '#d4a373', secondColorHex: '#8d5524', gasFrac: 0.85 },
      { baseColorHex: '#38bdf8', secondColorHex: '#1d4ed8', isIceGiant: true, gasFrac: 0.4 },
      { baseColorHex: '#27272a', secondColorHex: '#18181b', oceanColorHex: '#f97316', hasLava: true, oceanCoverage: 0.6 },
      { baseColorHex: '#22c55e', secondColorHex: '#15803d', oceanColorHex: '#0284c7', hasOcean: true, oceanCoverage: 0.7 },
      { baseColorHex: '#bae6fd', secondColorHex: '#7dd3fc', iceCapColorHex: '#f0f9ff', isIcy: true, iceFrac: 0.7 },
      { baseColorHex: '#a8a29e', secondColorHex: '#57534e' },
    ];

    const handles = classes.map((cfg) =>
      createTSLOrreryPlanetMaterial({
        albedoMap: DUMMY_ALBEDO_TEXTURE,
        dataMap: DUMMY_DATA_TEXTURE,
        hasTexture: false,
        ...cfg,
      })
    );

    const expectedKey = handles[0].material.customProgramCacheKey();
    for (const h of handles) {
      expect(h.uniforms.hasTexture.value).toBe(0);
      expect(h.material.customProgramCacheKey()).toBe(expectedKey);
      h.dispose();
    }
  });
});
