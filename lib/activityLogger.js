import { neon } from '@neondatabase/serverless';
import { getLeadSourcesMap } from './leadSourceTracker.js';
import { formatStageInMessage } from './stageResolver.js';
import { ensureSettingsTable, getAppSetting, setAppSetting } from './appSettings.js';

function getSql() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    console.warn('⚠️ [ActivityLogger] DATABASE_URL environment variable is missing.');
    throw new Error('DATABASE_URL environment variable is missing.');
  }
  return neon(connectionString);
}

let entityInfoColumnEnsured = false;

async function ensureEntityInfoColumn(sql) {
  if (entityInfoColumnEnsured) return;
  try {
    await sql`ALTER TABLE sync_activity ADD COLUMN IF NOT EXISTS entity_info JSONB`;
    await sql`ALTER TABLE sync_activity ALTER COLUMN record_email DROP NOT NULL`;
    entityInfoColumnEnsured = true;
  } catch (err) {
    console.warn('⚠️ [ActivityLogger] Could not ensure sync_activity schema:', err.message);
  }
}

const ALLOWED_ENTITY_KEYS = new Set([
  'id',
  'dealId',
  'dealname',
  'taskId',
  'companyId',
  'companyName',
  'domain',
  'contactId',
  'email',
  'cleanEmail',
  'name',
  'firstname',
  'lastname',
  'phone',
  'amount',
  'pipeline',
  'dealstage',
  'assignedTo',
  'city',
  'state',
  'country',
  'subject',
  'message',
  'notes',
  'syncedRecordId',
  'hubspotId',
  'hubspotDealId',
  'hubspotContactId',
  'hubspotCompanyId'
]);

function sanitizeRecordEntityInfo(rawInfo = {}) {
  if (!rawInfo || typeof rawInfo !== 'object') return null;
  const cleaned = {};
  for (const [k, v] of Object.entries(rawInfo)) {
    if (v === null || v === undefined || v === '') continue;
    if (k === 'dealName') {
      if (!cleaned.dealname) cleaned.dealname = String(v);
      continue;
    }
    if (ALLOWED_ENTITY_KEYS.has(k) && typeof v !== 'object') {
      cleaned[k] = v;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : null;
}

function inferEntityInfoFromMessage(row) {
  const inferred = {};
  const msg = row.message || '';
  const idMatch = msg.match(/\[ID #(\d+)\]/i);
  if (idMatch?.[1]) {
    if (row.target === 'deal') inferred.dealId = idMatch[1];
    else if (row.target === 'company') inferred.companyId = idMatch[1];
    else if (row.target === 'contact') inferred.contactId = idMatch[1];
    else if (row.target === 'task') inferred.taskId = idMatch[1];
    else inferred.hubspotId = idMatch[1];
  }

  if (row.target === 'deal') {
    const dealQuoted = msg.match(/Deal\s+(?:created|updated)(?:\s+by\s+[^:]+)?\s*(?:\(\s*"([^"]+)"\s*\)|\s*"([^"]+)"|\s*:\s*"([^"]+)")/i);
    const extractedName = dealQuoted?.[1] || dealQuoted?.[2] || dealQuoted?.[3];
    if (extractedName) inferred.dealname = extractedName.trim();

    const amtMatch = msg.match(/\(\$([0-9,]+(?:\.[0-9]+)?)\)/);
    if (amtMatch?.[1]) inferred.amount = amtMatch[1].replace(/,/g, '');
  } else if (row.target === 'company') {
    const compQuoted = msg.match(/Company\s+(?:created|updated)[^:]*:\s*"([^"]+)"/i);
    if (compQuoted?.[1]) inferred.companyName = compQuoted[1].trim();
  } else if (row.target === 'task') {
    const taskQuoted = msg.match(/Task\s+(?:created|updated|deleted)[^:]*:\s*"([^"]+)"|Task\s+"([^"]+)"\s+updated/i);
    const extractedTitle = taskQuoted?.[1] || taskQuoted?.[2];
    if (extractedTitle) inferred.subject = extractedTitle.trim();
  }

  return inferred;
}

function mapRowToActivity(row) {
  if (!row) return null;

  let storedEntityInfo = {};
  if (row.entity_info) {
    try {
      const parsed = typeof row.entity_info === 'string' ? JSON.parse(row.entity_info) : row.entity_info;
      if (parsed && typeof parsed === 'object') {
        storedEntityInfo = parsed;
      }
    } catch {
      // Ignore malformed JSON
    }
  }

  const hasStoredEntity = Object.keys(storedEntityInfo).length > 0;
  const inferredEntity = hasStoredEntity ? {} : inferEntityInfoFromMessage(row);
  const recordEmail = row.record_email && row.record_email !== 'system@internal' ? row.record_email : null;
  const isActorEmailLeak = Boolean(
    recordEmail && row.user_email && recordEmail.toLowerCase().trim() === row.user_email.toLowerCase().trim()
  );

  const entityInfo = {
    ...inferredEntity,
    ...storedEntityInfo
  };

  // Only populate record email when it belongs to a real contact email (and never actor email leak)
  if (
    !entityInfo.email &&
    recordEmail &&
    recordEmail.includes('@') &&
    row.target === 'contact' &&
    !isActorEmailLeak
  ) {
    entityInfo.email = recordEmail;
  }

  const act = {
    id: String(row.id),
    timestamp: row.timestamp ? new Date(row.timestamp).toISOString() : new Date().toISOString(),
    status: row.status || 'success',
    type: row.target || 'contact',
    target: row.target || 'contact',
    operation: row.action || 'create',
    action: row.action || 'create',
    message: formatStageInMessage(row.message || ''),
    record_email: row.record_email || null,
    statusCode: row.status === 'success' ? 200 : 400,
    userId: row.user_id ? Number(row.user_id) : null,
    userEmail: row.user_email || null,
    userName: row.user_name || null,
    entityInfo,
    details: null
  };

  if (row.user_name || row.user_email) {
    act.entityInfo.createdBy = {
      name: row.user_name || (row.user_email ? row.user_email.split('@')[0] : 'Team Member'),
      email: row.user_email || null,
      id: row.user_id ? Number(row.user_id) : null
    };
  }

  const msg = (row.message || '').toLowerCase();
  const userNameLower = (row.user_name || '').toLowerCase();
  let actLeadSource = 'HubSpot Direct';

  if (row.user_id || msg.includes('admin dashboard') || msg.includes('via admin')) {
    actLeadSource = 'Bridge Portal';
  } else if (userNameLower.includes('public') || msg.includes('website form') || msg.includes('public lead form')) {
    actLeadSource = 'Website Form';
  } else if (msg.includes('webhook')) {
    actLeadSource = 'HubSpot Webhook';
  } else if (userNameLower.includes('hubspot') || msg.includes('[hubspot crm]')) {
    actLeadSource = 'HubSpot Direct';
  }

  act.entityInfo.syncOrigin = actLeadSource;
  act.entityInfo.lead_source = actLeadSource;
  act.entityInfo.source = actLeadSource;

  return act;
}

export async function logSyncActivity({
  status = 'success',
  type = 'contact',
  operation = 'create',
  entityInfo = {},
  user = null,
  message = ''
}) {
  try {
    const sql = getSql();
    await ensureEntityInfoColumn(sql);

    const userInfo = user || entityInfo.user || entityInfo.created_by || null;
    const authorEmail = userInfo?.email || (typeof entityInfo.createdBy === 'object' ? entityInfo.createdBy?.email : null) || null;
    const authorName = userInfo?.name || (typeof entityInfo.createdBy === 'object' ? entityInfo.createdBy?.name : null) || null;
    const authorId = userInfo?.userId || userInfo?.id || (typeof entityInfo.createdBy === 'object' ? entityInfo.createdBy?.id : null) || null;

    const cleanEntityInfo = sanitizeRecordEntityInfo(entityInfo);
    const dealIdVal = entityInfo.dealId || (type === 'deal' ? entityInfo.id : null);
    const companyIdVal = entityInfo.companyId || (type === 'company' ? entityInfo.id : null);
    const taskIdVal = entityInfo.taskId || (type === 'task' ? entityInfo.id : null);
    const recordEmailValue =
      entityInfo.email ||
      entityInfo.cleanEmail ||
      entityInfo.contactEmail ||
      entityInfo.record_email ||
      (type === 'company'
        ? (entityInfo.domain || entityInfo.companyName || entityInfo.name || (companyIdVal ? `company-${companyIdVal}` : 'company-record'))
        : null) ||
      (type === 'deal'
        ? (dealIdVal ? `deal-${dealIdVal}` : (entityInfo.dealname || entityInfo.dealName || 'deal-record'))
        : null) ||
      (type === 'task'
        ? (taskIdVal ? `task-${taskIdVal}` : 'task-record')
        : null) ||
      'crm-record';
    const target = type || 'contact';
    const action = operation || 'create';
    const activityStatus = status || 'success';
    const msg = message || `${status === 'success' ? 'Successfully processed' : 'Failed'} ${target} ${action}`;

    const rows = await sql`
      INSERT INTO sync_activity (
        record_email,
        target,
        action,
        status,
        message,
        user_id,
        user_email,
        user_name,
        entity_info
      ) VALUES (
        ${recordEmailValue},
        ${target},
        ${action},
        ${activityStatus},
        ${msg},
        ${authorId ? Number(authorId) : null},
        ${authorEmail ? authorEmail.toLowerCase().trim() : null},
        ${authorName ? authorName.trim() : null},
        ${cleanEntityInfo ? JSON.stringify(cleanEntityInfo) : null}
      )
      RETURNING *
    `;

    const entry = mapRowToActivity(rows[0]);
    if (entry && userInfo) {
      entry.entityInfo = {
        ...(entry.entityInfo || {}),
        createdBy: { name: userInfo.name, email: userInfo.email, role: userInfo.role }
      };
    }
    console.log(`📡 [ActivityLogger] Logged DB activity (${activityStatus} ${target}/${action}): ${msg}`);
    return entry;
  } catch (err) {
    console.error('🔥 [ActivityLogger] Failed to log sync activity to DB:', err);
    return null;
  }
}

import { listUsers } from './userAuth.js';

function escapeRegExp(string) {
  return string ? string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
}

export async function getSyncActivities() {
  try {
    const sql = getSql();
    await ensureSettingsTable();
    const rows = await sql`
      SELECT * FROM sync_activity
      WHERE timestamp > COALESCE(
        (SELECT NULLIF(value, '')::timestamptz FROM app_settings WHERE key = 'activity_cleared_at' LIMIT 1),
        '-infinity'::timestamptz
      )
      ORDER BY timestamp DESC
    `;
    const activities = (rows || []).map(mapRowToActivity);

    try {
      const [sourcesMap, registeredUsers] = await Promise.all([
        getLeadSourcesMap(),
        listUsers()
      ]);

      const userEmailMap = {};
      const userNameMap = {};
      if (Array.isArray(registeredUsers)) {
        for (const u of registeredUsers) {
          if (u.email) {
            userEmailMap[u.email.toLowerCase().trim()] = u;
          }
          if (u.name) {
            userNameMap[u.name.toLowerCase().trim()] = u;
          }
        }
      }

      for (const act of activities) {
        if (!act) continue;

        act.entityInfo = act.entityInfo || {};
        const emailCandidate = (act.record_email || act.entityInfo?.email || act.entityInfo?.cleanEmail || '').toLowerCase().trim();
        const bracketMatch = act.message?.match(/^\[([^\]]+)\]/)?.[1];
        const byMatchRaw = act.message?.match(/(?:created|updated|deleted)\s+by\s+([^:(\n]+)/i)?.[1];
        const byMatch = byMatchRaw ? byMatchRaw.trim() : null;

        let liveUser = null;

        // 0. Priority 0: Direct userEmail or userId on activity record
        if (act.userEmail && userEmailMap[act.userEmail.toLowerCase().trim()]) {
          liveUser = userEmailMap[act.userEmail.toLowerCase().trim()];
        }
        else if (act.userId && Array.isArray(registeredUsers)) {
          liveUser = registeredUsers.find(u => Number(u.id) === Number(act.userId)) || null;
        }
        // 1. Priority 1: Live app user match by email candidate
        else if (emailCandidate && userEmailMap[emailCandidate]) {
          liveUser = userEmailMap[emailCandidate];
        }
        // 2. Priority 2: Match by bracket name or byMatch in registered users
        else if (bracketMatch && userNameMap[bracketMatch.toLowerCase().trim()]) {
          liveUser = userNameMap[bracketMatch.toLowerCase().trim()];
        }
        else if (byMatch && userNameMap[byMatch.toLowerCase().trim()]) {
          liveUser = userNameMap[byMatch.toLowerCase().trim()];
        }

        if (liveUser) {
          act.entityInfo.createdBy = {
            name: liveUser.name,
            email: liveUser.email,
            role: liveUser.role
          };

          if (act.message && liveUser.name) {
            if (bracketMatch && bracketMatch.trim() !== liveUser.name) {
              act.message = act.message.replace(`[${bracketMatch}]`, `[${liveUser.name}]`);
            }
            if (byMatch && byMatch !== liveUser.name) {
              const regex = new RegExp(`((?:created|updated|deleted)\\s+by\\s+)` + escapeRegExp(byMatch), 'i');
              act.message = act.message.replace(regex, `$1${liveUser.name}`);
            }
          }
        }
        else if (bracketMatch) {
          act.entityInfo.createdBy = {
            name: bracketMatch,
            role: 'Admin'
          };
        }

        // Always resolve lead_source from record_lead_sources map
        const idCandidate = act.entityInfo?.contactId || act.entityInfo?.companyId || act.entityInfo?.dealId || act.entityInfo?.taskId || act.entityInfo?.id;
        let matched = idCandidate ? sourcesMap[String(idCandidate)] : null;
        if (!matched && emailCandidate) {
          matched = sourcesMap[emailCandidate];
        }

        if (matched) {
          if (matched.created_by && !act.entityInfo.createdBy?.name) {
            const creatorName = matched.created_by;
            const matchedUser = userNameMap[creatorName.toLowerCase().trim()];
            const finalName = matchedUser ? matchedUser.name : creatorName;
            act.entityInfo.createdBy = {
              name: finalName,
              role: creatorName.toLowerCase().includes('super') ? 'Super Admin' : 'Admin'
            };
          }
          const isExplicitExternalSync =
            (act.userName || '').toLowerCase().includes('hubspot') ||
            (act.message || '').toLowerCase().includes('[hubspot crm]') ||
            (act.message || '').toLowerCase().includes('webhook');

          if (matched.source && !isExplicitExternalSync) {
            const originName = matched.source === 'Admin Dashboard' ? 'Bridge Portal' : matched.source;
            act.entityInfo.syncOrigin = originName;
            act.entityInfo.source = originName;
            act.entityInfo.lead_source = originName;
          }
        }

        // Fallback default sync origin if missing
        if (!act.entityInfo.syncOrigin) {
          if (userEmailMap[emailCandidate] || liveUser || act.operation === 'create' || act.operation === 'update') {
            act.entityInfo.syncOrigin = 'Bridge Portal';
            act.entityInfo.source = 'Bridge Portal';
            act.entityInfo.lead_source = act.entityInfo.lead_source || 'Bridge Portal';
          }
        }
      }
    } catch (enrichErr) {
      console.warn('⚠️ [ActivityLogger] Failed to enrich activity logs:', enrichErr.message);
    }

    return activities;
  } catch (err) {
    console.error('🔥 [ActivityLogger] Failed to fetch sync activities from DB:', err);
    return [];
  }
}

export async function getActivityClearedAt() {
  try {
    const raw = await getAppSetting('activity_cleared_at', '');
    if (!raw) return null;
    const parsed = new Date(raw);
    return isNaN(parsed.getTime()) ? null : parsed;
  } catch (err) {
    console.warn('⚠️ [ActivityLogger] Failed to read activity_cleared_at:', err.message);
    return null;
  }
}

export async function clearSyncActivities() {
  try {
    const sql = getSql();
    await setAppSetting('activity_cleared_at', new Date().toISOString());
    await sql`TRUNCATE TABLE sync_activity`;
    return true;
  } catch (err) {
    console.error('🔥 [ActivityLogger] Failed to clear sync activities:', err);
    return false;
  }
}
