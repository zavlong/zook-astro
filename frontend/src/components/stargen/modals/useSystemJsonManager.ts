/**
 * Stateful hook for SystemJsonManagerModal handling export payload generation,
 * Stellaris initializer live preview, file uploads, and import execution.
 */

import { useEffect, useMemo, useState } from 'react';
import {
  architectApi,
  DEFAULT_STELLARIS_IMPORT_CONFIG,
  type ExportFormatType,
  type StellarisImportConversionConfig,
} from '../../../core/api/architectApi';
import { buildScopedSystemForEntity, downloadTextFile } from '../../../core/api/exportHelpers';
import type { RealisticPlanetBody, RealisticStarSystemResult } from '../types';
import type { ConversionPresetKey, StellarisLivePreviewData } from './StellarisImportControls';

export type ImportFormatType = 'stargen' | 'stellaris';

export function useSystemJsonManager(params: {
  systemResult: RealisticStarSystemResult | null;
  onImportSystem: (system: RealisticStarSystemResult) => void;
  onClose: () => void;
  initialTargetKey: string;
}) {
  const { systemResult, onImportSystem, onClose, initialTargetKey } = params;
  const [tab, setTab] = useState<'export' | 'import'>('export');
  const [exportFormat, setExportFormat] = useState<ExportFormatType>('stargen');
  const [importFormat, setImportFormat] = useState<ImportFormatType>('stargen');
  const [targetKey, setTargetKey] = useState<string>(initialTargetKey);
  const [importJsonText, setImportJsonText] = useState<string>('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccess, setImportSuccess] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);

  const [exportPayload, setExportPayload] = useState<{
    content: string;
    filename: string;
    mimeType: string;
  }>({ content: '', filename: 'system.json', mimeType: 'application/json' });
  const [isExportLoading, setIsExportLoading] = useState<boolean>(false);

  const [stellarisConfig, setStellarisConfig] = useState<StellarisImportConversionConfig>(
    DEFAULT_STELLARIS_IMPORT_CONFIG
  );
  const [selectedInitializerIndex, setSelectedInitializerIndex] = useState<number>(0);
  const [conversionPreset, setConversionPreset] = useState<ConversionPresetKey>('zook_native');
  const [stellarisLivePreview, setStellarisLivePreview] = useState<
    StellarisLivePreviewData | { error: string } | null
  >(null);

  const handlePresetChange = (preset: ConversionPresetKey) => {
    setConversionPreset(preset);
    if (preset === 'zook_native') {
      setStellarisConfig((prev) => ({
        ...prev,
        distanceMode: 'power_law',
        powerLawScale: 50,
        powerLawExponent: 0.667,
        powerLawOffset: 0,
      }));
    } else if (preset === 'linear_30') {
      setStellarisConfig((prev) => ({ ...prev, distanceMode: 'linear', stellarisUnitsPerAU: 30 }));
    } else if (preset === 'linear_20') {
      setStellarisConfig((prev) => ({ ...prev, distanceMode: 'linear', stellarisUnitsPerAU: 20 }));
    } else if (preset === 'linear_50') {
      setStellarisConfig((prev) => ({ ...prev, distanceMode: 'linear', stellarisUnitsPerAU: 50 }));
    }
  };

  const targetOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [
      { value: 'system', label: 'Entire Star System' },
    ];
    if (!systemResult) return opts;
    const sysName =
      systemResult.step1?.name || systemResult.step1?.id || `Kepler-${systemResult.roll}`;
    systemResult.zones.forEach((zone, zIdx) => {
      let pCount = 0;
      zone.bodies.forEach((body, bIdx) => {
        if (body.kind !== 'planet') return;
        const p = body as RealisticPlanetBody;
        const letter = String.fromCharCode(98 + pCount);
        pCount++;
        opts.push({
          value: `${zIdx}_${bIdx}`,
          label: `${sysName} ${letter} — ${p.planetClass} (${p.a} AU)`,
        });
        (p.moons || []).forEach((m, mIdx) => {
          opts.push({
            value: `${zIdx}_${bIdx}_${mIdx}`,
            label: `  ${sysName} ${letter}-${mIdx + 1} (${m.name}) — ${m.moonClass}`,
          });
        });
      });
    });
    return opts;
  }, [systemResult]);

  useEffect(() => {
    if (tab !== 'export' || !systemResult) return;
    const sysName =
      systemResult.step1?.name ||
      systemResult.step1?.id ||
      systemResult.hierarchy.stars.map((s) => s.label).join('-') ||
      'system';
    const safeSysSlug = sysName.toLowerCase().replace(/[^a-z0-9]+/g, '-');

    if (targetKey !== 'system') {
      const parts = targetKey.split('_').map((n) => parseInt(n, 10));
      const { scopedSystem, singleEntityJson, safeSlug } = buildScopedSystemForEntity(
        systemResult,
        parts[0] || 0,
        parts[1] || 0,
        parts.length >= 3 && !isNaN(parts[2]) ? parts[2] : null
      );
      if (exportFormat === 'stargen') {
        setExportPayload({
          content: singleEntityJson,
          filename: `stargen-${safeSlug}.json`,
          mimeType: 'application/json',
        });
        return;
      }
      let cancelled = false;
      setIsExportLoading(true);
      architectApi
        .exportSystem({ format: exportFormat, system: scopedSystem })
        .then((res) => {
          if (!cancelled) {
            setExportPayload({
              content: res.content,
              filename: `${safeSlug}.${exportFormat === 'spaceengine' ? 'sc' : 'txt'}`,
              mimeType: res.mimeType,
            });
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setExportPayload({
              content: `# Export failed: ${err instanceof Error ? err.message : String(err)}`,
              filename: `${safeSlug}.txt`,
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
    }

    if (exportFormat === 'stargen') {
      setExportPayload({
        content: JSON.stringify(systemResult, null, 2),
        filename: `realistic-system-${safeSysSlug}.json`,
        mimeType: 'application/json',
      });
      return;
    }

    let cancelled = false;
    setIsExportLoading(true);
    architectApi
      .exportSystem({ format: exportFormat, system: systemResult })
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
            content: `# Export failed: ${err instanceof Error ? err.message : String(err)}`,
            filename: `${safeSysSlug}.txt`,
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
  }, [tab, systemResult, exportFormat, targetKey]);

  useEffect(() => {
    if (importFormat !== 'stellaris' || !importJsonText.trim()) {
      setStellarisLivePreview(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await architectApi.importStellaris({
          script: importJsonText,
          mode: 'system',
          config: stellarisConfig,
        });
        if (cancelled) return;
        const parsedList = res.initializers || [];
        const systems = res.systems || [];
        if (parsedList.length === 0 || systems.length === 0) {
          setStellarisLivePreview({
            error: 'No solar system initializer blocks detected in script.',
          });
          return;
        }
        const safeIdx = Math.min(Math.max(0, selectedInitializerIndex), systems.length - 1);
        const system = systems[safeIdx];
        const planets = (system.zones[0]?.bodies || []).filter(
          (b): b is RealisticPlanetBody => b.kind === 'planet'
        );
        const totalMoons = planets.reduce((acc, p) => acc + (p.moons?.length || 0), 0);
        setStellarisLivePreview({
          parsedList: parsedList.map((init) => ({
            id: init.id,
            name: init.name,
            planets: init.planets || [],
          })),
          selectedIdx: safeIdx,
          system,
          starCount: system.hierarchy.stars.length,
          starsSummary: system.hierarchy.stars
            .map((s) => `${s.label} (${s.spectralType})`)
            .join(', '),
          planetCount: planets.length,
          moonCount: totalMoons,
          planets,
        });
      } catch (err) {
        if (!cancelled) {
          setStellarisLivePreview({
            error: `Parse error: ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [importFormat, importJsonText, selectedInitializerIndex, stellarisConfig]);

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

  const handleTextChange = (text: string) => {
    setImportJsonText(text);
    setImportError(null);
    const trimmed = text.trim();
    if (
      !trimmed.startsWith('{') &&
      (trimmed.includes('planet =') ||
        trimmed.includes('class =') ||
        trimmed.includes('_initializer'))
    ) {
      setImportFormat('stellaris');
    } else if (trimmed.startsWith('{')) {
      setImportFormat('stargen');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const text = (event.target?.result as string) || '';
        setImportJsonText(text);
        setImportError(null);
        const isTxt = file.name.toLowerCase().endsWith('.txt');
        const isJson = file.name.toLowerCase().endsWith('.json');
        const trimmed = text.trim();
        const looksLikeStellaris =
          !trimmed.startsWith('{') &&
          (trimmed.includes('planet =') ||
            trimmed.includes('class =') ||
            trimmed.includes('_initializer'));
        if (isTxt || looksLikeStellaris) {
          setImportFormat('stellaris');
        } else if (isJson || trimmed.startsWith('{')) {
          setImportFormat('stargen');
        }
      } catch (err) {
        setImportError(`Failed to read file: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    reader.readAsText(file);
  };

  const handleApplyImport = async () => {
    try {
      const trimmed = importJsonText.trim();
      if (!trimmed) throw new Error('No content to import');

      if (
        importFormat === 'stellaris' ||
        (!trimmed.startsWith('{') &&
          (trimmed.includes('planet =') ||
            trimmed.includes('class =') ||
            trimmed.includes('_initializer')))
      ) {
        const res = await architectApi.importStellaris({
          script: trimmed,
          mode: 'system',
          config: stellarisConfig,
        });
        const systems = res.systems || [];
        if (systems.length === 0) {
          throw new Error('No valid Stellaris solar system initializer blocks found in script.');
        }
        const safeIdx = Math.min(Math.max(0, selectedInitializerIndex), systems.length - 1);
        const system = systems[safeIdx];
        setImportError(null);
        setImportSuccess(true);
        setTimeout(() => {
          onImportSystem(system);
          onClose();
        }, 350);
        return;
      }

      const parsed = JSON.parse(trimmed);
      if (!parsed || typeof parsed !== 'object') throw new Error('JSON is not an object');
      if (
        !Array.isArray(parsed.zones) ||
        !parsed.hierarchy ||
        !Array.isArray(parsed.hierarchy.stars)
      ) {
        throw new Error('Invalid system schema: missing zones or hierarchy');
      }
      setImportError(null);
      setImportSuccess(true);
      setTimeout(() => {
        onImportSystem(parsed as RealisticStarSystemResult);
        onClose();
      }, 350);
    } catch (err) {
      setImportError(`Import failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return {
    tab,
    setTab,
    exportFormat,
    setExportFormat,
    importFormat,
    setImportFormat,
    targetKey,
    setTargetKey,
    targetOptions,
    importJsonText,
    setImportJsonText,
    importError,
    setImportError,
    importSuccess,
    copied,
    exportPayload,
    isExportLoading,
    stellarisConfig,
    setStellarisConfig,
    selectedInitializerIndex,
    setSelectedInitializerIndex,
    conversionPreset,
    handlePresetChange,
    stellarisLivePreview,
    handleCopyExport,
    handleDownloadExport,
    handleTextChange,
    handleFileUpload,
    handleApplyImport,
  };
}
