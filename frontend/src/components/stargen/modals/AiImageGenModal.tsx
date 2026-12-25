/**
 * Zook Astro — Server-Managed AI Specimen & Surface Synthesis Dialog
 *
 * Wired 100% through `aiMediaApi` with zero client API keys.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Camera,
  Check,
  Compass,
  Copy,
  Mountain,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Zap,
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
import { Badge, Button, Dialog, Tabs } from '../../ui';
import {
  type AiImageTarget,
  buildFallbackPrompt,
  buildPromptPreviewRequest,
  getFallbackAspectRatio,
} from './aiImageGenTypes';
import { AiImageStage } from './AiImageStage';

export type { AiImageTarget } from './aiImageGenTypes';

interface AiImageGenModalProps {
  target: AiImageTarget | null;
  isOpen: boolean;
  onClose: () => void;
}

const ASPECT_RATIOS: AiAspectRatio[] = ['1:1', '16:9', '4:3', '3:4', '9:16'];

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
      const req = buildPromptPreviewRequest(target, speciesStyle, surfaceStyle);
      const preview = await aiMediaApi.previewPrompt(req);
      setPrompt(preview.prompt);
      setAspectRatio(preview.recommendedAspectRatio);
    } catch {
      setPrompt(buildFallbackPrompt(target, speciesStyle, surfaceStyle));
      setAspectRatio(getFallbackAspectRatio(target, speciesStyle, surfaceStyle));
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
    ? `Specimen Synthesis · ${target.species.commonName}`
    : `Surface Synthesis · ${target.planetName}`;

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
    <Dialog
      open={isOpen}
      onClose={onClose}
      width={880}
      title={
        <div className="flex items-center gap-2.5 flex-wrap">
          <span>{modalTitle}</span>
          <Tabs
            aria-label="Image synthesis model"
            variant="segmented"
            value={selectedModel}
            onChange={(m) => {
              setSelectedModel(m);
              setErrorMsg(null);
            }}
            items={[
              {
                id: 'flux-schnell',
                label: 'FLUX.1 [schnell]',
                icon: <Zap className="size-3.5" />,
              },
              {
                id: 'imagen-3',
                label: 'Imagen 3',
                icon: <Sparkles className="size-3.5" />,
              },
            ]}
          />
        </div>
      }
      description="Server-managed neural synthesis · Prompts and outputs cached via Zook Astro API"
      footer={
        <div className="w-full flex items-center justify-between gap-3">
          <span className="text-[11px] text-ink-2 flex items-center gap-1.5">
            <ShieldCheck className="size-3.5 text-ok" />
            Server-managed auth &amp; quota (zero client API keys)
          </span>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button
              variant="primary"
              onClick={handleGenerate}
              disabled={isLoading || !prompt.trim() || isQuotaBlocked}
              loading={isLoading}
              icon={
                isFlux ? <Zap className="size-3.5" /> : <Sparkles className="size-3.5" />
              }
            >
              {isLoading
                ? 'Synthesizing...'
                : isFlux
                  ? 'Generate with FLUX.1'
                  : 'Generate with Imagen 3'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4 pt-1">
        {/* Style Selector & Server Quota */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pb-4 border-b border-line">
          <div className="space-y-2">
            <span className="zk-label block">Rendering Aesthetic &amp; Framing</span>
            {isSpecies ? (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSpeciesStyle('botanical-plate')}
                  className={`p-2.5 rounded-sm border text-left transition cursor-pointer ${
                    speciesStyle === 'botanical-plate'
                      ? 'bg-accent-soft border-accent text-ink'
                      : 'bg-surface-2 border-line text-ink-2 hover:text-ink'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-[12px] font-medium">
                    <BookOpen className="size-3.5 text-accent" />
                    Botanical Plate
                  </span>
                  <span className="block text-[11px] text-ink-3 mt-0.5 zk-num">
                    Archival Monograph (1:1)
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSpeciesStyle('photorealistic-field')}
                  className={`p-2.5 rounded-sm border text-left transition cursor-pointer ${
                    speciesStyle === 'photorealistic-field'
                      ? 'bg-accent-soft border-accent text-ink'
                      : 'bg-surface-2 border-line text-ink-2 hover:text-ink'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-[12px] font-medium">
                    <Camera className="size-3.5 text-accent" />
                    Nature Macro
                  </span>
                  <span className="block text-[11px] text-ink-3 mt-0.5 zk-num">
                    Field Macro Lens (3:4)
                  </span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSurfaceStyle('landscape-16-9')}
                  className={`p-2.5 rounded-sm border text-left transition cursor-pointer ${
                    surfaceStyle === 'landscape-16-9'
                      ? 'bg-accent-soft border-accent text-ink'
                      : 'bg-surface-2 border-line text-ink-2 hover:text-ink'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-[12px] font-medium">
                    <Mountain className="size-3.5 text-accent" />
                    Wide Vista
                  </span>
                  <span className="block text-[11px] text-ink-3 mt-0.5 zk-num">
                    Horizon Panorama (16:9)
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setSurfaceStyle('first-person-4-3')}
                  className={`p-2.5 rounded-sm border text-left transition cursor-pointer ${
                    surfaceStyle === 'first-person-4-3'
                      ? 'bg-accent-soft border-accent text-ink'
                      : 'bg-surface-2 border-line text-ink-2 hover:text-ink'
                  }`}
                >
                  <span className="flex items-center gap-1.5 text-[12px] font-medium">
                    <Compass className="size-3.5 text-accent" />
                    Rover Field View
                  </span>
                  <span className="block text-[11px] text-ink-3 mt-0.5 zk-num">
                    First-Person Ground (4:3)
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="zk-label flex items-center gap-1">
                <Server className="size-3 text-signal" />
                Server Pipeline &amp; Quota
              </span>
              <Badge tone={isSandbox ? 'warn' : 'ok'} dot>
                {isSandbox ? 'Sandbox Preview' : 'Live Vault Provider'}
              </Badge>
            </div>
            <div className="bg-surface-2 border border-line rounded-sm p-2.5 space-y-2">
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-ink flex items-center gap-1.5 font-medium">
                  <ShieldCheck className="size-3.5 text-ok" />
                  {activeModelOption?.label ||
                    (isFlux ? 'FLUX.1 [schnell]' : 'Google Imagen 3')}
                </span>
                <span className="zk-num text-ink-2">
                  ~${(activeModelOption?.estimatedCostUsd ?? (isFlux ? 0.003 : 0.03)).toFixed(3)}/img
                </span>
              </div>
              {quota ? (
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-ink-2 zk-num">
                    <span>
                      Units: <strong className="text-ink">{quota.remainingUnits}</strong>/{quota.limitUnits}
                    </span>
                    <span>
                      Budget: <strong className="text-ink">${quota.spentUsd.toFixed(2)}</strong>/${quota.budgetCapUsd.toFixed(2)} ({quota.budgetState})
                    </span>
                  </div>
                  <div className="h-1.5 bg-surface-3 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        quota.budgetState === 'blocked'
                          ? 'bg-danger'
                          : quota.budgetState === 'warn' || quota.budgetState === 'throttle'
                            ? 'bg-warn'
                            : 'bg-ok'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, quota.usedPct))}%` }}
                    />
                  </div>
                </div>
              ) : (
                <p className="text-[11px] text-ink-3">
                  Credentials are vaulted on the Go backend.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Aspect Ratio Selector */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="zk-label mr-2">Aspect Ratio</span>
          {ASPECT_RATIOS.map((ratio) => (
            <Button
              key={ratio}
              size="xs"
              variant={aspectRatio === ratio ? 'accent' : 'secondary'}
              aria-pressed={aspectRatio === ratio}
              onClick={() => setAspectRatio(ratio)}
              className="zk-num"
            >
              {ratio}
            </Button>
          ))}
        </div>

        {/* Prompt Editor */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="zk-label flex items-center gap-1.5">
              Server-Synthesized Prompt
              {isPreviewLoading && <span className="text-signal">syncing...</span>}
            </span>
            <div className="flex items-center gap-2">
              <Button
                variant="ghost"
                size="xs"
                onClick={() => void fetchPromptPreview()}
                icon={<RefreshCw className="size-3" />}
              >
                Reset
              </Button>
              <Button
                variant="ghost"
                size="xs"
                onClick={handleCopyPrompt}
                icon={copiedPrompt ? <Check className="size-3 text-ok" /> : <Copy className="size-3" />}
              >
                {copiedPrompt ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={3}
            className="w-full bg-surface-2 border border-line focus:border-accent rounded-sm p-2.5 text-[12px] leading-relaxed text-ink font-mono resize-y focus:outline-none"
          />
        </div>

        {errorMsg && (
          <div className="bg-danger/10 border border-danger/40 p-3 rounded-sm flex items-start gap-2.5 text-danger text-[12px]">
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
            <div>
              <strong className="font-semibold block">Generation Error</strong>
              <p className="text-ink-2 mt-0.5">{errorMsg}</p>
            </div>
          </div>
        )}

        <AiImageStage
          target={target}
          selectedModel={selectedModel}
          prompt={prompt}
          isLoading={isLoading}
          result={result}
          isFullscreen={isFullscreen}
          onSetFullscreen={setIsFullscreen}
          onDownload={handleDownload}
        />
      </div>
    </Dialog>
  );
};
