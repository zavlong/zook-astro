import { describe, expect, it } from 'vitest';
import {
  classifyWheelGesture,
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
});
