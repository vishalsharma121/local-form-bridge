import { describe, it, expect, beforeAll } from 'vitest';
import { can, getUserEffectivePermissions } from '../lib/permissions.js';
import { computeNextDueIso } from '../lib/taskRecurrence.js';
import {
  renderPlaybookSubject,
  doesPlaybookMatchStage,
  computeBusinessDaysDueIso
} from '../lib/stagePlaybooks.js';
import { resolveDealDependentFields, validateDealDependentFields } from '../src/utils/dealConditionalRules.js';
import { isDealOpenStage, getDealColdStatus } from '../src/utils/dealHealth.js';
import { generateToken, verifyToken, parseCookies, hashRefreshToken } from '../lib/userAuth.js';
import { formatHubSpotOwnerName } from '../lib/hubspotOwners.js';
import {
  matchesActivityTypeFilter,
  computeActivityCounts,
  groupActivitiesByMonth
} from '../src/utils/recordTimelineUtils.js';
import {
  createAlertSnoozeEntry,
  evaluateTaskAlertSnooze,
  getAlertInstanceKeyWithSnooze,
  getBaseAlertKey,
  isAlertHidden
} from '../src/utils/alertSnoozeUtils.js';
import { canUserViewAllTasks, isTaskAdminRole, isTeamMemberTaskAccessible } from '../lib/taskAccess.js';

describe('Permissions RBAC Matrix', () => {
  it('grants super_admin unrestricted access', () => {
    const admin = { role: 'super_admin', permissions: { tasks: false } };
    expect(can(admin, 'delete', 'tasks')).toBe(true);
    expect(can(admin, 'manageUsers')).toBe(true);
    expect(can(admin, 'settings')).toBe(true);
  });

  it('enforces custom module restrictions and viewer limits', () => {
    const rep = {
      role: 'user',
      permissions: {
        deals: { view: true, create: true, edit: true, delete: false, editHandlers: true },
        tasks: { view: true, create: true, edit: false, delete: false },
        logs: false
      }
    };
    expect(can(rep, 'view', 'deals')).toBe(true);
    expect(can(rep, 'editHandlers', 'deals')).toBe(true);
    expect(can(rep, 'delete', 'deals')).toBe(false);
    expect(can(rep, 'edit', 'tasks')).toBe(false);
    expect(can(rep, 'view', 'logs')).toBe(false);
    expect(can(rep, 'contacts', 'view')).toBe(true); // swapped argument order support
    expect(can({ role: 'viewer' }, 'edit', 'contacts')).toBe(false);
  });
});

describe('Task Recurrence Math', () => {
  it('computes next due dates across DAYS, WEEKS, MONTHS, and YEARS', () => {
    const base = '2026-12-01T13:00:00.000Z';
    expect(computeNextDueIso(base, 3, 'DAYS')).toBe('2026-12-04T13:00:00.000Z');
    expect(computeNextDueIso(base, 2, 'WEEKS')).toBe('2026-12-15T13:00:00.000Z');
    expect(computeNextDueIso(base, 1, 'MONTHS')).toBe('2027-01-01T13:00:00.000Z');
    expect(computeNextDueIso(base, 1, 'YEARS')).toBe('2027-12-01T13:00:00.000Z');
  });
});

describe('Stage Playbooks Helpers', () => {
  it('renders dealname tokens and skips disabled playbooks', () => {
    const rule = { enabled: true, stageMatch: 'Onboarding', subjectTemplate: 'Onboard: {{dealname}}' };
    const disabledRule = { enabled: false, stageMatch: 'Closed Won', subjectTemplate: 'Kickoff: {{dealname}}' };

    expect(renderPlaybookSubject(rule.subjectTemplate, 'Acme Redesign')).toBe('Onboard: Acme Redesign');
    expect(doesPlaybookMatchStage(rule, '4707771097', 'Onboarding')).toBe(true);
    expect(doesPlaybookMatchStage(rule, '4657038050', 'In Discussion')).toBe(false);
    expect(doesPlaybookMatchStage(disabledRule, 'closedwon', 'Closed Won')).toBe(false);

    const due = new Date(computeBusinessDaysDueIso(1));
    expect([0, 6].includes(due.getUTCDay())).toBe(false);
  });
});

describe('Deal Conditional Rules & Going Cold Health', () => {
  it('resolves and validates required dependent properties for Upwork Closed Lost', () => {
    const fields = resolveDealDependentFields('2741596885', '4657038056');
    expect(fields.map(f => f.key)).toContain('lost_reason_category');
    expect(validateDealDependentFields({}, fields).valid).toBe(false);
    expect(validateDealDependentFields({ lost_reason_category: 'Budget' }, fields).valid).toBe(true);
  });

  it('classifies open deal silence into healthy, going_cold, at_risk, and excludes closed stages', () => {
    const now = Date.UTC(2026, 11, 29, 12, 0, 0);
    expect(isDealOpenStage('Closed Won')).toBe(false);
    expect(isDealOpenStage('Follow up 3')).toBe(true);

    expect(getDealColdStatus({ last_client_reply_date: '2026-12-28T12:00:00Z' }, 'Follow up 3', now).level).toBe('healthy');
    expect(getDealColdStatus({ last_client_reply_date: '2026-12-25T12:00:00Z' }, 'Follow up 3', now).level).toBe('going_cold');
    expect(getDealColdStatus({ createdate: '2026-12-18T12:00:00Z' }, 'Follow up 3', now).level).toBe('at_risk');
    expect(getDealColdStatus({ createdate: '2026-12-01T12:00:00Z' }, 'Closed Won', now).isCold).toBe(false);
  });
});

describe('Auth JWT, Cookies & Token Hashing', () => {
  beforeAll(() => {
    if (!process.env.JWT_SECRET) {
      process.env.JWT_SECRET = 'vitest-local-secret-do-not-use-in-prod';
    }
  });

  it('issues 15-minute access JWTs, parses cookies, and produces deterministic SHA-256 hashes', () => {
    const jwt = generateToken({ id: 99, name: 'Test Rep', email: 'rep@example.com', role: 'user' });
    const decoded = verifyToken(jwt);
    expect(decoded.exp - decoded.iat).toBe(900);
    expect(decoded.email).toBe('rep@example.com');

    const parsed = parseCookies({ headers: { cookie: 'foo=bar; lfb_refresh_token=abc%3D123' } });
    expect(parsed.lfb_refresh_token).toBe('abc=123');

    const h1 = hashRefreshToken('sample-token');
    const h2 = hashRefreshToken('sample-token');
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
  });
});

describe('HubSpot Owners & Record Timeline Grouping', () => {
  it('formats owner display names cleanly and groups activities by month', () => {
    expect(formatHubSpotOwnerName({ id: '59135226', firstName: 'Stark', lastName: 'Edge' })).toBe('Stark Edge');
    expect(formatHubSpotOwnerName({ id: '7', email: 'fallback@example.com' })).toBe('fallback@example.com');

    const sample = [
      { id: '1', type: 'note', timestamp: '2026-12-29T10:00:00Z' },
      { id: '2', type: 'stage_change', timestamp: '2026-12-10T10:00:00Z' },
      { id: '3', type: 'created', timestamp: '2026-11-15T10:00:00Z' },
      { id: '4', type: 'task', timestamp: '2026-11-01T10:00:00Z' }
    ];

    const counts = computeActivityCounts(sample);
    expect(counts).toEqual({ all: 4, note: 1, email: 0, call: 0, task: 1, meeting: 0, history: 2 });
    expect(matchesActivityTypeFilter(sample[1], 'history')).toBe(true);
    expect(matchesActivityTypeFilter(sample[0], 'history')).toBe(false);

    const groups = groupActivitiesByMonth(sample);
    expect(groups).toHaveLength(2);
    expect(groups[0].key).toBe('2026-12');
    expect(groups[0].items).toHaveLength(2);
    expect(groups[1].key).toBe('2026-11');
  });
});

describe('Non-Destructive Alert Snooze Lifecycle', () => {
  it('suppresses alerts until snoozedUntil and re-triggers with a fresh key at expiry', () => {
    const startMs = Date.UTC(2026, 11, 30, 8, 0, 0);
    const entry = createAlertSnoozeEntry(60, startMs);
    expect(entry.snoozedUntil).toBe(startMs + 60 * 60 * 1000);

    const snoozedMap = { '501': entry };
    const task = { id: '501', dueDate: '2026-12-29T10:00:00Z' };

    // Mid-snooze (30 min later): still suppressed
    const midMs = startMs + 30 * 60 * 1000;
    expect(evaluateTaskAlertSnooze('501', snoozedMap, midMs)).toEqual({
      isSnoozed: true,
      isSnoozeDue: false,
      snoozedUntil: entry.snoozedUntil
    });

    // At 60 min: snooze expires -> triggers again with unique snooze key
    const dueMs = startMs + 60 * 60 * 1000;
    expect(evaluateTaskAlertSnooze('501', snoozedMap, dueMs)).toEqual({
      isSnoozed: false,
      isSnoozeDue: true,
      snoozedUntil: entry.snoozedUntil
    });
    expect(getAlertInstanceKeyWithSnooze(task, snoozedMap, dueMs)).toBe(
      `snooze:501:${entry.snoozedUntil}`
    );

    // Without snooze entry: falls back to task due/reminder key
    expect(getAlertInstanceKeyWithSnooze(task, {}, dueMs)).toBe('501:2026-12-29T10:00:00Z');

    // Cross-icon removal hides exact task schedule key, but re-surfaces if due date changes
    const hiddenMap = { [getBaseAlertKey(task)]: startMs };
    expect(isAlertHidden(task, hiddenMap)).toBe(true);
    expect(isAlertHidden({ id: '501', dueDate: '2026-12-30T15:00:00Z' }, hiddenMap)).toBe(false);
  });
});

describe('Role-Based Task Visibility Scoping', () => {
  it('allows admins full access and restricts team members to owned, handled, or created tasks', () => {
    const admin = { id: 1, role: 'admin', email: 'admin@starkedge.com' };
    const rep = { id: 30, name: 'Astha', role: 'user', email: 'astha@starkedge.com' };

    const otherTask = {
      id: '9001',
      ownerEmail: 'rohit@starkedge.com',
      dealHandlerUserIds: [12],
      created_by_user_id: 5
    };
    const ownedTask = { id: '9002', ownerEmail: 'astha@starkedge.com' };
    const dealHandledTask = { id: '9003', ownerEmail: 'other@starkedge.com', dealHandlerUserIds: [30] };
    const selfCreatedTask = { id: '9004', ownerEmail: '', created_by_user_id: 30 };

    expect(isTaskAdminRole(admin)).toBe(true);
    expect(isTaskAdminRole(rep)).toBe(false);
    expect(canUserViewAllTasks(rep)).toBe(false);
    expect(isTeamMemberTaskAccessible(admin, otherTask)).toBe(true);

    expect(isTeamMemberTaskAccessible(rep, otherTask)).toBe(false);
    expect(isTeamMemberTaskAccessible(rep, ownedTask)).toBe(true);
    expect(isTeamMemberTaskAccessible(rep, dealHandledTask)).toBe(true);
    expect(isTeamMemberTaskAccessible(rep, selfCreatedTask)).toBe(true);

    const repWithViewAll = {
      ...rep,
      permissions: { tasks: { view: true, create: true, edit: true, delete: true, viewAll: true } }
    };
    expect(can(repWithViewAll, 'viewAll', 'tasks')).toBe(true);
    expect(can(rep, 'viewAll', 'tasks')).toBe(false);
    expect(canUserViewAllTasks(repWithViewAll)).toBe(true);
    expect(isTeamMemberTaskAccessible(repWithViewAll, otherTask)).toBe(true);
    expect(getUserEffectivePermissions(repWithViewAll).tasks.viewAll).toBe(true);
    expect(getUserEffectivePermissions(rep).tasks.viewAll).toBe(false);
  });
});
