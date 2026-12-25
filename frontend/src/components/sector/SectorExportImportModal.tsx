import React, { useState, useEffect } from 'react';
import {
  Download,
  Upload,
  Copy,
  Check,
  Play,
  X,
  FileCode,
  Hexagon,
} from 'lucide-react';
import { SectorHexGridData } from '../../core/generation/sectorHex';
import { SectorEmpire } from '../../core/generation/empireGen';
import {
  architectApi,
  type SectorExportFormatType,
  type ParsedSectorImportResult,
} from '../../core/api/architectApi';
import { downloadTextFile } from '../../core/api/exportHelpers';

interface SectorExportImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  gridData: SectorHexGridData;
  empires: SectorEmpire[];
  activeEmpireId: string | null;
  onImportSector: (imported: ParsedSectorImportResult) => void;
  defaultFormat?: SectorExportFormatType;
  title?: string;
  onOpenInSectorView?: () => void;
}

export const SectorExportImportModal: React.FC<SectorExportImportModalProps> = ({
  isOpen,
  onClose,
  gridData,
  empires,
  activeEmpireId,
  onImportSector,
  defaultFormat = 'stellaris-static-galaxy',
  title,
  onOpenInSectorView,
}) => {
  const [tab, setTab] = useState<'export' | 'import'>('export');
  const [exportFormat, setExportFormat] = useState<SectorExportFormatType>(defaultFormat);
  const [includeStellarisInitializers, setIncludeStellarisInitializers] = useState<boolean>(false);

  const [exportPayload, setExportPayload] = useState<{
    content: string;
    filename: string;
    mimeType: string;
  }>({ content: '', filename: 'sector.json', mimeType: 'application/json' });
  const [isExportLoading, setIsExportLoading] = useState<boolean>(false);
  const [isImporting, setIsImporting] = useState<boolean>(false);

  const [importText, setImportText] = useState<string>('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setExportFormat(defaultFormat);
      setTab('export');
    }
  }, [isOpen, defaultFormat]);

  useEffect(() => {
    if (!isOpen || tab !== 'export') return;
    let cancelled = false;
    setIsExportLoading(true);
    architectApi
      .exportSector({
        format: exportFormat,
        gridData,
        empires,
        activeEmpireId,
        includeSystemInitializers: includeStellarisInitializers,
      })
      .then((res) => {
        if (!cancelled) {
          setExportPayload({
            content: res.content,
            filename: res.filename,
            mimeType: res.mimeType,
          });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setExportPayload({
            content: `# Sector export failed: ${err instanceof Error ? err.message : String(err)}`,
            filename: 'sector_error.txt',
            mimeType: 'text/plain',
          });
        }
      })
      .finally(() => {
        if (!cancelled) setIsExportLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, tab, gridData, empires, activeEmpireId, exportFormat, includeStellarisInitializers]);

  if (!isOpen) return null;

  const handleCopyExport = () => {
    if (!exportPayload.content) return;
    void navigator.clipboard.writeText(exportPayload.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadExport = () => {
    if (!exportPayload.content) return;
    downloadTextFile(exportPayload.content, exportPayload.filename, exportPayload.mimeType);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        setImportText(text);
        setImportError(null);
      } catch (err) {
        setImportError(`Failed to read file: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleApplyImport = async () => {
    setIsImporting(true);
    setImportError(null);
    try {
      const res = await architectApi.importStellaris({
        script: importText,
        mode: 'sector',
      });
      if (!res.sectorImport) {
        throw new Error('Server returned empty sector import payload.');
      }
      setImportSuccess(true);
      setTimeout(() => {
        onImportSector(res.sectorImport!);
        setImportSuccess(false);
        onClose();
      }, 300);
    } catch (err) {
      setImportError(`Sector import failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#0e131d] border border-[#2a3852] rounded-2xl max-w-4xl w-full p-5 flex flex-col gap-3.5 shadow-2xl text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap justify-between items-center gap-2 pb-3 border-b border-[#2a3852]">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm font-bold uppercase text-cyan-400 font-mono flex items-center gap-1.5">
              <Hexagon className="w-4 h-4 text-cyan-400" />
              {title || 'Sector Export / Import Manager'}
            </span>
            <div className="flex items-center bg-[#151d2c] p-0.5 rounded-lg border border-[#2a3852] text-xs font-mono">
              <button
                type="button"
                onClick={() => {
                  setTab('export');
                  setImportError(null);
                }}
                className={`px-3 py-1 rounded-md flex items-center gap-1.5 cursor-pointer transition ${
                  tab === 'export'
                    ? 'bg-cyan-600 text-white font-bold shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                Export Sector
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('import');
                  setImportError(null);
                }}
                className={`px-3 py-1 rounded-md flex items-center gap-1.5 cursor-pointer transition ${
                  tab === 'import'
                    ? 'bg-cyan-600 text-white font-bold shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                Import Sector (.json / Stellaris .txt)
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {tab === 'export' ? (
              <>
                <button
                  type="button"
                  onClick={handleCopyExport}
                  disabled={isExportLoading || !exportPayload.content}
                  className="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-[#151d2c] hover:bg-[#1e293b] border border-[#2a3852] text-emerald-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy{' '}
                      {exportFormat === 'stargen-sector'
                        ? 'JSON'
                        : exportFormat === 'stellaris-static-galaxy'
                        ? 'Static Galaxy'
                        : '.SC'}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadExport}
                  disabled={isExportLoading || !exportPayload.content}
                  className="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-[#151d2c] hover:bg-[#1e293b] border border-[#2a3852] text-sky-300 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  title={`Download ${exportPayload.filename}`}
                >
                  <Download className="w-3.5 h-3.5" />
                  Save File ({exportPayload.filename})
                </button>
                {onOpenInSectorView && (
                  <button
                    type="button"
                    onClick={onOpenInSectorView}
                    className="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-indigo-600 hover:bg-indigo-500 text-white flex items-center gap-1.5 cursor-pointer shadow"
                    title="Cache this sector and open it directly in Sector View"
                  >
                    <Hexagon className="w-3.5 h-3.5" />
                    Open in Sector View
                  </button>
                )}
              </>
            ) : (
              <>
                <label className="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-[#151d2c] hover:bg-[#1e293b] border border-[#2a3852] text-sky-300 flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  Upload (.json or .txt)
                  <input
                    type="file"
                    accept=".json,.txt,application/json,text/plain"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleApplyImport()}
                  disabled={isImporting || !importText.trim()}
                  className="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white flex items-center gap-1.5 cursor-pointer shadow"
                >
                  {importSuccess ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Sector Loaded!
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      {isImporting ? 'Importing...' : 'Load Sector'}
                    </>
                  )}
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs font-mono font-semibold bg-rose-950/70 hover:bg-rose-900 border border-rose-800 text-rose-200 flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Close
            </button>
          </div>
        </div>

        {tab === 'export' ? (
          <div className="flex flex-col gap-2 bg-[#131b2a] p-3 rounded-xl border border-[#24324b] font-mono text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Export Format:
                </span>
                <div className="inline-flex rounded-lg bg-[#0b101a] p-0.5 border border-[#2a3852]">
                  {(
                    [
                      {
                        id: 'stellaris-static-galaxy',
                        label: 'Stellaris Static Galaxy (.txt)',
                      },
                      {
                        id: 'stargen-sector',
                        label: 'Stargen Sector (.json)',
                      },
                      {
                        id: 'spaceengine-sector',
                        label: 'SpaceEngine Sector (.sc)',
                      },
                    ] as { id: SectorExportFormatType; label: string }[]
                  ).map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => setExportFormat(fmt.id)}
                      className={`px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer ${
                        exportFormat === fmt.id
                          ? 'bg-cyan-600 text-white shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>

              {exportFormat === 'stellaris-static-galaxy' && (
                <label className="flex items-center gap-2 text-[11px] text-cyan-300 cursor-pointer select-none bg-[#0b101a] px-2.5 py-1 rounded-lg border border-cyan-800/60">
                  <input
                    type="checkbox"
                    checked={includeStellarisInitializers}
                    onChange={(e) => setIncludeStellarisInitializers(e.target.checked)}
                    className="accent-cyan-500 rounded cursor-pointer"
                  />
                  <span>Append System Initializers (`solar_system_initializer`)</span>
                </label>
              )}
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              {exportFormat === 'stellaris-static-galaxy'
                ? `Exports ${gridData.config.name || 'this sector'} (${gridData.systems.length} systems, ${gridData.hyperlanes.filter((l) => !l.isEdgeLane).length} hyperlanes) via Go Architect Stellaris scenario compiler.`
                : exportFormat === 'stargen-sector'
                ? `Exports complete sector JSON (${gridData.systems.length} systems, ${empires.length} empires) via Go Architect service.`
                : `Exports all ${gridData.systems.length} star systems in SpaceEngine .sc catalog syntax via Go Architect service.`}
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 bg-[#131b2a] p-3 rounded-xl border border-[#24324b] font-mono text-xs">
            <div className="flex items-center gap-2 text-cyan-300 font-bold text-[11px]">
              <FileCode className="w-3.5 h-3.5" />
              <span>Supports Both Stargen Sector (.json) &amp; Stellaris Static Galaxy (.txt)</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Imports Stargen Sector JSON or Stellaris Static Galaxy Scenario scripts via Go{' '}
              <code className="text-slate-300">/api/architect/import/stellaris</code>.
            </p>
          </div>
        )}

        {importError && (
          <div className="p-2.5 rounded-lg bg-rose-950/70 border border-rose-700 text-rose-200 text-xs font-mono">
            {importError}
          </div>
        )}

        {tab === 'export' ? (
          <textarea
            readOnly
            value={isExportLoading ? 'Compiling sector export via Go backend...' : exportPayload.content}
            rows={18}
            className="w-full p-3 rounded-lg bg-[#080c14] border border-[#2a3852] text-[11px] font-mono text-slate-200 focus:outline-none focus:border-cyan-500"
          />
        ) : (
          <textarea
            value={importText}
            onChange={(e) => {
              setImportText(e.target.value);
              setImportError(null);
            }}
            placeholder={`Paste a Stargen Sector JSON (.json) OR a Stellaris Static Galaxy scenario (.txt) here...`}
            rows={18}
            className="w-full p-3 rounded-lg bg-[#080c14] border border-[#2a3852] text-[11px] font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
          />
        )}
      </div>
    </div>
  );
};
