import React from 'react';
import { Users } from 'lucide-react';
import { Popover, Badge } from '../index';
import type { PresenceEntry } from '../../../core/api/realtimeClient';
import { cx } from '../../../core/utils/cx';

export interface MultiplayerPresenceBadgeProps {
  galaxyId: string | null;
  presence: PresenceEntry[];
  connectionState?: string;
  className?: string;
}

/**
 * Compact multiplayer presence capsule for shared cloud galaxies.
 * Displays online explorer count and lists active views/coordinates on click.
 */
export const MultiplayerPresenceBadge: React.FC<MultiplayerPresenceBadgeProps> = React.memo(
  ({ galaxyId, presence, connectionState, className }) => {
    if (!galaxyId) return null;

    const onlineCount = presence.filter((p) => p.status !== 'offline').length;
    const isLive = connectionState === 'open';

    return (
      <Popover
        label="Lobby explorers"
        align="end"
        width={240}
        className={className}
        trigger={({ toggle, open, triggerProps }) => (
          <button
            type="button"
            onClick={toggle}
            className={cx(
              'zk-overlay-panel h-6 px-2 inline-flex items-center gap-1.5 text-[11px] font-mono text-ink-2 hover:text-ink cursor-pointer transition-colors',
              open && 'border-accent text-ink'
            )}
            title="Online explorers in this multiplayer galaxy"
            {...triggerProps}
          >
            <span
              aria-hidden
              className={cx(
                'size-1.5 rounded-full',
                isLive ? 'bg-ok animate-pulse' : 'bg-warn'
              )}
            />
            <Users className="size-3 text-ink-3" aria-hidden />
            <span className="zk-num text-ink">{Math.max(1, onlineCount)}</span>
            <span className="hidden sm:inline text-ink-3">online</span>
          </button>
        )}
      >
        {() => (
          <div className="p-2.5 flex flex-col gap-2">
            <div className="flex items-center justify-between border-b border-line pb-1.5">
              <span className="zk-label">Galaxy Lobby Presence</span>
              <Badge tone={isLive ? 'ok' : 'warn'} dot>
                {isLive ? 'Live' : connectionState ?? 'Sync'}
              </Badge>
            </div>
            {presence.length === 0 ? (
              <div className="text-[11px] text-ink-3 py-1">
                Connected — waiting for other explorers.
              </div>
            ) : (
              <ul className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                {presence.map((entry) => (
                  <li
                    key={entry.userId}
                    className="flex items-center justify-between gap-2 text-[11px] py-0.5"
                  >
                    <span className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={cx(
                          'size-1.5 rounded-full shrink-0',
                          entry.status === 'online' ? 'bg-ok' : 'bg-warn'
                        )}
                      />
                      <span className="truncate text-ink">
                        {entry.displayName || entry.userId.slice(0, 8)}
                      </span>
                    </span>
                    <span className="zk-num text-[10px] text-ink-3 shrink-0">
                      {entry.activeView ?? 'galaxy'}
                      {entry.activeCoord ? ` · ${entry.activeCoord}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Popover>
    );
  }
);

MultiplayerPresenceBadge.displayName = 'MultiplayerPresenceBadge';
