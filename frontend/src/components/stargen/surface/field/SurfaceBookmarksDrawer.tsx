import { useState } from 'react';
import { Building2, MapPin, Navigation, Trash2 } from 'lucide-react';
import type { SurfaceBookmarkRecord, SurfaceColonyRecord } from '../../../../core/api/surfaceApi';
import { Badge, Button, EmptyState, GlassDrawer } from '../../../ui';

export interface SurfaceBookmarksDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canPersist: boolean;
  planetTitle: string;
  selectedCoords: { lat: number; lon: number };
  bookmarks: SurfaceBookmarkRecord[];
  colonies: SurfaceColonyRecord[];
  isSavingBookmark: boolean;
  isSavingColony: boolean;
  onCreateBookmark: (label: string, notes?: string) => Promise<unknown>;
  onDeleteBookmark: (id: string) => Promise<unknown>;
  onCreateColony: (cityName: string, designation?: string) => Promise<unknown>;
  onJumpToCoords: (coords: { lat: number; lon: number }) => void;
  onRequireCloud?: () => void;
}

/** Left-side GlassDrawer for named Field Beacons and saved Colony Outposts. */
export function SurfaceBookmarksDrawer({
  open,
  onOpenChange,
  canPersist,
  planetTitle,
  selectedCoords,
  bookmarks,
  colonies,
  isSavingBookmark,
  isSavingColony,
  onCreateBookmark,
  onDeleteBookmark,
  onCreateColony,
  onJumpToCoords,
  onRequireCloud,
}: SurfaceBookmarksDrawerProps) {
  const [label, setLabel] = useState('');
  const [notes, setNotes] = useState('');
  const [cityName, setCityName] = useState('');

  const submitBeacon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPersist) return;
    await onCreateBookmark(label.trim() || `Beacon ${bookmarks.length + 1}`, notes);
    setLabel('');
    setNotes('');
  };

  const submitOutpost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canPersist) return;
    await onCreateColony(cityName.trim() || `${planetTitle} Outpost`);
    setCityName('');
  };

  return (
    <GlassDrawer
      side="left"
      width={340}
      eyebrow="Field Persistence"
      title="Beacons & Outposts"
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
            icon={<MapPin />}
            title="Local Sandbox Mode"
            description="Sign in and save this campaign to deploy persistent Field Beacons and Colony Outposts."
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
            <form onSubmit={(e) => void submitBeacon(e)} className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <h4 className="zk-label">Drop Field Beacon</h4>
                <span className="zk-num text-[10px] text-ink-3">
                  {selectedCoords.lat.toFixed(1)}°, {selectedCoords.lon.toFixed(1)}°
                </span>
              </div>
              <input
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Beacon name (e.g. Thermal Ridge)"
                className="h-7 rounded-sm border border-rim bg-fill-1 px-2 text-xs text-ink placeholder:text-ink-3 focus-visible:outline-none focus-visible:border-signal/60"
              />
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional field notes"
                className="h-7 rounded-sm border border-rim bg-fill-1 px-2 text-xs text-ink placeholder:text-ink-3 focus-visible:outline-none focus-visible:border-signal/60"
              />
              <Button type="submit" variant="primary" size="xs" icon={<MapPin />} loading={isSavingBookmark}>
                Deploy Beacon Here
              </Button>
            </form>

            <section className="flex flex-col gap-1.5 border-t border-line pt-3">
              <div className="flex items-center justify-between">
                <h4 className="zk-label">Saved Beacons</h4>
                <span className="zk-num text-[10px] text-ink-3">{bookmarks.length}</span>
              </div>
              {bookmarks.length === 0 ? (
                <p className="text-[11px] text-ink-3">No beacons deployed on this world yet.</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {bookmarks.map((bm) => (
                    <li
                      key={bm.id}
                      className="rounded-sm border border-line bg-fill-1 px-2.5 py-2 flex items-start gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium text-ink">{bm.label}</p>
                        <p className="zk-num text-[10px] text-ink-3">
                          {bm.lat.toFixed(1)}°, {bm.lon.toFixed(1)}°
                        </p>
                        {bm.notes && <p className="mt-0.5 line-clamp-2 text-[10.5px] text-ink-2">{bm.notes}</p>}
                      </div>
                      <Button
                        variant="ghost"
                        size="xs"
                        iconOnly
                        aria-label={`Jump to ${bm.label}`}
                        icon={<Navigation />}
                        onClick={() => onJumpToCoords({ lat: bm.lat, lon: bm.lon })}
                      />
                      <Button
                        variant="ghost"
                        size="xs"
                        iconOnly
                        aria-label={`Delete ${bm.label}`}
                        icon={<Trash2 />}
                        onClick={() => void onDeleteBookmark(bm.id)}
                      />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="flex flex-col gap-2 border-t border-line pt-3">
              <form onSubmit={(e) => void submitOutpost(e)} className="flex flex-col gap-2">
                <h4 className="zk-label">Save Colony Outpost</h4>
                <input
                  type="text"
                  value={cityName}
                  onChange={(e) => setCityName(e.target.value)}
                  placeholder={`${planetTitle} Outpost`}
                  className="h-7 rounded-sm border border-rim bg-fill-1 px-2 text-xs text-ink placeholder:text-ink-3 focus-visible:outline-none focus-visible:border-signal/60"
                />
                <Button type="submit" variant="secondary" size="xs" icon={<Building2 />} loading={isSavingColony}>
                  Record Outpost Site
                </Button>
              </form>
              {colonies.length > 0 && (
                <ul className="flex flex-col gap-1.5 pt-1">
                  {colonies.map((c) => {
                    const lat = typeof c.coords?.lat === 'number' ? c.coords.lat : null;
                    const lon = typeof c.coords?.lon === 'number' ? c.coords.lon : null;
                    return (
                      <li
                        key={c.id}
                        className="rounded-sm border border-line bg-fill-1 px-2.5 py-1.5 flex items-center gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium text-ink">{c.cityName}</p>
                          <Badge tone="accent" variant="outline" className="mt-0.5">
                            {c.designation}
                          </Badge>
                        </div>
                        {lat !== null && lon !== null && (
                          <Button
                            variant="ghost"
                            size="xs"
                            iconOnly
                            aria-label={`Jump to ${c.cityName}`}
                            icon={<Navigation />}
                            onClick={() => onJumpToCoords({ lat, lon })}
                          />
                        )}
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
