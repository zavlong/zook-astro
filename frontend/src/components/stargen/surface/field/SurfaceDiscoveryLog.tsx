import { useState } from 'react';
import { Globe, Lock, Sprout } from 'lucide-react';
import type { SpecimenSpecies } from '../../../../core/data/botanicalSpecimenData';
import type { XenobiologyDiscoveryRecord } from '../../../../core/api/surfaceApi';
import type { FirstDiscoveryCredit } from '../../../../core/api/progressionApi';
import { FirstDiscovererBadge } from '../../../progression/RarityBadge';
import { Badge, Button, EmptyState, GlassDrawer } from '../../../ui';

export interface SurfaceDiscoveryLogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canPersist: boolean;
  currentUserId: string | null;
  discoveries: XenobiologyDiscoveryRecord[];
  candidateSpecies: SpecimenSpecies[];
  firstDiscoveryByScope: Map<string, FirstDiscoveryCredit>;
  isLoggingDiscovery: boolean;
  onLogSpecimen: (species: SpecimenSpecies, isPublic: boolean) => Promise<unknown>;
  onRequireCloud?: () => void;
}

/** Left-side GlassDrawer displaying saved xenobiology discoveries with public toggle and specimen logging. */
export function SurfaceDiscoveryLog({
  open,
  onOpenChange,
  canPersist,
  currentUserId,
  discoveries,
  candidateSpecies,
  firstDiscoveryByScope,
  isLoggingDiscovery,
  onLogSpecimen,
  onRequireCloud,
}: SurfaceDiscoveryLogProps) {
  const [sharePublic, setSharePublic] = useState(true);

  const loggedKeys = new Set(discoveries.map((d) => d.speciesKey));
  const unlogged = candidateSpecies.filter((s) => {
    const key = s.id || s.scientificName.toLowerCase().replace(/\s+/g, '-');
    return !loggedKeys.has(key);
  });

  return (
    <GlassDrawer
      side="left"
      width={340}
      eyebrow="Xenobiology Codex"
      title="Discovery Log"
      open={open}
      onOpenChange={onOpenChange}
      showHandle={false}
      offsetTop="calc(var(--zk-hud-inset) + 42px)"
      offsetBottom="calc(var(--zk-hud-inset) + 64px)"
    >
      <div className="flex flex-col gap-4">
        {!canPersist ? (
          <EmptyState
            size="inline"
            icon={<Sprout />}
            title="Local Sandbox Mode"
            description="Sign in and save this campaign to persist xenobiology discoveries and earn First-Discoverer credits."
            action={
              onRequireCloud && (
                <Button variant="primary" size="xs" onClick={onRequireCloud}>
                  Save to Cloud
                </Button>
              )
            }
          />
        ) : (
          <>
            <label className="flex items-center justify-between gap-2 rounded-sm border border-line bg-fill-1 px-2.5 py-2 text-xs text-ink-2 cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                {sharePublic ? <Globe className="size-3.5 text-signal" /> : <Lock className="size-3.5 text-ink-3" />}
                Publish logged specimens to Codex
              </span>
              <input
                type="checkbox"
                checked={sharePublic}
                onChange={(e) => setSharePublic(e.target.checked)}
                className="accent-accent"
              />
            </label>

            {unlogged.length > 0 && (
              <section className="flex flex-col gap-1.5">
                <h4 className="zk-label">Detected Specimens ({unlogged.length})</h4>
                <ul className="flex flex-col gap-1.5">
                  {unlogged.slice(0, 6).map((sp) => (
                    <li
                      key={sp.id || sp.scientificName}
                      className="rounded-sm border border-rim bg-fill-1 px-2.5 py-2 flex items-center gap-2"
                    >
                      <span
                        aria-hidden
                        className="size-2.5 rounded-full shrink-0 border border-line"
                        style={{ backgroundColor: sp.pigmentColorHex }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-ink">{sp.commonName}</p>
                        <p className="truncate italic text-[10.5px] text-ink-3">{sp.scientificName}</p>
                      </div>
                      <Button
                        variant="secondary"
                        size="xs"
                        loading={isLoggingDiscovery}
                        onClick={() => void onLogSpecimen(sp, sharePublic)}
                      >
                        Log Specimen
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="flex flex-col gap-1.5 border-t border-line pt-3">
              <div className="flex items-center justify-between">
                <h4 className="zk-label">Saved Discoveries</h4>
                <span className="zk-num text-[10px] text-ink-3">{discoveries.length}</span>
              </div>
              {discoveries.length === 0 ? (
                <p className="text-[11px] text-ink-3">No specimens logged on this planet yet.</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {discoveries.map((d) => {
                    const scope = d.kingdom === 'Fungi' ? 'fungi' : 'flora';
                    const fd = firstDiscoveryByScope.get(`${scope}:${d.speciesKey}`);
                    const isFirst = Boolean(fd && currentUserId && fd.userId === currentUserId);
                    return (
                      <li
                        key={d.id}
                        className="rounded-sm border border-line bg-fill-1 px-2.5 py-2 flex flex-col gap-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-medium text-ink">{d.commonName}</p>
                            <p className="truncate italic text-[10.5px] text-ink-3">{d.binomialName}</p>
                          </div>
                          <Badge tone="signal" variant="outline">
                            {d.kingdom}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isFirst && <FirstDiscovererBadge />}
                          <Badge tone={d.isPublic ? 'ok' : 'neutral'} variant="outline">
                            {d.isPublic ? 'Public' : 'Private'}
                          </Badge>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </GlassDrawer>
  );
}
