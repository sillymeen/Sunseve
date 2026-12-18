// Session state: the access token lives in api.ts memory, the user here.
// A reload restores the session from the refresh cookie.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, refreshSession, request, setAccessToken } from './api';
import type { Session, User } from './types';

type Status = 'loading' | 'anonymous' | 'authenticated';

interface SessionValue {
  status: Status;
  user: User | null;
  requestMagicLink: (email: string) => Promise<void>;
  verifyMagicLink: (token: string) => Promise<void>;
  loginWithPassword: (email: string, password: string) => Promise<void>;
  setPassword: (password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<SessionValue | null>(null);

function accept(session: Session): User {
  setAccessToken(session.accessToken);
  return session.user;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<User | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const restored = await refreshSession();
      if (!active) return;
      if (!restored) {
        setStatus('anonymous');
        return;
      }
      try {
        const current = await request<User>('/auth/me');
        if (!active) return;
        setUser(current);
        setStatus('authenticated');
      } catch {
        if (!active) return;
        setAccessToken(null);
        setStatus('anonymous');
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const requestMagicLink = useCallback(async (email: string) => {
    await request('/auth/magic-link', { method: 'POST', body: { email }, auth: false });
  }, []);

  const verifyMagicLink = useCallback(async (token: string) => {
    const session = await request<Session>('/auth/verify', { method: 'POST', body: { token }, auth: false });
    setUser(accept(session));
    setStatus('authenticated');
  }, []);

  const loginWithPassword = useCallback(async (email: string, password: string) => {
    const session = await request<Session>('/auth/password/login', {
      method: 'POST',
      body: { email, password },
      auth: false,
    });
    setUser(accept(session));
    setStatus('authenticated');
  }, []);

  const setPassword = useCallback(async (password: string) => {
    await request('/auth/password/set', { method: 'POST', body: { password } });
    setUser((current) => (current ? { ...current, hasPassword: true } : current));
  }, []);

  const signOut = useCallback(async () => {
    try {
      await request('/auth/logout', { method: 'POST' });
    } catch (error) {
      // A dead access token still must clear local state.
      if (!(error instanceof ApiError)) throw error;
    }
    setAccessToken(null);
    setUser(null);
    setStatus('anonymous');
  }, []);

  const value = useMemo<SessionValue>(
    () => ({ status, user, requestMagicLink, verifyMagicLink, loginWithPassword, setPassword, signOut }),
    [status, user, requestMagicLink, verifyMagicLink, loginWithPassword, setPassword, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
