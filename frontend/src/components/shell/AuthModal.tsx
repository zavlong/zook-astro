import React, { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FlaskConical } from 'lucide-react';
import { Dialog, Button, Tabs, TextField, toast } from '../ui';
import { authApi, isApiError, type AuthResult } from '../../core/api';
import { SESSION_QUERY_KEY } from '../../core/api/useSession';

type Mode = 'signin' | 'signup';

export interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

function errorMessage(err: unknown): string {
  if (isApiError(err)) return err.message || `Request failed (${err.status})`;
  return err instanceof Error ? err.message : 'Something went wrong';
}

/** Sign in / create account / demo session, wired to authApi + the session query. */
export function AuthModal({ open, onClose }: AuthModalProps) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [mfa, setMfa] = useState<{ token: string; maskedEmail?: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<null | 'submit' | 'demo'>(null);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setPassword('');
    setCode('');
    setMfa(null);
    setError(null);
    setBusy(null);
  };

  const finish = async (res: AuthResult) => {
    if (res.mfaRequired && res.mfaChallengeToken) {
      setMfa({ token: res.mfaChallengeToken, maskedEmail: res.maskedEmail });
      setBusy(null);
      return;
    }
    await qc.invalidateQueries({ queryKey: SESSION_QUERY_KEY });
    toast({ tone: 'ok', title: `Signed in${res.user ? ` as ${res.user.displayName}` : ''}` });
    reset();
    onClose();
  };

  const run = async (kind: 'submit' | 'demo', fn: () => Promise<AuthResult>) => {
    setBusy(kind);
    setError(null);
    try {
      await finish(await fn());
    } catch (err) {
      setError(errorMessage(err));
      setBusy(null);
    }
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mfa) return void run('submit', () => authApi.verifyMfa(mfa.token, code.trim()));
    if (mode === 'signin') return void run('submit', () => authApi.login({ email, password }));
    return void run('submit', () => authApi.signup({ email, password, displayName }));
  };

  const title = mfa ? 'Two-step verification' : mode === 'signin' ? 'Sign in to Zook Astro' : 'Create your account';
  const description = mfa
    ? `Enter the 6-digit code sent to ${mfa.maskedEmail ?? 'your authenticator'}.`
    : 'Sync worlds across devices and join multiplayer galaxies.';

  return (
    <Dialog
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title={title}
      description={description}
      width={400}
    >
      <form id="zk-auth-form" onSubmit={onSubmit} className="flex flex-col gap-3.5">
        {!mfa && (
          <Tabs
            aria-label="Authentication mode"
            items={[
              { id: 'signin', label: 'Sign in' },
              { id: 'signup', label: 'Create account' },
            ]}
            value={mode}
            onChange={(m) => {
              setMode(m);
              setError(null);
            }}
            className="self-start"
          />
        )}

        {mfa ? (
          <TextField
            label="Verification code"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoFocus
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        ) : (
          <>
            {mode === 'signup' && (
              <TextField
                label="Display name"
                autoComplete="nickname"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            )}
            <TextField
              label="Email"
              type="email"
              autoComplete="email"
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <TextField
              label="Password"
              type="password"
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              minLength={mode === 'signup' ? 8 : undefined}
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              hint={mode === 'signup' ? 'At least 8 characters.' : undefined}
            />
          </>
        )}

        {error && (
          <p role="alert" className="text-xs text-danger">
            {error}
          </p>
        )}

        <Button type="submit" variant="primary" size="lg" loading={busy === 'submit'} className="w-full">
          {mfa ? 'Verify' : mode === 'signin' ? 'Sign in' : 'Create account'}
        </Button>

        {!mfa && (
          <div className="flex items-center gap-3 pt-1">
            <span className="h-px flex-1 bg-line" />
            <span className="zk-label">or</span>
            <span className="h-px flex-1 bg-line" />
          </div>
        )}
        {!mfa && (
          <Button
            variant="secondary"
            size="lg"
            className="w-full"
            icon={<FlaskConical />}
            loading={busy === 'demo'}
            onClick={() => run('demo', () => authApi.demoSession({}))}
          >
            Continue with a demo session
          </Button>
        )}
      </form>
    </Dialog>
  );
}
