import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { adminApi, type OverviewKPIs } from '../../../core/api/adminApi';
import { Badge, Button, EmptyState, TelemetryStat } from '../../ui';
import type { AdminRoomId } from '../adminRooms';

export function OverviewRoom({ onNavigateRoom }: { onNavigateRoom: (id: AdminRoomId) => void }) {
  const [data, setData] = useState<OverviewKPIs | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await adminApi.getOverview());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) {
    return <div className="pt-6 text-xs text-ink-3">Loading executive telemetry…</div>;
  }
  if (error && !data) {
    return (
      <div className="pt-6">
        <EmptyState
          size="page"
          title="Unable to load overview"
          description={error}
          action={<Button onClick={() => void load()}>Retry</Button>}
        />
      </div>
    );
  }
  if (!data) return null;

  const tierEntries = Object.entries(data.subscriptionsByTier || {});
  const ticketEntries = Object.entries(data.ticketsByStatus || {});
  const capabilityEntries = Object.entries(data.capabilitiesByStatus || {});

  return (
    <div className="pt-6 flex flex-col gap-6">
      <div className="flex items-center justify-between gap-4">
        <span className="zk-num text-[11px] text-ink-3">
          Snapshot {new Date(data.generatedAt).toLocaleString()}
        </span>
        <Button variant="ghost" size="xs" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      {/* Primary KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-line zk-panel">
        <div className="p-4">
          <TelemetryStat
            label="Explorers"
            value={data.totalUsers.toLocaleString()}
            size="lg"
            hint={`${data.activeUsers} active · ${data.suspendedUsers} suspended · ${data.compedUsers} VIP`}
          />
        </div>
        <div className="p-4">
          <TelemetryStat
            label="Lobbies & Galaxies"
            value={data.totalLobbies.toLocaleString()}
            size="lg"
            hint={`${data.activeMultiplayerLobbies} live multiplayer`}
          />
        </div>
        <div className="p-4">
          <TelemetryStat
            label="Open Support"
            value={data.openTickets.toLocaleString()}
            size="lg"
            tone={data.urgentTickets > 0 ? 'warn' : 'default'}
            hint={`${data.urgentTickets} urgent · ${data.totalTickets} total`}
          />
        </div>
        <div className="p-4">
          <TelemetryStat
            label="AI Spend"
            value={`$${data.totalAiSpendUsd.toFixed(2)}`}
            size="lg"
            tone="accent"
            hint={`${data.totalAiCalls.toLocaleString()} calls · ${(data.totalAiTokens / 1000).toFixed(1)}k tok`}
          />
        </div>
      </section>

      {/* Lifecycle Breakdown Strip */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="zk-panel p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="zk-label">Subscriptions by Tier</h2>
            <Button variant="ghost" size="xs" onClick={() => onNavigateRoom('billing')}>
              Manage
            </Button>
          </div>
          <div className="divide-y divide-line text-[13px]">
            {tierEntries.length > 0 ? (
              tierEntries.map(([tier, count]) => (
                <div key={tier} className="h-9 flex items-center justify-between">
                  <span className="capitalize text-ink-2">{tier.replace(/_/g, ' ')}</span>
                  <span className="zk-num font-medium text-ink">{count}</span>
                </div>
              ))
            ) : (
              <div className="h-9 flex items-center text-xs text-ink-3">
                No active subscriptions yet
              </div>
            )}
          </div>
        </div>

        <div className="zk-panel p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="zk-label">Support Queue Posture</h2>
            <Button variant="ghost" size="xs" onClick={() => onNavigateRoom('tickets')}>
              Open Kanban
            </Button>
          </div>
          <div className="divide-y divide-line text-[13px]">
            {ticketEntries.length > 0 ? (
              ticketEntries.map(([status, count]) => (
                <div key={status} className="h-9 flex items-center justify-between">
                  <Badge tone={status === 'open' ? 'warn' : status === 'resolved' ? 'ok' : 'neutral'}>
                    {status.replace(/_/g, ' ')}
                  </Badge>
                  <span className="zk-num font-medium text-ink">{count}</span>
                </div>
              ))
            ) : (
              <div className="h-9 flex items-center text-xs text-ink-3">
                No queued tickets
              </div>
            )}
          </div>
        </div>

        <div className="zk-panel p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="zk-label">Capability Lifecycle & Promos</h2>
            <Button variant="ghost" size="xs" onClick={() => onNavigateRoom('platform')}>
              Kill-Switches
            </Button>
          </div>
          <div className="divide-y divide-line text-[13px]">
            {capabilityEntries.length > 0 ? (
              capabilityEntries.map(([state, count]) => (
                <div key={state} className="h-9 flex items-center justify-between">
                  <Badge tone={state === 'GA' ? 'ok' : state === 'BETA' ? 'accent' : 'danger'}>
                    {state}
                  </Badge>
                  <span className="zk-num font-medium text-ink">{count}</span>
                </div>
              ))
            ) : (
              <div className="h-9 flex items-center text-xs text-ink-3">
                No capabilities registered
              </div>
            )}
            <div className="h-9 flex items-center justify-between">
              <span className="text-ink-2">Active promos</span>
              <span className="zk-num text-ink">
                {data.activePromos} ({data.totalPromoRedemptions} redeemed)
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
