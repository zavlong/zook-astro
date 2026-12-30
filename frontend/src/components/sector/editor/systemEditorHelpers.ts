import {
  PlanetCustomPalette,
  RealisticBeltBody,
  RealisticPlanetBody,
  RealisticPlanetOrBelt,
  RealisticPlanetaryZone,
  RealisticRingSystem,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import { teffToHex } from '../../../core/astrophysics/colors';
import { ensureNormalizedGasRecord } from '../../../core/data/systemEditorData';
import { sectorsApi } from '../../../core/api/sectorsApi';
import { clearSpawnedColonyCache } from '../../../core/economy';

export const STAR_LABELS = ['A', 'B', 'C', 'D'] as const;

export function calculateSplitLimits(aBin: number, eBin: number, mA: number, mB: number) {
  const mTot = Math.max(0.01, mA + mB);
  const muA = mB / mTot;
  const muB = mA / mTot;
  const muM = Math.min(muA, muB);
  const e = Math.min(0.95, Math.max(0, eBin));
  const sA =
    aBin * (0.464 - 0.38 * muA - 0.631 * e + 0.586 * muA * e + 0.15 * e * e - 0.198 * muA * e * e);
  const sB =
    aBin * (0.464 - 0.38 * muB - 0.631 * e + 0.586 * muB * e + 0.15 * e * e - 0.198 * muB * e * e);
  const pM =
    aBin *
    (1.6 +
      5.1 * e -
      2.22 * e * e +
      4.12 * muM -
      4.27 * e * muM -
      5.09 * muM * muM +
      4.61 * e * e * muM * muM);
  const sc = Math.pow(Math.max(0.1, mTot), 0.75);
  const reg =
    aBin < 0.5 * sc
      ? 'P-Type (Circumbinary)'
      : aBin <= 50 * sc
      ? 'Mixed (Truncated S + P)'
      : 'S-Type (Wide)';
  return {
    sMaxA: +Math.max(0, sA).toFixed(2),
    sMaxB: +Math.max(0, sB).toFixed(2),
    pMin: +Math.max(0.01, pM).toFixed(2),
    regime: reg,
  };
}

export function createDefaultPlanet(
  currentZone: RealisticPlanetaryZone,
  hostStarMass: number
): RealisticPlanetBody {
  const lastBody = currentZone.bodies[currentZone.bodies.length - 1];
  const newA = +(lastBody ? (lastBody.a || 1.0) * 1.45 : 1.0).toFixed(3);
  const newPlanetName = `Planet ${String.fromCharCode(65 + currentZone.bodies.length)}`;
  return {
    kind: 'planet',
    role: newPlanetName,
    a: newA,
    a_birth: newA,
    e: 0.02,
    incDeg: +(Math.random() * 3.5).toFixed(1),
    omegaNodeDeg: Math.round(Math.random() * 360),
    argPeriDeg: Math.round(Math.random() * 360),
    migrationHistory: 'In-situ formation',
    massEarth: 1.0,
    massJup: +(1.0 / 317.83).toFixed(5),
    radiusEarth: 1.0,
    densityGcm3: 5.51,
    gravityG: 1.0,
    rockFrac: 0.68,
    iceFrac: 0.3,
    gasFrac: 0.02,
    T_eq: 255,
    T_atm: 260,
    surfaceTempK: 288,
    greenhouseK: 33,
    muMin: 18,
    albedo: 0.3,
    pressureBar: 1.013,
    sudarskyClass: null,
    planetClass: 'Terrestrial World',
    atmosphereType: 'Nitrogen-Oxygen (Earth-like)',
    gases: { N2: 0.7808, O2: 0.2095, Ar: 0.0093, CO2: 0.0004 },
    hydrosphere: {
      state: 'Liquid Oceans',
      solvent: 'Water (H2O)',
      coveragePct: 71,
      biosphere: 'Terrestrial Flora & Fauna',
      liqKm: 3.8,
      scKm: 0,
      iceKm: 0.1,
      siKm: 0,
      crustKm: 35,
    },
    rings: null,
    ringSystem: null,
    rocheLimitRp: 2.44,
    moons: [],
    orbitalPeriodDays: +(365.25 * Math.sqrt(Math.pow(newA, 3) / hostStarMass)).toFixed(1),
    rotationHours: 24.0,
    spinState: 'Prograde',
    axialTiltDeg: 23.4,
    magneticField: {
      surfaceFieldGauss: 0.5,
      surfaceFieldMicroTesla: 50,
      magneticMomentEarth: 1.0,
      dynamoStatus: 'Active Geodynamo',
      hasActiveDynamo: true,
      coreState: 'Liquid Outer Molten Core',
      magnetopauseRadiusRp: 10.5,
      bowShockRadiusRp: 14.0,
      shieldingEfficiencyPct: 98,
      radiationLevel: 'Minimal',
      auroraDescription: 'Vibrant polar geomagnetic curtains',
      biosphereImplication: 'Full protection against stellar cosmic rays',
    },
  };
}

export function createDefaultAsteroidBelt(currentZone: RealisticPlanetaryZone): RealisticBeltBody {
  const lastBody = currentZone.bodies[currentZone.bodies.length - 1];
  const newA = +(lastBody ? (lastBody.a || 1.0) * 1.35 : 2.8).toFixed(3);
  return {
    kind: 'belt',
    role: 'Asteroid Belt',
    a: newA,
    a_birth: newA,
    beltWidth: +(newA * 0.35).toFixed(2),
    rawSlotMassEarth: 0.002,
    massEarth: 0.001,
    incDeg: 4.5,
    omegaNodeDeg: 78,
  };
}

export function createDefaultMoon(planetBody: RealisticPlanetBody): RealisticMoon {
  const moonCount = planetBody.moons?.length || 0;
  return {
    id: `moon-${Date.now()}-${moonCount}`,
    name: `${planetBody.role || 'Planet'} Moon ${moonCount + 1}`,
    moonClass: 'Silicate Rocky Moon',
    origin: 'Accretion Disk',
    a_Rp: +(15 + moonCount * 12).toFixed(1),
    a_km: Math.round((15 + moonCount * 12) * 6371),
    e: 0.005,
    incDeg: 1.2,
    periodDays: +(5.0 + moonCount * 4.5).toFixed(2),
    massEarth: 0.0123,
    massLunar: 1.0,
    radiusEarth: 0.272,
    radiusKm: 1737,
    densityGcm3: 3.34,
    gravityG: 0.166,
    rockFrac: 0.98,
    iceFrac: 0.02,
    gasFrac: 0,
    albedo: 0.12,
    T_eq: planetBody.T_eq || 250,
    T_atm: planetBody.T_eq || 250,
    surfaceTempK: planetBody.T_eq || 250,
    greenhouseK: 0,
    tidalW: 1e12,
    tidalFluxWm2: 0.01,
    muMin: 32,
    pressureBar: 0,
    atmosphereType: 'Airless Vacuum',
    gases: {},
    hydrosphere: null,
    retrograde: false,
    rotationHours: 120,
    spinState: 'Tidally Locked',
    axialTiltDeg: 1.5,
  };
}

export function appendStarToCopy(
  copy: RealisticStarSystemResult,
  newStar: RealisticStarNode,
  primaryMass: number
) {
  if (copy.hierarchy.stars.length >= 4) return;
  const idx = copy.hierarchy.stars.length;
  copy.hierarchy.stars.push(newStar);
  if (idx === 1) {
    const lim = calculateSplitLimits(30, 0.15, primaryMass, newStar.mass);
    copy.hierarchy.splits = [{ pair: 'AB', a_AU: 30, e: 0.15, ...lim }];
    copy.hierarchy.archName = `Binary (${lim.regime})`;
  } else if (idx === 2) {
    const mAB = copy.hierarchy.stars[0].mass + copy.hierarchy.stars[1].mass;
    const lim = calculateSplitLimits(350, 0.25, mAB, newStar.mass);
    copy.hierarchy.splits.push({ pair: 'AB + C', a_AU: 350, e: 0.25, ...lim });
    copy.hierarchy.archName = 'Trinary ((A+B) + C)';
  } else if (idx === 3) {
    const mAB = copy.hierarchy.stars[0].mass + copy.hierarchy.stars[1].mass;
    const mCD = copy.hierarchy.stars[2].mass + newStar.mass;
    const lim = calculateSplitLimits(1800, 0.35, mAB, mCD);
    copy.hierarchy.splits.push({ pair: 'AB + CD', a_AU: 1800, e: 0.35, ...lim });
    copy.hierarchy.archName = 'Quadruple ((A+B) + (C+D))';
  }
}

export function removeStarFromCopy(copy: RealisticStarSystemResult, starIdx: number) {
  if (starIdx === 0 || starIdx >= copy.hierarchy.stars.length) return;
  const removedLabel = copy.hierarchy.stars[starIdx].label;
  const newStars = copy.hierarchy.stars.filter((_, idx) => idx !== starIdx);
  newStars.forEach((s, idx) => {
    s.label = STAR_LABELS[idx];
  });
  copy.hierarchy.stars = newStars;
  if (newStars.length === 1) {
    copy.hierarchy.splits = [];
    copy.hierarchy.archName = 'Single Star';
  } else if (newStars.length === 2) {
    copy.hierarchy.splits = copy.hierarchy.splits.slice(0, 1);
    if (copy.hierarchy.splits[0]) {
      const lim = calculateSplitLimits(
        copy.hierarchy.splits[0].a_AU,
        copy.hierarchy.splits[0].e,
        newStars[0].mass,
        newStars[1].mass
      );
      Object.assign(copy.hierarchy.splits[0], { pair: 'AB', ...lim });
      copy.hierarchy.archName = `Binary (${lim.regime})`;
    }
  } else if (newStars.length === 3) {
    copy.hierarchy.splits = copy.hierarchy.splits.slice(0, 2);
    if (copy.hierarchy.splits[0]) copy.hierarchy.splits[0].pair = 'AB';
    if (copy.hierarchy.splits[1]) copy.hierarchy.splits[1].pair = 'AB + C';
    copy.hierarchy.archName = 'Trinary ((A+B) + C)';
  }
  copy.zones.forEach((z) => {
    if (z.starLabel === removedLabel) {
      z.starLabel = 'A';
      z.title = `Star A (${newStars[0].spectralType})`;
    }
  });
}

export function setStarCountOnCopy(copy: RealisticStarSystemResult, targetCount: number) {
  if (targetCount < 1 || targetCount > 4) return;
  const currentCount = copy.hierarchy.stars.length;
  if (targetCount === currentCount) return;
  if (targetCount < currentCount) {
    copy.hierarchy.stars = copy.hierarchy.stars.slice(0, targetCount);
    copy.hierarchy.stars.forEach((s, idx) => {
      s.label = STAR_LABELS[idx];
    });
    copy.hierarchy.splits = copy.hierarchy.splits.slice(0, Math.max(0, targetCount - 1));
  } else {
    const primaryMass = copy.hierarchy.stars[0]?.mass || 1.0;
    for (let idx = currentCount; idx < targetCount; idx++) {
      const defaultMass = Math.max(0.08, +(primaryMass * (0.7 / (idx + 0.3))).toFixed(2));
      const newStar: RealisticStarNode = {
        label: STAR_LABELS[idx],
        category: 'Main Sequence',
        mass: defaultMass,
        lum: 1,
        lumNum: 1,
        radius: 1,
        Teff: 5778,
        logg: 4.44,
        tau: 0.45,
        spectralType: 'G2V',
        colorHex: teffToHex(5778),
      };
      appendStarToCopy(copy, newStar, primaryMass);
    }
  }
  copy.hierarchy.archName =
    targetCount === 1
      ? 'Single Star'
      : targetCount === 2
      ? 'Binary Star System'
      : targetCount === 3
      ? 'Trinary ((A+B) + C)'
      : 'Quadruple ((A+B) + (C+D))';
}

export async function finalizeSavedDraftSystem(
  draftResult: RealisticStarSystemResult,
  meta: { sysName: string; sysAge: number; sysMass: number; sysFeh: number }
): Promise<{ copy: RealisticStarSystemResult; resolvedMass: number }> {
  const copy = JSON.parse(JSON.stringify(draftResult)) as RealisticStarSystemResult;
  if (copy.hierarchy?.stars) {
    copy.hierarchy.stars = await Promise.all(
      copy.hierarchy.stars.map(async (star) => {
        const isMissing =
          !star.spectralType?.trim() ||
          !star.mass ||
          star.mass <= 0 ||
          !star.radius ||
          star.radius <= 0 ||
          !star.Teff ||
          star.Teff <= 0 ||
          star.lumNum === undefined ||
          star.lumNum === null ||
          star.lumNum <= 0;
        if (!isMissing) return star;
        const res = await sectorsApi
          .recomputeSystem({
            mode: 'star_autofill',
            star,
            sysAge: meta.sysAge,
            sysFeh: meta.sysFeh,
            starBlankFlags: {},
          })
          .catch(() => null);
        return res?.star || star;
      })
    );
  }
  copy.zones?.forEach((zone) => {
    zone.bodies?.forEach((body) => {
      if (body.kind === 'planet') {
        const p = body as RealisticPlanetBody;
        p.gases = ensureNormalizedGasRecord(p.gases);
        p.moons?.forEach((m) => {
          m.gases = ensureNormalizedGasRecord(m.gases);
        });
      }
    });
  });

  const totalMass = copy.hierarchy?.stars?.reduce((sum, s) => sum + (s.mass || 0), 0) || 0;
  const resolvedMass = totalMass > 0 ? +totalMass.toFixed(2) : meta.sysMass;
  if (!copy.step1) {
    copy.step1 = { sysMass: resolvedMass, age: meta.sysAge, feh: meta.sysFeh, forcedMult: 'auto' };
  }
  copy.step1.name = meta.sysName;
  copy.step1.age = meta.sysAge;
  copy.step1.sysMass = resolvedMass;
  copy.step1.feh = meta.sysFeh;

  clearSpawnedColonyCache();
  return { copy, resolvedMass };
}

export interface RingClassPreset {
  ringClass: string;
  label: string;
  innerRadiusRp: number;
  outerRadiusRp: number;
  iceFrac: number;
  rockFrac: number;
  metalFrac: number;
  opticalDepth: number;
  baseMassLunar: number;
}

export const RING_CLASS_PRESETS: readonly RingClassPreset[] = [
  {
    ringClass: 'Major Icy Rings (Saturn-Class)',
    label: 'Saturnian Ice',
    innerRadiusRp: 1.24,
    outerRadiusRp: 2.35,
    iceFrac: 0.88,
    rockFrac: 0.1,
    metalFrac: 0.02,
    opticalDepth: 1.35,
    baseMassLunar: 0.0025,
  },
  {
    ringClass: 'Dense Silicate Rings',
    label: 'Dense Silicate',
    innerRadiusRp: 1.22,
    outerRadiusRp: 2.05,
    iceFrac: 0.08,
    rockFrac: 0.78,
    metalFrac: 0.14,
    opticalDepth: 0.62,
    baseMassLunar: 0.0006,
  },
  {
    ringClass: 'Faint Dusty Rings',
    label: 'Faint Dust',
    innerRadiusRp: 1.32,
    outerRadiusRp: 2.2,
    iceFrac: 0.35,
    rockFrac: 0.58,
    metalFrac: 0.07,
    opticalDepth: 0.12,
    baseMassLunar: 0.00004,
  },
  {
    ringClass: 'Roche-Shredded Debris Ring',
    label: 'Debris Ring',
    innerRadiusRp: 1.18,
    outerRadiusRp: 1.85,
    iceFrac: 0.04,
    rockFrac: 0.82,
    metalFrac: 0.14,
    opticalDepth: 0.45,
    baseMassLunar: 0.0003,
  },
];

export interface PlanetColorPalettePreset {
  id: string;
  label: string;
  palette: PlanetCustomPalette;
}

export const PLANET_COLOR_PALETTE_PRESETS: readonly PlanetColorPalettePreset[] = [
  { id: 'terran', label: 'Terran Emerald', palette: { landLowHex: '#8a7154', landHighHex: '#5a504d', oceanDeepHex: '#072452', oceanShallowHex: '#1d7db8', floraHex: '#3d7a42', iceHex: '#dce9f7', cloudHex: '#f1f5f9', atmoHex: '#60a5fa' } },
  { id: 'martian', label: 'Martian Rust', palette: { landLowHex: '#b85f3c', landHighHex: '#733422', oceanDeepHex: '#3e2318', oceanShallowHex: '#7a4528', floraHex: '#6b4d32', iceHex: '#eedfd5', cloudHex: '#e8c4a6', atmoHex: '#d98a5f' } },
  { id: 'desert', label: 'Golden Desert', palette: { landLowHex: '#cfa15a', landHighHex: '#8d5b34', oceanDeepHex: '#1c4d63', oceanShallowHex: '#388e9c', floraHex: '#8a8238', iceHex: '#efeae0', cloudHex: '#f5e6cc', atmoHex: '#e6c28a' } },
  { id: 'crimson', label: 'Crimson Jungle', palette: { landLowHex: '#7a6354', landHighHex: '#4f3a36', oceanDeepHex: '#0f2f46', oceanShallowHex: '#256c85', floraHex: '#9e2b35', iceHex: '#e8e4ed', cloudHex: '#f0e2e4', atmoHex: '#d96b78' } },
  { id: 'violet', label: 'Alien Violet', palette: { landLowHex: '#68597a', landHighHex: '#3e334f', oceanDeepHex: '#1b1d4d', oceanShallowHex: '#4b55a2', floraHex: '#7c3aed', iceHex: '#ebe4f7', cloudHex: '#e6dcf5', atmoHex: '#a78bfa' } },
  { id: 'volcanic', label: 'Obsidian Volcanic', palette: { landLowHex: '#261c1a', landHighHex: '#4a2e24', oceanDeepHex: '#8c1a04', oceanShallowHex: '#ff7a18', floraHex: '#59372a', iceHex: '#c9c4c2', cloudHex: '#fb923c', atmoHex: '#f97316' } },
  { id: 'cryo', label: 'Cryo Glacial', palette: { landLowHex: '#7ea2bf', landHighHex: '#b3cde0', oceanDeepHex: '#0d3154', oceanShallowHex: '#2f7db0', floraHex: '#3d6e78', iceHex: '#f0f7ff', cloudHex: '#e3f1fc', atmoHex: '#7dd3fc' } },
  { id: 'jovian', label: 'Jovian Amber', palette: { landLowHex: '#c99363', landHighHex: '#8f5236', oceanDeepHex: '#e7caa4', oceanShallowHex: '#b8764a', floraHex: '#a67449', iceHex: '#f2e6d5', cloudHex: '#f6e4ca', atmoHex: '#efb980' } },
  { id: 'neptunian', label: 'Neptunian Azure', palette: { landLowHex: '#2e6da4', landHighHex: '#193f6e', oceanDeepHex: '#5ca9e6', oceanShallowHex: '#2972b3', floraHex: '#1f5a8a', iceHex: '#d9eeff', cloudHex: '#d2eaff', atmoHex: '#68bdf7' } },
];

const clampVal = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function buildRingCompositionLabel(iceFrac: number, rockFrac: number, metalFrac: number): string {
  const parts: string[] = [];
  if (iceFrac >= 0.01) parts.push(`${Math.round(iceFrac * 100)}% Ice`);
  if (rockFrac >= 0.01) parts.push(`${Math.round(rockFrac * 100)}% Silicate`);
  if (metalFrac >= 0.01) parts.push(`${Math.round(metalFrac * 100)}% Metal`);
  return parts.join(' · ') || '100% Silicate';
}

export function createRingSystemForPlanet(
  planet: RealisticPlanetBody,
  ringClass?: string
): RealisticRingSystem {
  const preset =
    RING_CLASS_PRESETS.find((p) => p.ringClass === ringClass) ??
    (planet.surfaceTempK < 175 ? RING_CLASS_PRESETS[0] : RING_CLASS_PRESETS[1]);
  const rKm = Math.max(500, Math.round((planet.radiusEarth || 1.0) * 6371));
  const innerRp = +clampVal(preset.innerRadiusRp, 1.1, 2.4).toFixed(2);
  const outerRp = +Math.max(innerRp + 0.15, clampVal(preset.outerRadiusRp, 1.35, 3.5)).toFixed(2);
  const massLunar = +preset.baseMassLunar.toFixed(5);
  return {
    ringClass: preset.ringClass,
    innerRadiusRp: innerRp,
    outerRadiusRp: outerRp,
    innerRadiusKm: Math.round(innerRp * rKm),
    outerRadiusKm: Math.round(outerRp * rKm),
    massLunar,
    massTt: Math.max(1, Math.round(massLunar * 73420000)),
    rockFrac: preset.rockFrac,
    iceFrac: preset.iceFrac,
    metalFrac: preset.metalFrac,
    compositionLabel: buildRingCompositionLabel(preset.iceFrac, preset.rockFrac, preset.metalFrac),
    opticalDepth: preset.opticalDepth,
  };
}

export function updateRingSystemForPlanet(
  ringSystem: RealisticRingSystem,
  patch: Partial<RealisticRingSystem>,
  radiusEarth: number
): RealisticRingSystem {
  const rKm = Math.max(500, Math.round((radiusEarth || 1.0) * 6371));
  const innerRadiusRp = +clampVal(patch.innerRadiusRp ?? ringSystem.innerRadiusRp, 1.1, 2.4).toFixed(2);
  const rawOuter = patch.outerRadiusRp ?? ringSystem.outerRadiusRp;
  const outerRadiusRp = +Math.max(innerRadiusRp + 0.15, clampVal(rawOuter, 1.35, 3.5)).toFixed(2);
  const opticalDepth = +clampVal(patch.opticalDepth ?? ringSystem.opticalDepth, 0.02, 2.2).toFixed(2);

  let ice = Math.max(0, patch.iceFrac ?? ringSystem.iceFrac);
  let rock = Math.max(0, patch.rockFrac ?? ringSystem.rockFrac);
  let metal = Math.max(0, patch.metalFrac ?? ringSystem.metalFrac);
  const sum = ice + rock + metal;
  if (sum > 1e-6) {
    ice = +(ice / sum).toFixed(2);
    metal = +(metal / sum).toFixed(2);
    rock = +Math.max(0, 1 - ice - metal).toFixed(2);
  } else {
    ice = 0;
    rock = 1;
    metal = 0;
  }

  const areaScale = (outerRadiusRp * outerRadiusRp - innerRadiusRp * innerRadiusRp) / 3.2;
  const massLunar = +(Math.max(0.00001, opticalDepth * 0.0012 * Math.max(0.2, areaScale))).toFixed(5);
  return {
    ...ringSystem,
    ...patch,
    innerRadiusRp,
    outerRadiusRp,
    innerRadiusKm: Math.round(innerRadiusRp * rKm),
    outerRadiusKm: Math.round(outerRadiusRp * rKm),
    iceFrac: ice,
    rockFrac: rock,
    metalFrac: metal,
    compositionLabel: buildRingCompositionLabel(ice, rock, metal),
    opticalDepth,
    massLunar,
    massTt: Math.max(1, Math.round(massLunar * 73420000)),
  };
}

export function reorderZoneBodies(
  bodies: RealisticPlanetOrBelt[],
  fromIdx: number,
  toIdx: number,
  hostStarMass: number
): RealisticPlanetOrBelt[] {
  if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= bodies.length || toIdx >= bodies.length) {
    return bodies;
  }
  const origOrbits = bodies.map((b) => ({ a: b.a, a_birth: b.a_birth }));
  const next = [...bodies];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved);

  const safeMass = Math.max(0.05, hostStarMass || 1.0);
  const lo = Math.min(fromIdx, toIdx);
  const hi = Math.max(fromIdx, toIdx);
  for (let i = lo; i <= hi; i++) {
    const slot = origOrbits[i];
    const body = next[i];
    if (body.kind === 'planet') {
      const nextA = slot.a;
      next[i] = {
        ...body,
        a: nextA,
        a_birth: slot.a_birth,
        orbitalPeriodDays: +(365.25 * Math.sqrt(Math.pow(Math.max(0.01, nextA), 3) / safeMass)).toFixed(1),
      };
    } else {
      next[i] = { ...body, a: slot.a, a_birth: slot.a_birth };
    }
  }
  return next;
}

export function sortZoneBodiesByOrbit(
  bodies: RealisticPlanetOrBelt[],
  selectedIdx: number
): { bodies: RealisticPlanetOrBelt[]; nextSelectedIdx: number } {
  const indexed = bodies.map((body, idx) => ({ body, idx }));
  indexed.sort((x, y) => (x.body.a || 0) - (y.body.a || 0));
  const nextSelectedIdx = Math.max(0, indexed.findIndex((item) => item.idx === selectedIdx));
  return { bodies: indexed.map((item) => item.body), nextSelectedIdx };
}
