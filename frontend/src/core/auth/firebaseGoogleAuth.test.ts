import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  DEFAULT_FIREBASE_CONFIG,
  formatFirebaseGoogleError,
  isGooglePopupDismissedError,
  loadFirebaseHostingConfig,
  resetFirebaseConfigCache,
} from './firebaseGoogleAuth';

describe('firebaseGoogleAuth helpers', () => {
  beforeEach(() => {
    resetFirebaseConfigCache();
  });

  it('returns build-time env override without hitting /__/firebase/init.json', async () => {
    const fetchMock = vi.fn();
    const cfg = await loadFirebaseHostingConfig(fetchMock as unknown as typeof fetch, {
      apiKey: 'AIzaTestKey',
      projectId: 'zook-astro',
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cfg).toEqual({
      apiKey: 'AIzaTestKey',
      projectId: 'zook-astro',
      authDomain: 'zook-astro.firebaseapp.com',
    });
  });

  it('loads runtime config from /__/firebase/init.json and fills default authDomain', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ apiKey: 'AIzaHostKey', projectId: 'zook-astro' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    const cfg = await loadFirebaseHostingConfig(fetchMock as unknown as typeof fetch, {});
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/__/firebase/init.json');
    expect(cfg.authDomain).toBe('zook-astro.firebaseapp.com');
  });

  it('falls back to DEFAULT_FIREBASE_CONFIG when hosting init.json returns HTML or 404', async () => {
    const htmlFallback = vi.fn().mockResolvedValue(
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })
    );
    const cfg1 = await loadFirebaseHostingConfig(htmlFallback as unknown as typeof fetch, {});
    expect(cfg1.projectId).toBe(DEFAULT_FIREBASE_CONFIG.projectId);
    expect(cfg1.apiKey).toBe(DEFAULT_FIREBASE_CONFIG.apiKey);

    const notFound = vi.fn().mockResolvedValue(new Response('not found', { status: 404 }));
    const cfg2 = await loadFirebaseHostingConfig(notFound as unknown as typeof fetch, {});
    expect(cfg2.projectId).toBe(DEFAULT_FIREBASE_CONFIG.projectId);
  });

  it('rejects incomplete or failed hosting config when allowDefaultFallback is false', async () => {
    const badStatus = vi.fn().mockResolvedValue(new Response('not found', { status: 404 }));
    await expect(
      loadFirebaseHostingConfig(badStatus as unknown as typeof fetch, {}, false)
    ).rejects.toThrow(/404/);

    const incomplete = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ projectId: 'zook-astro' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    await expect(
      loadFirebaseHostingConfig(incomplete as unknown as typeof fetch, {}, false)
    ).rejects.toThrow(/incomplete/i);
  });

  it('resets cached config promise after a failed fetch so retries succeed', async () => {
    const origFetch = globalThis.fetch;
    try {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(new Response('err', { status: 503 }))
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ apiKey: 'AIzaRetryKey', projectId: 'zook-astro' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      await expect(loadFirebaseHostingConfig(fetch, {}, false)).rejects.toThrow(/503/);
      const cfg = await loadFirebaseHostingConfig(fetch, {}, false);
      expect(cfg.apiKey).toBe('AIzaRetryKey');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('detects popup dismissal errors and formats friendly Firebase error messages', () => {
    expect(isGooglePopupDismissedError({ code: 'auth/popup-closed-by-user' })).toBe(true);
    expect(isGooglePopupDismissedError({ code: 'auth/cancelled-popup-request' })).toBe(true);
    expect(isGooglePopupDismissedError(new Error('Firebase: popup-closed-by-user'))).toBe(true);
    expect(isGooglePopupDismissedError({ code: 'auth/popup-blocked' })).toBe(false);

    expect(formatFirebaseGoogleError({ code: 'auth/configuration-not-found' })).toMatch(/zook-astro/i);
    expect(formatFirebaseGoogleError({ code: 'auth/popup-blocked' })).toMatch(/blocked/i);
    expect(formatFirebaseGoogleError({ code: 'auth/unauthorized-domain' })).toMatch(/domain/i);
    expect(formatFirebaseGoogleError({ code: 'auth/operation-not-allowed' })).toMatch(/not enabled/i);
    expect(formatFirebaseGoogleError(new Error('custom boom'))).toBe('custom boom');
  });
});
