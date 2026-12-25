import { useEffect, useState } from 'react';
import { KeyRound, PlugZap, RefreshCw, Trash2 } from 'lucide-react';
import {
  adminApi,
  type SecretProbeResult,
  type SecretView,
} from '../../../core/api/adminApi';
import { Badge, Button, Dialog, EmptyState, TextField, toast } from '../../ui';

export function IntegrationsVaultRoom() {
  const [keys, setKeys] = useState<SecretView[]>([]);
  const [probes, setProbes] = useState<Record<string, SecretProbeResult>>({});
  const [probingKey, setProbingKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editTarget, setEditTarget] = useState<SecretView | null>(null);
  const [secretValue, setSecretValue] = useState('');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setKeys(await adminApi.listVaultSecrets());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSaveSecret = async () => {
    if (!editTarget || !secretValue.trim()) return;
    try {
      const updated = await adminApi.setVaultSecret(editTarget.key, secretValue.trim());
      setKeys((prev) => prev.map((k) => (k.key === updated.key ? updated : k)));
      setEditTarget(null);
      setSecretValue('');
      toast({ tone: 'ok', title: 'Secret encrypted in AES-256-GCM vault', description: updated.key });
    } catch (err) {
      toast({ tone: 'danger', title: 'Save failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteSecret = async (k: SecretView) => {
    try {
      const updated = await adminApi.deleteVaultSecret(k.key);
      setKeys((prev) => prev.map((x) => (x.key === updated.key ? updated : x)));
      toast({ tone: 'ok', title: 'Vault secret removed', description: k.key });
    } catch (err) {
      toast({ tone: 'danger', title: 'Delete failed', description: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleProbe = async (k: SecretView) => {
    setProbingKey(k.key);
    try {
      const res = await adminApi.probeVaultIntegration(k.key);
      setProbes((prev) => ({ ...prev, [k.key]: res }));
      toast({
        tone: res.ok ? 'ok' : 'warn',
        title: `${k.provider} probe: ${res.mode}`,
        description: `${res.message} (${res.latencyMs} ms)`,
      });
    } catch (err) {
      toast({ tone: 'danger', title: 'Probe failed', description: err instanceof Error ? err.message : String(err) });
    } finally {
      setProbingKey(null);
    }
  };

  if (error && keys.length === 0) {
    return (
      <div className="pt-6">
        <EmptyState
          size="page"
          title="API Vault unavailable"
          description={error}
          action={<Button onClick={() => void load()}>Retry</Button>}
        />
      </div>
    );
  }

  return (
    <div className="pt-6 flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-ink-3">
          Strictly <span className="font-mono text-ink">super_admin</span> · ciphertext stored in Postgres via AES-256-GCM; plaintext is never returned.
        </p>
        <Button variant="ghost" size="xs" icon={<RefreshCw />} loading={loading} onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      <section className="zk-panel overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="h-9 border-b border-line text-left">
              <th className="px-4 zk-label">Integration Key</th>
              <th className="px-4 zk-label">Source</th>
              <th className="px-4 zk-label">Masked Hint</th>
              <th className="px-4 zk-label">Connectivity</th>
              <th className="px-4 zk-label text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => {
              const probe = probes[k.key];
              return (
                <tr key={k.key} className="group h-12 border-b border-line hover:bg-surface-3/50">
                  <td className="px-4">
                    <div className="font-medium text-ink flex items-center gap-2">
                      {k.label}
                      <Badge>{k.provider}</Badge>
                    </div>
                    <div className="text-[11px] font-mono text-ink-3">{k.key}</div>
                  </td>
                  <td className="px-4">
                    <Badge tone={k.configured ? 'ok' : 'warn'} dot>
                      {k.source}
                    </Badge>
                  </td>
                  <td className="px-4 font-mono text-xs text-ink-2">
                    {k.maskedHint || '—'}
                  </td>
                  <td className="px-4 text-xs">
                    {probe ? (
                      <div className="flex items-center gap-1.5">
                        <Badge tone={probe.ok ? 'ok' : 'danger'}>{probe.mode}</Badge>
                        <span className="zk-num text-[11px] text-ink-3">{probe.latencyMs} ms</span>
                      </div>
                    ) : (
                      <span className="text-ink-3">Not probed</span>
                    )}
                  </td>
                  <td className="px-4 text-right">
                    <div className="inline-flex items-center gap-1">
                      <Button
                        variant="secondary"
                        size="xs"
                        icon={<PlugZap />}
                        loading={probingKey === k.key}
                        onClick={() => void handleProbe(k)}
                      >
                        Probe
                      </Button>
                      <Button
                        variant="ghost"
                        size="xs"
                        icon={<KeyRound />}
                        onClick={() => {
                          setEditTarget(k);
                          setSecretValue('');
                        }}
                      >
                        Rotate
                      </Button>
                      {k.source === 'database' && (
                        <Button
                          variant="danger"
                          size="xs"
                          iconOnly
                          icon={<Trash2 />}
                          onClick={() => void handleDeleteSecret(k)}
                          aria-label={`Delete ${k.key}`}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <Dialog
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={`Set Vault Secret · ${editTarget?.label ?? ''}`}
        description={editTarget?.description}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditTarget(null)}>Cancel</Button>
            <Button variant="primary" onClick={() => void handleSaveSecret()}>Encrypt &amp; Store</Button>
          </>
        }
      >
        <TextField
          label={editTarget?.key ?? 'Secret value'}
          type="password"
          autoComplete="off"
          placeholder="Paste new secret key…"
          value={secretValue}
          onChange={(e) => setSecretValue(e.target.value)}
        />
      </Dialog>
    </div>
  );
}
