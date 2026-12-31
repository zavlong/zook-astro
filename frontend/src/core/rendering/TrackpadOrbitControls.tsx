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
import { useFrame, useThree } from '@react-three/fiber';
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

export interface AnchoredZoomStepResult {
  nextDist: number;
  anchorDist: number;
  deltaDist: number;
}

export function computeCameraRelativeAnchorDist(
  curDist: number,
  minDist: number,
  opts?: { surfaceRadius?: number; externalAnchorDist?: number }
): number {
  const safeCur = Math.max(minDist, curDist);
  const surfaceRadius = opts?.surfaceRadius ?? 0;
  const localSpan = surfaceRadius > 0 ? Math.max(0.05, safeCur - surfaceRadius) : safeCur;
  const ext = opts?.externalAnchorDist;
  return ext !== undefined && ext > 0 && Number.isFinite(ext)
    ? Math.max(minDist, Math.min(localSpan, ext))
    : localSpan;
}

export function computeCameraRelativePanPerPixel(
  anchorDist: number,
  fovDeg: number,
  viewportH: number
): number {
  return (
    (2 * Math.max(1e-5, anchorDist) * Math.tan(THREE.MathUtils.degToRad(fovDeg) * 0.5)) /
    Math.max(1, viewportH)
  );
}

export function computeCameraRelativeRotateRadPerPixel(
  curDist: number,
  fovDeg: number,
  viewportH: number,
  surfaceRadius = 0
): number {
  const radPerPx = THREE.MathUtils.degToRad(fovDeg) / Math.max(1, viewportH);
  if (surfaceRadius > 0) {
    return radPerPx * clamp(Math.max(0.05, curDist - surfaceRadius) / surfaceRadius, 0.22, 2.2);
  }
  return radPerPx * 1.45;
}

/**
 * Computes a camera-relative dolly step anchored to either remaining altitude above a
 * centered sphere (`surfaceRadius`) or the nearest local scene surface (`externalAnchorDist`),
 * rather than blindly multiplying the global distance to `ctrl.target`.
 */
export function computeAnchoredZoomStep(
  curDist: number,
  zoomScale: number,
  minDist: number,
  maxDist: number,
  opts?: { surfaceRadius?: number; externalAnchorDist?: number }
): AnchoredZoomStepResult {
  const safeCur = Math.max(minDist, curDist);
  const anchorDist = computeCameraRelativeAnchorDist(curDist, minDist, opts);
  const nextDist = clamp(safeCur + anchorDist * (zoomScale - 1), minDist, maxDist);
  return {
    nextDist,
    anchorDist,
    deltaDist: nextDist - safeCur,
  };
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
  /** Radius of a centered body around `target` (e.g., globe radius) so zoom scales altitude above surface. */
  zoomSurfaceRadius?: number;
  /** Dynamic camera-relative distance to the nearest scene surface so zoom slows naturally near bodies. */
  getZoomAnchorDist?: () => number;
  /** Strategy-game controls: Left-drag pan/rotate, Middle/Right-drag rotate, Shift+Left-drag marquee select, cursor zoom. */
  rtsControlMode?: boolean;
  rtsDragAction?: 'rotate' | 'pan';
  /** Invoked when a trackpad/wheel gesture moves the camera (useful to cancel preset lerps). */
  onInteract?: () => void;
  /** Invoked once per left-drag pan when movement exceeds 5px (useful to clear entity tracking). */
  onUserPan?: () => void;
};

export const TrackpadOrbitControls = React.forwardRef<
  OrbitControlsImpl,
  TrackpadOrbitControlsProps
>(function TrackpadOrbitControls(
  {
    panSpeedMultiplier = 1.0,
    zoomSpeedMultiplier = 1.0,
    orbitSpeedMultiplier = 1.0,
    zoomSurfaceRadius = 0,
    getZoomAnchorDist,
    rtsControlMode = false,
    rtsDragAction = 'pan',
    onInteract,
    onUserPan,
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
  const onUserPanRef = useRef(onUserPan);
  onUserPanRef.current = onUserPan;
  const enabledPropRef = useRef(orbitProps.enabled !== false);
  enabledPropRef.current = orbitProps.enabled !== false;
  const panMultRef = useRef(panSpeedMultiplier);
  panMultRef.current = panSpeedMultiplier;
  const zoomMultRef = useRef(zoomSpeedMultiplier);
  zoomMultRef.current = zoomSpeedMultiplier;
  const orbitMultRef = useRef(orbitSpeedMultiplier);
  orbitMultRef.current = orbitSpeedMultiplier;
  const zoomSurfaceRadiusRef = useRef(zoomSurfaceRadius);
  zoomSurfaceRadiusRef.current = zoomSurfaceRadius;
  const getZoomAnchorDistRef = useRef(getZoomAnchorDist);
  getZoomAnchorDistRef.current = getZoomAnchorDist;
  const rtsModeRef = useRef(rtsControlMode);
  rtsModeRef.current = rtsControlMode;
  const rtsDragActionRef = useRef(rtsDragAction);
  rtsDragActionRef.current = rtsDragAction;
  const raycasterRef = useRef(new THREE.Raycaster());
  const pointerNdcRef = useRef(new THREE.Vector2());
  const targetPlaneRef = useRef(new THREE.Plane());
  const camFwdRef = useRef(new THREE.Vector3());
  const planeCenterRef = useRef(new THREE.Vector3());
  const hitPtRef = useRef(new THREE.Vector3());

  // Scratch math objects (zero per-event GC allocations)
  const offsetRef = useRef(new THREE.Vector3());
  const rightRef = useRef(new THREE.Vector3());
  const camUpRef = useRef(new THREE.Vector3());
  const panDeltaRef = useRef(new THREE.Vector3());
  const sphericalRef = useRef(new THREE.Spherical());
  const pendingLogZoomRef = useRef(0);
  const pendingZoomCursorRef = useRef<{ clientX: number; clientY: number } | null>(null);
  const zoomDecayRateRef = useRef(14);

  const applyDollyZoom = useCallback(
    (
      ctrl: OrbitControlsImpl,
      zoomScale: number,
      cursor?: { clientX: number; clientY: number } | null
    ) => {
      if (!ctrl.enableZoom) return;
      const dom = gl.domElement;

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
      const { nextDist, anchorDist, deltaDist } = computeAnchoredZoomStep(
        curDist,
        zoomScale,
        minDist,
        maxDist,
        {
          surfaceRadius: zoomSurfaceRadiusRef.current,
          externalAnchorDist: getZoomAnchorDistRef.current?.(),
        }
      );

      // Zoom toward cursor at the camera-relative anchor depth when RTS control mode is active
      if (rtsModeRef.current && ctrl.enablePan && cursor && dom && deltaDist < 0) {
        const rect = dom.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          pointerNdcRef.current.set(
            ((cursor.clientX - rect.left) / rect.width) * 2 - 1,
            -((cursor.clientY - rect.top) / rect.height) * 2 + 1
          );
          camera.getWorldDirection(camFwdRef.current);
          planeCenterRef.current
            .copy(camera.position)
            .addScaledVector(camFwdRef.current, anchorDist);
          targetPlaneRef.current.setFromNormalAndCoplanarPoint(
            camFwdRef.current,
            planeCenterRef.current
          );
          raycasterRef.current.setFromCamera(pointerNdcRef.current, camera);
          if (raycasterRef.current.ray.intersectPlane(targetPlaneRef.current, hitPtRef.current)) {
            const blend = clamp(Math.abs(deltaDist) / Math.max(1e-5, anchorDist), 0, 0.22);
            panDeltaRef.current
              .subVectors(hitPtRef.current, planeCenterRef.current)
              .multiplyScalar(blend);
            ctrl.target.add(panDeltaRef.current);
            camera.position.add(panDeltaRef.current);
          }
        }
      }

      offset.multiplyScalar(nextDist / curDist);
      camera.position.copy(ctrl.target).add(offset);
      ctrl.update();
    },
    [camera, gl]
  );

  // Smoothly drain accumulated wheel/pinch zoom delta across frames (priority 0 -> before floating-origin priority 1)
  useFrame((_, delta) => {
    const pending = pendingLogZoomRef.current;
    if (!enabledPropRef.current || Math.abs(pending) < 1e-4) {
      if (Math.abs(pending) < 1e-4) pendingLogZoomRef.current = 0;
      return;
    }
    const ctrl = internalRef.current;
    if (!ctrl || !ctrl.enabled) return;

    const dt = Math.min(delta, 0.05);
    const alpha = 1 - Math.exp(-zoomDecayRateRef.current * dt);
    const stepLog = pending * alpha;
    pendingLogZoomRef.current = pending - stepLog;
    applyDollyZoom(ctrl, Math.exp(stepLog), pendingZoomCursorRef.current);
  });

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
        const addLog = dy * 0.0105 * zoomMultRef.current * (ctrl.zoomSpeed || 1);
        pendingLogZoomRef.current = clamp(pendingLogZoomRef.current + addLog, -1.8, 1.8);
        zoomDecayRateRef.current = 24;
        pendingZoomCursorRef.current = { clientX: e.clientX, clientY: e.clientY };
        return;
      }

      if (kind === 'wheel-zoom') {
        const dy = clamp(normalizeWheelDeltaY(e), -300, 300);
        const addLog = dy * 0.0014 * zoomMultRef.current * (ctrl.zoomSpeed || 1);
        pendingLogZoomRef.current = clamp(pendingLogZoomRef.current + addLog, -1.2, 1.2);
        zoomDecayRateRef.current = 10;
        pendingZoomCursorRef.current = { clientX: e.clientX, clientY: e.clientY };
        return;
      }

      if (kind === 'trackpad-orbit') {
        if (!ctrl.enableRotate) return;
        const dx = clamp(e.deltaX, -180, 180);
        const dy = clamp(e.deltaY, -180, 180);
        const offset = offsetRef.current;
        const spherical = sphericalRef.current;

        offset.subVectors(camera.position, ctrl.target);
        const curDist = offset.length();
        const fovDeg = camera instanceof THREE.PerspectiveCamera ? camera.fov : 46;
        const viewportH = Math.max(1, dom.clientHeight || window.innerHeight || 800);
        const rotSpeed =
          computeCameraRelativeRotateRadPerPixel(
            curDist,
            fovDeg,
            viewportH,
            zoomSurfaceRadiusRef.current
          ) *
          orbitMultRef.current *
          (ctrl.rotateSpeed || 1);

        spherical.setFromVector3(offset);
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
        const addLog = dy * 0.0014 * zoomMultRef.current * (ctrl.zoomSpeed || 1);
        pendingLogZoomRef.current = clamp(pendingLogZoomRef.current + addLog, -1.2, 1.2);
        zoomDecayRateRef.current = 10;
        pendingZoomCursorRef.current = { clientX: e.clientX, clientY: e.clientY };
        return;
      }
      const dx = clamp(e.deltaX, -180, 180);
      const dy = clamp(e.deltaY, -180, 180);
      const viewportH = Math.max(1, dom.clientHeight || window.innerHeight || 800);

      let worldPerPixel = 0.1;
      if (camera instanceof THREE.PerspectiveCamera) {
        const dist = camera.position.distanceTo(ctrl.target);
        const minDist = Math.max(1e-5, Number.isFinite(ctrl.minDistance) ? ctrl.minDistance : 0.001);
        const anchorDist = computeCameraRelativeAnchorDist(dist, minDist, {
          surfaceRadius: zoomSurfaceRadiusRef.current,
          externalAnchorDist: getZoomAnchorDistRef.current?.(),
        });
        worldPerPixel = computeCameraRelativePanPerPixel(anchorDist, camera.fov, viewportH);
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

    // RTS mode: own Left-drag pan (or rotate on globe), Middle/Right-drag rotate
    // with camera-relative screen-space speeds & local pivot, leaving Shift+Left-drag
    // untouched so marquee multi-selection receives it cleanly.
    let dragMode: 'pan' | 'rotate' | null = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let didNotifyPan = false;
    let didStartRotate = false;

    const handleContextMenu = (e: MouseEvent) => {
      if (rtsModeRef.current) e.preventDefault();
    };
    const handleMouseDown = (e: MouseEvent) => {
      if (rtsModeRef.current && e.button === 1) {
        e.preventDefault();
      }
    };
    const handlePointerDown = (e: PointerEvent) => {
      if (!rtsModeRef.current || !enabledPropRef.current) return;
      const ctrl = internalRef.current;
      if (!ctrl || !ctrl.enabled) return;

      // Leave Shift+Left-drag completely untouched for marquee selection
      if (e.button === 0 && e.shiftKey) return;

      if (e.button === 0) {
        dragMode = rtsDragActionRef.current === 'rotate' || !ctrl.enablePan ? 'rotate' : 'pan';
      } else if (e.button === 1 || e.button === 2) {
        dragMode = 'rotate';
      } else {
        return;
      }
      pendingLogZoomRef.current = 0;
      startX = e.clientX;
      startY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
      didNotifyPan = false;
      didStartRotate = false;
    };
    const handlePointerMove = (e: PointerEvent) => {
      if (!dragMode || !enabledPropRef.current) return;
      const ctrl = internalRef.current;
      if (!ctrl || !ctrl.enabled) return;

      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (dx === 0 && dy === 0) return;

      const movedDist = Math.hypot(e.clientX - startX, e.clientY - startY);
      const viewportH = Math.max(1, dom.clientHeight || window.innerHeight || 800);
      const fovDeg = camera instanceof THREE.PerspectiveCamera ? camera.fov : 46;
      const minDist = Math.max(1e-5, Number.isFinite(ctrl.minDistance) ? ctrl.minDistance : 0.001);
      const surfaceRadius = zoomSurfaceRadiusRef.current;
      const offset = offsetRef.current.subVectors(camera.position, ctrl.target);
      const curDist = offset.length();
      const anchorDist = computeCameraRelativeAnchorDist(curDist, minDist, {
        surfaceRadius,
        externalAnchorDist: getZoomAnchorDistRef.current?.(),
      });

      if (dragMode === 'pan') {
        if (!didNotifyPan && movedDist > 5) {
          didNotifyPan = true;
          onUserPanRef.current?.();
          onInteractRef.current?.();
        }
        let worldPerPixel = 0.1;
        if (camera instanceof THREE.PerspectiveCamera) {
          worldPerPixel = computeCameraRelativePanPerPixel(anchorDist, fovDeg, viewportH);
        } else if (camera instanceof THREE.OrthographicCamera) {
          worldPerPixel = (camera.top - camera.bottom) / Math.max(1e-5, camera.zoom * viewportH);
        }
        camera.updateMatrix();
        const right = rightRef.current.setFromMatrixColumn(camera.matrix, 0);
        const camUp = camUpRef.current.setFromMatrixColumn(camera.matrix, 1);
        const speed = panMultRef.current * (ctrl.panSpeed || 1);
        panDeltaRef.current.set(0, 0, 0);
        panDeltaRef.current.addScaledVector(right, -dx * worldPerPixel * speed);
        panDeltaRef.current.addScaledVector(camUp, dy * worldPerPixel * speed);
        camera.position.add(panDeltaRef.current);
        ctrl.target.add(panDeltaRef.current);
        ctrl.update();
        return;
      }

      // Rotate mode (wait for >4px movement so crisp right-click orders are unaffected)
      if (!ctrl.enableRotate) return;
      if (!didStartRotate) {
        if (movedDist <= 4) return;
        didStartRotate = true;
        onInteractRef.current?.();
        // Local camera-relative pivot when zoomed in near a body while ctrl.target is far away
        if (surfaceRadius === 0 && anchorDist < curDist * 0.92) {
          camera.getWorldDirection(camFwdRef.current);
          planeCenterRef.current
            .copy(camera.position)
            .addScaledVector(camFwdRef.current, anchorDist);
          ctrl.target.copy(planeCenterRef.current);
          offset.subVectors(camera.position, ctrl.target);
        }
      }

      const rotPerPx =
        computeCameraRelativeRotateRadPerPixel(curDist, fovDeg, viewportH, surfaceRadius) *
        orbitMultRef.current *
        (ctrl.rotateSpeed || 1);
      const spherical = sphericalRef.current.setFromVector3(offset);
      spherical.theta -= dx * rotPerPx;
      const minPhi = Math.max(0.02, ctrl.minPolarAngle ?? 0.02);
      const maxPhi = Math.min(Math.PI - 0.02, ctrl.maxPolarAngle ?? Math.PI - 0.02);
      spherical.phi = clamp(spherical.phi - dy * rotPerPx, minPhi, maxPhi);
      offset.setFromSpherical(spherical);
      camera.position.copy(ctrl.target).add(offset);
      ctrl.update();
    };
    const handlePointerUp = () => {
      dragMode = null;
      didNotifyPan = false;
      didStartRotate = false;
    };

    dom.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    dom.addEventListener('contextmenu', handleContextMenu);
    dom.addEventListener('mousedown', handleMouseDown);
    dom.addEventListener('pointerdown', handlePointerDown, { capture: true });
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    dom.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    dom.addEventListener('gesturechange', preventSafariGesture, { passive: false });

    return () => {
      dom.removeEventListener('wheel', handleWheel, { capture: true });
      dom.removeEventListener('contextmenu', handleContextMenu);
      dom.removeEventListener('mousedown', handleMouseDown);
      dom.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      dom.removeEventListener('gesturestart', preventSafariGesture);
      dom.removeEventListener('gesturechange', preventSafariGesture);
      dom.style.overscrollBehavior = prevOverscroll;
      dom.style.touchAction = prevTouchAction;
    };
  }, [camera, gl, applyDollyZoom]);

  const mouseButtons = rtsControlMode
    ? {
        LEFT: undefined as unknown as THREE.MOUSE,
        MIDDLE: undefined as unknown as THREE.MOUSE,
        RIGHT: undefined as unknown as THREE.MOUSE,
      }
    : orbitProps.mouseButtons;

  return (
    <OrbitControls
      ref={setRefs}
      mouseButtons={mouseButtons}
      onStart={(e) => {
        pendingLogZoomRef.current = 0;
        onInteractRef.current?.();
        onStart?.(e);
      }}
      {...orbitProps}
    />
  );
});
