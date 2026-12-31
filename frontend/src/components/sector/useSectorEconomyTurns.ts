import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { isApiError } from '../../core/api/client';
import {
  empiresApi,
  type DiplomacyTreatyRecord,
  type EconomyTurnTriggerKind,
  type EmpireEconomyResponse,
  type EmpireRecord,
  type TurnHistoryEntry,
  type UpdateDiplomacyIntelInput,
} from '../../core/api/empiresApi';
import { useSession } from '../../core/api/useSession';
import { CAMPAIGN_LIST_QUERY_KEY, useOptionalCampaign } from '../../core/campaign';
import { toast } from '../ui';
import type { ResourceKey, TreasurySnapshot, TurnHistoryPoint } from '../economy';

export const economyQueryKeys = {
  cloudEmpires: (galaxyId: string) => ['empires', 'cloud', galaxyId] as const,
  economy: (galaxyId: string, empireId: string) => ['empires', 'economy', galaxyId, empireId] as const,
  turnHistory: (galaxyId: string) => ['empires', 'turn-history', galaxyId] as const,
  diplomacy: (galaxyId: string) => ['empires', 'diplomacy', galaxyId] as const,
};

const RESOURCE_KEYS: ResourceKey[] = [
  'energy',
  'minerals',
  'food',
  'alloys',
  'consumerGoods',
  'research',
];

const STATION_ROLES = new Set([
  'mining_station',
  'research_station',
  'energy_station',
  'tourism_station',
  'trade_station',
]);

/** Maps authoritative backend `EmpireEconomyResponse` to the HUD `TreasurySnapshot`. */
export function toTreasurySnapshot(resp: EmpireEconomyResponse): TreasurySnapshot {
  const out = {} as TreasurySnapshot;
  for (const key of RESOURCE_KEYS) {
    out[key] = {
      stockpile: resp.treasury[key] ?? 0,
      production: resp.totalProduction[key] ?? 0,
      upkeep: resp.totalUpkeep[key] ?? 0,
      net: resp.totalNet[key] ?? 0,
    };
  }
  return out;
}

/** Projects backend `TurnHistoryEntry[]` into sparkline/list points for one empire (or top score). */
export function toTurnHistoryPoints(
  entries: TurnHistoryEntry[],
  empireId?: string | null
): TurnHistoryPoint[] {
  return entries.map((entry) => {
    const sorted = [...(entry.scores ?? [])].sort((a, b) => b.scoreTotal - a.scoreTotal);
    const idx = empireId ? sorted.findIndex((s) => s.empireId === empireId) : 0;
    const picked = idx >= 0 ? sorted[idx] : sorted[0];
    return {
      stardate: entry.stardate,
      score: Math.round(picked?.scoreTotal ?? 0),
      triggerKind: entry.triggerKind,
      rank: picked && idx >= 0 ? idx + 1 : undefined,
    };
  });
}

export interface UseSectorEconomyTurnsArgs {
  activeEmpireId?: string | null;
  activeEmpireName?: string | null;
  claimedCount?: number;
}

export interface SectorEconomyTurnsState {
  galaxyId: string | null;
  isCloudActive: boolean;
  isMultiplayer: boolean;
  stardate: number;
  turnMode: EconomyTurnTriggerKind;
  canAdvance: boolean;
  isReady: boolean;
  readyCount: number;
  playerCount: number;
  nextTickAt: number | null;
  treasury: TreasurySnapshot | null;
  colonyCount: number;
  stationCount: number;
  empireName?: string;
  techLevel?: number;
  historyPoints: TurnHistoryPoint[];
  cloudEmpires: EmpireRecord[];
  resolvedEmpireId: string | null;
  treaties: DiplomacyTreatyRecord[];
  isLoadingEconomy: boolean;
  isAdvancing: boolean;
  isTogglingReady: boolean;
  isUpdatingIntel: boolean;
  advanceYear: (triggerKind?: EconomyTurnTriggerKind) => void;
  toggleReady: (ready: boolean) => void;
  updateDiplomacyIntel: (input: UpdateDiplomacyIntelInput) => Promise<DiplomacyTreatyRecord | undefined>;
  refreshTurnHistory: () => void;
}

/**
 * Coordinates server-authoritative empire economy, stardate turn progression,
 * and bilateral diplomacy intel treaties for the Sector Hex view.
 * Safe no-op in Local Sandbox or unauthenticated mode (zero unhandled 401s).
 */
export function useSectorEconomyTurns({
  activeEmpireId = null,
  activeEmpireName = null,
  claimedCount = 0,
}: UseSectorEconomyTurnsArgs): SectorEconomyTurnsState {
  const qc = useQueryClient();
  const campaign = useOptionalCampaign();
  const { user, isAuthenticated } = useSession();

  const galaxyId = campaign?.galaxyId ?? null;
  const isCloudActive = Boolean(
    isAuthenticated && campaign && !campaign.isLocalSandbox && galaxyId
  );
  const isMultiplayer = Boolean(campaign?.activeGalaxy?.isMultiplayer);
  const turnMode: EconomyTurnTriggerKind = campaign?.turnConfig?.mode ?? 'manual';

  const [readyState, setReadyState] = useState<{
    isReady: boolean;
    readyCount: number;
    totalPlayers: number;
  }>({ isReady: false, readyCount: 0, totalPlayers: campaign?.activeGalaxy?.memberCount ?? 1 });

  const [stardateOverride, setStardateOverride] = useState<{ galaxyId: string; stardate: number } | null>(null);

  useEffect(() => {
    setStardateOverride(null);
    setReadyState({
      isReady: false,
      readyCount: 0,
      totalPlayers: campaign?.activeGalaxy?.memberCount ?? 1,
    });
  }, [galaxyId, campaign?.activeGalaxy?.memberCount]);

  const cloudEmpiresQuery = useQuery({
    queryKey: economyQueryKeys.cloudEmpires(galaxyId ?? '__none__'),
    queryFn: () => empiresApi.listEmpires(galaxyId!),
    enabled: isCloudActive,
    staleTime: 30_000,
  });

  const cloudEmpires = cloudEmpiresQuery.data ?? [];

  const resolvedEmpire = useMemo<EmpireRecord | null>(() => {
    if (!isCloudActive || cloudEmpires.length === 0) return null;
    if (activeEmpireId) {
      const exact = cloudEmpires.find((e) => e.id === activeEmpireId);
      if (exact) return exact;
    }
    if (activeEmpireName) {
      const byName = cloudEmpires.find(
        (e) => e.name.toLowerCase() === activeEmpireName.toLowerCase()
      );
      if (byName) return byName;
    }
    if (user?.id) {
      const owned = cloudEmpires.find((e) => e.ownerUserId === user.id);
      if (owned) return owned;
    }
    return cloudEmpires[0] ?? null;
  }, [isCloudActive, cloudEmpires, activeEmpireId, activeEmpireName, user?.id]);

  const resolvedEmpireId = resolvedEmpire?.id ?? null;

  const economyQuery = useQuery({
    queryKey: economyQueryKeys.economy(galaxyId ?? '__none__', resolvedEmpireId ?? '__none__'),
    queryFn: () => empiresApi.getEmpireEconomy(galaxyId!, resolvedEmpireId!),
    enabled: isCloudActive && Boolean(resolvedEmpireId),
    staleTime: 15_000,
  });

  const turnHistoryQuery = useQuery({
    queryKey: economyQueryKeys.turnHistory(galaxyId ?? '__none__'),
    queryFn: () => empiresApi.getTurnHistory(galaxyId!, 30),
    enabled: isCloudActive,
    staleTime: 20_000,
  });

  const diplomacyQuery = useQuery({
    queryKey: economyQueryKeys.diplomacy(galaxyId ?? '__none__'),
    queryFn: () => empiresApi.listDiplomacy(galaxyId!),
    enabled: isCloudActive,
    staleTime: 20_000,
  });

  const syncAfterTurnAdvance = useCallback(
    async (newStardate: number) => {
      if (!galaxyId) return;
      setStardateOverride({ galaxyId, stardate: newStardate });
      setReadyState((prev) => ({ ...prev, isReady: false, readyCount: 0 }));
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['empires', 'economy', galaxyId] }),
        qc.invalidateQueries({ queryKey: economyQueryKeys.turnHistory(galaxyId) }),
        qc.invalidateQueries({ queryKey: CAMPAIGN_LIST_QUERY_KEY }),
      ]);
      void campaign?.refreshSaves?.();
    },
    [galaxyId, qc, campaign]
  );

  // Invalidate economy whenever territory claim count changes inside a cloud galaxy.
  const prevClaimCountRef = useRef<{ galaxyId: string | null; count: number }>({
    galaxyId,
    count: claimedCount,
  });
  useEffect(() => {
    const prev = prevClaimCountRef.current;
    prevClaimCountRef.current = { galaxyId, count: claimedCount };
    if (!isCloudActive || !galaxyId || prev.galaxyId !== galaxyId || prev.count === claimedCount) {
      return;
    }
    void qc.invalidateQueries({ queryKey: ['empires', 'economy', galaxyId] });
  }, [isCloudActive, galaxyId, claimedCount, qc]);

  const advanceMutation = useMutation({
    mutationFn: (triggerKind?: EconomyTurnTriggerKind) =>
      empiresApi.advanceTurn(galaxyId!, triggerKind),
    onSuccess: (res) => {
      void syncAfterTurnAdvance(res.stardate);
      toast({
        tone: 'ok',
        title: `Stardate ${res.stardate}`,
        description: `${res.treasuries.length} empire${res.treasuries.length === 1 ? '' : 's'} accrued annual yields.`,
      });
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Unable to advance stardate',
        description: isApiError(err) ? err.message : undefined,
      });
    },
  });

  const readyMutation = useMutation({
    mutationFn: (ready: boolean) => empiresApi.setTurnReady(galaxyId!, ready),
    onSuccess: (res) => {
      setReadyState({
        isReady: res.ready,
        readyCount: res.readyCount,
        totalPlayers: res.totalPlayers,
      });
      if (res.autoAdvanced) {
        void syncAfterTurnAdvance(res.stardate);
        toast({
          tone: 'ok',
          title: `All ready — Stardate ${res.stardate}`,
          description: 'Turn advanced automatically.',
        });
      }
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Failed to update turn readiness',
        description: isApiError(err) ? err.message : undefined,
      });
    },
  });

  const intelMutation = useMutation({
    mutationFn: (input: UpdateDiplomacyIntelInput) =>
      empiresApi.updateDiplomacyIntel(galaxyId!, input),
    onSuccess: () => {
      if (galaxyId) {
        void qc.invalidateQueries({ queryKey: economyQueryKeys.diplomacy(galaxyId) });
      }
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Intel treaty update failed',
        description: isApiError(err) ? err.message : undefined,
      });
    },
  });

  const stardate =
    (stardateOverride && stardateOverride.galaxyId === galaxyId ? stardateOverride.stardate : null) ??
    economyQuery.data?.stardate ??
    turnHistoryQuery.data?.currentStardate ??
    campaign?.stardate ??
    2200;

  const isHost = Boolean(user?.id && campaign?.activeGalaxy?.ownerUserId === user.id);
  const canAdvance = isCloudActive && (!isMultiplayer || (isHost && turnMode === 'manual'));

  const { colonyCount, stationCount } = useMemo(() => {
    const colonies = economyQuery.data?.colonies ?? [];
    let stations = 0;
    for (const c of colonies) {
      if (STATION_ROLES.has(c.role)) stations++;
    }
    return { colonyCount: colonies.length - stations, stationCount: stations };
  }, [economyQuery.data]);

  const nextTickAt = useMemo<number | null>(() => {
    if (!isMultiplayer || turnMode !== 'scheduled') return null;
    const interval = campaign?.turnConfig?.intervalSeconds ?? 0;
    if (interval <= 0) return null;
    const latest = turnHistoryQuery.data?.history?.slice(-1)[0]?.createdAt ?? campaign?.activeGalaxy?.updatedAt;
    if (!latest) return null;
    const baseMs = Date.parse(latest);
    return Number.isNaN(baseMs) ? null : baseMs + interval * 1000;
  }, [isMultiplayer, turnMode, campaign?.turnConfig?.intervalSeconds, campaign?.activeGalaxy?.updatedAt, turnHistoryQuery.data]);

  const treasury = useMemo(
    () => (economyQuery.data ? toTreasurySnapshot(economyQuery.data) : null),
    [economyQuery.data]
  );

  const historyPoints = useMemo(
    () => toTurnHistoryPoints(turnHistoryQuery.data?.history ?? [], resolvedEmpireId),
    [turnHistoryQuery.data, resolvedEmpireId]
  );

  const advanceYear = useCallback(
    (triggerKind?: EconomyTurnTriggerKind) => {
      if (!isCloudActive || !galaxyId) return;
      advanceMutation.mutate(triggerKind);
    },
    [isCloudActive, galaxyId, advanceMutation]
  );

  const toggleReady = useCallback(
    (ready: boolean) => {
      if (!isCloudActive || !galaxyId) return;
      readyMutation.mutate(ready);
    },
    [isCloudActive, galaxyId, readyMutation]
  );

  const updateDiplomacyIntel = useCallback(
    async (input: UpdateDiplomacyIntelInput) => {
      if (!isCloudActive || !galaxyId) return undefined;
      return intelMutation.mutateAsync(input);
    },
    [isCloudActive, galaxyId, intelMutation]
  );

  const refreshTurnHistory = useCallback(() => {
    if (!isCloudActive || !galaxyId) return;
    void qc.invalidateQueries({ queryKey: economyQueryKeys.turnHistory(galaxyId) });
  }, [isCloudActive, galaxyId, qc]);

  return {
    galaxyId,
    isCloudActive,
    isMultiplayer,
    stardate,
    turnMode,
    canAdvance,
    isReady: readyState.isReady,
    readyCount: readyState.readyCount,
    playerCount: Math.max(readyState.totalPlayers, campaign?.activeGalaxy?.memberCount ?? 1),
    nextTickAt,
    treasury,
    colonyCount,
    stationCount,
    empireName: resolvedEmpire?.name ?? activeEmpireName ?? undefined,
    techLevel: economyQuery.data?.treasury?.techLevel,
    historyPoints,
    cloudEmpires,
    resolvedEmpireId,
    treaties: diplomacyQuery.data ?? [],
    isLoadingEconomy: economyQuery.isLoading,
    isAdvancing: advanceMutation.isPending,
    isTogglingReady: readyMutation.isPending,
    isUpdatingIntel: intelMutation.isPending,
    advanceYear,
    toggleReady,
    updateDiplomacyIntel,
    refreshTurnHistory,
  };
}
