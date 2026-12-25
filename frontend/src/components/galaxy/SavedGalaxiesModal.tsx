import React, { useState, useEffect, useRef } from 'react';
import {
  Save,
  Download,
  Upload,
  Trash2,
  Check,
  Copy,
  Clock,
  Search,
} from 'lucide-react';
import { GalaxyConfig } from '../../core/data/galaxyData';
import { SavedGalaxy, universeCache } from '../../core/storage/universeCache';
import { Badge, Button, Dialog, EmptyState, TextField } from '../ui';

interface SavedGalaxiesModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentConfig: GalaxyConfig;
  currentStats?: {
    activeSectors?: number;
    totalEstimatedStars?: number;
    avgDensity?: number;
    avgAge?: number;
    nebulaCount?: number;
  };
  onLoadGalaxy: (saved: SavedGalaxy) => void;
}

export const SavedGalaxiesModal: React.FC<SavedGalaxiesModalProps> = ({
  isOpen,
  onClose,
  currentConfig,
  currentStats,
  onLoadGalaxy,
}) => {
  const [savedList, setSavedList] = useState<SavedGalaxy[]>([]);
  const [draftName, setDraftName] = useState<string>(currentConfig.name || 'My Galaxy');
  const [draftNotes, setDraftNotes] = useState<string>('');
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setSavedList(universeCache.getSavedGalaxies());
      setDraftName(currentConfig.name || `Galaxy Seed #${currentConfig.seed}`);
      setDraftNotes('');
      setSaveSuccess(false);
      void universeCache.syncGalaxiesFromCloud().then((list) => {
        setSavedList(list);
      });
    }
  }, [isOpen, currentConfig]);

  const handleSaveCurrent = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = draftName.trim() || `Galaxy Seed #${currentConfig.seed}`;
    await universeCache.saveCurrentUniverseToCloud(
      currentConfig,
      finalName,
      draftNotes.trim() || undefined,
      currentStats
    );
    setSavedList(universeCache.getSavedGalaxies());
    setSaveSuccess(true);
    setTimeout(() => setSaveSuccess(false), 2400);
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (window.confirm('Delete this saved galaxy from your catalog?')) {
      await universeCache.deleteGalaxyFromCloud(id);
      setSavedList(universeCache.getSavedGalaxies());
    }
  };

  const handleExport = (saved: SavedGalaxy, e: React.MouseEvent) => {
    e.stopPropagation();
    universeCache.exportGalaxyJson(saved);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (content) {
        const parsed = universeCache.parseGalaxyJson(content);
        if (parsed) {
          universeCache.saveGalaxy(parsed);
          universeCache.loadGalaxy(parsed);
          setSavedList(universeCache.getSavedGalaxies());
          onLoadGalaxy(parsed);
        } else {
          alert('Could not parse galaxy JSON file.');
        }
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleCopySeed = (seed: number, id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(seed.toString());
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const filteredGalaxies = savedList.filter((g) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      g.name.toLowerCase().includes(q) ||
      g.seed.toString().includes(q) ||
      g.config.morphology.toLowerCase().includes(q) ||
      (g.notes && g.notes.toLowerCase().includes(q))
    );
  });

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      width={680}
      title="Galaxy Catalog"
      description="Save, load, and export seeded galactic architectures and cached sectors."
      footer={
        <Button variant="secondary" size="md" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-5 text-xs">
        {/* Save Active Galaxy */}
        <section className="p-3.5 rounded-md bg-surface-2 border border-line space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="zk-label">Save Active Galaxy</span>
            <div className="flex items-center gap-1.5">
              <Badge tone="signal">
                Seed #{currentConfig.seed} · {currentConfig.morphology}
              </Badge>
              <Badge tone="ok" variant="soft">
                {universeCache.getLoadedSectorCount()} sec · {universeCache.getLoadedSystemCount()} sys
              </Badge>
            </div>
          </div>

          <form onSubmit={handleSaveCurrent} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <TextField
                label="Galaxy Name"
                size="sm"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Enter galaxy name…"
              />
              <TextField
                label="Notes (Optional)"
                size="sm"
                value={draftNotes}
                onChange={(e) => setDraftNotes(e.target.value)}
                placeholder="e.g. Spiral arms with dense core"
              />
            </div>

            <div className="flex items-center justify-between">
              <div>
                {saveSuccess && (
                  <Badge tone="ok" variant="soft">
                    <Check className="size-3" /> Saved to catalog
                  </Badge>
                )}
              </div>
              <Button type="submit" variant="primary" size="sm" icon={<Save />}>
                Save Galaxy
              </Button>
            </div>
          </form>
        </section>

        {/* Saved Galaxies List */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="zk-label">Saved Galaxies ({savedList.length})</span>
            <div>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileChange}
                accept=".json,application/json"
                className="hidden"
              />
              <Button
                variant="secondary"
                size="xs"
                icon={<Upload />}
                onClick={() => fileInputRef.current?.click()}
              >
                Import JSON
              </Button>
            </div>
          </div>

          {savedList.length > 3 && (
            <div className="relative">
              <Search className="size-3.5 text-ink-3 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Filter by name, seed, or morphology…"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-8 w-full pl-8 pr-3 bg-surface-2 border border-line-strong rounded-sm text-ink text-xs focus:outline-none focus:border-accent"
              />
            </div>
          )}

          {filteredGalaxies.length === 0 ? (
            <EmptyState
              size="inline"
              title={savedList.length === 0 ? 'No saved galaxies yet' : 'No matching galaxies'}
              description={
                savedList.length === 0
                  ? 'Use the form above to save your active galaxy configuration.'
                  : 'Try adjusting your search query.'
              }
            />
          ) : (
            <div className="divide-y divide-line border border-line rounded-md max-h-72 overflow-y-auto">
              {filteredGalaxies.map((item) => (
                <div
                  key={item.id}
                  onClick={() => {
                    universeCache.loadGalaxy(item);
                    onLoadGalaxy(item);
                  }}
                  className="p-3 bg-surface-1 hover:bg-surface-3 transition cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-ink text-[13px] truncate">
                        {item.name}
                      </span>
                      <Badge tone="neutral" className="gap-1">
                        <span>#{item.seed}</span>
                        <button
                          type="button"
                          onClick={(e) => handleCopySeed(item.seed, item.id, e)}
                          className="hover:text-ink cursor-pointer"
                          title="Copy Seed"
                        >
                          {copiedId === item.id ? (
                            <Check className="size-2.5 text-ok" />
                          ) : (
                            <Copy className="size-2.5" />
                          )}
                        </button>
                      </Badge>
                      {(item.cachedSectorCount ?? 0) > 0 && (
                        <Badge tone="ok" variant="soft">
                          {item.cachedSectorCount} sec
                        </Badge>
                      )}
                      {(item.cachedSystemCount ?? 0) > 0 && (
                        <Badge tone="signal" variant="soft">
                          {item.cachedSystemCount} sys
                        </Badge>
                      )}
                    </div>

                    <div className="text-[11px] font-mono text-ink-2 flex items-center gap-2 flex-wrap mt-1 zk-num">
                      <span className="capitalize">{item.config.morphology}</span>
                      <span className="text-ink-3">·</span>
                      <span>{item.config.radiusKpc} kpc</span>
                      <span className="text-ink-3">·</span>
                      <span>{item.config.armCount} arms</span>
                      {item.stats && (
                        <>
                          <span className="text-ink-3">·</span>
                          <span>~{Math.round((item.stats.totalEstimatedStars || 0) / 1000)}k ★</span>
                        </>
                      )}
                      <span className="text-ink-3 flex items-center gap-1">
                        <Clock className="size-3" />
                        {new Date(item.savedAt).toLocaleDateString()}
                      </span>
                    </div>

                    {item.notes && (
                      <p className="text-[11px] text-ink-3 italic mt-1 line-clamp-1">
                        “{item.notes}”
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button
                      variant="ghost"
                      size="xs"
                      iconOnly
                      icon={<Download />}
                      onClick={(e) => handleExport(item, e)}
                      aria-label="Export JSON"
                      title="Export JSON"
                    />
                    <Button
                      variant="ghost"
                      size="xs"
                      iconOnly
                      icon={<Trash2 />}
                      onClick={(e) => handleDelete(item.id, e)}
                      aria-label="Delete galaxy"
                      title="Delete Galaxy"
                    />
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={(e) => {
                        e.stopPropagation();
                        universeCache.loadGalaxy(item);
                        onLoadGalaxy(item);
                      }}
                    >
                      Load
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </Dialog>
  );
};
