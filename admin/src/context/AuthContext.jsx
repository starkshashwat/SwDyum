import { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import {
  apiClient,
  getStoredSession,
  storeSession,
  clearStoredSession,
  setSessionRefreshHandler,
} from '../lib/apiClient';

const AuthContext = createContext(null);

function isRoleAdminCapable(role) {
  const roleLower = (role || '').toLowerCase();
  return !!role && (roleLower.includes('admin') || roleLower.includes('editor'));
}

export function AuthProvider({ children }) {
  const [status, setStatus] = useState('checking'); // 'checking' | 'authenticated' | 'unauthenticated'
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);

  const verifyingRef = useRef(false);

  const loadProfileFallback = useCallback(async (sessionUser) => {
    if (!sessionUser) return null;
    try {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, name, email, role')
        .eq('id', sessionUser.id)
        .single();
      if (error) return null;
      return data;
    } catch {
      return null;
    }
  }, []);

  const clearAuthState = useCallback(async () => {
    clearStoredSession();
    try {
      await supabase.auth.signOut();
    } catch {
      // ignore signOut errors when clearing stale state
    }
    setUser(null);
    setProfile(null);
    setStatus('unauthenticated');
  }, []);

  const finalizeAuthenticatedSession = useCallback(
    async (payload) => {
      const session = payload?.session;
      const payloadUser = payload?.user || session?.user;

      if (!session?.access_token || !payloadUser) {
        throw new Error('Authentication server did not return a valid session.');
      }

      if (session.refresh_token) {
        await supabase.auth.setSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
        });
      }

      storeSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_at: session.expires_at,
        user: payloadUser,
      });

      let profileData = payload?.profile || null;
      if (!profileData) {
        try {
          const sessionRes = await apiClient.get('/auth/session', undefined, { skipAuthRedirect: true });
          profileData = sessionRes?.profile || null;
        } catch {
          profileData = await loadProfileFallback(payloadUser);
        }
      }

      if (!isRoleAdminCapable(profileData?.role)) {
        await clearAuthState();
        throw new Error('Access denied. Admin or Editor privileges required.');
      }

      setUser(payloadUser);
      setProfile(profileData);
      setStatus('authenticated');

      return { mfaRequired: false, user: payloadUser, profile: profileData };
    },
    [clearAuthState, loadProfileFallback]
  );

  const verifySession = useCallback(async () => {
    if (verifyingRef.current) return;
    verifyingRef.current = true;
    try {
      let {
        data: { session },
        error,
      } = await supabase.auth.getSession();

      const stored = getStoredSession();
      if ((!session || error) && stored?.access_token && stored?.refresh_token) {
        const restored = await supabase.auth.setSession({
          access_token: stored.access_token,
          refresh_token: stored.refresh_token,
        });
        session = restored.data?.session || null;
        error = restored.error || null;
      }

      if (error || !session?.user) {
        await clearAuthState();
        return;
      }

      storeSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
        expires_at: session.expires_at,
        user: session.user,
      });

      let resolvedUser = session.user;
      let profileData = null;

      try {
        const backendSession = await apiClient.get('/auth/session', undefined, { skipAuthRedirect: true });
        resolvedUser = backendSession?.user || session.user;
        profileData = backendSession?.profile || null;
      } catch (err) {
        if (err?.status === 401 || err?.status === 403) {
          await clearAuthState();
          return;
        }
        // Only fall back to Supabase profile check when backend is temporarily unreachable
        profileData = await loadProfileFallback(session.user);
      }

      if (!isRoleAdminCapable(profileData?.role)) {
        await clearAuthState();
        return;
      }

      setUser(resolvedUser);
      setProfile(profileData);
      setStatus('authenticated');
    } catch (err) {
      console.error('Session verification failed', err);
      await clearAuthState();
    } finally {
      verifyingRef.current = false;
    }
  }, [clearAuthState, loadProfileFallback]);

  useEffect(() => {
    const timer = setTimeout(() => {
      verifySession();
    }, 0);

    setSessionRefreshHandler(async () => {
      const { data, error } = await supabase.auth.refreshSession();
      if (!error && data?.session?.access_token) {
        storeSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
          expires_at: data.session.expires_at,
          user: data.session.user,
        });
        return true;
      }
      return false;
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        clearStoredSession();
        setStatus('unauthenticated');
        setUser(null);
        setProfile(null);
      } else if (event === 'TOKEN_REFRESHED') {
        storeSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
          expires_at: session.expires_at,
          user: session.user,
        });
      }
    });

    return () => {
      clearTimeout(timer);
      setSessionRefreshHandler(null);
      subscription?.unsubscribe();
    };
  }, [verifySession]);

  /**
   * Step 1 login: strictly routed through POST /api/auth/login so brute-force
   * lockouts, email allowlist, and TOTP 2FA challenges are enforced server-side.
   */
  const login = useCallback(
    async (email, password) => {
      let data;
      try {
        data = await apiClient.post(
          '/auth/login',
          { email, password },
          { skipAuthRedirect: true, omitAuthHeader: true }
        );
      } catch (err) {
        if (err?.status === 0) {
          throw new Error(
            'Backend auth server is required to sign in. Please ensure the Swadyum API server is running.',
            { cause: err }
          );
        }
        throw err;
      }

      if (data?.mfaRequired) {
        return { mfaRequired: true, mfaTicket: data.mfaTicket };
      }

      return finalizeAuthenticatedSession(data);
    },
    [finalizeAuthenticatedSession]
  );

  /**
   * Step 2 login: completes TOTP 2FA challenge via POST /api/auth/mfa/verify-login.
   */
  const verifyMfaLogin = useCallback(
    async (mfaTicket, code) => {
      let data;
      try {
        data = await apiClient.post(
          '/auth/mfa/verify-login',
          { mfaTicket, code },
          { skipAuthRedirect: true, omitAuthHeader: true }
        );
      } catch (err) {
        if (err?.status === 0) {
          throw new Error('Backend auth server is unreachable. Cannot verify 2FA code.', { cause: err });
        }
        throw err;
      }

      return finalizeAuthenticatedSession(data);
    },
    [finalizeAuthenticatedSession]
  );

  const logout = useCallback(async () => {
    try {
      await apiClient.post('/auth/logout', {}, { skipAuthRedirect: true });
    } catch {
      // always clear local session regardless of backend logout status
    }
    await clearAuthState();
  }, [clearAuthState]);

  const value = {
    status,
    user,
    profile,
    role: profile?.role || null,
    isAdmin: !!profile?.role && profile.role.toLowerCase().includes('admin'),
    isEditor: (profile?.role || '').toLowerCase().includes('editor'),
    login,
    verifyMfaLogin,
    logout,
    refreshSession: verifySession,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
