import { useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { adminApi, type AuditEntry } from '../../../core/api/adminApi';
import { Badge, Button, EmptyState, TelemetryStat, TextField } from '../../ui';

export function AuditLogsRoom() {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [actionFilter, setActionFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (action = actionFilter) => {
    setLoading(true);
    setError(null);
    try {
      setLogs(await adminApi.listAuditLogs({ action: action.trim() || undefined, limit: 150 }));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const distinctActors = new Set(logs.map((l) => l.actorEmail)).size;
  const vaultEvents = logs.filter((l) => l.action.includes('vault') || l.action.includes('secret')).length;

  return (
    <div className="pt-6 flex flex-col gap-6">
      <section className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-line zk-panel">
        <div className="p-4">
          <TelemetryStat label="Events Loaded" value={logs.length} size="lg" />
        </div>
        <div className="p-4">
          <TelemetryStat label="Distinct Actors" value={distinctActors} size="lg" />
        </div>
        <div className="p-4">
          <TelemetryStat label="Vault / Secret Ops" value={vaultEvents} size="lg" tone="accent" />
        </div>
        <div className="p-4 flex items-center gap-2">
          <ShieldCheck className="size-4 text-ok shrink-0" aria-hidden />
          <div className="text-xs text-ink-2">
            Append-only `admin_audit_logs` · Argon2id + AES-256-GCM enforced
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void load(actionFilter);
          }}
        >
          <TextField
            label="Filter by action"
            size="sm"
            placeholder="e.g. vault.set, ticket.reply, user.comp"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
            className="w-72"
          />
          <Button type="submit" variant="secondary" size="sm">
            Filter
          </Button>
        </form>
        <Button variant="ghost" size="xs" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      {error ? (
        <EmptyState
          size="page"
          title="Unable to load audit logs"
          description={error}
          action={<Button onClick={() => void load()}>Retry</Button>}
        />
      ) : (
        <section className="zk-panel overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="h-9 border-b border-line text-left">
                <th className="px-4 zk-label">Timestamp</th>
                <th className="px-4 zk-label">Actor</th>
                <th className="px-4 zk-label">Action</th>
                <th className="px-4 zk-label">Target</th>
                <th className="px-4 zk-label">Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((entry, idx) => (
                <tr key={entry.id || `${entry.createdAt}-${idx}`} className="h-10 border-b border-line hover:bg-surface-3/50">
                  <td className="px-4 zk-num text-xs text-ink-2 whitespace-nowrap">
                    {new Date(entry.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 text-xs">
                    <span className="text-ink">{entry.actorEmail}</span>
                    {entry.actorRole && (
                      <span className="ml-1.5 text-[11px] font-mono text-ink-3">({entry.actorRole})</span>
                    )}
                  </td>
                  <td className="px-4">
                    <Badge tone={entry.action.includes('delete') ? 'danger' : 'accent'}>
                      {entry.action}
                    </Badge>
                  </td>
                  <td className="px-4 font-mono text-xs text-ink-2">
                    {entry.targetType}:{entry.targetId}
                  </td>
                  <td className="px-4 font-mono text-[11px] text-ink-3 max-w-[280px] truncate">
                    {entry.details ? JSON.stringify(entry.details) : '—'}
                  </td>
                </tr>
              ))}
              {logs.length === 0 && !loading && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-ink-3">
                    No audit entries matched.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
