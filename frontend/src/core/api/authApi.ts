import { apiClient, buildApiUrl, isUnauthorizedError } from './client';

export type GoogleAuthMode = 'oauth' | 'firebase' | 'dev_simulator' | 'disabled';

export interface AuthProvidersResponse {
  passwordEnabled: boolean;
  googleEnabled: boolean;
  googleMode: GoogleAuthMode;
  demoAccountsEnabled: boolean;
}

export type PlatformRole =
  | 'user'
  | 'super_admin'
  | 'ops_support'
  | 'finance_analytics'
  | 'support_readonly';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  avatarUrl?: string;
  platformRole: PlatformRole;
  status: 'active' | 'suspended';
  emailVerified: boolean;
  mfaEnabled: boolean;
  mfaMethod: string;
  sessionVersion: number;
  lockedUntil?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionClaims {
  typ: string;
  user_id: string;
  email: string;
  platform_role: PlatformRole;
  org_id?: string;
  session_version: number;
  iat: string;
  exp: string;
}

export interface AuthResult {
  user?: AuthUser;
  mfaRequired?: boolean;
  mfaChallengeToken?: string;
  maskedEmail?: string;
}

export interface MeResponse {
  user: AuthUser;
  claims: SessionClaims;
}

export interface SignupInput {
  email: string;
  password: string;
  displayName: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export const authApi = {
  getMe: (): Promise<MeResponse> =>
    apiClient.get<MeResponse>('/auth/me', { ignoreUnauthorized: true }),

  getMeOptional: async (): Promise<MeResponse | null> => {
    try {
      return await apiClient.get<MeResponse>('/auth/me', { ignoreUnauthorized: true });
    } catch (err) {
      if (isUnauthorizedError(err)) {
        return null;
      }
      throw err;
    }
  },

  login: (input: LoginInput): Promise<AuthResult> =>
    apiClient.post<AuthResult>('/auth/login', input),

  signup: (input: SignupInput): Promise<AuthResult> =>
    apiClient.post<AuthResult>('/auth/signup', input),

  logout: (): Promise<{ ok: boolean }> =>
    apiClient.post<{ ok: boolean }>('/auth/logout'),

  logoutAll: (): Promise<{ ok: boolean; sessionVersion: number }> =>
    apiClient.post<{ ok: boolean; sessionVersion: number }>('/auth/logout-all'),

  verifyMfa: (challengeToken: string, code: string): Promise<AuthResult> =>
    apiClient.post<AuthResult>('/auth/mfa/verify', { challengeToken, code }),

  demoSession: (input: { email?: string; role?: PlatformRole | string } = {}): Promise<AuthResult> =>
    apiClient.post<AuthResult>('/auth/demo-session', input),

  getProviders: (): Promise<AuthProvidersResponse> =>
    apiClient.get<AuthProvidersResponse>('/auth/providers', { ignoreUnauthorized: true }),

  loginWithFirebaseGoogle: (idToken: string): Promise<AuthResult> =>
    apiClient.post<AuthResult>('/auth/google/firebase', { idToken }),

  loginWithGoogleDev: (input: { email: string; displayName?: string }): Promise<AuthResult> =>
    apiClient.post<AuthResult>('/auth/google/dev-login', input),

  getGoogleOAuthStartUrl: (nextPath = '/'): string => {
    const safeNext = nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/';
    return buildApiUrl('/auth/google/start', { next: safeNext });
  },
};
