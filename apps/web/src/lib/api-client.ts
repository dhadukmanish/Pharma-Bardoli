/**
 * The one way the panel talks to the API.
 *
 * It unwraps the `{ success, data }` envelope so callers deal in the payload, and turns a
 * failure into a thrown `ApiError` carrying the per-field messages a form needs. Nothing
 * else in the app should call `fetch` directly.
 */

import type { ApiResponse, Paginated } from '@bpa/types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public fields?: Record<string, string>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const BASE = '/api/v1';

/**
 * The access token, in memory only - see the note in auth-store.ts for why it is not in
 * localStorage. The store owns it; this module just attaches it.
 */
let accessToken: string | null = null;

export const setAccessToken = (token: string | null) => {
  accessToken = token;
};

/**
 * Called when the server says the session is over, so the app can show the login page.
 * A callback rather than an import of the store, which would be a cycle.
 */
type SessionEndedHandler = (message?: string) => void;
let onSessionEnded: SessionEndedHandler | null = null;
export const setSessionEndedHandler = (fn: SessionEndedHandler | null) => {
  onSessionEnded = fn;
};

/** Refreshing and signing in must not be treated as "your session ended". */
const isAuthRoute = (path: string) =>
  path.startsWith('/auth/refresh') || path.startsWith('/auth/login') || path.startsWith('/auth/logout');

const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      // The refresh token is an httpOnly cookie, so every call has to carry it.
      credentials: 'include',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...init.headers,
      },
      ...init,
    });
  } catch {
    // A dead dev server or a dropped connection, not an API answer. Say so plainly
    // rather than letting a JSON parse failure surface instead.
    throw new ApiError(0, 'Could not reach the server. Is the API running?', 'NETWORK');
  }

  const text = await res.text();
  let body: ApiResponse<T> | null = null;
  if (text) {
    try {
      body = JSON.parse(text) as ApiResponse<T>;
    } catch {
      throw new ApiError(res.status, `The server answered with something unexpected (HTTP ${res.status})`);
    }
  }

  if (!res.ok || !body || body.success === false) {
    const err = body && body.success === false ? body.error : undefined;
    const apiError = new ApiError(
      res.status,
      err?.message ?? `Request failed (HTTP ${res.status})`,
      err?.code,
      err?.fields,
    );

    /**
     * A 401 on an ordinary call means the access token died between the scheduled
     * refreshes - a password change elsewhere, a revoked role, a restarted server. Tell
     * the app so it shows the login page once, rather than letting every open query fail
     * with its own error toast.
     */
    if (res.status === 401 && !isAuthRoute(path)) {
      accessToken = null;
      onSessionEnded?.(apiError.message);
    }

    throw apiError;
  }

  return body.data;
};

export const api = {
  /**
   * The Authorization header on its own, for the one case that cannot go through
   * `request()`: a multipart upload, where the browser has to set its own Content-Type
   * with the boundary and so the body cannot be JSON.
   */
  authHeader: (): Record<string, string> =>
    accessToken ? { Authorization: `Bearer ${accessToken}` } : {},

  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: body === undefined ? undefined : JSON.stringify(body) }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),

  /** Lists come back as `{ items, pagination }` - see packages/types/src/common.ts. */
  list: <T>(path: string, query?: Record<string, string | number | undefined>) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(query ?? {})) {
      if (v !== undefined && v !== '') params.set(k, String(v));
    }
    const qs = params.toString();
    return request<Paginated<T>>(qs ? `${path}?${qs}` : path);
  },
};

export interface HealthReport {
  status: string;
  database: string;
  env: string;
  time: string;
}
