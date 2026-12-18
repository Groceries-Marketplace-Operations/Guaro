import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { Account } from '../types';
import { authApi } from '../api';

interface AuthCtx {
  account: Account | null;
  token: string | null;
  login: (token: string, account: Account) => void;
  logout: () => void;
  loading: boolean;
}

const Ctx = createContext<AuthCtx>({} as AuthCtx);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  useEffect(() => {
    const stored = localStorage.getItem('token');
    if (!stored) { setLoading(false); return; }
    authApi.me()
      .then((r) => {
        const fresh = r.data.token ?? stored;
        if (fresh !== stored) localStorage.setItem('token', fresh);
        setToken(fresh);
        setAccount(r.data);
      })
      .catch(() => { localStorage.removeItem('token'); localStorage.removeItem('account'); })
      .finally(() => setLoading(false));
  }, []);

  // Recheck effective grants when the user returns to the app. Do not extend
  // idle sessions with a timer or replace a session changed in another tab.
  useEffect(() => {
    if (!account || !token) return;
    let pending = false;
    let active = true;
    const refresh = async () => {
      if (pending || document.hidden || localStorage.getItem('token') !== token) return;
      pending = true;
      try {
        const { data } = await authApi.me();
        if (!active || localStorage.getItem('token') !== token || data.id !== account.id) return;
        const fingerprint = (a: Account) => JSON.stringify([
          a.sectionId, [...a.roles].sort(), [...(a.permissions ?? [])].sort(),
          a.adminModules, a.bpoPermissions,
        ]);
        if (fingerprint(data) !== fingerprint(account)) {
          const fresh = data.token ?? token;
          localStorage.setItem('token', fresh);
          localStorage.setItem('account', JSON.stringify(data));
          setToken(fresh);
          setAccount(data);
          // Reset mounted observers too, so a revoked permission cannot leave
          // the previous account scope visible in an already open screen.
          void qc.resetQueries();
        } else {
          // Per-user section overrides can change without changing the JWT.
          void qc.invalidateQueries({ queryKey: ['task-types', 'for-creation'] });
        }
      } catch {
        // The HTTP interceptor handles expired sessions. Keep the current
        // session usable if the network is temporarily unavailable.
      } finally {
        pending = false;
      }
    };
    window.addEventListener('focus', refresh);
    return () => { active = false; window.removeEventListener('focus', refresh); };
  }, [account, token, qc]);

  const login = useCallback((t: string, a: Account) => {
    qc.clear(); // clear all cached data from previous user
    localStorage.setItem('token', t);
    localStorage.setItem('account', JSON.stringify(a));
    setToken(t); setAccount(a);
  }, [qc]);

  const logout = useCallback(() => {
    qc.clear(); // clear all cached data on logout
    localStorage.removeItem('token');
    localStorage.removeItem('account');
    setToken(null); setAccount(null);
  }, [qc]);

  return <Ctx.Provider value={{ account, token, login, logout, loading }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
