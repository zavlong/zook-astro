import type {
  CodexEntry,
  ExplorerAchievement,
  ExplorerProfile,
  LeaderboardEntry,
} from '../../core/api/progressionApi';
import type {
  AchievementSummary,
  CodexEntrySummary,
  ExplorerProfileSummary,
  LeaderboardRow,
  PlanetEnvSummary,
} from '../progression';

const ACHIEVEMENT_CATALOG: Array<{ key: string; title: string; description: string; target?: number }> = [
  { key: 'first_scan', title: 'First Telemetry', description: 'Complete your first astronomical or surface scan.', target: 1 },
  { key: 'first_discoverer', title: 'Trailblazer', description: 'Be the first explorer to chart an undiscovered body or species in a galaxy.', target: 1 },
  { key: 'pioneer_5', title: 'Frontier Pioneer', description: 'Claim five First-Discoverer credits across the universe.', target: 5 },
  { key: 'xenobotanist', title: 'Xenobotanist', description: 'Catalogue an alien flora or fungi specimen into the Global Codex.', target: 1 },
  { key: 'geologist', title: 'Planetary Geologist', description: 'Prospect a surface geological feature to boost colony output.', target: 1 },
  { key: 'biochemist', title: 'Astro-Biochemist', description: 'Synthesize and codex a custom molecule or cell design in Cell Designer.', target: 1 },
  { key: 'cartographer_10', title: 'Star Cartographer', description: 'Survey 10 star systems and planets.', target: 10 },
  { key: 'cartographer_25', title: 'Master Cartographer', description: 'Survey 25 star systems and planets.', target: 25 },
  { key: 'exotic_hunter', title: 'Exotic Hunter', description: 'Discover an exotic or legendary phenomenon.' },
];

export const EMPTY_PROFILE_SUMMARY: ExplorerProfileSummary = {
  explorerRank: 1,
  rankTitle: 'Cadet',
  xpTotal: 0,
  currentRankFloorXp: 0,
  nextRankXp: 150,
  stats: {
    systemsScanned: 0,
    planetsSurveyed: 0,
    speciesCatalogued: 0,
    firstDiscoveries: 0,
    cellDesignsCodexed: 0,
  },
};

export function mapProfileToSummary(
  profile: ExplorerProfile | undefined,
  displayName?: string,
  avatarUrl?: string
): ExplorerProfileSummary {
  if (!profile) {
    return { ...EMPTY_PROFILE_SUMMARY, displayName, avatarUrl };
  }
  return {
    displayName,
    avatarUrl,
    explorerRank: profile.explorerRank,
    rankTitle: profile.rankTitle,
    xpTotal: profile.xpTotal,
    currentRankFloorXp: profile.currentRankFloorXp,
    nextRankXp: profile.nextRankXp > profile.currentRankFloorXp ? profile.nextRankXp : null,
    stats: {
      systemsScanned: profile.stats?.systemsScanned ?? 0,
      planetsSurveyed: profile.stats?.planetsSurveyed ?? 0,
      speciesCatalogued: profile.stats?.speciesCatalogued ?? 0,
      firstDiscoveries: profile.stats?.firstDiscoveries ?? 0,
      cellDesignsCodexed: profile.stats?.cellDesignsCodexed ?? 0,
    },
  };
}

function progressForAchievement(
  key: string,
  profile: ExplorerProfile | undefined
): { current: number; target: number } | undefined {
  if (!profile) return undefined;
  const s = profile.stats;
  switch (key) {
    case 'pioneer_5':
      return { current: s.firstDiscoveries, target: 5 };
    case 'cartographer_10':
      return { current: s.systemsScanned + s.planetsSurveyed, target: 10 };
    case 'cartographer_25':
      return { current: s.systemsScanned + s.planetsSurveyed, target: 25 };
    default:
      return undefined;
  }
}

export function mapAchievementsToSummaries(
  unlocked: ExplorerAchievement[] | undefined,
  profile: ExplorerProfile | undefined
): AchievementSummary[] {
  const byKey = new Map<string, ExplorerAchievement>();
  for (const a of unlocked ?? []) byKey.set(a.achievementKey, a);

  const items: AchievementSummary[] = ACHIEVEMENT_CATALOG.map((spec) => {
    const hit = byKey.get(spec.key);
    byKey.delete(spec.key);
    return {
      key: spec.key,
      title: hit?.title || spec.title,
      description: hit?.description || spec.description,
      unlockedAt: hit?.unlockedAt ?? null,
      progress: hit ? undefined : progressForAchievement(spec.key, profile),
    };
  });

  for (const extra of byKey.values()) {
    items.push({
      key: extra.achievementKey,
      title: extra.title || extra.achievementKey,
      description: extra.description || 'Unlocked explorer achievement.',
      unlockedAt: extra.unlockedAt,
    });
  }

  return items;
}

function extractPlanetEnv(entry: CodexEntry): PlanetEnvSummary | undefined {
  if (entry.entryType !== 'planet') return undefined;
  const s = entry.summary ?? {};
  const solvent = typeof s.solvent === 'string' && s.solvent ? s.solvent : 'water';
  const temp = Number(s.surfaceTempK ?? s.surfaceTemp ?? s.tempK);
  const pressure = Number(s.pressureAtm ?? s.pressureBar ?? 1);
  const gravity = Number(s.gravityG ?? 1);
  const radiation = Number(s.radiationFlux ?? 1);
  return {
    solvent,
    surfaceTempK: Number.isFinite(temp) ? temp : 288,
    pressureAtm: Number.isFinite(pressure) ? pressure : 1,
    gravityG: Number.isFinite(gravity) ? gravity : 1,
    radiationFlux: Number.isFinite(radiation) ? radiation : 1,
  };
}

export function mapCodexEntryToSummary(entry: CodexEntry): CodexEntrySummary {
  return {
    id: entry.id,
    entryType: entry.entryType,
    title: entry.title,
    subtitle: entry.subtitle,
    rarity: entry.rarity,
    isFirstDiscoverer: entry.isFirstDiscoverer,
    discoveredAt: entry.discoveredAt,
    originGalaxyName: entry.originGalaxyId ? `Galaxy ${entry.originGalaxyId.slice(0, 6)}` : undefined,
    planetEnv: extractPlanetEnv(entry),
  };
}

export function mapLeaderboardToRows(
  entries: LeaderboardEntry[] | undefined,
  currentUserId?: string | null
): LeaderboardRow[] {
  return (entries ?? []).map((e, i) => ({
    rank: i + 1,
    displayName: e.displayName || 'Explorer',
    rankTitle: e.rankTitle || 'Cadet',
    xpTotal: e.xpTotal ?? 0,
    firstDiscoveries: e.firstDiscoveries ?? 0,
    isSelf: Boolean(currentUserId && e.userId === currentUserId),
  }));
}
