import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Badge, Button, TextField } from '../ui';
import { authApi, type AuthProvidersResponse, type AuthResult } from '../../core/api';
import {
  formatFirebaseGoogleError,
  isGooglePopupDismissedError,
  signInWithFirebaseGoogle,
} from '../../core/auth/firebaseGoogleAuth';

export type AuthMode = 'signin' | 'signup';

const DEV_GOOGLE_ACCOUNTS = [
  { label: 'Explorer Account', displayName: 'Astro Explorer', email: 'explorer@gmail.com' },
  { label: 'Admin Account', displayName: 'Zook Astro Admin', email: 'admin@zook.localhost' },
];

export function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

/** Returns true if the URL query string carries a Google OAuth callback error or MFA challenge. */
export function hasAuthCallbackParams(search?: string): boolean {
  if (typeof window === 'undefined' && search === undefined) return false;
  const params = new URLSearchParams(search ?? window.location.search);
  return params.has('auth_error') || params.has('mfa_challenge');
}

export function formatAuthErrorCode(raw: string): string {
  switch (raw) {
    case 'google_oauth_not_configured':
      return 'Google OAuth is not configured on this server yet.';
    case 'account_conflict_unverified':
      return 'An unverified password account already exists for this email. Sign in with your password and verify your email first.';
    case 'account_suspended':
      return 'This account is suspended.';
    case 'invalid_oauth_state':
      return 'Google sign-in session expired or did not match. Please try again.';
    case 'google_oauth_access_denied':
      return 'Google sign-in was cancelled.';
    default:
      return `Google authentication failed: ${raw.replace(/_/g, ' ')}`;
  }
}

export interface GoogleAuthSectionProps {
  mode: AuthMode;
  providers: AuthProvidersResponse;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onError: (msg: string | null) => void;
  onAuthResult: (res: AuthResult) => Promise<void>;
}

export function GoogleAuthSection({
  mode,
  providers,
  busy,
  onBusyChange,
  onError,
  onAuthResult,
}: GoogleAuthSectionProps) {
  const [chooserOpen, setChooserOpen] = useState(false);
  const [customEmail, setCustomEmail] = useState('');
  const [customName, setCustomName] = useState('');

  if (!providers.googleEnabled || providers.googleMode === 'disabled') {
    return null;
  }

  const label = mode === 'signin' ? 'Sign in with Google' : 'Create account with Google';

  const handlePrimaryClick = async () => {
    onError(null);
    if (providers.googleMode === 'oauth') {
      const nextPath =
        typeof window !== 'undefined' && window.location.pathname.startsWith('/admin')
          ? window.location.pathname
          : '/';
      window.location.assign(authApi.getGoogleOAuthStartUrl(nextPath));
      return;
    }
    if (providers.googleMode === 'firebase') {
      onBusyChange(true);
      try {
        const idToken = await signInWithFirebaseGoogle();
        const res = await authApi.loginWithFirebaseGoogle(idToken);
        await onAuthResult(res);
      } catch (err) {
        if (!isGooglePopupDismissedError(err)) {
          onError(formatFirebaseGoogleError(err));
        }
        onBusyChange(false);
      }
      return;
    }
    setChooserOpen((prev) => !prev);
  };

  const submitDevGoogle = async (email: string, displayName?: string) => {
    onError(null);
    onBusyChange(true);
    try {
      const res = await authApi.loginWithGoogleDev({ email: email.trim(), displayName: displayName?.trim() });
      setChooserOpen(false);
      await onAuthResult(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Google sign-in failed');
      onBusyChange(false);
    }
  };

  return (
    <div className="flex flex-col gap-2.5">
      <button
        type="button"
        disabled={busy}
        onClick={() => void handlePrimaryClick()}
        className="w-full h-11 px-4 rounded-sm bg-white hover:bg-slate-100 text-slate-900 border border-white/25 font-semibold text-[13px] flex items-center justify-center gap-2.5 shadow-sm transition-[background-color,box-shadow,transform] cursor-pointer active:translate-y-px disabled:opacity-50 disabled:pointer-events-none"
      >
        {busy ? <Loader2 className="size-4 animate-spin text-slate-700" aria-hidden /> : <GoogleMark />}
        <span>{label}</span>
      </button>

      {chooserOpen && providers.googleMode === 'dev_simulator' && (
        <div className="rounded-sm border border-line-strong bg-surface-2 p-3 flex flex-col gap-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-ink">
              {mode === 'signin' ? 'Choose a Google account' : 'Create account via Google'}
            </span>
            <Badge tone="warn">Local dev</Badge>
          </div>

          {mode === 'signin' && (
            <div className="flex flex-col gap-1.5">
              {DEV_GOOGLE_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  disabled={busy}
                  onClick={() => void submitDevGoogle(acc.email, acc.displayName)}
                  className="flex w-full items-center justify-between rounded-xs border border-line bg-fill-1 px-2.5 py-2 text-left transition-colors hover:border-signal/50 hover:bg-fill-2 cursor-pointer disabled:opacity-50"
                >
                  <span className="min-w-0">
                    <span className="block font-medium text-ink truncate">{acc.displayName}</span>
                    <span className="block font-mono text-[11px] text-ink-3 truncate">{acc.email}</span>
                  </span>
                  <span className="text-[11px] font-medium text-signal shrink-0 ml-2">Sign in</span>
                </button>
              ))}
            </div>
          )}

          <div className={mode === 'signin' ? 'border-t border-line pt-2.5 flex flex-col gap-2' : 'flex flex-col gap-2'}>
            {mode === 'signin' && (
              <p className="text-[11px] text-ink-3">Or continue with any Google email:</p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <TextField
                id="zk-dev-google-email"
                label="Google email"
                size="sm"
                type="email"
                spellCheck={false}
                placeholder="you@gmail.com"
                value={customEmail}
                onChange={(e) => setCustomEmail(e.target.value)}
              />
              <TextField
                id="zk-dev-google-name"
                label="Full name"
                size="sm"
                type="text"
                placeholder="Alex Mercer"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
              />
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="w-full"
              disabled={busy || !customEmail.includes('@')}
              onClick={() => void submitDevGoogle(customEmail, customName)}
            >
              {mode === 'signin' ? 'Continue as Google user' : 'Create account via Google'}
            </Button>
          </div>
          <p className="text-[10.5px] leading-snug text-ink-3">
            Local development simulator. Staging and production use Google OAuth / Firebase Google Sign-In automatically.
          </p>
        </div>
      )}

      <div className="flex items-center gap-3 pt-1">
        <span className="h-px flex-1 bg-line" />
        <span className="zk-label">
          {mode === 'signin' ? 'or sign in with email' : 'or create with email'}
        </span>
        <span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}
