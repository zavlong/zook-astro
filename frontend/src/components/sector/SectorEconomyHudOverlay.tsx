import React from 'react';
import { CloudOff } from 'lucide-react';
import { EmpireTreasuryBar, StardateTurnControl } from '../economy';
import { shellCommands } from '../shell/shellEvents';
import { Button } from '../ui';
import { useSectorEconomyTurns } from './useSectorEconomyTurns';

export interface SectorEconomyHudOverlayProps {
  showUI?: boolean;
  paramsOpen?: boolean;
  inspectorOpen?: boolean;
  activeEmpireId?: string | null;
  activeEmpireName?: string | null;
  claimedCount?: number;
}

/**
 * DESIGN_SYSTEM §7 non-colliding bottom-center overlay positioned cleanly above
 * `SectorFilterOverlayBar` and inset horizontally clear of open side drawers.
 * - Authenticated cloud campaign: mounts authoritative `EmpireTreasuryBar` + `StardateTurnControl`.
 * - Local Sandbox / signed out: shows a compact disabled preview pill with zero 401 calls.
 */
export const SectorEconomyHudOverlay: React.FC<SectorEconomyHudOverlayProps> = React.memo(
  ({
    showUI = true,
    paramsOpen = false,
    inspectorOpen = false,
    activeEmpireId = null,
    activeEmpireName = null,
    claimedCount = 0,
  }) => {
    const econ = useSectorEconomyTurns({
      activeEmpireId,
      activeEmpireName,
      claimedCount,
    });

    if (!showUI) return null;

    const containerStyle: React.CSSProperties = {
      bottom: 'calc(var(--zk-hud-inset) + var(--zk-toolbar-h) + 8px)',
      left: paramsOpen
        ? 'calc(var(--zk-drawer-w) + 2 * var(--zk-hud-inset))'
        : 'var(--zk-hud-inset)',
      right: inspectorOpen
        ? 'calc(var(--zk-drawer-w) + 2 * var(--zk-hud-inset))'
        : 'var(--zk-hud-inset)',
    };

    if (!econ.isCloudActive) {
      return (
        <div
          className="pointer-events-none absolute z-20 flex justify-center transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
          style={containerStyle}
          data-testid="sector-economy-hud-sandbox"
        >
          <div className="pointer-events-auto zk-overlay-panel inline-flex items-center gap-2.5 rounded-md px-3 py-1 whitespace-nowrap">
            <div className="flex items-baseline gap-1.5">
              <span className="zk-label">Stardate</span>
              <span className="zk-num text-[14px] font-semibold leading-none text-ink-2">
                {econ.stardate}
              </span>
            </div>
            <span aria-hidden className="h-4 w-px bg-line" />
            <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-3">
              <CloudOff aria-hidden className="size-3.5 text-ink-3" />
              <span className="hidden sm:inline">Local Sandbox</span>
            </span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => shellCommands.openCampaignManager()}
            >
              Save to Cloud
            </Button>
          </div>
        </div>
      );
    }

    return (
      <div
        className="pointer-events-none absolute z-20 flex flex-wrap items-center justify-center gap-2 transition-[left,right] duration-[var(--zk-dur-3)] ease-[var(--zk-ease-out)]"
        style={containerStyle}
        data-testid="sector-economy-hud"
      >
        {econ.treasury && (
          <div className="pointer-events-auto max-w-full overflow-x-auto">
            <EmpireTreasuryBar
              treasury={econ.treasury}
              colonyCount={econ.colonyCount}
              stationCount={econ.stationCount}
              empireName={econ.empireName}
              techLevel={econ.techLevel}
              popoverPlacement="above"
            />
          </div>
        )}

        <div className="pointer-events-auto">
          <StardateTurnControl
            stardate={econ.stardate}
            mode={econ.isMultiplayer ? 'multiplayer' : 'solo'}
            onAdvance={econ.canAdvance ? () => econ.advanceYear() : undefined}
            isAdvancing={econ.isAdvancing}
            canAdvance={econ.canAdvance}
            isReady={econ.isReady}
            onToggleReady={econ.isMultiplayer ? econ.toggleReady : undefined}
            isTogglingReady={econ.isTogglingReady}
            readyCount={econ.readyCount}
            playerCount={econ.playerCount}
            turnMode={econ.turnMode}
            nextTickAt={econ.nextTickAt}
            history={econ.historyPoints}
            onOpenHistory={econ.refreshTurnHistory}
            popoverPlacement="above"
          />
        </div>
      </div>
    );
  }
);

SectorEconomyHudOverlay.displayName = 'SectorEconomyHudOverlay';
