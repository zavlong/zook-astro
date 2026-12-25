import { apiClient } from './client';
import type { SpecimenSpecies } from '../data/botanicalSpecimenData';

export type SpeciesImageStyle = 'botanical-plate' | 'photorealistic-field';
export type SurfaceImageStyle = 'landscape-16-9' | 'first-person-4-3' | 'orbital-panoramic';
export type AiImageModel = 'flux-schnell' | 'imagen-3';
export type AiAspectRatio = '1:1' | '16:9' | '4:3' | '3:4' | '9:16';

export interface SpeciesPromptParams {
  species: SpecimenSpecies;
  planetName?: string;
  starTeff?: number;
  gravityG?: number;
  pressureBar?: number | null;
  solventKey?: string;
  style?: SpeciesImageStyle;
}

export interface SurfacePromptParams {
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
  style?: SurfaceImageStyle;
}

export interface AiModelOption {
  id: AiImageModel;
  label: string;
  defaultProvider: string;
  liveConfigured: boolean;
  mode: 'live' | 'sandbox-mock';
  estimatedCostUsd: number;
  aspectRatios: AiAspectRatio[];
}

export interface AiQuotaStatus {
  subjectId: string;
  orgId?: string;
  userId?: string;
  limitUnits: number;
  usedUnits: number;
  reservedUnits: number;
  remainingUnits: number;
  budgetCapUsd: number;
  spentUsd: number;
  reservedUsd: number;
  remainingUsd: number;
  usedPct: number;
  budgetState: 'ok' | 'warn' | 'throttle' | 'blocked';
  throttleDelayMs: number;
  updatedAt: string;
}

export interface AiMediaConfigResponse {
  defaultModel: AiImageModel;
  sandboxMode: boolean;
  models: AiModelOption[];
  quota?: AiQuotaStatus;
}

export interface PromptPreviewRequest {
  kind: 'species' | 'surface';
  species?: SpeciesPromptParams;
  surface?: SurfacePromptParams;
}

export interface PromptPreviewResponse {
  kind: 'species' | 'surface';
  style: string;
  prompt: string;
  recommendedAspectRatio: AiAspectRatio;
}

export interface GenerateAiMediaRequest {
  prompt?: string;
  kind?: 'species' | 'surface';
  species?: SpeciesPromptParams;
  surface?: SurfacePromptParams;
  model?: AiImageModel;
  aspectRatio?: AiAspectRatio;
  outputMimeType?: 'image/jpeg' | 'image/png';
  idempotencyKey?: string;
}

export interface AiImageResult {
  id: string;
  cacheKey: string;
  imageUrl: string;
  mimeType: string;
  prompt: string;
  model: AiImageModel;
  provider: string;
  aspectRatio: AiAspectRatio;
  durationMs: number;
  cached: boolean;
  costUsd: number;
  createdAt: string;
}

export interface AiMediaHistoryResponse {
  items: Array<{
    id: string;
    cacheKey: string;
    model: AiImageModel;
    provider: string;
    prompt: string;
    aspectRatio: AiAspectRatio;
    mimeType: string;
    imageUrl: string;
    durationMs: number;
    createdAt: string;
  }>;
  count: number;
}

export const aiMediaApi = {
  getConfig: (): Promise<AiMediaConfigResponse> =>
    apiClient.get<AiMediaConfigResponse>('/ai-media/config', { ignoreUnauthorized: true }),

  previewPrompt: (req: PromptPreviewRequest): Promise<PromptPreviewResponse> =>
    apiClient.post<PromptPreviewResponse>('/ai-media/prompt-preview', req),

  generateImage: (req: GenerateAiMediaRequest): Promise<AiImageResult> =>
    apiClient.post<AiImageResult>('/ai-media/generate', req),

  listHistory: (limit = 25): Promise<AiMediaHistoryResponse> =>
    apiClient.get<AiMediaHistoryResponse>('/ai-media/history', { query: { limit } }),
};

export function downloadDataUrlAsFile(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const success = document.execCommand('copy');
    document.body.removeChild(textarea);
    return success;
  }
}
