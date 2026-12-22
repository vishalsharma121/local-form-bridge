import { neon } from '@neondatabase/serverless';
import { getHubSpotToken } from './hubspot.js';
import { getHubSpotOwners } from './hubspotOwners.js';
import { recordLeadSource, removeLeadSource } from './leadSourceTracker.js';
import { resolveStageName, resolvePipelineName } from './stageResolver.js';
import { getActivityClearedAt } from './activityLogger.js';
import { HUBSPOT_HANDLER_PROPERTY, parseHandlerUserId } from './hubspotDealHandlers.js';
import { listUsers } from './userAuth.js';

function getSql() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;
  return neon(connectionString);
}

let lastReconcileTime = 0;
let activeReconcilePromise = null;
const RECONCILE_THROTTLE_MS = 45000; // 45-second throttle for automatic background polling

const toDateKey = (val) => {
  if (!val) return '';
  const d = new Date(val);
  return isNaN(d.getTime()) ? String(val).trim() : d.toISOString().slice(0, 10);
};

const formatDisplayDateUtc = (val) => {
  if (!val) return '—';
  const d = new Date(val);
  if (isNaN(d.getTime())) return String(val);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

const formatReadableLabel = (val) => {
  if (!val) return '—';
  const map = { newbusiness: 'New Business', existingbusiness: 'Existing Business' };
  const lower = String(val).trim().toLowerCase();
  if (map[lower]) return map[lower];
  return String(val)
    .trim()
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
};

/**
 * Checks whether an activity for this exact CRM record already exists in `sync_activity`
 * (matching either `message` or structured `entity_info` IDs) within the dedupe window.
 */
async function hasExistingActivity(sql, { target, action, dedupeKey, recordEmail, dedupeWindowStart = null }) {
  const rows = dedupeWindowStart
    ? await sql`
        SELECT id FROM sync_activity
        WHERE target = ${target}
          AND action = ${action}
          AND (
            message LIKE ${'%' + dedupeKey + '%'}
            OR entity_info->>'dealId' = ${dedupeKey}
            OR entity_info->>'companyId' = ${dedupeKey}
            OR entity_info->>'contactId' = ${dedupeKey}
            OR entity_info->>'taskId' = ${dedupeKey}
            OR entity_info->>'id' = ${dedupeKey}
            OR (${target} = 'contact' AND record_email = ${recordEmail} AND ${recordEmail} LIKE '%@%' AND ${action} <> 'delete')
          )
          AND timestamp >= ${dedupeWindowStart}
        LIMIT 1
      `
    : await sql`
        SELECT id FROM sync_activity
        WHERE target = ${target}
          AND action = ${action}
          AND (
            message LIKE ${'%' + dedupeKey + '%'}
            OR entity_info->>'dealId' = ${dedupeKey}
            OR entity_info->>'companyId' = ${dedupeKey}
            OR entity_info->>'contactId' = ${dedupeKey}
            OR entity_info->>'taskId' = ${dedupeKey}
            OR entity_info->>'id' = ${dedupeKey}
            OR (${target} = 'contact' AND record_email = ${recordEmail} AND ${recordEmail} LIKE '%@%' AND ${action} <> 'delete')
          )
        LIMIT 1
      `;
  return Boolean(rows && rows.length > 0);
}

/**
 * Fetches HubSpot `propertiesWithHistory` for a single updated record and extracts
 * clean Old → New field diffs matching the latest modification timestamp.
 */
async function fetchHubSpotHistoryDiffs({
  objectType,
  recordId,
  headers,
  fieldSpecs,
  createdAt,
  modifiedAt,
  ownersMap
}) {
  const propNames = fieldSpecs.map(f => f.prop).join(',');
  try {
    const res = await fetch(
      `https://api.hubapi.com/crm/v3/objects/${objectType}/${recordId}?propertiesWithHistory=${encodeURIComponent(propNames)}`,
      { headers }
    );
    if (!res.ok) return { diffParts: [], updatedByOwner: null };

    const data = await res.json();
    const history = data.propertiesWithHistory || {};
    const modifiedMs = modifiedAt.getTime();
    const createdMs = createdAt.getTime();

    // Find newest version timestamp across all tracked fields near modifiedAt
    let targetBatchMs = modifiedMs;
    let bestDelta = Infinity;
    for (const spec of fieldSpecs) {
      const latest = Array.isArray(history[spec.prop]) ? history[spec.prop][0] : null;
      if (!latest?.timestamp) continue;
      const ts = new Date(latest.timestamp).getTime();
      if (isNaN(ts)) continue;
      // Skip initial creation values
      if (Math.abs(ts - createdMs) <= 5000 && Math.abs(modifiedMs - createdMs) > 15000) continue;
      const delta = Math.abs(modifiedMs - ts);
      if (delta <= 30000 && delta < bestDelta) {
        bestDelta = delta;
        targetBatchMs = ts;
      }
    }

    const diffParts = [];
    let updatedByOwner = null;

    for (const spec of fieldSpecs) {
      const versions = Array.isArray(history[spec.prop]) ? history[spec.prop] : [];
      const latest = versions[0];
      if (!latest?.timestamp) continue;

      const latestMs = new Date(latest.timestamp).getTime();
      if (isNaN(latestMs)) continue;
      if (Math.abs(latestMs - createdMs) <= 5000 && Math.abs(modifiedMs - createdMs) > 15000) continue;
      if (Math.abs(latestMs - targetBatchMs) > 15000) continue;

      if (!updatedByOwner && latest.updatedByUserId && ownersMap[String(latest.updatedByUserId)]) {
        updatedByOwner = ownersMap[String(latest.updatedByUserId)];
      }

      const prev = versions[1];
      const rawNew = latest.value ?? '';
      const rawOld = prev?.value ?? '';

      if (spec.isDate && toDateKey(rawOld) === toDateKey(rawNew)) continue;

      const oldDisplay = spec.format ? spec.format(rawOld) : (rawOld ? String(rawOld) : '—');
      const newDisplay = spec.format ? spec.format(rawNew) : (rawNew ? String(rawNew) : '—');
      if (oldDisplay === newDisplay) continue;

      diffParts.push(`${spec.label} ("${oldDisplay}" → "${newDisplay}")`);
    }

    return { diffParts, updatedByOwner };
  } catch {
    return { diffParts: [], updatedByOwner: null };
  }
}

/**
 * Atomically inserts a reconciled HubSpot activity only if:
 * 1) The event happened strictly after the latest Clear History watermark, and
 * 2) No matching activity row already exists (matching message OR entity_info IDs).
 */
async function insertReconciledActivity(sql, {
  recordEmail,
  target,
  action,
  message,
  userName,
  userEmail,
  eventDate,
  dedupeKey,
  dedupeWindowStart = null,
  entityInfo = null
}) {
  const entityJson = entityInfo ? JSON.stringify(entityInfo) : null;
  const rows = dedupeWindowStart
    ? await sql`
        INSERT INTO sync_activity (
          record_email, target, action, status, message, user_name, user_email, timestamp, entity_info
        )
        SELECT
          ${recordEmail}, ${target}, ${action}, 'success', ${message}, ${userName}, ${userEmail}, ${eventDate}, ${entityJson}::jsonb
        WHERE NOT EXISTS (
          SELECT 1 FROM app_settings
          WHERE key = 'activity_cleared_at'
            AND NULLIF(value, '')::timestamptz >= ${eventDate}
        )
        AND NOT EXISTS (
          SELECT 1 FROM sync_activity
          WHERE target = ${target}
            AND action = ${action}
            AND (
              message LIKE ${'%' + dedupeKey + '%'}
              OR entity_info->>'dealId' = ${dedupeKey}
              OR entity_info->>'companyId' = ${dedupeKey}
              OR entity_info->>'contactId' = ${dedupeKey}
              OR entity_info->>'taskId' = ${dedupeKey}
              OR entity_info->>'id' = ${dedupeKey}
              OR (${target} = 'contact' AND record_email = ${recordEmail} AND ${recordEmail} LIKE '%@%' AND ${action} <> 'delete')
            )
            AND timestamp >= ${dedupeWindowStart}
        )
        RETURNING id
      `
    : await sql`
        INSERT INTO sync_activity (
          record_email, target, action, status, message, user_name, user_email, timestamp, entity_info
        )
        SELECT
          ${recordEmail}, ${target}, ${action}, 'success', ${message}, ${userName}, ${userEmail}, ${eventDate}, ${entityJson}::jsonb
        WHERE NOT EXISTS (
          SELECT 1 FROM app_settings
          WHERE key = 'activity_cleared_at'
            AND NULLIF(value, '')::timestamptz >= ${eventDate}
        )
        AND NOT EXISTS (
          SELECT 1 FROM sync_activity
          WHERE target = ${target}
            AND action = ${action}
            AND (
              message LIKE ${'%' + dedupeKey + '%'}
              OR entity_info->>'dealId' = ${dedupeKey}
              OR entity_info->>'companyId' = ${dedupeKey}
              OR entity_info->>'contactId' = ${dedupeKey}
              OR entity_info->>'taskId' = ${dedupeKey}
              OR entity_info->>'id' = ${dedupeKey}
              OR (${target} = 'contact' AND record_email = ${recordEmail} AND ${recordEmail} LIKE '%@%' AND ${action} <> 'delete')
            )
        )
        RETURNING id
      `;

  return Boolean(rows && rows.length > 0);
}

/**
 * Reconciles deleted/archived HubSpot records (`?archived=true`) across contacts,
 * companies, and deals using `archivedAt` timestamps and Clear History watermark.
 */
async function reconcileArchivedObjects(sql, headers, configs, deletionCutoffMs, isActivityLoggedFn) {
  let deletedCount = 0;

  await Promise.all(configs.map(async (cfg) => {
    let after = null;
    for (let page = 0; page < 3; page++) {
      const url = `https://api.hubapi.com/crm/v3/objects/${cfg.hubspotType}?archived=true&limit=100&properties=${encodeURIComponent(cfg.properties)}${after ? `&after=${encodeURIComponent(after)}` : ''}`;
      const res = await fetch(url, { headers }).catch(() => null);
      if (!res || !res.ok) break;

      const data = await res.json().catch(() => ({}));
      const list = Array.isArray(data.results) ? data.results : [];
      if (list.length === 0) break;

      for (const item of list) {
        const id = String(item.id || '');
        if (!id) continue;

        const archivedAt = item.archivedAt
          ? new Date(item.archivedAt)
          : (item.updatedAt ? new Date(item.updatedAt) : null);
        if (!archivedAt || isNaN(archivedAt.getTime())) continue;
        if (archivedAt.getTime() <= deletionCutoffMs) continue;

        const parsed = cfg.extractRecordInfo(item);
        if (isActivityLoggedFn) {
          const alreadyDeleted = await isActivityLoggedFn({
            target: cfg.target,
            action: 'delete',
            dedupeKey: id,
            recordEmail: parsed.recordEmail,
            dedupeWindowStart: null
          });
          if (alreadyDeleted) continue;
        }

        const inserted = await insertReconciledActivity(sql, {
          recordEmail: parsed.recordEmail,
          target: cfg.target,
          action: 'delete',
          message: parsed.message,
          userName: 'HubSpot CRM',
          userEmail: 'crm@hubspot.com',
          eventDate: archivedAt,
          dedupeKey: id,
          entityInfo: parsed.entityInfo
        });

        if (inserted) {
          deletedCount++;
          await removeLeadSource(id).catch(() => {});
          console.log(`🗑️ [Reconciler] ${cfg.target} deleted in HubSpot: ${parsed.label} [ID #${id}]`);
        }
      }

      after = data.paging?.next?.after || null;
      if (!after) break;
    }
  }));

  return deletedCount;
}

/**
 * Reconciles contacts, companies, and deals created or updated directly in HubSpot CRM
 * into the Local Form Bridge `sync_activity` feed so team members see all CRM activity in real time.
 */
export async function reconcileExternalHubSpotActivities(force = false) {
  if (activeReconcilePromise) {
    return activeReconcilePromise;
  }

  const now = Date.now();
  if (!force && (now - lastReconcileTime < RECONCILE_THROTTLE_MS)) {
    return { skipped: true, reason: 'throttled' };
  }
  lastReconcileTime = now;

  activeReconcilePromise = runReconcileExternalHubSpotActivities().finally(() => {
    activeReconcilePromise = null;
  });
  return activeReconcilePromise;
}

async function runReconcileExternalHubSpotActivities() {

  const sql = getSql();
  if (!sql) return { error: 'No database connection' };

  const token = getHubSpotToken();
  if (!token) return { error: 'No HubSpot token' };

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };

  try {
    const clearedAt = await getActivityClearedAt();
    const clearedAtMs = clearedAt ? clearedAt.getTime() : 0;

    // 1. Fetch owners, team members, recent DB rows (for zero-roundtrip dedupe), and all 4 HubSpot search feeds in parallel
    const recentCutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const [
      rawOwners,
      registeredUsers,
      recentActRows,
      trackedRows,
      contactsRes,
      compRes,
      dealsRes,
      tasksRes
    ] = await Promise.all([
      getHubSpotOwners().catch(() => []),
      listUsers().catch(() => []),
      sql`SELECT target, action, record_email, message, timestamp, entity_info FROM sync_activity WHERE timestamp >= ${recentCutoff}`.catch(() => null),
      sql`SELECT record_id FROM record_lead_sources`.catch(() => null),
      fetch('https://api.hubapi.com/crm/v3/objects/contacts/search', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sorts: [{ propertyName: 'lastmodifieddate', direction: 'DESCENDING' }],
          limit: 25,
          properties: [
            'firstname',
            'lastname',
            'email',
            'hubspot_owner_id',
            'old_contact_owner',
            'technology',
            'leadsource',
            'service_interested_in',
            'lifecyclestage',
            'wix_market_place_service',
            'hs_lead_status',
            'select_country',
            'createdate',
            'lastmodifieddate',
            'lead_source'
          ]
        })
      }).catch(() => null),
      fetch('https://api.hubapi.com/crm/v3/objects/companies/search', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sorts: [{ propertyName: 'hs_lastmodifieddate', direction: 'DESCENDING' }],
          limit: 20,
          properties: [
            'name',
            'domain',
            'industry',
            'type',
            'hubspot_owner_id',
            'createdate',
            'hs_lastmodifieddate',
            'lead_source'
          ]
        })
      }).catch(() => null),
      fetch('https://api.hubapi.com/crm/v3/objects/deals/search', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sorts: [{ propertyName: 'hs_lastmodifieddate', direction: 'DESCENDING' }],
          limit: 20,
          properties: [
            'dealname',
            'amount',
            'dealstage',
            'pipeline',
            'hubspot_owner_id',
            'createdate',
            'hs_lastmodifieddate',
            'lead_source'
          ]
        })
      }).catch(() => null),
      fetch('https://api.hubapi.com/crm/v3/objects/tasks/search', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sorts: [{ propertyName: 'hs_lastmodifieddate', direction: 'DESCENDING' }],
          limit: 20,
          properties: [
            'hs_task_subject',
            'hs_task_status',
            'hs_task_type',
            'hs_task_priority',
            'hs_timestamp',
            'hs_task_completion_date',
            'hubspot_owner_id',
            'hs_createdate',
            'hs_lastmodifieddate'
          ]
        })
      }).catch(() => null)
    ]);

    const trackedIdsSet = Array.isArray(trackedRows)
      ? new Set(trackedRows.map(r => String(r.record_id)))
      : null;

    const isRecordTracked = async (id) => {
      if (trackedIdsSet) return trackedIdsSet.has(String(id));
      const rows = await sql`SELECT record_id FROM record_lead_sources WHERE record_id = ${String(id)} LIMIT 1`;
      return Boolean(rows && rows.length > 0);
    };

    const isActivityAlreadyLogged = async ({ target, action, dedupeKey, recordEmail, dedupeWindowStart = null }) => {
      const canCheckMemory = Array.isArray(recentActRows) && (
        (dedupeWindowStart && dedupeWindowStart.getTime() >= recentCutoff.getTime()) ||
        (!dedupeWindowStart && clearedAtMs >= recentCutoff.getTime())
      );
      if (canCheckMemory) {
        const windowMs = dedupeWindowStart ? dedupeWindowStart.getTime() : 0;
        return recentActRows.some((r) => {
          if (r.target !== target || r.action !== action) return false;
          if (windowMs && new Date(r.timestamp).getTime() < windowMs) return false;
          const info = typeof r.entity_info === 'string'
            ? (() => { try { return JSON.parse(r.entity_info); } catch { return {}; } })()
            : (r.entity_info || {});
          const msgMatch = typeof r.message === 'string' && r.message.includes(dedupeKey);
          const idMatch =
            String(info.dealId || '') === dedupeKey ||
            String(info.companyId || '') === dedupeKey ||
            String(info.contactId || '') === dedupeKey ||
            String(info.taskId || '') === dedupeKey ||
            String(info.id || '') === dedupeKey;
          const contactEmailMatch =
            target === 'contact' &&
            r.record_email === recordEmail &&
            typeof recordEmail === 'string' &&
            recordEmail.includes('@') &&
            action !== 'delete';
          return msgMatch || idMatch || contactEmailMatch;
        });
      }
      return hasExistingActivity(sql, { target, action, dedupeKey, recordEmail, dedupeWindowStart });
    };
    const ownersMap = {};
    for (const o of rawOwners) {
      const ownerDetails = {
        name: `${o.firstName || ''} ${o.lastName || ''}`.trim() || o.email || `Owner #${o.id}`,
        email: o.email || o.primaryEmail || ''
      };
      if (o.id) ownersMap[String(o.id)] = ownerDetails;
      if (o.userId) ownersMap[String(o.userId)] = ownerDetails;
    }

    const formatOwner = (oid) => {
      if (!oid) return 'No owner';
      return ownersMap[String(oid)]?.name || String(oid);
    };

    const formatHandlers = (raw) => {
      const ids = String(raw || '').split(';').map(v => parseHandlerUserId(v)).filter(Boolean);
      if (ids.length === 0) return 'Unassigned';
      return ids.map(id => registeredUsers.find(u => Number(u.id) === Number(id))?.name || `User #${id}`).join(', ');
    };

    const formatSemiList = v => (v ? String(v).split(';').map(s => s.trim()).filter(Boolean).join(', ') : '—');

    const CONTACT_FIELD_SPECS = [
      { prop: 'firstname', label: 'First Name' },
      { prop: 'lastname', label: 'Last Name' },
      { prop: 'email', label: 'Email' },
      { prop: 'phone', label: 'Phone' },
      { prop: 'jobtitle', label: 'Job Title' },
      { prop: 'hubspot_owner_id', label: 'Contact Owner', format: formatOwner },
      { prop: 'old_contact_owner', label: 'Second Contact Owner', format: formatSemiList },
      { prop: 'technology', label: 'Technology', format: formatSemiList },
      { prop: 'leadsource', label: 'Leadsource' },
      { prop: 'service_interested_in', label: 'Service Interested In', format: formatSemiList },
      { prop: 'lifecyclestage', label: 'Lifecycle Stage', format: v => v ? (resolveStageName(v) || v) : '—' },
      { prop: 'wix_market_place_service', label: 'Wix Market Place Service' },
      { prop: 'hs_lead_status', label: 'Lead Status', format: formatReadableLabel },
      { prop: 'select_country', label: 'Select Country' }
    ];

    const COMPANY_FIELD_SPECS = [
      { prop: 'name', label: 'Company Name' },
      { prop: 'domain', label: 'Domain' },
      { prop: 'industry', label: 'Industry', format: formatReadableLabel },
      { prop: 'type', label: 'Company Type', format: formatReadableLabel },
      { prop: 'city', label: 'City' },
      { prop: 'state', label: 'State' },
      { prop: 'phone', label: 'Phone' },
      { prop: 'numberofemployees', label: 'Employees' },
      { prop: 'annualrevenue', label: 'Annual Revenue', format: v => v ? `$${Number(v).toLocaleString()}` : '—' },
      { prop: 'hubspot_owner_id', label: 'Company Owner', format: formatOwner }
    ];

    const DEAL_FIELD_SPECS = [
      { prop: 'dealname', label: 'Deal Name' },
      { prop: 'pipeline', label: 'Pipeline', format: v => v ? resolvePipelineName(v) : '—' },
      { prop: 'dealstage', label: 'Stage', format: v => v ? (resolveStageName(v) || v) : '—' },
      { prop: 'amount', label: 'Amount', format: v => `$${Number(v || 0).toLocaleString()}` },
      { prop: 'closedate', label: 'Close Date', isDate: true, format: formatDisplayDateUtc },
      { prop: 'hubspot_owner_id', label: 'Deal Owner', format: formatOwner },
      { prop: 'lead_source', label: 'Lead Source', format: v => v ? String(v).split(';').map(s => s.trim()).filter(Boolean).join(', ') : '—' },
      { prop: 'dealtype', label: 'Deal Type', format: formatReadableLabel },
      { prop: 'hs_priority', label: 'Priority', format: formatReadableLabel },
      { prop: 'service_line', label: 'Service Line' },
      { prop: 'platform_thread_url', label: 'Platform Thread URL' },
      { prop: 'engagement_type', label: 'Engagement Type' },
      { prop: 'lost_reason_category', label: 'Lost Reason Category' },
      { prop: 'closed_lost_reason', label: 'Closed Lost Reason' },
      { prop: 'delivery_date', label: 'Delivery Date', isDate: true, format: formatDisplayDateUtc },
      { prop: 'project_start_date', label: 'Project Start Date', isDate: true, format: formatDisplayDateUtc },
      { prop: 'last_client_reply_date', label: 'Last Client Reply Date', isDate: true, format: formatDisplayDateUtc },
      { prop: 'client_email_confirmed', label: 'Client Email Confirmed', format: v => v === 'true' ? 'Yes' : v === 'false' ? 'No' : '—' },
      { prop: HUBSPOT_HANDLER_PROPERTY, label: 'Deal Handled By', format: formatHandlers }
    ];

    const TASK_FIELD_SPECS = [
      { prop: 'hs_task_subject', label: 'Title' },
      { prop: 'hs_task_status', label: 'Stage', format: formatReadableLabel },
      { prop: 'hs_task_type', label: 'Task Type', format: formatReadableLabel },
      { prop: 'hs_task_priority', label: 'Priority', format: formatReadableLabel },
      { prop: 'hs_timestamp', label: 'Due Date', isDate: true, format: formatDisplayDateUtc },
      { prop: 'hubspot_owner_id', label: 'Assigned To', format: formatOwner },
      { prop: 'hs_task_completion_date', label: 'Completed Date', isDate: true, format: formatDisplayDateUtc }
    ];

    let newlyLoggedCount = 0;

    // 2. Process newest 25 contacts
    if (contactsRes && contactsRes.ok) {
      const contactsData = await contactsRes.json();
      const results = contactsData.results || [];

      for (const c of results) {
        const email = (c.properties?.email || '').trim();
        const cid = String(c.id);
        if (!email && !cid) continue;

        const createdAt = c.properties?.createdate ? new Date(c.properties.createdate) : new Date();
        const modifiedAt = c.properties?.lastmodifieddate ? new Date(c.properties.lastmodifieddate) : createdAt;
        const isUpdate = (modifiedAt.getTime() - createdAt.getTime()) > 15000; // Modified >15s after creation
        const eventMs = isUpdate ? modifiedAt.getTime() : createdAt.getTime();
        if (clearedAtMs && eventMs <= clearedAtMs) continue;

        const fn = c.properties?.firstname || '';
        const ln = (c.properties?.lastname === '-' ? '' : c.properties?.lastname) || '';
        const fullName = `${fn} ${ln}`.trim() || email || 'Contact';
        const ownerInfo = ownersMap[String(c.properties?.hubspot_owner_id)];
        const authorName = ownerInfo?.name || 'HubSpot CRM';
        const authorEmail = ownerInfo?.email || 'crm@hubspot.com';

        if (!isUpdate) {
          // Record CREATION
          if (!(await isRecordTracked(cid))) {
            const message = `[HubSpot CRM] Contact created: ${fullName} (${email || 'No email'}) [ID #${cid}]`;
            const inserted = await insertReconciledActivity(sql, {
              recordEmail: email || 'hubspot@crm',
              target: 'contact',
              action: 'create',
              message,
              userName: authorName,
              userEmail: authorEmail,
              eventDate: createdAt,
              dedupeKey: cid,
              entityInfo: { contactId: cid, name: fullName, email: email || undefined }
            });
            if (inserted) {
              await recordLeadSource(cid, 'contact', 'HubSpot CRM', authorName, null, authorEmail).catch(() => {});
              newlyLoggedCount++;
              console.log(`📡 [Reconciler] Contact created: ${fullName} [ID #${cid}]`);
            }
          }
        } else {
          // Record UPDATE / EDIT
          const recentThreshold = new Date(modifiedAt.getTime() - 120000);
          const alreadyLogged = await isActivityAlreadyLogged({
            target: 'contact',
            action: 'update',
            dedupeKey: cid,
            recordEmail: email || 'hubspot@crm',
            dedupeWindowStart: recentThreshold
          });
          if (alreadyLogged) continue;

          const { diffParts, updatedByOwner } = await fetchHubSpotHistoryDiffs({
            objectType: 'contacts',
            recordId: cid,
            headers,
            fieldSpecs: CONTACT_FIELD_SPECS,
            createdAt,
            modifiedAt,
            ownersMap
          });

          const resolvedStage = resolveStageName(c.properties?.lifecyclestage);
          const stage = resolvedStage ? ` [Stage: ${resolvedStage}]` : '';
          const status = c.properties?.hs_lead_status ? ` [Status: ${c.properties.hs_lead_status}]` : '';
          const message = diffParts.length > 0
            ? `[HubSpot CRM] Contact "${fullName}" updated: ${diffParts.join(', ')} [ID #${cid}]`
            : `[HubSpot CRM] Contact updated: ${fullName} (${email || 'No email'})${stage}${status} [ID #${cid}]`;

          const finalAuthorName = updatedByOwner?.name || authorName;
          const finalAuthorEmail = updatedByOwner?.email || authorEmail;

          const inserted = await insertReconciledActivity(sql, {
            recordEmail: email || 'hubspot@crm',
            target: 'contact',
            action: 'update',
            message,
            userName: finalAuthorName,
            userEmail: finalAuthorEmail,
            eventDate: modifiedAt,
            dedupeKey: cid,
            dedupeWindowStart: recentThreshold,
            entityInfo: {
              contactId: cid,
              name: fullName,
              email: email || undefined,
              ...(resolvedStage ? { dealstage: resolvedStage } : {})
            }
          });
          if (inserted) {
            newlyLoggedCount++;
            console.log(`📡 [Reconciler] Contact updated: ${fullName} [ID #${cid}]`);
          }
        }
      }
    }

    // 3. Process newest 20 companies
    if (compRes && compRes.ok) {
      const compData = await compRes.json();
      const results = compData.results || [];

      for (const comp of results) {
        const compId = String(comp.id);
        const name = (comp.properties?.name || '').trim();
        if (!name && !compId) continue;

        const createdAt = comp.properties?.createdate ? new Date(comp.properties.createdate) : new Date();
        const modifiedAt = comp.properties?.hs_lastmodifieddate ? new Date(comp.properties.hs_lastmodifieddate) : createdAt;
        const isUpdate = (modifiedAt.getTime() - createdAt.getTime()) > 15000;
        const eventMs = isUpdate ? modifiedAt.getTime() : createdAt.getTime();
        if (clearedAtMs && eventMs <= clearedAtMs) continue;

        const ownerInfo = ownersMap[String(comp.properties?.hubspot_owner_id)];
        const authorName = ownerInfo?.name || 'HubSpot CRM';
        const authorEmail = ownerInfo?.email || 'crm@hubspot.com';
        const domain = comp.properties?.domain || '';

        if (!isUpdate) {
          // Company CREATION
          if (!(await isRecordTracked(compId))) {
            const message = `[HubSpot CRM] Company created: ${name} ${domain ? `(${domain})` : ''} [ID #${compId}]`;
            const inserted = await insertReconciledActivity(sql, {
              recordEmail: domain || `company-${compId}`,
              target: 'company',
              action: 'create',
              message,
              userName: authorName,
              userEmail: authorEmail,
              eventDate: createdAt,
              dedupeKey: compId,
              entityInfo: { companyId: compId, companyName: name, domain: domain || undefined }
            });
            if (inserted) {
              await recordLeadSource(compId, 'company', 'HubSpot CRM', authorName, null, authorEmail).catch(() => {});
              newlyLoggedCount++;
              console.log(`📡 [Reconciler] Company created: ${name} [ID #${compId}]`);
            }
          }
        } else {
          // Company UPDATE / EDIT
          const recentThreshold = new Date(modifiedAt.getTime() - 120000);
          const alreadyLogged = await isActivityAlreadyLogged({
            target: 'company',
            action: 'update',
            dedupeKey: compId,
            recordEmail: domain || `company-${compId}`,
            dedupeWindowStart: recentThreshold
          });
          if (alreadyLogged) continue;

          const { diffParts, updatedByOwner } = await fetchHubSpotHistoryDiffs({
            objectType: 'companies',
            recordId: compId,
            headers,
            fieldSpecs: COMPANY_FIELD_SPECS,
            createdAt,
            modifiedAt,
            ownersMap
          });

          const industry = comp.properties?.industry ? ` [Industry: ${comp.properties.industry}]` : '';
          const message = diffParts.length > 0
            ? `[HubSpot CRM] Company "${name}" updated: ${diffParts.join(', ')} [ID #${compId}]`
            : `[HubSpot CRM] Company updated: "${name}" ${domain ? `(${domain})` : ''}${industry} [ID #${compId}]`;

          const finalAuthorName = updatedByOwner?.name || authorName;
          const finalAuthorEmail = updatedByOwner?.email || authorEmail;

          const inserted = await insertReconciledActivity(sql, {
            recordEmail: domain || `company-${compId}`,
            target: 'company',
            action: 'update',
            message,
            userName: finalAuthorName,
            userEmail: finalAuthorEmail,
            eventDate: modifiedAt,
            dedupeKey: compId,
            dedupeWindowStart: recentThreshold,
            entityInfo: { companyId: compId, companyName: name, domain: domain || undefined }
          });
          if (inserted) {
            newlyLoggedCount++;
            console.log(`📡 [Reconciler] Company updated: ${name} [ID #${compId}]`);
          }
        }
      }
    }

    // 4. Process newest 20 deals
    if (dealsRes && dealsRes.ok) {
      const dealsData = await dealsRes.json();
      const results = dealsData.results || [];

      for (const deal of results) {
        const dealId = String(deal.id);
        const dealName = (deal.properties?.dealname || '').trim();
        if (!dealName && !dealId) continue;

        const createdAt = deal.properties?.createdate ? new Date(deal.properties.createdate) : new Date();
        const modifiedAt = deal.properties?.hs_lastmodifieddate ? new Date(deal.properties.hs_lastmodifieddate) : createdAt;
        const isUpdate = (modifiedAt.getTime() - createdAt.getTime()) > 15000;
        const eventMs = isUpdate ? modifiedAt.getTime() : createdAt.getTime();
        if (clearedAtMs && eventMs <= clearedAtMs) continue;

        const ownerInfo = ownersMap[String(deal.properties?.hubspot_owner_id)];
        const authorName = ownerInfo?.name || 'HubSpot CRM';
        const authorEmail = ownerInfo?.email || 'crm@hubspot.com';
        const amount = deal.properties?.amount ? `$${Number(deal.properties.amount).toLocaleString()}` : '$0';
        const resolvedDealStage = resolveStageName(deal.properties?.dealstage);
        const stage = resolvedDealStage ? ` [Stage: ${resolvedDealStage}]` : '';

        if (!isUpdate) {
          // Deal CREATION
          if (!(await isRecordTracked(dealId))) {
            const message = `[HubSpot CRM] Deal created: ${dealName} (${amount})${stage} [ID #${dealId}]`;
            const inserted = await insertReconciledActivity(sql, {
              recordEmail: `deal-${dealId}`,
              target: 'deal',
              action: 'create',
              message,
              userName: authorName,
              userEmail: authorEmail,
              eventDate: createdAt,
              dedupeKey: dealId,
              entityInfo: { dealId, dealname: dealName, amount: String(deal.properties?.amount || '0'), dealstage: resolvedDealStage || undefined }
            });
            if (inserted) {
              await recordLeadSource(dealId, 'deal', 'HubSpot CRM', authorName, null, authorEmail).catch(() => {});
              newlyLoggedCount++;
              console.log(`📡 [Reconciler] Deal created: ${dealName} [ID #${dealId}]`);
            }
          }
        } else {
          // Deal UPDATE / EDIT
          const recentThreshold = new Date(modifiedAt.getTime() - 120000);
          const alreadyLogged = await isActivityAlreadyLogged({
            target: 'deal',
            action: 'update',
            dedupeKey: dealId,
            recordEmail: `deal-${dealId}`,
            dedupeWindowStart: recentThreshold
          });
          if (alreadyLogged) continue;

          const { diffParts, updatedByOwner } = await fetchHubSpotHistoryDiffs({
            objectType: 'deals',
            recordId: dealId,
            headers,
            fieldSpecs: DEAL_FIELD_SPECS,
            createdAt,
            modifiedAt,
            ownersMap
          });

          const resolvedPipeline = resolvePipelineName(deal.properties?.pipeline);
          const message = diffParts.length > 0
            ? `[HubSpot CRM] Deal "${dealName}" updated: ${diffParts.join(', ')} [ID #${dealId}]`
            : `[HubSpot CRM] Deal updated: "${dealName}" (${amount})${stage} [ID #${dealId}]`;

          const finalAuthorName = updatedByOwner?.name || authorName;
          const finalAuthorEmail = updatedByOwner?.email || authorEmail;

          const inserted = await insertReconciledActivity(sql, {
            recordEmail: `deal-${dealId}`,
            target: 'deal',
            action: 'update',
            message,
            userName: finalAuthorName,
            userEmail: finalAuthorEmail,
            eventDate: modifiedAt,
            dedupeKey: dealId,
            dedupeWindowStart: recentThreshold,
            entityInfo: {
              dealId,
              dealname: dealName,
              amount: String(deal.properties?.amount || '0'),
              pipeline: resolvedPipeline || undefined,
              dealstage: resolvedDealStage || undefined
            }
          });
          if (inserted) {
            newlyLoggedCount++;
            console.log(`📡 [Reconciler] Deal updated: ${dealName} [ID #${dealId}]`);
          }
        }
      }
    }

    // 4b. Process newest 20 tasks
    if (tasksRes && tasksRes.ok) {
      const tasksData = await tasksRes.json();
      const results = tasksData.results || [];

      for (const task of results) {
        const taskId = String(task.id);
        const subject = (task.properties?.hs_task_subject || '').trim() || `Task #${taskId}`;

        const createdAt = task.properties?.hs_createdate
          ? new Date(task.properties.hs_createdate)
          : (task.createdAt ? new Date(task.createdAt) : new Date());
        const modifiedAt = task.properties?.hs_lastmodifieddate
          ? new Date(task.properties.hs_lastmodifieddate)
          : (task.updatedAt ? new Date(task.updatedAt) : createdAt);

        const isUpdate = (modifiedAt.getTime() - createdAt.getTime()) > 15000;
        const eventMs = isUpdate ? modifiedAt.getTime() : createdAt.getTime();
        if (clearedAtMs && eventMs <= clearedAtMs) continue;

        const ownerInfo = ownersMap[String(task.properties?.hubspot_owner_id)];
        const authorName = ownerInfo?.name || 'HubSpot CRM';
        const authorEmail = ownerInfo?.email || 'crm@hubspot.com';
        const taskStageLabel = formatReadableLabel(task.properties?.hs_task_status || 'NOT_STARTED');

        if (!isUpdate) {
          // Task CREATION
          if (!(await isRecordTracked(taskId))) {
            const message = `[HubSpot CRM] Task created: "${subject}" [Stage: ${taskStageLabel}] [ID #${taskId}]`;
            const inserted = await insertReconciledActivity(sql, {
              recordEmail: `task-${taskId}`,
              target: 'task',
              action: 'create',
              message,
              userName: authorName,
              userEmail: authorEmail,
              eventDate: createdAt,
              dedupeKey: taskId,
              entityInfo: { id: taskId, taskId, subject }
            });
            if (inserted) {
              await recordLeadSource(taskId, 'task', 'HubSpot CRM', authorName, null, authorEmail).catch(() => {});
              newlyLoggedCount++;
              console.log(`📡 [Reconciler] Task created: ${subject} [ID #${taskId}]`);
            }
          }
        } else {
          // Task UPDATE / EDIT
          const recentThreshold = new Date(modifiedAt.getTime() - 120000);
          const alreadyLogged = await isActivityAlreadyLogged({
            target: 'task',
            action: 'update',
            dedupeKey: taskId,
            recordEmail: `task-${taskId}`,
            dedupeWindowStart: recentThreshold
          });
          if (alreadyLogged) continue;

          const { diffParts, updatedByOwner } = await fetchHubSpotHistoryDiffs({
            objectType: 'tasks',
            recordId: taskId,
            headers,
            fieldSpecs: TASK_FIELD_SPECS,
            createdAt,
            modifiedAt,
            ownersMap
          });

          const message = diffParts.length > 0
            ? `[HubSpot CRM] Task "${subject}" updated: ${diffParts.join(', ')} [ID #${taskId}]`
            : `[HubSpot CRM] Task updated: "${subject}" [Stage: ${taskStageLabel}] [ID #${taskId}]`;

          const finalAuthorName = updatedByOwner?.name || authorName;
          const finalAuthorEmail = updatedByOwner?.email || authorEmail;

          const inserted = await insertReconciledActivity(sql, {
            recordEmail: `task-${taskId}`,
            target: 'task',
            action: 'update',
            message,
            userName: finalAuthorName,
            userEmail: finalAuthorEmail,
            eventDate: modifiedAt,
            dedupeKey: taskId,
            dedupeWindowStart: recentThreshold,
            entityInfo: { id: taskId, taskId, subject }
          });
          if (inserted) {
            newlyLoggedCount++;
            console.log(`📡 [Reconciler] Task updated: ${subject} [ID #${taskId}]`);
          }
        }
      }
    }

    // 5. Reconcile deleted/archived Contacts, Companies, Deals, and Tasks directly from HubSpot
    const deletionCutoffMs = clearedAtMs || (Date.now() - 48 * 60 * 60 * 1000);
    const deletedLoggedCount = await reconcileArchivedObjects(sql, headers, [
      {
        hubspotType: 'contacts',
        target: 'contact',
        properties: 'firstname,lastname,email',
        extractRecordInfo: (item) => {
          const id = String(item.id);
          const p = item.properties || {};
          const fn = p.firstname || '';
          const ln = (p.lastname === '-' ? '' : p.lastname) || '';
          const email = (p.email || '').trim();
          const fullName = `${fn} ${ln}`.trim() || email || 'Contact';
          return {
            label: fullName,
            recordEmail: email || 'hubspot@crm',
            message: `[HubSpot CRM] Contact deleted: "${fullName}" ${email ? `(${email}) ` : ''}[ID #${id}]`,
            entityInfo: { contactId: id, name: fullName, email: email || undefined }
          };
        }
      },
      {
        hubspotType: 'companies',
        target: 'company',
        properties: 'name,domain',
        extractRecordInfo: (item) => {
          const id = String(item.id);
          const p = item.properties || {};
          const name = (p.name || '').trim() || `Company #${id}`;
          const domain = (p.domain || '').trim();
          return {
            label: name,
            recordEmail: domain || `company-${id}`,
            message: `[HubSpot CRM] Company deleted: "${name}" ${domain ? `(${domain}) ` : ''}[ID #${id}]`,
            entityInfo: { companyId: id, companyName: name, domain: domain || undefined }
          };
        }
      },
      {
        hubspotType: 'deals',
        target: 'deal',
        properties: 'dealname,amount,dealstage,pipeline',
        extractRecordInfo: (item) => {
          const id = String(item.id);
          const p = item.properties || {};
          const dealName = (p.dealname || '').trim() || `Deal #${id}`;
          const amtStr = p.amount ? `$${Number(p.amount).toLocaleString()}` : '$0';
          const stageLabel = resolveStageName(p.dealstage);
          const pipeLabel = resolvePipelineName(p.pipeline);
          return {
            label: dealName,
            recordEmail: `deal-${id}`,
            message: `[HubSpot CRM] Deal deleted: "${dealName}" (${amtStr}) [ID #${id}]`,
            entityInfo: {
              dealId: id,
              dealname: dealName,
              amount: String(p.amount || '0'),
              pipeline: pipeLabel || undefined,
              dealstage: stageLabel || undefined
            }
          };
        }
      },
      {
        hubspotType: 'tasks',
        target: 'task',
        properties: 'hs_task_subject,hs_task_status,hs_task_type,hs_task_priority',
        extractRecordInfo: (item) => {
          const id = String(item.id);
          const p = item.properties || {};
          const subject = (p.hs_task_subject || '').trim() || `Task #${id}`;
          return {
            label: subject,
            recordEmail: `task-${id}`,
            message: `[HubSpot CRM] Task deleted: "${subject}" [ID #${id}]`,
            entityInfo: { id, taskId: id, subject }
          };
        }
      }
    ], deletionCutoffMs, isActivityAlreadyLogged);

    return { success: true, newlyLoggedCount: newlyLoggedCount + deletedLoggedCount };
  } catch (err) {
    console.error('🔥 [Reconciler] Error during HubSpot activity reconciliation:', err);
    return { error: err.message };
  }
}
