import {
    getUserByEmail,
    verifyPassword,
    generateToken,
    verifyToken,
    authenticateRequest,
    updateUserTablePreferences,
    REFRESH_TOKEN_COOKIE,
    parseCookies,
    setRefreshCookie,
    clearRefreshCookie,
    issueRefreshToken,
    rotateRefreshToken,
    revokeRefreshTokenFamily,
    revokeAllUserRefreshTokens,
    listActiveUserSessions,
    revokeUserSessionById
} from '../lib/userAuth.js';

function sanitizeUserPayload(user) {
    return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        permissions: user.permissions || null,
        table_preferences: user.table_preferences || null,
    };
}

export default async function handler(req, res) {
    if (req.method === 'POST') {
        try {
            const { action, email, password } = req.body || {};
            const cookies = parseCookies(req);
            const rawRefreshCookie = cookies[REFRESH_TOKEN_COOKIE] || '';

            // 1. Silent refresh via HttpOnly rotating refresh cookie
            if (action === 'refresh') {
                const rotated = await rotateRefreshToken(rawRefreshCookie, req);
                if (!rotated.ok) {
                    clearRefreshCookie(req, res);
                    const statusCode = rotated.reason === 'deactivated' ? 403 : 401;
                    const errMsg = rotated.reason === 'deactivated'
                        ? 'Your account has been deactivated. Contact an administrator.'
                        : rotated.reason === 'reuse_detected'
                            ? 'Session invalidated due to suspicious token reuse. Please log in again.'
                            : 'Session expired. Please log in again.';
                    return res.status(statusCode).json({ error: errMsg, reason: rotated.reason });
                }

                setRefreshCookie(req, res, rotated.rawToken);
                const accessToken = generateToken(rotated.user);
                return res.status(200).json({
                    success: true,
                    token: accessToken,
                    user: sanitizeUserPayload(rotated.user)
                });
            }

            // 2. Logout (current session family)
            if (action === 'logout') {
                if (rawRefreshCookie) {
                    await revokeRefreshTokenFamily(rawRefreshCookie);
                }
                clearRefreshCookie(req, res);
                return res.status(200).json({ success: true });
            }

            // 3. Logout all devices/sessions for current user
            if (action === 'logout_all') {
                let targetUserId = null;
                const auth = await authenticateRequest(req);
                if (auth.authenticated && auth.user?.userId) {
                    targetUserId = auth.user.userId;
                } else if (rawRefreshCookie) {
                    const rotated = await rotateRefreshToken(rawRefreshCookie, req);
                    if (rotated.ok) targetUserId = rotated.user.id;
                }
                if (targetUserId) {
                    await revokeAllUserRefreshTokens(targetUserId);
                }
                clearRefreshCookie(req, res);
                return res.status(200).json({ success: true });
            }

            // 3b. Revoke a specific session ID for current authenticated user
            if (action === 'revoke_session') {
                const auth = await authenticateRequest(req);
                if (!auth.authenticated || !auth.user?.userId) {
                    return res.status(401).json({ error: 'Unauthorized' });
                }
                const { sessionId } = req.body || {};
                if (!sessionId) {
                    return res.status(400).json({ error: 'sessionId is required.' });
                }
                const result = await revokeUserSessionById(auth.user.userId, sessionId, rawRefreshCookie);
                if (!result.ok) {
                    return res.status(404).json({ error: 'Active session not found.' });
                }
                if (result.revokedCurrent) {
                    clearRefreshCookie(req, res);
                }
                const sessions = await listActiveUserSessions(auth.user.userId, result.revokedCurrent ? '' : rawRefreshCookie);
                return res.status(200).json({ success: true, revokedCurrent: result.revokedCurrent, sessions });
            }

            // 4. Standard email + password login
            if (!email || !password) {
                return res.status(400).json({ error: 'Email and password are required.' });
            }

            const user = await getUserByEmail(email);
            if (!user) {
                return res.status(401).json({ error: 'Invalid email or password.' });
            }

            if (user.is_active === false) {
                return res.status(403).json({ error: 'Your account has been deactivated. Contact an administrator.' });
            }

            const isMatch = await verifyPassword(password, user.password_hash);
            if (!isMatch) {
                return res.status(401).json({ error: 'Invalid email or password.' });
            }

            const [token, refresh] = await Promise.all([
                Promise.resolve(generateToken(user)),
                issueRefreshToken(user.id, req)
            ]);
            setRefreshCookie(req, res, refresh.rawToken);

            return res.status(200).json({
                success: true,
                token,
                user: sanitizeUserPayload(user),
            });
        } catch (err) {
            console.error('🔥 [API/Auth] Auth action error:', err);
            return res.status(500).json({ error: 'Authentication failed due to a server error.' });
        }
    }

    if (req.method === 'GET') {
        try {
            const authHeader = req.headers['authorization'];
            let token = null;
            if (authHeader && authHeader.startsWith('Bearer ')) {
                token = authHeader.substring(7);
            } else if (req.headers['x-auth-token']) {
                token = req.headers['x-auth-token'];
            }

            if (!token) {
                return res.status(401).json({ error: 'No token provided.' });
            }

            const decoded = verifyToken(token);
            if (!decoded) {
                return res.status(401).json({ error: 'Token is invalid or expired.' });
            }

            // Always fetch latest user state from database to catch role/name/permissions updates or deletion immediately
            const dbUser = decoded.email ? await getUserByEmail(decoded.email) : null;
            if (!dbUser) {
                console.warn(`⛔ [API/Auth] Token verification rejected: User "${decoded.email}" no longer exists in database (deleted).`);
                clearRefreshCookie(req, res);
                return res.status(401).json({ error: 'User account no longer exists. Session terminated.' });
            }

            if (dbUser.is_active === false) {
                console.warn(`⛔ [API/Auth] Token verification rejected: User "${decoded.email}" is deactivated.`);
                clearRefreshCookie(req, res);
                return res.status(403).json({ error: 'Your account has been deactivated. Contact an administrator.' });
            }

            const cookies = parseCookies(req);
            if (req.query?.sessions === '1') {
                const sessions = await listActiveUserSessions(dbUser.id, cookies[REFRESH_TOKEN_COOKIE] || '');
                return res.status(200).json({ sessions });
            }

            if (req.query?.ensureCookie === '1' && !cookies[REFRESH_TOKEN_COOKIE]) {
                const refresh = await issueRefreshToken(dbUser.id, req);
                setRefreshCookie(req, res, refresh.rawToken);
            }

            const hasChanged = dbUser.name !== decoded.name || dbUser.role !== decoded.role || dbUser.email !== decoded.email || JSON.stringify(dbUser.permissions) !== JSON.stringify(decoded.permissions);
            let freshToken = token;
            if (hasChanged || req.query?.ensureCookie === '1') {
                freshToken = generateToken(dbUser);
            }

            return res.status(200).json({
                user: sanitizeUserPayload(dbUser),
                token: freshToken
            });
        } catch (err) {
            console.error('🔥 [API/Auth] Token verify error:', err);
            return res.status(500).json({ error: 'Token verification failed.' });
        }
    }

    if (req.method === 'PATCH') {
        try {
            const auth = await authenticateRequest(req);
            if (!auth.authenticated || !auth.user?.userId) {
                return res.status(401).json({ error: 'Unauthorized' });
            }

            const { tableKey, columns } = req.body || {};
            if (!['contacts', 'companies', 'deals', 'tasks'].includes(tableKey) || !Array.isArray(columns)) {
                return res.status(400).json({ error: 'Invalid tableKey or columns list.' });
            }

            const updatedPrefs = await updateUserTablePreferences(auth.user.userId, tableKey, columns);
            return res.status(200).json({ success: true, table_preferences: updatedPrefs });
        } catch (err) {
            console.error('🔥 [API/Auth] Table preferences update error:', err);
            return res.status(500).json({ error: 'Failed to save table preferences.' });
        }
    }

    return res.status(405).json({ error: 'Method not allowed' });
}
