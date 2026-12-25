/**
 * Auto-fading "Entering <System>" briefing card for SystemOrreryView.
 */

import React from 'react';
import { X } from 'lucide-react';
import { getProceduralStarSpriteDataUrl } from '../../../core/rendering/starPortraitRenderer';
import { isBlackHoleStar } from '../../../core/data/sectorHelpers';
import { BlackHoleIcon } from '../../ui/BlackHoleIcon';
import type { SystemBriefingStats } from './orrery2dTypes';

export const Orrery2DBriefingCard: React.FC<{
  stats: SystemBriefingStats;
  show: boolean;
  isFading: boolean;
  onDismiss: () => void;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
}> = ({ stats, show, isFading, onDismiss, onMouseEnter, onMouseLeave }) => {
  if (!show) return null;

  return (
    <div
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      className={`absolute top-[calc(var(--zk-hud-inset)+var(--zk-toolbar-h)+10px)] left-1/2 -translate-x-1/2 z-40 w-[92%] sm:w-[460px] max-h-[78vh] overflow-y-auto p-4 zk-overlay-panel zk-corner-ticks text-[12px] space-y-2 select-none pointer-events-auto transition-all duration-700 ease-out ${
        isFading ? 'opacity-0 -translate-y-3 pointer-events-none' : 'opacity-100 translate-y-0'
      }`}
    >
      <div className="flex items-center justify-between pb-2 border-b border-line gap-2">
        <div className="min-w-0">
          <span className="zk-label block">Entering System</span>
          <span className="text-[15px] font-semibold text-ink truncate block">{stats.sysName}</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono text-accent">{stats.archName}</span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss briefing"
            className="size-7 grid place-items-center rounded-sm text-ink-3 hover:text-ink hover:bg-surface-3 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      {stats.primaryStar && (
        <div className="flex items-center justify-between py-1 border-b border-line">
          <span className="text-ink-2">Primary Star</span>
          <span className="text-ink zk-num font-medium">
            {stats.primaryStar.spectralType} {stats.primaryStar.mass.toFixed(3)} M&#8857;
          </span>
        </div>
      )}

      {stats.companionStars.length > 0 && (
        <div className="flex items-start justify-between py-1 border-b border-line">
          <span className="text-ink-2">Companions</span>
          <div className="text-right text-ink space-y-1 zk-num">
            {stats.companionStars.map((cs) => {
              const isBH = isBlackHoleStar({ spectralType: cs.spectralType });
              return (
                <div key={cs.label} className="flex items-center justify-end gap-1.5">
                  {isBH ? (
                    <BlackHoleIcon isSupermassive={cs.mass > 999999} size={14} />
                  ) : (
                    <img
                      src={getProceduralStarSpriteDataUrl(cs, 40)}
                      alt=""
                      className="size-3.5 shrink-0"
                    />
                  )}
                  <span>
                    {cs.label}: {cs.spectralType} {cs.mass.toFixed(3)} M&#8857;
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between py-1 border-b border-line">
        <span className="text-ink-2">Luminosity</span>
        <span className="text-ink zk-num font-medium">{stats.totalLuminosity} L&#8857;</span>
      </div>

      {!stats.isMultiple && stats.primaryStar && (
        <>
          <div className="flex items-center justify-between py-1 border-b border-line">
            <span className="text-ink-2">Effective Temp</span>
            <span className="text-ink zk-num font-medium">
              {Math.round(stats.primaryStar.Teff)} K
            </span>
          </div>
          <div className="flex items-center justify-between py-1 border-b border-line">
            <span className="text-ink-2">Evolutionary State</span>
            <span className="text-signal font-medium">
              {stats.primaryStar.category || 'Main Sequence'}
            </span>
          </div>
        </>
      )}

      <div className="flex items-center justify-between py-1 border-b border-line">
        <span className="text-ink-2">Bodies</span>
        <span className="text-ink zk-num font-medium">
          {stats.planetCount} Planets &middot; {stats.beltCount} Belts
        </span>
      </div>

      <div className="flex items-center justify-between pt-1">
        <span className="text-ink-2">Biospheres</span>
        <span
          className={`zk-num font-medium ${
            stats.biosphereText !== '<none>' ? 'text-ok' : 'text-ink-3'
          }`}
        >
          {stats.biosphereText}
        </span>
      </div>
    </div>
  );
};
