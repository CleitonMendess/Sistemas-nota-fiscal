'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  apiFetch,
  refreshSession,
  SessionUser,
  setAccessToken,
  UserUiPreferences,
} from '@/lib/api';

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  login: (email: string, senha: string) => Promise<SessionUser>;
  logout: () => Promise<void>;
  savePreferences: (prefs: UserUiPreferences) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    refreshSession()
      .then((u) => {
        if (active) setUser(u);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, senha: string) => {
    const res = await apiFetch<{ token: string; usuario: SessionUser }>('/auth/login', {
      method: 'POST',
      body: { email, senha },
      skipAuth: true,
    });
    setAccessToken(res.token);
    setUser(res.usuario);
    return res.usuario;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  const savePreferences = useCallback(async (prefs: UserUiPreferences) => {
    const res = await apiFetch<{ preferenciasUi: UserUiPreferences }>('/auth/preferencias', {
      method: 'PATCH',
      body: prefs,
    });
    setUser((prev) => (prev ? { ...prev, preferenciasUi: res.preferenciasUi } : prev));
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, savePreferences }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
