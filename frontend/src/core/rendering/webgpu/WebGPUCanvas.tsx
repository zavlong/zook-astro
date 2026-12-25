/**
 * Zook Astro — Reusable WebGPU-First React Three Fiber `<WebGPUCanvas>`
 *
 * Drop-in replacement for `@react-three/fiber`'s `<Canvas>` that injects an
 * asynchronously initialized `WebGPURenderer` (falling back seamlessly to
 * WebGL2 if a browser lacks `navigator.gpu`), safely handles React 19
 * StrictMode double-mount/unmount lifecycles, and wraps GPU failures in a
 * clean observatory-styled error boundary.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, type CanvasProps } from '@react-three/fiber';
import * as THREE from 'three';
import { createR3FWebGPUGLFactory } from './createWebGPURenderer';

export interface WebGPUCanvasProps extends Omit<CanvasProps, 'gl'> {
  /** Force WebGL2 backend (for diagnostics or fallback testing). */
  forceWebGL?: boolean;
  antialias?: boolean;
  alpha?: boolean;
  powerPreference?: GPUPowerPreference;
  logarithmicDepthBuffer?: boolean;
  highPrecisionModelView?: boolean;
  toneMapping?: THREE.ToneMapping;
  toneMappingExposure?: number;
  /** Invoked once `renderer.init()` resolves with the active GPU backend. */
  onBackendReady?: (backend: 'webgpu' | 'webgl2') => void;
  /** Custom fallback UI rendered if both WebGPU and WebGL2 fail to initialize. */
  errorFallback?: React.ReactNode;
}

interface ErrorBoundaryProps {
  fallback?: React.ReactNode;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

class WebGPUErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  render(): React.ReactNode {
    if (this.state.error) {
      if (this.props.fallback) return this.props.fallback;
      return (
        <div
          role="alert"
          className="w-full h-full flex flex-col items-center justify-center gap-2 bg-canvas text-ink-2 p-6 text-center"
        >
          <span className="zk-label text-warn">3D Viewport Unavailable</span>
          <p className="text-[13px] max-w-md text-ink-2">
            Neither WebGPU nor WebGL2 could be initialized in this browser context.
          </p>
          <span className="font-mono text-[11px] text-ink-3">
            {this.state.error.message}
          </span>
        </div>
      );
    }
    return this.props.children;
  }
}

export const WebGPUCanvas: React.FC<WebGPUCanvasProps> = ({
  forceWebGL = false,
  antialias = true,
  alpha = true,
  dpr = [1, 1.5],
  powerPreference = 'high-performance',
  logarithmicDepthBuffer = false,
  highPrecisionModelView = true,
  toneMapping = THREE.ACESFilmicToneMapping,
  toneMappingExposure = 1.0,
  onBackendReady,
  onCreated,
  errorFallback,
  children,
  ...canvasProps
}) => {
  const mountGenRef = useRef(0);
  const mountedRef = useRef(true);
  const onBackendReadyRef = useRef(onBackendReady);
  onBackendReadyRef.current = onBackendReady;
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    const currentGen = ++mountGenRef.current;
    return () => {
      if (mountGenRef.current === currentGen) {
        mountedRef.current = false;
      }
    };
  }, []);

  const glFactory = useMemo(() => {
    const gen = mountGenRef.current;
    return createR3FWebGPUGLFactory({
      forceWebGL,
      antialias,
      alpha,
      powerPreference,
      logarithmicDepthBuffer,
      highPrecisionModelView,
      toneMapping,
      toneMappingExposure,
      isActive: () => mountedRef.current && mountGenRef.current >= gen,
      onBackendReady: (backend) => {
        if (mountedRef.current && mountGenRef.current >= gen) {
          setIsReady(true);
        }
        onBackendReadyRef.current?.(backend);
      },
    });
  }, [
    forceWebGL,
    antialias,
    alpha,
    powerPreference,
    logarithmicDepthBuffer,
    highPrecisionModelView,
    toneMapping,
    toneMappingExposure,
  ]);

  return (
    <WebGPUErrorBoundary fallback={errorFallback}>
      <div className="relative w-full h-full">
        <Canvas
          {...canvasProps}
          dpr={dpr}
          gl={glFactory}
          onCreated={(state) => {
            if (mountedRef.current) setIsReady(true);
            onCreated?.(state);
          }}
        >
          {children}
        </Canvas>
        {!isReady && (
          <div
            aria-live="polite"
            className="pointer-events-none absolute inset-0 flex items-center justify-center bg-canvas/80 transition-opacity duration-300"
          >
            <div className="flex items-center gap-2.5 px-3.5 py-2 rounded-full zk-overlay-panel text-[11px] font-mono text-ink-2">
              <span className="size-2 rounded-full bg-accent animate-pulse" />
              <span>Initializing WebGPU Viewport…</span>
            </div>
          </div>
        )}
      </div>
    </WebGPUErrorBoundary>
  );
};
