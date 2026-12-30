import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { APP_CONFIG, type AuthConfig, type User } from '@atelier/shared';
import { apiRequest, ApiError } from '@/lib/api';

interface RegisterInput {
  email: string;
  password: string;
  displayName: string;
  avatarColor: string;
  initials: string;
  signupCode?: string;
}

interface UpdateProfileInput {
  displayName?: string;
  avatarColor?: string;
  initials?: string;
}

interface AuthContextValue {
  user: User | null;
  authConfig: AuthConfig;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (input: RegisterInput) => Promise<User>;
  logout: () => Promise<void>;
  updateProfile: (input: UpdateProfileInput) => Promise<User>;
}

const DEFAULT_AUTH_CONFIG: AuthConfig = {
  appName: APP_CONFIG.name,
  tagline: APP_CONFIG.tagline,
  signupCodeRequired: false,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authConfig, setAuthConfig] = useState<AuthConfig>(DEFAULT_AUTH_CONFIG);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const init = async () => {
      try {
        const [configRes, meRes] = await Promise.allSettled([
          apiRequest<AuthConfig>('/api/auth/config'),
          apiRequest<{ user: User }>('/api/auth/me'),
        ]);

        if (!active) return;

        if (configRes.status === 'fulfilled') {
          setAuthConfig(configRes.value);
          document.title = `${configRes.value.appName} — ${configRes.value.tagline}`;
        }

        if (meRes.status === 'fulfilled') {
          setUser(meRes.value.user);
        } else if (meRes.reason instanceof ApiError && meRes.reason.status === 401) {
          setUser(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void init();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiRequest<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    const res = await apiRequest<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' });
    setUser(null);
  }, []);

  const updateProfile = useCallback(async (input: UpdateProfileInput) => {
    const res = await apiRequest<{ user: User }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
    setUser(res.user);
    return res.user;
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, authConfig, loading, login, register, logout, updateProfile }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth doit être utilisé dans un AuthProvider.');
  }
  return ctx;
}
