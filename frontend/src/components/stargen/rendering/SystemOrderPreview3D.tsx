/**
 * Zook Astro — Live Cursor WEGO Order Preview & Free-Space Ecliptic Right-Click
 *
 * Uses WebGPU-safe `THREE.LineSegments` + `THREE.LineBasicMaterial` (never
 * `LineDashedMaterial`) to render a live dashed trajectory arc from the selected
 * fleet's active origin (or last queued waypoint) to the hovered ecliptic cursor
 * point, paired with a floating ETA pill (`4 mo · 1.2 AU`).
 *
 * Also handles right-clicking empty space (without double-firing when a planet
 * or moon handled the right-click in the same event turn).
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { auPointToScene, scenePointToAU, type System3DBlueprint } from '../generation/system3DLayoutGen';
import { sampleInterceptTrajectory } from '../../../sim/interceptTrajectory';
import type { OrreryOriginStore } from './orreryFloatingOrigin';
import { type FleetOverlayDomRefs, projectPreviewEtaToDom } from './SystemFleetIconsOverlay';
import type { System3DOrderPreview, System3DSpaceCoord } from './systemSceneShared';

const PREVIEW_SAMPLES = 36;
const COLOR_SPACE_INTERCEPT = new THREE.Color('#58c4ff');
const COLOR_BODY_INTERCEPT = new THREE.Color('#f5b84c');

export interface SystemOrderPreview3DProps {
  blueprint: System3DBlueprint;
  originStore: OrreryOriginStore;
  fleetDomRefs: React.MutableRefObject<FleetOverlayDomRefs>;
  orderPreview: System3DOrderPreview | null;
  lastEntityRightClickTsRef: React.MutableRefObject<number>;
  onRightClickSpace?: (coord: System3DSpaceCoord, opts?: { shiftKey?: boolean }) => void;
  onRightClickBodyKey?: (bodyKey: string, opts?: { shiftKey?: boolean }) => void;
}

export const SystemOrderPreview3D: React.FC<SystemOrderPreview3DProps> = ({
  blueprint,
  originStore,
  fleetDomRefs,
  orderPreview,
  lastEntityRightClickTsRef,
  onRightClickSpace,
  onRightClickBodyKey,
}) => {
  const { camera, gl } = useThree();
  const pointerInsideRef = useRef(false);
  const pointerNdcRef = useRef(new THREE.Vector2(9, 9));
  const downRightRef = useRef<{ x: number; y: number } | null>(null);

  const raycasterRef = useRef(new THREE.Raycaster());
  const planeRef = useRef(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0));
  const hitRef = useRef(new THREE.Vector3());
  const p0Ref = useRef(new THREE.Vector3());
  const p1Ref = useRef(new THREE.Vector3());
  const p2Ref = useRef(new THREE.Vector3());
  const aRef = useRef(new THREE.Vector3());
  const bRef = useRef(new THREE.Vector3());
  const tipRef = useRef(new THREE.Vector3());

  const orderPreviewRef = useRef(orderPreview);
  orderPreviewRef.current = orderPreview;
  const onRightClickSpaceRef = useRef(onRightClickSpace);
  onRightClickSpaceRef.current = onRightClickSpace;
  const onRightClickBodyKeyRef = useRef(onRightClickBodyKey);
  onRightClickBodyKeyRef.current = onRightClickBodyKey;
  const blueprintRef = useRef(blueprint);
  blueprintRef.current = blueprint;

  const previewMat = useMemo(
    () =>
      new THREE.LineBasicMaterial({
        color: '#58c4ff',
        transparent: true,
        opacity: 0.9,
      }),
    []
  );

  const previewLine = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PREVIEW_SAMPLES * 2 * 3), 3));
    const line = new THREE.LineSegments(geo, previewMat);
    line.visible = false;
    line.renderOrder = 8;
    return line;
  }, [previewMat]);

  const targetRingMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#58c4ff',
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    []
  );

  const targetRing = useMemo(() => {
    const geo = new THREE.RingGeometry(0.55, 0.75, 28);
    const mesh = new THREE.Mesh(geo, targetRingMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.visible = false;
    mesh.renderOrder = 8;
    return mesh;
  }, [targetRingMat]);

  useEffect(() => {
    return () => {
      previewLine.geometry.dispose();
      previewMat.dispose();
      targetRing.geometry.dispose();
      targetRingMat.dispose();
    };
  }, [previewLine, previewMat, targetRing, targetRingMat]);

  const intersectEcliptic = (clientX: number, clientY: number): { relHit: THREE.Vector3; coordAU: System3DSpaceCoord } | null => {
    const dom = gl.domElement;
    const rect = dom.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    pointerNdcRef.current.set(nx, ny);

    const starW = originStore.getBodyWorldPos('s:0') ?? { x: 0, y: 0, z: 0 };
    const camW = originStore.cameraWorldPos;
    const starRelY = starW.y - camW.y;
    planeRef.current.setComponents(0, 1, 0, -starRelY);
    raycasterRef.current.setFromCamera(pointerNdcRef.current, camera);
    if (!raycasterRef.current.ray.intersectPlane(planeRef.current, hitRef.current)) {
      return null;
    }

    const starRelX = hitRef.current.x + camW.x - starW.x;
    const starRelZ = hitRef.current.z + camW.z - starW.z;
    const coordAU = scenePointToAU(starRelX, starRelZ, blueprintRef.current);
    // Clamp runaway horizon raycasts to a sensible outer-system staging radius
    const rAU = Math.hypot(coordAU.xAU, coordAU.zAU);
    if (rAU > 85) {
      const k = 85 / rAU;
      coordAU.xAU = Math.round(coordAU.xAU * k * 1000) / 1000;
      coordAU.zAU = Math.round(coordAU.zAU * k * 1000) / 1000;
    }
    return { relHit: hitRef.current, coordAU };
  };

  useEffect(() => {
    const dom = gl.domElement;
    if (!dom) return;

    const onMove = (e: PointerEvent) => {
      if (e.target !== dom) {
        pointerInsideRef.current = false;
        return;
      }
      pointerInsideRef.current = true;
      const rect = dom.getBoundingClientRect();
      pointerNdcRef.current.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
    };
    const onLeave = () => {
      pointerInsideRef.current = false;
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 2) {
        downRightRef.current = { x: e.clientX, y: e.clientY };
      }
    };
    const onContextMenu = (e: MouseEvent) => {
      if (!onRightClickSpaceRef.current) return;
      e.preventDefault();
      // Ignore if a planet/moon already handled this right-click
      if (performance.now() - lastEntityRightClickTsRef.current < 80) {
        downRightRef.current = null;
        return;
      }
      if (downRightRef.current && Math.hypot(e.clientX - downRightRef.current.x, e.clientY - downRightRef.current.y) > 6) {
        downRightRef.current = null;
        return;
      }
      downRightRef.current = null;
      const hoveredKey = orderPreviewRef.current?.hoveredBodyKey;
      if (hoveredKey && onRightClickBodyKeyRef.current) {
        onRightClickBodyKeyRef.current(hoveredKey, { shiftKey: e.shiftKey });
        return;
      }
      const hit = intersectEcliptic(e.clientX, e.clientY);
      if (hit) {
        onRightClickSpaceRef.current(hit.coordAU, { shiftKey: e.shiftKey });
      }
    };

    window.addEventListener('pointermove', onMove);
    dom.addEventListener('pointerleave', onLeave);
    dom.addEventListener('mousedown', onMouseDown);
    dom.addEventListener('contextmenu', onContextMenu);
    return () => {
      window.removeEventListener('pointermove', onMove);
      dom.removeEventListener('pointerleave', onLeave);
      dom.removeEventListener('mousedown', onMouseDown);
      dom.removeEventListener('contextmenu', onContextMenu);
    };
  }, [gl, camera, originStore, lastEntityRightClickTsRef]);

  useFrame(({ size }) => {
    const hideAll = () => {
      previewLine.visible = false;
      targetRing.visible = false;
      projectPreviewEtaToDom(fleetDomRefs.current, null, camera, size, null);
    };

    const preview = orderPreviewRef.current;
    if (!preview || !pointerInsideRef.current) {
      hideAll();
      return;
    }

    const starW = originStore.getBodyWorldPos('s:0') ?? { x: 0, y: 0, z: 0 };
    const camW = originStore.cameraWorldPos;

    // Resolve preview origin (body OR open-space AU)
    let fromW: { x: number; y: number; z: number } | null = null;
    if (preview.fromBodyKey) {
      fromW = originStore.getBodyWorldPos(preview.fromBodyKey) ?? null;
    } else if (preview.fromSpaceAU) {
      const [sx, sz] = auPointToScene(preview.fromSpaceAU.xAU, preview.fromSpaceAU.zAU, blueprintRef.current);
      fromW = { x: starW.x + sx, y: starW.y, z: starW.z + sz };
    }
    if (!fromW) {
      hideAll();
      return;
    }

    // Resolve target (snap to hovered planet/moon if present, else ecliptic raycast)
    let targetAU: System3DSpaceCoord | null = null;
    if (preview.hoveredBodyKey) {
      const bw = originStore.getBodyWorldPos(preview.hoveredBodyKey);
      if (bw) {
        p2Ref.current.set(bw.x - camW.x, bw.y - camW.y, bw.z - camW.z);
        targetAU = scenePointToAU(bw.x - starW.x, bw.z - starW.z, blueprintRef.current);
      }
    }
    if (!targetAU) {
      planeRef.current.setComponents(0, 1, 0, -(starW.y - camW.y));
      raycasterRef.current.setFromCamera(pointerNdcRef.current, camera);
      if (!raycasterRef.current.ray.intersectPlane(planeRef.current, hitRef.current)) {
        hideAll();
        return;
      }
      p2Ref.current.copy(hitRef.current);
      const rayAU = scenePointToAU(
        hitRef.current.x + camW.x - starW.x,
        hitRef.current.z + camW.z - starW.z,
        blueprintRef.current
      );
      const rAU = Math.hypot(rayAU.xAU, rayAU.zAU);
      if (rAU > 85) {
        const k = 85 / rAU;
        rayAU.xAU *= k;
        rayAU.zAU *= k;
      }
      targetAU = rayAU;
    }

    let label: string | null = null;
    let isBodyIntercept = Boolean(preview.hoveredBodyKey);
    let exactArc: NonNullable<ReturnType<NonNullable<System3DOrderPreview['computePreview']>>>['arc'];
    if (preview.computePreview) {
      const info = preview.computePreview(targetAU, preview.hoveredBodyKey ?? null);
      if (!info) {
        hideAll();
        return;
      }
      label = info.label;
      isBodyIntercept = info.isBodyIntercept;
      exactArc = info.arc;
    } else if (preview.computeEtaLabel) {
      label = preview.computeEtaLabel(targetAU, preview.hoveredBodyKey ?? null);
    }

    if (!label) {
      hideAll();
      return;
    }

    const activeColor = isBodyIntercept ? COLOR_BODY_INTERCEPT : COLOR_SPACE_INTERCEPT;
    previewMat.color.copy(activeColor);
    targetRingMat.color.copy(activeColor);

    const attr = previewLine.geometry.getAttribute('position') as THREE.BufferAttribute;
    let vertIdx = 0;

    if (exactArc) {
      const bp = blueprintRef.current;
      const [endSX, endSZ] = auPointToScene(exactArc.p1.xAU, exactArc.p1.zAU, bp);
      p2Ref.current.set(starW.x + endSX - camW.x, starW.y - camW.y, starW.z + endSZ - camW.z);
      for (let i = 0; i < PREVIEW_SAMPLES; i++) {
        const u0 = i / PREVIEW_SAMPLES;
        const u1 = Math.min(1, (i + 0.62) / PREVIEW_SAMPLES);
        const ptA = sampleInterceptTrajectory(exactArc, u0);
        const ptB = sampleInterceptTrajectory(exactArc, u1);
        const [ax, az] = auPointToScene(ptA.xAU, ptA.zAU, bp);
        const [bx, bz] = auPointToScene(ptB.xAU, ptB.zAU, bp);
        attr.setXYZ(vertIdx++, starW.x + ax - camW.x, starW.y - camW.y, starW.z + az - camW.z);
        attr.setXYZ(vertIdx++, starW.x + bx - camW.x, starW.y - camW.y, starW.z + bz - camW.z);
      }
    } else {
      p0Ref.current.set(fromW.x - camW.x, fromW.y - camW.y, fromW.z - camW.z);
      const span = p0Ref.current.distanceTo(p2Ref.current);
      p1Ref.current.addVectors(p0Ref.current, p2Ref.current).multiplyScalar(0.5);
      p1Ref.current.y += Math.max(0.6, span * 0.14);

      const evalBez = (u: number, out: THREE.Vector3) => {
        const inv = 1 - u;
        out.set(
          inv * inv * p0Ref.current.x + 2 * inv * u * p1Ref.current.x + u * u * p2Ref.current.x,
          inv * inv * p0Ref.current.y + 2 * inv * u * p1Ref.current.y + u * u * p2Ref.current.y,
          inv * inv * p0Ref.current.z + 2 * inv * u * p1Ref.current.z + u * u * p2Ref.current.z
        );
      };
      for (let i = 0; i < PREVIEW_SAMPLES; i += 2) {
        evalBez(i / PREVIEW_SAMPLES, aRef.current);
        evalBez(Math.min(1, (i + 1.1) / PREVIEW_SAMPLES), bRef.current);
        attr.setXYZ(vertIdx++, aRef.current.x, aRef.current.y, aRef.current.z);
        attr.setXYZ(vertIdx++, bRef.current.x, bRef.current.y, bRef.current.z);
      }
    }
    attr.needsUpdate = true;
    previewLine.geometry.setDrawRange(0, vertIdx);
    previewLine.visible = true;

    const ringScale = Math.max(0.7, Math.min(4.0, p2Ref.current.distanceTo(camera.position) * 0.015));
    targetRing.position.copy(p2Ref.current);
    targetRing.scale.setScalar(ringScale);
    targetRing.visible = true;

    tipRef.current.copy(p2Ref.current);
    projectPreviewEtaToDom(fleetDomRefs.current, tipRef.current, camera, size, label);
  }, 2);

  return (
    <>
      <primitive object={previewLine} />
      <primitive object={targetRing} />
    </>
  );
};
