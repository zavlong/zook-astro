import { Crown } from 'lucide-react';
import { Badge } from '../ui';
import type { BadgeTone } from '../ui';
import type { SelectOption } from '../ui';
import type { CodexRarity } from './types';

/**
 * Rarity ladder stays inside the two optics: neutral → ice cyan → solar amber.
 * Legendary is the only soft solar fill with a glowing dot.
 */
const RARITY: Record<CodexRarity, { label: string; tone: BadgeTone; variant: 'outline' | 'soft'; dot: boolean }> = {
  common: { label: 'Common', tone: 'neutral', variant: 'outline', dot: false },
  uncommon: { label: 'Uncommon', tone: 'signal', variant: 'outline', dot: false },
  rare: { label: 'Rare', tone: 'signal', variant: 'soft', dot: true },
  exotic: { label: 'Exotic', tone: 'accent', variant: 'outline', dot: true },
  legendary: { label: 'Legendary', tone: 'accent', variant: 'soft', dot: true },
};

export const RARITY_ORDER: CodexRarity[] = ['common', 'uncommon', 'rare', 'exotic', 'legendary'];

export type RarityFilter = CodexRarity | 'all';

export const RARITY_FILTER_OPTIONS: SelectOption<RarityFilter>[] = [
  { value: 'all', label: 'All rarities' },
  ...RARITY_ORDER.map((r) => ({ value: r, label: RARITY[r].label })),
];

export interface RarityBadgeProps {
  rarity: CodexRarity;
  className?: string;
}

export function RarityBadge({ rarity, className }: RarityBadgeProps) {
  const r = RARITY[rarity];
  return (
    <Badge tone={r.tone} variant={r.variant} dot={r.dot} className={className}>
      {r.label}
    </Badge>
  );
}

/** Solar badge crediting the permanent First-Discoverer of a body / specimen. */
export function FirstDiscovererBadge({ className }: { className?: string }) {
  return (
    <Badge tone="accent" variant="soft" className={className} title="You were the first explorer to log this">
      <Crown aria-hidden className="size-3" />
      First Discoverer
    </Badge>
  );
}
