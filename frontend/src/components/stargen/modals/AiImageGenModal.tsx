import React, { useState, useEffect, useCallback } from 'react';
import {
  Sparkles,
  Zap,
  X,
  ShieldCheck,
  Copy,
  Check,
  Download,
  RefreshCw,
  Maximize2,
  AlertTriangle,
  Image as ImageIcon,
  Server,
} from 'lucide-react';
import {
  aiMediaApi,
  copyToClipboard,
  downloadDataUrlAsFile,
  type AiAspectRatio,
  type AiImageModel,
  type AiImageResult,
  type AiMediaConfigResponse,
  type SpeciesImageStyle,
  type SurfaceImageStyle,
} from '../../../core/api/aiMediaApi';
import { isUnauthorizedError } from '../../../core/api/client';
import { SpecimenSpecies } from '../../../core/data/botanicalSpecimenData';
import { BotanicalSpecimenPlate } from '../surface/BotanicalSpecimenPlate';

export type AiImageTarget =
  | {
      type: 'species';
      species: SpecimenSpecies;
      planetName?: string;
      starTeff?: number;
      gravityG?: number;
      pressureBar?: number | null;
      solventKey?: string;
    }
  | {
      type: 'surface';
      planetName: string;
      planetClass: string;
      biomeName?: string;
      secondaryBiomeName?: string;
      elevationMeters?: number;
      temperatureK?: number;
      pressureBar?: number | null;
      solventKey?: string;
      liquidCoveragePct?: number;
      cloudCoveragePct?: number;
      hasBiosphere?: boolean;
      biosphereSummary?: string;
      hostStarTeff?: number;
      starColorHex?: string;
      timeOfDay?: string;
      isTidallyLocked?: boolean;
    };

interface AiImageGenModalProps {
  target: AiImageTarget | null;
  isOpen: boolean;
  onClose: () => void;
}

function buildFallbackPrompt(
  target: AiImageTarget,
  speciesStyle: SpeciesImageStyle,
  surfaceStyle: SurfaceImageStyle
): string {
  if (target.type === 'species') {
    const s = target.species;
    return speciesStyle === 'botanical-plate'
      ? `Archival botanical monograph plate of ${s.commonName} (${s.scientificName}) from ${target.planetName || 'an exoplanet'}, ${s.growthForm}, ${s.pigmentName} (${s.pigmentColorHex}).`
      : `Macro field photograph of ${s.commonName} (${s.scientificName}) on ${target.planetName || 'an exoplanet'}, ${s.growthForm}, ${s.pigmentName}.`;
  }
  return `${surfaceStyle === 'first-person-4-3' ? 'First-person rover view' : 'Wide landscape vista'} on ${target.planetName} (${target.planetClass}), ${target.biomeName || 'alien terrain'}.`;
}

export const AiImageGenModal: React.FC<AiImageGenModalProps> = ({
  target,
  isOpen,
  onClose,
}) => {
  const [serverConfig, setServerConfig] = useState<AiMediaConfigResponse | null>(null);
  const [selectedModel, setSelectedModel] = useState<AiImageModel>('flux-schnell');
  const [prompt, setPrompt] = useState<string>('');
  const [speciesStyle, setSpeciesStyle] = useState<SpeciesImageStyle>('botanical-plate');
  const [surfaceStyle, setSurfaceStyle] = useState<SurfaceImageStyle>('landscape-16-9');
  const [aspectRatio, setAspectRatio] = useState<AiAspectRatio>('1:1');

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isPreviewLoading, setIsPreviewLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<AiImageResult | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await aiMediaApi.getConfig();
      setServerConfig(cfg);
      if (cfg.defaultModel) {
        setSelectedModel(cfg.defaultModel);
      }
    } catch {
      // Non-fatal: keep default server model list if backend is unreachable
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      void loadConfig();
    }
  }, [isOpen, loadConfig]);

  const fetchPromptPreview = useCallback(async () => {
    if (!target) return;
    setIsPreviewLoading(true);
    try {
      const req =
        target.type === 'species'
          ? {
              kind: 'species' as const,
              species: {
                species: target.species,
                planetName: target.planetName,
                starTeff: target.starTeff,
                gravityG: target.gravityG,
                pressureBar: target.pressureBar,
                solventKey: target.solventKey,
                style: speciesStyle,
              },
            }
          : {
              kind: 'surface' as const,
              surface: {
                planetName: target.planetName,
                planetClass: target.planetClass,
                biomeName: target.biomeName,
                secondaryBiomeName: target.secondaryBiomeName,
                elevationMeters: target.elevationMeters,
                temperatureK: target.temperatureK,
                pressureBar: target.pressureBar,
                solventKey: target.solventKey,
                liquidCoveragePct: target.liquidCoveragePct,
                cloudCoveragePct: target.cloudCoveragePct,
                hasBiosphere: target.hasBiosphere,
                biosphereSummary: target.biosphereSummary,
                hostStarTeff: target.hostStarTeff,
                starColorHex: target.starColorHex,
                timeOfDay: target.timeOfDay,
                isTidallyLocked: target.isTidallyLocked,
                style: surfaceStyle,
              },
            };

      const preview = await aiMediaApi.previewPrompt(req);
      setPrompt(preview.prompt);
      setAspectRatio(preview.recommendedAspectRatio);
    } catch {
      setPrompt(buildFallbackPrompt(target, speciesStyle, surfaceStyle));
      setAspectRatio(
        target.type === 'species'
          ? speciesStyle === 'botanical-plate'
            ? '1:1'
            : '3:4'
          : surfaceStyle === 'landscape-16-9'
          ? '16:9'
          : '4:3'
      );
    } finally {
      setIsPreviewLoading(false);
    }
  }, [target, speciesStyle, surfaceStyle]);

  useEffect(() => {
    if (!isOpen || !target) return;
    setResult(null);
    setErrorMsg(null);
    void fetchPromptPreview();
  }, [isOpen, target, speciesStyle, surfaceStyle, fetchPromptPreview]);

  if (!isOpen || !target) return null;

  const isSpecies = target.type === 'species';
  const modalTitle = isSpecies
    ? `AI Specimen Portrait: ${target.species.commonName}`
    : `AI Surface Generation: ${target.planetName}`;

  const handleCopyPrompt = async () => {
    const success = await copyToClipboard(prompt);
    if (success) {
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    }
  };

  const handleGenerate = async () => {
    setErrorMsg(null);
    setIsLoading(true);
    try {
      const imgRes = await aiMediaApi.generateImage({
        prompt,
        kind: target.type,
        model: selectedModel,
        aspectRatio,
      });
      setResult(imgRes);
      void loadConfig();
    } catch (err: unknown) {
      if (isUnauthorizedError(err)) {
        setErrorMsg(
          'Sign in to your Zook Astro account to generate AI artwork using server-managed quota.'
        );
      } else {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const modelTag = selectedModel === 'flux-schnell' ? 'flux' : 'imagen3';
    const cleanName = isSpecies
      ? `${target.species.scientificName.replace(/\s+/g, '_')}_${modelTag}.jpg`
      : `${target.planetName.replace(/\s+/g, '_')}_surface_${modelTag}.jpg`;
    downloadDataUrlAsFile(result.imageUrl, cleanName);
  };

  const isFlux = selectedModel === 'flux-schnell';
  const activeModelOption = serverConfig?.models?.find((m) => m.id === selectedModel);
  const quota = serverConfig?.quota;
  const isSandbox = serverConfig?.sandboxMode || activeModelOption?.mode === 'sandbox-mock';
  const isQuotaBlocked = quota?.budgetState === 'blocked';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 md:p-6 font-mono text-xs text-slate-200"
      onClick={onClose}
    >
      <div
        className="bg-[#0b101b] border border-sky-500/50 rounded-2xl w-full max-w-4xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-800 bg-[#0f1524]">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-7 h-7 rounded-lg p-[1px] flex items-center justify-center shadow-md ${
                isFlux
                  ? 'bg-gradient-to-br from-amber-400 via-orange-500 to-amber-600 shadow-amber-500/20'
                  : 'bg-gradient-to-br from-indigo-500 via-sky-500 to-emerald-400 shadow-sky-500/20'
              }`}
            >
              <div className="w-full h-full bg-[#0b101b] rounded-[7px] flex items-center justify-center">
                {isFlux ? (
                  <Zap className="w-4 h-4 text-amber-400" />
                ) : (
                  <Sparkles className="w-4 h-4 text-sky-400" />
                )}
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold text-white">{modalTitle}</h2>
                <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedModel('flux-schnell');
                      setErrorMsg(null);
                    }}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 transition cursor-pointer ${
                      isFlux
                        ? 'bg-amber-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Zap className="w-2.5 h-2.5" />
                    <span>FLUX.1 [schnell]</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedModel('imagen-3');
                      setErrorMsg(null);
                    }}
                    className={`px-2 py-0.5 rounded text-[10px] font-bold flex items-center gap-1 transition cursor-pointer ${
                      !isFlux
                        ? 'bg-sky-500 text-slate-950 shadow-sm'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Sparkles className="w-2.5 h-2.5" />
                    <span>Imagen 3</span>
                  </button>
                </div>
              </div>
              <span className="text-[10px] text-slate-400">
                Server-managed neural synthesis · Prompt &amp; media cached via Zook Astro API
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-white transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
          {/* Style Selector & Server Status / Quota Bar */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#111726] p-3 rounded-xl border border-slate-800">
            <div>
              <label className="text-slate-400 block text-[10px] uppercase font-bold tracking-wider mb-1.5">
                Rendering Aesthetic &amp; Framing
              </label>
              {isSpecies ? (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSpeciesStyle('botanical-plate')}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition text-left cursor-pointer ${
                      speciesStyle === 'botanical-plate'
                        ? 'bg-sky-950/80 border-sky-400 text-sky-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    📜 Botanical Plate
                    <span className="block text-[9px] text-slate-500 font-normal">
                      Archival Monograph (1:1)
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSpeciesStyle('photorealistic-field')}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition text-left cursor-pointer ${
                      speciesStyle === 'photorealistic-field'
                        ? 'bg-emerald-950/80 border-emerald-400 text-emerald-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    📷 Nature Macro Photo
                    <span className="block text-[9px] text-slate-500 font-normal">
                      Field Macro Lens (3:4)
                    </span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setSurfaceStyle('landscape-16-9')}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition text-left cursor-pointer ${
                      surfaceStyle === 'landscape-16-9'
                        ? 'bg-sky-950/80 border-sky-400 text-sky-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    🌄 Wide Vista (16:9)
                    <span className="block text-[9px] text-slate-500 font-normal">
                      Cinematic Horizon Vista
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSurfaceStyle('first-person-4-3')}
                    className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold border transition text-left cursor-pointer ${
                      surfaceStyle === 'first-person-4-3'
                        ? 'bg-amber-950/80 border-amber-400 text-amber-200'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    🔭 Rover Field View (4:3)
                    <span className="block text-[9px] text-slate-500 font-normal">
                      First-Person Surface Ground
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Server Provider & Quota Posture */}
            <div className="flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-slate-400 text-[10px] uppercase font-bold tracking-wider flex items-center gap-1">
                  <Server className="w-3 h-3 text-sky-400" />
                  Server Pipeline &amp; Quota
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[9px] font-bold border ${
                    isSandbox
                      ? 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                      : 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                  }`}
                >
                  {isSandbox ? 'Sandbox Preview Mode' : 'Live Vault Provider'}
                </span>
              </div>

              <div className="bg-slate-950 border border-slate-800 rounded-lg p-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[10.5px]">
                  <span className="text-slate-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>
                      {activeModelOption?.label ||
                        (isFlux ? 'FLUX.1 [schnell]' : 'Google Imagen 3')}
                    </span>
                  </span>
                  <span className="text-slate-400">
                    ~${(activeModelOption?.estimatedCostUsd ?? (isFlux ? 0.003 : 0.03)).toFixed(3)}/img
                  </span>
                </div>

                {quota ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[9.5px] text-slate-400">
                      <span>
                        Units: <strong className="text-slate-200">{quota.remainingUnits}</strong>/{quota.limitUnits} left
                      </span>
                      <span>
                        Budget: <strong className="text-slate-200">${quota.spentUsd.toFixed(2)}</strong>/${quota.budgetCapUsd.toFixed(2)} ({quota.budgetState})
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-900 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          quota.budgetState === 'blocked'
                            ? 'bg-rose-500'
                            : quota.budgetState === 'warn' || quota.budgetState === 'throttle'
                            ? 'bg-amber-400'
                            : 'bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.max(0, quota.usedPct))}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="text-[9.5px] text-slate-500">
                    Credentials are vaulted on the Go backend (zero browser API keys).
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Aspect Ratio Selector */}
          <div className="flex items-center gap-2 flex-wrap text-xs">
            <span className="text-slate-400 text-[10px] uppercase font-bold tracking-wider mr-1">
              Aspect Ratio:
            </span>
            {(['1:1', '16:9', '4:3', '3:4', '9:16'] as const).map((ratio) => (
              <button
                key={ratio}
                type="button"
                onClick={() => setAspectRatio(ratio)}
                className={`px-2 py-1 rounded text-xs font-bold border transition cursor-pointer ${
                  aspectRatio === ratio
                    ? isFlux
                      ? 'bg-amber-500 border-amber-400 text-slate-950'
                      : 'bg-sky-600 border-sky-400 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                {ratio}
              </button>
            ))}
          </div>

          {/* Prompt Construction Box */}
          <div className="bg-[#111726] p-3 rounded-xl border border-slate-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider flex items-center gap-1.5">
                {isFlux ? (
                  <Zap className="w-3 h-3 text-amber-400" />
                ) : (
                  <Sparkles className="w-3 h-3 text-sky-400" />
                )}
                Server-Synthesized Prompt (Editable)
                {isPreviewLoading && <span className="text-sky-400 animate-pulse">syncing...</span>}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void fetchPromptPreview()}
                  className="text-[10px] text-slate-400 hover:text-slate-200 flex items-center gap-1 hover:underline cursor-pointer"
                  title="Reset prompt via server preview"
                >
                  <RefreshCw className="w-2.5 h-2.5" />
                  Reset
                </button>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="text-[10px] text-amber-400 hover:text-amber-300 flex items-center gap-1 font-bold hover:underline cursor-pointer"
                >
                  {copiedPrompt ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  {copiedPrompt ? 'Copied!' : 'Copy Prompt'}
                </button>
              </div>
            </div>

            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              className="w-full bg-slate-950 border border-slate-700/80 focus:border-amber-400 rounded-lg p-2.5 text-[11px] leading-relaxed text-slate-200 font-mono resize-y focus:outline-none custom-scrollbar"
            />
          </div>

          {/* Error Banner */}
          {errorMsg && (
            <div className="bg-rose-950/40 border border-rose-600/70 p-3 rounded-xl flex items-start gap-2.5 text-rose-300 text-xs">
              <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-1">
                <b className="font-bold block">Generation Error</b>
                <p className="text-[11px] leading-relaxed text-rose-200/90">{errorMsg}</p>
              </div>
            </div>
          )}

          {/* Center Stage: Image Display Area */}
          <div className="relative min-h-[300px] max-h-[500px] bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-center overflow-hidden group">
            {isLoading ? (
              <div className="flex flex-col items-center gap-3 p-6 text-center">
                <div className="relative w-12 h-12">
                  <div
                    className={`absolute inset-0 rounded-full border-2 animate-ping ${
                      isFlux ? 'border-amber-500/20' : 'border-sky-500/20'
                    }`}
                  />
                  <div
                    className={`w-12 h-12 rounded-full border-2 border-t-transparent animate-spin ${
                      isFlux ? 'border-amber-400' : 'border-sky-400'
                    }`}
                  />
                </div>
                <div className="space-y-1">
                  <b className="text-white text-sm block">
                    {isFlux ? 'Synthesizing with FLUX.1 [schnell]...' : 'Synthesizing with Imagen 3...'}
                  </b>
                  <p className="text-[11px] text-slate-400">
                    Dispatching request through server-managed AI Media Gateway...
                  </p>
                </div>
              </div>
            ) : result ? (
              <div className="relative w-full h-full flex items-center justify-center p-2 bg-black/40">
                <img
                  src={result.imageUrl}
                  alt={prompt}
                  className="max-h-[460px] max-w-full rounded-lg object-contain shadow-2xl border border-slate-800"
                />
                <div className="absolute top-4 right-4 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="p-2 rounded-lg bg-black/70 hover:bg-black/90 border border-white/20 text-white backdrop-blur transition cursor-pointer shadow-lg flex items-center gap-1.5 text-xs font-bold"
                  >
                    <Download className="w-3.5 h-3.5 text-amber-400" />
                    <span>Download</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsFullscreen(true)}
                    className="p-2 rounded-lg bg-black/70 hover:bg-black/90 border border-white/20 text-white backdrop-blur transition cursor-pointer shadow-lg"
                    title="View Fullscreen"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="absolute bottom-4 left-4 px-2.5 py-1 rounded bg-black/75 backdrop-blur border border-white/10 text-[10px] text-slate-300">
                  ✨ {result.cached ? 'Cached' : `Generated in ${(result.durationMs / 1000).toFixed(1)}s`} via{' '}
                  {result.provider || result.model}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center p-6 text-center space-y-3">
                {isSpecies ? (
                  <div className="w-28 h-28 opacity-60">
                    <BotanicalSpecimenPlate
                      species={target.species}
                      size="card"
                      interactive={false}
                    />
                  </div>
                ) : (
                  <div
                    className={`w-16 h-16 rounded-2xl flex items-center justify-center ${
                      isFlux
                        ? 'bg-amber-950/40 border border-amber-500/30 text-amber-400'
                        : 'bg-sky-950/40 border border-sky-500/30 text-sky-400'
                    }`}
                  >
                    <ImageIcon className="w-8 h-8 opacity-60" />
                  </div>
                )}
                <div className="space-y-1 max-w-sm">
                  <b className="text-white text-xs block">Ready to Synthesize</b>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Generate high-fidelity artwork of this{' '}
                    {isSpecies ? 'alien specimen' : 'planetary landscape'} via the server-managed{' '}
                    <strong className="text-slate-200">
                      {isFlux ? 'FLUX.1 [schnell]' : 'Google Imagen 3'}
                    </strong>{' '}
                    pipeline.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Action Bar */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-800 bg-[#0f1524]">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span className="text-emerald-400 flex items-center gap-1 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              Server-Managed Auth &amp; Quota
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white font-semibold transition cursor-pointer"
            >
              Close
            </button>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={isLoading || !prompt.trim() || isQuotaBlocked}
              className={`px-4 py-1.5 rounded-lg font-bold text-white shadow-lg transition flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                isFlux
                  ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:brightness-110 active:scale-95 shadow-amber-500/20 text-slate-950 font-extrabold'
                  : 'bg-gradient-to-r from-indigo-600 via-sky-600 to-emerald-600 hover:brightness-110 active:scale-95 shadow-sky-600/20'
              }`}
            >
              {isLoading ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>Synthesizing...</span>
                </>
              ) : (
                <>
                  {isFlux ? (
                    <Zap className="w-3.5 h-3.5 text-slate-950 fill-current" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  )}
                  <span>{isFlux ? 'Generate with FLUX.1 [schnell]' : 'Generate with Imagen 3'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {isFullscreen && result && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex items-center justify-center p-4 cursor-zoom-out"
          onClick={() => setIsFullscreen(false)}
        >
          <img
            src={result.imageUrl}
            alt={prompt}
            className="max-h-[96vh] max-w-[96vw] object-contain rounded-lg shadow-2xl"
          />
          <button
            type="button"
            onClick={() => setIsFullscreen(false)}
            className="absolute top-6 right-6 p-2 rounded-full bg-black/60 border border-white/20 text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  );
};
