import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { SpawnedColony } from '../../../core/economy';
import { ColonyEfficiencyBar } from './ColonyEfficiencyBar';

const SAMPLE_COLONY: SpawnedColony = {
  id: 'col-1',
  role: 'mining_station',
  habitability: 0.78,
  populationBillions: 0.42,
  population: 420_000_000,
  populationFormatted: '420M',
  techLevel: 0.45,
  biology: 'standard',
  economy: {
    effectivePop: 0.65,
    techMult: 1.68,
    prodMult: 1.35,
    habPenalty: 1.12,
    efficiencyPct: 82,
    efficiencyRating: 'Optimal',
    efficiencyFactors: {
      habitabilityPct: 78,
      resourcesPct: 88,
      resourceLabel: 'Iron 88%',
      populationPct: 65,
      technologyPct: 45,
    },
    production: {
      energy: 12,
      minerals: 28,
      food: 0,
      alloys: 8,
      consumerGoods: 2,
      research: 4,
    },
    upkeep: {
      energy: 4,
      minerals: 1,
      food: 2,
      alloys: 0,
      consumerGoods: 1,
      research: 0,
    },
    net: {
      energy: 8,
      minerals: 27,
      food: -2,
      alloys: 8,
      consumerGoods: 1,
      research: 4,
    },
    grossValue: 96,
    upkeepValue: 18,
    netValue: 78,
  },
};

describe('ColonyEfficiencyBar prospecting bonus badges', () => {
  it('omits prospecting badges container when prop is omitted or empty', () => {
    const htmlOmitted = renderToStaticMarkup(<ColonyEfficiencyBar colony={SAMPLE_COLONY} />);
    expect(htmlOmitted).not.toContain('colony-prospecting-bonuses');
    expect(htmlOmitted).toContain('82%');
    expect(htmlOmitted).toContain('Optimal');

    const htmlEmpty = renderToStaticMarkup(
      <ColonyEfficiencyBar colony={SAMPLE_COLONY} variant="compact" prospectingBonuses={[]} />
    );
    expect(htmlEmpty).not.toContain('colony-prospecting-bonuses');
    expect(htmlEmpty).toContain('Eff');
  });

  it('renders Solar Amber and Ice Cyan prospecting bonus badges in full variant', () => {
    const html = renderToStaticMarkup(
      <ColonyEfficiencyBar
        colony={SAMPLE_COLONY}
        prospectingBonuses={[
          { featureType: 'volcano', bonusTarget: 'mining', bonusPct: 15 },
          { featureType: 'reef', bonusTarget: 'tourism', bonusPct: 12 },
          { featureType: 'ice_cliff', bonusTarget: 'research', bonusPct: 10 },
        ]}
      />
    );

    expect(html).toContain('colony-prospecting-bonuses');
    expect(html).toContain('Volcano +15% Mining');
    expect(html).toContain('Reef +12% Tourism');
    expect(html).toContain('Ice Cliff +10% Research');
    // Mining uses Solar Amber (`text-accent`), Tourism & Research use Ice Cyan (`text-signal`).
    expect(html).toContain('text-accent');
    expect(html).toContain('text-signal');
  });

  it('renders prospecting bonus badges in compact variant', () => {
    const html = renderToStaticMarkup(
      <ColonyEfficiencyBar
        colony={SAMPLE_COLONY}
        variant="compact"
        prospectingBonuses={[
          { featureType: 'hydrothermal', bonusTarget: 'energy', bonusPct: 18 },
        ]}
      />
    );

    expect(html).toContain('colony-prospecting-bonuses');
    expect(html).toContain('Hydrothermal +18% Energy');
    expect(html).toContain('text-accent');
  });
});
