import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { can as checkCan } from '../../lib/permissions';

const AuthContext = createContext(null);
const AUTH_CHANNEL_NAME = 'lfb_auth_channel';
const LEGACY_TOKEN_KEY = 'app_auth_token';

function getTokenExpiryMs(jwtStr) {
  if (!jwtStr || typeof jwtStr !== 'string') return 0;
  try {
    const parts = jwtStr.split('.');
    if (parts.length < 2) return 0;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const payload = JSON.parse(atob(padded));
    return payload?.exp ? Number(payload.exp) * 1000 : 0;
  } catch {
    return 0;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  const tokenRef = useRef(null);
  const hasActiveSessionRef = useRef(false);
  const refreshPromiseRef = useRef(null);
  const rawFetchRef = useRef(typeof window !== 'undefined' ? window.fetch.bind(window) : fetch);
  const channelRef = useRef(null);

  const mergeVerifiedUser = useCallback((prev, incoming) => {
    if (!incoming) return null;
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

  const clearLegacyStorage = () => {
    try {
      localStorage.removeItem(LEGACY_TOKEN_KEY);
    } catch {
      // Ignore storage restrictions
    }
  };

  const applySession = useCallback((nextToken, nextUser, { broadcast = true } = {}) => {
    clearLegacyStorage();
    tokenRef.current = nextToken || null;
    hasActiveSessionRef.current = Boolean(nextToken && nextUser);
    setToken(nextToken || null);
    if (nextUser) {
      setUser(prev => mergeVerifiedUser(prev, nextUser));
    }
    if (broadcast && channelRef.current && nextToken && nextUser) {
      try {
        channelRef.current.postMessage({ type: 'TOKEN_REFRESHED', token: nextToken, user: nextUser });
      } catch {
        // Ignore closed channel
      }
    }
  }, [mergeVerifiedUser]);

  const logout = useCallback((reason = 'user_action', message = '', { broadcast = true, revokeServer = true } = {}) => {
    const safeReason = typeof reason === 'string' ? reason : 'user_action';
    const safeMessage = typeof message === 'string' ? message : '';
    console.log(`🚪 [AuthContext] logout() called! Reason: ${safeReason}`);
    clearLegacyStorage();
    tokenRef.current = null;
    hasActiveSessionRef.current = false;
    setToken(null);
    setUser(null);
    setAuthError(safeMessage);

    if (revokeServer) {
      rawFetchRef.current('/api/auth', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'logout' })
      }).catch(() => {});
    }

    if (broadcast && channelRef.current) {
      try {
        channelRef.current.postMessage({ type: 'LOGOUT', reason: safeReason, message: safeMessage });
      } catch {
        // Ignore closed channel
      }
    }
  }, []);

  const refreshAccessToken = useCallback(async ({ silentIfUnauthenticated = false } = {}) => {
    if (refreshPromiseRef.current) {
      return refreshPromiseRef.current;
    }

    const p = (async () => {
      try {
        const res = await rawFetchRef.current('/api/auth', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'refresh' })
        });
        const data = await res.json().catch(() => ({}));

        if (res.ok && data.token && data.user) {
          applySession(data.token, data.user);
          return data.token;
        }

        if (res.status === 401 || res.status === 403) {
          const shouldShowMsg =
            !silentIfUnauthenticated ||
            data.reason === 'deactivated' ||
            data.reason === 'reuse_detected';
          logout(
            data.reason || 'refresh_rejected',
            shouldShowMsg ? (data.error || 'Your session has expired. Please log in again.') : '',
            { revokeServer: false }
          );
          return null;
        }

        return null;
      } catch {
        // Network glitch — do not wipe active session
        return null;
      } finally {
        refreshPromiseRef.current = null;
      }
    })();

    refreshPromiseRef.current = p;
    return p;
  }, [applySession, logout]);

  // Cross-tab BroadcastChannel sync for seamless token sharing & simultaneous logout
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined;
    const ch = new BroadcastChannel(AUTH_CHANNEL_NAME);
    channelRef.current = ch;
    ch.onmessage = (event) => {
      const msg = event?.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'TOKEN_REFRESHED' && msg.token && msg.user) {
        applySession(msg.token, msg.user, { broadcast: false });
      } else if (msg.type === 'LOGOUT') {
        logout(msg.reason || 'cross_tab_logout', msg.message || '', { broadcast: false, revokeServer: false });
      }
    };
    return () => {
      channelRef.current = null;
      ch.close();
    };
  }, [applySession, logout]);

  // Transparent same-origin /api/* fetch interceptor with automatic 401 silent refresh + single retry
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const originalFetch = window.fetch.bind(window);
    rawFetchRef.current = originalFetch;

    window.fetch = async (input, init = {}) => {
      const urlStr = typeof input === 'string' ? input : (input instanceof Request ? input.url : String(input || ''));
      let pathname = '';
      try {
        const parsed = new URL(urlStr, window.location.origin);
        if (parsed.origin === window.location.origin) {
          pathname = parsed.pathname;
        }
      } catch {
        pathname = urlStr;
      }

      const isProtectedApi = pathname.startsWith('/api/') && !pathname.startsWith('/api/auth');
      if (!isProtectedApi) {
        return originalFetch(input, init);
      }

      const buildHeadersWithToken = (activeToken, baseInitHeaders) => {
        const h = new Headers(baseInitHeaders || (input instanceof Request ? input.headers : undefined) || {});
        if (activeToken) {
          h.set('Authorization', `Bearer ${activeToken}`);
        }
        return h;
      };

      const firstInit = {
        ...init,
        credentials: init.credentials || 'same-origin',
        headers: buildHeadersWithToken(tokenRef.current, init.headers)
      };

      const res = await originalFetch(input, firstInit);
      if (res.status === 401 && hasActiveSessionRef.current && !init._authRetried) {
        const newToken = await refreshAccessToken();
        if (newToken) {
          const retryInit = {
            ...init,
            _authRetried: true,
            credentials: init.credentials || 'same-origin',
            headers: buildHeadersWithToken(newToken, init.headers)
          };
          return originalFetch(input, retryInit);
        }
      }

      return res;
    };

    return () => {
      window.fetch = originalFetch;
      rawFetchRef.current = originalFetch;
    };
  }, [refreshAccessToken]);

  // Bootstrap session on mount: upgrade legacy localStorage JWT seamlessly or restore via HttpOnly refresh cookie
  useEffect(() => {
    let isMounted = true;
    async function bootstrapSession() {
      try {
        let legacyToken = null;
        try {
          legacyToken = localStorage.getItem(LEGACY_TOKEN_KEY);
        } catch {
          legacyToken = null;
        }

        if (legacyToken) {
          const res = await rawFetchRef.current('/api/auth?ensureCookie=1', {
            credentials: 'include',
            headers: { Authorization: `Bearer ${legacyToken}` }
          });
          if (!isMounted) return;
          if (res.ok) {
            const data = await res.json().catch(() => null);
            if (data?.user && data?.token) {
              applySession(data.token, data.user);
              return;
            }
          }
          clearLegacyStorage();
        }

        await refreshAccessToken({ silentIfUnauthenticated: true });
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    bootstrapSession();
    return () => {
      isMounted = false;
    };
  }, [applySession, refreshAccessToken]);

  // Proactive background refresh ~2 minutes before the 15-minute access token expires
  useEffect(() => {
    if (!token) return undefined;
    const expMs = getTokenExpiryMs(token);
    const delayMs = expMs > 0
      ? Math.max(30 * 1000, expMs - Date.now() - 2 * 60 * 1000)
      : 12 * 60 * 1000;

    const timer = setTimeout(() => {
      refreshAccessToken();
    }, delayMs);

    return () => clearTimeout(timer);
  }, [token, refreshAccessToken]);

  // Window focus check: silently rotate expiring token or verify latest role/permissions
  useEffect(() => {
    if (!user) return undefined;
    const handleFocus = async () => {
      const currentToken = tokenRef.current;
      if (!currentToken) return;
      const expMs = getTokenExpiryMs(currentToken);
      if (!expMs || (expMs - Date.now()) < 4 * 60 * 1000) {
        await refreshAccessToken();
        return;
      }

      try {
        const res = await rawFetchRef.current('/api/auth', {
          credentials: 'include',
          headers: { Authorization: `Bearer ${currentToken}` }
        });
        if (res.status === 401) {
          await refreshAccessToken();
          return;
        }
        if (res.status === 403) {
          logout('focus_account_revoked', 'Your account has been deleted or deactivated. Session terminated.', { revokeServer: false });
          return;
        }
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data?.user && data?.token) {
            applySession(data.token, data.user, { broadcast: data.token !== currentToken });
          }
        }
      } catch {
        // Ignore network glitch
      }
    };

    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [user, applySession, logout, refreshAccessToken]);

  // Live heartbeat session check (every 45 seconds when tab is visible)
  useEffect(() => {
    if (!user) return undefined;
    let isCancelled = false;

    const checkLiveSession = async () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const currentToken = tokenRef.current;
      if (!currentToken) return;
      try {
        const res = await rawFetchRef.current('/api/auth', {
          credentials: 'include',
          headers: { Authorization: `Bearer ${currentToken}` }
        });
        if (isCancelled) return;

        if (res.status === 401) {
          await refreshAccessToken();
          return;
        }

        if (res.status === 403) {
          logout('account_deleted_or_deactivated', 'Your account has been deactivated by an administrator. Session terminated.', { revokeServer: false });
          return;
        }

        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (isCancelled) return;
          if (data?.user && data?.token) {
            applySession(data.token, data.user, { broadcast: data.token !== currentToken });
          }
        }
      } catch {
        // Preserve session on offline / network glitch
      }
    };

    const interval = setInterval(checkLiveSession, 45000);
    return () => {
      isCancelled = true;
      clearInterval(interval);
    };
  }, [user, applySession, logout, refreshAccessToken]);

  const login = async (email, password) => {
    setAuthError('');
    try {
      const res = await rawFetchRef.current('/api/auth', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });

      const data = await res.json();
      if (!res.ok || !data.token || !data.user) {
        const msg = data.error || 'Login failed. Please check your credentials.';
        setAuthError(msg);
        return { success: false, error: msg };
      }

      applySession(data.token, data.user);
      return { success: true };
    } catch (err) {
      const msg = err.message || 'Network error during login.';
      setAuthError(msg);
      return { success: false, error: msg };
    }
  };

  const logoutAllDevices = useCallback(async () => {
    try {
      await rawFetchRef.current('/api/auth', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(tokenRef.current ? { Authorization: `Bearer ${tokenRef.current}` } : {})
        },
        body: JSON.stringify({ action: 'logout_all' })
      });
    } catch {
      // Ignore network glitch before clearing local session
    }
    logout('logout_all', '', { revokeServer: false });
  }, [logout]);

  // Stable callback reading tokenRef.current so silent token rotation never triggers full dashboard reloads
  const getAuthHeaders = useCallback(() => {
    const headers = { 'Content-Type': 'application/json' };
    if (tokenRef.current) {
      headers['Authorization'] = `Bearer ${tokenRef.current}`;
    }
    return headers;
  }, []);

  const updateToken = useCallback((newToken) => {
    clearLegacyStorage();
    tokenRef.current = newToken || null;
    setToken(newToken || null);
  }, []);

  const updateUser = useCallback((updatedUser, newToken = null) => {
    if (updatedUser) {
      setUser(prev => ({ ...prev, ...updatedUser }));
    }
    if (newToken) {
      clearLegacyStorage();
      tokenRef.current = newToken;
      setToken(newToken);
    }
  }, []);

  const saveTablePreference = useCallback(async (tableKey, columns) => {
    setUser(prev => (prev ? {
      ...prev,
      table_preferences: {
        ...(prev.table_preferences || {}),
        [tableKey]: columns
      }
    } : prev));

    if (!tokenRef.current) return true;
    try {
      const sendPatch = (bearer) => rawFetchRef.current('/api/auth', {
        method: 'PATCH',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${bearer}`
        },
        body: JSON.stringify({ tableKey, columns })
      });
      let res = await sendPatch(tokenRef.current);
      if (res.status === 401) {
        const refreshed = await refreshAccessToken();
        if (refreshed) res = await sendPatch(refreshed);
      }
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        if (data.table_preferences) {
          setUser(prev => (prev ? { ...prev, table_preferences: data.table_preferences } : prev));
        }
        return true;
      }
    } catch {
      // Local state preserves selection
    }
    return false;
  }, [refreshAccessToken]);

  const can = useCallback((action, module) => {
    return checkCan(user, action, module);
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        authError,
        login,
        logout,
        logoutAllDevices,
        refreshAccessToken,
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

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
