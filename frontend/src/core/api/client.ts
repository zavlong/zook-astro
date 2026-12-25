/**
 * Zook Astro — Credentialed HTTP API Client
 *
 * Uses relative `/api` base path by default so Vite dev proxy, Nginx/Traefik,
 * and Firebase Hosting rewrites route identically with HttpOnly `zook_session` cookies.
 */

export const API_BASE_URL: string =
  (import.meta.env?.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') || '/api';

export interface ConflictDetails {
  expectedVersion?: number;
  currentVersion?: number;
  currentDelta?: unknown;
  currentOwner?: {
    resourceType?: string;
    galaxyId?: string;
    resourceId?: string;
    currentEmpireId?: string;
    currentEmpireName?: string;
    claimedByUserId?: string;
    currentVersion?: number;
    message?: string;
  };
  [key: string]: unknown;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details: ConflictDetails;

  constructor(status: number, code: string, message: string, details: ConflictDetails = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }

  get isForbidden(): boolean {
    return this.status === 403;
  }

  get isNotFound(): boolean {
    return this.status === 404;
  }

  get isConflict(): boolean {
    return this.status === 409;
  }
}

export function isApiError(err: unknown): err is ApiError {
  return err instanceof ApiError;
}

export function isUnauthorizedError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status === 401;
}

export function isConflictError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status === 409;
}

type UnauthorizedListener = (err: ApiError) => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

export function onApiUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  headers?: Record<string, string>;
  orgId?: string;
  signal?: AbortSignal;
  /** Suppress notifying global 401 listeners (useful for optional session probes). */
  ignoreUnauthorized?: boolean;
}

export function buildApiUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined | null>
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const fullPath = normalizedPath.startsWith('/api/')
    ? `${API_BASE_URL}${normalizedPath.slice(4)}`
    : normalizedPath === '/api'
    ? API_BASE_URL
    : `${API_BASE_URL}${normalizedPath}`;

  if (!query) return fullPath;

  const params = new URLSearchParams();
  for (const [key, val] of Object.entries(query)) {
    if (val !== undefined && val !== null && val !== '') {
      params.set(key, String(val));
    }
  }
  const qs = params.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}

function parseErrorPayload(
  status: number,
  statusText: string,
  rawBody: unknown
): ApiError {
  if (rawBody && typeof rawBody === 'object') {
    const record = rawBody as Record<string, unknown>;
    const errField = record.error;

    if (errField && typeof errField === 'object') {
      const errObj = errField as Record<string, unknown>;
      const code = typeof errObj.code === 'string' ? errObj.code : `http_${status}`;
      const message =
        typeof errObj.message === 'string' && errObj.message.trim()
          ? errObj.message
          : statusText || `Request failed with status ${status}`;
      return new ApiError(status, code, message, record as ConflictDetails);
    }

    if (typeof errField === 'string') {
      const message =
        typeof record.message === 'string' && record.message.trim()
          ? record.message
          : errField;
      return new ApiError(status, errField, message, record as ConflictDetails);
    }

    if (typeof record.message === 'string' && record.message.trim()) {
      return new ApiError(status, `http_${status}`, record.message, record as ConflictDetails);
    }
  }

  if (typeof rawBody === 'string' && rawBody.trim()) {
    return new ApiError(status, `http_${status}`, rawBody.trim());
  }

  return new ApiError(
    status,
    `http_${status}`,
    statusText || `HTTP ${status}`
  );
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {}
): Promise<T> {
  const {
    method = 'GET',
    body,
    query,
    headers = {},
    orgId,
    signal,
    ignoreUnauthorized = false,
  } = options;

  const url = buildApiUrl(path, query);
  const reqHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...headers,
  };

  let serializedBody: BodyInit | undefined;
  if (body !== undefined) {
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      serializedBody = body;
    } else if (typeof body === 'string') {
      reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
      serializedBody = body;
    } else {
      reqHeaders['Content-Type'] = reqHeaders['Content-Type'] || 'application/json';
      serializedBody = JSON.stringify(body);
    }
  }

  if (orgId) {
    reqHeaders['X-Org-ID'] = orgId;
  }

  const response = await fetch(url, {
    method,
    credentials: 'include',
    headers: reqHeaders,
    body: serializedBody,
    signal,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();
  let parsed: unknown = null;

  if (text) {
    if (contentType.includes('application/json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    } else {
      parsed = text;
    }
  }

  if (!response.ok) {
    const apiErr = parseErrorPayload(response.status, response.statusText, parsed);
    if (apiErr.status === 401 && !ignoreUnauthorized) {
      for (const listener of unauthorizedListeners) {
        try {
          listener(apiErr);
        } catch {
          // Ignore listener errors
        }
      }
    }
    throw apiErr;
  }

  return parsed as T;
}

export const apiClient = {
  get: <T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'GET' }),
  post: <T>(path: string, body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'POST', body }),
  put: <T>(path: string, body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'PATCH', body }),
  delete: <T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
    apiRequest<T>(path, { ...options, method: 'DELETE' }),
};
