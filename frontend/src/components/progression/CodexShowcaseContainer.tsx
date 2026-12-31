import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  cellDesignerApi,
  type LoadoutRecord,
  type ShowcaseItem,
  type ShowcaseKind,
} from '../../core/api/cellDesignerApi';
import { isApiError } from '../../core/api/client';
import { useSession } from '../../core/api/useSession';
import { toast } from '../ui';
import { CodexShowcaseTab, type ShowcaseFilter } from './CodexShowcaseTab';
import type { CodexRarity, ShowcaseItemSummary, ShowcaseItemType } from './types';

export interface CodexShowcaseContainerProps {
  className?: string;
  onRemixed?: (loadout: LoadoutRecord) => void;
}

const VALID_RARITIES = new Set<CodexRarity>(['common', 'uncommon', 'rare', 'exotic', 'legendary']);

function normalizeShowcaseItem(raw: ShowcaseItem): ShowcaseItemSummary {
  const kind = (raw.kind || raw.itemType || 'cell_design') as ShowcaseItemType;
  const rarity = raw.rarity && VALID_RARITIES.has(raw.rarity) ? raw.rarity : 'common';
  return {
    id: raw.id,
    itemType: kind,
    title: raw.title,
    subtitle: raw.subtitle ?? (raw.solvent ? `${raw.solvent} solvent` : undefined),
    creatorDisplayName: raw.creatorDisplayName || 'Explorer',
    rarity,
    remixCount: Number.isFinite(raw.remixCount) ? raw.remixCount : 0,
    publishedAt: raw.publishedAt ?? raw.updatedAt,
  };
}

/**
 * Data-wired wrapper around `CodexShowcaseTab` using `cellDesignerApi.listShowcase`
 * and one-click `remixLoadout` mutation with toast feedback.
 */
export function CodexShowcaseContainer({ className, onRemixed }: CodexShowcaseContainerProps) {
  const { isAuthenticated } = useSession();
  const qc = useQueryClient();

  const [filterKind, setFilterKind] = useState<ShowcaseKind>('all');
  const [filterQuery, setFilterQuery] = useState('');
  const [remixingId, setRemixingId] = useState<string | null>(null);

  const showcaseQuery = useQuery({
    queryKey: ['celldesigner', 'showcase', filterKind, filterQuery],
    queryFn: () =>
      cellDesignerApi.listShowcase({
        kind: filterKind,
        q: filterQuery.trim() || undefined,
      }),
    enabled: isAuthenticated,
    staleTime: 30_000,
  });

  const items = useMemo(
    () => (showcaseQuery.data?.items ?? []).map(normalizeShowcaseItem),
    [showcaseQuery.data]
  );

  const remixMutation = useMutation({
    mutationFn: (id: string) => cellDesignerApi.remixLoadout(id),
    onSuccess: (loadout) => {
      void qc.invalidateQueries({ queryKey: ['celldesigner', 'showcase'] });
      void qc.invalidateQueries({ queryKey: ['celldesigner', 'loadouts'] });
      toast({
        tone: 'ok',
        title: `Remixed "${loadout.name}" into your lab`,
        description: 'Open Cell Designer to customize and evolve it.',
      });
      onRemixed?.(loadout);
    },
    onError: (err) => {
      toast({
        tone: 'danger',
        title: 'Could not remix creation',
        description: isApiError(err) ? err.message : undefined,
      });
    },
    onSettled: () => setRemixingId(null),
  });

  const handleFiltersChange = useCallback(
    (next: { type: ShowcaseFilter; query: string }) => {
      setFilterKind(next.type);
      setFilterQuery(next.query);
    },
    []
  );

  const handleRemix = useCallback(
    (item: ShowcaseItemSummary) => {
      if (!isAuthenticated) {
        toast({ tone: 'neutral', title: 'Sign in to remix creations into your lab' });
        return;
      }
      if (item.itemType !== 'cell_design') {
        toast({
          tone: 'neutral',
          title: `"${item.title}" preview noted`,
          description: 'Direct lab remix is currently available for cell designs.',
        });
        return;
      }
      setRemixingId(item.id);
      remixMutation.mutate(item.id);
    },
    [isAuthenticated, remixMutation]
  );

  return (
    <CodexShowcaseTab
      items={items}
      onRemix={handleRemix}
      remixingId={remixingId}
      isLoading={showcaseQuery.isLoading}
      onFiltersChange={handleFiltersChange}
      className={className}
    />
  );
}
