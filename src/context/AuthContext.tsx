import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { setUnauthorizedHandler } from '../lib/api';

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string | null;
  photoURL?: string | null;
}

export interface AuthStatus {
  configured: boolean;
  mode: 'passcode' | 'claimed' | 'setup';
  emailHint: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  signingIn: boolean;
  authError: string | null;
  authStatus: AuthStatus | null;
  loginWithPasscode: (passcode: string, email?: string) => Promise<void>;
  setupWorkspaceAdmin: (input: {
    email?: string;
    displayName?: string;
    password: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  getToken: () => Promise<string>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const tokenRef = useRef<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status');
      const data = (await res.json().catch(() => null)) as AuthStatus | null;
      if (res.ok && data) {
        setAuthStatus(data);
      } else {
        setAuthStatus({ configured: false, mode: 'setup', emailHint: null });
      }
    } catch {
      setAuthStatus({ configured: false, mode: 'setup', emailHint: null });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      tokenRef.current = null;
      setUser(null);
      setAuthError('Your session expired or the server restarted. Please sign in again.');
      loadStatus();
    });
    return () => setUnauthorizedHandler(null);
  }, [loadStatus]);

  const loginWithPasscode = async (passcode: string, email?: string) => {
    setAuthError(null);
    setSigningIn(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode, email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof data.error === 'string' && data.error
            ? data.error
            : 'Invalid workspace password or passcode.'
        );
      }
      tokenRef.current = data.token;
      setUser(data.user);
    } catch (error) {
      setAuthError(
        error instanceof Error ? error.message : 'Failed to sign in.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const setupWorkspaceAdmin = async (input: {
    email?: string;
    displayName?: string;
    password: string;
  }) => {
    setAuthError(null);
    setSigningIn(true);
    try {
      const res = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        await loadStatus();
        throw new Error(
          typeof data.error === 'string' && data.error
            ? data.error
            : 'Failed to create workspace password.'
        );
      }
      tokenRef.current = data.token;
      setUser(data.user);
      setAuthStatus({
        configured: true,
        mode: 'claimed',
        emailHint: data.user?.email ?? null,
      });
    } catch (error) {
      setAuthError(
        error instanceof Error
          ? error.message
          : 'Failed to set up workspace password.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const logout = async () => {
    setAuthError(null);
    tokenRef.current = null;
    setUser(null);
    await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    await loadStatus();
  };

  const getToken = useCallback(async () => {
    if (!tokenRef.current) {
      throw new Error('Not authenticated.');
    }
    return tokenRef.current;
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        signingIn,
        authError,
        authStatus,
        loginWithPasscode,
        setupWorkspaceAdmin,
        logout,
        getToken,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
