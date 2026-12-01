import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { can as checkCan } from '../../lib/permissions';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => localStorage.getItem('app_auth_token'));
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  const logout = useCallback((reason = 'user_action', message = '') => {
    console.log(`🚪 [AuthContext] logout() called! Reason: ${reason}`);
    localStorage.removeItem('app_auth_token');
    setToken(null);
    setUser(null);
    setAuthError(message || '');
  }, []);

  const mergeVerifiedUser = useCallback((prev, incoming) => {
    if (
      prev &&
      prev.name === incoming.name &&
      prev.role === incoming.role &&
      prev.email === incoming.email &&
      JSON.stringify(prev.permissions) === JSON.stringify(incoming.permissions) &&
      JSON.stringify(prev.table_preferences) === JSON.stringify(incoming.table_preferences)
    ) {
      return prev;
    }
    return incoming;
  }, []);

  // Verify token on mount if token exists
  useEffect(() => {
    let isMounted = true;
    async function verifyExistingToken() {
      if (!token) {
        if (isMounted) setLoading(false);
        return;
      }

      console.log('🔑 [AuthContext] Verifying stored token on mount...');
      try {
        const res = await fetch('/api/auth', {
          headers: {
            'Authorization': `Bearer ${token}`
          }
        });

        // CRITICAL FIX FOR REACT STRICTMODE:
        // If effect was cleaned up / unmounted while fetch was in flight,
        // DO NOT mutate state or trigger logout().
        if (!isMounted) {
          console.log('⚠️ [AuthContext] Effect instance unmounted while fetch was in flight; skipping state mutation.');
          return;
        }

        if (res.ok) {
          const data = await res.json();
          if (!isMounted) return;

          if (data && data.user) {
            setUser(prev => mergeVerifiedUser(prev, data.user));
            if (data.token && data.token !== token) {
              localStorage.setItem('app_auth_token', data.token);
              setToken(data.token);
            }
          } else {
            console.log('❌ [AuthContext] Call branch 1 (res.ok but invalid data) -> logout()');
            logout();
          }
        } else if (res.status === 401 || res.status === 403) {
          console.log(`❌ [AuthContext] Call branch 2 (res.status = ${res.status}) -> logout()`);
          logout();
        } else {
          console.warn(`⚠️ [AuthContext] Server returned status ${res.status}; preserving token.`);
        }
      } catch (err) {
        console.error('🔥 [AuthContext] Call branch 3 (Fetch exception/network error):', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    verifyExistingToken();
    return () => {
      isMounted = false;
    };
  }, [token]);

  // Window focus listener to refresh role/name/permissions immediately
  useEffect(() => {
    if (!token) return;
    const handleFocus = () => {
      fetch('/api/auth', { headers: { 'Authorization': `Bearer ${token}` } })
        .then(res => {
          if (res.status === 401 || res.status === 403) {
            console.warn(`⛔ [AuthContext] Focus check failed (status ${res.status}). Logging out.`);
            logout('focus_account_revoked', 'Your account has been deleted or deactivated. Session terminated.');
            return null;
          }
          return res.ok ? res.json() : null;
        })
        .then(data => {
          if (data && data.user) {
            setUser(prev => mergeVerifiedUser(prev, data.user));
            if (data.token && data.token !== token) {
              localStorage.setItem('app_auth_token', data.token);
              setToken(data.token);
            }
          }
        })
        .catch(() => {});
    };

    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [token]);

  // Live heartbeat session check (every 5 seconds)
  // Ensures that when an admin deletes or deactivates a user, their app immediately kicks them out
  useEffect(() => {
    if (!token) return;
    let isCancelled = false;

    const checkLiveSession = async () => {
      try {
        const res = await fetch('/api/auth', {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        if (isCancelled) return;

        if (res.status === 401 || res.status === 403) {
          console.warn(`⛔ [AuthContext] Live session terminated (status: ${res.status}). Logging out immediately.`);
          logout('account_deleted_or_deactivated', 'Your account has been deleted or deactivated by an administrator. Session terminated.');
          return;
        }

        if (res.ok) {
          const data = await res.json();
          if (isCancelled) return;
          if (data && data.user) {
            setUser(prev => mergeVerifiedUser(prev, data.user));
            if (data.token && data.token !== token) {
              localStorage.setItem('app_auth_token', data.token);
              setToken(data.token);
            }
          }
        }
      } catch {
        // Offline / network glitch, preserve session
      }
    };

    const interval = setInterval(checkLiveSession, 5000);
    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, [token]);

  const login = async (email, password) => {
    setAuthError('');
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      const data = await res.json();
      if (!res.ok || !data.token) {
        const msg = data.error || 'Login failed. Please check your credentials.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      localStorage.setItem('app_auth_token', data.token);
      setToken(data.token);
      setUser(data.user);
      return { success: true };
    } catch (err) {
      const msg = err.message || 'Network error during login.';
      setAuthError(msg);
      return { success: false, error: msg };
    }
  };

  const getAuthHeaders = useCallback(() => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    const envAdminKey = import.meta.env.VITE_ADMIN_KEY;
    if (envAdminKey) {
      headers['x-admin-key'] = envAdminKey;
    }
    return headers;
  }, [token]);

  const updateToken = (newToken) => {
    if (newToken) {
      localStorage.setItem('app_auth_token', newToken);
      setToken(newToken);
    } else {
      localStorage.removeItem('app_auth_token');
      setToken(null);
    }
  };

  const updateUser = (updatedUser, newToken = null) => {
    if (updatedUser) {
      setUser(prev => ({ ...prev, ...updatedUser }));
    }
    if (newToken) {
      localStorage.setItem('app_auth_token', newToken);
      setToken(newToken);
    }
  };

  const saveTablePreference = useCallback(async (tableKey, columns) => {
    setUser(prev => prev ? {
      ...prev,
      table_preferences: {
        ...(prev.table_preferences || {}),
        [tableKey]: columns
      }
    } : prev);

    if (!token) return true;
    try {
      const res = await fetch('/api/auth', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ tableKey, columns })
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.table_preferences) {
          setUser(prev => prev ? { ...prev, table_preferences: data.table_preferences } : prev);
        }
        return true;
      }
    } catch {
      // Local state and localStorage still preserve selection
    }
    return false;
  }, [token]);

  const can = (action, module) => {
    return checkCan(user, action, module);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        authError,
        login,
        logout,
        updateToken,
        updateUser,
        saveTablePreference,
        can,
        getAuthHeaders,
        isSuperAdmin: user?.role === 'super_admin',
        isAdmin: user?.role === 'user' || user?.role === 'admin' || user?.role === 'super_admin',
        isUser: user?.role === 'user' || user?.role === 'admin',
        isViewer: user?.role === 'viewer',
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
