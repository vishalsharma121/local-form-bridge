import { getHubSpotToken, MISSING_TOKEN_ERROR, fetchMissingRecentHubSpotObjects, hubspotFetchWithRetry } from '../lib/hubspot.js';
import { getLeadSourcesMap, recordLeadSource, assignDeal, removeLeadSource } from '../lib/leadSourceTracker.js';
import { logSyncError } from '../lib/errorLogger.js';
import { logSyncActivity } from '../lib/activityLogger.js';
import { authenticateRequest, listUsers } from '../lib/userAuth.js';
import { can, formatRole } from '../lib/permissions.js';
import { getHubSpotOwners, resolveValidHubSpotOwnerId, createHubSpotNote, createBridgeRecordNote } from '../lib/hubspotOwners.js';
import {
    HUBSPOT_HANDLER_PROPERTY,
    getHandlerOptionValue,
    parseHandlerUserId,
    ensureHandlerOptionInHubSpot,
    updateHubSpotDealHandlers,
    resolveDealHandlerFromHubSpot
} from '../lib/hubspotDealHandlers.js';
import { getDealActivities } from '../lib/dealActivities.js';
import { resolveStageName, resolvePipelineName } from '../lib/stageResolver.js';
import { triggerPlaybooksForDealStageChange } from '../lib/stagePlaybooks.js';

let cachedPipelines = null;
let lastPipelinesCheckTime = 0;
const PIPELINES_CACHE_TTL_MS = 600000; // 10-minute cache for deal pipelines metadata

let dealsCache = null;
let dealsCacheTime = 0;
const DEALS_CACHE_TTL_MS = 120 * 1000; // 2 minutes

function invalidateDealsCache() {
    dealsCache = null;
    dealsCacheTime = 0;
}

/**
 * Checks whether a non-admin team member explicitly owns, created, or is assigned to handle a deal.
 * Strictly relies on explicit assignment (`deal_handled_by` / handler fields) and creator attribution
 * rather than loose deal-title string matching.
 */
function isTeamMemberDealAccessible(user, deal) {
    const userEmail = (user?.email || '').toLowerCase().trim();
    const userId = Number(user?.userId || user?.id);
    const userName = (user?.name || '').toLowerCase().trim();

    const isAssignedId = Boolean(
        userId && (
            (Array.isArray(deal.assigned_user_ids) && deal.assigned_user_ids.map(Number).includes(userId)) ||
            (deal.assigned_user_id && Number(deal.assigned_user_id) === userId)
        )
    );

    const isAssignedEmail = Boolean(
        userEmail && (
            (Array.isArray(deal.assigned_user_emails) && deal.assigned_user_emails.some(e => (e || '').toLowerCase().trim() === userEmail)) ||
            (deal.assigned_user_email && deal.assigned_user_email.toLowerCase().trim() === userEmail)
        )
    );

    const assignedNameTokens = deal.assigned_to
        ? String(deal.assigned_to).split(',').map(n => n.trim().toLowerCase()).filter(Boolean)
        : [];
    const isAssignedName = Boolean(
        userName && (
            (Array.isArray(deal.assigned_handlers) && deal.assigned_handlers.some(h => (h?.name || '').toLowerCase().trim() === userName)) ||
            assignedNameTokens.includes(userName)
        )
    );

    const hsRaw = String(deal.hs_handler_raw || '').trim().toLowerCase();
    const expectedOptVal = userId ? getHandlerOptionValue(userId).toLowerCase() : '';
    const hsRawParts = hsRaw ? hsRaw.split(';').map(p => p.trim()).filter(Boolean) : [];
    const isHubSpotAssigned = Boolean(
        hsRaw && (
            (expectedOptVal && (hsRaw === expectedOptVal || hsRawParts.includes(expectedOptVal))) ||
            (userEmail && (hsRaw === userEmail || hsRawParts.includes(userEmail))) ||
            (userName && (hsRaw === userName || hsRawParts.includes(userName)))
        )
    );

    const matchCreatorId = Boolean(userId && deal.created_by_user_id && Number(deal.created_by_user_id) === userId);
    const matchCreatorEmail = Boolean(userEmail && deal.created_by_email && deal.created_by_email.toLowerCase().trim() === userEmail);
    const matchDescriptionEmail = Boolean(userEmail && deal.description && deal.description.toLowerCase().includes(userEmail));

    return Boolean(
        isAssignedId ||
        isAssignedEmail ||
        isAssignedName ||
        isHubSpotAssigned ||
        matchCreatorId ||
        matchCreatorEmail ||
        matchDescriptionEmail
    );
}

const DEAL_PROPERTIES = [
    'dealname', 'pipeline', 'dealstage', 'amount', 'closedate',
    'hubspot_owner_id', 'dealtype', 'hs_priority', 'lead_source',
    'service_line', 'platform_thread_url', 'engagement_type',
    'lost_reason_category', 'closed_lost_reason', 'delivery_date',
    'client_email_confirmed', 'project_start_date', 'last_client_reply_date',
    'description', 'createdate', HUBSPOT_HANDLER_PROPERTY
];

function normalizeDateOnly(val) {
    if (!val) return '';
    const str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    const d = new Date(str);
    return !isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : str;
}

function normalizeBooleanProp(val) {
    if (val === true || String(val).toLowerCase() === 'true' || String(val).toLowerCase() === 'yes') return 'true';
    if (val === false || String(val).toLowerCase() === 'false' || String(val).toLowerCase() === 'no') return 'false';
    return '';
}

/**
 * Concurrently fetches all deals from HubSpot using Search API pagination.
 */
async function fetchAllDealsFromHubSpot(token) {
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const properties = DEAL_PROPERTIES;

    const initialRes = await hubspotFetchWithRetry('https://api.hubapi.com/crm/v3/objects/deals/search', {
        method: 'POST',
        headers,
        body: JSON.stringify({
            limit: 100,
            after: 0,
            sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
            properties
        })
    });

    const initialData = await initialRes.json();
    if (!initialRes.ok) {
        throw new Error(initialData.message || `HubSpot API error ${initialRes.status}`);
    }

    const total = initialData.total || (initialData.results || []).length;
    const allResults = [...(initialData.results || [])];

    if (total > 100) {
        const pageOffsets = [];
        for (let offset = 100; offset < total && offset <= 10000; offset += 100) {
            pageOffsets.push(offset);
        }

        // Batch 4 concurrent pages at a time with retry backoff to prevent HubSpot 429 bursts
        for (let i = 0; i < pageOffsets.length; i += 4) {
            const batchOffsets = pageOffsets.slice(i, i + 4);
            const remainingPages = await Promise.all(
                batchOffsets.map(offset =>
                    hubspotFetchWithRetry('https://api.hubapi.com/crm/v3/objects/deals/search', {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({
                            limit: 100,
                            after: offset,
                            sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
                            properties
                        })
                    }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] }))
                )
            );

            for (const page of remainingPages) {
                if (Array.isArray(page.results)) {
                    allResults.push(...page.results);
                }
            }
        }
    }

    return { results: allResults, total };
}

export default async function handler(req, res) {
    if (req.method === 'GET') {
        try {
            console.log('FEB [API] /api/deals (GET) called');

            const auth = await authenticateRequest(req);
            if (!auth.authenticated) {
                console.log('❌ [API] Unauthorized admin request');
                return res.status(401).json({ error: 'Unauthorized. Please log in.' });
            }
            const isAssociationLookup = String(req.query?.scope || '').trim().toLowerCase() === 'association';
            const canViewDeals = can(auth.user, 'view', 'deals');
            const canAssociateDeals =
                canViewDeals ||
                can(auth.user, 'view', 'tasks') ||
                can(auth.user, 'create', 'tasks') ||
                can(auth.user, 'edit', 'tasks') ||
                can(auth.user, 'view', 'contacts') ||
                can(auth.user, 'create', 'contacts');

            if (isAssociationLookup ? !canAssociateDeals : !canViewDeals) {
                console.log('⚠️ [API] Access restricted to deals');
                return res.status(403).json({ error: 'Access restricted to deals.' });
            }

            const token = getHubSpotToken();
            if (!token) {
                console.error('❌ [API]', MISSING_TOKEN_ERROR);
                return res.status(500).json({ error: MISSING_TOKEN_ERROR });
            }

            // Action: Fetch live timeline activities for a specific deal
            if (req.query?.action === 'activities' && req.query?.dealId) {
                try {
                    const dealId = String(req.query.dealId);
                    const activitiesData = await getDealActivities(dealId);
                    return res.status(200).json({ success: true, ...activitiesData });
                } catch (actErr) {
                    console.error('🔥 [API/Deals] Failed to fetch deal activities:', actErr);
                    return res.status(500).json({ error: actErr.message || 'Failed to load deal activities.' });
                }
            }

            if (req.query?.refresh === 'true') {
                invalidateDealsCache();
            }

            const nowDeals = Date.now();
            let rawDealsData = null;
            if (dealsCache && (nowDeals - dealsCacheTime < DEALS_CACHE_TTL_MS)) {
                rawDealsData = dealsCache;
            } else {
                rawDealsData = await fetchAllDealsFromHubSpot(token);
                dealsCache = rawDealsData;
                dealsCacheTime = nowDeals;
            }

            const [sourcesMap, allUsers] = await Promise.all([
                getLeadSourcesMap(),
                listUsers().catch(() => [])
            ]);

            const baseResults = rawDealsData.results || [];
            const missingRecentDeals = await fetchMissingRecentHubSpotObjects(
                token, 'deals', 'deal', DEAL_PROPERTIES, baseResults, sourcesMap
            );
            const mergedDealResults = missingRecentDeals.length > 0
                ? [...missingRecentDeals, ...baseResults]
                : baseResults;

            const usersById = {};
            const usersByEmail = {};
            const usersByName = {};
            for (const u of (allUsers || [])) {
                if (u.id) usersById[Number(u.id)] = u;
                if (u.email) usersByEmail[u.email.toLowerCase().trim()] = u;
                if (u.name) usersByName[u.name.toLowerCase().trim()] = u;
            }

            const deals = mergedDealResults.map((d) => {
                const srcInfo = sourcesMap[String(d.id)];
                const srcName = typeof srcInfo === 'object' ? srcInfo?.source : srcInfo;
                const creatorUserId = typeof srcInfo === 'object' ? srcInfo?.created_by_user_id : null;
                const creatorEmail = typeof srcInfo === 'object' ? srcInfo?.created_by_email : null;
                const resolvedHandler = resolveDealHandlerFromHubSpot(
                    d.properties[HUBSPOT_HANDLER_PROPERTY],
                    usersById,
                    usersByEmail,
                    usersByName
                );
                const assignedTo = resolvedHandler.assigned_to;
                const assignedUserId = resolvedHandler.assigned_user_id;
                const assignedUserEmail = resolvedHandler.assigned_user_email;
                const assignedUserIds = resolvedHandler.assigned_user_ids || [];
                const assignedUserEmails = resolvedHandler.assigned_user_emails || [];
                const assignedHandlers = resolvedHandler.assigned_handlers || [];
                const assignedAt = srcInfo?.assigned_at || null;
                const assignedBy = srcInfo?.assigned_by || null;
                const description = d.properties.description || '';

                let creator = typeof srcInfo === 'object' ? srcInfo?.created_by : null;

                const isPortalDeal = Boolean(
                    creatorUserId || 
                    srcName === 'Admin Dashboard' || 
                    srcName === 'Bridge Portal' || 
                    (description && description.toLowerCase().includes('via admin dashboard'))
                );

                let leadSource = 'HubSpot Direct';
                if (isPortalDeal) {
                    leadSource = 'Admin Dashboard';
                } else if (creator === 'Public Lead Form' || srcName === 'Website Form' || (srcName || '').toLowerCase().includes('website')) {
                    leadSource = 'Website Form';
                } else if ((srcName || '').toLowerCase().includes('webhook') || (d.properties.lead_source || '').toLowerCase().includes('webhook')) {
                    leadSource = 'HubSpot Webhook';
                } else if (srcName === 'HubSpot CRM' || srcName === 'HubSpot Direct' || d.properties.lead_source) {
                    leadSource = srcName || d.properties.lead_source || 'HubSpot Direct';
                }

                if (!creator || (!isPortalDeal && leadSource === 'HubSpot Direct' && creator === 'Admin User' && !creatorUserId && !creatorEmail)) {
                    if (leadSource === 'Website Form' || leadSource.toLowerCase().includes('website')) {
                        creator = 'Public Lead Form';
                    } else if (isPortalDeal || leadSource === 'Admin Dashboard' || leadSource.toLowerCase().includes('admin')) {
                        creator = 'Admin User';
                    } else {
                        creator = 'HubSpot CRM';
                    }
                }

                return {
                    id: d.id,
                    dealname: d.properties.dealname || 'Unnamed Deal',
                    pipeline: d.properties.pipeline || 'default',
                    dealstage: d.properties.dealstage || 'appointmentscheduled',
                    amount: d.properties.amount || '0',
                    closedate: d.properties.closedate || null,
                    hubspot_owner_id: d.properties.hubspot_owner_id || '',
                    dealtype: d.properties.dealtype || '',
                    hs_priority: d.properties.hs_priority || '',
                    service_line: d.properties.service_line || '',
                    platform_thread_url: d.properties.platform_thread_url || '',
                    engagement_type: d.properties.engagement_type || '',
                    lost_reason_category: d.properties.lost_reason_category || '',
                    closed_lost_reason: d.properties.closed_lost_reason || '',
                    delivery_date: d.properties.delivery_date || '',
                    client_email_confirmed: d.properties.client_email_confirmed || '',
                    project_start_date: d.properties.project_start_date || '',
                    last_client_reply_date: d.properties.last_client_reply_date || '',
                    lead_source: leadSource,
                    hubspot_lead_source: d.properties.lead_source || '',
                    created_by: creator,
                    created_by_user_id: creatorUserId,
                    created_by_email: creatorEmail,
                    assigned_to: assignedTo,
                    assigned_user_id: assignedUserId,
                    assigned_user_email: assignedUserEmail,
                    assigned_user_ids: assignedUserIds,
                    assigned_user_emails: assignedUserEmails,
                    assigned_handlers: assignedHandlers,
                    assigned_at: assignedAt,
                    assigned_by: assignedBy,
                    description: description,
                    createdate: d.properties.createdate,
                };
            }).sort((a, b) => new Date(b.createdate || 0) - new Date(a.createdate || 0));

            let pipelines = [];
            const now = Date.now();
            if (cachedPipelines && (now - lastPipelinesCheckTime < PIPELINES_CACHE_TTL_MS)) {
                pipelines = cachedPipelines;
            } else {
                try {
                    const pipeRes = await fetch('https://api.hubapi.com/crm/v3/pipelines/deals', {
                        headers: { Authorization: `Bearer ${token}` }
                    });
                    if (pipeRes.ok) {
                        const pipeData = await pipeRes.json();
                        pipelines = (pipeData.results || []).map((p) => ({
                            id: p.id,
                            label: p.label || p.id,
                            stages: (p.stages || []).map((s) => ({
                                id: s.id,
                                label: s.label || s.id,
                                displayOrder: s.displayOrder !== undefined ? s.displayOrder : 0
                            })).sort((a, b) => a.displayOrder - b.displayOrder)
                        }));
                        if (pipelines.length > 0) {
                            cachedPipelines = pipelines;
                            lastPipelinesCheckTime = now;
                        }
                    }
                } catch (pErr) {
                    console.warn('⚠️ [API] Failed to fetch pipelines:', pErr.message);
                }
            }

            if (isAssociationLookup) {
                const minimalDeals = deals.map(d => ({
                    id: d.id,
                    dealname: d.dealname,
                    pipeline: d.pipeline,
                    dealstage: d.dealstage,
                    amount: d.amount
                }));
                return res.status(200).json({ deals: minimalDeals, total: minimalDeals.length, scope: 'association' });
            }

            // Role-based visibility: Super Admin and Admin see all deals, Team Member only sees assigned or self-created deals
            const isSuperAdmin = auth.user?.role === 'super_admin' || auth.user?.role === 'super admin' || auth.user?.role === 'admin';
            let visibleDeals = deals;

            if (!isSuperAdmin) {
                visibleDeals = deals.filter((d) => isTeamMemberDealAccessible(auth.user, d));
                console.log(`🔒 [API/Deals] Filtered deals for team member "${auth.user?.email}": ${visibleDeals.length} of ${deals.length} deals visible`);
            }

            const responseTotal = isSuperAdmin
                ? (rawDealsData.total !== undefined ? rawDealsData.total : deals.length)
                : visibleDeals.length;

            console.log(`✅ [API] Returning ${visibleDeals.length} deals (total: ${responseTotal}, CRM total: ${rawDealsData.total}) and ${pipelines.length} pipelines`);
            return res.status(200).json({ deals: visibleDeals, total: responseTotal, pipelines });
        } catch (err) {
            console.error('🔥 [API] Unexpected error:', err);
            return res.status(500).json({ error: 'Failed to load deals.' });
        }
    }

    if (req.method === 'POST') {
        try {
            console.log('FEB [API] /api/deals (POST) called');

            const auth = await authenticateRequest(req);
            if (!auth.authenticated) {
                return res.status(401).json({ error: 'Unauthorized' });
            }

            // Action: Quick Add Note to Deal timeline in HubSpot CRM
            if (req.body?.action === 'add-note') {
                if (!can(auth.user, 'edit', 'deals')) {
                    return res.status(403).json({ error: 'Permission denied. Editing deals is required to add notes.' });
                }
                const result = await createBridgeRecordNote({
                    authUser: auth.user,
                    objectType: 'deals',
                    objectId: req.body?.dealId || req.body?.recordId,
                    noteText: req.body?.noteText,
                    recordName: req.body?.recordName
                });
                return res.status(result.ok ? 201 : (result.status || 500)).json(result);
            }

            // Action: Assign Deal(s) to a team member (Two-Way Sync with HubSpot `deal_handled_by`)
            if (req.body?.action === 'assign') {
                if (!can(auth.user, 'editHandlers', 'deals')) {
                    return res.status(403).json({ error: 'Permission denied. Your user permissions do not allow updating Deal Handled By.' });
                }

                const { dealId, dealIds, assignedUserId, assignedUserIds, assignedTo, assignedUserEmail } = req.body || {};
                const targetIds = Array.isArray(dealIds) ? dealIds : dealId ? [dealId] : [];

                if (targetIds.length === 0) {
                    return res.status(400).json({ error: 'Please provide at least one deal ID to assign.' });
                }

                const handlerIds = Array.isArray(assignedUserIds)
                    ? assignedUserIds
                    : (assignedUserId ? [assignedUserId] : []);

                // 1. Write `deal_handled_by` directly to HubSpot CRM (single or batch)
                const hsSync = await updateHubSpotDealHandlers(targetIds, handlerIds);
                if (!hsSync.success) {
                    return res.status(hsSync.status || 502).json({
                        error: `Failed to sync "Deal Handled By" to HubSpot CRM: ${hsSync.error}`
                    });
                }

                // 2. Mirror assignment metadata to Neon Postgres audit table
                const primaryUserId = handlerIds[0] ? Number(handlerIds[0]) : null;
                for (const id of targetIds) {
                    await assignDeal(
                        id,
                        primaryUserId,
                        assignedTo || null,
                        assignedUserEmail || null,
                        auth.user?.name || 'Admin User'
                    );
                }

                // 3. Attach handler update note in HubSpot timeline
                for (const id of targetIds) {
                    const noteText = handlerIds.length > 0
                        ? `📌 Deal Handlers Assigned via Local Form Bridge\n• Handled By: ${assignedTo || 'Team Members'}\n• Assigned By: ${auth.user?.name || 'Admin User'}\n• Timestamp: ${new Date().toLocaleString()}`
                        : `📌 Deal Handlers Cleared via Local Form Bridge\n• Cleared By: ${auth.user?.name || 'Admin User'}\n• Timestamp: ${new Date().toLocaleString()}`;
                    await createHubSpotNote({ objectType: 'deals', objectId: id, noteText }).catch(() => {});
                }

                const actionLabel = handlerIds.length > 0
                    ? `Assigned ${targetIds.length} deal(s) to ${assignedTo || 'team members'} (synced to HubSpot)`
                    : `Cleared handlers on ${targetIds.length} deal(s) (synced to HubSpot)`;

                await logSyncActivity({
                    type: 'deal',
                    operation: 'update',
                    entityInfo: {
                        ...(targetIds.length === 1 ? { dealId: String(targetIds[0]) } : {}),
                        dealIds: targetIds,
                        assignedTo: assignedTo || null
                    },
                    user: auth.user,
                    message: `${actionLabel} by ${auth.user?.name || 'Admin'}`,
                    status: 'success',
                    statusCode: 200
                });

                invalidateDealsCache();
                return res.status(200).json({
                    success: true,
                    count: targetIds.length,
                    assignedTo: assignedTo || null,
                    hubspotValue: hsSync.value
                });
            }

            if (!can(auth.user, 'create', 'deals')) {
                return res.status(403).json({ error: 'Permission denied. Your user permissions do not allow creating deals.' });
            }

            const {
                dealname,
                pipeline,
                dealstage,
                amount,
                closedate,
                hubspot_owner_id,
                assigned_to,
                assigned_user_email,
                deal_lead_source,
                dealtype,
                hs_priority,
                service_line,
                platform_thread_url,
                engagement_type,
                lost_reason_category,
                closed_lost_reason,
                delivery_date,
                client_email_confirmed,
                project_start_date,
                last_client_reply_date,
                contactId,
                companyId,
            } = req.body || {};

            if (!dealname?.trim()) {
                return res.status(400).json({ error: 'Deal name is required.' });
            }

            const token = getHubSpotToken();
            if (!token) {
                await logSyncError({
                    type: 'deal',
                    operation: 'auth',
                    entityInfo: { dealName: dealname },
                    statusCode: 500,
                    errorMessage: MISSING_TOKEN_ERROR,
                    details: null
                });
                return res.status(500).json({ error: MISSING_TOKEN_ERROR });
            }

            const headers = {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            };

            const finalPipeline = (pipeline && typeof pipeline === 'string' && pipeline.trim())
                ? pipeline.trim()
                : '2741596885';

            const finalStage = (dealstage && typeof dealstage === 'string' && dealstage.trim())
                ? dealstage.trim()
                : (finalPipeline === '2741596885' ? '4657038050' : 'appointmentscheduled');

            const parseNumericAmount = (val) => {
                if (val === null || val === undefined) return '0';
                const cleaned = String(val).replace(/[^0-9.]/g, '');
                const num = parseFloat(cleaned);
                return isNaN(num) || num < 0 ? '0' : String(num);
            };

            const finalAmount = parseNumericAmount(amount);

            const chosenOwnerId = await resolveValidHubSpotOwnerId(hubspot_owner_id, auth.user?.email, true);

            const userName = auth.user?.name || 'Admin User';
            const userEmail = auth.user?.email || 'admin@system';

            const properties = {
                dealname: dealname.trim(),
                pipeline: finalPipeline,
                dealstage: finalStage,
                amount: finalAmount,
                description: `Created by ${userName} (${userEmail}) via Admin Dashboard`,
            };

            if (deal_lead_source) {
                const formattedLeadSource = Array.isArray(deal_lead_source)
                    ? deal_lead_source.map(v => String(v).trim()).filter(Boolean).join(';')
                    : String(deal_lead_source).trim();
                if (formattedLeadSource) {
                    properties.lead_source = formattedLeadSource;
                }
            }

            if (closedate) {
                try {
                    const d = new Date(closedate);
                    if (!isNaN(d.getTime())) {
                        properties.closedate = d.toISOString();
                    }
                } catch {
                    properties.closedate = closedate;
                }
            }

            if (chosenOwnerId) {
                properties.hubspot_owner_id = String(chosenOwnerId);
                console.log(`👤 [API] Setting HubSpot Owner ID ${chosenOwnerId} for deal created by "${userEmail}"`);
            }

            if (dealtype && String(dealtype).trim()) {
                properties.dealtype = String(dealtype).trim();
            }

            if (hs_priority && String(hs_priority).trim()) {
                properties.hs_priority = String(hs_priority).trim();
            }

            const optionalTextProps = {
                service_line,
                platform_thread_url,
                engagement_type,
                lost_reason_category,
                closed_lost_reason
            };
            for (const [key, rawVal] of Object.entries(optionalTextProps)) {
                if (rawVal !== undefined && rawVal !== null && String(rawVal).trim()) {
                    properties[key] = String(rawVal).trim();
                }
            }

            const dateOnlyProps = { delivery_date, project_start_date, last_client_reply_date };
            for (const [key, rawVal] of Object.entries(dateOnlyProps)) {
                const normalized = normalizeDateOnly(rawVal);
                if (normalized) properties[key] = normalized;
            }

            const confirmedNorm = normalizeBooleanProp(client_email_confirmed);
            if (confirmedNorm) {
                properties.client_email_confirmed = confirmedNorm;
            }

            // Set HubSpot `deal_handled_by` on newly created deals
            // By default, if any user (admin, super_admin, or team member) creates a deal,
            // the deal is assigned to them unless other handlers were explicitly chosen.
            const creatorUid = auth.user?.userId || auth.user?.id ? Number(auth.user?.userId || auth.user?.id) : null;
            let handlerIds = [];
            if (Array.isArray(req.body?.assigned_user_ids) && req.body.assigned_user_ids.length > 0) {
                handlerIds = req.body.assigned_user_ids.map(Number).filter(Boolean);
            } else if (req.body?.assigned_user_id) {
                handlerIds = [Number(req.body.assigned_user_id)].filter(Boolean);
            } else if (creatorUid) {
                handlerIds = [creatorUid];
            }

            const finalAssignedUserId = handlerIds[0] || null;
            let finalAssignedTo = assigned_to || null;
            let finalAssignedEmail = assigned_user_email || null;

            let resolvedHandlersList = [];
            if (handlerIds.length > 0) {
                try {
                    const allUsers = await listUsers();
                    const matched = allUsers.filter(u => handlerIds.includes(Number(u.id)));
                    if (matched.length > 0) {
                        resolvedHandlersList = matched.map(u => ({ id: Number(u.id), name: u.name || u.email, email: u.email || '' }));
                        if (!finalAssignedTo) {
                            finalAssignedTo = matched.map(u => u.name || u.email).join(', ');
                        }
                        if (!finalAssignedEmail) {
                            finalAssignedEmail = matched[0]?.email || null;
                        }
                    }
                } catch (uErr) {
                    console.warn('⚠️ [API] Failed to resolve handler names:', uErr.message);
                }
            }

            if (creatorUid && handlerIds.includes(creatorUid)) {
                if (!finalAssignedTo) finalAssignedTo = userName;
                if (!finalAssignedEmail) finalAssignedEmail = userEmail;
                if (resolvedHandlersList.length === 0) {
                    resolvedHandlersList = [{ id: creatorUid, name: userName, email: userEmail }];
                }
            }

            if (handlerIds.length > 0) {
                await Promise.all(handlerIds.map(hid => ensureHandlerOptionInHubSpot(hid)));
                properties[HUBSPOT_HANDLER_PROPERTY] = handlerIds.map(hid => getHandlerOptionValue(hid)).join(';');
            }

            const safeHubSpotFetch = async (url, opts) => {
                let res = await hubspotFetchWithRetry(url, opts);
                if (!res.ok && res.status === 400) {
                    try {
                        const cloned = res.clone();
                        const errData = await cloned.json();
                        const isPropMissingOrInvalid =
                            errData.message?.includes('PROPERTY_DOESNT_EXIST') ||
                            errData.message?.includes('INVALID_OPTION') ||
                            errData.message?.includes('INVALID_OWNER_ID') ||
                            errData.errors?.some(e => e.code === 'PROPERTY_DOESNT_EXIST' || e.code === 'INVALID_OPTION' || e.error === 'INVALID_OWNER_ID');
                        if (isPropMissingOrInvalid) {
                            console.warn('⚠️ [HubSpot Safety Net] Property safety net triggered. Stripping incompatible custom property and retrying...');
                            if (opts.body) {
                                const parsed = JSON.parse(opts.body);
                                let modified = false;
                                const errStr = JSON.stringify(errData);
                                const badProps = new Set(['lead_source', 'hubspot_owner_id', 'dealtype', 'hs_priority']);
                                const propMatches = errStr.match(/Property \\?"?([a-zA-Z0-9_]+)\\?"? does not exist/gi) || [];
                                propMatches.forEach(m => {
                                    const clean = m.replace(/Property \\?"?/i, '').replace(/\\?"? does not exist/i, '').trim();
                                    if (clean) badProps.add(clean);
                                });
                                if (Array.isArray(errData.errors)) {
                                    errData.errors.forEach(e => {
                                        if (e.name) badProps.add(e.name);
                                    });
                                }
                                for (const prop of badProps) {
                                    if (parsed.properties && parsed.properties[prop] !== undefined && errStr.includes(prop)) {
                                        delete parsed.properties[prop];
                                        modified = true;
                                    }
                                }
                                if (modified) {
                                    opts.body = JSON.stringify(parsed);
                                    res = await hubspotFetchWithRetry(url, opts);
                                }
                            }
                        }
                    } catch {
                        // Ignore parse errors
                    }
                }
                return res;
            };

            const dealRes = await safeHubSpotFetch('https://api.hubapi.com/crm/v3/objects/deals', {
                method: 'POST',
                headers,
                body: JSON.stringify({ properties }),
            });

            const dealData = await dealRes.json();
            if (!dealRes.ok) {
                await logSyncError({
                    type: 'deal',
                    operation: 'create',
                    entityInfo: { dealname: dealname, amount: finalAmount },
                    statusCode: dealRes.status,
                    errorMessage: dealData.message || 'Failed to create deal in HubSpot',
                    details: dealData
                });
                await logSyncActivity({
                    status: 'failure',
                    type: 'deal',
                    operation: 'create',
                    entityInfo: { dealname: dealname, amount: finalAmount },
                    user: auth.user,
                    statusCode: dealRes.status,
                    message: dealData.message || 'Failed to create deal in HubSpot',
                    details: dealData
                });
                return res.status(dealRes.status).json(dealData);
            }

            const dealId = dealData.id;
            console.log(`✅ [API] Deal created with ID: ${dealId}`);

            const noteContent = `📌 Deal Created via Local Form Bridge\n• Created By: ${userName} (${userEmail})\n• Handled By: ${finalAssignedTo || 'Unassigned'}\n• Role: ${formatRole(auth.user?.role)}\n• Lead Source: Admin Dashboard\n• Timestamp: ${new Date().toLocaleString()}`;

            // Run DB tracking, HubSpot note, and associations in parallel for fast response
            const postTasks = [
                recordLeadSource(dealId, 'deal', 'Admin Dashboard', userName, creatorUid, userEmail)
                    .then(() => finalAssignedUserId ? assignDeal(dealId, finalAssignedUserId, finalAssignedTo, finalAssignedEmail, userName) : null),
                createHubSpotNote({ objectType: 'deals', objectId: dealId, noteText: noteContent }),
                logSyncActivity({
                    status: 'success',
                    type: 'deal',
                    operation: 'create',
                    entityInfo: {
                        dealId,
                        dealname: dealname.trim(),
                        amount: finalAmount,
                        pipeline: resolvePipelineName(finalPipeline),
                        dealstage: resolveStageName(finalStage) || finalStage
                    },
                    user: auth.user,
                    statusCode: dealRes.status,
                    message: `Deal created by ${userName}: "${dealname.trim()}" ($${Number(finalAmount || 0).toLocaleString()}) [ID #${dealId}]`,
                    details: dealData
                })
            ];

            if (contactId) {
                postTasks.push(
                    fetch(
                        `https://api.hubapi.com/crm/v3/objects/deals/${dealId}/associations/contacts/${contactId}/deal_to_contact`,
                        { method: 'PUT', headers }
                    ).catch(assocErr => console.warn('⚠️ [API] Contact association warning:', assocErr.message))
                );
            }

            if (companyId) {
                postTasks.push(
                    fetch(
                        `https://api.hubapi.com/crm/v3/objects/deals/${dealId}/associations/companies/${companyId}/deal_to_company`,
                        { method: 'PUT', headers }
                    ).catch(assocErr => console.warn('⚠️ [API] Company association warning:', assocErr.message))
                );
            }

            await Promise.allSettled(postTasks);

            const formattedDeal = {
                id: dealId,
                dealname: dealData.properties?.dealname || dealname.trim(),
                pipeline: dealData.properties?.pipeline || finalPipeline,
                dealstage: dealData.properties?.dealstage || finalStage,
                amount: dealData.properties?.amount || finalAmount || '0',
                closedate: dealData.properties?.closedate || properties.closedate || null,
                hubspot_owner_id: dealData.properties?.hubspot_owner_id || properties.hubspot_owner_id || '',
                dealtype: dealData.properties?.dealtype || properties.dealtype || '',
                hs_priority: dealData.properties?.hs_priority || properties.hs_priority || '',
                service_line: dealData.properties?.service_line || properties.service_line || '',
                platform_thread_url: dealData.properties?.platform_thread_url || properties.platform_thread_url || '',
                engagement_type: dealData.properties?.engagement_type || properties.engagement_type || '',
                lost_reason_category: dealData.properties?.lost_reason_category || properties.lost_reason_category || '',
                closed_lost_reason: dealData.properties?.closed_lost_reason || properties.closed_lost_reason || '',
                delivery_date: dealData.properties?.delivery_date || properties.delivery_date || '',
                client_email_confirmed: dealData.properties?.client_email_confirmed || properties.client_email_confirmed || '',
                project_start_date: dealData.properties?.project_start_date || properties.project_start_date || '',
                last_client_reply_date: dealData.properties?.last_client_reply_date || properties.last_client_reply_date || '',
                lead_source: 'Admin Dashboard',
                hubspot_lead_source: dealData.properties?.lead_source || properties.lead_source || '',
                created_by: userName,
                created_by_user_id: creatorUid,
                created_by_email: userEmail,
                assigned_to: finalAssignedTo || null,
                assigned_user_id: finalAssignedUserId,
                assigned_user_email: finalAssignedEmail,
                assigned_user_ids: handlerIds,
                assigned_user_emails: resolvedHandlersList.map(h => h.email).filter(Boolean),
                assigned_handlers: resolvedHandlersList,
                assigned_at: new Date().toISOString(),
                assigned_by: userName,
                description: dealData.properties?.description || properties.description || '',
                createdate: dealData.properties?.createdate || dealData.createdAt || new Date().toISOString(),
            };

            invalidateDealsCache();
            return res.status(200).json({
                success: true,
                deal: dealData,
                formattedDeal,
            });
        } catch (err) {
            console.error('🔥 [API] Create deal error:', err);
            await logSyncError({
                type: 'deal',
                operation: 'create',
                entityInfo: { dealName: req.body?.dealname || 'unknown' },
                statusCode: 500,
                errorMessage: err.message || 'Unexpected server error during deal sync',
                details: null
            });
            await logSyncActivity({
                status: 'failure',
                type: 'deal',
                operation: 'create',
                entityInfo: { dealName: req.body?.dealname || 'unknown' },
                statusCode: 500,
                message: err.message || 'Unexpected server error during deal sync',
                details: null
            });
            return res.status(500).json({ error: 'Failed to create deal.' });
        }
    }

    if (req.method === 'PUT') {
        try {
            console.log('FEB [API] /api/deals (PUT) called');

            const auth = await authenticateRequest(req);
            if (!auth.authenticated) {
                return res.status(401).json({ error: 'Unauthorized' });
            }
            if (!can(auth.user, 'edit', 'deals')) {
                return res.status(403).json({ error: 'Permission denied. Your user permissions do not allow editing deals.' });
            }

            const {
                id, dealname, pipeline, dealstage, amount, closedate, hubspot_owner_id,
                dealtype, hs_priority, deal_lead_source,
                service_line, platform_thread_url, engagement_type,
                lost_reason_category, closed_lost_reason, delivery_date,
                client_email_confirmed, project_start_date, last_client_reply_date
            } = req.body || {};
            const dealId = id || req.query?.id;

            if (!dealId) {
                return res.status(400).json({ error: 'Deal ID is required for updating.' });
            }

            const token = getHubSpotToken();
            if (!token) {
                return res.status(500).json({ error: MISSING_TOKEN_ERROR });
            }

            let oldRecord = {};
            try {
                const getOldRes = await fetch(
                    `https://api.hubapi.com/crm/v3/objects/deals/${dealId}?properties=${encodeURIComponent(DEAL_PROPERTIES.join(','))}`,
                    { headers: { Authorization: `Bearer ${token}` } }
                );
                if (getOldRes.ok) {
                    const getOldData = await getOldRes.json();
                    oldRecord = getOldData.properties || {};
                }
            } catch (fetchErr) {
                console.warn('⚠️ [API] Could not fetch old deal record:', fetchErr.message);
            }

            const isSuperAdmin = auth.user?.role === 'super_admin' || auth.user?.role === 'super admin' || auth.user?.role === 'admin';
            if (!isSuperAdmin) {
                const sourcesMap = await getLeadSourcesMap();
                const srcInfo = sourcesMap[String(dealId)] || {};
                const isOwner = isTeamMemberDealAccessible(auth.user, {
                    ...srcInfo,
                    hs_handler_raw: oldRecord[HUBSPOT_HANDLER_PROPERTY],
                    description: oldRecord.description || ''
                });
                if (!isOwner) {
                    return res.status(403).json({ error: 'Permission denied. Team members can only update deals assigned to them or created by them.' });
                }
            }

            const properties = {};
            if (dealname !== undefined) properties.dealname = dealname.trim();
            if (pipeline !== undefined) properties.pipeline = pipeline.trim() || 'default';
            if (dealstage !== undefined) properties.dealstage = dealstage.trim();
            if (amount !== undefined) {
                const cleaned = String(amount).replace(/[^0-9.]/g, '');
                const num = parseFloat(cleaned);
                properties.amount = isNaN(num) || num < 0 ? '0' : String(num);
            }
            if (closedate !== undefined) {
                if (closedate) {
                    try {
                        const d = new Date(closedate);
                        properties.closedate = !isNaN(d.getTime()) ? d.toISOString() : closedate;
                    } catch {
                        properties.closedate = closedate;
                    }
                } else {
                    properties.closedate = '';
                }
            }
            if (hubspot_owner_id !== undefined) {
                const ownerStr = String(hubspot_owner_id || '').trim();
                if (ownerStr && ownerStr !== '__NONE__') {
                    const validDealOwner = await resolveValidHubSpotOwnerId(ownerStr, auth.user?.email);
                    properties.hubspot_owner_id = validDealOwner || '';
                } else {
                    properties.hubspot_owner_id = '';
                }
            }
            if (dealtype !== undefined) {
                properties.dealtype = String(dealtype || '').trim();
            }
            if (hs_priority !== undefined) {
                properties.hs_priority = String(hs_priority || '').trim();
            }
            if (deal_lead_source !== undefined) {
                properties.lead_source = Array.isArray(deal_lead_source)
                    ? deal_lead_source.map(v => String(v).trim()).filter(Boolean).join(';')
                    : String(deal_lead_source || '').trim();
            }
            if (service_line !== undefined) properties.service_line = String(service_line || '').trim();
            if (platform_thread_url !== undefined) properties.platform_thread_url = String(platform_thread_url || '').trim();
            if (engagement_type !== undefined) properties.engagement_type = String(engagement_type || '').trim();
            if (lost_reason_category !== undefined) properties.lost_reason_category = String(lost_reason_category || '').trim();
            if (closed_lost_reason !== undefined) properties.closed_lost_reason = String(closed_lost_reason || '').trim();
            if (delivery_date !== undefined) properties.delivery_date = normalizeDateOnly(delivery_date);
            if (project_start_date !== undefined) properties.project_start_date = normalizeDateOnly(project_start_date);
            if (last_client_reply_date !== undefined) properties.last_client_reply_date = normalizeDateOnly(last_client_reply_date);
            if (client_email_confirmed !== undefined) properties.client_email_confirmed = normalizeBooleanProp(client_email_confirmed);

            if (can(auth.user, 'editHandlers', 'deals') && (req.body?.assigned_user_ids !== undefined || req.body?.assigned_user_id !== undefined || req.body?.assigned_to !== undefined)) {
                const handlerIds = Array.isArray(req.body.assigned_user_ids)
                    ? req.body.assigned_user_ids.map(Number).filter(Boolean)
                    : (req.body.assigned_user_id ? [Number(req.body.assigned_user_id)] : []);

                if (handlerIds.length > 0) {
                    for (const hid of handlerIds) {
                        await ensureHandlerOptionInHubSpot(hid);
                    }
                    properties[HUBSPOT_HANDLER_PROPERTY] = handlerIds.map(hid => getHandlerOptionValue(hid)).join(';');
                } else {
                    properties[HUBSPOT_HANDLER_PROPERTY] = '';
                }
                await assignDeal(
                    dealId,
                    handlerIds[0] || null,
                    req.body.assigned_to || null,
                    req.body.assigned_user_email || null,
                    auth.user?.name || 'Admin User'
                );
            }

            const toDateKey = (val) => {
                if (!val) return '';
                const d = new Date(val);
                if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
                return String(val).trim();
            };

            const formatDiffDate = (val) => {
                if (!val) return '—';
                const d = new Date(val);
                if (!isNaN(d.getTime())) {
                    return new Intl.DateTimeFormat('en-US', {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        timeZone: 'UTC'
                    }).format(d);
                }
                return String(val);
            };

            const diffParts = [];
            const changes = {};

            const oldName = oldRecord.dealname || '';
            const newName = properties.dealname !== undefined ? properties.dealname : oldName;
            if (newName && newName !== oldName) {
                changes.dealname = { old: oldName || '—', new: newName };
                diffParts.push(`Deal Name ("${oldName || '—'}" → "${newName}")`);
            }

            const oldPipeline = oldRecord.pipeline || 'default';
            const newPipeline = properties.pipeline !== undefined ? properties.pipeline : oldPipeline;
            if (newPipeline !== oldPipeline) {
                const oldPipelineLabel = resolvePipelineName(oldPipeline);
                const newPipelineLabel = resolvePipelineName(newPipeline);
                changes.pipeline = { old: oldPipelineLabel, new: newPipelineLabel };
                diffParts.push(`Pipeline ("${oldPipelineLabel}" → "${newPipelineLabel}")`);
            }

            const oldStage = oldRecord.dealstage || '';
            const newStage = properties.dealstage !== undefined ? properties.dealstage : oldStage;
            if (newStage !== oldStage) {
                const oldStageLabel = resolveStageName(oldStage) || oldStage || '—';
                const newStageLabel = resolveStageName(newStage) || newStage || '—';
                changes.dealstage = { old: oldStageLabel, new: newStageLabel };
                diffParts.push(`Stage ("${oldStageLabel}" → "${newStageLabel}")`);
            }

            const oldAmount = oldRecord.amount || '0';
            const newAmount = properties.amount !== undefined ? properties.amount : oldAmount;
            if (Number(newAmount || 0) !== Number(oldAmount || 0)) {
                changes.amount = { old: `$${Number(oldAmount || 0).toLocaleString()}`, new: `$${Number(newAmount || 0).toLocaleString()}` };
                diffParts.push(`Amount ("$${Number(oldAmount || 0).toLocaleString()}" → "$${Number(newAmount || 0).toLocaleString()}")`);
            }

            if (properties.closedate !== undefined && toDateKey(properties.closedate) !== toDateKey(oldRecord.closedate)) {
                const oldCloseDisplay = formatDiffDate(oldRecord.closedate);
                const newCloseDisplay = formatDiffDate(properties.closedate);
                changes.closedate = { old: oldCloseDisplay, new: newCloseDisplay };
                diffParts.push(`Close Date ("${oldCloseDisplay}" → "${newCloseDisplay}")`);
            }

            if (properties.hubspot_owner_id !== undefined && String(properties.hubspot_owner_id || '') !== String(oldRecord.hubspot_owner_id || '')) {
                const portalOwners = await getHubSpotOwners().catch(() => []);
                const formatOwnerName = (oid) => {
                    if (!oid) return 'No owner';
                    const found = portalOwners.find(o => String(o.id) === String(oid));
                    if (!found) return String(oid);
                    return `${found.firstName || ''} ${found.lastName || ''}`.trim() || found.email || String(oid);
                };
                const oldOwnerLabel = formatOwnerName(oldRecord.hubspot_owner_id);
                const newOwnerLabel = formatOwnerName(properties.hubspot_owner_id);
                changes.hubspot_owner_id = { old: oldOwnerLabel, new: newOwnerLabel };
                diffParts.push(`Deal Owner ("${oldOwnerLabel}" → "${newOwnerLabel}")`);
            }

            if (properties.lead_source !== undefined) {
                const normalizeSources = (raw) => String(raw || '').split(';').map(v => v.trim()).filter(Boolean);
                const oldSources = normalizeSources(oldRecord.lead_source);
                const newSources = normalizeSources(properties.lead_source);
                const oldKey = [...oldSources].sort().join('|');
                const newKey = [...newSources].sort().join('|');
                if (oldKey !== newKey) {
                    const oldLeadDisplay = oldSources.length > 0 ? oldSources.join(', ') : '—';
                    const newLeadDisplay = newSources.length > 0 ? newSources.join(', ') : '—';
                    changes.lead_source = { old: oldLeadDisplay, new: newLeadDisplay };
                    diffParts.push(`Lead Source ("${oldLeadDisplay}" → "${newLeadDisplay}")`);
                }
            }

            if (properties.dealtype !== undefined && properties.dealtype !== (oldRecord.dealtype || '')) {
                changes.dealtype = { old: oldRecord.dealtype || '—', new: properties.dealtype || '—' };
                diffParts.push(`Deal Type ("${oldRecord.dealtype || '—'}" → "${properties.dealtype || '—'}")`);
            }

            if (properties.hs_priority !== undefined && properties.hs_priority !== (oldRecord.hs_priority || '')) {
                changes.hs_priority = { old: oldRecord.hs_priority || '—', new: properties.hs_priority || '—' };
                diffParts.push(`Priority ("${oldRecord.hs_priority || '—'}" → "${properties.hs_priority || '—'}")`);
            }

            const extendedDiffSpecs = [
                { key: 'service_line', label: 'Service Line' },
                { key: 'platform_thread_url', label: 'Platform Thread URL' },
                { key: 'engagement_type', label: 'Engagement Type' },
                { key: 'lost_reason_category', label: 'Lost Reason Category' },
                { key: 'closed_lost_reason', label: 'Closed Lost Reason' },
                { key: 'delivery_date', label: 'Delivery Date', isDate: true },
                { key: 'project_start_date', label: 'Project Start Date', isDate: true },
                { key: 'last_client_reply_date', label: 'Last Client Reply Date', isDate: true },
                { key: 'client_email_confirmed', label: 'Client Email Confirmed', isBool: true }
            ];
            for (const spec of extendedDiffSpecs) {
                if (properties[spec.key] === undefined) continue;
                const rawOld = oldRecord[spec.key] || '';
                const rawNew = properties[spec.key] || '';
                const changed = spec.isDate
                    ? toDateKey(rawNew) !== toDateKey(rawOld)
                    : rawNew !== rawOld;
                if (!changed) continue;
                const fmtVal = (v) => {
                    if (!v) return '—';
                    if (spec.isDate) return formatDiffDate(v);
                    if (spec.isBool) return v === 'true' ? 'Yes' : v === 'false' ? 'No' : v;
                    return v;
                };
                changes[spec.key] = { old: fmtVal(rawOld), new: fmtVal(rawNew) };
                diffParts.push(`${spec.label} ("${fmtVal(rawOld)}" → "${fmtVal(rawNew)}")`);
            }

            if (properties[HUBSPOT_HANDLER_PROPERTY] !== undefined) {
                const parseIds = (raw) => String(raw || '')
                    .split(';')
                    .map(v => parseHandlerUserId(v))
                    .filter(Boolean);
                const oldHandlerIds = parseIds(oldRecord[HUBSPOT_HANDLER_PROPERTY]);
                const newHandlerIds = parseIds(properties[HUBSPOT_HANDLER_PROPERTY]);
                const oldKey = [...oldHandlerIds].sort((a, b) => a - b).join(',');
                const newKey = [...newHandlerIds].sort((a, b) => a - b).join(',');
                if (oldKey !== newKey) {
                    const allUsers = await listUsers().catch(() => []);
                    const formatHandlers = (ids) => {
                        if (!ids.length) return 'Unassigned';
                        return ids.map(id => {
                            const found = allUsers.find(u => Number(u.id) === Number(id));
                            return found?.name || `User #${id}`;
                        }).join(', ');
                    };
                    const oldHandlersDisplay = formatHandlers(oldHandlerIds);
                    const newHandlersDisplay = formatHandlers(newHandlerIds);
                    changes.assigned_handlers = { old: oldHandlersDisplay, new: newHandlersDisplay };
                    diffParts.push(`Deal Handled By ("${oldHandlersDisplay}" → "${newHandlersDisplay}")`);
                }
            }

            const dealLabel = newName ? `"${newName}" ` : '';
            const diffSummary = diffParts.length > 0
                ? `Deal ${dealLabel}updated: ${diffParts.join(', ')} [ID #${dealId}]`
                : `Deal ${dealLabel}updated: No fields changed [ID #${dealId}]`;

            const safeHubSpotPatch = async (url, token, initialProperties) => {
                let propertiesToUpdate = { ...initialProperties };
                
                for (let attempt = 0; attempt < 5; attempt++) {
                    let res = await hubspotFetchWithRetry(url, {
                        method: 'PATCH',
                        headers: {
                            Authorization: `Bearer ${token}`,
                            'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({ properties: propertiesToUpdate }),
                    });

                    if (res.ok) return res;

                    if (res.status === 400) {
                        try {
                            const cloned = res.clone();
                            const errData = await cloned.json();
                            const errStr = JSON.stringify(errData);
                            
                            let missingProperties = [];

                            if (errData.errors && Array.isArray(errData.errors)) {
                                errData.errors.forEach(e => {
                                    if ((e.code === 'PROPERTY_DOESNT_EXIST' || e.error === 'INVALID_OWNER_ID') && e.name) {
                                        missingProperties.push(e.name);
                                    }
                                });
                            }

                            if (errStr.includes('INVALID_OWNER_ID') || errStr.includes('was not a valid owner ID')) {
                                missingProperties.push('hubspot_owner_id');
                            }

                            const propMatches = errStr.match(/Property \\?"?([a-zA-Z0-9_]+)\\?"? does not exist/gi) || [];
                            propMatches.forEach(m => {
                                const clean = m.replace(/Property \\?"?/i, '').replace(/\\?"? does not exist/i, '').trim();
                                if (clean) missingProperties.push(clean);
                            });

                            const nameMatches = errStr.match(/"name"\s*:\s*\\?"([a-zA-Z0-9_]+)\\?"/gi) || [];
                            nameMatches.forEach(m => {
                                const clean = m.replace(/"name"\s*:\s*\\?"/i, '').replace(/\\?"$/, '').trim();
                                if (clean) missingProperties.push(clean);
                            });

                            if (missingProperties.length > 0) {
                                let removedAny = false;
                                missingProperties.forEach(prop => {
                                    if (propertiesToUpdate[prop] !== undefined) {
                                        console.warn(`⚠️ [HubSpot Safety Net] Property "${prop}" does not exist in HubSpot portal. Stripping property and retrying...`);
                                        delete propertiesToUpdate[prop];
                                        removedAny = true;
                                    }
                                });
                                if (removedAny) continue;
                            }
                            return res;
                        } catch {
                            return res;
                        }
                    }
                    return res;
                }
            };

            const response = await safeHubSpotPatch(
                `https://api.hubapi.com/crm/v3/objects/deals/${dealId}`,
                token,
                properties
            );

            const data = await response.json();
            if (!response.ok) {
                logSyncError({
                    type: 'deal',
                    operation: 'update',
                    entityInfo: { dealId, dealname: newName, amount: newAmount, changes },
                    statusCode: response.status,
                    errorMessage: data.message || 'Failed to update deal in HubSpot',
                    details: data
                });
                return res.status(response.status).json(data);
            }

            // Post update Note in HubSpot timeline
            const userName = auth.user?.name || 'Admin User';
            const userEmail = auth.user?.email || 'admin@system';
            if (diffParts.length > 0) {
                const noteContent = `📝 Updated via Admin Dashboard\n• Editor: ${userName} (${userEmail})\n• Changes: ${diffParts.join(', ')}\n• Timestamp: ${new Date().toLocaleString()}`;
                await createHubSpotNote({ objectType: 'deals', objectId: dealId, noteText: noteContent });
            }

            await logSyncActivity({
                status: 'success',
                type: 'deal',
                operation: 'update',
                entityInfo: {
                    dealId,
                    dealname: newName,
                    amount: newAmount,
                    pipeline: resolvePipelineName(newPipeline),
                    dealstage: resolveStageName(newStage) || newStage,
                    changes
                },
                user: auth.user,
                statusCode: response.status,
                message: `[${userName}] ${diffSummary}`,
                details: { dealId, changes, data }
            });

            let playbookTasks = [];
            if (oldRecord.dealstage !== newStage) {
                playbookTasks = await triggerPlaybooksForDealStageChange({
                    dealId,
                    dealName: newName || oldRecord.dealname || `Deal #${dealId}`,
                    oldStageId: oldRecord.dealstage,
                    newStageId: newStage,
                    ownerId: properties.hubspot_owner_id !== undefined ? properties.hubspot_owner_id : oldRecord.hubspot_owner_id,
                    user: auth.user,
                    token
                }).catch((pbErr) => {
                    console.warn('⚠️ [API/Deals] Stage playbook trigger warning:', pbErr.message);
                    return [];
                });
            }

            invalidateDealsCache();
            return res.status(200).json({ success: true, deal: data, changes, playbookTasks });
        } catch (err) {
            console.error('🔥 [API] Edit deal error:', err);
            return res.status(500).json({ error: err.message || 'Failed to update deal.' });
        }
    }

    if (req.method === 'DELETE') {
        try {
            console.log('FEB [API] /api/deals (DELETE) called');

            const auth = await authenticateRequest(req);
            if (!auth.authenticated) {
                return res.status(401).json({ error: 'Unauthorized' });
            }
            if (!can(auth.user, 'delete', 'deals')) {
                return res.status(403).json({ error: 'Permission denied. Your user permissions do not allow deleting deals.' });
            }

            const dealId = req.query?.id || req.body?.id;
            if (!dealId) {
                return res.status(400).json({ error: 'Deal ID is required for deletion.' });
            }

            const isSuperAdmin = auth.user?.role === 'super_admin' || auth.user?.role === 'super admin' || auth.user?.role === 'admin';
            if (!isSuperAdmin) {
                const userEmail = (auth.user?.email || '').toLowerCase().trim();
                const userId = Number(auth.user?.userId || auth.user?.id);
                const sourcesMap = await getLeadSourcesMap();
                const srcInfo = sourcesMap[String(dealId)];
                const isOwner = (srcInfo?.created_by_user_id && Number(srcInfo.created_by_user_id) === userId) ||
                                (srcInfo?.created_by_email && srcInfo.created_by_email.toLowerCase().trim() === userEmail);
                if (!isOwner) {
                    return res.status(403).json({ error: 'Permission denied. Team members can only delete deals they created.' });
                }
            }

            const token = getHubSpotToken();
            if (!token) {
                return res.status(500).json({ error: MISSING_TOKEN_ERROR });
            }

            const response = await fetch(`https://api.hubapi.com/crm/v3/objects/deals/${dealId}`, {
                method: 'DELETE',
                headers: {
                    Authorization: `Bearer ${token}`,
                },
            });

            if (!response.ok && response.status !== 204) {
                const data = await response.json().catch(() => ({}));
                logSyncError({
                    type: 'deal',
                    operation: 'delete',
                    entityInfo: { dealId },
                    statusCode: response.status,
                    errorMessage: data.message || 'Failed to delete deal in HubSpot',
                    details: data
                });
                return res.status(response.status).json(data);
            }

            await logSyncActivity({
                status: 'success',
                type: 'deal',
                operation: 'delete',
                entityInfo: { dealId },
                user: auth.user,
                statusCode: 204,
                message: `Deal deleted by ${auth.user?.name || 'User'} [ID #${dealId}]`,
                details: null
            });

            await removeLeadSource(dealId);
            invalidateDealsCache();
            return res.status(200).json({ success: true, message: 'Deal deleted successfully.' });
        } catch (err) {
            console.error('🔥 [API] Delete deal error:', err);
            return res.status(500).json({ error: err.message || 'Failed to delete deal.' });
        }
    }

    return res.status(405).json({ error: 'Method not allowed' });
}

