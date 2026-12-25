import { useEffect, useState } from 'react';
import { RefreshCw, Zap } from 'lucide-react';
import { adminApi, type LobbySummary } from '../../../core/api/adminApi';
import { Badge, Button, Dialog, TextField, toast } from '../../ui';

export function LobbyBudgetTable({
  mode,
  emptyLabel,
}: {
  mode: 'orgs' | 'lobbies';
  emptyLabel: string;
}) {
  const [rows, setRows] = useState<LobbySummary[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [boostTarget, setBoostTarget] = useState<LobbySummary | null>(null);
  const [addUnits, setAddUnits] = useState('500');
  const [addBudgetUsd, setAddBudgetUsd] = useState('15');
  const [reason, setReason] = useState('Admin quota grant');

  const load = async (q = query) => {
    setLoading(true);
    try {
      const list = mode === 'orgs' ? await adminApi.listOrgs(q) : await adminApi.listLobbies(q);
      setRows(list);
    } catch (err) {
      toast({ tone: 'danger', title: 'Load failed', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load('');
  }, [mode]);

  const handleBoost = async () => {
    if (!boostTarget) return;
    try {
      const updated = await adminApi.boostLobbyBudget(boostTarget.id, {
        addUnits: parseInt(addUnits, 10) || 0,
        addBudgetUsd: parseFloat(addBudgetUsd) || 0,
        reason: reason.trim() || 'Admin quota grant',
      });
      setRows((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
      setBoostTarget(null);
      toast({ tone: 'ok', title: 'Budget boosted', description: updated.name });
    } catch (err) {
      toast({ tone: 'danger', title: 'Boost failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="pt-6 flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void load(query);
          }}
        >
          <TextField
            label="Filter by name or owner"
            size="sm"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-72"
          />
          <Button type="submit" variant="secondary" size="sm" loading={loading}>
            Search
          </Button>
        </form>
        <Button variant="ghost" size="xs" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      <section className="zk-panel overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="h-9 border-b border-line text-left">
              <th className="px-4 zk-label">Workspace / Lobby</th>
              <th className="px-4 zk-label">Owner</th>
              <th className="px-4 zk-label">Tier</th>
              <th className="px-4 zk-label text-right">Members</th>
              <th className="px-4 zk-label text-right">AI Budget</th>
              <th className="px-4 zk-label text-right">Quota Units</th>
              <th className="px-4 zk-label text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="group h-10 border-b border-line hover:bg-surface-3/50">
                <td className="px-4">
                  <div className="font-medium text-ink flex items-center gap-1.5">
                    {r.name}
                    {r.isMultiplayer && <Badge tone="signal">Multiplayer</Badge>}
                  </div>
                  <div className="text-[11px] font-mono text-ink-3">{r.slug}</div>
                </td>
                <td className="px-4 text-xs text-ink-2 font-mono">{r.ownerEmail}</td>
                <td className="px-4"><Badge>{r.planTier}</Badge></td>
                <td className="px-4 text-right zk-num">
                  {r.memberCount}/{r.maxPlayers}
                </td>
                <td className="px-4 text-right zk-num">
                  ${r.spentUsd.toFixed(2)} / ${r.budgetCapUsd.toFixed(2)}
                </td>
                <td className="px-4 text-right zk-num">{r.quotaUnits.toLocaleString()}</td>
                <td className="px-4 text-right">
                  <Button
                    variant="ghost"
                    size="xs"
                    icon={<Zap />}
                    onClick={() => setBoostTarget(r)}
                  >
                    Boost
                  </Button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && !loading && (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-xs text-ink-3">
                  {emptyLabel}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <Dialog
        open={Boolean(boostTarget)}
        onClose={() => setBoostTarget(null)}
        title={`Boost Quota & Budget · ${boostTarget?.name ?? ''}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setBoostTarget(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleBoost()}>Apply Boost</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <TextField
            label="Add quota units"
            type="number"
            value={addUnits}
            onChange={(e) => setAddUnits(e.target.value)}
          />
          <TextField
            label="Add USD budget cap"
            type="number"
            step="1"
            value={addBudgetUsd}
            onChange={(e) => setAddBudgetUsd(e.target.value)}
          />
          <TextField
            label="Audit reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </div>
      </Dialog>
    </div>
  );
}
