/**
 * Zook Astro — Star System Export / Import Dialog (Observatory UI)
 */

import React from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  FileCode,
  Play,
  Sun,
  Upload,
} from 'lucide-react';
import type { ExportFormatType } from '../../../core/api/architectApi';
import type { RealisticStarSystemResult } from '../types';
import { Button, Dialog, Select, Tabs } from '../../ui';
import { SAMPLE_SOL_INITIALIZER, StellarisImportControls } from './StellarisImportControls';
import { type ImportFormatType, useSystemJsonManager } from './useSystemJsonManager';

interface SystemJsonManagerModalProps {
  systemResult: RealisticStarSystemResult | null;
  onImportSystem: (system: RealisticStarSystemResult) => void;
  onClose: () => void;
  initialTargetKey?: string;
}

export const SystemJsonManagerModal: React.FC<SystemJsonManagerModalProps> = ({
  systemResult,
  onImportSystem,
  onClose,
  initialTargetKey = 'system',
}) => {
  const m = useSystemJsonManager({
    systemResult,
    onImportSystem,
    onClose,
    initialTargetKey,
  });

  return (
    <Dialog
      open
      onClose={onClose}
      width={900}
      title={
        <div className="flex items-center gap-3 flex-wrap">
          <span className="flex items-center gap-2">
            <FileCode className="size-4 text-accent" />
            <span>System Export / Import</span>
          </span>
          <Tabs
            aria-label="Data exchange mode"
            variant="segmented"
            value={m.tab}
            onChange={(next) => {
              m.setTab(next as 'export' | 'import');
              m.setImportError(null);
            }}
            items={[
              { id: 'export', label: 'Export', icon: <Download className="size-3.5" /> },
              {
                id: 'import',
                label: 'Import (.json / Stellaris .txt)',
                icon: <Upload className="size-3.5" />,
              },
            ]}
          />
        </div>
      }
      footer={
        <div className="w-full flex items-center justify-between gap-2">
          <div className="text-[11px] text-ink-3 font-mono">
            {m.tab === 'export'
              ? m.exportFormat === 'stargen'
                ? 'Native Zook Astro JSON schema'
                : 'Generated via Go Architect service'
              : 'Supports Stargen JSON and Stellaris initializers'}
          </div>
          <div className="flex items-center gap-2">
            {m.tab === 'export' ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={m.handleCopyExport}
                  disabled={m.isExportLoading || !m.exportPayload.content}
                  icon={
                    m.copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />
                  }
                >
                  {m.copied
                    ? 'Copied'
                    : `Copy ${m.exportFormat === 'stargen' ? 'JSON' : m.exportFormat === 'spaceengine' ? '.sc' : 'Script'}`}
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={m.handleDownloadExport}
                  disabled={m.isExportLoading || !m.exportPayload.content}
                  icon={<Download className="size-3.5" />}
                >
                  Save File ({m.exportFormat === 'stargen' ? '.json' : m.exportFormat === 'spaceengine' ? '.sc' : '.txt'})
                </Button>
              </>
            ) : (
              <>
                <label className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-sm bg-surface-2 hover:bg-surface-3 border border-line text-[12px] font-medium text-ink cursor-pointer">
                  <Upload className="size-3.5 text-signal" />
                  <span>Upload File</span>
                  <input
                    type="file"
                    accept=".json,.txt,application/json,text/plain"
                    onChange={m.handleFileUpload}
                    className="hidden"
                  />
                </label>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void m.handleApplyImport()}
                  disabled={!m.importJsonText.trim()}
                  icon={m.importSuccess ? <Check className="size-3.5" /> : <Play className="size-3.5" />}
                >
                  {m.importSuccess ? 'Loaded' : 'Load System'}
                </Button>
              </>
            )}
            <Button variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-3 pt-1">
        {m.tab === 'export' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-line">
            <div className="flex items-center gap-2">
              <span className="zk-label">Format</span>
              <Tabs
                aria-label="Export file format"
                variant="segmented"
                value={m.exportFormat}
                onChange={(v) => m.setExportFormat(v as ExportFormatType)}
                items={[
                  { id: 'stargen', label: 'Stargen (.json)' },
                  { id: 'spaceengine', label: 'SpaceEngine (.sc)' },
                  { id: 'stellaris', label: 'Stellaris (.txt)' },
                ]}
              />
            </div>

            <div className="flex items-center gap-2 min-w-[220px] max-w-xs">
              <span className="zk-label shrink-0">Scope</span>
              <Select
                value={m.targetKey}
                onChange={(v) => m.setTargetKey(v)}
                options={m.targetOptions}
                className="flex-1"
              />
            </div>
          </div>
        )}

        {m.tab === 'import' && (
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-line">
            <div className="flex items-center gap-2">
              <span className="zk-label">Import Format</span>
              <Tabs
                aria-label="Import file format"
                variant="segmented"
                value={m.importFormat}
                onChange={(v) => m.setImportFormat(v as ImportFormatType)}
                items={[
                  { id: 'stargen', label: 'Stargen (.json)' },
                  { id: 'stellaris', label: 'Stellaris Initializer (.txt)' },
                ]}
              />
            </div>

            {m.importFormat === 'stellaris' && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  m.setImportJsonText(SAMPLE_SOL_INITIALIZER);
                  m.setImportError(null);
                }}
                icon={<Sun className="size-3.5 text-accent" />}
              >
                Load Sample Sol
              </Button>
            )}
          </div>
        )}

        {m.tab === 'import' && m.importFormat === 'stellaris' && (
          <StellarisImportControls
            config={m.stellarisConfig}
            onChangeConfig={m.setStellarisConfig}
            conversionPreset={m.conversionPreset}
            onChangePreset={m.handlePresetChange}
            selectedInitializerIndex={m.selectedInitializerIndex}
            onSelectInitializerIndex={m.setSelectedInitializerIndex}
            preview={m.stellarisLivePreview}
          />
        )}

        {m.importError && (
          <div className="bg-danger/10 border border-danger/40 text-danger px-3 py-2 rounded-sm text-[12px] flex items-center gap-2">
            <AlertTriangle className="size-4 shrink-0" />
            <span>{m.importError}</span>
          </div>
        )}

        {m.tab === 'export' ? (
          <textarea
            readOnly
            value={
              m.isExportLoading
                ? 'Compiling export via Go backend...'
                : m.exportPayload.content
            }
            className="w-full h-[52vh] bg-surface-2 border border-line rounded-sm p-3 font-mono text-[12px] text-ink focus:outline-none"
          />
        ) : (
          <div className="flex flex-col gap-1.5">
            <p className="text-[12px] text-ink-2">
              {m.importFormat === 'stellaris'
                ? 'Paste a Stellaris Solar System Initializer script (.txt), load the sample Sol script, or upload a file.'
                : 'Paste system JSON or upload a file to restore a generated or customized system.'}
            </p>
            <textarea
              value={m.importJsonText}
              onChange={(e) => m.handleTextChange(e.target.value)}
              placeholder={
                m.importFormat === 'stellaris'
                  ? 'sol_system_initializer = { ... }'
                  : '{ "hierarchy": ..., "zones": ... }'
              }
              className={`w-full ${
                m.importFormat === 'stellaris' ? 'h-[24vh]' : 'h-[48vh]'
              } bg-surface-2 text-ink border border-line focus:border-accent rounded-sm p-3 font-mono text-[12px] focus:outline-none`}
            />
          </div>
        )}
      </div>
    </Dialog>
  );
};
