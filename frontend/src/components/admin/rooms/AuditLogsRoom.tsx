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
    <div className="pt-6 flex flex-col gap-6 min-w-0">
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
        <section
          tabIndex={0}
          role="region"
          aria-label="Audit logs"
          className="zk-panel min-w-0 overflow-x-auto"
        >
          <table className="w-full min-w-[760px] table-fixed text-[13px]">
            <colgroup>
              <col className="w-[17%]" />
              <col className="w-[22%]" />
              <col className="w-[16%]" />
              <col className="w-[19%]" />
              <col className="w-[26%]" />
            </colgroup>
            <thead>
              <tr className="h-9 border-b border-line text-left">
                <th className="px-3 zk-label">Timestamp</th>
                <th className="px-3 zk-label">Actor</th>
                <th className="px-3 zk-label">Action</th>
                <th className="px-3 zk-label">Target</th>
                <th className="px-3 zk-label">Details</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((entry, idx) => {
                const timestampFull = new Date(entry.createdAt).toLocaleString();
                const timestampShort = new Date(entry.createdAt).toLocaleString(undefined, {
                  dateStyle: 'short',
                  timeStyle: 'medium',
                });
                const actorLabel = entry.actorRole ? `${entry.actorEmail} (${entry.actorRole})` : entry.actorEmail;
                const targetText = `${entry.targetType}:${entry.targetId}`;
                const detailsText = entry.details ? JSON.stringify(entry.details) : '—';
                return (
                  <tr
                    key={entry.id || `${entry.createdAt}-${idx}`}
                    className="h-10 border-b border-line hover:bg-surface-3/50"
                  >
                    <td
                      className="px-3 zk-num text-[11px] text-ink-2 whitespace-nowrap truncate"
                      title={timestampFull}
                    >
                      {timestampShort}
                    </td>
                    <td className="px-3 text-xs min-w-0 truncate" title={actorLabel}>
                      <span className="text-ink">{entry.actorEmail}</span>
                      {entry.actorRole && (
                        <span className="ml-1.5 text-[11px] font-mono text-ink-3">({entry.actorRole})</span>
                      )}
                    </td>
                    <td className="px-3 min-w-0">
                      <Badge
                        tone={entry.action.includes('delete') ? 'danger' : 'accent'}
                        className="max-w-full overflow-hidden"
                        title={entry.action}
                      >
                        <span className="truncate">{entry.action}</span>
                      </Badge>
                    </td>
                    <td className="px-3 font-mono text-xs text-ink-2 min-w-0 truncate" title={targetText}>
                      {targetText}
                    </td>
                    <td className="px-3 font-mono text-[11px] text-ink-3 min-w-0 truncate" title={detailsText}>
                      {detailsText}
                    </td>
                  </tr>
                );
              })}
              {logs.length === 0 && !loading && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-xs text-ink-3">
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
