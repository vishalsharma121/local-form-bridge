import { getHubSpotToken } from './hubspot.js';
import { getLeadSourcesMap } from './leadSourceTracker.js';

/**
 * Fetches all engagements and historical activities for a specific HubSpot Company:
 * - Tasks (with status: COMPLETED, NOT_STARTED, body, timestamp)
 * - Notes (with body text, timestamp, resolved human author)
 * - Creation Event (with resolved portal creator / lead source)
 * - Calls, Meetings, Emails (if any)
 */
export async function getCompanyActivities(companyId) {
  const token = getHubSpotToken();
  if (!token) throw new Error('HubSpot token not configured');

  const headers = { 
    Authorization: `Bearer ${token}`, 
    'Content-Type': 'application/json' 
  };

  const idStr = String(companyId).trim();

  try {
    // 1. Fetch company properties and associations concurrently
    const [compRes, sourcesMap, notesAssoc, tasksAssoc, emailsAssoc, callsAssoc, meetingsAssoc] = await Promise.all([
      fetch(
        `https://api.hubapi.com/crm/v3/objects/companies/${idStr}?properties=name,domain,hubspot_owner_id,industry,type,city,state,zip,numberofemployees,annualrevenue,timezone,description,linkedin_company_page,lead_source,createdate`,
        { headers }
      ),
      getLeadSourcesMap().catch(() => ({})),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/notes`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/tasks`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/emails`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/calls`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/meetings`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] }))
    ]);

    const comp = compRes.ok ? await compRes.json() : null;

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

    // 3. Resolve true human company creator & attribution
    const srcInfo = sourcesMap[idStr] || null;
    const compDesc = comp?.properties?.description || '';
    const compLeadSource = comp?.properties?.lead_source || '';

    let creatorName = srcInfo?.created_by || null;
    let creatorEmail = srcInfo?.created_by_email || null;
    let leadSource = srcInfo?.source || compLeadSource || null;

    if (!creatorName && compDesc) {
      const descMatch = compDesc.match(/Created by ([^(]+) \(([^)]+)\) via/i);
      if (descMatch) {
        creatorName = descMatch[1].trim();
        creatorEmail = descMatch[2].trim();
        leadSource = leadSource || 'Admin Dashboard';
      }
    }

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
      creatorName = 'HubSpot CRM';
    }

    const isLocalBridge = Boolean(
      srcInfo?.created_by_user_id ||
      leadSource === 'Admin Dashboard' ||
      leadSource === 'Bridge Portal' ||
      (compDesc && compDesc.toLowerCase().includes('via admin dashboard')) ||
      (compDesc && compDesc.toLowerCase().includes('local form bridge')) ||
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
        dueDate: p.hs_timestamp || t.createdAt || p.hs_createdate,
        timestamp: p.hs_timestamp || t.createdAt || p.hs_createdate,
        completionDate: p.hs_task_completion_date || null,
        ownerId: p.hubspot_owner_id || null,
        companyName: comp?.properties?.name || comp?.properties?.domain || '',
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
      } else if (rawText.includes('Company Created via Local Form Bridge') || rawText.includes('via Admin Dashboard')) {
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

    // (F) Creation Event
    if (comp?.properties?.createdate) {
      let createdBody = 'This company was created';
      if (isLocalBridge && creatorName) {
        createdBody = `This company was created by ${creatorName}`;
      } else {
        createdBody = `This company was created in HubSpot CRM`;
      }

      activities.push({
        id: `created_${comp.id}`,
        type: 'created',
        title: 'Created',
        body: createdBody,
        companyName: comp.properties.name || comp.properties.domain,
        timestamp: comp.properties.createdate,
        ownerId: comp.properties.hubspot_owner_id || null,
        creatorName: creatorName || 'HubSpot CRM',
        creatorEmail: creatorEmail || null,
        source: isLocalBridge ? 'Local Form Bridge' : 'HubSpot CRM'
      });
    }

    // Sort descending
    activities.sort((a, b) => {
      const timeA = new Date(a.timestamp || 0).getTime();
      const timeB = new Date(b.timestamp || 0).getTime();
      return timeB - timeA;
    });

    return {
      companyId: idStr,
      companyName: comp?.properties?.name || comp?.properties?.domain || '',
      domain: comp?.properties?.domain || '',
      creatorName: creatorName || '',
      creatorEmail: creatorEmail || '',
      leadSource: leadSource || '',
      isLocalBridge,
      activities,
      totalCount: activities.length
    };
  } catch (err) {
    console.error(`🔥 [CompanyActivities] Failed to load activities for company ${companyId}:`, err);
    throw err;
  }
}
