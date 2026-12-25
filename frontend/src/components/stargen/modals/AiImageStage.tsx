/**
 * Center image stage & fullscreen preview for AiImageGenModal.
 */

import React from 'react';
import { Download, Image as ImageIcon, Maximize2, RefreshCw, X } from 'lucide-react';
import type { AiImageModel, AiImageResult } from '../../../core/api/aiMediaApi';
import { Badge, Button } from '../../ui';
import { BotanicalSpecimenPlate } from '../surface/BotanicalSpecimenPlate';
import type { AiImageTarget } from './aiImageGenTypes';

interface AiImageStageProps {
  target: AiImageTarget;
  selectedModel: AiImageModel;
  prompt: string;
  isLoading: boolean;
  result: AiImageResult | null;
  isFullscreen: boolean;
  onSetFullscreen: (open: boolean) => void;
  onDownload: () => void;
}

export const AiImageStage: React.FC<AiImageStageProps> = ({
  target,
  selectedModel,
  prompt,
  isLoading,
  result,
  isFullscreen,
  onSetFullscreen,
  onDownload,
}) => {
  const isSpecies = target.type === 'species';
  const modelLabel =
    selectedModel === 'flux-schnell' ? 'FLUX.1 [schnell]' : 'Google Imagen 3';

  return (
    <>
      <div className="relative min-h-[280px] max-h-[460px] bg-canvas rounded-md border border-line flex items-center justify-center overflow-hidden">
        {isLoading ? (
          <div className="flex flex-col items-center gap-3 p-6 text-center">
            <RefreshCw className="size-7 text-accent animate-spin" />
            <div className="space-y-1">
              <div className="text-[13px] font-semibold text-ink">
                Synthesizing with {modelLabel}
              </div>
              <p className="text-[12px] text-ink-2">
                Dispatching request through server-managed AI Media Gateway...
              </p>
            </div>
          </div>
        ) : result ? (
          <div className="relative w-full h-full flex items-center justify-center p-3 bg-canvas">
            <img
              src={result.imageUrl}
              alt={prompt}
              className="max-h-[420px] max-w-full rounded-sm object-contain border border-line"
            />
            <div className="absolute top-3 right-3 flex items-center gap-1.5">
              <Button
                variant="secondary"
                size="sm"
                onClick={onDownload}
                className="bg-overlay backdrop-blur-md"
              >
                <Download className="size-3.5 text-accent" />
                <span>Download</span>
              </Button>
              <Button
                variant="secondary"
                size="sm"
                iconOnly
                aria-label="View fullscreen"
                onClick={() => onSetFullscreen(true)}
                className="bg-overlay backdrop-blur-md"
              >
                <Maximize2 className="size-3.5" />
              </Button>
            </div>
            <div className="absolute bottom-3 left-3">
              <Badge tone="neutral" variant="outline" className="bg-overlay backdrop-blur-md">
                <span className="zk-num">
                  {result.cached
                    ? 'Cached'
                    : `${(result.durationMs / 1000).toFixed(1)}s`}{' '}
                  &middot; {result.provider || result.model}
                </span>
              </Badge>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center p-6 text-center space-y-3">
            {isSpecies ? (
              <div className="w-28 h-28 opacity-75">
                <BotanicalSpecimenPlate
                  species={target.species}
                  size="card"
                  interactive={false}
                />
              </div>
            ) : (
              <div className="w-12 h-12 rounded-md border border-line-strong bg-surface-2 flex items-center justify-center text-accent">
                <ImageIcon className="size-6 opacity-80" />
              </div>
            )}
            <div className="space-y-1 max-w-sm">
              <div className="text-[13px] font-semibold text-ink">Ready to synthesize</div>
              <p className="text-[12px] text-ink-2 leading-relaxed">
                Generate high-resolution artwork of this{' '}
                {isSpecies ? 'specimen' : 'planetary landscape'} via the server-managed{' '}
                <strong className="text-ink">{modelLabel}</strong> pipeline.
              </p>
            </div>
          </div>
        )}
      </div>

      {isFullscreen && result && (
        <div
          className="fixed inset-0 z-[80] bg-canvas/95 flex items-center justify-center p-4 cursor-zoom-out"
          onClick={() => onSetFullscreen(false)}
        >
          <img
            src={result.imageUrl}
            alt={prompt}
            className="max-h-[94vh] max-w-[94vw] object-contain rounded-md border border-line-strong"
          />
          <button
            type="button"
            onClick={() => onSetFullscreen(false)}
            aria-label="Exit fullscreen"
            className="absolute top-5 right-5 size-9 grid place-items-center rounded-sm bg-surface-2 border border-line-strong text-ink cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
    </>
  );
};
