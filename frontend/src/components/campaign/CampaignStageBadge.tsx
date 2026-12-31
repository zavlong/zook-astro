import { Microscope, Rocket, Telescope } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Badge } from '../ui';
import type { CampaignStage } from './types';

export interface CampaignStageMeta {
  label: string;
  tagline: string;
  description: string;
  Icon: LucideIcon;
}

/** Display metadata for the three campaign modes (labels/copy only). */
export const CAMPAIGN_STAGE_META: Record<CampaignStage, CampaignStageMeta> = {
  observatory: {
    label: 'Observatory',
    tagline: 'Freeform exploration',
    description: 'Scan, chart and log the Codex at your own pace. Zero 4X pressure, no treasury, no turns.',
    Icon: Telescope,
  },
  space: {
    label: 'Space Stage',
    tagline: '4X empire campaign',
    description: 'Claim systems, found colonies and run a six-resource economy on a stardate clock. Solo or multiplayer.',
    Icon: Rocket,
  },
  cell: {
    label: 'Cell Stage',
    tagline: 'Planet-seeded evolution',
    description: "Evolve cellular life under a real world's solvent, temperature, pressure and stellar radiation.",
    Icon: Microscope,
  },
};

export const CAMPAIGN_STAGE_ORDER: CampaignStage[] = ['observatory', 'space', 'cell'];

export interface CampaignStageBadgeProps {
  stage: CampaignStage;
  /** Current / active stage glows solar. */
  current?: boolean;
  className?: string;
}

export function CampaignStageBadge({ stage, current = false, className }: CampaignStageBadgeProps) {
  return (
    <Badge
      tone={current ? 'accent' : 'signal'}
      variant={current ? 'soft' : 'outline'}
      dot
      className={className}
    >
      {CAMPAIGN_STAGE_META[stage].label}
    </Badge>
  );
}
