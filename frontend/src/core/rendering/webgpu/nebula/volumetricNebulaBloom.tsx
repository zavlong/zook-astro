/**
 * Zook Astro — Optional WebGPU HDR Bloom Pipeline for Splatbox Nebula View
 *
 * Uses Three.js r188 `RenderPipeline` + `bloom()` (`BloomNode.js`) inside R3F
 * via priority-1 `useFrame`. Yields gracefully on WebGL2 or if disabled.
 */

import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { RenderPipeline, type WebGPURenderer } from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export interface VolumetricNebulaBloomProps {
  enabled: boolean;
  isWebGpu: boolean;
  strength?: number;
  radius?: number;
  threshold?: number;
}

export const VolumetricNebulaBloom: React.FC<VolumetricNebulaBloomProps> = ({
  enabled,
  isWebGpu,
  strength = 0.20,
  radius = 0.34,
  threshold = 0.88,
}) => {
  const { gl, scene, camera } = useThree();
  const pipelineRef = useRef<RenderPipeline | null>(null);
  const failedRef = useRef(false);

  useEffect(() => {
    failedRef.current = false;
    if (!enabled || !isWebGpu) {
      pipelineRef.current = null;
      return;
    }

    let pipeline: RenderPipeline | null = null;
    try {
      const renderer = gl as unknown as WebGPURenderer;
      pipeline = new RenderPipeline(renderer);
      const scenePass = pass(scene, camera);
      const sceneColor = scenePass.getTextureNode('output');
      const bloomNode = bloom(sceneColor, strength, radius, threshold);
      pipeline.outputNode = sceneColor.add(bloomNode);
      pipelineRef.current = pipeline;
    } catch (err) {
      console.warn('[VolumetricNebulaBloom] Disabled due to init error:', err);
      failedRef.current = true;
      pipelineRef.current = null;
    }

    return () => {
      pipelineRef.current = null;
      if (pipeline) {
        try {
          pipeline.dispose();
        } catch {
          // Ignore double-dispose during StrictMode teardown
        }
      }
    };
  }, [enabled, isWebGpu, gl, scene, camera, strength, radius, threshold]);

  useFrame(() => {
    if (!enabled || !isWebGpu || failedRef.current) return;
    const pipeline = pipelineRef.current;
    if (!pipeline) return;
    try {
      pipeline.render();
    } catch (err) {
      console.warn('[VolumetricNebulaBloom] Render error; falling back:', err);
      failedRef.current = true;
      pipelineRef.current = null;
    }
  }, enabled && isWebGpu ? 1 : 0);

  return null;
};
