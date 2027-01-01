/**
 * Zook Astro — WebGPU Renderer Core, FPS Probe, Starfield & Disposal Safety Tests
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as THREE from 'three';
import { highpModelNormalViewMatrix, highpModelViewMatrix } from 'three/tsl';
import {
  WebGPUCanvas,
  createR3FWebGPUGLFactory,
  configureHighPrecisionModelView,
  patchWebGPUAttributeDisposal,
  acquireSharedWebGPUDevice,
  resetSharedWebGPUDevice,
  detectWebGPUSupport,
  getGpuBackendInfo,
  setGpuBackendInfo,
  resetGpuBackendInfo,
  subscribeGpuBackend,
  useGpuBackend,
  recordGpuFrame,
  getGpuFps,
  useGpuFps,
  resetGpuFps,
  getDefaultPixelRatio,
  DEFAULT_MAX_DPR,
  createInstancedStarfield,
  createTSLZoneRingMaterial,
  createTSLBlackHoleMarkerMaterial,
  createTSLPlanetaryNebulaMarkerMaterial,
  createTSLColonyBadgeMaterial,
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
    expect(typeof useGpuFps).toBe('function');
    expect(typeof detectWebGPUSupport()).toBe('boolean');
  });

  it('exports WebGPUCanvas and async R3F GL factory cleanly', () => {
    expect(typeof WebGPUCanvas).toBe('function');
    const factory = createR3FWebGPUGLFactory({ antialias: true });
    expect(typeof factory).toBe('function');
  });

  it('configures Float64 high-precision modelViewMatrix nodes and resets to null when disabled', () => {
    const fakeRenderer: { nodes?: { modelViewMatrix?: unknown; modelNormalViewMatrix?: unknown } } =
      { nodes: {} };

    configureHighPrecisionModelView(fakeRenderer);
    expect(fakeRenderer.nodes?.modelViewMatrix).toBe(highpModelViewMatrix);
    expect(fakeRenderer.nodes?.modelViewMatrix).toBeTruthy();
    expect(fakeRenderer.nodes?.modelNormalViewMatrix).toBe(highpModelNormalViewMatrix);

    configureHighPrecisionModelView(fakeRenderer, false);
    expect(fakeRenderer.nodes?.modelViewMatrix).toBeNull();
    expect(fakeRenderer.nodes?.modelNormalViewMatrix).toBeNull();

    // three@0.188+ exposes `renderer.highPrecision` boolean setter directly.
    const r188Renderer: { highPrecision: boolean } = { highPrecision: false };
    configureHighPrecisionModelView(r188Renderer, true);
    expect(r188Renderer.highPrecision).toBe(true);
    configureHighPrecisionModelView(r188Renderer, false);
    expect(r188Renderer.highPrecision).toBe(false);

    expect(() => configureHighPrecisionModelView({})).not.toThrow();
  });

  it('tracks rolling GPU FPS via recordGpuFrame / getGpuFps and caps default DPR at 1.5', () => {
    resetGpuFps();
    expect(getGpuFps().samples).toBe(0);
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

  it('shares a single GPUDevice, requests clamped high limits, retries gracefully, and resets on device.lost', async () => {
    resetSharedWebGPUDevice();
    const origNav = (globalThis as { navigator?: unknown }).navigator;
    const makeFakeDevice = () => {
      let resolveLost!: (info: { reason: string; message: string }) => void;
      const lost = new Promise<{ reason: string; message: string }>((r) => {
        resolveLost = r;
      });
      return { device: { lost } as unknown as GPUDevice, resolveLost };
    };
    const fake1 = makeFakeDevice();
    const fake2 = makeFakeDevice();
    const dev1 = fake1.device;
    const dev2 = fake2.device;
    const requestDevice = vi
      .fn()
      .mockRejectedValueOnce(new Error('limits unsupported'))
      .mockRejectedValueOnce(new Error('feature unsupported'))
      .mockResolvedValueOnce(dev1)
      .mockResolvedValueOnce(dev2);
    const requestAdapter = vi.fn().mockResolvedValue({
      features: new Set(['shader-f16']),
      limits: {
        maxStorageBufferBindingSize: 2_147_483_648,
        maxBufferSize: 4_294_967_296,
      },
      requestDevice,
    });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { gpu: { requestAdapter } },
    });
    try {
      const [a, b] = await Promise.all([
        acquireSharedWebGPUDevice('high-performance'),
        acquireSharedWebGPUDevice('low-power'),
      ]);
      const c = await acquireSharedWebGPUDevice();
      expect(a).toBe(dev1);
      expect(b).toBe(dev1);
      expect(c).toBe(dev1);
      expect(requestAdapter).toHaveBeenCalledTimes(1);
      expect(requestDevice).toHaveBeenCalledTimes(3);
      expect(requestDevice).toHaveBeenNthCalledWith(1, {
        requiredFeatures: ['shader-f16'],
        requiredLimits: {
          maxStorageBufferBindingSize: 1_073_741_824,
          maxBufferSize: 2_147_483_648,
        },
      });
      expect(requestDevice).toHaveBeenNthCalledWith(2, { requiredFeatures: ['shader-f16'] });
      expect(requestDevice).toHaveBeenNthCalledWith(3);

      fake1.resolveLost({ reason: 'unknown', message: 'simulated loss' });
      await new Promise((r) => setTimeout(r, 0));

      const d = await acquireSharedWebGPUDevice();
      expect(d).toBe(dev2);
      expect(requestAdapter).toHaveBeenCalledTimes(2);
    } finally {
      resetSharedWebGPUDevice();
      if (origNav === undefined) {
        Reflect.deleteProperty(globalThis, 'navigator');
      } else {
        Object.defineProperty(globalThis, 'navigator', { configurable: true, value: origNav });
      }
    }
  });
});

describe('Instanced WebGPU Billboard Starfield & Zone Rings', () => {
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
    expect(sf.sprite.raycast(new THREE.Raycaster(), [])).toBeNull();

    sf.uniforms.opacity.value = 0.5;
    expect(sf.uniforms.opacity.value).toBe(0.5);

    const nextAlphas = new Float32Array(count).fill(0.25);
    sf.updateAlphas(nextAlphas);
    expect((sf.alphaAttribute.array as Float32Array)[0]).toBe(0.25);

    sf.dispose();
    dummyTex?.dispose();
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
          data.buffer!.destroy();
          fakeBackend.delete(attr);
        },
      },
    };

    patchWebGPUAttributeDisposal({ backend: fakeBackend });

    expect(() => fakeBackend.attributeUtils.destroyAttribute(posAttr)).not.toThrow();
    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(store.has(interleaved)).toBe(false);

    expect(() => fakeBackend.attributeUtils.destroyAttribute(uvAttr)).not.toThrow();
    expect(destroySpy).toHaveBeenCalledTimes(1);

    expect(() => fakeBackend.attributeUtils.destroyAttribute(orphanAttr)).not.toThrow();

    // three@0.188+ moved `_getBufferAttribute` onto `backend.getBufferAttribute`.
    const r188DestroySpy = vi.fn();
    const r188Store = new Map<unknown, { buffer?: { destroy: () => void } }>();
    r188Store.set(interleaved, { buffer: { destroy: r188DestroySpy } });
    const r188Backend = {
      get: (key: unknown) => r188Store.get(key) ?? {},
      delete: (key: unknown) => {
        r188Store.delete(key);
      },
      getBufferAttribute: (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) =>
        (attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute
          ? (attr as THREE.InterleavedBufferAttribute).data
          : attr,
      attributeUtils: {
        destroyAttribute(attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
          const bufKey = r188Backend.getBufferAttribute(attr);
          const data = r188Backend.get(bufKey);
          data.buffer!.destroy();
          r188Backend.delete(bufKey);
        },
      },
    };
    patchWebGPUAttributeDisposal({ backend: r188Backend });
    expect(() => r188Backend.attributeUtils.destroyAttribute(posAttr)).not.toThrow();
    expect(r188DestroySpy).toHaveBeenCalledTimes(1);
    expect(() => r188Backend.attributeUtils.destroyAttribute(uvAttr)).not.toThrow();
    expect(r188DestroySpy).toHaveBeenCalledTimes(1);
  });
});
