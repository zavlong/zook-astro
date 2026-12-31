import type { FirebaseOptions } from 'firebase/app';

const FIREBASE_APP_NAME = 'zook-astro-auth';

export interface FirebaseRuntimeConfig extends FirebaseOptions {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
}

/**
 * Public Firebase web client configuration for `zook-astro` (identical to what Firebase Hosting
 * serves at `https://zook-astro.web.app/__/firebase/init.json`; zero private secrets).
 * Used as fallback on non-Firebase-Hosting origins (e.g. local Docker / Vite dev) so clicking
 * Google opens the real Google Sign-In popup instead of a fake local form.
 */
export const DEFAULT_FIREBASE_CONFIG: FirebaseRuntimeConfig = {
  apiKey: 'AIzaSyDxIz26RpZAcNrI6gIoEKQb7OAsZhODnhw',
  authDomain: 'zook-astro.firebaseapp.com',
  projectId: 'zook-astro',
  storageBucket: 'zook-astro.firebasestorage.app',
  messagingSenderId: '990008392270',
};

const envConfig: FirebaseRuntimeConfig = {
  apiKey: (import.meta.env?.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || '',
  authDomain: (import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() || '',
  projectId: (import.meta.env?.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() || '',
  storageBucket: (import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() || '',
  messagingSenderId: (import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() || '',
  appId: (import.meta.env?.VITE_FIREBASE_APP_ID as string | undefined)?.trim() || '',
};

let cachedConfigPromise: Promise<FirebaseRuntimeConfig> | null = null;

function isCompleteConfig(cfg: FirebaseRuntimeConfig | null | undefined): cfg is FirebaseRuntimeConfig {
  return Boolean(cfg?.apiKey?.trim() && cfg?.projectId?.trim());
}

function normalizeConfig(cfg: FirebaseRuntimeConfig): FirebaseRuntimeConfig {
  const projectId = cfg.projectId!.trim();
  return {
    ...cfg,
    apiKey: cfg.apiKey!.trim(),
    projectId,
    authDomain: cfg.authDomain?.trim() || `${projectId}.firebaseapp.com`,
  };
}

/** Clears the cached Firebase Hosting config promise (used by unit tests). */
export function resetFirebaseConfigCache(): void {
  cachedConfigPromise = null;
}

/**
 * Resolves Firebase web configuration from optional `VITE_FIREBASE_*` build-time env vars,
 * Firebase Hosting's runtime `/__/firebase/init.json` endpoint, or `DEFAULT_FIREBASE_CONFIG`
 * when running outside Firebase Hosting (e.g. local Docker / Vite dev).
 */
export async function loadFirebaseHostingConfig(
  fetchImpl: typeof fetch = fetch,
  overrideEnv?: FirebaseRuntimeConfig,
  allowDefaultFallback = true
): Promise<FirebaseRuntimeConfig> {
  const staticCfg = overrideEnv ?? envConfig;
  if (isCompleteConfig(staticCfg)) {
    return normalizeConfig(staticCfg);
  }

  const runLoad = async (): Promise<FirebaseRuntimeConfig> => {
    try {
      const init: RequestInit = { cache: 'no-store' };
      if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        init.signal = AbortSignal.timeout(4000);
      }
      const res = await fetchImpl('/__/firebase/init.json', init);
      if (!res.ok) {
        throw new Error(`Firebase hosting config unavailable (${res.status})`);
      }
      const ct = res.headers.get('content-type') ?? '';
      if (!ct.includes('json')) {
        throw new Error('Firebase hosting config returned non-JSON response');
      }
      const cfg = (await res.json()) as FirebaseRuntimeConfig;
      if (!isCompleteConfig(cfg)) {
        throw new Error('Firebase Auth configuration is incomplete on this host');
      }
      return normalizeConfig(cfg);
    } catch (err) {
      if (allowDefaultFallback) {
        return normalizeConfig(DEFAULT_FIREBASE_CONFIG);
      }
      throw err;
    }
  };

  if (fetchImpl !== fetch || !allowDefaultFallback) {
    return runLoad();
  }

  if (!cachedConfigPromise) {
    cachedConfigPromise = runLoad().catch((err) => {
      cachedConfigPromise = null;
      throw err;
    });
  }

  return cachedConfigPromise;
}

/** Returns true when a Firebase popup failure was simply the user closing or cancelling the popup. */
export function isGooglePopupDismissedError(err: unknown): boolean {
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    msg.includes('popup-closed-by-user') ||
    msg.includes('cancelled-popup-request')
  );
}

/** Converts common Firebase Google Auth error codes into concise user-facing copy. */
export function formatFirebaseGoogleError(err: unknown): string {
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
  switch (code) {
    case 'auth/configuration-not-found':
      return 'Google Sign-In is not enabled yet in Firebase Authentication for project zook-astro. Enable Google under Firebase Console → Authentication → Sign-in method (or add Google OAuth credentials in Admin HQ → Integrations Vault).';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for Google Sign-In in Firebase Authentication. Add this host under Authorized domains in Firebase Console (or open http://localhost:18180 / https://zook-astro.web.app).';
    case 'auth/network-request-failed':
      return 'Network error while connecting to Google Sign-In. Please check your connection and try again.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled in the Firebase project yet. Enable it under Firebase Console → Authentication → Sign-in method.';
    default:
      return err instanceof Error ? err.message : 'Google sign-in failed';
  }
}

/**
 * Triggers a Firebase Google Sign-In popup using dynamic imports so zero Firebase SDK bytes
 * are loaded on initial page load. Returns the verified Firebase ID token for backend exchange.
 */
export async function signInWithFirebaseGoogle(): Promise<string> {
  const cfg = await loadFirebaseHostingConfig();
  const [{ getApp, getApps, initializeApp }, { getAuth, GoogleAuthProvider, signInWithPopup, signOut }] =
    await Promise.all([import('firebase/app'), import('firebase/auth')]);

  const app = getApps().some((a) => a.name === FIREBASE_APP_NAME)
    ? getApp(FIREBASE_APP_NAME)
    : initializeApp(cfg, FIREBASE_APP_NAME);
  const auth = getAuth(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  const cred = await signInWithPopup(auth, provider);
  const idToken = await cred.user.getIdToken();
  void signOut(auth).catch(() => undefined);
  return idToken;
}
