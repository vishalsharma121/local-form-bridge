/**
 * Role-based Task visibility helpers.
 * Mirrors Deals scoping: Super Admins and Admins see all organization tasks;
 * Team Members see only tasks assigned to them, linked to their handled deals,
 * or created by them.
 */

export function isTaskAdminRole(user) {
  const role = String(user?.role || '').toLowerCase().trim();
  return role === 'super_admin' || role === 'super admin' || role === 'admin';
}

export function canUserViewAllTasks(user) {
  return isTaskAdminRole(user) || user?.permissions?.tasks?.viewAll === true;
}

export function isTeamMemberTaskAccessible(user, task) {
  if (!user || !task) return false;
  if (canUserViewAllTasks(user)) return true;

  const userEmail = String(user?.email || '').toLowerCase().trim();
  const userId = Number(user?.userId || user?.id || 0);
  const userName = String(user?.name || '').toLowerCase().trim();

  // 1. Explicit HubSpot task owner match
  const ownerEmail = String(task.ownerEmail || '').toLowerCase().trim();
  const isOwner = Boolean(userEmail && ownerEmail && ownerEmail === userEmail);

  // 2. Assigned as "Deal Handled By" on any linked deal
  const isDealHandler = Boolean(
    userId &&
    Array.isArray(task.dealHandlerUserIds) &&
    task.dealHandlerUserIds.map(Number).includes(userId)
  );

  // 3. Created by this team member
  const isCreatorId = Boolean(
    userId &&
    task.created_by_user_id &&
    Number(task.created_by_user_id) === userId
  );
  const creatorEmail = String(task.created_by_email || '').toLowerCase().trim();
  const isCreatorEmail = Boolean(userEmail && creatorEmail && creatorEmail === userEmail);
  const creatorName = String(task.created_by || '').toLowerCase().trim();
  const isCreatorName = Boolean(
    !task.created_by_user_id &&
    userName &&
    creatorName &&
    creatorName === userName
  );

  return Boolean(isOwner || isDealHandler || isCreatorId || isCreatorEmail || isCreatorName);
}
