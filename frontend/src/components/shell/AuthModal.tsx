import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, EyeOff, FlaskConical } from 'lucide-react';
import { Dialog, Button, Tabs, TextField, toast } from '../ui';
import {
  authApi,
  isApiError,
  type AuthProvidersResponse,
  type AuthResult,
} from '../../core/api';
import { SESSION_QUERY_KEY } from '../../core/api/useSession';
import {
  GoogleAuthSection,
  formatAuthErrorCode,
  hasAuthCallbackParams,
  type AuthMode,
} from './GoogleAuthSection';

export { hasAuthCallbackParams };

export interface AuthModalProps {
  open: boolean;
  onClose: () => void;
}

const DEFAULT_PROVIDERS: AuthProvidersResponse = {
  passwordEnabled: true,
  googleEnabled: true,
  googleMode: 'firebase',
  demoAccountsEnabled: false,
};

function errorMessage(err: unknown): string {
  if (isApiError(err)) return err.message || `Request failed (${err.status})`;
  return err instanceof Error ? err.message : 'Something went wrong';
}

/** Sign in / create account / Google Auth / dev demo session, wired to authApi + session query. */
export function AuthModal({ open, onClose }: AuthModalProps) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [mfa, setMfa] = useState<{ token: string; maskedEmail?: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<null | 'submit' | 'demo' | 'google'>(null);
  const [error, setError] = useState<string | null>(null);

  const providersQuery = useQuery<AuthProvidersResponse>({
    queryKey: ['auth', 'providers'],
    queryFn: () => authApi.getProviders(),
    staleTime: 5 * 60_000,
    enabled: open,
    retry: false,
  });
  const providers = providersQuery.data ?? DEFAULT_PROVIDERS;

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const authErr = params.get('auth_error');
    const mfaTok = params.get('mfa_challenge');
    if (!authErr && !mfaTok) return;

    if (mfaTok) {
      setMfa({
        token: mfaTok,
        maskedEmail: params.get('masked_email') ?? undefined,
      });
      setError(null);
    } else if (authErr) {
      setError(formatAuthErrorCode(authErr));
    }

    params.delete('auth_error');
    params.delete('mfa_challenge');
    params.delete('masked_email');
    const nextQs = params.toString();
    const nextUrl = `${window.location.pathname}${nextQs ? `?${nextQs}` : ''}${window.location.hash}`;
    window.history.replaceState({}, '', nextUrl);
  }, [open]);

  const reset = () => {
    setMode('signin');
    setPassword('');
    setShowPassword(false);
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
    const me = await qc.fetchQuery({
      queryKey: SESSION_QUERY_KEY,
      queryFn: () => authApi.getMeOptional(),
      staleTime: 0,
    });
    if (!me?.user?.id) {
      setError(
        'Sign-in succeeded, but your browser session could not be verified. Please allow cookies for this site and try again.'
      );
      setBusy(null);
      return;
    }
    void qc.invalidateQueries({ queryKey: ['galaxies'] });
    void qc.invalidateQueries({ queryKey: ['progression'] });
    void qc.invalidateQueries({ queryKey: ['empires'] });
    const displayName = me.user.displayName || res.user?.displayName;
    toast({ tone: 'ok', title: `Signed in${displayName ? ` as ${displayName}` : ''}` });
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

  const title = mfa
    ? 'Two-step verification'
    : mode === 'signin'
      ? 'Sign in to Zook Astro'
      : 'Create your account';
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
      width={420}
    >
      <div className="flex flex-col gap-3.5">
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

        {!mfa && (
          <GoogleAuthSection
            mode={mode}
            providers={providers}
            busy={busy !== null}
            onBusyChange={(isBusy) => setBusy(isBusy ? 'google' : null)}
            onError={setError}
            onAuthResult={finish}
          />
        )}

        <form id="zk-auth-form" onSubmit={onSubmit} className="flex flex-col gap-3.5">
          {mfa ? (
            <TextField
              id="zk-auth-otp"
              name="otp"
              label="Verification code"
              inputMode="numeric"
              autoComplete="one-time-code"
              enterKeyHint="done"
              autoFocus
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          ) : (
            <>
              {mode === 'signup' && (
                <TextField
                  id="zk-auth-name"
                  name="name"
                  label="Full name"
                  autoComplete="name"
                  enterKeyHint="next"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              )}
              <TextField
                id="zk-auth-email"
                name="email"
                label="Email"
                type="email"
                autoComplete="username"
                spellCheck={false}
                enterKeyHint="next"
                autoFocus={mode === 'signin'}
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <div className="flex flex-col gap-1.5 min-w-0">
                <label htmlFor="zk-auth-password" className="zk-label">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="zk-auth-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    enterKeyHint="done"
                    minLength={mode === 'signup' ? 8 : undefined}
                    required
                    aria-describedby={mode === 'signup' ? 'zk-auth-password-hint' : undefined}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-8 text-[13px] rounded-sm border border-line-strong bg-fill-1 text-ink placeholder:text-ink-3 pl-2.5 pr-9 shadow-[inset_0_1px_0_var(--zk-spec)] transition-[border-color,background-color,box-shadow] duration-200 hover:bg-fill-2 hover:border-line-strong focus-visible:outline-none focus-visible:border-signal/60 focus-visible:shadow-glow-ice"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 right-0 w-8 grid place-items-center text-ink-3 hover:text-ink cursor-pointer transition-colors"
                  >
                    {showPassword ? <EyeOff className="size-3.5" aria-hidden /> : <Eye className="size-3.5" aria-hidden />}
                  </button>
                </div>
                {mode === 'signup' && (
                  <p id="zk-auth-password-hint" className="text-[11px] text-ink-3">
                    At least 8 characters.
                  </p>
                )}
              </div>
            </>
          )}

          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={busy === 'submit'}
            disabled={busy !== null && busy !== 'submit'}
            className="w-full"
          >
            {mfa ? 'Verify' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </Button>
        </form>

        {!mfa && providers.demoAccountsEnabled && (
          <>
            <div className="flex items-center gap-3 pt-0.5">
              <span className="h-px flex-1 bg-line" />
              <span className="zk-label">dev only</span>
              <span className="h-px flex-1 bg-line" />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="md"
              className="w-full"
              icon={<FlaskConical />}
              loading={busy === 'demo'}
              disabled={busy !== null && busy !== 'demo'}
              onClick={() => run('demo', () => authApi.demoSession({}))}
            >
              Continue with a demo session
            </Button>
          </>
        )}
      </div>
    </Dialog>
  );
}
