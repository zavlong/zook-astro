/**
 * Zook Astro — Shared 3D Orbit Camera Keyboard Navigation Hook
 *
 * Smooth, distance-adaptive camera movement for Three.js / R3F `OrbitControls`:
 * - W / S (or ArrowUp / ArrowDown): Pan forward / backward along XZ plane
 * - A / D (or ArrowLeft / ArrowRight): Strafe left / right along camera right
 * - R / F: Move vertically up / down along world Y
 * - Q / E: Smoothly orbit-yaw counter-clockwise / clockwise around target
 * - Shift: 2.4x speed boost
 *
 * Uses scratch vectors (zero per-frame GC allocations) and ignores typing inputs,
 * modifier combos (Ctrl/Cmd/Alt), and clears state on window blur.
 */

import React, { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import * as THREE from 'three';

const WORLD_UP = new THREE.Vector3(0, 1, 0);

const NAV_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyQ',
  'KeyE',
  'KeyR',
  'KeyF',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

export interface OrbitKeyboardNavOptions {
  minSpeed?: number;
  maxSpeed?: number;
  yawSpeed?: number;
  onUserMove?: () => void;
}

export function useOrbitKeyboardNav(
  controlsRef: React.RefObject<OrbitControlsImpl | null>,
  options: OrbitKeyboardNavOptions = {}
): void {
  const { minSpeed = 16, maxSpeed = 280, yawSpeed = 1.35, onUserMove } = options;
  const { camera } = useThree();

  const pressedRef = useRef<Set<string>>(new Set());
  const shiftRef = useRef<boolean>(false);
  const onUserMoveRef = useRef(onUserMove);
  onUserMoveRef.current = onUserMove;

  // Reusable scratch vectors (zero per-frame allocations)
  const forwardRef = useRef(new THREE.Vector3());
  const rightRef = useRef(new THREE.Vector3());
  const moveRef = useRef(new THREE.Vector3());
  const offsetRef = useRef(new THREE.Vector3());

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
      shiftRef.current = e.shiftKey;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        shiftRef.current = true;
        return;
      }
      if (!NAV_KEYS.has(e.code)) return;
      pressedRef.current.add(e.code);
      if (onUserMoveRef.current) onUserMoveRef.current();
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      shiftRef.current = e.shiftKey;
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        shiftRef.current = false;
        return;
      }
      pressedRef.current.delete(e.code);
    };

    const handleBlur = () => {
      pressedRef.current.clear();
      shiftRef.current = false;
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, []);

  useFrame((_, delta) => {
    const keys = pressedRef.current;
    if (keys.size === 0) return;
    const ctrl = controlsRef.current;
    if (!ctrl) return;

    const dt = Math.min(delta, 0.05);
    const boost = shiftRef.current ? 2.4 : 1.0;

    const forward = forwardRef.current;
    const right = rightRef.current;
    const move = moveRef.current;
    const offset = offsetRef.current;

    const dist = camera.position.distanceTo(ctrl.target);
    const moveSpeed = Math.max(minSpeed, Math.min(maxSpeed, dist * 0.78)) * boost;

    // Horizontal XZ forward direction (fallback to camera up when looking straight top-down)
    camera.getWorldDirection(forward);
    forward.y = 0;
    if (forward.lengthSq() < 1e-4) {
      forward.copy(camera.up).applyQuaternion(camera.quaternion);
      forward.y = 0;
    }
    if (forward.lengthSq() < 1e-4) {
      forward.set(0, 0, -1);
    } else {
      forward.normalize();
    }

    right.crossVectors(forward, WORLD_UP).normalize();
    move.set(0, 0, 0);

    if (keys.has('KeyW') || keys.has('ArrowUp')) move.add(forward);
    if (keys.has('KeyS') || keys.has('ArrowDown')) move.sub(forward);
    if (keys.has('KeyD') || keys.has('ArrowRight')) move.add(right);
    if (keys.has('KeyA') || keys.has('ArrowLeft')) move.sub(right);
    if (keys.has('KeyR')) move.y += 1;
    if (keys.has('KeyF')) move.y -= 1;

    let moved = false;
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(moveSpeed * dt);
      camera.position.add(move);
      ctrl.target.add(move);
      moved = true;
    }

    // Q / E smooth orbit-yaw around target preserving pitch & distance
    const yawDir = (keys.has('KeyQ') ? 1 : 0) - (keys.has('KeyE') ? 1 : 0);
    if (yawDir !== 0) {
      const yawAngle = yawDir * yawSpeed * boost * dt;
      offset.subVectors(camera.position, ctrl.target);
      offset.applyAxisAngle(WORLD_UP, yawAngle);
      camera.position.copy(ctrl.target).add(offset);
      moved = true;
    }

    if (moved) {
      if (onUserMoveRef.current) onUserMoveRef.current();
      ctrl.update();
    }
  });
}

export const OrbitKeyboardNav: React.FC<{
  controlsRef: React.RefObject<OrbitControlsImpl | null>;
  minSpeed?: number;
  maxSpeed?: number;
  yawSpeed?: number;
  onUserMove?: () => void;
}> = ({ controlsRef, minSpeed, maxSpeed, yawSpeed, onUserMove }) => {
  useOrbitKeyboardNav(controlsRef, { minSpeed, maxSpeed, yawSpeed, onUserMove });
  return null;
};
