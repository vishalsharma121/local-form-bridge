import { getHubSpotToken } from './hubspot.js';
import { getLeadSourcesMap } from './leadSourceTracker.js';

/**
 * Fetches all engagements, associated contacts, associated deals, and historical activities for a specific HubSpot Company:
 * - Associated Contacts (with name, email, phone, job title, lifecycle stage)
 * - Associated Deals (with deal name, amount, pipeline, stage, close date)
 * - Emails (with resolved recipient contact name, email, job title, timestamp, sent status)
 * - Tasks (with status: COMPLETED, NOT_STARTED, body, timestamp, priority)
 * - Notes (with body text, timestamp, resolved human author)
 * - Calls, Meetings (if any)
 * - Creation Event (with resolved portal creator / lead source)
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
    // 1. Fetch company properties, associations, and legacy engagements concurrently
    const [
      compRes,
      sourcesMap,
      contactsAssoc,
      dealsAssoc,
      notesAssoc,
      tasksAssoc,
      callsAssoc,
      meetingsAssoc,
      legacyEngRes
    ] = await Promise.all([
      fetch(
        `https://api.hubapi.com/crm/v3/objects/companies/${idStr}?properties=name,domain,hubspot_owner_id,industry,type,city,state,zip,country,numberofemployees,annualrevenue,timezone,description,linkedin_company_page,lead_source,createdate,lifecyclestage,hs_lead_status,notes_last_contacted`,
        { headers }
      ),
      getLeadSourcesMap().catch(() => ({})),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/contacts`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/deals`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/notes`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/tasks`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/calls`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/companies/${idStr}/associations/meetings`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/engagements/v1/engagements/associated/company/${idStr}/paged?limit=100`, { headers })
        .then(r => r.ok ? r.json() : { results: [] })
        .catch(() => ({ results: [] }))
    ]);

    const comp = compRes.ok ? await compRes.json() : null;

    const contactIds = (contactsAssoc.results || []).map(r => String(r.toObjectId));
    const dealIds = (dealsAssoc.results || []).map(r => String(r.toObjectId));
    const noteIds = (notesAssoc.results || []).map(r => String(r.toObjectId));
    const taskIds = (tasksAssoc.results || []).map(r => String(r.toObjectId));
    const callIds = (callsAssoc.results || []).map(r => String(r.toObjectId));
    const meetingIds = (meetingsAssoc.results || []).map(r => String(r.toObjectId));

    // 2. Batch read details for associated contacts, deals, notes, tasks, calls, meetings
    const [
      contactsData,
      dealsData,
      notesData,
      tasksData,
      callsData,
      meetingsData
    ] = await Promise.all([
      contactIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/contacts/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: contactIds.map(id => ({ id })),
              properties: ['firstname', 'lastname', 'email', 'phone', 'jobtitle', 'company', 'lifecyclestage', 'hs_lead_status']
            })
          }).then(r => r.ok ? r.json() : { results: [] }).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      dealIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/deals/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: dealIds.map(id => ({ id })),
              properties: ['dealname', 'amount', 'pipeline', 'dealstage', 'closedate', 'hubspot_owner_id']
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

    // Build map of contacts
    const contactsById = {};
    const associatedContacts = (contactsData.results || []).map(c => {
      const p = c.properties || {};
      const fullName = [p.firstname, p.lastname].filter(Boolean).join(' ') || 'Unnamed Contact';
      const contactObj = {
        id: String(c.id),
        name: fullName,
        firstName: p.firstname || '',
        lastName: p.lastname || '',
        email: p.email || '',
        phone: p.phone || '',
        jobTitle: p.jobtitle || '',
        lifecycleStage: p.lifecyclestage || '',
        leadStatus: p.hs_lead_status || '',
        createdAt: c.createdAt || p.createdate || null
      };
      contactsById[String(c.id)] = contactObj;
      return contactObj;
    });

    // Build associated deals
    const associatedDeals = (dealsData.results || []).map(d => {
      const p = d.properties || {};
      return {
        id: String(d.id),
        name: p.dealname || 'Unnamed Deal',
        amount: Number(p.amount || 0),
        pipeline: p.pipeline || '',
        stage: p.dealstage || '',
        closeDate: p.closedate || null,
        ownerId: p.hubspot_owner_id || null
      };
    });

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
    const seenEngagementIds = new Set();

    // (A) Tasks from v3
    for (const t of tasksData.results || []) {
      const p = t.properties || {};
      seenEngagementIds.add(String(t.id));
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

    // (B) Notes from v3 with dynamic author resolution
    for (const n of notesData.results || []) {
      const p = n.properties || {};
      seenEngagementIds.add(String(n.id));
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

    // (C) Calls from v3
    for (const c of callsData.results || []) {
      const p = c.properties || {};
      seenEngagementIds.add(String(c.id));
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

    // (D) Meetings from v3
    for (const m of meetingsData.results || []) {
      const p = m.properties || {};
      seenEngagementIds.add(String(m.id));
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

    // (E) Engagements from Legacy v1 (Emails, Calls, Tasks, Meetings, Notes)
    for (const item of (legacyEngRes.results || [])) {
      const eng = item.engagement || {};
      const meta = item.metadata || {};
      const engId = String(eng.id);
      if (!engId || seenEngagementIds.has(engId)) continue;
      seenEngagementIds.add(engId);

      const typeLower = (eng.type || '').toLowerCase();
      const timestamp = eng.timestamp || eng.createdAt;

      // Find recipient contact among associated contactIds
      const assocContactIds = (item.associations?.contactIds || []).map(String);
      let matchedContact = null;
      for (const cId of assocContactIds) {
        if (contactsById[cId]) {
          matchedContact = contactsById[cId];
          break;
        }
      }

      if (typeLower === 'email') {
        const recipientName = matchedContact?.name || '';
        const recipientEmail = matchedContact?.email || '';
        const recipientJobTitle = matchedContact?.jobTitle || '';

        let emailTitle = 'Email';
        if (recipientName) {
          emailTitle = `Email to ${recipientName}`;
        }

        let emailBody = '';
        if (meta.html && !meta.html.includes('redacted')) {
          emailBody = stripHtml(meta.html);
        } else if (recipientName) {
          emailBody = `Sales email sent to ${recipientName}${recipientEmail ? ` (${recipientEmail})` : ''}${recipientJobTitle ? ` • ${recipientJobTitle}` : ''}`;
        } else {
          emailBody = 'Sales email activity tracked in HubSpot CRM';
        }

        activities.push({
          id: `email_${engId}`,
          type: 'email',
          title: emailTitle,
          body: emailBody,
          recipientName,
          recipientEmail,
          recipientJobTitle,
          status: 'Sent',
          timestamp,
          ownerId: (item.associations?.ownerIds || [])[0] || null,
          source: 'HubSpot Email'
        });
      } else if (typeLower === 'call') {
        activities.push({
          id: `call_${engId}`,
          type: 'call',
          title: meta.title || 'Call',
          body: stripHtml(meta.body || meta.html),
          status: meta.status || 'COMPLETED',
          timestamp,
          ownerId: (item.associations?.ownerIds || [])[0] || null,
          source: 'HubSpot Call'
        });
      } else if (typeLower === 'meeting') {
        activities.push({
          id: `meeting_${engId}`,
          type: 'meeting',
          title: meta.title || 'Meeting',
          body: stripHtml(meta.body || meta.html),
          timestamp,
          ownerId: (item.associations?.ownerIds || [])[0] || null,
          source: 'HubSpot Meeting'
        });
      } else if (typeLower === 'note') {
        activities.push({
          id: `note_${engId}`,
          type: 'note',
          title: 'Note',
          body: stripHtml(meta.body || meta.html),
          timestamp,
          ownerId: (item.associations?.ownerIds || [])[0] || null,
          authorName: creatorName,
          source: 'HubSpot Note'
        });
      } else if (typeLower === 'task') {
        const isCompleted = (meta.status || '').toUpperCase() === 'COMPLETED';
        activities.push({
          id: `task_${engId}`,
          type: 'task',
          title: meta.subject || 'Task',
          body: stripHtml(meta.body),
          status: isCompleted ? 'COMPLETED' : 'NOT_STARTED',
          priority: 'NONE',
          taskType: 'To-do',
          dueDate: timestamp,
          timestamp,
          ownerId: (item.associations?.ownerIds || [])[0] || null,
          source: 'HubSpot Task'
        });
      }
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

    // Sort descending chronologically
    activities.sort((a, b) => {
      const timeA = new Date(a.timestamp || 0).getTime();
      const timeB = new Date(b.timestamp || 0).getTime();
      return timeB - timeA;
    });

    return {
      companyId: idStr,
      companyName: comp?.properties?.name || comp?.properties?.domain || '',
      domain: comp?.properties?.domain || '',
      city: comp?.properties?.city || '',
      state: comp?.properties?.state || '',
      zip: comp?.properties?.zip || '',
      country: comp?.properties?.country || '',
      industry: comp?.properties?.industry || '',
      type: comp?.properties?.type || '',
      numberOfEmployees: comp?.properties?.numberofemployees || '',
      annualRevenue: comp?.properties?.annualrevenue || '',
      timezone: comp?.properties?.timezone || '',
      description: comp?.properties?.description || '',
      linkedinCompanyPage: comp?.properties?.linkedin_company_page || '',
      lifecycleStage: comp?.properties?.lifecyclestage || 'Lead',
      leadStatus: comp?.properties?.hs_lead_status || '',
      lastContacted: comp?.properties?.notes_last_contacted || null,
      creatorName: creatorName || '',
      creatorEmail: creatorEmail || '',
      leadSource: leadSource || '',
      isLocalBridge,
      associatedContacts,
      associatedDeals,
      activities,
      totalCount: activities.length
    };
  } catch (err) {
    console.error(`🔥 [CompanyActivities] Failed to load activities for company ${companyId}:`, err);
    throw err;
  }
}
