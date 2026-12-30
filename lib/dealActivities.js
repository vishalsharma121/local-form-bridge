import { getHubSpotToken } from './hubspot.js';
import { getLeadSourcesMap } from './leadSourceTracker.js';
import { resolveStageName } from './stageResolver.js';
import { getAllHubSpotOwners, formatHubSpotOwnerName } from './hubspotOwners.js';

/**
 * Fetches all engagements and historical activities for a specific HubSpot Deal:
 * - Tasks (with status: COMPLETED, NOT_STARTED, body, timestamp)
 * - Notes (with body text, timestamp, resolved author)
 * - Stage Changes (from property history with resolved human author)
 * - Creation Event (with resolved portal creator / lead source)
 * - Calls, Meetings, Emails (if any)
 */
export async function getDealActivities(dealId) {
  const token = getHubSpotToken();
  if (!token) throw new Error('HubSpot token not configured');

  const headers = { 
    Authorization: `Bearer ${token}`, 
    'Content-Type': 'application/json' 
  };

  const idStr = String(dealId).trim();

  try {
    // 1. Fetch deal properties with property history, description, lead_source
    // Concurrently fetch sourcesMap from Postgres, owners, and all activity & record associations
    const [dealRes, sourcesMap, ownersBundle, contactsAssoc, companiesAssoc, notesAssoc, tasksAssoc, emailsAssoc, callsAssoc, meetingsAssoc] = await Promise.all([
      fetch(
        `https://api.hubapi.com/crm/v3/objects/deals/${idStr}?properties=dealname,dealstage,amount,createdate,closedate,hubspot_owner_id,deal_handled_by,pipeline,description,lead_source,dealtype,hs_priority,hs_deal_stage_probability,notes_last_contacted&propertiesWithHistory=dealstage,amount`,
        { headers }
      ),
      getLeadSourcesMap().catch(() => ({})),
      getAllHubSpotOwners().catch(() => ({ active: [], archived: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/deals/${idStr}/associations/contacts`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/deals/${idStr}/associations/companies`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/deals/${idStr}/associations/notes`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/deals/${idStr}/associations/tasks`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/deals/${idStr}/associations/emails`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/deals/${idStr}/associations/calls`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/deals/${idStr}/associations/meetings`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] }))
    ]);

    const deal = dealRes.ok ? await dealRes.json() : null;
    const allOwners = [...(ownersBundle.active || []), ...(ownersBundle.archived || [])];
    const resolveOwnerById = (oid) => {
      if (!oid) return null;
      const k = String(oid).trim();
      const found = allOwners.find(o => String(o.id) === k || (o.userId && String(o.userId) === k));
      return found ? formatHubSpotOwnerName(found) : null;
    };

    const contactIds = [...new Set((contactsAssoc.results || []).map(r => String(r.toObjectId)))].slice(0, 50);
    const companyIds = [...new Set((companiesAssoc.results || []).map(r => String(r.toObjectId)))].slice(0, 25);
    const noteIds = (notesAssoc.results || []).map(r => String(r.toObjectId));
    const taskIds = (tasksAssoc.results || []).map(r => String(r.toObjectId));
    const emailIds = (emailsAssoc.results || []).map(r => String(r.toObjectId));
    const callIds = (callsAssoc.results || []).map(r => String(r.toObjectId));
    const meetingIds = (meetingsAssoc.results || []).map(r => String(r.toObjectId));

    // 2. Batch read details for associated records & each engagement type
    const [contactsData, companiesData, notesData, tasksData, emailsData, callsData, meetingsData] = await Promise.all([
      contactIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/contacts/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: contactIds.map(id => ({ id })),
              properties: ['firstname', 'lastname', 'email', 'phone', 'jobtitle', 'lifecyclestage', 'hs_lead_status', 'hubspot_owner_id']
            })
          }).then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      companyIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/companies/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: companyIds.map(id => ({ id })),
              properties: ['name', 'domain', 'industry', 'type', 'hubspot_owner_id']
            })
          }).then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      noteIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/notes/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: noteIds.map(id => ({ id })),
              properties: ['hs_note_body', 'hs_timestamp', 'hubspot_owner_id', 'hs_createdate']
            })
          }).then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      taskIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/tasks/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: taskIds.map(id => ({ id })),
              properties: [
                'hs_task_subject',
                'hs_task_body',
                'hs_task_status',
                'hs_task_priority',
                'hs_task_type',
                'hs_queue_membership_ids',
                'hs_timestamp',
                'hs_task_completion_date',
                'hubspot_owner_id',
                'hs_createdate'
              ]
            })
          }).then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      emailIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/emails/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: emailIds.map(id => ({ id })),
              properties: ['hs_email_subject', 'hs_email_text', 'hs_timestamp', 'hubspot_owner_id', 'hs_createdate']
            })
          }).then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      callIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/calls/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: callIds.map(id => ({ id })),
              properties: ['hs_call_title', 'hs_call_body', 'hs_call_status', 'hs_timestamp', 'hubspot_owner_id', 'hs_createdate']
            })
          }).then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      meetingIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/meetings/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: meetingIds.map(id => ({ id })),
              properties: ['hs_meeting_title', 'hs_meeting_body', 'hs_timestamp', 'hubspot_owner_id', 'hs_createdate']
            })
          }).then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] })
    ]);

    const stripHtml = (html) => (html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

    // 3. Resolve true human deal creator & attribution
    const srcInfo = sourcesMap[idStr] || null;
    const dealDesc = deal?.properties?.description || '';
    const dealLeadSource = deal?.properties?.lead_source || '';

    let creatorName = srcInfo?.created_by || null;
    let creatorEmail = srcInfo?.created_by_email || null;
    let leadSource = srcInfo?.source || dealLeadSource || null;

    // Check deal description if not in Postgres map
    if (!creatorName && dealDesc) {
      const descMatch = dealDesc.match(/Created by ([^(]+) \(([^)]+)\) via/i);
      if (descMatch) {
        creatorName = descMatch[1].trim();
        creatorEmail = descMatch[2].trim();
        leadSource = leadSource || 'Admin Dashboard';
      }
    }

    // Check creation notes if still unresolved
    if (!creatorName) {
      for (const n of notesData.results || []) {
        const bodyText = n.properties?.hs_note_body || '';
        const noteMatch = bodyText.match(/(?:Created By|Creator):\s*([^\n\r•(]+)/i);
        if (noteMatch && noteMatch[1]?.trim()) {
          creatorName = noteMatch[1].trim();
          const emailMatch = bodyText.match(/\(([^)]+@[^)]+)\)/);
          if (emailMatch) creatorEmail = emailMatch[1].trim();
          break;
        }
      }
    }

    if (!creatorName) {
      if (leadSource === 'Website Form' || (dealLeadSource || '').toLowerCase().includes('website')) {
        creatorName = 'Public Lead Form';
      } else {
        creatorName = 'HubSpot CRM';
      }
    }

    const isLocalBridgeDeal = Boolean(
      srcInfo?.created_by_user_id ||
      leadSource === 'Admin Dashboard' ||
      leadSource === 'Bridge Portal' ||
      (dealDesc && dealDesc.toLowerCase().includes('via admin dashboard')) ||
      (dealDesc && dealDesc.toLowerCase().includes('local form bridge')) ||
      (creatorName && creatorName !== 'HubSpot CRM' && creatorName !== 'Public Lead Form')
    );

    const activities = [];

    // (A) Tasks
    for (const t of tasksData.results || []) {
      const p = t.properties || {};
      const isCompleted = (p.hs_task_status || '').toUpperCase() === 'COMPLETED';
      let taskType = 'To-do';
      if (p.hs_task_type === 'CALL') taskType = 'Call';
      else if (p.hs_task_type === 'EMAIL') taskType = 'Email';
      else if (p.hs_task_type === 'TODO') taskType = 'To-do';
      else if (p.hs_task_type) taskType = p.hs_task_type;

      activities.push({
        id: `task_${t.id}`,
        type: 'task',
        title: p.hs_task_subject || 'Task',
        body: stripHtml(p.hs_task_body),
        rawBody: p.hs_task_body || '',
        status: isCompleted ? 'COMPLETED' : 'NOT_STARTED',
        priority: (p.hs_task_priority || 'NONE').toUpperCase(),
        taskType,
        queue: 'Upwork follow-ups',
        dueDate: p.hs_timestamp || t.createdAt || p.hs_createdate,
        timestamp: p.hs_timestamp || t.createdAt || p.hs_createdate,
        completionDate: p.hs_task_completion_date || null,
        ownerId: p.hubspot_owner_id || null,
        dealName: deal?.properties?.dealname || '',
        source: 'HubSpot Task'
      });
    }

    // (B) Notes with dynamic author resolution
    for (const n of notesData.results || []) {
      const p = n.properties || {};
      const rawText = p.hs_note_body || '';
      
      let noteAuthor = null;
      const authorMatch = rawText.match(/(?:Created By|Editor|Assigned By|Cleared By|Added by|Updated by):\s*([^\n\r•(]+)/i);
      if (authorMatch && authorMatch[1]?.trim()) {
        noteAuthor = authorMatch[1].trim();
      } else if (rawText.includes('Deal Created via Local Form Bridge') || rawText.includes('via Admin Dashboard')) {
        noteAuthor = creatorName;
      }

      activities.push({
        id: `note_${n.id}`,
        type: 'note',
        title: 'Note',
        body: stripHtml(rawText),
        rawBody: rawText,
        timestamp: p.hs_timestamp || n.createdAt || p.hs_createdate,
        ownerId: p.hubspot_owner_id || null,
        authorName: noteAuthor || null,
        source: 'HubSpot Note'
      });
    }

    // (C) Emails
    for (const e of emailsData.results || []) {
      const p = e.properties || {};
      activities.push({
        id: `email_${e.id}`,
        type: 'email',
        title: p.hs_email_subject || 'Email',
        body: stripHtml(p.hs_email_text),
        timestamp: p.hs_timestamp || e.createdAt,
        ownerId: p.hubspot_owner_id || null,
        source: 'HubSpot Email'
      });
    }

    // (D) Calls
    for (const c of callsData.results || []) {
      const p = c.properties || {};
      activities.push({
        id: `call_${c.id}`,
        type: 'call',
        title: p.hs_call_title || 'Call',
        body: stripHtml(p.hs_call_body),
        status: p.hs_call_status || null,
        timestamp: p.hs_timestamp || c.createdAt,
        ownerId: p.hubspot_owner_id || null,
        source: 'HubSpot Call'
      });
    }

    // (E) Meetings
    for (const m of meetingsData.results || []) {
      const p = m.properties || {};
      activities.push({
        id: `meeting_${m.id}`,
        type: 'meeting',
        title: p.hs_meeting_title || 'Meeting',
        body: stripHtml(p.hs_meeting_body),
        timestamp: p.hs_timestamp || m.createdAt,
        ownerId: p.hubspot_owner_id || null,
        source: 'HubSpot Meeting'
      });
    }

    // (F) Stage History Changes with human author attribution
    if (deal?.propertiesWithHistory?.dealstage) {
      const stageHistory = [...deal.propertiesWithHistory.dealstage].sort((a, b) => 
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
      );
      
      const dealCreatedAtMs = new Date(deal?.properties?.createdate || 0).getTime();

      for (let i = 0; i < stageHistory.length; i++) {
        const h = stageHistory[i];
        const hTimeMs = new Date(h.timestamp).getTime();
        // Initial stage set at deal creation by portal user
        const isInitialCreationStage = (i === 0) || Math.abs(hTimeMs - dealCreatedAtMs) < 60000;

        let stageAuthor = null;
        if (isInitialCreationStage && isLocalBridgeDeal && creatorName) {
          stageAuthor = creatorName;
        } else {
          // Check if an update note matches this change
          const matchingNote = (notesData.results || []).find(n => {
            const nBody = n.properties?.hs_note_body || '';
            const nTime = new Date(n.properties?.hs_timestamp || n.createdAt || 0).getTime();
            return Math.abs(nTime - hTimeMs) < 120000 && nBody.includes('Updated via Admin Dashboard') && nBody.includes('Stage');
          });
          if (matchingNote) {
            const mMatch = (matchingNote.properties?.hs_note_body || '').match(/Editor:\s*([^\n\r•(]+)/i);
            if (mMatch && mMatch[1]?.trim()) {
              stageAuthor = mMatch[1].trim();
            }
          }
        }

        activities.push({
          id: `stage_${h.timestamp}_${h.value}`,
          type: 'stage_change',
          title: 'Deal Activity',
          stageId: h.value,
          stageName: resolveStageName(h.value) || h.value,
          timestamp: h.timestamp,
          updatedBy: h.updatedByUserId ? String(h.updatedByUserId) : null,
          authorName: stageAuthor || null,
          source: 'Deal Pipeline'
        });
      }
    }

    // (G) Deal Creation Event with human creator attribution
    if (deal?.properties?.createdate) {
      let createdBody = 'This deal was created';
      if (isLocalBridgeDeal && creatorName) {
        createdBody = `This deal was created by ${creatorName}`;
      } else if (creatorName === 'Public Lead Form') {
        createdBody = `This deal was created via Public Lead Form`;
      } else {
        createdBody = `This deal was created in HubSpot CRM`;
      }

      activities.push({
        id: `created_${deal.id}`,
        type: 'created',
        title: 'Created',
        body: createdBody,
        dealName: deal.properties.dealname,
        timestamp: deal.properties.createdate,
        ownerId: deal.properties.hubspot_owner_id || null,
        creatorName: creatorName || 'HubSpot CRM',
        creatorEmail: creatorEmail || null,
        source: isLocalBridgeDeal ? 'Local Form Bridge' : 'HubSpot CRM'
      });
    }

    // 4. Attach resolved ownerName across activities and format associated objects
    for (const act of activities) {
      if (!act.ownerName && act.ownerId) {
        act.ownerName = resolveOwnerById(act.ownerId);
      }
      if (!act.authorName && act.updatedBy) {
        act.authorName = resolveOwnerById(act.updatedBy);
      }
    }

    const associatedContacts = (contactsData.results || []).map(c => {
      const p = c.properties || {};
      return {
        id: String(c.id),
        name: [p.firstname, p.lastname].filter(Boolean).join(' ') || p.email || 'Unnamed Contact',
        firstName: p.firstname || '',
        lastName: p.lastname || '',
        email: p.email || '',
        phone: p.phone || '',
        jobTitle: p.jobtitle || '',
        lifecycleStage: p.lifecyclestage || '',
        leadStatus: p.hs_lead_status || ''
      };
    });

    const associatedCompanies = (companiesData.results || []).map(comp => {
      const p = comp.properties || {};
      return {
        id: String(comp.id),
        name: p.name || p.domain || 'Unnamed Company',
        domain: p.domain || '',
        industry: p.industry || '',
        type: p.type || ''
      };
    });

    // 5. Sort descending (newest activity first)
    activities.sort((a, b) => {
      const timeA = new Date(a.timestamp || 0).getTime();
      const timeB = new Date(b.timestamp || 0).getTime();
      return timeB - timeA;
    });

    return {
      dealId: idStr,
      dealName: deal?.properties?.dealname || '',
      pipeline: deal?.properties?.pipeline || '',
      dealstage: deal?.properties?.dealstage || '',
      ownerId: deal?.properties?.hubspot_owner_id || '',
      ownerName: resolveOwnerById(deal?.properties?.hubspot_owner_id) || '',
      lastContacted: deal?.properties?.notes_last_contacted || null,
      creatorName: creatorName || '',
      creatorEmail: creatorEmail || '',
      leadSource: leadSource || '',
      isLocalBridge: isLocalBridgeDeal,
      associatedContacts,
      associatedCompanies,
      activities,
      totalCount: activities.length
    };
  } catch (err) {
    console.error(`🔥 [DealActivities] Failed to load activities for deal ${dealId}:`, err);
    throw err;
  }
}
