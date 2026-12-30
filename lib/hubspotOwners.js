import { getHubSpotToken } from './hubspot.js';
import { logSyncActivity } from './activityLogger.js';

let cachedOwners = null;
let cachedArchivedOwners = null;
let lastCacheTime = 0;
let lastArchivedCacheTime = 0;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes cache

async function fetchOwnersPaginated(token, archived = false) {
  const results = [];
  let after = null;

  for (let page = 0; page < 10; page++) {
    const qs = new URLSearchParams({ limit: '100' });
    if (archived) qs.set('archived', 'true');
    if (after) qs.set('after', String(after));

    const res = await fetch(`https://api.hubapi.com/crm/v3/owners/?${qs.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      if (page === 0) {
        console.warn(`⚠️ [HubSpotOwners] Failed to fetch ${archived ? 'archived ' : ''}owners: HTTP ${res.status}`);
      }
      break;
    }

    const data = await res.json();
    if (Array.isArray(data.results)) {
      results.push(...data.results);
    }

    after = data?.paging?.next?.after || null;
    if (!after) break;
  }

  return results;
}

/**
 * Fetches all active owners from HubSpot CRM (v3 API, paginated) with 5-minute caching.
 */
export async function getHubSpotOwners() {
  const now = Date.now();
  if (cachedOwners && (now - lastCacheTime < CACHE_TTL_MS)) {
    return cachedOwners;
  }

  const token = getHubSpotToken();
  if (!token) return [];

  try {
    cachedOwners = await fetchOwnersPaginated(token, false);
    lastCacheTime = now;
    return cachedOwners;
  } catch (err) {
    console.error('🔥 [HubSpotOwners] Error fetching HubSpot owners:', err);
    return [];
  }
}

/**
 * Fetches both active and archived HubSpot owners for reliable display resolution
 * of legacy or deactivated owner IDs / user IDs.
 */
export async function getAllHubSpotOwners() {
  const now = Date.now();
  const active = await getHubSpotOwners();
  if (cachedArchivedOwners && (now - lastArchivedCacheTime < CACHE_TTL_MS)) {
    return { active, archived: cachedArchivedOwners };
  }

  const token = getHubSpotToken();
  if (!token) return { active, archived: [] };

  try {
    cachedArchivedOwners = await fetchOwnersPaginated(token, true);
    lastArchivedCacheTime = now;
  } catch (err) {
    console.warn('⚠️ [HubSpotOwners] Error fetching archived owners:', err?.message);
    cachedArchivedOwners = cachedArchivedOwners || [];
  }

  return { active, archived: cachedArchivedOwners };
}

/**
 * Formats a HubSpot owner display name cleanly.
 */
export function formatHubSpotOwnerName(owner) {
  if (!owner) return null;
  const full = `${owner.firstName || ''} ${owner.lastName || ''}`.trim();
  return full || owner.name || owner.email || owner.primaryEmail || `Owner #${owner.id}`;
}

/**
 * Resolves any HubSpot Owner ID (or User ID) across active & archived owners.
 */
export async function resolveHubSpotOwnerName(ownerId) {
  if (!ownerId) return null;
  const key = String(ownerId).trim();
  if (!key) return null;

  const { active, archived } = await getAllHubSpotOwners();
  const all = [...(active || []), ...(archived || [])];
  const match = all.find(o => String(o.id) === key || (o.userId && String(o.userId) === key));
  return match ? formatHubSpotOwnerName(match) : null;
}

/**
 * Finds a HubSpot Owner ID matching the given email address (case-insensitive).
 */
export async function getHubSpotOwnerIdByEmail(email) {
  if (!email || typeof email !== 'string') return null;

  const normalized = email.trim().toLowerCase();
  const owners = await getHubSpotOwners();

  const match = owners.find(o => 
    !o.archived && (
      o.email?.toLowerCase() === normalized || 
      o.primaryEmail?.toLowerCase() === normalized
    )
  );

  return match ? String(match.id) : null;
}

/**
 * Validates a requested HubSpot Owner ID against active owners in the portal.
 * Remaps legacy/stale hardcoded IDs (e.g. '16420175') to their active equivalent
 * or falls back to the authenticated user's HubSpot owner ID (and optionally primary owner Hub Dev).
 */
export async function resolveValidHubSpotOwnerId(ownerId, fallbackEmail = null, defaultToPrimaryOwner = false) {
  const owners = (await getHubSpotOwners()).filter(o => !o.archived);
  const requested = ownerId ? String(ownerId).trim() : '';

  if (requested === '__NONE__') {
    return null;
  }

  const findHubDevOwner = () =>
    owners.find(o =>
      o.email?.toLowerCase() === 'info@starkedge.com' ||
      `${o.firstName || ''} ${o.lastName || ''}`.trim().toLowerCase() === 'hub dev' ||
      String(o.id) === '665213'
    );

  if (requested) {
    // 1. Exact match with live active owner
    const exactMatch = owners.find(o => String(o.id) === requested);
    if (exactMatch) return String(exactMatch.id);

    // 2. Remap known stale/legacy hardcoded IDs to active portal owner
    if (requested === '16420175') {
      const hubDev = findHubDevOwner();
      if (hubDev) return String(hubDev.id);
    }
    if (requested === '40802263') {
      const devStark = owners.find(o =>
        o.email?.toLowerCase() === 'dev@starkedge.com' ||
        o.email?.toLowerCase() === 'provider.starkedge@gmail.com' ||
        `${o.firstName || ''} ${o.lastName || ''}`.trim().toLowerCase() === 'dev stark'
      );
      if (devStark) return String(devStark.id);
    }
  }

  // 3. Fallback to user email match
  if (fallbackEmail) {
    const byEmail = await getHubSpotOwnerIdByEmail(fallbackEmail);
    if (byEmail) return byEmail;
  }

  // 4. Optional fallback to HubSpot portal primary owner (Hub Dev / info@starkedge.com)
  if (defaultToPrimaryOwner) {
    const primaryOwner = findHubDevOwner() || owners[0];
    if (primaryOwner) return String(primaryOwner.id);
    return '665213';
  }

  // 5. If requested was invalid and no fallback matched, omit instead of failing with INVALID_OWNER_ID
  return null;
}

/**
 * Creates an engagement Note on a HubSpot object (company, deal, or contact).
 */
export async function createHubSpotNote({ objectType, objectId, noteText }) {
  const token = getHubSpotToken();
  if (!token || !objectId || !noteText) return false;

  const singularType = objectType === 'companies' ? 'company' : (objectType === 'contacts' ? 'contact' : (objectType === 'deals' ? 'deal' : objectType.replace(/s$/, '')));
  const assocTypeId = singularType === 'contact' ? 202 : (singularType === 'company' ? 200 : 214);

  try {
    // 1. Try atomic POST with associations
    const noteRes = await fetch('https://api.hubapi.com/crm/v3/objects/notes', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        properties: {
          hs_note_body: noteText,
          hs_timestamp: new Date().toISOString(),
        },
        associations: [
          {
            to: { id: String(objectId) },
            types: [
              {
                associationCategory: 'HUBSPOT_DEFINED',
                associationTypeId: assocTypeId
              }
            ]
          }
        ]
      }),
    });

    if (noteRes.ok) {
      console.log(`📌 [HubSpotNotes] Created activity note on ${objectType} (${objectId}) via atomic POST`);
      return true;
    }

    // 2. Fallback: Create without associations then PUT association link
    const fallbackRes = await fetch('https://api.hubapi.com/crm/v3/objects/notes', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        properties: {
          hs_note_body: noteText,
          hs_timestamp: new Date().toISOString(),
        },
      }),
    });

    if (!fallbackRes.ok) {
      console.warn(`⚠️ [HubSpotNotes] Note creation failed: HTTP ${fallbackRes.status}`);
      return false;
    }

    const noteData = await fallbackRes.json();
    const noteId = noteData.id;

    let assocRes = await fetch(
      `https://api.hubapi.com/crm/v3/objects/notes/${noteId}/associations/${objectType}/${objectId}/note_to_${singularType}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    console.log(`📌 [HubSpotNotes] Created activity note on ${objectType} (${objectId}) via PUT fallback: HTTP ${assocRes.status}`);
    return assocRes.ok;
  } catch (err) {
    console.error('🔥 [HubSpotNotes] Failed to create record note:', err);
    return false;
  }
}

function escapeRegExp(string) {
  return string ? string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
}

/**
 * Scans HubSpot notes and updates creator/editor user names matching a user's email or old name.
 */
export async function syncHubSpotNotesForUser(userEmail, newUserName, oldUserName = '') {
  const token = getHubSpotToken();
  if (!token || !userEmail || !newUserName) return 0;

  try {
    const searchRes = await fetch('https://api.hubapi.com/crm/v3/objects/notes?limit=100&properties=hs_note_body', {
      headers: { Authorization: `Bearer ${token}` }
    });

    if (!searchRes.ok) {
      console.warn(`⚠️ [HubSpotNotes] Failed to fetch notes for user update: HTTP ${searchRes.status}`);
      return 0;
    }

    const data = await searchRes.json();
    const notes = data.results || [];
    let updatedCount = 0;

    const normalizedEmail = userEmail.toLowerCase().trim();

    for (const note of notes) {
      const body = note.properties?.hs_note_body || '';
      const lowerBody = body.toLowerCase();

      const matchesEmail = lowerBody.includes(normalizedEmail);
      const matchesOldName = oldUserName && lowerBody.includes(oldUserName.toLowerCase().trim());

      if (matchesEmail || matchesOldName) {
        let updatedBody = body;

        if (matchesEmail) {
          const emailRegex = new RegExp(`((?:Created By|Creator|Editor):\\s*)([^\\(\\n\\•]+)(\\s*\\(${escapeRegExp(userEmail)}\\))`, 'gi');
          updatedBody = updatedBody.replace(emailRegex, `$1${newUserName}$3`);
        }

        if (oldUserName && oldUserName.trim() !== newUserName.trim()) {
          const nameRegex = new RegExp(`((?:Created By|Creator|Editor):\\s*)${escapeRegExp(oldUserName.trim())}`, 'gi');
          updatedBody = updatedBody.replace(nameRegex, `$1${newUserName.trim()}`);
        }

        if (updatedBody !== body) {
          const patchRes = await fetch(`https://api.hubapi.com/crm/v3/objects/notes/${note.id}`, {
            method: 'PATCH',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              properties: { hs_note_body: updatedBody }
            }),
          });
          if (patchRes.ok) {
            updatedCount++;
            console.log(`📌 [HubSpotNotes] Updated HubSpot Note ${note.id} creator to "${newUserName}"`);
          }
        }
      }
    }
    return updatedCount;
  } catch (err) {
    console.error('🔥 [HubSpotNotes] Failed to sync user notes in HubSpot:', err);
    return 0;
  }
}

/**
 * Adds a timestamped, human-attributed Note to a HubSpot deal/contact/company
 * and logs it to the Bridge Activity Feed.
 */
export async function createBridgeRecordNote({ authUser, objectType, objectId, noteText, recordName }) {
  const cleanBody = String(noteText || '').trim();
  if (!cleanBody || !objectId) {
    return { ok: false, status: 400, error: 'Record ID and note text are required.' };
  }

  const authorName = authUser?.name || authUser?.email || 'Admin User';
  const formattedBody = `${cleanBody}\n\nAdded by: ${authorName}`;

  const created = await createHubSpotNote({
    objectType,
    objectId,
    noteText: formattedBody
  });

  if (!created) {
    return { ok: false, status: 502, error: 'Failed to save note to HubSpot CRM.' };
  }

  const singular = objectType === 'companies' ? 'company' : objectType.replace(/s$/, '');
  const snippet = cleanBody.length > 90 ? `${cleanBody.slice(0, 87)}...` : cleanBody;
  const entityInfo = singular === 'deal'
    ? { dealId: String(objectId), dealname: recordName || '' }
    : singular === 'company'
      ? { companyId: String(objectId), companyName: recordName || '' }
      : { contactId: String(objectId), name: recordName || '' };

  await logSyncActivity({
    type: singular,
    operation: 'note',
    status: 'success',
    entityInfo,
    message: `[${authorName}] Added note on ${singular}${recordName ? ` "${recordName}"` : ''}: "${snippet}" [ID #${objectId}]`,
    userInfo: authUser || null
  }).catch(() => {});

  return { ok: true, authorName, body: cleanBody, createdAt: new Date().toISOString() };
}

