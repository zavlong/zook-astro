import React from 'react';
import { Cloud, FileCode2, FolderOpen } from 'lucide-react';
import type { ArchitectProjectRecord } from '../../core/api/architectApi';
import { Button, Select, SyncStatusPill, TextField, type SyncStatus } from '../ui';

const PRESET_OPTIONS = [
  { value: 'sol', label: 'Sol (8 Planets + Belts)' },
  { value: 'alphacentauri', label: 'α Centauri (Trinary)' },
  { value: 'sirius', label: 'Sirius (Binary + WD)' },
  { value: 'procyon', label: 'Procyon (Binary Subgiant)' },
  { value: 'gliese667', label: 'Gliese 667 (Trinary Super-Earths)' },
  { value: 'castor', label: 'Castor (Sextuple System)' },
  { value: 'arcturus', label: 'Arcturus (Orange Giant)' },
  { value: 'kepler90', label: 'Kepler-90 (8-Planet Analog)' },
  { value: 'trappist1', label: 'TRAPPIST-1 (7 Worlds)' },
  { value: 'denebola', label: 'Denebola (Debris Disk)' },
  { value: 'sgra', label: 'Sgr A* (SMBH)' },
];

export interface ArchitectCloudPanelProps {
  presetKey: string;
  onLoadPreset: (key: string) => void;
  projectName: string;
  onChangeProjectName: (name: string) => void;
  cloudProjects: ArchitectProjectRecord[];
  activeProjectId: string | null;
  syncStatus: SyncStatus;
  onSelectCloudProject: (id: string) => void;
  onSaveCloudProject: () => void;
  onCompileCloudProject: () => void;
}

export const ArchitectCloudPanel: React.FC<ArchitectCloudPanelProps> = React.memo(
  ({
    presetKey,
    onLoadPreset,
    projectName,
    onChangeProjectName,
    cloudProjects,
    activeProjectId,
    syncStatus,
    onSelectCloudProject,
    onSaveCloudProject,
    onCompileCloudProject,
  }) => {
    const projectOptions = [
      { value: '', label: `Load saved project (${cloudProjects.length})` },
      ...cloudProjects.map((p) => ({ value: p.id, label: p.name })),
    ];

    return (
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="zk-label">Cloud Project & Presets</h3>
          <SyncStatusPill status={syncStatus} />
        </div>

        <div className="flex items-end gap-1.5">
          <TextField
            label="Project name"
            size="sm"
            value={projectName}
            onChange={(e) => onChangeProjectName(e.target.value)}
            placeholder="Custom Sector Architecture"
            className="flex-1"
          />
          <Button
            variant="primary"
            size="sm"
            icon={<Cloud />}
            onClick={onSaveCloudProject}
            loading={syncStatus === 'syncing'}
          >
            Save
          </Button>
        </div>

        {cloudProjects.length > 0 && (
          <div className="flex items-end gap-1.5">
            <Select
              label="Saved cloud projects"
              size="sm"
              options={projectOptions}
              value={activeProjectId || ''}
              onChange={onSelectCloudProject}
              className="flex-1"
            />
            {activeProjectId && (
              <Button
                variant="secondary"
                size="sm"
                icon={<FileCode2 />}
                onClick={onCompileCloudProject}
                title="Compile entire cloud project via Go API"
              >
                Compile
              </Button>
            )}
          </div>
        )}

        <Select
          label="Benchmark preset"
          size="sm"
          options={PRESET_OPTIONS}
          value={PRESET_OPTIONS.some((o) => o.value === presetKey) ? presetKey : 'sol'}
          onChange={onLoadPreset}
        />
        {!activeProjectId && cloudProjects.length === 0 && (
          <p className="flex items-center gap-1.5 text-[11px] text-ink-3">
            <FolderOpen className="size-3.5 shrink-0" aria-hidden />
            Sign in to save multi-system galaxy projects to the cloud.
          </p>
        )}
      </section>
    );
  }
);
