import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { authApi } from './authApi';

describe('authApi Google authentication helpers', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('fetches active auth providers from /api/auth/providers', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          passwordEnabled: true,
          googleEnabled: true,
          googleMode: 'firebase',
          demoAccountsEnabled: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const providers = await authApi.getProviders();
    expect(providers).toEqual({
      passwordEnabled: true,
      googleEnabled: true,
      googleMode: 'firebase',
      demoAccountsEnabled: false,
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/auth/providers');
    expect(init.credentials).toBe('include');
  });

  it('posts Firebase ID token to /api/auth/google/firebase', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ user: { id: 'u-1', email: 'pilot@gmail.com', displayName: 'Pilot' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await authApi.loginWithFirebaseGoogle('mock-id-token');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/auth/google/firebase');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ idToken: 'mock-id-token' });
  });

  it('posts dev simulator payload to /api/auth/google/dev-login', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ user: { id: 'u-2', email: 'dev@gmail.com', displayName: 'Dev' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await authApi.loginWithGoogleDev({ email: 'dev@gmail.com', displayName: 'Dev' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/auth/google/dev-login');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ email: 'dev@gmail.com', displayName: 'Dev' });
  });

  it('builds safe relative Google OAuth start URLs', () => {
    expect(authApi.getGoogleOAuthStartUrl('/admin')).toBe('/api/auth/google/start?next=%2Fadmin');
    expect(authApi.getGoogleOAuthStartUrl('//evil.example')).toBe('/api/auth/google/start?next=%2F');
  });
});
