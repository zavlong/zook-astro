/**
 * Zook Astro — Empire JSON Download / Export Helper
 *
 * Export layer: DOM Blob download helper decoupled from pure generation logic.
 */

import { exportEmpiresToJSON } from '../generation/empireGen';

export function downloadEmpiresJSON(seed: number): void {
  try {
    const jsonStr = exportEmpiresToJSON();
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zook_astro_empires_backup_seed_${seed}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error('Failed to download empires backup JSON:', err);
  }
}
