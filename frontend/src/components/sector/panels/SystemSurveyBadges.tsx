import { Crown, Radar } from 'lucide-react';
import type { SurveyTier } from '../../../core/api/progressionApi';
import { Badge, type BadgeTone } from '../../ui';

const TIER_META: Record<SurveyTier, { label: string; tone: BadgeTone; variant: 'outline' | 'soft' }> = {
  visited: { label: 'Visited', tone: 'neutral', variant: 'outline' },
  scanned: { label: 'Scanned', tone: 'signal', variant: 'outline' },
  surveyed: { label: 'Surveyed', tone: 'signal', variant: 'soft' },
  prospected: { label: 'Prospected', tone: 'accent', variant: 'soft' },
};

export interface SystemSurveyBadgesProps {
  surveyTier?: SurveyTier | null;
  isFirstDiscoverer?: boolean;
  firstDiscovererName?: string | null;
}

/** Compact Survey Tier & First-Discoverer badges for SectorSystemInspector. */
export function SystemSurveyBadges({
  surveyTier,
  isFirstDiscoverer = false,
  firstDiscovererName,
}: SystemSurveyBadgesProps) {
  if (!surveyTier && !isFirstDiscoverer && !firstDiscovererName) return null;
  const tier = surveyTier ? TIER_META[surveyTier] : null;

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {tier && (
        <Badge tone={tier.tone} variant={tier.variant} title={`Survey tier: ${tier.label}`}>
          <Radar aria-hidden className="size-3" />
          {tier.label}
        </Badge>
      )}
      {isFirstDiscoverer ? (
        <Badge tone="accent" variant="soft" title="You hold permanent First-Discoverer credit for this system">
          <Crown aria-hidden className="size-3" />
          First Discoverer
        </Badge>
      ) : firstDiscovererName ? (
        <Badge tone="neutral" variant="outline" title={`First discovered by ${firstDiscovererName}`}>
          <Crown aria-hidden className="size-3 text-accent" />
          Charted by {firstDiscovererName}
        </Badge>
      ) : null}
    </div>
  );
}
