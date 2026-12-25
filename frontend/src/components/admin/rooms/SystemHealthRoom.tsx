import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { adminApi, type SystemHealthReport } from '../../../core/api/adminApi';
import { Badge, Button, EmptyState, Tabs, TelemetryStat } from '../../ui';

const WINDOW_TABS = [
  { id: '1h' as const, label: '1 hour' },
  { id: '24h' as const, label: '24 hours' },
  { id: '7d' as const, label: '7 days' },
];

export function SystemHealthRoom() {
  const [windowKey, setWindowKey] = useState<'1h' | '24h' | '7d'>('1h');
  const [report, setReport] = useState<SystemHealthReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (w = windowKey) => {
    setLoading(true);
    setError(null);
    try {
      setReport(await adminApi.getSystemHealth(w));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(windowKey);
  }, [windowKey]);

  if (loading && !report) {
    return <div className="pt-6 text-xs text-ink-3">Sampling Go runtime &amp; PostgreSQL 16…</div>;
  }
  if (error && !report) {
    return (
      <div className="pt-6">
        <EmptyState
          size="page"
          title="Health telemetry unavailable"
          description={error}
          action={<Button onClick={() => void load()}>Retry</Button>}
        />
      </div>
    );
  }
  if (!report) return null;

  const { http, runtime, database } = report;

  return (
    <div className="pt-6 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs aria-label="Telemetry window" items={WINDOW_TABS} value={windowKey} onChange={setWindowKey} />
        <div className="flex items-center gap-2">
          <Badge tone={database.connected ? 'ok' : 'warn'} dot>
            {database.connected ? `PG ${database.serverVersion || '16'}` : database.engine}
          </Badge>
          <Badge>{runtime.goVersion}</Badge>
          <Button variant="ghost" size="xs" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
            Refresh
          </Button>
        </div>
      </div>

      {/* HTTP + Go 1.24 Runtime KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-line zk-panel">
        <div className="p-4">
          <TelemetryStat
            label="HTTP Requests"
            value={http.totalRequests.toLocaleString()}
            size="lg"
            hint={`${http.totalErrors} errors (${http.errorRatePct.toFixed(2)}%)`}
          />
        </div>
        <div className="p-4">
          <TelemetryStat
            label="P95 Latency"
            value={http.p95LatencyMs.toFixed(1)}
            unit="ms"
            size="lg"
            tone={http.p95LatencyMs > 400 ? 'warn' : 'ok'}
            hint={`avg ${http.avgLatencyMs.toFixed(1)} ms · max ${http.maxLatencyMs.toFixed(1)} ms`}
          />
        </div>
        <div className="p-4">
          <TelemetryStat
            label="Go Heap / Goroutines"
            value={runtime.heapAllocMb.toFixed(1)}
            unit="MB"
            size="lg"
            hint={`${runtime.goroutines} goroutines · ${runtime.numGc} GCs (${runtime.lastGcPauseMs.toFixed(2)} ms)`}
          />
        </div>
        <div className="p-4">
          <TelemetryStat
            label="PG Cache Hit Ratio"
            value={database.cacheHitRatioPct !== undefined ? database.cacheHitRatioPct.toFixed(2) : '—'}
            unit={database.cacheHitRatioPct !== undefined ? '%' : undefined}
            size="lg"
            tone={(database.cacheHitRatioPct ?? 100) < 95 ? 'warn' : 'ok'}
            hint={
              database.pool
                ? `Pool ${database.pool.acquiredConns}/${database.pool.maxConns} · wait ${database.pool.acquireWaitMs.toFixed(1)} ms`
                : `${database.activeConns ?? 0} active / ${database.idleConns ?? 0} idle`
            }
          />
        </div>
      </section>

      {/* Top Routes Table */}
      <section className="zk-panel overflow-x-auto">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between">
          <h2 className="zk-label">Top HTTP Routes ({windowKey})</h2>
          <span className="zk-num text-[11px] text-ink-3">4xx: {http.errors4xx} · 5xx: {http.errors5xx}</span>
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="h-9 border-b border-line text-left">
              <th className="px-4 zk-label">Method</th>
              <th className="px-4 zk-label">Route</th>
              <th className="px-4 zk-label text-right">Requests</th>
              <th className="px-4 zk-label text-right">Err %</th>
              <th className="px-4 zk-label text-right">Avg</th>
              <th className="px-4 zk-label text-right">P95</th>
            </tr>
          </thead>
          <tbody>
            {(http.topRoutes || []).map((r) => (
              <tr key={`${r.method}-${r.route}`} className="h-10 border-b border-line hover:bg-surface-3/50">
                <td className="px-4"><Badge>{r.method}</Badge></td>
                <td className="px-4 font-mono text-xs text-ink">{r.route}</td>
                <td className="px-4 text-right zk-num">{r.count.toLocaleString()}</td>
                <td className="px-4 text-right zk-num">{r.errorRatePct.toFixed(2)}%</td>
                <td className="px-4 text-right zk-num">{r.avgMs.toFixed(1)} ms</td>
                <td className="px-4 text-right zk-num">{r.p95Ms.toFixed(1)} ms</td>
              </tr>
            ))}
            {(http.topRoutes || []).length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-xs text-ink-3">
                  No HTTP samples recorded in this window.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      {/* PG 16 Table Diagnostics */}
      <section className="zk-panel overflow-x-auto">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between">
          <h2 className="zk-label">PostgreSQL 16 Storage &amp; Index Health</h2>
          <span className="zk-num text-[11px] text-ink-3">
            {database.databaseName || 'in_memory'} · {(database.databaseSizeMb ?? 0).toFixed(1)} MB
          </span>
        </div>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="h-9 border-b border-line text-left">
              <th className="px-4 zk-label">Table</th>
              <th className="px-4 zk-label text-right">Size (MB)</th>
              <th className="px-4 zk-label text-right">Live rows</th>
              <th className="px-4 zk-label text-right">Dead rows</th>
              <th className="px-4 zk-label text-right">Seq scan</th>
              <th className="px-4 zk-label text-right">Idx scan</th>
            </tr>
          </thead>
          <tbody>
            {(database.topTables || []).map((t) => (
              <tr key={t.tableName} className="h-10 border-b border-line hover:bg-surface-3/50">
                <td className="px-4 font-mono text-xs text-ink">{t.tableName}</td>
                <td className="px-4 text-right zk-num">{t.totalSizeMb.toFixed(2)}</td>
                <td className="px-4 text-right zk-num">{t.liveRows.toLocaleString()}</td>
                <td className="px-4 text-right zk-num">{t.deadRows.toLocaleString()}</td>
                <td className="px-4 text-right zk-num">{t.seqScan.toLocaleString()}</td>
                <td className="px-4 text-right zk-num">{t.idxScan.toLocaleString()}</td>
              </tr>
            ))}
            {(database.topTables || []).length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-xs text-ink-3">
                  {database.connected ? 'No user table metrics returned.' : 'Running with in-memory store (PG offline).'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
