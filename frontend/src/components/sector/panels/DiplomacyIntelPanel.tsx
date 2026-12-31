import React, { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, Map as MapIcon, Radar, ShieldCheck, Swords } from 'lucide-react';
import {
  empiresApi,
  type DiplomacyStatus,
  type DiplomacyTreatyRecord,
  type UpdateDiplomacyIntelInput,
} from '../../../core/api/empiresApi';
import { isApiError } from '../../../core/api/client';
import { cx } from '../../../core/utils/cx';
import { Badge, Button, toast } from '../../ui';
import { economyQueryKeys } from '../useSectorEconomyTurns';

export interface IntelRivalRef {
  id: string;
  name: string;
  color?: string;
}

export interface IntelToggleState {
  status: DiplomacyStatus;
  isFederation: boolean;
  isWar: boolean;
  isPending: boolean;
  shareStarCharts: boolean;
  shareSensors: boolean;
  sensorsLockedOn: boolean;
  chartsDisabled: boolean;
  sensorsDisabled: boolean;
}

/** Finds the bilateral treaty between two empire IDs regardless of canonical ordering. */
export function findBilateralTreaty(
  treaties: DiplomacyTreatyRecord[],
  empireAId: string,
  empireBId: string
): DiplomacyTreatyRecord | undefined {
  return treaties.find(
    (t) =>
      (t.empireAId === empireAId && t.empireBId === empireBId) ||
      (t.empireAId === empireBId && t.empireBId === empireAId)
  );
}

/** Derives UI lock states for Star Charts & Active Sensors treaties. */
export function deriveIntelToggleState(
  treaty?: DiplomacyTreatyRecord
): IntelToggleState {
  const status: DiplomacyStatus = treaty?.status ?? 'neutral';
  const isFederation = status === 'federation' && (treaty?.proposalStatus ?? 'active') === 'active';
  const isWar = status === 'war';
  const isPending = treaty?.proposalStatus === 'pending';
  const shareStarCharts = isWar ? false : Boolean(treaty?.shareStarCharts);
  const shareSensors = isWar ? false : isFederation || Boolean(treaty?.shareSensors);

  return {
    status,
    isFederation,
    isWar,
    isPending,
    shareStarCharts,
    shareSensors,
    sensorsLockedOn: isFederation,
    chartsDisabled: isWar,
    sensorsDisabled: isWar || isFederation,
  };
}

export interface DiplomacyIntelPanelProps {
  galaxyId: string | null;
  activeEmpireId: string;
  rivalEmpire?: IntelRivalRef;
  rivalEmpires?: IntelRivalRef[];
  treaties?: DiplomacyTreatyRecord[];
  isLocalSandbox?: boolean;
  onToggleIntel?: (input: UpdateDiplomacyIntelInput) => void | Promise<unknown>;
  isUpdating?: boolean;
  className?: string;
}

const STATUS_BADGE: Record<DiplomacyStatus, { label: string; tone: 'neutral' | 'signal' | 'ok' | 'danger' | 'warn' }> = {
  neutral: { label: 'Neutral', tone: 'neutral' },
  nap: { label: 'NAP', tone: 'ok' },
  defensive_pact: { label: 'Defense Pact', tone: 'ok' },
  federation: { label: 'Federation', tone: 'signal' },
  rival: { label: 'Rival', tone: 'warn' },
  war: { label: 'War', tone: 'danger' },
};

/**
 * Bilateral Star Charts & Active Sensors intel treaty toggles per rival empire.
 * Automatically displays Federation Live Sensors lock-on and War-Lock states.
 */
export const DiplomacyIntelPanel: React.FC<DiplomacyIntelPanelProps> = React.memo(
  ({
    galaxyId,
    activeEmpireId,
    rivalEmpire,
    rivalEmpires,
    treaties: treatiesProp,
    isLocalSandbox = false,
    onToggleIntel,
    isUpdating = false,
    className,
  }) => {
    const qc = useQueryClient();
    const canQueryCloud = Boolean(galaxyId && !isLocalSandbox);

    const treatiesQuery = useQuery({
      queryKey: economyQueryKeys.diplomacy(galaxyId ?? '__none__'),
      queryFn: () => empiresApi.listDiplomacy(galaxyId!),
      enabled: canQueryCloud && treatiesProp === undefined,
      staleTime: 20_000,
    });

    const rivalsQuery = useQuery({
      queryKey: economyQueryKeys.cloudEmpires(galaxyId ?? '__none__'),
      queryFn: () => empiresApi.listEmpires(galaxyId!),
      enabled: canQueryCloud && !rivalEmpire && rivalEmpires === undefined,
      staleTime: 30_000,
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
          title: 'Failed to update intel treaty',
          description: isApiError(err) ? err.message : undefined,
        });
      },
    });

    const treaties = treatiesProp ?? treatiesQuery.data ?? [];

    const rivals = useMemo<IntelRivalRef[]>(() => {
      if (rivalEmpire) {
        return rivalEmpire.id === activeEmpireId ? [] : [rivalEmpire];
      }
      if (rivalEmpires) {
        return rivalEmpires.filter((r) => r.id !== activeEmpireId);
      }
      return (rivalsQuery.data ?? [])
        .filter((e) => e.id !== activeEmpireId)
        .map((e) => ({ id: e.id, name: e.name, color: e.colorHex }));
    }, [rivalEmpire, rivalEmpires, rivalsQuery.data, activeEmpireId]);

    const busy = isUpdating || intelMutation.isPending;

    const handleToggle = (toEmpireId: string, patch: Pick<UpdateDiplomacyIntelInput, 'shareStarCharts' | 'shareSensors'>) => {
      const payload: UpdateDiplomacyIntelInput = {
        fromEmpireId: activeEmpireId,
        toEmpireId,
        ...patch,
      };
      if (onToggleIntel) {
        void onToggleIntel(payload);
        return;
      }
      if (!canQueryCloud || !galaxyId) return;
      intelMutation.mutate(payload);
    };

    if (!canQueryCloud && treatiesProp === undefined) {
      return null;
    }

    if (rivals.length === 0) {
      return null;
    }

    return (
      <div
        className={cx('p-2 rounded-sm bg-surface-2 border border-line space-y-2', className)}
        data-testid="diplomacy-intel-panel"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="zk-label flex items-center gap-1.5">
            <Radar className="size-3 text-signal" aria-hidden />
            Diplomacy Intel
          </span>
          {rivals.length > 1 && (
            <span className="zk-num text-[10px] text-ink-3">{rivals.length} rivals</span>
          )}
        </div>

        <div className="space-y-2">
          {rivals.map((rival) => {
            const treaty = findBilateralTreaty(treaties, activeEmpireId, rival.id);
            const state = deriveIntelToggleState(treaty);
            const badgeMeta = STATUS_BADGE[state.status];

            return (
              <div
                key={rival.id}
                className="p-2 rounded-sm bg-surface-1/70 border border-line/80 space-y-1.5"
                data-testid={`diplomacy-intel-rival-${rival.id}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {rival.color && (
                      <span
                        className="size-2 rounded-full shrink-0"
                        style={{ backgroundColor: rival.color }}
                      />
                    )}
                    <span className="text-[11px] font-sans font-medium text-ink truncate">
                      {rival.name}
                    </span>
                  </div>
                  <Badge tone={badgeMeta.tone} variant="soft" className="shrink-0">
                    {badgeMeta.label}
                  </Badge>
                </div>

                {state.isFederation && (
                  <div className="flex items-center gap-1.5 text-[10px] text-signal font-sans">
                    <ShieldCheck className="size-3.5 shrink-0" aria-hidden />
                    <span>Federation Live Sensors active</span>
                  </div>
                )}

                {state.isWar && (
                  <div className="flex items-center gap-1.5 text-[10px] text-danger font-sans">
                    <Swords className="size-3.5 shrink-0" aria-hidden />
                    <span>War Lock — intel sharing suspended</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <Button
                    variant={state.shareStarCharts ? 'accent' : 'ghost'}
                    size="xs"
                    disabled={state.chartsDisabled || busy}
                    aria-pressed={state.shareStarCharts}
                    icon={state.isWar ? <Lock /> : <MapIcon />}
                    title={
                      state.isWar
                        ? 'Cannot share star charts while at war'
                        : 'Toggle bilateral Star Charts sharing'
                    }
                    onClick={() =>
                      handleToggle(rival.id, { shareStarCharts: !state.shareStarCharts })
                    }
                    className="w-full justify-center"
                  >
                    Star Charts
                  </Button>

                  <Button
                    variant={state.shareSensors ? 'secondary' : 'ghost'}
                    size="xs"
                    disabled={state.sensorsDisabled || busy}
                    aria-pressed={state.shareSensors}
                    icon={state.isWar || state.sensorsLockedOn ? <Lock /> : <Radar />}
                    title={
                      state.isWar
                        ? 'Cannot share active sensors while at war'
                        : state.sensorsLockedOn
                          ? 'Active sensors are automatically shared in a Federation'
                          : 'Toggle bilateral Active Sensors sharing'
                    }
                    onClick={() =>
                      handleToggle(rival.id, { shareSensors: !state.shareSensors })
                    }
                    className="w-full justify-center"
                  >
                    {state.sensorsLockedOn ? 'Live Sensors' : 'Active Sensors'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }
);

DiplomacyIntelPanel.displayName = 'DiplomacyIntelPanel';
