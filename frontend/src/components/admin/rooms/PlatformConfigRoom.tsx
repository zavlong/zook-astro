import { useEffect, useState } from 'react';
import { Save, Sparkles } from 'lucide-react';
import {
  adminApi,
  type CapabilityFlag,
  type CapabilityStatus,
  type ThemeDefaults,
} from '../../../core/api/adminApi';
import { Badge, Button, Select, Slider, Tabs, toast } from '../../ui';

const TABS = [
  { id: 'modules' as const, label: 'Capability Kill-Switches' },
  { id: 'theme' as const, label: 'Theme & Accessibility Studio' },
];

const APPEARANCE_OPTIONS = [
  { value: 'deep_space' as const, label: 'Deep Space (Default Observatory)' },
  { value: 'cosmic_slate' as const, label: 'Cosmic Slate' },
  { value: 'obsidian_void' as const, label: 'Obsidian Void' },
  { value: 'solar_alabaster' as const, label: 'Solar Alabaster (Light)' },
  { value: 'high_contrast_ink' as const, label: 'High Contrast Ink' },
];

const VISION_OPTIONS = [
  { value: 'default' as const, label: 'Standard trichromatic' },
  { value: 'okabe_ito' as const, label: 'Okabe-Ito universal palette' },
  { value: 'deuteranopia' as const, label: 'Deuteranopia tuned' },
  { value: 'tritanopia' as const, label: 'Tritanopia tuned' },
  { value: 'high_contrast' as const, label: 'High contrast telemetry' },
];

const STATUS_CHOICES: CapabilityStatus[] = ['GA', 'BETA', 'DISABLED'];

export function PlatformConfigRoom() {
  const [tab, setTab] = useState<'modules' | 'theme'>('modules');
  const [caps, setCaps] = useState<CapabilityFlag[]>([]);
  const [theme, setTheme] = useState<ThemeDefaults | null>(null);
  const [savingTheme, setSavingTheme] = useState(false);

  const loadAll = async () => {
    try {
      const [cList, td] = await Promise.all([
        adminApi.listCapabilities(),
        adminApi.getThemeDefaults(),
      ]);
      setCaps(cList);
      setTheme(td);
    } catch (err) {
      toast({ tone: 'danger', title: 'Load failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleToggleCap = async (id: string, status: CapabilityStatus) => {
    try {
      const updated = await adminApi.updateCapabilityStatus(id, status);
      setCaps((prev) => prev.map((c) => (c.id === id ? updated : c)));
      toast({ tone: status === 'DISABLED' ? 'warn' : 'ok', title: `${updated.name} → ${updated.status}` });
    } catch (err) {
      toast({ tone: 'danger', title: 'Update failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveTheme = async () => {
    if (!theme) return;
    setSavingTheme(true);
    try {
      const saved = await adminApi.saveThemeDefaults(theme);
      setTheme(saved);
      toast({ tone: 'ok', title: 'Platform theme defaults saved' });
    } catch (err) {
      toast({ tone: 'danger', title: 'Save failed', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setSavingTheme(false);
    }
  };

  const handleQACleanup = async () => {
    try {
      const res = await adminApi.runQACleanup();
      toast({
        tone: 'ok',
        title: 'QA cleanup finished',
        description: `${res.deletedUsers} users · ${res.deletedLobbies} lobbies · ${res.deletedTickets} tickets`,
      });
    } catch (err) {
      toast({ tone: 'danger', title: 'Cleanup failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="pt-6 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs aria-label="Platform config sections" items={TABS} value={tab} onChange={setTab} variant="underline" />
        <Button variant="secondary" size="sm" icon={<Sparkles />} onClick={() => void handleQACleanup()}>
          Run QA Cleanup
        </Button>
      </div>

      {tab === 'modules' ? (
        <section className="zk-panel overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="h-9 border-b border-line text-left">
                <th className="px-4 zk-label">Capability Module</th>
                <th className="px-4 zk-label">Category</th>
                <th className="px-4 zk-label">Required Tier</th>
                <th className="px-4 zk-label text-right">Lifecycle State</th>
              </tr>
            </thead>
            <tbody>
              {caps.map((c) => (
                <tr key={c.id} className="h-12 border-b border-line hover:bg-surface-3/50">
                  <td className="px-4">
                    <div className="font-medium text-ink">{c.name}</div>
                    <div className="text-[11px] text-ink-3">{c.description}</div>
                  </td>
                  <td className="px-4"><Badge>{c.category}</Badge></td>
                  <td className="px-4 font-mono text-xs text-ink-2">{c.requiredTier}</td>
                  <td className="px-4 text-right">
                    <div className="inline-flex items-center gap-1 p-0.5 rounded-sm bg-surface-3/70 border border-line">
                      {STATUS_CHOICES.map((s) => (
                        <Button
                          key={s}
                          variant={c.status === s ? (s === 'DISABLED' ? 'danger' : s === 'BETA' ? 'accent' : 'primary') : 'ghost'}
                          size="xs"
                          onClick={() => void handleToggleCap(c.id, s)}
                        >
                          {s}
                        </Button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        theme && (
          <section className="zk-panel p-5 max-w-[640px] flex flex-col gap-5">
            <Select
              label="Default Platform Appearance"
              options={APPEARANCE_OPTIONS}
              value={theme.appearance}
              onChange={(appearance) => setTheme((t) => (t ? { ...t, appearance } : t))}
            />
            <Select
              label="Scientific Color-Vision Mode"
              options={VISION_OPTIONS}
              value={theme.visionMode}
              onChange={(visionMode) => setTheme((t) => (t ? { ...t, visionMode } : t))}
            />
            <Slider
              label="Default UI Scale"
              min={0.85}
              max={1.35}
              step={0.05}
              unit="×"
              value={theme.uiScale}
              onChange={(uiScale) => setTheme((t) => (t ? { ...t, uiScale } : t))}
            />
            <div className="flex flex-col gap-2.5 pt-2 border-t border-line text-[13px]">
              <label className="flex items-center gap-2 cursor-pointer text-ink-2">
                <input
                  type="checkbox"
                  checked={theme.reducedMotion}
                  onChange={(e) => setTheme((t) => (t ? { ...t, reducedMotion: e.target.checked } : t))}
                  className="accent-accent"
                />
                Enforce reduced motion by default
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-ink-2">
                <input
                  type="checkbox"
                  checked={theme.highContrastLabels}
                  onChange={(e) => setTheme((t) => (t ? { ...t, highContrastLabels: e.target.checked } : t))}
                  className="accent-accent"
                />
                High-contrast HUD telemetry labels
              </label>
            </div>
            <div className="flex items-center justify-between pt-3 border-t border-line">
              <span className="zk-num text-[11px] text-ink-3">
                {theme.updatedAt ? `Last saved ${new Date(theme.updatedAt).toLocaleString()}` : 'System defaults'}
              </span>
              <Button variant="primary" size="sm" icon={<Save />} loading={savingTheme} onClick={() => void handleSaveTheme()}>
                Publish Defaults
              </Button>
            </div>
          </section>
        )
      )}
    </div>
  );
}
