import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { adminApi, type AISpendReport } from '../../../core/api/adminApi';
import { Badge, Button, EmptyState, Tabs, TelemetryStat } from '../../ui';

const DAY_TABS = [
  { id: '7', label: '7 days' },
  { id: '30', label: '30 days' },
  { id: '90', label: '90 days' },
];

export function AiTelemetryRoom() {
  const [days, setDays] = useState<'7' | '30' | '90'>('30');
  const [report, setReport] = useState<AISpendReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (d = Number(days)) => {
    setLoading(true);
    setError(null);
    try {
      setReport(await adminApi.getAITelemetry(d));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(Number(days));
  }, [days]);

  if (loading && !report) {
    return <div className="pt-6 text-xs text-ink-3">Loading AI spend telemetry…</div>;
  }
  if (error && !report) {
    return (
      <div className="pt-6">
        <EmptyState
          size="page"
          title="AI telemetry unavailable"
          description={error}
          action={<Button onClick={() => void load()}>Retry</Button>}
        />
      </div>
    );
  }
  if (!report) return null;

  const series = report.dailySeries || [];
  const maxCost = Math.max(0.01, ...series.map((s) => s.costUsd));

  return (
    <div className="pt-6 flex flex-col gap-6">
      <div className="flex items-center justify-between gap-3">
        <Tabs aria-label="AI telemetry window" items={DAY_TABS} value={days} onChange={(v) => setDays(v as '7' | '30' | '90')} />
        <Button variant="ghost" size="xs" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      <section className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-line zk-panel">
        <div className="p-4">
          <TelemetryStat label="Total AI Spend" value={`$${report.totalCostUsd.toFixed(2)}`} size="lg" tone="accent" />
        </div>
        <div className="p-4">
          <TelemetryStat label="Invocations" value={report.totalCalls.toLocaleString()} size="lg" />
        </div>
        <div className="p-4">
          <TelemetryStat label="Input Tokens" value={(report.totalInputTokens / 1000).toFixed(1)} unit="k" size="lg" />
        </div>
        <div className="p-4">
          <TelemetryStat label="Output Tokens" value={(report.totalOutputTokens / 1000).toFixed(1)} unit="k" size="lg" />
        </div>
      </section>

      {/* Daily Spend SVG Chart */}
      <section className="zk-panel p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="zk-label">Daily AI Spend Curve ({days}d)</h2>
          <span className="zk-num text-[11px] text-ink-3">Peak ${maxCost.toFixed(2)}/day</span>
        </div>
        {series.length > 0 ? (
          <svg viewBox="0 0 640 140" className="w-full h-36 overflow-visible" role="img" aria-label="Daily AI spend chart">
            <line x1="0" y1="120" x2="640" y2="120" stroke="var(--zk-line-strong)" strokeWidth="1" />
            {series.map((pt, i) => {
              const barW = Math.max(4, Math.floor(620 / Math.max(1, series.length)) - 2);
              const x = i * (640 / Math.max(1, series.length));
              const h = Math.max(2, (pt.costUsd / maxCost) * 108);
              return (
                <g key={pt.date}>
                  <rect
                    x={x}
                    y={120 - h}
                    width={barW}
                    height={h}
                    rx="1.5"
                    fill="var(--zk-accent)"
                    opacity="0.85"
                  />
                  <title>{`${pt.date}: $${pt.costUsd.toFixed(3)} (${pt.calls} calls)`}</title>
                </g>
              );
            })}
          </svg>
        ) : (
          <div className="py-8 text-center text-xs text-ink-3">No daily AI spend points in this period.</div>
        )}
      </section>

      {/* 3-Tier Model Breakdown */}
      <section className="zk-panel overflow-x-auto">
        <div className="px-4 py-3 border-b border-line">
          <h2 className="zk-label">Model Tier Spend Breakdown</h2>
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="h-9 border-b border-line text-left">
              <th className="px-4 zk-label">Model</th>
              <th className="px-4 zk-label">Provider</th>
              <th className="px-4 zk-label text-right">Calls</th>
              <th className="px-4 zk-label text-right">Tokens</th>
              <th className="px-4 zk-label text-right">Share</th>
              <th className="px-4 zk-label text-right">Cost</th>
            </tr>
          </thead>
          <tbody>
            {(report.byModel || []).map((m) => (
              <tr key={m.model} className="h-10 border-b border-line hover:bg-surface-3/50">
                <td className="px-4 font-mono text-xs text-ink">{m.model}</td>
                <td className="px-4"><Badge>{m.provider || 'primary'}</Badge></td>
                <td className="px-4 text-right zk-num">{m.calls.toLocaleString()}</td>
                <td className="px-4 text-right zk-num">{m.totalTokens.toLocaleString()}</td>
                <td className="px-4 text-right zk-num">{m.sharePct.toFixed(1)}%</td>
                <td className="px-4 text-right zk-num text-accent">${m.costUsd.toFixed(3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Top Subjects & Circuit Breakers */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="zk-panel overflow-x-auto">
          <div className="px-4 py-3 border-b border-line">
            <h2 className="zk-label">Spend by Operation</h2>
          </div>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="h-9 border-b border-line text-left">
                <th className="px-4 zk-label">Operation</th>
                <th className="px-4 zk-label text-right">Calls</th>
                <th className="px-4 zk-label text-right">Cost</th>
              </tr>
            </thead>
            <tbody>
              {(report.byOperation || []).map((op) => (
                <tr key={op.operation} className="h-10 border-b border-line hover:bg-surface-3/50">
                  <td className="px-4 font-mono text-xs text-ink">{op.operation}</td>
                  <td className="px-4 text-right zk-num">{op.calls.toLocaleString()}</td>
                  <td className="px-4 text-right zk-num">${op.costUsd.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="zk-panel overflow-x-auto">
          <div className="px-4 py-3 border-b border-line">
            <h2 className="zk-label">Top Budget Subjects</h2>
          </div>
          <table className="w-full text-[13px]">
            <thead>
              <tr className="h-9 border-b border-line text-left">
                <th className="px-4 zk-label">Subject</th>
                <th className="px-4 zk-label">Breaker</th>
                <th className="px-4 zk-label text-right">Used</th>
                <th className="px-4 zk-label text-right">Spent / Cap</th>
              </tr>
            </thead>
            <tbody>
              {(report.topSubjects || []).map((s) => (
                <tr key={s.subjectId} className="h-10 border-b border-line hover:bg-surface-3/50">
                  <td className="px-4 font-mono text-xs text-ink truncate max-w-[140px]">{s.subjectId}</td>
                  <td className="px-4">
                    <Badge tone={s.budgetState === 'ok' ? 'ok' : s.budgetState === 'warn' ? 'warn' : 'danger'}>
                      {s.budgetState}
                    </Badge>
                  </td>
                  <td className="px-4 text-right zk-num">{s.usedPct.toFixed(1)}%</td>
                  <td className="px-4 text-right zk-num">
                    ${s.spentUsd.toFixed(2)} / ${s.budgetCapUsd.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
