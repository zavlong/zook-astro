/**
 * Top bar summarizing colonized orbital stations inside SystemSchematicView.
 */

import React from 'react';
import { Crown, Orbit } from 'lucide-react';
import type { ColonyStatusReport } from '../../../core/data/empireData';
import type { SelectedMapEntity } from '../types';
import type { PlanetClaimInfo } from './schematicLayout';

export interface SchematicStationEntry {
  zoneIdx: number;
  bodyIdx: number;
  moonIdx?: number;
  hostLabel: string;
  claimInfo: PlanetClaimInfo;
  report: ColonyStatusReport;
}

export const SchematicStationsBar: React.FC<{
  stations: SchematicStationEntry[];
  selectedEntity: SelectedMapEntity | null;
  selectEntity: (entity: SelectedMapEntity | null) => void;
  changeMapMode: (mode: 'schematic' | 'orrery2d' | 'surface') => void;
  trackBody: (entity: SelectedMapEntity) => void;
}> = ({ stations, selectedEntity, selectEntity, changeMapMode, trackBody }) => {
  if (stations.length === 0) return null;

  return (
    <div className="px-3 py-2 bg-surface-1 border-b border-line flex flex-wrap items-center gap-2">
      <span className="zk-label text-signal shrink-0 flex items-center gap-1.5 mr-1">
        <Orbit className="size-3.5" />
        Stations &amp; Colonies ({stations.length})
      </span>
      {stations.map((st) => {
        const stEnt: SelectedMapEntity =
          st.moonIdx !== undefined
            ? { kind: 'station', zoneIdx: st.zoneIdx, bodyIdx: st.bodyIdx, moonIdx: st.moonIdx }
            : { kind: 'station', zoneIdx: st.zoneIdx, bodyIdx: st.bodyIdx };
        const isSel =
          selectedEntity?.kind === 'station' &&
          selectedEntity.zoneIdx === st.zoneIdx &&
          selectedEntity.bodyIdx === st.bodyIdx &&
          selectedEntity.moonIdx === st.moonIdx;
        const empColor = st.claimInfo.empire.color || '#e3a849';
        const isCap = st.claimInfo.designation === 'Capital';

        return (
          <button
            key={`sum-st-${st.zoneIdx}-${st.bodyIdx}-${st.moonIdx ?? 'p'}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (e.shiftKey) {
                changeMapMode('orrery2d');
                trackBody(stEnt);
              } else {
                selectEntity(stEnt);
              }
            }}
            className={`px-2.5 py-1 rounded-sm border text-left transition cursor-pointer flex items-center gap-2 ${
              isSel ? 'bg-surface-3 border-accent' : 'bg-surface-2 hover:bg-surface-3 border-line'
            }`}
          >
            {isCap ? (
              <Crown className="size-3.5 shrink-0" style={{ color: empColor }} />
            ) : (
              <Orbit className="size-3.5 shrink-0" style={{ color: empColor }} />
            )}
            <div className="leading-tight">
              <div className="text-[11px] font-semibold flex items-center gap-1.5 text-ink">
                <span>{st.report.stationName}</span>
                <span className="text-[10px] text-ink-3 font-normal">
                  ({st.claimInfo.designation})
                </span>
              </div>
              <div className="text-[10px] text-ink-2 zk-num">
                {st.report.population.totalFormatted} &middot; T{st.report.tech.tierRoman} &middot;{' '}
                {st.report.economy.gdpFormatted}
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
};
