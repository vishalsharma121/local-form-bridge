import { neon } from '@neondatabase/serverless';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { syncHubSpotNotesForUser } from './hubspotOwners.js';

export const ACCESS_TOKEN_EXPIRES_IN = '15m';
export const REFRESH_TOKEN_COOKIE = 'lfb_refresh_token';
const REFRESH_TOKEN_TTL_DAYS = 14;
const REFRESH_GRACE_WINDOW_MS = 10 * 1000;

let refreshTableEnsured = false;

function getSql() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
        console.warn('⚠️ [UserAuth] DATABASE_URL environment variable is missing.');
        throw new Error('DATABASE_URL environment variable is missing.');
    }
    return neon(connectionString);
}

// Ensures app_users table exists
export async function ensureUsersTable() {
    try {
        const sql = getSql();
        await sql`
      CREATE TABLE IF NOT EXISTS app_users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL CHECK (role IN ('super_admin','admin','user','viewer')) DEFAULT 'viewer',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      )
    `;
        // Ensure constraint allows 'user', add permissions column, and migrate any existing 'admin' roles to 'user'
        try {
            await sql`ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_role_check`;
            await sql`ALTER TABLE app_users ADD CONSTRAINT app_users_role_check CHECK (role IN ('super_admin','admin','user','viewer'))`;
            await sql`ALTER TABLE app_users ADD COLUMN IF NOT EXISTS permissions JSONB DEFAULT NULL`;
            await sql`ALTER TABLE app_users ADD COLUMN IF NOT EXISTS table_preferences JSONB DEFAULT NULL`;
            await sql`UPDATE app_users SET role = 'user' WHERE role = 'admin'`;
        } catch {
            // Constraint check migration fallback
        }
        return true;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to ensure app_users table:', err);
        return false;
    }
}

// Finds a user by email (used for login)
export async function getUserByEmail(email) {
    try {
        const sql = getSql();
        await ensureUsersTable();

        const rows = await sql`
      SELECT id, name, email, password_hash, role, permissions, table_preferences, is_active
      FROM app_users
      WHERE email = ${email.toLowerCase().trim()}
      LIMIT 1
    `;

        return rows && rows.length > 0 ? rows[0] : null;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to fetch user by email:', err);
        return null;
    }
}

// Updates a single table's visible/ordered columns preference for the authenticated user
export async function updateUserTablePreferences(userId, tableKey, columns) {
    const allowedTables = ['contacts', 'companies', 'deals', 'tasks'];
    if (!userId || !allowedTables.includes(tableKey) || !Array.isArray(columns)) {
        return null;
    }
    try {
        const sql = getSql();
        await ensureUsersTable();
        const patch = JSON.stringify({ [tableKey]: columns.map(String) });
        const rows = await sql`
            UPDATE app_users
            SET table_preferences = COALESCE(table_preferences, '{}'::jsonb) || ${patch}::jsonb
            WHERE id = ${Number(userId)}
            RETURNING table_preferences
        `;
        return rows && rows[0] ? rows[0].table_preferences : null;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to update table preferences:', err);
        return null;
    }
}

// Verifies a plain-text password against the stored bcrypt hash
export async function verifyPassword(plainPassword, passwordHash) {
    try {
        return await bcrypt.compare(plainPassword, passwordHash);
    } catch (err) {
        console.error('🔥 [UserAuth] Password verification error:', err);
        return false;
    }
}

// Generates a short-lived signed JWT containing userId, name, and role
export function generateToken(user) {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('JWT_SECRET environment variable is missing.');
    }
    return jwt.sign(
        { userId: user.id, name: user.name, email: user.email, role: user.role, permissions: user.permissions || null },
        secret,
        { expiresIn: ACCESS_TOKEN_EXPIRES_IN }
    );
}

export async function ensureRefreshTokensTable() {
    if (refreshTableEnsured) return true;
    try {
        const sql = getSql();
        await ensureUsersTable();
        await sql`
      CREATE TABLE IF NOT EXISTS app_refresh_tokens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
        token_hash TEXT UNIQUE NOT NULL,
        family_id TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        revoked_at TIMESTAMPTZ DEFAULT NULL,
        replaced_by_hash TEXT DEFAULT NULL,
        user_agent TEXT DEFAULT NULL,
        ip_address TEXT DEFAULT NULL
      )
    `;
        await sql`ALTER TABLE app_refresh_tokens ALTER COLUMN expires_at TYPE TIMESTAMPTZ USING expires_at AT TIME ZONE 'UTC'`.catch(() => {});
        await sql`ALTER TABLE app_refresh_tokens ALTER COLUMN created_at TYPE TIMESTAMPTZ USING created_at AT TIME ZONE 'UTC'`.catch(() => {});
        await sql`ALTER TABLE app_refresh_tokens ALTER COLUMN revoked_at TYPE TIMESTAMPTZ USING revoked_at AT TIME ZONE 'UTC'`.catch(() => {});
        await sql`CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id ON app_refresh_tokens(user_id)`;
        await sql`CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family_id ON app_refresh_tokens(family_id)`;
        refreshTableEnsured = true;
        return true;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to ensure app_refresh_tokens table:', err);
        return false;
    }
}

export function hashRefreshToken(rawToken) {
    return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export function parseCookies(req) {
    const header = req?.headers?.cookie;
    if (!header) return {};
    const out = {};
    for (const part of String(header).split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        if (!k) continue;
        try {
            out[k] = decodeURIComponent(v);
        } catch {
            out[k] = v;
        }
    }
    return out;
}

function isHttpsRequest(req) {
    const xfProto = String(req?.headers?.['x-forwarded-proto'] || '').toLowerCase();
    return xfProto === 'https' || Boolean(req?.socket?.encrypted) || process.env.VERCEL === '1';
}

function appendSetCookie(res, cookieStr) {
    const prev = res.getHeader?.('Set-Cookie');
    if (!prev) {
        res.setHeader('Set-Cookie', cookieStr);
    } else if (Array.isArray(prev)) {
        res.setHeader('Set-Cookie', [...prev, cookieStr]);
    } else {
        res.setHeader('Set-Cookie', [String(prev), cookieStr]);
    }
}

export function setRefreshCookie(req, res, rawToken) {
    const maxAge = REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60;
    const parts = [
        `${REFRESH_TOKEN_COOKIE}=${encodeURIComponent(rawToken)}`,
        'HttpOnly',
        'Path=/api/auth',
        'SameSite=Lax',
        `Max-Age=${maxAge}`
    ];
    if (isHttpsRequest(req)) {
        parts.push('Secure');
    }
    appendSetCookie(res, parts.join('; '));
}

export function clearRefreshCookie(req, res) {
    const parts = [
        `${REFRESH_TOKEN_COOKIE}=`,
        'HttpOnly',
        'Path=/api/auth',
        'SameSite=Lax',
        'Max-Age=0'
    ];
    if (isHttpsRequest(req)) {
        parts.push('Secure');
    }
    appendSetCookie(res, parts.join('; '));
}

function extractClientMeta(req) {
    const ua = String(req?.headers?.['user-agent'] || '').slice(0, 250) || null;
    const xff = String(req?.headers?.['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = xff || req?.socket?.remoteAddress || null;
    return { ua, ip };
}

export async function issueRefreshToken(userId, req, { familyId = null } = {}) {
    await ensureRefreshTokensTable();
    const sql = getSql();
    const rawToken = crypto.randomBytes(48).toString('base64url');
    const tokenHash = hashRefreshToken(rawToken);
    const activeFamilyId = familyId || crypto.randomUUID();
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
    const { ua, ip } = extractClientMeta(req);

    await sql`
      INSERT INTO app_refresh_tokens (user_id, token_hash, family_id, expires_at, user_agent, ip_address)
      VALUES (${Number(userId)}, ${tokenHash}, ${activeFamilyId}, ${expiresAt.toISOString()}, ${ua}, ${ip})
    `;

    // Lightweight background cleanup of expired or long-revoked tokens
    sql`
      DELETE FROM app_refresh_tokens
      WHERE expires_at < NOW() - INTERVAL '7 days'
         OR (revoked_at IS NOT NULL AND revoked_at < NOW() - INTERVAL '7 days')
    `.catch(() => {});

    return { rawToken, tokenHash, familyId: activeFamilyId, expiresAt };
}

export async function revokeRefreshTokenFamily(rawToken) {
    if (!rawToken) return false;
    try {
        await ensureRefreshTokensTable();
        const sql = getSql();
        const tokenHash = hashRefreshToken(rawToken);
        const rows = await sql`
          SELECT family_id FROM app_refresh_tokens WHERE token_hash = ${tokenHash} LIMIT 1
        `;
        if (rows && rows.length > 0 && rows[0].family_id) {
            await sql`
              UPDATE app_refresh_tokens
              SET revoked_at = NOW()
              WHERE family_id = ${rows[0].family_id} AND revoked_at IS NULL
            `;
        }
        return true;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to revoke refresh token family:', err);
        return false;
    }
}

export async function revokeAllUserRefreshTokens(userId) {
    if (!userId) return false;
    try {
        await ensureRefreshTokensTable();
        const sql = getSql();
        await sql`
          UPDATE app_refresh_tokens
          SET revoked_at = NOW()
          WHERE user_id = ${Number(userId)} AND revoked_at IS NULL
        `;
        return true;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to revoke user refresh tokens:', err);
        return false;
    }
}

export async function listActiveUserSessions(userId, currentRefreshToken = '') {
    if (!userId) return [];
    try {
        await ensureRefreshTokensTable();
        const sql = getSql();
        const currentHash = currentRefreshToken ? hashRefreshToken(currentRefreshToken) : '';
        const rows = await sql`
          SELECT id, family_id, expires_at, created_at, user_agent, ip_address, token_hash
          FROM app_refresh_tokens
          WHERE user_id = ${Number(userId)}
            AND revoked_at IS NULL
            AND expires_at > NOW()
          ORDER BY created_at DESC
          LIMIT 20
        `;
        return (rows || []).map(row => ({
            id: row.id,
            familyId: row.family_id,
            createdAt: row.created_at,
            expiresAt: row.expires_at,
            userAgent: row.user_agent || 'Unknown browser / device',
            ipAddress: row.ip_address || 'Unknown IP',
            isCurrent: Boolean(currentHash && row.token_hash === currentHash)
        }));
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to list active sessions:', err);
        return [];
    }
}

export async function revokeUserSessionById(userId, sessionId, currentRefreshToken = '') {
    if (!userId || !sessionId) return { ok: false, revokedCurrent: false };
    try {
        await ensureRefreshTokensTable();
        const sql = getSql();
        const targetRows = await sql`
          SELECT id, family_id, token_hash
          FROM app_refresh_tokens
          WHERE id = ${Number(sessionId)} AND user_id = ${Number(userId)}
          LIMIT 1
        `;
        if (!targetRows || targetRows.length === 0) {
            return { ok: false, revokedCurrent: false };
        }
        const target = targetRows[0];
        const currentHash = currentRefreshToken ? hashRefreshToken(currentRefreshToken) : '';
        let revokedCurrent = Boolean(currentHash && target.token_hash === currentHash);

        if (!revokedCurrent && currentHash) {
            const curRows = await sql`
              SELECT family_id FROM app_refresh_tokens WHERE token_hash = ${currentHash} LIMIT 1
            `;
            if (curRows?.[0]?.family_id && curRows[0].family_id === target.family_id) {
                revokedCurrent = true;
            }
        }

        await sql`
          UPDATE app_refresh_tokens
          SET revoked_at = NOW()
          WHERE family_id = ${target.family_id} AND user_id = ${Number(userId)} AND revoked_at IS NULL
        `;
        return { ok: true, revokedCurrent };
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to revoke session by ID:', err);
        return { ok: false, revokedCurrent: false };
    }
}

export async function rotateRefreshToken(rawToken, req) {
    if (!rawToken) {
        return { ok: false, reason: 'missing_token' };
    }
    await ensureRefreshTokensTable();
    const sql = getSql();
    const tokenHash = hashRefreshToken(rawToken);

    const rows = await sql`
      SELECT
        rt.id AS rt_id,
        rt.user_id,
        rt.family_id,
        rt.expires_at,
        (rt.expires_at <= NOW()) AS is_expired,
        rt.revoked_at,
        CASE WHEN rt.revoked_at IS NOT NULL THEN EXTRACT(EPOCH FROM (NOW() - rt.revoked_at)) * 1000 ELSE NULL END AS revoked_age_ms,
        rt.replaced_by_hash,
        u.id,
        u.name,
        u.email,
        u.role,
        u.permissions,
        u.table_preferences,
        u.is_active
      FROM app_refresh_tokens rt
      JOIN app_users u ON u.id = rt.user_id
      WHERE rt.token_hash = ${tokenHash}
      LIMIT 1
    `;

    if (!rows || rows.length === 0) {
        return { ok: false, reason: 'invalid_token' };
    }

    const row = rows[0];
    if (row.is_active === false) {
        await sql`
          UPDATE app_refresh_tokens SET revoked_at = NOW()
          WHERE user_id = ${row.user_id} AND revoked_at IS NULL
        `;
        return { ok: false, reason: 'deactivated' };
    }

    if (row.is_expired) {
        return { ok: false, reason: 'expired' };
    }

    const userObj = {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        permissions: row.permissions || null,
        table_preferences: row.table_preferences || null,
        is_active: row.is_active
    };

    // Reuse detection with short 10s grace window for multi-tab/concurrent requests
    if (row.revoked_at) {
        const revokedAgeMs = Number(row.revoked_age_ms ?? REFRESH_GRACE_WINDOW_MS + 1);
        if (row.replaced_by_hash && revokedAgeMs >= 0 && revokedAgeMs <= REFRESH_GRACE_WINDOW_MS) {
            const nextToken = await issueRefreshToken(row.user_id, req, { familyId: row.family_id });
            return { ok: true, user: userObj, rawToken: nextToken.rawToken };
        }
        // Replayed an already-rotated token outside the grace window — revoke entire family
        console.warn(`🚨 [UserAuth] Refresh token reuse detected for user "${row.email}" (family ${row.family_id}). Revoking session family.`);
        await sql`
          UPDATE app_refresh_tokens
          SET revoked_at = NOW()
          WHERE family_id = ${row.family_id} AND revoked_at IS NULL
        `;
        return { ok: false, reason: 'reuse_detected' };
    }

    const newRawToken = crypto.randomBytes(48).toString('base64url');
    const newHash = hashRefreshToken(newRawToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
    const { ua, ip } = extractClientMeta(req);

    // Atomic single-use claim on the current refresh token
    const claimed = await sql`
      UPDATE app_refresh_tokens
      SET revoked_at = NOW(), replaced_by_hash = ${newHash}
      WHERE id = ${row.rt_id} AND revoked_at IS NULL
      RETURNING id
    `;

    if (!claimed || claimed.length === 0) {
        // Another concurrent request rotated this token milliseconds earlier
        const nextToken = await issueRefreshToken(row.user_id, req, { familyId: row.family_id });
        return { ok: true, user: userObj, rawToken: nextToken.rawToken };
    }

    await sql`
      INSERT INTO app_refresh_tokens (user_id, token_hash, family_id, expires_at, user_agent, ip_address)
      VALUES (${row.user_id}, ${newHash}, ${row.family_id}, ${expiresAt.toISOString()}, ${ua}, ${ip})
    `;

    return { ok: true, user: userObj, rawToken: newRawToken };
}

// Verifies a JWT and returns its decoded payload, or null if invalid/expired
export function verifyToken(token) {
    const secret = process.env.JWT_SECRET;
    if (!secret || !token) return null;
    try {
        return jwt.verify(token, secret);
    } catch (err) {
        console.warn('⚠️ [UserAuth] Token verification failed:', err.message);
        return null;
    }
}

// In-memory user cache to ensure instant live role evaluation without DB bottleneck
const userCache = new Map();
const CACHE_TTL_MS = 15000; // 15 seconds TTL

export async function getLiveUser(userId, email) {
    const numId = userId ? Number(userId) : null;
    const cleanEmail = email ? email.toLowerCase().trim() : null;

    if (numId && userCache.has(numId)) {
        const cached = userCache.get(numId);
        if (Date.now() - cached.timestamp < CACHE_TTL_MS) {
            return cached.user;
        }
    } else if (cleanEmail && userCache.has(cleanEmail)) {
        const cached = userCache.get(cleanEmail);
        if (Date.now() - cached.timestamp < CACHE_TTL_MS) {
            return cached.user;
        }
    }

    try {
        const sql = getSql();
        let rows = [];
        if (numId) {
            rows = await sql`SELECT id, name, email, role, permissions, is_active FROM app_users WHERE id = ${numId} LIMIT 1`;
        } else if (cleanEmail) {
            rows = await sql`SELECT id, name, email, role, permissions, is_active FROM app_users WHERE email = ${cleanEmail} LIMIT 1`;
        }
        if (rows && rows.length > 0) {
            const user = rows[0];
            const entry = { user, timestamp: Date.now() };
            userCache.set(user.id, entry);
            if (user.email) userCache.set(user.email.toLowerCase().trim(), entry);
            return user;
        }
        // User not found in database (deleted!)
        return null;
    } catch (err) {
        console.warn('⚠️ [UserAuth] Failed to fetch live user from DB:', err.message);
        throw err;
    }
}

export function invalidateUserCache(userId, email) {
    if (userId !== undefined && userId !== null) {
        userCache.delete(Number(userId));
        userCache.delete(String(userId));
    }
    if (email) {
        userCache.delete(email.toLowerCase().trim());
    }
}

// Authenticates an incoming HTTP request using JWT or fallback admin key header, resolving live role
export async function authenticateRequest(req) {
    const authHeader = req.headers['authorization'];
    let token = null;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        token = authHeader.substring(7);
    } else if (req.headers['x-auth-token']) {
        token = req.headers['x-auth-token'];
    }

    if (token) {
        const decoded = verifyToken(token);
        if (decoded) {
            try {
                const liveUser = await getLiveUser(decoded.userId, decoded.email);
                if (!liveUser) {
                    console.warn(`⛔ [UserAuth] Access denied: User "${decoded.email}" (ID: ${decoded.userId}) was deleted or no longer exists.`);
                    return { authenticated: false, user: null, reason: 'deleted' };
                }
                if (liveUser.is_active === false) {
                    console.warn(`⛔ [UserAuth] Access denied: User "${decoded.email}" is deactivated.`);
                    return { authenticated: false, user: null, reason: 'deactivated' };
                }
                return {
                    authenticated: true,
                    user: {
                        ...decoded,
                        id: liveUser.id,
                        userId: liveUser.id,
                        name: liveUser.name,
                        email: liveUser.email,
                        role: liveUser.role,
                        permissions: liveUser.permissions || null
                    }
                };
            } catch (err) {
                console.error('🔥 [UserAuth] Database error verifying token:', err.message);
                return { authenticated: false, user: null, reason: 'db_error' };
            }
        }
    }

    // Fallback: system ADMIN_KEY header
    const adminKey = req.headers['x-admin-key'];
    if (adminKey && process.env.ADMIN_KEY && adminKey === process.env.ADMIN_KEY) {
        return {
            authenticated: true,
            user: { userId: 0, name: 'System Admin', email: 'admin@system', role: 'super_admin' }
        };
    }

    return { authenticated: false, user: null };
}


// Creates a new team member (Super Admin only — called from the Team Members screen)
export async function createUser({ name, email, password, role = 'viewer', permissions = null }) {
    try {
        const sql = getSql();
        await ensureUsersTable();

        const passwordHash = await bcrypt.hash(password, 10);
        const normalizedRole = role === 'admin' ? 'user' : (role || 'viewer');

        const rows = await sql`
      INSERT INTO app_users (name, email, password_hash, role, permissions)
      VALUES (${name.trim()}, ${email.toLowerCase().trim()}, ${passwordHash}, ${normalizedRole}, ${permissions ? JSON.stringify(permissions) : null})
      RETURNING id, name, email, role, permissions, is_active, created_at
    `;
        console.log(`📌 [UserAuth] Created user "${email}" with role "${normalizedRole}"`);
        invalidateUserCache(rows[0].id, rows[0].email);
        return { success: true, user: rows[0] };
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to create user:', err);
        if (err.message?.includes('duplicate key')) {
            return { success: false, error: 'A user with this email already exists.' };
        }
        return { success: false, error: err.message || 'Failed to create user.' };
    }
}

// Lists all team members (excluding password hashes)
export async function listUsers() {
    try {
        const sql = getSql();
        await ensureUsersTable();

        const rows = await sql`
      SELECT id, name, email, role, permissions, is_active, created_at
      FROM app_users
      ORDER BY created_at ASC
    `;
        return rows || [];
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to list users:', err);
        return [];
    }
}

// Updates a user's role (Super Admin only)
export async function updateUserRole(userId, newRole) {
    try {
        const sql = getSql();
        const roleToSet = newRole === 'admin' ? 'user' : newRole;
        await sql`
      UPDATE app_users SET role = ${roleToSet} WHERE id = ${userId}
    `;
        invalidateUserCache(userId);
        return true;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to update user role:', err);
        return false;
    }
}

// Updates a user's granular permissions (Super Admin only)
export async function updateUserPermissions(userId, permissions) {
    try {
        const sql = getSql();
        const rows = await sql`
            UPDATE app_users 
            SET permissions = ${permissions ? JSON.stringify(permissions) : null}
            WHERE id = ${userId}
            RETURNING id, name, email, role, permissions, is_active
        `;
        invalidateUserCache(userId, rows?.[0]?.email);
        return rows && rows.length > 0 ? rows[0] : null;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to update user permissions:', err);
        return null;
    }
}

// Updates a user's name, email, role, and optional permissions (Super Admin only)
export async function updateUserDetails(userId, { name, email, role, permissions }) {
    try {
        const sql = getSql();
        const oldUsers = await sql`SELECT name, email FROM app_users WHERE id = ${userId} LIMIT 1`;
        const oldName = oldUsers?.[0]?.name;
        const normalizedRole = role === 'admin' ? 'user' : role;

        if (permissions !== undefined) {
            await sql`
              UPDATE app_users 
              SET name = ${name.trim()}, 
                  email = ${email.toLowerCase().trim()}, 
                  role = ${normalizedRole},
                  permissions = ${permissions ? JSON.stringify(permissions) : null}
              WHERE id = ${userId}
            `;
        } else {
            await sql`
              UPDATE app_users 
              SET name = ${name.trim()}, 
                  email = ${email.toLowerCase().trim()}, 
                  role = ${normalizedRole}
              WHERE id = ${userId}
            `;
        }

        invalidateUserCache(userId, email);

        if (oldName && oldName.trim() !== name.trim()) {
            try {
                await sql`
                  UPDATE record_lead_sources 
                  SET created_by = ${name.trim()} 
                  WHERE LOWER(created_by) = ${oldName.toLowerCase().trim()};
                `;
                console.log(`📌 [UserAuth] Updated record_lead_sources created_by from "${oldName}" to "${name.trim()}"`);
            } catch (cascadeErr) {
                console.warn('⚠️ [UserAuth] Failed to cascade name update to record_lead_sources:', cascadeErr.message);
            }

            try {
                await sql`
                  UPDATE sync_activity 
                  SET message = REPLACE(message, '[' || ${oldName.trim()} || ']', '[' || ${name.trim()} || ']')
                  WHERE message LIKE ${'%[' + oldName.trim() + ']%'};
                `;
                await sql`
                  UPDATE sync_activity 
                  SET message = REPLACE(message, 'created by ' || ${oldName.trim()}, 'created by ' || ${name.trim()})
                  WHERE message LIKE ${'%created by ' + oldName.trim() + '%'};
                `;
                await sql`
                  UPDATE sync_activity 
                  SET message = REPLACE(message, 'updated by ' || ${oldName.trim()}, 'updated by ' || ${name.trim()})
                  WHERE message LIKE ${'%updated by ' + oldName.trim() + '%'};
                `;
                await sql`
                  UPDATE sync_activity 
                  SET message = REPLACE(message, 'deleted by ' || ${oldName.trim()}, 'deleted by ' || ${name.trim()})
                  WHERE message LIKE ${'%deleted by ' + oldName.trim() + '%'};
                `;
                console.log(`📌 [UserAuth] Updated sync_activity messages from "${oldName}" to "${name.trim()}"`);
            } catch (syncCascadeErr) {
                console.warn('⚠️ [UserAuth] Failed to cascade name update to sync_activity:', syncCascadeErr.message);
            }

            // Sync creator notes in HubSpot CRM asynchronously
            syncHubSpotNotesForUser(email, name.trim(), oldName.trim()).catch(err => {
                console.warn('⚠️ [UserAuth] Background HubSpot notes sync failed:', err.message);
            });
        }

        return true;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to update user details:', err);
        if (err.message?.includes('duplicate key')) {
            throw new Error('A user with this email already exists.', { cause: err });
        }
        throw new Error(err.message || 'Failed to update user details.', { cause: err });
    }
}

// Updates a user's password (Super Admin only)
export async function updateUserPassword(userId, newPassword) {
    try {
        const sql = getSql();
        const existing = await sql`SELECT id, email FROM app_users WHERE id = ${userId} LIMIT 1`;
        const passwordHash = await bcrypt.hash(newPassword, 10);
        await sql`
      UPDATE app_users 
      SET password_hash = ${passwordHash} 
      WHERE id = ${userId}
    `;
        if (existing && existing.length > 0) {
            invalidateUserCache(existing[0].id, existing[0].email);
            await revokeAllUserRefreshTokens(existing[0].id);
        } else {
            invalidateUserCache(userId);
            await revokeAllUserRefreshTokens(userId);
        }
        return true;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to update user password:', err);
        return false;
    }
}

// Deletes a user (Super Admin only)
export async function deleteUser(userId) {
    try {
        const sql = getSql();
        const existing = await sql`SELECT id, email FROM app_users WHERE id = ${userId} LIMIT 1`;
        await sql`
      DELETE FROM app_users WHERE id = ${userId}
    `;
        if (existing && existing.length > 0) {
            invalidateUserCache(existing[0].id, existing[0].email);
            console.log(`🗑️ [UserAuth] Deleted user ID ${userId} (${existing[0].email}) and purged auth cache.`);
        } else {
            invalidateUserCache(userId);
        }
        return true;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to delete user:', err);
        return false;
    }
}

// Deactivates a user (soft delete — Super Admin only)
export async function setUserActive(userId, isActive) {
    try {
        const sql = getSql();
        const existing = await sql`SELECT id, email FROM app_users WHERE id = ${userId} LIMIT 1`;
        await sql`
      UPDATE app_users SET is_active = ${isActive} WHERE id = ${userId}
    `;
        if (existing && existing.length > 0) {
            invalidateUserCache(existing[0].id, existing[0].email);
            if (!isActive) {
                await revokeAllUserRefreshTokens(existing[0].id);
            }
            console.log(`🔒 [UserAuth] Set user ID ${userId} (${existing[0].email}) active=${isActive} and purged auth cache.`);
        } else {
            invalidateUserCache(userId);
            if (!isActive) {
                await revokeAllUserRefreshTokens(userId);
            }
        }
        return true;
    } catch (err) {
        console.error('🔥 [UserAuth] Failed to update user active status:', err);
        return false;
    }
}
