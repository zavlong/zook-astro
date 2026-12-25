/**
 * Zook Astro — Cross-Device 3D Spatial Picking Hook
 *
 * Eliminates three recurring 3D UX failures on Apple Magic Trackpad & mice:
 * 1. Click drift drops: generous `14px` pointerdown -> pointerup drift tolerance
 *    so Magic Trackpad taps and Force Clicks (5–12px drift) register every time.
 * 2. Swallowed double-clicks: custom `450ms` ID-keyed double-tap detector on
 *    `pointerup` PLUS deduplicated native `dblclick` fallback so entering a sector
 *    or star works even when `OrbitControls` captures pointers.
 * 3. 120Hz hover re-render storms: `reportHover(item)` deduplicates by target ID
 *    and only invokes `onHover` when the hovered ID actually changes.
 * 4. Optional `Enter` key drill-down when a target is selected and no interactive
 *    input, button, link, or modal dialog is focused.
 */

import { useEffect, useMemo, useRef } from 'react';
import type { ThreeEvent } from '@react-three/fiber';

export const DEFAULT_CLICK_TOLERANCE_PX = 14;
export const DEFAULT_DOUBLE_TAP_MS = 450;

/** Shared no-op raycast override for non-pickable decorative 3D objects. */
export const NOOP_RAYCAST = (): null => null;

export interface PointerDownRecord {
  x: number;
  y: number;
  button: number;
  time: number;
}

const INTERACTIVE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON', 'A', 'SUMMARY']);
const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'menuitem',
  'option',
  'tab',
  'textbox',
  'combobox',
  'dialog',
  'alertdialog',
]);

export function isSpatialPickingBlockedElement(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (INTERACTIVE_TAGS.has(el.tagName) || el.isContentEditable) return true;
  const role = el.getAttribute('role');
  if (role && INTERACTIVE_ROLES.has(role)) return true;
  return Boolean(el.closest('dialog[open], [role="dialog"], [aria-modal="true"]'));
}

function hasOpenModalDialog(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector('dialog[open], [role="dialog"], [aria-modal="true"]'));
}

// Single reference-counted global pointerdown tracker so even scenes with dozens
// of pickable meshes share ONE passive listener and accurately detect drag-onto-target.
let globalTrackerRefs = 0;
let lastGlobalPointerDown: PointerDownRecord | null = null;

function handleGlobalPointerDown(e: PointerEvent): void {
  lastGlobalPointerDown = {
    x: e.clientX,
    y: e.clientY,
    button: e.button,
    time: performance.now(),
  };
}

function acquireGlobalPointerTracker(): () => void {
  if (typeof window === 'undefined') return () => {};
  if (globalTrackerRefs === 0) {
    window.addEventListener('pointerdown', handleGlobalPointerDown, {
      capture: true,
      passive: true,
    });
  }
  globalTrackerRefs += 1;
  return () => {
    globalTrackerRefs = Math.max(0, globalTrackerRefs - 1);
    if (globalTrackerRefs === 0) {
      window.removeEventListener('pointerdown', handleGlobalPointerDown, { capture: true });
      lastGlobalPointerDown = null;
    }
  };
}

export interface SpatialPickControllerConfig<T> {
  getId: (item: T) => string;
  clickTolerancePx?: number;
  doubleTapMs?: number;
  onHover?: (item: T | null) => void;
  onSelect?: (item: T, shiftKey: boolean) => void;
  onEnter?: (item: T) => void;
}

export interface SpatialPickController<T> {
  recordPointerDown: (x: number, y: number, button: number, nowMs?: number) => void;
  handlePointerUp: (
    item: T | null,
    x: number,
    y: number,
    button: number,
    shiftKey: boolean,
    fallbackDown?: PointerDownRecord | null,
    nowMs?: number
  ) => boolean;
  handleDoubleClick: (item: T | null, nowMs?: number) => boolean;
  reportHover: (item: T | null) => boolean;
  clearHover: () => boolean;
  getLastHoveredId: () => string | null;
  reset: () => void;
}

/**
 * Pure, framework-agnostic spatial picking state machine (directly unit-testable).
 */
export function createSpatialPickController<T>(
  config: SpatialPickControllerConfig<T>
): SpatialPickController<T> {
  const tolerance = config.clickTolerancePx ?? DEFAULT_CLICK_TOLERANCE_PX;
  const doubleTapMs = config.doubleTapMs ?? DEFAULT_DOUBLE_TAP_MS;

  let localDown: PointerDownRecord | null = null;
  let lastTap: { id: string; time: number } | null = null;
  let lastEnter: { id: string; time: number } | null = null;
  let lastHoveredId: string | null = null;

  const recordPointerDown = (x: number, y: number, button: number, nowMs?: number): void => {
    localDown = { x, y, button, time: nowMs ?? performance.now() };
  };

  const handlePointerUp = (
    item: T | null,
    x: number,
    y: number,
    button: number,
    shiftKey: boolean,
    fallbackDown?: PointerDownRecord | null,
    nowMs?: number
  ): boolean => {
    const down = localDown ?? fallbackDown ?? null;
    localDown = null;

    if (button !== 0) return false;
    if (down && down.button !== 0) return false;

    if (down) {
      const drift = Math.hypot(x - down.x, y - down.y);
      if (drift > tolerance) return false;
    }

    if (!item) return false;

    const now = nowMs ?? performance.now();
    const id = config.getId(item);

    config.onSelect?.(item, shiftKey);

    if (config.onEnter && lastTap && lastTap.id === id && now - lastTap.time <= doubleTapMs) {
      lastTap = null;
      lastEnter = { id, time: now };
      config.onEnter(item);
      return true;
    }

    lastTap = { id, time: now };
    return true;
  };

  const handleDoubleClick = (item: T | null, nowMs?: number): boolean => {
    if (!item || !config.onEnter) return false;
    const now = nowMs ?? performance.now();
    const id = config.getId(item);

    if (lastEnter && lastEnter.id === id && now - lastEnter.time <= doubleTapMs) {
      return false;
    }

    lastTap = null;
    lastEnter = { id, time: now };
    config.onEnter(item);
    return true;
  };

  const reportHover = (item: T | null): boolean => {
    const nextId = item ? config.getId(item) : null;
    if (nextId === lastHoveredId) return false;
    lastHoveredId = nextId;
    config.onHover?.(item);
    return true;
  };

  const clearHover = (): boolean => reportHover(null);

  const reset = (): void => {
    localDown = null;
    lastTap = null;
    lastEnter = null;
    lastHoveredId = null;
  };

  return {
    recordPointerDown,
    handlePointerUp,
    handleDoubleClick,
    reportHover,
    clearHover,
    getLastHoveredId: () => lastHoveredId,
    reset,
  };
}

export interface UseSpatialPickingOptions<T> {
  getId: (item: T) => string;
  clickTolerancePx?: number;
  doubleTapMs?: number;
  /** Currently selected target for optional `Enter` key drill-down. */
  focusedItem?: T | null;
  /** Enable `Enter` key drill-down on `focusedItem` (default `false` unless explicitly enabled). */
  enableEnterKey?: boolean;
  onHover?: (item: T | null) => void;
  onSelect?: (item: T, shiftKey: boolean) => void;
  onEnter?: (item: T) => void;
}

export interface UseSpatialPickingHandlers<T> {
  handlePointerDown: (e: ThreeEvent<PointerEvent>, item: T | null) => void;
  handlePointerUp: (e: ThreeEvent<PointerEvent>, item: T | null) => boolean;
  handleDoubleClick: (e: ThreeEvent<MouseEvent>, item: T | null) => boolean;
  handlePointerMove: (e: ThreeEvent<PointerEvent>, item: T | null) => boolean;
  reportHover: (item: T | null) => boolean;
  clearHover: () => boolean;
}

export function useSpatialPicking<T>(
  options: UseSpatialPickingOptions<T>
): UseSpatialPickingHandlers<T> {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const clickTolerancePx = options.clickTolerancePx ?? DEFAULT_CLICK_TOLERANCE_PX;
  const doubleTapMs = options.doubleTapMs ?? DEFAULT_DOUBLE_TAP_MS;
  const enableEnterKey = Boolean(options.enableEnterKey);

  useEffect(() => acquireGlobalPointerTracker(), []);

  const controller = useMemo(
    () =>
      createSpatialPickController<T>({
        getId: (item) => optionsRef.current.getId(item),
        clickTolerancePx,
        doubleTapMs,
        onHover: (item) => optionsRef.current.onHover?.(item),
        onSelect: (item, shiftKey) => optionsRef.current.onSelect?.(item, shiftKey),
        onEnter: (item) => optionsRef.current.onEnter?.(item),
      }),
    [clickTolerancePx, doubleTapMs]
  );

  useEffect(() => {
    if (!enableEnterKey) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) {
        return;
      }
      if (
        isSpatialPickingBlockedElement(e.target) ||
        isSpatialPickingBlockedElement(document.activeElement) ||
        hasOpenModalDialog()
      ) {
        return;
      }
      const focused = optionsRef.current.focusedItem;
      const onEnter = optionsRef.current.onEnter;
      if (!focused || !onEnter) return;
      e.preventDefault();
      onEnter(focused);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [enableEnterKey]);

  return useMemo(
    () => ({
      handlePointerDown: (e: ThreeEvent<PointerEvent>, _item: T | null) => {
        const ne = e.nativeEvent;
        controller.recordPointerDown(ne.clientX, ne.clientY, ne.button);
      },
      handlePointerUp: (e: ThreeEvent<PointerEvent>, item: T | null) => {
        const ne = e.nativeEvent;
        return controller.handlePointerUp(
          item,
          ne.clientX,
          ne.clientY,
          ne.button,
          ne.shiftKey,
          lastGlobalPointerDown
        );
      },
      handleDoubleClick: (_e: ThreeEvent<MouseEvent>, item: T | null) => {
        return controller.handleDoubleClick(item);
      },
      handlePointerMove: (_e: ThreeEvent<PointerEvent>, item: T | null) => {
        return controller.reportHover(item);
      },
      reportHover: (item: T | null) => controller.reportHover(item),
      clearHover: () => controller.clearHover(),
    }),
    [controller]
  );
}
