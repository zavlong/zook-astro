import { empiresApi } from './empiresApi';
import { exportEmpiresToJSON } from '../generation/empireGen';
import { sanitizeRealisticSystem } from '../generation/realisticStarGen';
import type {
  RealisticPlanetBody,
  RealisticStarSystemResult,
} from '../../components/stargen/types';

export function downloadTextFile(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadEmpiresBackup(
  seed: number,
  galaxyId?: string | null
): Promise<'cloud' | 'session'> {
  let content: string;
  let source: 'cloud' | 'session' = 'session';
  try {
    const backup = await empiresApi.exportEmpires(galaxyId || undefined);
    content = JSON.stringify(backup, null, 2);
    source = 'cloud';
  } catch {
    content = exportEmpiresToJSON();
  }
  downloadTextFile(
    content,
    `zook_astro_empires_backup_seed_${seed}.json`,
    'application/json'
  );
  return source;
}

export function buildScopedSystemForEntity(
  systemResult: RealisticStarSystemResult,
  zoneIdx: number,
  bodyIdx: number,
  moonIdx: number | null
): {
  scopedSystem: RealisticStarSystemResult;
  singleEntityJson: string;
  safeSlug: string;
} {
  sanitizeRealisticSystem(systemResult);
  const sysName =
    systemResult.step1?.name ||
    systemResult.step1?.id ||
    `Kepler-${systemResult.roll}`;
  const zone = systemResult.zones[zoneIdx] || systemResult.zones[0];
  const body = zone?.bodies[bodyIdx] as RealisticPlanetBody | undefined;

  if (!zone || !body || body.kind !== 'planet') {
    const safeSlug = sysName.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'body';
    return {
      scopedSystem: systemResult,
      singleEntityJson: JSON.stringify(body || systemResult, null, 2),
      safeSlug,
    };
  }

  let planetCounter = 0;
  for (let i = 0; i < bodyIdx && i < zone.bodies.length; i++) {
    if (zone.bodies[i].kind === 'planet') planetCounter++;
  }
  const letter = String.fromCharCode(98 + planetCounter);
  const isMoon = moonIdx !== null && moonIdx >= 0 && Boolean(body.moons?.[moonIdx]);
  const targetMoon = isMoon ? body.moons[moonIdx!] : null;

  const scopedBody: RealisticPlanetBody = isMoon && targetMoon
    ? { ...body, moons: [targetMoon] }
    : body;

  const scopedZone = {
    ...zone,
    bodies: [scopedBody],
  };

  const scopedSystem: RealisticStarSystemResult = {
    ...systemResult,
    zones: [scopedZone],
  };

  const rawLabel =
    isMoon && targetMoon
      ? `${sysName}-${letter}-${moonIdx! + 1}`
      : `${sysName}-${letter}`;
  const safeSlug = rawLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'world';

  return {
    scopedSystem,
    singleEntityJson: JSON.stringify(isMoon && targetMoon ? targetMoon : body, null, 2),
    safeSlug,
  };
}
