import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ExplorerUnlock } from '../../core/api/unlocksApi';
import { CELL_UNLOCK_CATALOG, CellUnlockBadges } from './CellUnlockBadges';

const EARNED: ExplorerUnlock[] = [
  {
    id: 'u-1',
    userId: 'usr-1',
    unlockType: 'solvent',
    unlockKey: 'ammonia',
    unlockedAt: '2026-12-30T00:00:00Z',
  },
  {
    id: 'u-2',
    userId: 'usr-1',
    unlockType: 'biochem_trait',
    unlockKey: 'piezophile_membrane',
    unlockedAt: '2026-12-30T01:00:00Z',
  },
];

describe('CellUnlockBadges', () => {
  it('renders all 7 catalog badges with earned vs locked states and hints', () => {
    const html = renderToStaticMarkup(<CellUnlockBadges unlocks={EARNED} />);

    expect(html).toContain('2/7');
    for (const spec of CELL_UNLOCK_CATALOG) {
      expect(html).toContain(`data-unlock-key="${spec.fullKey}"`);
      expect(html).toContain(spec.label);
    }

    expect(html).toContain('data-unlock-key="solvent:ammonia" data-unlock-state="earned"');
    expect(html).toContain(
      'data-unlock-key="biochem_trait:piezophile_membrane" data-unlock-state="earned"'
    );
    expect(html).toContain('data-unlock-key="solvent:methane" data-unlock-state="locked"');
    expect(html).toContain(
      'data-unlock-key="biochem_trait:radiotrophic_melanin" data-unlock-state="locked"'
    );
    expect(html).toContain(
      'data-unlock-key="organelle:bioluminescent_vesicle" data-unlock-state="locked"'
    );
    expect(html).toContain(
      'data-unlock-key="pigment:infrared_chlorophyll" data-unlock-state="locked"'
    );
    expect(html).toContain(
      'data-unlock-key="biochem_trait:antifreeze_glycoprotein" data-unlock-state="locked"'
    );
  });

  it('merges server catalog titles/hints and shows 0/7 when empty', () => {
    const html = renderToStaticMarkup(
      <CellUnlockBadges
        unlocks={[]}
        catalog={[
          {
            unlockType: 'solvent',
            unlockKey: 'methane',
            title: 'Liquid Methane',
            requirement: 'Survey a Titan-class hydrocarbon world',
          },
        ]}
      />
    );

    expect(html).toContain('0/7');
    expect(html).toContain('Liquid Methane');
    expect(html).toContain('Survey a Titan-class hydrocarbon world');
    expect(html).not.toContain('data-unlock-state="earned"');
  });
});
