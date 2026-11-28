/**
 * The session, held in memory.
 *
 * The access token is a plain module variable, never localStorage or sessionStorage.
 * Anything that can run script in this page can read those, so a single XSS bug would
 * hand over a working session. The long-lived half of the session is the httpOnly refresh
 * cookie, which script cannot read at all; on a reload the panel asks /auth/refresh for a
 * new access token and is signed in again without the user noticing.
 *
 * The cost of that choice is one network round trip on every page load, and the
 * `status: 'loading'` state the app shell waits on.
 */

import { create } from 'zustand';
import type { SessionUser } from '@bpa/types';
import { ApiError, api, setAccessToken, setSessionEndedHandler } from './api-client';

interface LoginResponse {
  user: SessionUser;
  accessToken: string;
  expiresIn: number;
}

export type AuthStatus = 'loading' | 'signed-in' | 'signed-out';

interface AuthState {
  status: AuthStatus;
  user: SessionUser | null;
  /** Shown once after a session is cut short, so the login page can explain why. */
  notice: string | null;

  restore: () => Promise<void>;
  signIn: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  signOut: () => Promise<void>;
  /** After a password change: every token was revoked, so this is a sign-out. */
  endSession: (notice?: string) => void;
  setUser: (user: SessionUser) => void;
}

let refreshTimer: ReturnType<typeof setTimeout> | undefined;

export const useAuth = create<AuthState>((set, get) => {
  /**
   * Renew a minute before the access token expires rather than waiting for a 401. The
   * floor of 30s stops a very short TTL from turning into a request loop.
   */
  const scheduleRefresh = (expiresIn: number) => {
    if (refreshTimer) clearTimeout(refreshTimer);
    const delay = Math.max(30, expiresIn - 60) * 1000;
    refreshTimer = setTimeout(() => void silentRefresh(), delay);
  };

  const adopt = (res: LoginResponse) => {
    setAccessToken(res.accessToken);
    scheduleRefresh(res.expiresIn);
    set({ status: 'signed-in', user: res.user, notice: null });
  };

  const silentRefresh = async () => {
    try {
      adopt(await api.post<LoginResponse>('/auth/refresh'));
    } catch (err) {
      // A refresh that fails is the end of the session, whatever the reason. Carry the
      // server's own wording through - "ended for security" means something specific.
      const message =
        err instanceof ApiError && err.status === 401 && err.code !== 'NETWORK'
          ? err.message
          : undefined;
      get().endSession(message);
    }
  };

  return {
    status: 'loading',
    user: null,
    notice: null,

    restore: async () => {
      try {
        adopt(await api.post<LoginResponse>('/auth/refresh'));
      } catch {
        // No cookie, or a dead one. Nothing to say: this is simply a visitor who is not
        // signed in, which is the ordinary case on a first visit.
        setAccessToken(null);
        set({ status: 'signed-out', user: null });
      }
    },

    signIn: async (email, password, rememberMe) => {
      const res = await api.post<LoginResponse>('/auth/login', { email, password, rememberMe });
      adopt(res);
    },

    signOut: async () => {
      try {
        await api.post('/auth/logout');
      } catch {
        // The cookie may already be gone. Sign out locally regardless - refusing to let
        // someone out of a session is worse than a stale row in the database.
      }
      get().endSession();
    },

    endSession: (notice) => {
      if (refreshTimer) clearTimeout(refreshTimer);
      setAccessToken(null);
      set({ status: 'signed-out', user: null, notice: notice ?? null });
    },

    setUser: (user) => set({ user }),
  };
});

/**
 * Lets the api-client end the session on an unexpected 401 without importing the store,
 * which would be a cycle. Called once at startup.
 */
export const connectAuthToApiClient = () => {
  setSessionEndedHandler((message) => useAuth.getState().endSession(message));
};
