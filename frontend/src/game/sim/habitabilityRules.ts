/**
 * Zook Astro: Early Space Age — Habitability Envelope & Gravity-Well Rules
 *
 * Enforces:
 * - Act I (2000 Baseline): 2/3 T_home .. 3/2 T_home, pressure <= 2 P_home
 * - Act II (Cryo-Seals & Active Radiators): 1/3 T_home .. 2 T_home
 * - Permanent Pre-FTL Locks: molten worlds, gas/ice giants, Venusian surface (>2 P_home), < 1/3 T_home
 * - Aerostats: ~1 bar sweet spot on thick-atmosphere worlds (1-3 slots), unlocked via tech
 * - Orbitals: always open around any body with a stable gravity well
 * - Gravity-Well Ship Limits: grounded spaceport (small/atmo only) vs zero-g orbital shipyard vs FTL drydock
 */

import { SHIP_CLASSES } from './catalog';
import { evaluateSurfaceTwrCapability, getDesignSurfaceSafeAccelG } from './propulsionFuel';
import type { BodyAccessReport, ShipClassId, ShipDesign, TechId, VoronoiCell, WorldBody } from './types';

export const AIRLESS_PRESSURE_BAR_THRESHOLD = 0.001;

export type AirlessThermalZoneKind =
  | 'polar_psr'
  | 'terminator_mild'
  | 'extreme_dayside'
  | 'cryogenic';

export interface AirlessTileThermalEval {
  isAirless: boolean;
  zoneKind: AirlessThermalZoneKind;
  zoneLabel: string;
  subsurfaceTempK: number;
  peakDayTempK: number;
  nightMinTempK: number;
  tier: 1 | 2 | 3;
  requiredTech: TechId | null;
  unlocked: boolean;
  usesSubsurfaceInsulation: boolean;
  lockReason: string | null;
  subsurfaceNote: string;
}

/**
 * True for airless solid bodies (`surfacePressure ≈ 0`) where vacuum prevents
 * atmospheric heat transport and thermal gating must run strictly per tile.
 */
export function isAirlessBody(
  body: Pick<WorldBody, 'isHomeworld' | 'isMolten' | 'isGasOrIceGiant' | 'pressureBar'>
): boolean {
  return (
    !body.isHomeworld &&
    !body.isMolten &&
    !body.isGasOrIceGiant &&
    (body.pressureBar ?? 0) < AIRLESS_PRESSURE_BAR_THRESHOLD
  );
}

/**
 * Evaluates an individual tile's thermal habitability & dome/shielding tech tier
 * on airless vacuum worlds. Accounts for local latitude/insolation/shadowing AND
 * dry regolith subsurface thermal insulation neutralizing extreme diurnal swings.
 */
export function evaluateAirlessTileThermal(
  cell: Pick<VoronoiCell, 'lat' | 'climateTempK'>,
  body: Pick<WorldBody, 'surfaceTempK' | 'pressureBar' | 'isHomeworld' | 'isMolten' | 'isGasOrIceGiant'>,
  homeTempK = 288,
  unlockedTechs: readonly TechId[] = []
): AirlessTileThermalEval {
  const safeHomeT = Math.max(100, homeTempK || 288);
  const subsurfaceTempK = Math.round(cell.climateTempK || body.surfaceTempK || safeHomeT);
  const absLat = Math.abs(cell.lat ?? 0);
  const isPolarOrPsr = absLat >= 65;
  const latRad = (Math.min(90, absLat) * Math.PI) / 180;

  const diurnalSwingK = isPolarOrPsr
    ? Math.round(subsurfaceTempK * 0.06)
    : Math.round(subsurfaceTempK * 0.36 * Math.pow(Math.max(0, Math.cos(latRad)), 0.45));
  const peakDayTempK = Math.round(subsurfaceTempK + diurnalSwingK);
  const nightMinTempK = Math.max(35, Math.round(subsurfaceTempK - diurnalSwingK * 0.85));

  const tier1LowK = (safeHomeT * 2) / 3; // ~192 K
  const tier1HighK = safeHomeT * 1.5; // ~432 K
  const tier2LowK = safeHomeT / 3; // ~96 K
  const tier2HighK = safeHomeT * 2; // ~576 K

  const isTier1Standard =
    (peakDayTempK <= tier1HighK && subsurfaceTempK >= tier1LowK) ||
    (isPolarOrPsr && subsurfaceTempK >= 165 && peakDayTempK <= tier1HighK);

  let tier: 1 | 2 | 3;
  let requiredTech: TechId | null = null;
  let zoneKind: AirlessThermalZoneKind;
  let zoneLabel: string;
  let lockReason: string | null = null;

  if (isTier1Standard) {
    tier = 1;
    requiredTech = null;
    zoneKind = isPolarOrPsr ? 'polar_psr' : 'terminator_mild';
    zoneLabel = isPolarOrPsr ? 'Polar / PSR Crater' : 'Mild / Terminator';
  } else if (subsurfaceTempK >= tier2LowK && subsurfaceTempK <= tier2HighK) {
    tier = 2;
    requiredTech = 'cryo_seals_radiators';
    if (subsurfaceTempK > tier1HighK || peakDayTempK > tier1HighK) {
      zoneKind = 'extreme_dayside';
      zoneLabel = 'Extreme Dayside';
      lockReason = 'Requires Cryo-Seals & Active Radiators (Subsurface Shielding)';
    } else {
      zoneKind = 'cryogenic';
      zoneLabel = 'Cryogenic Shadow';
      lockReason = 'Requires Cryo-Seals & Active Radiators';
    }
  } else {
    tier = 3;
    requiredTech = 'closed_loop_arcology';
    if (subsurfaceTempK > tier2HighK) {
      zoneKind = 'extreme_dayside';
      zoneLabel = 'Subsolar Furnace';
      lockReason = 'Requires Closed-Loop Biospheres (Deep Subsurface Tunneling)';
    } else {
      zoneKind = 'cryogenic';
      zoneLabel = 'Deep Cryogenic';
      lockReason = 'Requires Closed-Loop Biospheres (Deep Subsurface Shielding)';
    }
  }

  const unlocked = !requiredTech || unlockedTechs.includes(requiredTech);
  const usesSubsurfaceInsulation = diurnalSwingK >= 70 || tier >= 2;
  const subsurfaceNote = `Dry regolith conducts heat poorly — subsurface habitats stabilize diurnal swings near ${subsurfaceTempK} K.`;

  return {
    isAirless: isAirlessBody(body),
    zoneKind,
    zoneLabel,
    subsurfaceTempK,
    peakDayTempK,
    nightMinTempK,
    tier,
    requiredTech,
    unlocked,
    usesSubsurfaceInsulation,
    lockReason: unlocked ? null : lockReason,
    subsurfaceNote,
  };
}

export interface HabitabilityEnvelope {
  tempMinK: number;
  tempMaxK: number;
  maxPressureBar: number;
  act2EnvelopeUnlocked: boolean;
  aerostatsUnlocked: boolean;
}

export function getHabitabilityEnvelope(
  homeTempK: number,
  homePressureBar: number,
  unlockedTechs: readonly TechId[]
): HabitabilityEnvelope {
  const act2EnvelopeUnlocked = unlockedTechs.includes('cryo_seals_radiators');
  const aerostatsUnlocked = unlockedTechs.includes('aerostat_habitats');

  return {
    tempMinK: act2EnvelopeUnlocked ? Math.round((homeTempK * 1) / 3) : Math.round((homeTempK * 2) / 3),
    tempMaxK: act2EnvelopeUnlocked ? Math.round(homeTempK * 2) : Math.round((homeTempK * 3) / 2),
    maxPressureBar: Math.round(homePressureBar * 2 * 1000) / 1000,
    act2EnvelopeUnlocked,
    aerostatsUnlocked,
  };
}

export function evaluateBodyAccess(
  body: WorldBody,
  homeTempK: number,
  homePressureBar: number,
  unlockedTechs: readonly TechId[]
): BodyAccessReport {
  const env = getHabitabilityEnvelope(homeTempK, homePressureBar, unlockedTechs);
  const absMinT = (homeTempK * 1) / 3;
  const absMaxT = homeTempK * 2;
  const maxP = homePressureBar * 2;

  let canGround = true;
  let groundLockReason: string | null = null;
  let groundIsPermanentPreFtlLock = false;
  let unlockActLabel = 'Act I';
  let isAirlessPerTile: boolean | undefined;
  let eligibleTileCount: number | undefined;
  let totalLandTileCount: number | undefined;
  let earlyPolarTileCount: number | undefined;

  if (body.isHomeworld) {
    canGround = true;
    unlockActLabel = 'Homeworld';
  } else if (body.isMolten) {
    canGround = false;
    groundIsPermanentPreFtlLock = true;
    groundLockReason = 'Molten surface locked until post-FTL (orbital habitats open).';
    unlockActLabel = 'Orbital Only';
  } else if (body.isGasOrIceGiant) {
    canGround = false;
    groundIsPermanentPreFtlLock = true;
    groundLockReason = 'No solid surface — gas/ice giant envelope locked until post-FTL.';
    unlockActLabel = body.hasAerostatSweetSpot ? 'Act II Aerostat' : 'Orbital Only';
  } else if (body.pressureBar > maxP) {
    canGround = false;
    groundIsPermanentPreFtlLock = true;
    groundLockReason = `Surface pressure ${body.pressureBar.toFixed(1)} bar exceeds 2× P_home (${maxP.toFixed(2)} bar). Locked until post-FTL.`;
    unlockActLabel = body.hasAerostatSweetSpot ? 'Act II Aerostat' : 'Orbital Only';
  } else if (isAirlessBody(body) && body.voronoiCells.length > 0) {
    // Vacuum prevents global heat transport: evaluate colonizability STRICTLY per tile!
    isAirlessPerTile = true;
    const landCells = body.voronoiCells.filter((c) => !c.isOcean);
    totalLandTileCount = landCells.length;
    let eligible = 0;
    let earlyPolar = 0;
    let needsTier2 = false;

    for (const c of landCells) {
      const th = evaluateAirlessTileThermal(c, body, homeTempK, unlockedTechs);
      if (th.unlocked) {
        eligible++;
        if (th.tier === 1 && th.zoneKind === 'polar_psr') earlyPolar++;
      } else if (th.requiredTech === 'cryo_seals_radiators') {
        needsTier2 = true;
      }
    }

    eligibleTileCount = eligible;
    earlyPolarTileCount = earlyPolar;

    if (eligible > 0) {
      canGround = true;
      groundLockReason = null;
      groundIsPermanentPreFtlLock = false;
      unlockActLabel =
        eligible === totalLandTileCount
          ? 'Act I'
          : earlyPolar > 0
            ? 'Polar / PSR'
            : 'Act II Tiles';
    } else {
      canGround = false;
      if (needsTier2) {
        groundIsPermanentPreFtlLock = false;
        groundLockReason = 'Requires Cryo-Seals & Active Radiators (unlocks polar & subsurface tiles).';
        unlockActLabel = 'Act II';
      } else {
        groundIsPermanentPreFtlLock = true;
        groundLockReason = 'Requires Closed-Loop Biospheres (Deep Subsurface Tunneling).';
        unlockActLabel = 'Act III';
      }
    }
  } else if (body.surfaceTempK < absMinT || body.surfaceTempK > absMaxT) {
    canGround = false;
    groundIsPermanentPreFtlLock = true;
    groundLockReason = `Temperature ${body.surfaceTempK} K lies outside pre-FTL limit (${Math.round(absMinT)}–${Math.round(absMaxT)} K).`;
    unlockActLabel = 'Orbital Only';
  } else if (body.surfaceTempK < env.tempMinK || body.surfaceTempK > env.tempMaxK) {
    canGround = false;
    groundIsPermanentPreFtlLock = false;
    groundLockReason = `Requires Cryo-Seals & Active Radiators (expands envelope to ${Math.round(absMinT)}–${Math.round(absMaxT)} K).`;
    unlockActLabel = 'Act II';
  }

  let canAerostat = false;
  let aerostatLockReason: string | null = null;
  if (!body.hasAerostatSweetSpot || body.aerostatSlotCap <= 0) {
    aerostatLockReason = 'No ~1-bar atmospheric cloud deck.';
  } else if (!env.aerostatsUnlocked) {
    aerostatLockReason = 'Requires Aerostat Cloud Habitats tech (Act II).';
  } else {
    canAerostat = true;
  }

  return {
    canGround,
    groundLockReason,
    groundIsPermanentPreFtlLock,
    canAerostat,
    aerostatLockReason,
    canOrbital: true, // Stable gravity well allows orbital stations around every body.
    unlockActLabel,
    isAirlessPerTile,
    eligibleTileCount,
    totalLandTileCount,
    earlyPolarTileCount,
  };
}

export function canBuildShipAtBody(
  shipClass: ShipClassId,
  body: WorldBody,
  factionId: string,
  design?: Pick<
    ShipDesign,
    | 'canEnterAtmosphere'
    | 'kinematics'
    | 'totalThrustN'
    | 'propulsion'
    | 'isFtl'
    | 'surfaceSafeAccelG'
    | 'hasOrbitalOnlyThruster'
  > | null
): { allowed: boolean; reason: string | null } {
  const def = SHIP_CLASSES[shipClass];
  const hasOrbitalShipyard = body.orbitalZone.slots.some(
    (s) => s.ownerFactionId === factionId && s.module === 'orbital_shipyard'
  );

  if (def.buildLocation === 'grounded_spaceport') {
    const hasSpaceportOrPad = body.voronoiCells.some(
      (c) =>
        c.ownerFactionId === factionId &&
        (c.district === 'spaceport' ||
          c.district === 'landing_pad' ||
          Boolean(
            c.surfacePins?.some(
              (p) =>
                (p.kind === 'spaceport' || p.kind === 'landing_pad') &&
                !p.isDraft &&
                (p.constructionDaysRemaining ?? 0) <= 0
            )
          ))
    );
    if (!hasSpaceportOrPad && !hasOrbitalShipyard) {
      return {
        allowed: false,
        reason: `Requires a Landing Pad (T1) or Grounded Spaceport on ${body.name}.`,
      };
    }
    if (design) {
      const rawAccelG =
        design.kinematics?.rawInitialAccelG ??
        (design.totalThrustN && design.propulsion
          ? design.totalThrustN /
            (Math.max(1, design.propulsion.dryMassT + design.propulsion.fuelMassT) * 1_000) /
            9.80665
          : 0);
      const surfaceSafeAccelG = getDesignSurfaceSafeAccelG(design, rawAccelG);
      const twr = evaluateSurfaceTwrCapability(
        rawAccelG,
        design.canEnterAtmosphere,
        body.gravityG ?? 1.0,
        {
          hasOrbitalStation: hasOrbitalShipyard,
          surfaceSafeAccelG,
          hasOrbitalOnlyThruster: design.hasOrbitalOnlyThruster,
        }
      );
      if (!twr.canOperateOnSurface) {
        if (hasOrbitalShipyard) {
          return { allowed: true, reason: null };
        }
        return { allowed: false, reason: twr.surfaceBuildReason };
      }
    }
    if (!hasSpaceportOrPad) {
      return {
        allowed: false,
        reason: `Requires a Landing Pad (T1) or Grounded Spaceport on ${body.name}.`,
      };
    }
    return { allowed: true, reason: null };
  }

  if (def.buildLocation === 'orbital_shipyard') {
    if (!hasOrbitalShipyard) {
      return {
        allowed: false,
        reason: `Gravity-well limit: ${def.label} requires a zero-g Orbital Shipyard around ${body.name}.`,
      };
    }
    return { allowed: true, reason: null };
  }

  // ftl_drydock
  const hasDrydock = body.orbitalZone.slots.some(
    (s) => s.ownerFactionId === factionId && s.module === 'ftl_drydock'
  );
  if (!hasDrydock) {
    return {
      allowed: false,
      reason: `Requires an Orbital FTL Mega-Drydock around ${body.name}.`,
    };
  }
  return { allowed: true, reason: null };
}

export function canFleetMoveToBody(
  shipClass: ShipClassId,
  targetBody: WorldBody,
  mode: 'orbit' | 'atmosphere' = 'orbit',
  opts?: {
    rawAccelG?: number;
    surfaceSafeAccelG?: number;
    hasOrbitalOnlyThruster?: boolean;
    hasOrbitalStation?: boolean;
  }
): { allowed: boolean; reason: string | null } {
  const def = SHIP_CLASSES[shipClass];
  if (mode === 'atmosphere') {
    if (!def.canEnterAtmosphere) {
      const hint =
        opts?.hasOrbitalStation === true
          ? ' — Route via Orbital Station'
          : opts?.hasOrbitalStation === false
            ? ' — No Orbital Station — Ship Cannot Unload'
            : '';
      return {
        allowed: false,
        reason: def.isFtl
          ? `FTL-capable vessels are strictly deep-space-only and cannot enter planetary atmospheres.${hint}`
          : `${def.label} is a zero-g hull and cannot enter ${targetBody.name}'s atmosphere.${hint}`,
      };
    }
    if (opts?.rawAccelG !== undefined || opts?.surfaceSafeAccelG !== undefined) {
      const twr = evaluateSurfaceTwrCapability(
        opts.rawAccelG ?? opts.surfaceSafeAccelG ?? 0,
        def.canEnterAtmosphere,
        targetBody.gravityG ?? 1.0,
        {
          hasOrbitalStation: opts.hasOrbitalStation,
          surfaceSafeAccelG: opts.surfaceSafeAccelG,
          hasOrbitalOnlyThruster: opts.hasOrbitalOnlyThruster,
        }
      );
      if (!twr.canOperateOnSurface) {
        return { allowed: false, reason: twr.landingWarning };
      }
    }
  }
  if (def.isFtl && mode !== 'orbit') {
    return {
      allowed: false,
      reason: 'FTL vessels can only operate in deep-space orbital zones.',
    };
  }
  return { allowed: true, reason: null };
}
