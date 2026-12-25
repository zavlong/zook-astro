import React from 'react';
import { Download, Info, Route } from 'lucide-react';
import type {
  SectorHexGridData,
  SectorHexSystem,
  SectorHyperlane,
} from '../../../core/data/sectorData';
import { Button } from '../../ui';

export interface InspectorSectorSummaryCardProps {
  selectedSystem: SectorHexSystem;
  gridData: SectorHexGridData;
  connectedLanes: SectorHyperlane[];
  empireCount: number;
  onSelectSystem: (sys: SectorHexSystem) => void;
  onOpenSectorExportModal: () => void;
}

export const InspectorSectorSummaryCard: React.FC<InspectorSectorSummaryCardProps> = ({
  selectedSystem,
  gridData,
  connectedLanes,
  empireCount,
  onSelectSystem,
  onOpenSectorExportModal,
}) => {
  return (
    <>
      {/* Hyperlane Connectivity Routes */}
      <section className="pt-3 border-t border-line flex flex-col gap-2 text-xs font-mono">
        <div className="zk-label flex items-center gap-1.5">
          <Route className="size-3 text-signal" aria-hidden />
          Hyperlanes ({connectedLanes.length})
        </div>

        {connectedLanes.length === 0 ? (
          <div className="text-[11px] text-ink-3 font-sans">
            No hyperlanes connected to this system.
          </div>
        ) : (
          <div className="space-y-1 max-h-32 overflow-y-auto pr-0.5">
            {connectedLanes.map((lane) => {
              const targetId =
                lane.sourceId === selectedSystem.id ? lane.targetId : lane.sourceId;
              const neighbor = gridData.systems.find((s) => s.id === targetId);
              if (!neighbor) return null;

              return (
                <button
                  key={lane.id}
                  type="button"
                  onClick={() => onSelectSystem(neighbor)}
                  className="w-full flex items-center justify-between p-1.5 rounded-xs bg-surface-2 hover:bg-surface-3 border border-line transition cursor-pointer text-left text-[11px]"
                  title={`Jump to ${neighbor.name}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="size-2 rounded-full shrink-0"
                      style={{ backgroundColor: neighbor.colorHex }}
                    />
                    <span className="text-ink font-medium truncate">{neighbor.name}</span>
                    <span className="text-[10px] text-ink-3 shrink-0">{neighbor.coord}</span>
                  </div>
                  <span className="zk-num text-signal shrink-0 ml-2">
                    {(lane.lengthLy / 3.26156).toFixed(1)} pc
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Sector Distribution Summary */}
      <section className="pt-3 border-t border-line flex flex-col gap-2 text-xs font-mono">
        <div className="zk-label">Sector Distribution</div>
        <div className="grid grid-cols-2 gap-1.5 text-[11px] zk-num">
          <div className="p-1.5 rounded-xs bg-surface-2 border border-line flex justify-between">
            <span className="text-ink-3">O/B</span>
            <span className="text-ink">{gridData.stats.obCount}</span>
          </div>
          <div className="p-1.5 rounded-xs bg-surface-2 border border-line flex justify-between">
            <span className="text-ink-3">A/F</span>
            <span className="text-ink">{gridData.stats.afCount}</span>
          </div>
          <div className="p-1.5 rounded-xs bg-surface-2 border border-line flex justify-between">
            <span className="text-ink-3">G Solar</span>
            <span className="text-ink">{gridData.stats.gCount}</span>
          </div>
          <div className="p-1.5 rounded-xs bg-surface-2 border border-line flex justify-between">
            <span className="text-ink-3">K/M</span>
            <span className="text-ink">{gridData.stats.kmCount}</span>
          </div>
          <div className="p-1.5 rounded-xs bg-surface-2 border border-line flex justify-between">
            <span className="text-ink-3">Remnants</span>
            <span className="text-ink">{gridData.stats.remnantCount}</span>
          </div>
          <div className="p-1.5 rounded-xs bg-surface-2 border border-line flex justify-between">
            <span className="text-ink-3">Multi-Star</span>
            <span className="text-ink">{gridData.stats.multipleSystemCount}</span>
          </div>
          <div className="p-1.5 rounded-xs bg-surface-2 border border-line flex justify-between">
            <span className="text-ink-3">Hyperlanes</span>
            <span className="text-ink">{gridData.stats.hyperlaneCount}</span>
          </div>
          <div className="p-1.5 rounded-xs bg-surface-2 border border-line flex justify-between">
            <span className="text-ink-3">Empires</span>
            <span className="text-ink">{empireCount}</span>
          </div>
        </div>

        <Button
          variant="secondary"
          size="sm"
          icon={<Download />}
          onClick={onOpenSectorExportModal}
          className="w-full"
        >
          Export / Import Sector
        </Button>

        <div className="flex items-center gap-1.5 text-[10px] text-ink-3 font-sans pt-1">
          <Info className="size-3.5 shrink-0" aria-hidden />
          <span>Double-click or press Page Down to open the Star System view.</span>
        </div>
      </section>
    </>
  );
};
