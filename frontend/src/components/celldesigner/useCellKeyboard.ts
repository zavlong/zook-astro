import { useEffect } from 'react';
import type { PlayerInputState } from '../../core/celldesigner/simulation';

/** Binds WASD / Arrow / R-F / Space-Shift / PgUp-PgDn / E dash steering to `inputRef`. */
export function useCellKeyboard(inputRef: React.MutableRefObject<PlayerInputState>): void {
  useEffect(() => {
    const keys = new Set<string>();
    const updateAxes = () => {
      let mx = 0;
      let my = 0;
      let dz = 0;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
      if (keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
      if (keys.has('KeyR') || keys.has('Space') || keys.has('PageUp')) dz -= 1;
      if (keys.has('KeyF') || keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('PageDown')) dz += 1;
      inputRef.current.moveX = mx;
      inputRef.current.moveY = my;
      inputRef.current.depthAxis = Math.max(-1, Math.min(1, dz));
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'SELECT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.code === 'Space' || e.code === 'PageUp' || e.code === 'PageDown') e.preventDefault();
      if (e.code === 'KeyE') inputRef.current.dashPressed = true;
      keys.add(e.code);
      updateAxes();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyE') inputRef.current.dashPressed = false;
      keys.delete(e.code);
      updateAxes();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [inputRef]);
}
