import { getHubSpotToken, MISSING_TOKEN_ERROR, fetchMissingRecentHubSpotObjects, hubspotFetchWithRetry } from '../lib/hubspot.js';
import { getLeadSourcesMap, recordLeadSource, removeLeadSource } from '../lib/leadSourceTracker.js';
import { logSyncError } from '../lib/errorLogger.js';
import { logSyncActivity } from '../lib/activityLogger.js';
import { authenticateRequest } from '../lib/userAuth.js';
import { can } from '../lib/permissions.js';
import { getHubSpotOwners, getAllHubSpotOwners, resolveValidHubSpotOwnerId } from '../lib/hubspotOwners.js';
import { getTaskRecurrenceMap, saveTaskRecurrence, computeNextDueIso } from '../lib/taskRecurrence.js';
import { HUBSPOT_HANDLER_PROPERTY, parseHandlerUserId } from '../lib/hubspotDealHandlers.js';
import { getTaskTemplates, saveTaskTemplates } from '../lib/taskTemplates.js';
import { canUserViewAllTasks, isTeamMemberTaskAccessible } from '../lib/taskAccess.js';

const TASK_PROPERTIES = [
  'hs_task_subject',
  'hs_task_body',
  'hs_task_status',
  'hs_task_type',
  'hs_task_priority',
  'hs_timestamp',
  'hubspot_owner_id',
  'hs_queue_membership_ids',
  'hs_task_reminders',
  'hs_task_relative_reminders',
  'hs_task_send_default_reminder',
  'hs_task_repeat_interval',
  'hs_task_completion_date',
  'hs_createdate',
  'hs_lastmodifieddate'
];

let tasksCache = null;
let tasksCacheTime = 0;
let inflightTasksFetch = null;
const TASKS_CACHE_TTL_MS = 60 * 1000; // 1 minute

const queueNameCache = new Map();

function invalidateTasksCache() {
  tasksCache = null;
  tasksCacheTime = 0;
  inflightTasksFetch = null;
}

function stripHtml(html) {
  if (!html) return '';
  return String(html)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function chunkArray(items = [], size = 100) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Resolves HubSpot Task Queue IDs cleanly using /engagements/v1/queues/{queueId} with in-memory caching.
 */
async function resolveQueueNames(queueIds = [], token) {
  const uniqueIds = [...new Set(queueIds.map(String).filter(Boolean))];
  const missing = uniqueIds.filter(id => !queueNameCache.has(id));

  if (missing.length > 0 && token) {
    await Promise.allSettled(
      missing.map(async (qid) => {
        try {
          const r = await hubspotFetchWithRetry(`https://api.hubapi.com/engagements/v1/queues/${encodeURIComponent(qid)}`, {
            headers: { Authorization: `Bearer ${token}` }
          });
          if (r.ok) {
            const d = await r.json();
            const label = d?.definition?.name || `Queue #${qid}`;
            queueNameCache.set(qid, label);
          } else {
            queueNameCache.set(qid, `Queue #${qid}`);
          }
        } catch {
          queueNameCache.set(qid, `Queue #${qid}`);
        }
      })
    );
  }

  const map = {};
  for (const id of uniqueIds) {
    map[id] = queueNameCache.get(id) || `Queue #${id}`;
  }
  return map;
}

/**
 * Fetches all tasks from HubSpot CRM using cursor-based Search API pagination with retry on 429/5xx.
 */
async function fetchAllTasksFromHubSpot(token) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const bodyBase = {
    limit: 100,
    sorts: [{ propertyName: 'hs_createdate', direction: 'DESCENDING' }],
    properties: TASK_PROPERTIES
  };

  const seenIds = new Set();
  const allResults = [];
  let total = 0;
  let after = undefined;
  let complete = true;

  for (let page = 0; page < 20; page++) {
    const payload = after !== undefined ? { ...bodyBase, after } : bodyBase;
    const res = await hubspotFetchWithRetry('https://api.hubapi.com/crm/v3/objects/tasks/search', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      if (page === 0) {
        const errText = await res.text();
        throw new Error(`HubSpot Tasks fetch failed (HTTP ${res.status}): ${errText}`);
      }
      complete = false;
      console.warn(`⚠️ [API/Tasks] Pagination interrupted at page ${page} (HTTP ${res.status}); loaded ${allResults.length}/${total}.`);
      break;
    }

    const data = await res.json();
    if (page === 0) {
      total = Number(data.total || 0);
    }

    const batch = Array.isArray(data.results) ? data.results : [];
    for (const item of batch) {
      const id = String(item.id || '');
      if (id && !seenIds.has(id)) {
        seenIds.add(id);
        allResults.push(item);
      }
    }

    const nextAfter = data.paging?.next?.after;
    if (!nextAfter || batch.length === 0) break;
    after = nextAfter;
  }

  return {
    results: allResults,
    total: Math.max(total, allResults.length),
    complete: complete && (total === 0 || allResults.length >= Math.min(total, 2000))
  };
}

/**
 * Batch-hydrates Task -> Contacts, Companies, and Deals associations + summary details.
 */
async function hydrateTaskAssociations(taskIds = [], token) {
  const contactAssocMap = {};
  const companyAssocMap = {};
  const dealAssocMap = {};
  const contactDetailsMap = {};
  const companyDetailsMap = {};
  const dealDetailsMap = {};

  if (!taskIds || taskIds.length === 0) {
    return { contactAssocMap, companyAssocMap, dealAssocMap, contactDetailsMap, companyDetailsMap, dealDetailsMap };
  }

  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const idChunks = chunkArray(taskIds.map(id => ({ id: String(id) })), 100);

  const uniqueContactIds = new Set();
  const uniqueCompanyIds = new Set();
  const uniqueDealIds = new Set();

  await Promise.allSettled(
    idChunks.map(async (inputs) => {
      const [cRes, coRes, dRes] = await Promise.all([
        hubspotFetchWithRetry('https://api.hubapi.com/crm/v4/associations/tasks/contacts/batch/read', {
          method: 'POST',
          headers,
          body: JSON.stringify({ inputs })
        }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] })),
        hubspotFetchWithRetry('https://api.hubapi.com/crm/v4/associations/tasks/companies/batch/read', {
          method: 'POST',
          headers,
          body: JSON.stringify({ inputs })
        }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] })),
        hubspotFetchWithRetry('https://api.hubapi.com/crm/v4/associations/tasks/deals/batch/read', {
          method: 'POST',
          headers,
          body: JSON.stringify({ inputs })
        }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] }))
      ]);

      for (const item of cRes.results || []) {
        const fromId = String(item.from?.id || '');
        const toIds = (item.to || []).map(t => String(t.toObjectId || t.id)).filter(Boolean);
        if (fromId && toIds.length > 0) {
          contactAssocMap[fromId] = [...new Set([...(contactAssocMap[fromId] || []), ...toIds])];
          toIds.forEach(id => uniqueContactIds.add(id));
        }
      }
      for (const item of coRes.results || []) {
        const fromId = String(item.from?.id || '');
        const toIds = (item.to || []).map(t => String(t.toObjectId || t.id)).filter(Boolean);
        if (fromId && toIds.length > 0) {
          companyAssocMap[fromId] = [...new Set([...(companyAssocMap[fromId] || []), ...toIds])];
          toIds.forEach(id => uniqueCompanyIds.add(id));
        }
      }
      for (const item of dRes.results || []) {
        const fromId = String(item.from?.id || '');
        const toIds = (item.to || []).map(t => String(t.toObjectId || t.id)).filter(Boolean);
        if (fromId && toIds.length > 0) {
          dealAssocMap[fromId] = [...new Set([...(dealAssocMap[fromId] || []), ...toIds])];
          toIds.forEach(id => uniqueDealIds.add(id));
        }
      }
    })
  );

  const batchReadObjects = async (objectType, ids, properties, targetMap) => {
    const chunks = chunkArray([...ids].map(id => ({ id: String(id) })), 100);
    await Promise.allSettled(
      chunks.map(async (inputs) => {
        const r = await hubspotFetchWithRetry(`https://api.hubapi.com/crm/v3/objects/${objectType}/batch/read`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ inputs, properties })
        });
        if (!r.ok) return;
        const d = await r.json();
        for (const rec of d.results || []) {
          targetMap[String(rec.id)] = { id: String(rec.id), ...(rec.properties || {}) };
        }
      })
    );
  };

  await Promise.all([
    uniqueContactIds.size > 0
      ? batchReadObjects(
          'contacts',
          uniqueContactIds,
          ['firstname', 'lastname', 'email', 'phone', 'notes_last_contacted', 'hs_last_sales_activity_timestamp'],
          contactDetailsMap
        )
      : Promise.resolve(),
    uniqueCompanyIds.size > 0
      ? batchReadObjects('companies', uniqueCompanyIds, ['name', 'domain'], companyDetailsMap)
      : Promise.resolve(),
    uniqueDealIds.size > 0
      ? batchReadObjects(
          'deals',
          uniqueDealIds,
          ['dealname', 'pipeline', 'dealstage', 'amount', 'platform_thread_url', HUBSPOT_HANDLER_PROPERTY],
          dealDetailsMap
        )
      : Promise.resolve()
  ]);

  return {
    contactAssocMap,
    companyAssocMap,
    dealAssocMap,
    contactDetailsMap,
    companyDetailsMap,
    dealDetailsMap
  };
}

function computeHubSpotReminderProps({ reminderType, reminderCustomAt, dueIso }) {
  const type = String(reminderType || '').toUpperCase().trim();
  if (!type || type === 'NONE') {
    return {
      hs_task_reminders: '',
      hs_task_relative_reminders: '',
      hs_task_send_default_reminder: 'false'
    };
  }

  const dueMs = dueIso ? new Date(dueIso).getTime() : NaN;
  if (type === 'CUSTOM' && reminderCustomAt) {
    const customMs = new Date(reminderCustomAt).getTime();
    if (!isNaN(customMs)) {
      return {
        hs_task_reminders: String(customMs),
        hs_task_relative_reminders: '',
        hs_task_send_default_reminder: 'false'
      };
    }
  }

  const relativeMap = {
    AT_DUE: { offsetMs: 0, rel: [{ unit: 'MINUTES', count: 0, hour: null, minute: null }] },
    '30M': { offsetMs: 30 * 60 * 1000, rel: [{ unit: 'MINUTES', count: 30, hour: null, minute: null }] },
    '1H': { offsetMs: 60 * 60 * 1000, rel: [{ unit: 'HOURS', count: 1, hour: null, minute: null }] },
    '1D': { offsetMs: 24 * 60 * 60 * 1000, rel: [{ unit: 'DAYS', count: 1, hour: null, minute: null }] },
    '1W': { offsetMs: 7 * 24 * 60 * 60 * 1000, rel: [{ unit: 'WEEKS', count: 1, hour: null, minute: null }] }
  };

  const rule = relativeMap[type];
  if (!rule) return null;

  return {
    ...( !isNaN(dueMs) ? { hs_task_reminders: String(dueMs - rule.offsetMs) } : {} ),
    hs_task_relative_reminders: JSON.stringify(rule.rel),
    hs_task_send_default_reminder: 'false'
  };
}

function parseReminderState(props = {}) {
  const rawRel = props.hs_task_relative_reminders;
  let reminderType = 'NONE';
  let reminderLabel = 'No reminder';

  if (rawRel) {
    try {
      const arr = JSON.parse(rawRel);
      const first = Array.isArray(arr) ? arr[0] : null;
      if (first) {
        const u = String(first.unit || '').toUpperCase();
        const c = Number(first.count || 0);
        if (u === 'MINUTES' && c === 0) { reminderType = 'AT_DUE'; reminderLabel = 'At task due time'; }
        else if (u === 'MINUTES' && c === 30) { reminderType = '30M'; reminderLabel = '30 minutes before'; }
        else if (u === 'HOURS' && c === 1) { reminderType = '1H'; reminderLabel = '1 hour before'; }
        else if (u === 'DAYS' && c === 1) { reminderType = '1D'; reminderLabel = '1 day before'; }
        else if (u === 'WEEKS' && c === 1) { reminderType = '1W'; reminderLabel = '1 week before'; }
        else { reminderType = 'CUSTOM'; reminderLabel = `${c} ${u.toLowerCase()} before`; }
      }
    } catch {
      // Ignore parse errors
    }
  }

  let reminderAt = null;
  if (props.hs_task_reminders) {
    const ms = Number(props.hs_task_reminders);
    if (!isNaN(ms) && ms > 0) {
      reminderAt = new Date(ms).toISOString();
      if (reminderType === 'NONE') {
        reminderType = 'CUSTOM';
        reminderLabel = 'Custom reminder';
      }
    }
  }

  return { reminderType, reminderLabel, reminderAt };
}

function formatTaskRecord(
  t,
  sourcesMap = {},
  queueMap = {},
  {
    contactAssocMap = {},
    companyAssocMap = {},
    dealAssocMap = {},
    contactDetailsMap = {},
    companyDetailsMap = {},
    dealDetailsMap = {}
  } = {},
  recurrenceMap = {},
  ownersList = []
) {
  const props = t.properties || {};
  const tid = String(t.id);
  const srcInfo = sourcesMap[tid];
  const srcName = typeof srcInfo === 'object' ? srcInfo?.source : srcInfo;
  const creatorUserId = typeof srcInfo === 'object' ? srcInfo?.created_by_user_id : null;
  let creator = typeof srcInfo === 'object' ? srcInfo?.created_by : null;

  const isPortalTask = Boolean(creatorUserId || srcName === 'Admin Dashboard' || srcName === 'Bridge Portal');
  const leadSource = isPortalTask ? 'Admin Dashboard' : (srcName || 'HubSpot Direct');
  if (!creator) {
    creator = isPortalTask ? 'Admin User' : 'HubSpot CRM';
  }

  const queueIds = String(props.hs_queue_membership_ids || '')
    .split(';')
    .map(s => s.trim())
    .filter(Boolean);
  const queueNames = queueIds.map(qid => queueMap[qid] || `Queue #${qid}`);

  const assocContactIds = contactAssocMap[tid] || [];
  const assocCompanyIds = companyAssocMap[tid] || [];
  const assocDealIds = dealAssocMap[tid] || [];

  const associatedContacts = assocContactIds.map(cid => {
    const c = contactDetailsMap[cid];
    if (!c) return { id: cid, name: `Contact #${cid}`, email: '', phone: '' };
    const fullName = `${c.firstname || ''} ${(c.lastname === '-' ? '' : c.lastname) || ''}`.trim();
    return {
      id: cid,
      name: fullName || c.email || `Contact #${cid}`,
      email: c.email || '',
      phone: c.phone || '',
      notes_last_contacted: c.notes_last_contacted || null,
      hs_last_sales_activity_timestamp: c.hs_last_sales_activity_timestamp || null
    };
  });

  const associatedCompanies = assocCompanyIds.map(coid => {
    const co = companyDetailsMap[coid];
    return co
      ? { id: coid, name: co.name || co.domain || `Company #${coid}`, domain: co.domain || '' }
      : { id: coid, name: `Company #${coid}`, domain: '' };
  });

  const associatedDeals = assocDealIds.map(did => {
    const dl = dealDetailsMap[did];
    if (!dl) {
      return { id: did, dealname: `Deal #${did}`, pipeline: '', dealstage: '', amount: '0', platformThreadUrl: '', handlerUserIds: [] };
    }
    const handlerUserIds = String(dl[HUBSPOT_HANDLER_PROPERTY] || '')
      .split(';')
      .map(v => parseHandlerUserId(v))
      .filter(Boolean);
    return {
      id: did,
      dealname: dl.dealname || `Deal #${did}`,
      pipeline: dl.pipeline || '',
      dealstage: dl.dealstage || '',
      amount: dl.amount || '0',
      platformThreadUrl: dl.platform_thread_url || '',
      handlerUserIds
    };
  });

  const dealHandlerUserIds = [...new Set(associatedDeals.flatMap(d => d.handlerUserIds || []))];

  const contactDates = associatedContacts
    .map(c => c.notes_last_contacted)
    .filter(Boolean)
    .sort((a, b) => new Date(b) - new Date(a));
  const engagementDates = associatedContacts
    .map(c => c.hs_last_sales_activity_timestamp)
    .filter(Boolean)
    .sort((a, b) => new Date(b) - new Date(a));

  const reminderMeta = parseReminderState(props);
  const localRec = recurrenceMap[tid];
  const repeatEnabled = Boolean(localRec?.repeatEnabled || props.hs_task_repeat_interval);
  const repeatCount = localRec?.repeatCount || 1;
  const repeatUnit = localRec?.repeatUnit || 'WEEKS';

  const ownerIdStr = String(props.hubspot_owner_id || '');
  const matchedOwner = ownerIdStr
    ? (ownersList || []).find(o => String(o.id) === ownerIdStr || String(o.userId || '') === ownerIdStr)
    : null;
  const ownerEmail = matchedOwner ? (matchedOwner.email || matchedOwner.primaryEmail || '').toLowerCase().trim() : '';

  return {
    id: tid,
    subject: props.hs_task_subject || 'Untitled Task',
    body: stripHtml(props.hs_task_body),
    rawBody: props.hs_task_body || '',
    status: (props.hs_task_status || 'NOT_STARTED').toUpperCase(),
    taskType: (props.hs_task_type || 'TODO').toUpperCase(),
    priority: (props.hs_task_priority || 'NONE').toUpperCase(),
    dueDate: props.hs_timestamp || null,
    completionDate: props.hs_task_completion_date || null,
    hubspot_owner_id: props.hubspot_owner_id || '',
    ownerEmail,
    queueIds,
    queueNames,
    reminderType: reminderMeta.reminderType,
    reminderLabel: reminderMeta.reminderLabel,
    reminderAt: reminderMeta.reminderAt,
    repeatEnabled,
    repeatCount,
    repeatUnit,
    associatedContactIds: assocContactIds,
    associatedContacts,
    associatedCompanyIds: assocCompanyIds,
    associatedCompanies,
    associatedDealIds: assocDealIds,
    associatedDeals,
    dealHandlerUserIds,
    lastContacted: contactDates[0] || null,
    lastEngagement: engagementDates[0] || null,
    hubspotUrl: t.url || `https://app-na2.hubspot.com/tasks/245317936/view/all/task/${tid}`,
    lead_source: leadSource,
    created_by: creator,
    created_by_user_id: creatorUserId || null,
    createdate: props.hs_createdate || t.createdAt || null,
    lastmodifieddate: props.hs_lastmodifieddate || t.updatedAt || null
  };
}

async function syncObjectAssociations({ taskId, toObjectType, targetIds = [], token }) {
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const cleanIds = [...new Set((targetIds || []).map(String).filter(Boolean))];

  const existingRes = await fetch(
    `https://api.hubapi.com/crm/v4/objects/tasks/${taskId}/associations/${toObjectType}`,
    { headers }
  ).catch(() => null);

  let existingIds = [];
  if (existingRes && existingRes.ok) {
    const existingData = await existingRes.json().catch(() => ({}));
    existingIds = (existingData.results || []).map(r => String(r.toObjectId || r.id)).filter(Boolean);
  }

  const toAdd = cleanIds.filter(id => !existingIds.includes(id));
  const toRemove = existingIds.filter(id => !cleanIds.includes(id));

  await Promise.allSettled([
    ...toAdd.map(id =>
      fetch(`https://api.hubapi.com/crm/v4/objects/tasks/${taskId}/associations/default/${toObjectType}/${id}`, {
        method: 'PUT',
        headers
      })
    ),
    ...toRemove.map(id =>
      fetch(`https://api.hubapi.com/crm/v4/objects/tasks/${taskId}/associations/${toObjectType}/${id}`, {
        method: 'DELETE',
        headers
      })
    )
  ]);
}

function normalizeTimestampIso(rawVal) {
  if (!rawVal) return '';
  const d = new Date(rawVal);
  return !isNaN(d.getTime()) ? d.toISOString() : '';
}

async function verifyTeamMemberTaskAccess(user, taskIds, token) {
  if (canUserViewAllTasks(user)) {
    return { allowed: true };
  }
  const cleanIds = [...new Set((taskIds || []).map(String).filter(Boolean))];
  if (cleanIds.length === 0) return { allowed: true };

  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const [batchRes, sourcesMap, assocData, ownersBundle] = await Promise.all([
    fetch('https://api.hubapi.com/crm/v3/objects/tasks/batch/read', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        inputs: cleanIds.map(id => ({ id })),
        properties: ['hubspot_owner_id']
      })
    }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] })),
    getLeadSourcesMap(),
    hydrateTaskAssociations(cleanIds, token),
    getAllHubSpotOwners().catch(() => ({ active: [], archived: [] }))
  ]);

  const allOwners = [...(ownersBundle.active || []), ...(ownersBundle.archived || [])];
  const byId = new Map((batchRes.results || []).map(r => [String(r.id), r]));

  for (const tid of cleanIds) {
    const raw = byId.get(tid) || { id: tid, properties: {} };
    const formatted = formatTaskRecord(raw, sourcesMap, {}, assocData, {}, allOwners);
    if (!isTeamMemberTaskAccessible(user, formatted)) {
      return {
        allowed: false,
        status: 403,
        error: 'Access restricted: you can only modify tasks assigned to you, linked to your deals, or created by you.'
      };
    }
  }
  return { allowed: true };
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    try {
      const auth = await authenticateRequest(req);
      if (!auth.authenticated) {
        return res.status(401).json({ error: 'Unauthorized. Please log in.' });
      }
      if (!can(auth.user, 'view', 'tasks')) {
        return res.status(403).json({ error: 'Access restricted to tasks.' });
      }

      const token = getHubSpotToken();
      if (!token) {
        return res.status(500).json({ error: MISSING_TOKEN_ERROR });
      }

      if (req.query?.refresh === 'true') {
        invalidateTasksCache();
      }

      const now = Date.now();
      let rawData = null;
      if (tasksCache && (now - tasksCacheTime < TASKS_CACHE_TTL_MS)) {
        rawData = tasksCache;
      } else {
        if (!inflightTasksFetch) {
          inflightTasksFetch = fetchAllTasksFromHubSpot(token).finally(() => {
            inflightTasksFetch = null;
          });
        }
        const freshData = await inflightTasksFetch;
        if (freshData.complete) {
          tasksCache = freshData;
          tasksCacheTime = Date.now();
          rawData = freshData;
        } else if (tasksCache && (tasksCache.results || []).length > (freshData.results || []).length) {
          // Prefer last complete cached snapshot over a transiently truncated HubSpot response
          rawData = tasksCache;
        } else {
          // Return partial result for this request without poisoning tasksCache
          rawData = freshData;
        }
      }

      const [sourcesMap, recurrenceMap, templates, ownersBundle] = await Promise.all([
        getLeadSourcesMap(),
        getTaskRecurrenceMap(),
        getTaskTemplates(),
        getAllHubSpotOwners().catch(() => ({ active: [], archived: [] }))
      ]);
      const ownersList = [...(ownersBundle.active || []), ...(ownersBundle.archived || [])];
      const baseResults = rawData.results || [];
      const missingRecent = await fetchMissingRecentHubSpotObjects(
        token, 'tasks', 'task', TASK_PROPERTIES, baseResults, sourcesMap
      );
      const mergedResults = missingRecent.length > 0 ? [...missingRecent, ...baseResults] : baseResults;

      const allQueueIds = [];
      for (const r of mergedResults) {
        const rawQ = r.properties?.hs_queue_membership_ids;
        if (rawQ) {
          String(rawQ).split(';').map(s => s.trim()).filter(Boolean).forEach(q => allQueueIds.push(q));
        }
      }

      const taskIds = mergedResults.map(r => r.id);
      const [queueMap, assocData] = await Promise.all([
        resolveQueueNames(allQueueIds, token),
        hydrateTaskAssociations(taskIds, token)
      ]);

      const tasks = mergedResults
        .map(r => formatTaskRecord(r, sourcesMap, queueMap, assocData, recurrenceMap, ownersList))
        .sort((a, b) => new Date(b.dueDate || b.createdate || 0) - new Date(a.dueDate || a.createdate || 0));

      const queues = Object.entries(queueMap)
        .map(([value, label]) => ({ value, label }))
        .sort((a, b) => a.label.localeCompare(b.label));

      const canViewAll = canUserViewAllTasks(auth.user);
      const visibleTasks = canViewAll
        ? tasks
        : tasks.filter(t => isTeamMemberTaskAccessible(auth.user, t));

      const responseTotal = canViewAll
        ? (rawData.total !== undefined ? rawData.total : tasks.length)
        : visibleTasks.length;

      return res.status(200).json({
        tasks: visibleTasks,
        total: responseTotal,
        queues,
        templates
      });
    } catch (err) {
      console.error('🔥 [API/Tasks] GET error:', err);
      return res.status(500).json({ error: err.message || 'Failed to load HubSpot tasks.' });
    }
  }

  if (req.method === 'POST') {
    try {
      const auth = await authenticateRequest(req);
      if (!auth.authenticated) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      if (req.body?.action === 'saveTemplates') {
        if (!can(auth.user, 'settings') && auth.user?.role !== 'super_admin') {
          return res.status(403).json({ error: 'Only Admins can update shared task templates.' });
        }
        const saved = await saveTaskTemplates(req.body.templates);
        return res.status(200).json({ success: true, templates: saved });
      }

      if (!can(auth.user, 'create', 'tasks')) {
        return res.status(403).json({ error: 'Permission denied. Your permissions do not allow creating tasks.' });
      }

      const {
        subject,
        body,
        status = 'NOT_STARTED',
        taskType = 'TODO',
        priority = 'NONE',
        dueDate,
        hubspot_owner_id,
        queueIds = [],
        reminderType = 'NONE',
        reminderCustomAt = '',
        repeatEnabled = false,
        repeatCount = 1,
        repeatUnit = 'WEEKS',
        contactIds = [],
        companyIds = [],
        dealIds = []
      } = req.body || {};

      if (!subject || !String(subject).trim()) {
        return res.status(400).json({ error: 'Task title is required.' });
      }

      const token = getHubSpotToken();
      if (!token) {
        return res.status(500).json({ error: MISSING_TOKEN_ERROR });
      }

      const accessCheck = await verifyTeamMemberTaskAccess(auth.user, [taskId], token);
      if (!accessCheck.allowed) {
        return res.status(accessCheck.status).json({ error: accessCheck.error });
      }

      const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
      const properties = {
        hs_task_subject: String(subject).trim(),
        hs_task_status: String(status || 'NOT_STARTED').toUpperCase(),
        hs_task_type: String(taskType || 'TODO').toUpperCase(),
        hs_task_priority: String(priority || 'NONE').toUpperCase(),
        hs_timestamp: normalizeTimestampIso(dueDate) || new Date().toISOString()
      };

      if (body && String(body).trim()) {
        properties.hs_task_body = String(body).trim();
      }

      const requestedOwner = String(hubspot_owner_id || '').trim();
      if (requestedOwner && requestedOwner !== '__NONE__') {
        const validOwner = await resolveValidHubSpotOwnerId(requestedOwner, auth.user?.email);
        if (validOwner) properties.hubspot_owner_id = String(validOwner);
      } else if (!requestedOwner) {
        const validOwner = await resolveValidHubSpotOwnerId(null, auth.user?.email, true);
        if (validOwner) properties.hubspot_owner_id = String(validOwner);
      }

      const normalizedQueues = Array.isArray(queueIds)
        ? queueIds.map(String).filter(Boolean).join(';')
        : String(queueIds || '').trim();
      if (normalizedQueues) {
        properties.hs_queue_membership_ids = normalizedQueues;
      }

      const reminderProps = computeHubSpotReminderProps({
        reminderType,
        reminderCustomAt,
        dueIso: properties.hs_timestamp
      });
      if (reminderProps && reminderType && reminderType !== 'NONE') {
        Object.assign(properties, reminderProps);
      }

      const createRes = await fetch('https://api.hubapi.com/crm/v3/objects/tasks', {
        method: 'POST',
        headers,
        body: JSON.stringify({ properties })
      });
      const data = await createRes.json().catch(() => ({}));

      if (!createRes.ok) {
        await logSyncError({
          type: 'task',
          operation: 'create',
          entityInfo: { subject: properties.hs_task_subject },
          statusCode: createRes.status,
          errorMessage: data.message || 'Failed to create task in HubSpot',
          user: auth.user
        });
        await logSyncActivity({
          status: 'failure',
          type: 'task',
          operation: 'create',
          entityInfo: { subject: properties.hs_task_subject },
          user: auth.user,
          message: data.message || 'Failed to create task in HubSpot'
        });
        return res.status(createRes.status).json(data);
      }

      const taskId = String(data.id);
      const userName = auth.user?.name || 'Admin User';
      const userEmail = auth.user?.email || 'admin@system';

      const assocTasks = [];
      for (const cid of [...new Set((contactIds || []).map(String).filter(Boolean))]) {
        assocTasks.push(
          fetch(`https://api.hubapi.com/crm/v4/objects/tasks/${taskId}/associations/default/contacts/${cid}`, {
            method: 'PUT',
            headers
          })
        );
      }
      for (const coid of [...new Set((companyIds || []).map(String).filter(Boolean))]) {
        assocTasks.push(
          fetch(`https://api.hubapi.com/crm/v4/objects/tasks/${taskId}/associations/default/companies/${coid}`, {
            method: 'PUT',
            headers
          })
        );
      }
      for (const did of [...new Set((dealIds || []).map(String).filter(Boolean))]) {
        assocTasks.push(
          fetch(`https://api.hubapi.com/crm/v4/objects/tasks/${taskId}/associations/default/deals/${did}`, {
            method: 'PUT',
            headers
          })
        );
      }

      await Promise.allSettled([
        ...assocTasks,
        saveTaskRecurrence(taskId, { repeatEnabled, repeatCount, repeatUnit }),
        recordLeadSource(taskId, 'task', 'Admin Dashboard', userName, auth.user?.userId, userEmail),
        logSyncActivity({
          status: 'success',
          type: 'task',
          operation: 'create',
          entityInfo: { id: taskId, subject: properties.hs_task_subject },
          user: auth.user,
          message: `[${userName}] Task created: "${properties.hs_task_subject}" [ID #${taskId}]`
        })
      ]);

      const [queueMap, assocData, ownersList] = await Promise.all([
        resolveQueueNames(normalizedQueues ? normalizedQueues.split(';') : [], token),
        hydrateTaskAssociations([taskId], token),
        getHubSpotOwners().catch(() => [])
      ]);
      const formattedTask = formatTaskRecord(
        data,
        { [taskId]: { source: 'Admin Dashboard', created_by: userName, created_by_user_id: auth.user?.userId || null } },
        queueMap,
        assocData,
        repeatEnabled ? { [taskId]: { repeatEnabled: true, repeatCount: Number(repeatCount || 1), repeatUnit } } : {},
        ownersList
      );

      invalidateTasksCache();
      return res.status(200).json({ success: true, task: data, formattedTask });
    } catch (err) {
      console.error('🔥 [API/Tasks] POST error:', err);
      return res.status(500).json({ error: err.message || 'Failed to create task.' });
    }
  }

  if (req.method === 'PUT' || req.method === 'PATCH') {
    try {
      const auth = await authenticateRequest(req);
      if (!auth.authenticated) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      if (!can(auth.user, 'edit', 'tasks')) {
        return res.status(403).json({ error: 'Permission denied. Your permissions do not allow editing tasks.' });
      }

      const {
        id,
        bulkIds,
        subject,
        body,
        status,
        taskType,
        priority,
        dueDate,
        hubspot_owner_id,
        queueIds,
        reminderType,
        reminderCustomAt,
        repeatEnabled,
        repeatCount,
        repeatUnit,
        contactIds,
        companyIds,
        dealIds
      } = req.body || {};

      // Handle Bulk Batch Update across multiple tasks
      if (Array.isArray(bulkIds) && bulkIds.length > 0) {
        const cleanBulkIds = [...new Set(bulkIds.map(String).filter(Boolean))];
        const token = getHubSpotToken();
        if (!token) {
          return res.status(500).json({ error: MISSING_TOKEN_ERROR });
        }
        const accessCheck = await verifyTeamMemberTaskAccess(auth.user, cleanBulkIds, token);
        if (!accessCheck.allowed) {
          return res.status(accessCheck.status).json({ error: accessCheck.error });
        }
        const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
        const batchProps = {};
        const changeLabels = [];

        if (status !== undefined) {
          const nextStatus = String(status || 'NOT_STARTED').toUpperCase();
          batchProps.hs_task_status = nextStatus;
          changeLabels.push(`Stage → ${nextStatus}`);
        }
        if (dueDate !== undefined) {
          batchProps.hs_timestamp = dueDate ? normalizeTimestampIso(dueDate) : '';
          changeLabels.push('Due Date');
        }
        if (hubspot_owner_id !== undefined) {
          const ownerStr = String(hubspot_owner_id || '').trim();
          if (ownerStr && ownerStr !== '__NONE__') {
            const validOwner = await resolveValidHubSpotOwnerId(ownerStr, auth.user?.email);
            batchProps.hubspot_owner_id = validOwner || '';
          } else {
            batchProps.hubspot_owner_id = '';
          }
          changeLabels.push('Assigned Owner');
        }
        if (queueIds !== undefined) {
          batchProps.hs_queue_membership_ids = Array.isArray(queueIds)
            ? queueIds.map(String).filter(Boolean).join(';')
            : String(queueIds || '').trim();
          changeLabels.push('Queue');
        }

        if (Object.keys(batchProps).length === 0) {
          return res.status(400).json({ error: 'No bulk update properties provided.' });
        }

        const chunks = chunkArray(cleanBulkIds, 100);
        for (const chunk of chunks) {
          const batchRes = await fetch('https://api.hubapi.com/crm/v3/objects/tasks/batch/update', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: chunk.map(tid => ({ id: tid, properties: batchProps }))
            })
          });
          if (!batchRes.ok) {
            const errData = await batchRes.json().catch(() => ({}));
            return res.status(batchRes.status).json({ error: errData.message || 'Batch task update failed' });
          }
        }

        await logSyncActivity({
          status: 'success',
          type: 'task',
          operation: 'update',
          entityInfo: { id: cleanBulkIds[0], taskId: cleanBulkIds[0], subject: `${cleanBulkIds.length} tasks` },
          user: auth.user,
          message: `[${auth.user?.name || 'User'}] Bulk updated ${cleanBulkIds.length} task(s) (${changeLabels.join(', ')})`
        });

        invalidateTasksCache();
        return res.status(200).json({ success: true, updatedCount: cleanBulkIds.length });
      }

      const taskId = id || req.query?.id;
      if (!taskId) {
        return res.status(400).json({ error: 'Task ID is required.' });
      }

      const token = getHubSpotToken();
      if (!token) {
        return res.status(500).json({ error: MISSING_TOKEN_ERROR });
      }

      const accessCheck = await verifyTeamMemberTaskAccess(auth.user, [taskId], token);
      if (!accessCheck.allowed) {
        return res.status(accessCheck.status).json({ error: accessCheck.error });
      }

      const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
      let oldRecord = {};
      try {
        const oldRes = await fetch(
          `https://api.hubapi.com/crm/v3/objects/tasks/${taskId}?properties=${encodeURIComponent(TASK_PROPERTIES.join(','))}`,
          { headers }
        );
        if (oldRes.ok) {
          const oldData = await oldRes.json();
          oldRecord = oldData.properties || {};
        }
      } catch {
        // Non-blocking fallback
      }

      const properties = {};
      if (subject !== undefined) properties.hs_task_subject = String(subject).trim();
      if (body !== undefined) properties.hs_task_body = String(body || '');
      if (status !== undefined) {
        properties.hs_task_status = String(status || 'NOT_STARTED').toUpperCase();
      }
      if (taskType !== undefined) properties.hs_task_type = String(taskType || 'TODO').toUpperCase();
      if (priority !== undefined) properties.hs_task_priority = String(priority || 'NONE').toUpperCase();
      if (dueDate !== undefined) {
        properties.hs_timestamp = dueDate ? normalizeTimestampIso(dueDate) : '';
      }
      if (hubspot_owner_id !== undefined) {
        const ownerStr = String(hubspot_owner_id || '').trim();
        if (ownerStr && ownerStr !== '__NONE__') {
          const validOwner = await resolveValidHubSpotOwnerId(ownerStr, auth.user?.email);
          properties.hubspot_owner_id = validOwner || '';
        } else {
          properties.hubspot_owner_id = '';
        }
      }
      if (queueIds !== undefined) {
        properties.hs_queue_membership_ids = Array.isArray(queueIds)
          ? queueIds.map(String).filter(Boolean).join(';')
          : String(queueIds || '').trim();
      }
      if (reminderType !== undefined) {
        const effectiveDue = properties.hs_timestamp || oldRecord.hs_timestamp;
        const rProps = computeHubSpotReminderProps({
          reminderType,
          reminderCustomAt,
          dueIso: effectiveDue
        });
        if (rProps) {
          Object.assign(properties, rProps);
        }
      }

      const diffParts = [];
      if (properties.hs_task_subject !== undefined && properties.hs_task_subject !== (oldRecord.hs_task_subject || '')) {
        diffParts.push(`Title ("${oldRecord.hs_task_subject || '—'}" → "${properties.hs_task_subject}")`);
      }
      if (properties.hs_task_status !== undefined && properties.hs_task_status !== (oldRecord.hs_task_status || '')) {
        diffParts.push(`Stage ("${oldRecord.hs_task_status || '—'}" → "${properties.hs_task_status}")`);
      }
      if (properties.hs_task_type !== undefined && properties.hs_task_type !== (oldRecord.hs_task_type || '')) {
        diffParts.push(`Type ("${oldRecord.hs_task_type || '—'}" → "${properties.hs_task_type}")`);
      }
      if (properties.hs_task_priority !== undefined && properties.hs_task_priority !== (oldRecord.hs_task_priority || '')) {
        diffParts.push(`Priority ("${oldRecord.hs_task_priority || '—'}" → "${properties.hs_task_priority}")`);
      }
      if (properties.hs_timestamp !== undefined) {
        const oldIso = normalizeTimestampIso(oldRecord.hs_timestamp);
        const newIso = properties.hs_timestamp;
        if (oldIso !== newIso) {
          const fmtShort = iso => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '—');
          if (fmtShort(oldIso) !== fmtShort(newIso)) {
            diffParts.push(`Due Date ("${fmtShort(oldIso)}" → "${fmtShort(newIso)}")`);
          }
        }
      }
      if (properties.hubspot_owner_id !== undefined && String(properties.hubspot_owner_id) !== String(oldRecord.hubspot_owner_id || '')) {
        const portalOwners = await getHubSpotOwners().catch(() => []);
        const fmtOwner = (oid) => {
          if (!oid) return 'Unassigned';
          const f = portalOwners.find(o => String(o.id) === String(oid));
          return f ? (`${f.firstName || ''} ${f.lastName || ''}`.trim() || f.email || String(oid)) : String(oid);
        };
        diffParts.push(`Assigned To ("${fmtOwner(oldRecord.hubspot_owner_id)}" → "${fmtOwner(properties.hubspot_owner_id)}")`);
      }

      const patchRes = await fetch(`https://api.hubapi.com/crm/v3/objects/tasks/${taskId}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ properties })
      });
      const data = await patchRes.json().catch(() => ({}));

      if (!patchRes.ok) {
        await logSyncError({
          type: 'task',
          operation: 'update',
          entityInfo: { id: taskId, subject: properties.hs_task_subject || oldRecord.hs_task_subject },
          statusCode: patchRes.status,
          errorMessage: data.message || 'Failed to update task in HubSpot',
          user: auth.user
        });
        return res.status(patchRes.status).json(data);
      }

      await Promise.all([
        contactIds !== undefined
          ? syncObjectAssociations({ taskId, toObjectType: 'contacts', targetIds: contactIds, token })
          : Promise.resolve(),
        companyIds !== undefined
          ? syncObjectAssociations({ taskId, toObjectType: 'companies', targetIds: companyIds, token })
          : Promise.resolve(),
        dealIds !== undefined
          ? syncObjectAssociations({ taskId, toObjectType: 'deals', targetIds: dealIds, token })
          : Promise.resolve()
      ]);

      const taskTitle = properties.hs_task_subject || oldRecord.hs_task_subject || `Task #${taskId}`;
      const diffMsg = diffParts.length > 0
        ? `[${auth.user?.name || 'User'}] Task "${taskTitle}" updated: ${diffParts.join(', ')} [ID #${taskId}]`
        : `[${auth.user?.name || 'User'}] Task "${taskTitle}" updated [ID #${taskId}]`;

      await logSyncActivity({
        status: 'success',
        type: 'task',
        operation: 'update',
        entityInfo: { id: taskId, taskId, subject: taskTitle },
        user: auth.user,
        message: diffMsg
      });

      if (repeatEnabled !== undefined) {
        await saveTaskRecurrence(taskId, { repeatEnabled, repeatCount, repeatUnit });
      }

      // If transitioning to COMPLETED and recurrence is active, automatically schedule next occurrence in HubSpot
      let nextRecurringTask = null;
      const wasCompleted = (oldRecord.hs_task_status || '').toUpperCase() === 'COMPLETED';
      const isNowCompleted = (properties.hs_task_status || '').toUpperCase() === 'COMPLETED';
      if (!wasCompleted && isNowCompleted) {
        const recMap = await getTaskRecurrenceMap();
        const rule = recMap[String(taskId)];
        if (rule?.repeatEnabled) {
          try {
            const nextDue = computeNextDueIso(oldRecord.hs_timestamp || properties.hs_timestamp, rule.repeatCount, rule.repeatUnit);
            const nextProps = {
              hs_task_subject: properties.hs_task_subject || oldRecord.hs_task_subject || 'Recurring Task',
              hs_task_status: 'NOT_STARTED',
              hs_task_type: properties.hs_task_type || oldRecord.hs_task_type || 'TODO',
              hs_task_priority: properties.hs_task_priority || oldRecord.hs_task_priority || 'NONE',
              hs_timestamp: nextDue,
              ...(oldRecord.hs_task_body ? { hs_task_body: oldRecord.hs_task_body } : {}),
              ...(oldRecord.hubspot_owner_id ? { hubspot_owner_id: oldRecord.hubspot_owner_id } : {}),
              ...(oldRecord.hs_queue_membership_ids ? { hs_queue_membership_ids: oldRecord.hs_queue_membership_ids } : {})
            };
            const curReminder = parseReminderState(oldRecord);
            if (curReminder.reminderType && curReminder.reminderType !== 'NONE') {
              const nextRemProps = computeHubSpotReminderProps({
                reminderType: curReminder.reminderType,
                dueIso: nextDue
              });
              if (nextRemProps) Object.assign(nextProps, nextRemProps);
            }
            const nextRes = await fetch('https://api.hubapi.com/crm/v3/objects/tasks', {
              method: 'POST',
              headers,
              body: JSON.stringify({ properties: nextProps })
            });
            if (nextRes.ok) {
              const nextData = await nextRes.json();
              const nextId = String(nextData.id);
              const existingAssoc = await hydrateTaskAssociations([taskId], token);
              await Promise.allSettled([
                saveTaskRecurrence(nextId, rule),
                syncObjectAssociations({ taskId: nextId, toObjectType: 'contacts', targetIds: existingAssoc.contactAssocMap[String(taskId)] || [], token }),
                syncObjectAssociations({ taskId: nextId, toObjectType: 'companies', targetIds: existingAssoc.companyAssocMap[String(taskId)] || [], token }),
                syncObjectAssociations({ taskId: nextId, toObjectType: 'deals', targetIds: existingAssoc.dealAssocMap[String(taskId)] || [], token })
              ]);
              nextRecurringTask = nextData;
            }
          } catch (recErr) {
            console.warn('⚠️ [API/Tasks] Recurring task spawn failed:', recErr.message);
          }
        }
      }

      const [sourcesMap, queueMap, assocData, latestRecMap, ownersList] = await Promise.all([
        getLeadSourcesMap(),
        resolveQueueNames(
          String(data.properties?.hs_queue_membership_ids || oldRecord.hs_queue_membership_ids || '')
            .split(';').map(s => s.trim()).filter(Boolean),
          token
        ),
        hydrateTaskAssociations([taskId], token),
        getTaskRecurrenceMap(),
        getHubSpotOwners().catch(() => [])
      ]);
      const formattedTask = formatTaskRecord(data, sourcesMap, queueMap, assocData, latestRecMap, ownersList);
      let formattedNextTask = null;
      if (nextRecurringTask) {
        const nextAssoc = await hydrateTaskAssociations([nextRecurringTask.id], token);
        formattedNextTask = formatTaskRecord(nextRecurringTask, sourcesMap, queueMap, nextAssoc, latestRecMap, ownersList);
      }

      invalidateTasksCache();
      return res.status(200).json({ success: true, task: data, formattedTask, nextRecurringTask: formattedNextTask });
    } catch (err) {
      console.error('🔥 [API/Tasks] PUT error:', err);
      return res.status(500).json({ error: err.message || 'Failed to update task.' });
    }
  }

  if (req.method === 'DELETE') {
    try {
      const auth = await authenticateRequest(req);
      if (!auth.authenticated) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
      if (!can(auth.user, 'delete', 'tasks')) {
        return res.status(403).json({ error: 'Permission denied. Your permissions do not allow deleting tasks.' });
      }

      const bulkIds = Array.isArray(req.body?.bulkIds) ? req.body.bulkIds.map(String).filter(Boolean) : null;
      if (bulkIds && bulkIds.length > 0) {
        const token = getHubSpotToken();
        if (!token) {
          return res.status(500).json({ error: MISSING_TOKEN_ERROR });
        }
        const accessCheck = await verifyTeamMemberTaskAccess(auth.user, bulkIds, token);
        if (!accessCheck.allowed) {
          return res.status(accessCheck.status).json({ error: accessCheck.error });
        }
        const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
        const chunks = chunkArray(bulkIds, 100);
        for (const chunk of chunks) {
          const batchRes = await fetch('https://api.hubapi.com/crm/v3/objects/tasks/batch/archive', {
            method: 'POST',
            headers,
            body: JSON.stringify({ inputs: chunk.map(tid => ({ id: tid })) })
          });
          if (!batchRes.ok && batchRes.status !== 204) {
            const errData = await batchRes.json().catch(() => ({}));
            return res.status(batchRes.status).json({ error: errData.message || 'Batch task delete failed' });
          }
        }
        await Promise.allSettled([
          ...bulkIds.map(tid => removeLeadSource(tid)),
          ...bulkIds.map(tid => saveTaskRecurrence(tid, { repeatEnabled: false })),
          logSyncActivity({
            status: 'success',
            type: 'task',
            operation: 'delete',
            entityInfo: { id: bulkIds[0], taskId: bulkIds[0], subject: `${bulkIds.length} tasks` },
            user: auth.user,
            message: `[${auth.user?.name || 'User'}] Bulk deleted ${bulkIds.length} task(s)`
          })
        ]);
        invalidateTasksCache();
        return res.status(200).json({ success: true, deletedCount: bulkIds.length });
      }

      const taskId = req.query?.id || req.body?.id;
      if (!taskId) {
        return res.status(400).json({ error: 'Task ID is required.' });
      }

      const token = getHubSpotToken();
      if (!token) {
        return res.status(500).json({ error: MISSING_TOKEN_ERROR });
      }

      const accessCheck = await verifyTeamMemberTaskAccess(auth.user, [taskId], token);
      if (!accessCheck.allowed) {
        return res.status(accessCheck.status).json({ error: accessCheck.error });
      }

      const headers = { Authorization: `Bearer ${token}` };
      let oldTitle = `Task #${taskId}`;
      try {
        const pre = await fetch(`https://api.hubapi.com/crm/v3/objects/tasks/${taskId}?properties=hs_task_subject`, { headers });
        if (pre.ok) {
          const pd = await pre.json();
          if (pd.properties?.hs_task_subject) oldTitle = pd.properties.hs_task_subject;
        }
      } catch {
        // Non-blocking
      }

      const delRes = await fetch(`https://api.hubapi.com/crm/v3/objects/tasks/${taskId}`, {
        method: 'DELETE',
        headers
      });
      if (!delRes.ok && delRes.status !== 204 && delRes.status !== 404) {
        const errData = await delRes.json().catch(() => ({}));
        return res.status(delRes.status).json(errData);
      }

      await Promise.allSettled([
        removeLeadSource(taskId),
        saveTaskRecurrence(taskId, { repeatEnabled: false }),
        logSyncActivity({
          status: 'success',
          type: 'task',
          operation: 'delete',
          entityInfo: { id: String(taskId), subject: oldTitle },
          user: auth.user,
          message: `[${auth.user?.name || 'User'}] Task deleted: "${oldTitle}" [ID #${taskId}]`
        })
      ]);

      invalidateTasksCache();
      return res.status(200).json({ success: true, id: String(taskId) });
    } catch (err) {
      console.error('🔥 [API/Tasks] DELETE error:', err);
      return res.status(500).json({ error: err.message || 'Failed to delete task.' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
