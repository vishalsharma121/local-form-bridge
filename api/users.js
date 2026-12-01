import { 
    authenticateRequest, 
    createUser, 
    listUsers, 
    setUserActive, 
    updateUserDetails, 
    updateUserPassword, 
    deleteUser,
    generateToken,
    updateUserPermissions
} from '../lib/userAuth.js';
import { syncHubSpotNotesForUser } from '../lib/hubspotOwners.js';
import { syncTeamMembersToHubSpotDealProperty } from '../lib/hubspotDealHandlers.js';
import { can } from '../lib/permissions.js';

export default async function handler(req, res) {
    const auth = await authenticateRequest(req);
    if (!auth.authenticated) {
        return res.status(401).json({ error: 'Unauthorized. Please log in.' });
    }

    const { user } = auth;

    // Safe read-only team member directory for authenticated users (e.g. assigning deal co-handlers)
    if (req.method === 'GET' && req.query?.scope === 'directory') {
        try {
            const users = await listUsers();
            const directory = (users || [])
                .filter(u => u.is_active)
                .map(u => ({
                    id: u.id,
                    name: u.name,
                    email: u.email,
                    role: u.role,
                    is_active: Boolean(u.is_active)
                }));
            return res.status(200).json({ users: directory });
        } catch (err) {
            console.error('🔥 [API/Users] Failed to fetch team directory:', err);
            return res.status(500).json({ error: 'Failed to fetch team members.' });
        }
    }

    // Only super_admin can manage team members
    if (!can(user.role, 'manageUsers')) {
        return res.status(403).json({ error: 'Access denied. Only Admins can manage team members.' });
    }

    if (req.method === 'GET') {
        try {
            if (req.query?.action === 'sync-notes') {
                const users = await listUsers();
                let totalUpdated = 0;
                for (const u of users) {
                    if (u.email && u.name) {
                        const count = await syncHubSpotNotesForUser(u.email, u.name);
                        totalUpdated += (count || 0);
                    }
                }
                return res.status(200).json({ success: true, message: `Synced ${totalUpdated} note(s) in HubSpot CRM.` });
            }

            if (req.query?.action === 'sync-handlers') {
                const users = await listUsers();
                const syncResult = await syncTeamMembersToHubSpotDealProperty(users);
                if (!syncResult.synced) {
                    return res.status(500).json({
                        success: false,
                        error: syncResult.error || 'Failed to sync Deal Handled By options to HubSpot.'
                    });
                }
                return res.status(200).json({
                    success: true,
                    message: `Synced ${syncResult.activeCount} active team member(s) to HubSpot "Deal Handled By" dropdown.`
                });
            }

            const users = await listUsers();
            return res.status(200).json({ users });
        } catch (err) {
            console.error('🔥 [API/Users] Failed to fetch users:', err);
            return res.status(500).json({ error: 'Failed to fetch team members.' });
        }
    }

    if (req.method === 'POST') {
        try {
            const { name, email, password, role, permissions } = req.body || {};
            if (!name?.trim() || !email?.trim() || !password) {
                return res.status(400).json({ error: 'Name, email, and password are required.' });
            }

            if (password.length < 6) {
                return res.status(400).json({ error: 'Password must be at least 6 characters.' });
            }

            if (!['super_admin', 'admin', 'user', 'viewer'].includes(role)) {
                return res.status(400).json({ error: 'Invalid role specified.' });
            }

            const result = await createUser({ name, email, password, role, permissions });
            if (!result.success) {
                return res.status(400).json({ error: result.error });
            }

            // Automatically add new team member to HubSpot "Deal Handled By" dropdown
            try {
                await syncTeamMembersToHubSpotDealProperty();
            } catch (syncErr) {
                console.warn('⚠️ [API/Users] Background HubSpot handler sync failed after create:', syncErr.message);
            }

            return res.status(201).json({ success: true, user: result.user });
        } catch (err) {
            console.error('🔥 [API/Users] Failed to create user:', err);
            return res.status(500).json({ error: 'Failed to create user.' });
        }
    }

    if (req.method === 'PATCH') {
        try {
            const { userId, name, email, role, is_active, newPassword, permissions } = req.body || {};
            if (!userId) {
                return res.status(400).json({ error: 'userId is required.' });
            }

            // Prevent self-deactivation or changing own role to avoid lockouts
            if (Number(userId) === Number(user.userId)) {
                if (is_active === false) {
                    return res.status(400).json({ error: 'You cannot deactivate your own account.' });
                }
                if (role && role !== user.role) {
                    return res.status(400).json({ error: 'You cannot change your own role.' });
                }
            }

            let updated = false;

            // 1. Password reset
            if (newPassword) {
                if (newPassword.length < 6) {
                    return res.status(400).json({ error: 'Password must be at least 6 characters long.' });
                }
                updated = await updateUserPassword(userId, newPassword);
            }

            // 2. Details update (name, email, role)
            if (name || email || role) {
                if (role && !['super_admin', 'admin', 'user', 'viewer'].includes(role)) {
                    return res.status(400).json({ error: 'Invalid role specified.' });
                }
                updated = await updateUserDetails(userId, {
                    name: name || '',
                    email: email || '',
                    role: role || 'viewer'
                });
            }

            // 3. Status toggle
            if (typeof is_active === 'boolean') {
                updated = await setUserActive(userId, is_active);
            }

            // 4. Granular Permissions update
            if (permissions !== undefined) {
                updated = await updateUserPermissions(userId, permissions);
            }

            const isEditingSelf = Number(userId) === Number(user.userId) || (user.email && email && user.email.toLowerCase().trim() === email.toLowerCase().trim());
            let newToken = null;
            let updatedUserObj = null;

            if (isEditingSelf && (name || email || role)) {
                updatedUserObj = {
                    id: user.userId,
                    name: name ? name.trim() : user.name,
                    email: email ? email.toLowerCase().trim() : user.email,
                    role: role || user.role
                };
                try {
                    newToken = generateToken(updatedUserObj);
                } catch {
                    // Token regeneration optional
                }
            }

            const users = await listUsers();

            // Automatically sync label rename or active/inactive status to HubSpot "Deal Handled By" dropdown
            if (name || typeof is_active === 'boolean') {
                try {
                    await syncTeamMembersToHubSpotDealProperty(users);
                } catch (syncErr) {
                    console.warn('⚠️ [API/Users] Background HubSpot handler sync failed after update:', syncErr.message);
                }
            }

            return res.status(200).json({ 
                success: true, 
                updated: Boolean(updated),
                users, 
                updatedSelf: isEditingSelf,
                updatedUser: updatedUserObj,
                token: newToken 
            });
        } catch (err) {
            console.error('🔥 [API/Users] Failed to update user:', err);
            return res.status(400).json({ error: err.message || 'Failed to update user.' });
        }
    }

    if (req.method === 'DELETE') {
        try {
            const userId = req.query.userId || req.body?.userId;
            if (!userId) {
                return res.status(400).json({ error: 'userId is required.' });
            }

            if (Number(userId) === Number(user.userId)) {
                return res.status(400).json({ error: 'You cannot delete your own account.' });
            }

            const deleted = await deleteUser(userId);
            if (!deleted) {
                return res.status(400).json({ error: 'Failed to delete user.' });
            }

            const users = await listUsers();

            // Automatically remove deleted team member option from HubSpot dropdown
            try {
                await syncTeamMembersToHubSpotDealProperty(users);
            } catch (syncErr) {
                console.warn('⚠️ [API/Users] Background HubSpot handler sync failed after delete:', syncErr.message);
            }

            return res.status(200).json({ success: true, users });
        } catch (err) {
            console.error('🔥 [API/Users] Failed to delete user:', err);
            return res.status(500).json({ error: err.message || 'Failed to delete user.' });
        }
    }

    return res.status(405).json({ error: 'Method not allowed' });
}
