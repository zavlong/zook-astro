/**
 * Zook Astro — WebGPU Renderer & TSL Shader Library Unit Tests
 *
 * Verifies every TSL NodeMaterial factory, instanced billboard starfield,
 * pub/sub GPU backend store, and barrel export cleanly under Node/jsdom
 * without requiring a live WebGPU adapter.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as THREE from 'three';
import {
  WebGPUCanvas,
  createR3FWebGPUGLFactory,
  patchWebGPUAttributeDisposal,
  detectWebGPUSupport,
  getGpuBackendInfo,
  setGpuBackendInfo,
  resetGpuBackendInfo,
  subscribeGpuBackend,
  useGpuBackend,
  recordGpuFrame,
  getGpuFps,
  resetGpuFps,
  getDefaultPixelRatio,
  DEFAULT_MAX_DPR,
  createInstancedStarfield,
  createTSLZoneRingMaterial,
  createTSLStarMaterial,
  createTSLOrreryStarMaterial,
  createTSLBrownDwarfMaterial,
  createTSLStarCoronaMaterial,
  createTSLPlanetMaterial,
  createTSLOrreryPlanetMaterial,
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
  createTSLEmpireBubbleMaterial,
  createTSLReticleSphereMaterial,
  createTSLBlackHoleMarkerMaterial,
  createTSLPlanetaryNebulaMarkerMaterial,
  createTSLColonyBadgeMaterial,
  createTSLHyperlaneMaterial,
  createTSLGlowSpriteMaterial,
  type StarfieldSpriteStyle,
} from './index';

function makeDummyDataTexture(): THREE.DataTexture {
  const data = new Uint8Array([255, 128, 64, 255]);
  const tex = new THREE.DataTexture(data, 1, 1);
  tex.needsUpdate = true;
  return tex;
}

describe('GPU Backend Telemetry Store', () => {
  beforeEach(() => {
    resetGpuBackendInfo();
  });

  it('initializes in "initializing" state and notifies subscribers on updates', () => {
    expect(getGpuBackendInfo()).toEqual({ backend: 'initializing', isFallback: false });

    const events: string[] = [];
    const unsubscribe = subscribeGpuBackend(() => {
      events.push(getGpuBackendInfo().backend);
    });

    setGpuBackendInfo({ backend: 'webgpu', isFallback: false });
    expect(getGpuBackendInfo()).toEqual({ backend: 'webgpu', isFallback: false });
    // Duplicate state should be ignored (no redundant renders)
    setGpuBackendInfo({ backend: 'webgpu', isFallback: false });
    setGpuBackendInfo({ backend: 'webgl2', isFallback: true });
    unsubscribe();
    setGpuBackendInfo({ backend: 'error', isFallback: true, error: 'no adapter' });

    expect(events).toEqual(['webgpu', 'webgl2']);
    expect(typeof useGpuBackend).toBe('function');
    expect(typeof detectWebGPUSupport()).toBe('boolean');
  });

  it('exports WebGPUCanvas and async R3F GL factory cleanly', () => {
    expect(typeof WebGPUCanvas).toBe('function');
    const factory = createR3FWebGPUGLFactory({ antialias: true });
    expect(typeof factory).toBe('function');
  });

  it('tracks rolling GPU FPS via recordGpuFrame / getGpuFps and caps default DPR at 1.5', () => {
    resetGpuFps();
    expect(getGpuFps().samples).toBe(0);
    // Simulate 10 frames at ~120fps (8.333ms per frame)
    let t = 1000;
    recordGpuFrame(t);
    for (let i = 0; i < 10; i++) {
      t += 8.333;
      recordGpuFrame(t);
    }
    const snap = getGpuFps();
    expect(snap.samples).toBe(10);
    expect(snap.fps).toBeGreaterThan(115);
    expect(snap.fps).toBeLessThan(125);
    expect(DEFAULT_MAX_DPR).toBe(1.5);
    expect(getDefaultPixelRatio()).toBeLessThanOrEqual(1.5);
    resetGpuFps();
  });
});

describe('Instanced WebGPU Billboard Starfield', () => {
  const styles: StarfieldSpriteStyle[] = [
    'soft-glow',
    'diffraction-giant',
    'nebula-wisp',
    'galaxy-glow',
    'sector-spectral',
    'texture',
  ];

  it.each(styles)('constructs instanced SpriteNodeMaterial for style "%s"', (style) => {
    const count = 16;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3).fill(1);
    const sizes = new Float32Array(count).fill(4);
    const alphas = new Float32Array(count).fill(0.9);
    const kinds = new Float32Array(count).map((_, i) => i % 9);
    const phases = new Float32Array(count).map((_, i) => i * 0.5);
    const dummyTex = style === 'texture' ? makeDummyDataTexture() : null;

    const sf = createInstancedStarfield({
      positions,
      colors,
      sizes,
      alphas,
      kinds,
      phases,
      count,
      style,
      map: dummyTex,
      twinkleSpeed: style === 'soft-glow' ? 1.5 : 0,
    });

    expect(sf.material.isSpriteNodeMaterial).toBe(true);
    expect(sf.material.isNodeMaterial).toBe(true);
    expect(sf.material.positionNode).toBeTruthy();
    expect(sf.material.scaleNode).toBeTruthy();
    expect(sf.material.colorNode).toBeTruthy();
    expect((sf.sprite as THREE.Sprite & { count: number }).count).toBe(count);
    expect(sf.sprite.frustumCulled).toBe(false);
    // Starfield sprites disable raycasting by default so they never block 3D clicks
    expect(sf.sprite.raycast(new THREE.Raycaster(), [])).toBeNull();

    sf.uniforms.opacity.value = 0.5;
    expect(sf.uniforms.opacity.value).toBe(0.5);

    const nextAlphas = new Float32Array(count).fill(0.25);
    sf.updateAlphas(nextAlphas);
    expect((sf.alphaAttribute.array as Float32Array)[0]).toBe(0.25);

    sf.dispose();
    dummyTex?.dispose();
  });
});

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
      cloudOpacity: 0.6,
      starColorHex: '#fff5d6',
      planetType: 'Habitable Ocean',
    });
    expect(planet.material.isNodeMaterial).toBe(true);
    planet.updateSunPosition(new THREE.Vector3(10, 0, 0));
    expect(planet.uniforms.sunPosition.value.x).toBe(10);
    planet.dispose();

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
    orreryPlanet.applyTexturePack(tex, tex, 256, 128, 0.35);
    expect(orreryPlanet.uniforms.hasTexture.value).toBe(1.0);
    orreryPlanet.dispose();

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

  it('constructs additive feathered TSL orbital zone ring materials (band & line modes)', () => {
    const hz = createTSLZoneRingMaterial({
      colorHex: '#10b981',
      innerRadius: 12,
      outerRadius: 24,
      bandOpacity: 0.065,
      rimOpacity: 0.28,
    });
    const snow = createTSLZoneRingMaterial({
      colorHex: '#bae6fd',
      innerRadius: 34.5,
      outerRadius: 35.5,
      rimOpacity: 0.28,
      isLine: true,
    });

    expect(hz.material.isNodeMaterial).toBe(true);
    expect(hz.material.transparent).toBe(true);
    expect(hz.material.depthWrite).toBe(false);
    expect(hz.material.blending).toBe(THREE.AdditiveBlending);
    expect(hz.material.colorNode).toBeTruthy();
    expect(hz.uniforms.bandOpacity.value).toBeCloseTo(0.065);
    expect(hz.uniforms.rimOpacity.value).toBeCloseTo(0.28);

    expect(snow.material.isNodeMaterial).toBe(true);
    expect(snow.material.blending).toBe(THREE.AdditiveBlending);
    expect(snow.material.depthWrite).toBe(false);
    expect(snow.material.colorNode).toBeTruthy();

    hz.dispose();
    snow.dispose();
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
});

describe('WebGPU Disposal Safety Regressions', () => {
  it('never disposes THREE.Sprite shared default geometry in instancedStarfield or tslSectorSprites', () => {
    const referenceSprite = new THREE.Sprite();
    const sharedGeometry = referenceSprite.geometry;
    const onGeometryDispose = vi.fn();
    sharedGeometry.addEventListener('dispose', onGeometryDispose);

    try {
      const sf = createInstancedStarfield({
        positions: new Float32Array([0, 0, 0, 1, 2, 3]),
        colors: new Float32Array([1, 1, 1, 0.5, 0.7, 1]),
        sizes: new Float32Array([2, 3]),
        count: 2,
      });
      const bh = createTSLBlackHoleMarkerMaterial({
        positions: new Float32Array([0, 0, 0]),
        colors: new Float32Array([1, 0.7, 0.3]),
        sizes: new Float32Array([8]),
        tilts: new Float32Array([0.4]),
        count: 1,
      });
      const pn = createTSLPlanetaryNebulaMarkerMaterial({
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

      expect(sf.sprite.geometry).toBe(sharedGeometry);
      expect(bh.sprite.geometry).toBe(sharedGeometry);
      expect(pn.sprite.geometry).toBe(sharedGeometry);
      expect(badge.sprite.geometry).toBe(sharedGeometry);

      const matDisposes = [
        vi.spyOn(sf.material, 'dispose'),
        vi.spyOn(bh.material, 'dispose'),
        vi.spyOn(pn.material, 'dispose'),
        vi.spyOn(badge.material, 'dispose'),
      ];

      sf.dispose();
      bh.dispose();
      pn.dispose();
      badge.dispose();

      expect(onGeometryDispose).not.toHaveBeenCalled();
      for (const spy of matDisposes) {
        expect(spy).toHaveBeenCalledTimes(1);
      }
    } finally {
      sharedGeometry.removeEventListener('dispose', onGeometryDispose);
    }
  });

  it('guards WebGPUAttributeUtils.destroyAttribute against undefined buffer and interleaved double-destroy', () => {
    const interleaved = new THREE.InterleavedBuffer(new Float32Array(10), 5);
    const posAttr = new THREE.InterleavedBufferAttribute(interleaved, 3, 0, false);
    const uvAttr = new THREE.InterleavedBufferAttribute(interleaved, 2, 3, false);
    const orphanAttr = new THREE.BufferAttribute(new Float32Array(3), 3);

    const destroySpy = vi.fn();
    const store = new Map<unknown, { buffer?: { destroy: () => void } }>();
    store.set(interleaved, { buffer: { destroy: destroySpy } });

    const fakeBackend = {
      get: (key: unknown) => store.get(key) ?? {},
      delete: (key: unknown) => {
        store.delete(key);
      },
      attributeUtils: {
        _getBufferAttribute: (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) =>
          (attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute
            ? (attr as THREE.InterleavedBufferAttribute).data
            : attr,
        destroyAttribute(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
          const data = fakeBackend.get(this._getBufferAttribute(attr));
          // Replicates three@0.174.0 throwing when data.buffer is undefined
          data.buffer!.destroy();
          fakeBackend.delete(attr);
        },
      },
    };

    patchWebGPUAttributeDisposal({ backend: fakeBackend });

    // 1. Live interleaved attribute destroys buffer once and clears interleaved key
    expect(() => fakeBackend.attributeUtils.destroyAttribute(posAttr)).not.toThrow();
    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(store.has(interleaved)).toBe(false);

    // 2. Second interleaved sibling sharing the same buffer does not crash
    expect(() => fakeBackend.attributeUtils.destroyAttribute(uvAttr)).not.toThrow();
    expect(destroySpy).toHaveBeenCalledTimes(1);

    // 3. Attribute with no GPU buffer entry does not throw TypeError
    expect(() => fakeBackend.attributeUtils.destroyAttribute(orphanAttr)).not.toThrow();
  });
});
