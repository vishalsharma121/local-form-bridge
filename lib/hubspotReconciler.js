import { neon } from '@neondatabase/serverless';
import { getHubSpotToken } from './hubspot.js';
import { getHubSpotOwners } from './hubspotOwners.js';
import { recordLeadSource } from './leadSourceTracker.js';
import { resolveStageName } from './stageResolver.js';
import { getActivityClearedAt } from './activityLogger.js';

function getSql() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;
  return neon(connectionString);
}

let lastReconcileTime = 0;
let activeReconcilePromise = null;
const RECONCILE_THROTTLE_MS = 45000; // 45-second throttle for automatic background polling

/**
 * Atomically inserts a reconciled HubSpot activity only if:
 * 1) The event happened strictly after the latest Clear History watermark, and
 * 2) No matching activity row already exists (prevents x2 duplicates across concurrent lambdas).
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
            AND (message LIKE ${'%' + dedupeKey + '%'} OR (${target} = 'contact' AND record_email = ${recordEmail}))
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
            AND (message LIKE ${'%' + dedupeKey + '%'} OR (${target} = 'contact' AND record_email = ${recordEmail}))
        )
        RETURNING id
      `;

  return Boolean(rows && rows.length > 0);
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

    // 1. Fetch owners to map owner IDs to actual team names and emails
    const rawOwners = await getHubSpotOwners().catch(() => []);
    const ownersMap = {};
    for (const o of rawOwners) {
      ownersMap[String(o.id)] = {
        name: `${o.firstName || ''} ${o.lastName || ''}`.trim() || o.email || `Owner #${o.id}`,
        email: o.email || o.primaryEmail || ''
      };
    }

    let newlyLoggedCount = 0;

    // 2. Fetch newest 25 contacts sorted by lastmodifieddate DESC (HubSpot contacts use 'lastmodifieddate')
    const contactsRes = await fetch('https://api.hubapi.com/crm/v3/objects/contacts/search', {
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
          'lifecyclestage',
          'hs_lead_status',
          'createdate',
          'lastmodifieddate',
          'lead_source'
        ]
      })
    }).catch(() => null);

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
          const tracked = await sql`SELECT record_id FROM record_lead_sources WHERE record_id = ${cid} LIMIT 1`;
          if (tracked.length === 0) {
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
          const resolvedStage = resolveStageName(c.properties?.lifecyclestage);
          const stage = resolvedStage ? ` [Stage: ${resolvedStage}]` : '';
          const status = c.properties?.hs_lead_status ? ` [Status: ${c.properties.hs_lead_status}]` : '';
          const message = `[HubSpot CRM] Contact updated: ${fullName} (${email || 'No email'})${stage}${status} [ID #${cid}]`;

          const inserted = await insertReconciledActivity(sql, {
            recordEmail: email || 'hubspot@crm',
            target: 'contact',
            action: 'update',
            message,
            userName: authorName,
            userEmail: authorEmail,
            eventDate: modifiedAt,
            dedupeKey: cid,
            dedupeWindowStart: recentThreshold,
            entityInfo: { contactId: cid, name: fullName, email: email || undefined }
          });
          if (inserted) {
            newlyLoggedCount++;
            console.log(`📡 [Reconciler] Contact updated: ${fullName} [ID #${cid}]`);
          }
        }
      }
    }

    // 3. Fetch newest 20 companies sorted by hs_lastmodifieddate DESC
    const compRes = await fetch('https://api.hubapi.com/crm/v3/objects/companies/search', {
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
    }).catch(() => null);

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
          const tracked = await sql`SELECT record_id FROM record_lead_sources WHERE record_id = ${compId} LIMIT 1`;
          if (tracked.length === 0) {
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
          const industry = comp.properties?.industry ? ` [Industry: ${comp.properties.industry}]` : '';
          const message = `[HubSpot CRM] Company updated: "${name}" ${domain ? `(${domain})` : ''}${industry} [ID #${compId}]`;
          const inserted = await insertReconciledActivity(sql, {
            recordEmail: domain || `company-${compId}`,
            target: 'company',
            action: 'update',
            message,
            userName: authorName,
            userEmail: authorEmail,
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

    // 4. Fetch newest 20 deals sorted by hs_lastmodifieddate DESC
    const dealsRes = await fetch('https://api.hubapi.com/crm/v3/objects/deals/search', {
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
    }).catch(() => null);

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
          const tracked = await sql`SELECT record_id FROM record_lead_sources WHERE record_id = ${dealId} LIMIT 1`;
          if (tracked.length === 0) {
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
          const message = `[HubSpot CRM] Deal updated: "${dealName}" (${amount})${stage} [ID #${dealId}]`;
          const inserted = await insertReconciledActivity(sql, {
            recordEmail: `deal-${dealId}`,
            target: 'deal',
            action: 'update',
            message,
            userName: authorName,
            userEmail: authorEmail,
            eventDate: modifiedAt,
            dedupeKey: dealId,
            dedupeWindowStart: recentThreshold,
            entityInfo: { dealId, dealname: dealName, amount: String(deal.properties?.amount || '0'), dealstage: resolvedDealStage || undefined }
          });
          if (inserted) {
            newlyLoggedCount++;
            console.log(`📡 [Reconciler] Deal updated: ${dealName} [ID #${dealId}]`);
          }
        }
      }
    }

    return { success: true, newlyLoggedCount };
  } catch (err) {
    console.error('🔥 [Reconciler] Error during HubSpot activity reconciliation:', err);
    return { error: err.message };
  }
}
