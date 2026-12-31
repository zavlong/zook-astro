import { describe, expect, it } from 'vitest';
import {
  classifyWheelGesture,
  computeAnchoredZoomStep,
  computeCameraRelativePanPerPixel,
  computeCameraRelativeRotateRadPerPixel,
  createWheelGestureClassifier,
  normalizeWheelDeltaY,
  type WheelLikeEvent,
} from './TrackpadOrbitControls';

function makeWheelEvent(overrides: Partial<WheelLikeEvent> = {}): WheelLikeEvent {
  return {
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    deltaMode: 0,
    deltaX: 0,
    deltaY: -100,
    ...overrides,
  };
}

describe('TrackpadOrbitControls wheel helpers', () => {
  it('classifies standard integer mouse wheel events as wheel-zoom', () => {
    const state = createWheelGestureClassifier();
    expect(classifyWheelGesture(makeWheelEvent({ deltaY: -100 }), state, 1000)).toBe('wheel-zoom');
    expect(classifyWheelGesture(makeWheelEvent({ deltaY: 120 }), state, 1050)).toBe('wheel-zoom');
  });

  it('classifies Windows high-DPI fractional and smooth-scroll vertical wheels as wheel-zoom', () => {
    const state = createWheelGestureClassifier();
    for (const deltaY of [-80, -66.6667, -53.3333, -20, 12.5, 45]) {
      expect(classifyWheelGesture(makeWheelEvent({ deltaY, deltaX: 0 }), state, 1000)).toBe(
        'wheel-zoom'
      );
    }
  });

  it('classifies line and page deltaMode wheel events as wheel-zoom', () => {
    const state = createWheelGestureClassifier();
    expect(classifyWheelGesture(makeWheelEvent({ deltaMode: 1, deltaY: -3 }), state, 1000)).toBe(
      'wheel-zoom'
    );
    expect(classifyWheelGesture(makeWheelEvent({ deltaMode: 2, deltaY: 1 }), state, 1020)).toBe(
      'wheel-zoom'
    );
  });

  it('classifies ctrlKey events as pinch-zoom', () => {
    const state = createWheelGestureClassifier();
    expect(
      classifyWheelGesture(makeWheelEvent({ ctrlKey: true, deltaX: 12, deltaY: -15 }), state, 1000)
    ).toBe('pinch-zoom');
  });

  it('classifies horizontal/diagonal trackpad swipes as trackpad-pan with a brief latch', () => {
    const state = createWheelGestureClassifier();
    expect(
      classifyWheelGesture(makeWheelEvent({ deltaX: 12, deltaY: 6 }), state, 1000)
    ).toBe('trackpad-pan');
    // Within 120ms latch -> stays trackpad-pan
    expect(
      classifyWheelGesture(makeWheelEvent({ deltaX: 0, deltaY: 8 }), state, 1080)
    ).toBe('trackpad-pan');
    // After latch expires -> pure vertical returns to wheel-zoom
    expect(
      classifyWheelGesture(makeWheelEvent({ deltaX: 0, deltaY: -66.6667 }), state, 1200)
    ).toBe('wheel-zoom');
  });

  it('classifies shift or alt wheel/swipe gestures as trackpad-orbit', () => {
    const state = createWheelGestureClassifier();
    expect(
      classifyWheelGesture(makeWheelEvent({ shiftKey: true, deltaY: -100 }), state, 1000)
    ).toBe('trackpad-orbit');
    expect(
      classifyWheelGesture(makeWheelEvent({ altKey: true, deltaX: 10, deltaY: 4 }), state, 1020)
    ).toBe('trackpad-orbit');
  });

  it('normalizes wheel deltaY for pixel, line, and page modes', () => {
    expect(normalizeWheelDeltaY({ deltaMode: 0, deltaY: -80 })).toBe(-80);
    expect(normalizeWheelDeltaY({ deltaMode: 1, deltaY: -3 })).toBe(-72);
    expect(normalizeWheelDeltaY({ deltaMode: 2, deltaY: 1 })).toBe(240);
  });

  it('scales standard zoom directly when no surface anchor is provided', () => {
    const res = computeAnchoredZoomStep(20, 0.85, 0.001, 5000);
    expect(res.anchorDist).toBeCloseTo(20, 6);
    expect(res.nextDist).toBeCloseTo(17, 6);
    expect(res.deltaDist).toBeCloseTo(-3, 6);
  });

  it('anchors System Map zoom to nearest local surface instead of distant orbit target', () => {
    const zoomIn = computeAnchoredZoomStep(30, 0.85, 0.001, 5000, {
      externalAnchorDist: 0.7,
    });
    expect(zoomIn.anchorDist).toBeCloseTo(0.7, 6);
    expect(zoomIn.deltaDist).toBeCloseTo(0.7 * -0.15, 6);
    expect(zoomIn.nextDist).toBeCloseTo(30 - 0.105, 6);

    const zoomOut = computeAnchoredZoomStep(30, 1.15, 0.001, 5000, {
      externalAnchorDist: 0.7,
    });
    expect(zoomOut.deltaDist).toBeCloseTo(0.7 * 0.15, 6);
  });

  it('uses curDist seamlessly when external surface anchor is farther than target', () => {
    const res = computeAnchoredZoomStep(80, 0.85, 0.001, 5000, {
      externalAnchorDist: 90,
    });
    expect(res.anchorDist).toBeCloseTo(80, 6);
    expect(res.nextDist).toBeCloseTo(68, 6);
  });

  it('scales Surface Globe zoom by remaining altitude above surfaceRadius', () => {
    const near = computeAnchoredZoomStep(1.7, 0.85, 1.55, 5.5, {
      surfaceRadius: 1.0,
    });
    const far = computeAnchoredZoomStep(5.0, 0.85, 1.55, 5.5, {
      surfaceRadius: 1.0,
    });
    expect(near.anchorDist).toBeCloseTo(0.7, 6);
    expect(Math.abs(near.deltaDist)).toBeCloseTo(0.7 * 0.15, 6);
    expect(far.anchorDist).toBeCloseTo(4.0, 6);
    expect(Math.abs(far.deltaDist)).toBeCloseTo(4.0 * 0.15, 6);
    expect(Math.abs(near.deltaDist)).toBeLessThan(Math.abs(far.deltaDist) * 0.25);
  });

  it('scales camera-relative pan strictly with anchorDist for 1:1 screen motion', () => {
    const panNear = computeCameraRelativePanPerPixel(2, 46, 800);
    const panFar = computeCameraRelativePanPerPixel(20, 46, 800);
    expect(panFar / panNear).toBeCloseTo(10, 6);
    expect(panNear).toBeGreaterThan(0);
  });

  it('keeps rotate speed fixed angularly on System Map and altitude-scaled on Surface Globe', () => {
    const sysNear = computeCameraRelativeRotateRadPerPixel(2, 46, 800, 0);
    const sysFar = computeCameraRelativeRotateRadPerPixel(200, 46, 800, 0);
    expect(sysNear).toBeCloseTo(sysFar, 9);

    const globeNear = computeCameraRelativeRotateRadPerPixel(1.3, 38, 800, 1.0);
    const globeFar = computeCameraRelativeRotateRadPerPixel(3.0, 38, 800, 1.0);
    expect(globeNear).toBeLessThan(globeFar);
  });
});
