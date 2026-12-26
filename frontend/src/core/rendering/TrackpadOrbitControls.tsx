/**
 * Zook Astro — Native Apple Magic Trackpad + Mouse OrbitControls Wrapper
 *
 * Wraps `@react-three/drei`'s `OrbitControls` with ergonomic macOS Magic Trackpad
 * and discrete mouse wheel handling:
 * - Intercepts `wheel` on `gl.domElement` in capture phase (`passive: false`) so
 *   OrbitControls never fights trackpad gestures and browser overscroll/zoom never fires.
 * - `e.ctrlKey === true` (macOS trackpad pinch): smooth multiplicative dolly zoom.
 * - Trackpad horizontal/diagonal two-finger swipe (`|deltaX| > 0.5` or brief latch):
 *   smooth view-plane pan scaled cleanly to camera distance & FOV (like Apple Maps / Figma).
 *   Hold `Shift` or `Alt` during wheel/swipe to orbit yaw/pitch instead.
 * - Vertical mouse wheel (`deltaMode !== 0` or pure vertical `|deltaX| <= 0.5`, including
 *   Windows high-DPI fractional `deltaY` and smooth-scroll wheels): crisp multiplicative dolly zoom.
 * - Preserves Left-drag orbit, Right-drag / Shift+Left-drag pan, and `useOrbitKeyboardNav`.
 */

import React, { useCallback, useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';
import { clamp } from '../math/mathUtils';

export type WheelGestureKind =
  | 'pinch-zoom'
  | 'trackpad-pan'
  | 'trackpad-orbit'
  | 'wheel-zoom';

export interface WheelGestureClassifierState {
  lastTrackpadTs: number;
}

export interface WheelLikeEvent {
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  deltaMode: number;
  deltaX: number;
  deltaY: number;
}

const TRACKPAD_LATCH_MS = 120;
const HORIZONTAL_SWIPE_THRESHOLD_PX = 0.5;

export function createWheelGestureClassifier(): WheelGestureClassifierState {
  return { lastTrackpadTs: -Infinity };
}

export function normalizeWheelDeltaY(e: Pick<WheelLikeEvent, 'deltaMode' | 'deltaY'>): number {
  if (e.deltaMode === 1) return e.deltaY * 24;
  if (e.deltaMode === 2) return e.deltaY * 240;
  return e.deltaY;
}

/**
 * Classifies a wheel event into Apple Magic Trackpad pinch, trackpad two-finger pan/orbit,
 * or mouse wheel zoom. Pure vertical pixel-mode deltas (including Windows high-DPI fractional
 * wheel steps like 80 / 66.67 / 53.33 and smooth-scroll wheels) always classify as wheel-zoom.
 */
export function classifyWheelGesture(
  e: WheelLikeEvent,
  state?: WheelGestureClassifierState,
  nowMs?: number
): WheelGestureKind {
  if (e.ctrlKey) {
    return 'pinch-zoom';
  }
  if (e.shiftKey || e.altKey) {
    if (e.deltaX !== 0 || e.deltaY !== 0) {
      return 'trackpad-orbit';
    }
  }
  if (e.deltaMode !== 0) {
    return 'wheel-zoom';
  }

  const now = nowMs ?? performance.now();
  const hasHorizontalSignal = Math.abs(e.deltaX) > HORIZONTAL_SWIPE_THRESHOLD_PX;
  const withinLatch = state !== undefined && now - state.lastTrackpadTs <= TRACKPAD_LATCH_MS;

  if (hasHorizontalSignal || withinLatch) {
    if (state && hasHorizontalSignal) state.lastTrackpadTs = now;
    return e.shiftKey || e.altKey ? 'trackpad-orbit' : 'trackpad-pan';
  }

  return 'wheel-zoom';
}

export type TrackpadOrbitControlsProps = React.ComponentProps<typeof OrbitControls> & {
  panSpeedMultiplier?: number;
  zoomSpeedMultiplier?: number;
  orbitSpeedMultiplier?: number;
  /** Invoked when a trackpad/wheel gesture moves the camera (useful to cancel preset lerps). */
  onInteract?: () => void;
};

export const TrackpadOrbitControls = React.forwardRef<
  OrbitControlsImpl,
  TrackpadOrbitControlsProps
>(function TrackpadOrbitControls(
  {
    panSpeedMultiplier = 1.0,
    zoomSpeedMultiplier = 1.0,
    orbitSpeedMultiplier = 1.0,
    onInteract,
    onStart,
    ...orbitProps
  },
  forwardedRef
) {
  const { camera, gl } = useThree();
  const internalRef = useRef<OrbitControlsImpl | null>(null);
  const classifierStateRef = useRef<WheelGestureClassifierState>(createWheelGestureClassifier());

  const onInteractRef = useRef(onInteract);
  onInteractRef.current = onInteract;
  const enabledPropRef = useRef(orbitProps.enabled !== false);
  enabledPropRef.current = orbitProps.enabled !== false;
  const panMultRef = useRef(panSpeedMultiplier);
  panMultRef.current = panSpeedMultiplier;
  const zoomMultRef = useRef(zoomSpeedMultiplier);
  zoomMultRef.current = zoomSpeedMultiplier;
  const orbitMultRef = useRef(orbitSpeedMultiplier);
  orbitMultRef.current = orbitSpeedMultiplier;

  // Scratch math objects (zero per-event GC allocations)
  const offsetRef = useRef(new THREE.Vector3());
  const rightRef = useRef(new THREE.Vector3());
  const camUpRef = useRef(new THREE.Vector3());
  const panDeltaRef = useRef(new THREE.Vector3());
  const sphericalRef = useRef(new THREE.Spherical());

  const setRefs = useCallback(
    (instance: OrbitControlsImpl | null) => {
      internalRef.current = instance;
      if (typeof forwardedRef === 'function') {
        forwardedRef(instance);
      } else if (forwardedRef) {
        (forwardedRef as React.MutableRefObject<OrbitControlsImpl | null>).current = instance;
      }
    },
    [forwardedRef]
  );

  useEffect(() => {
    const dom = gl.domElement;
    if (!dom) return;

    const prevOverscroll = dom.style.overscrollBehavior;
    const prevTouchAction = dom.style.touchAction;
    dom.style.overscrollBehavior = 'none';
    dom.style.touchAction = 'none';

    const applyDollyZoom = (ctrl: OrbitControlsImpl, zoomScale: number) => {
      if (!ctrl.enableZoom) return;

      if (camera instanceof THREE.OrthographicCamera) {
        const minZ = Number.isFinite(ctrl.minZoom) ? ctrl.minZoom : 0.01;
        const maxZ = Number.isFinite(ctrl.maxZoom) ? ctrl.maxZoom : 1000;
        camera.zoom = clamp(camera.zoom / zoomScale, minZ, maxZ);
        camera.updateProjectionMatrix();
        ctrl.update();
        return;
      }

      const offset = offsetRef.current;
      offset.subVectors(camera.position, ctrl.target);
      const curDist = offset.length();
      if (curDist < 1e-8) return;

      const minDist = Math.max(1e-5, Number.isFinite(ctrl.minDistance) ? ctrl.minDistance : 0.001);
      const maxDist = Number.isFinite(ctrl.maxDistance) ? ctrl.maxDistance : 1e9;
      const nextDist = clamp(curDist * zoomScale, minDist, maxDist);

      offset.multiplyScalar(nextDist / curDist);
      camera.position.copy(ctrl.target).add(offset);
      ctrl.update();
    };

    const handleWheel = (e: WheelEvent) => {
      if (!enabledPropRef.current) return;

      e.preventDefault();
      e.stopPropagation();

      const ctrl = internalRef.current;
      if (!ctrl || !ctrl.enabled) return;

      const kind = classifyWheelGesture(e, classifierStateRef.current);
      onInteractRef.current?.();

      if (kind === 'pinch-zoom') {
        const dy = clamp(normalizeWheelDeltaY(e), -120, 120);
        const zoomScale = Math.exp(dy * 0.0085 * zoomMultRef.current * (ctrl.zoomSpeed || 1));
        applyDollyZoom(ctrl, zoomScale);
        return;
      }

      if (kind === 'wheel-zoom') {
        const dy = clamp(normalizeWheelDeltaY(e), -300, 300);
        const zoomScale = Math.exp(dy * 0.0014 * zoomMultRef.current * (ctrl.zoomSpeed || 1));
        applyDollyZoom(ctrl, zoomScale);
        return;
      }

      if (kind === 'trackpad-orbit') {
        if (!ctrl.enableRotate) return;
        const dx = clamp(e.deltaX, -180, 180);
        const dy = clamp(e.deltaY, -180, 180);
        const offset = offsetRef.current;
        const spherical = sphericalRef.current;

        offset.subVectors(camera.position, ctrl.target);
        spherical.setFromVector3(offset);

        const rotSpeed = 0.0045 * orbitMultRef.current * (ctrl.rotateSpeed || 1);
        spherical.theta -= dx * rotSpeed;
        const minPhi = Math.max(0.02, ctrl.minPolarAngle ?? 0.02);
        const maxPhi = Math.min(Math.PI - 0.02, ctrl.maxPolarAngle ?? Math.PI - 0.02);
        spherical.phi = clamp(spherical.phi - dy * rotSpeed, minPhi, maxPhi);

        offset.setFromSpherical(spherical);
        camera.position.copy(ctrl.target).add(offset);
        ctrl.update();
        return;
      }

      // Trackpad two-finger swipe -> smooth view-plane pan (fall back to zoom when panning is disabled)
      if (!ctrl.enablePan) {
        const dy = clamp(normalizeWheelDeltaY(e), -300, 300);
        const zoomScale = Math.exp(dy * 0.0014 * zoomMultRef.current * (ctrl.zoomSpeed || 1));
        applyDollyZoom(ctrl, zoomScale);
        return;
      }
      const dx = clamp(e.deltaX, -180, 180);
      const dy = clamp(e.deltaY, -180, 180);
      const viewportH = Math.max(1, dom.clientHeight || window.innerHeight || 800);

      let worldPerPixel = 0.1;
      if (camera instanceof THREE.PerspectiveCamera) {
        const dist = camera.position.distanceTo(ctrl.target);
        const fovRad = THREE.MathUtils.degToRad(camera.fov);
        worldPerPixel = (2 * dist * Math.tan(fovRad * 0.5)) / viewportH;
      } else if (camera instanceof THREE.OrthographicCamera) {
        worldPerPixel = (camera.top - camera.bottom) / Math.max(1e-5, camera.zoom * viewportH);
      }

      camera.updateMatrix();
      const right = rightRef.current.setFromMatrixColumn(camera.matrix, 0);
      const camUp = camUpRef.current.setFromMatrixColumn(camera.matrix, 1);
      const speed = panMultRef.current * (ctrl.panSpeed || 1);

      const panDelta = panDeltaRef.current;
      panDelta.set(0, 0, 0);
      panDelta.addScaledVector(right, dx * worldPerPixel * speed);
      panDelta.addScaledVector(camUp, -dy * worldPerPixel * speed);

      camera.position.add(panDelta);
      ctrl.target.add(panDelta);
      ctrl.update();
    };

    const preventSafariGesture = (e: Event) => {
      e.preventDefault();
    };

    dom.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    dom.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    dom.addEventListener('gesturechange', preventSafariGesture, { passive: false });

    return () => {
      dom.removeEventListener('wheel', handleWheel, { capture: true });
      dom.removeEventListener('gesturestart', preventSafariGesture);
      dom.removeEventListener('gesturechange', preventSafariGesture);
      dom.style.overscrollBehavior = prevOverscroll;
      dom.style.touchAction = prevTouchAction;
    };
  }, [camera, gl]);

  return (
    <OrbitControls
      ref={setRefs}
      onStart={(e) => {
        onInteractRef.current?.();
        onStart?.(e);
      }}
      {...orbitProps}
    />
  );
});
