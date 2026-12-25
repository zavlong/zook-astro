import {
  RealisticBeltBody,
  RealisticPlanetBody,
  RealisticPlanetaryZone,
  RealisticStarSystemResult,
} from '../../../core/data/starSystemData';
import { RealisticMoon, RealisticStarNode } from '../../../types/astrophysics';
import { teffToHex } from '../../../core/astrophysics/colors';
import { ensureNormalizedGasRecord } from '../../../core/data/systemEditorData';
import { sectorsApi } from '../../../core/api/sectorsApi';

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

  return { copy, resolvedMass };
}
