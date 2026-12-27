/**
 * Population, Technology, and Economy telemetry sections for ColonyStatusModal.
 */

import React from 'react';
import {
  Activity,
  Cpu,
  Factory,
  Gem,
  Package,
  Pickaxe,
  TrendingUp,
  Users,
  Wheat,
  Zap,
} from 'lucide-react';
import type { ColonyStatusReport } from '../../../core/data/empireData';
import type { SpawnedColony } from '../../../core/economy';
import { Badge, TelemetryStat } from '../../ui';
import { ColonyEfficiencyBar } from '../ui/ColonyEfficiencyBar';
import { ResourceFlowTable } from '../ui/ResourceFlowTable';

function StatBar({
  label,
  value,
  toneClass = 'bg-accent',
}: {
  label: string;
  value: number;
  toneClass?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-[11px]">
        <span className="text-ink-2">{label}</span>
        <span className="text-ink zk-num font-medium">{clamped}%</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-surface-3 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${toneClass}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

function FlowPill({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
}) {
  const pos = value >= 0;
  return (
    <div className="rounded-sm bg-surface-2 border border-line px-2 py-1.5 flex items-center justify-between gap-1 text-[11px]">
      <span className="text-ink-2 flex items-center gap-1.5 truncate">
        {icon}
        <span className="truncate">{label}</span>
      </span>
      <span className={`zk-num font-medium shrink-0 ${pos ? 'text-ok' : 'text-danger'}`}>
        {pos ? '+' : ''}
        {value}/m
      </span>
    </div>
  );
}

export const ColonyStatsGrid: React.FC<{
  report: ColonyStatusReport;
  spawnedColony?: SpawnedColony | null;
}> = ({ report, spawnedColony }) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      {/* 1. POPULATION & SOCIETY */}
      <section className="zk-panel p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between pb-2 border-b border-line">
          <span className="zk-label flex items-center gap-1.5 text-ink-2">
            <Users className="size-3.5 text-ok" />
            Population
          </span>
          <Badge tone={report.population.growthRatePct >= 0 ? 'ok' : 'danger'}>
            <span className="zk-num">
              {report.population.growthRatePct >= 0 ? '+' : ''}
              {report.population.growthRatePct.toFixed(1)}%/yr
            </span>
          </Badge>
        </div>

        <div>
          <TelemetryStat size="lg" label="Total colonists" value={report.population.totalFormatted} />
          <div className="text-[11px] text-ink-2 mt-1">
            Orbital crew:{' '}
            <span className="zk-num text-ink font-medium">
              {report.population.orbitalCrewFormatted}
            </span>
          </div>
        </div>

        <div className="rounded-sm bg-surface-2 border border-line px-2.5 py-1.5 text-[11px]">
          <span className="text-ink-3">Habitat: </span>
          <span className="text-ink font-medium">{report.population.habitatMode}</span>
        </div>

        <div className="space-y-2.5 pt-0.5">
          <StatBar label="Habitability" value={report.population.habitabilityPct} toneClass="bg-ok" />
          <StatBar label="Stability" value={report.population.stabilityPct} toneClass="bg-signal" />
          <StatBar label="Morale & Cohesion" value={report.population.moralePct} toneClass="bg-signal" />
          <StatBar label="Urbanization" value={report.population.urbanizationPct} toneClass="bg-accent" />
        </div>
      </section>

      {/* 2. TECHNOLOGY & RESEARCH */}
      <section className="zk-panel p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between pb-2 border-b border-line">
          <span className="zk-label flex items-center gap-1.5 text-ink-2">
            <Cpu className="size-3.5 text-signal" />
            Technology
          </span>
          <Badge tone="signal">
            <span className="zk-num">{report.tech.kardashevIndex}</span>
          </Badge>
        </div>

        <div className="flex items-end justify-between gap-2">
          <div>
            <TelemetryStat size="lg" label="Tech tier" value={`Tier ${report.tech.tierRoman}`} />
            <div className="text-[11px] text-ink-2 mt-1">
              Index{' '}
              <span className="zk-num text-ink font-medium">
                {report.tech.techLevel.toFixed(1)} / 10
              </span>
            </div>
          </div>
          <div className="text-right">
            <div className="text-[13px] zk-num font-semibold text-signal">
              +{report.tech.totalRp} RP
            </div>
            <div className="text-[11px] text-ink-3">monthly output</div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-sm bg-surface-2 border border-line py-1.5 px-1">
            <div className="text-[12px] zk-num font-semibold text-signal">+{report.tech.physicsRp}</div>
            <div className="zk-label mt-0.5">Physics</div>
          </div>
          <div className="rounded-sm bg-surface-2 border border-line py-1.5 px-1">
            <div className="text-[12px] zk-num font-semibold text-accent">+{report.tech.engineeringRp}</div>
            <div className="zk-label mt-0.5">Engin.</div>
          </div>
          <div className="rounded-sm bg-surface-2 border border-line py-1.5 px-1">
            <div className="text-[12px] zk-num font-semibold text-ok">+{report.tech.societyRp}</div>
            <div className="zk-label mt-0.5">Society</div>
          </div>
        </div>

        <StatBar
          label="Automation & Robotics"
          value={report.tech.automationPct}
          toneClass="bg-signal"
        />

        <div className="space-y-1.5 pt-0.5">
          <div className="zk-label flex items-center gap-1">
            <Activity className="size-3" />
            Key Technologies
          </div>
          <div className="flex flex-wrap gap-1.5">
            {report.tech.breakthroughs.map((tech) => (
              <Badge key={tech} tone="neutral" variant="outline">
                {tech}
              </Badge>
            ))}
          </div>
        </div>
      </section>

      {/* 3. ECONOMY & TRADE */}
      <section className="zk-panel p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between pb-2 border-b border-line">
          <span className="zk-label flex items-center gap-1.5 text-ink-2">
            <TrendingUp className="size-3.5 text-accent" />
            Economy
          </span>
          <Badge tone={report.economy.netBalanceBillions >= 0 ? 'ok' : 'danger'}>
            <span className="zk-num">{report.economy.netBalanceFormatted}</span>
          </Badge>
        </div>

        <div>
          <TelemetryStat size="lg" label="Gross output" value={report.economy.gdpFormatted} />
          <div className="text-[11px] text-ink-2 mt-1">
            Per capita:{' '}
            <span className="zk-num text-ink font-medium">
              {report.economy.gdpPerCapitaCr.toLocaleString()} Cr
            </span>
          </div>
        </div>

        <div className="rounded-sm bg-surface-2 border border-line px-2.5 py-1.5 text-[11px] flex justify-between gap-2">
          <span className="text-ink-3">Logistics</span>
          <span className="text-ink font-medium truncate">
            {report.economy.infrastructureClass}
          </span>
        </div>

        {spawnedColony && <ColonyEfficiencyBar colony={spawnedColony} variant="full" />}

        {spawnedColony ? (
          <ResourceFlowTable
            production={spawnedColony.economy.production}
            upkeep={spawnedColony.economy.upkeep}
            net={spawnedColony.economy.net}
            grossValue={spawnedColony.economy.grossValue}
            upkeepValue={spawnedColony.economy.upkeepValue}
            netValue={spawnedColony.economy.netValue}
            compact
          />
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            <FlowPill icon={<Zap className="size-3 text-accent" />} label="Energy" value={report.economy.flows.energy} />
            <FlowPill icon={<Pickaxe className="size-3 text-ink-2" />} label="Minerals" value={report.economy.flows.minerals} />
            <FlowPill icon={<Factory className="size-3 text-signal" />} label="Alloys" value={report.economy.flows.alloys} />
            <FlowPill icon={<Wheat className="size-3 text-ok" />} label="Food" value={report.economy.flows.food} />
            <FlowPill icon={<Package className="size-3 text-ink-2" />} label="Goods" value={report.economy.flows.consumerGoods} />
            <FlowPill
              icon={<Gem className="size-3 text-accent" />}
              label={report.economy.flows.exoticLabel.split(' ')[0]}
              value={report.economy.flows.exotics}
            />
          </div>
        )}

        <div className="space-y-1.5 pt-0.5">
          <div className="zk-label">Primary Exports</div>
          <div className="flex flex-wrap gap-1.5">
            {report.economy.primaryExports.map((exp) => (
              <Badge key={exp} tone="accent" variant="outline">
                {exp}
              </Badge>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
};
