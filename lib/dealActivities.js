import { getHubSpotToken } from './hubspot.js';
import { getLeadSourcesMap } from './leadSourceTracker.js';
import { resolveStageName } from './stageResolver.js';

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
    // Concurrently fetch sourcesMap from Postgres and all activity associations
    const [dealRes, sourcesMap, notesAssoc, tasksAssoc, emailsAssoc, callsAssoc, meetingsAssoc] = await Promise.all([
      fetch(
        `https://api.hubapi.com/crm/v3/objects/deals/${idStr}?properties=dealname,dealstage,amount,createdate,hubspot_owner_id,deal_handled_by,pipeline,description,lead_source&propertiesWithHistory=dealstage,amount`,
        { headers }
      ),
      getLeadSourcesMap().catch(() => ({})),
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

    const noteIds = (notesAssoc.results || []).map(r => String(r.toObjectId));
    const taskIds = (tasksAssoc.results || []).map(r => String(r.toObjectId));
    const emailIds = (emailsAssoc.results || []).map(r => String(r.toObjectId));
    const callIds = (callsAssoc.results || []).map(r => String(r.toObjectId));
    const meetingIds = (meetingsAssoc.results || []).map(r => String(r.toObjectId));

    // 2. Batch read details for each engagement type
    const [notesData, tasksData, emailsData, callsData, meetingsData] = await Promise.all([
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

    // 4. Sort descending (newest activity first)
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
      creatorName: creatorName || '',
      creatorEmail: creatorEmail || '',
      leadSource: leadSource || '',
      isLocalBridge: isLocalBridgeDeal,
      activities,
      totalCount: activities.length
    };
  } catch (err) {
    console.error(`🔥 [DealActivities] Failed to load activities for deal ${dealId}:`, err);
    throw err;
  }
}
