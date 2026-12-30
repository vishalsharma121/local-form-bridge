import { getHubSpotToken } from './hubspot.js';
import { getLeadSourcesMap } from './leadSourceTracker.js';
import { getAllHubSpotOwners, formatHubSpotOwnerName } from './hubspotOwners.js';

/**
 * Fetches live engagements, associated companies, associated deals, and property history
 * for a specific HubSpot Contact.
 */
export async function getContactActivities(contactId) {
  const token = getHubSpotToken();
  if (!token) throw new Error('HubSpot token not configured');

  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };

  const idStr = String(contactId).trim();

  try {
    const [
      contactRes,
      sourcesMap,
      ownersBundle,
      companiesAssoc,
      dealsAssoc,
      notesAssoc,
      tasksAssoc,
      emailsAssoc,
      callsAssoc,
      meetingsAssoc
    ] = await Promise.all([
      fetch(
        `https://api.hubapi.com/crm/v3/objects/contacts/${idStr}?properties=firstname,lastname,email,phone,jobtitle,lifecyclestage,hs_lead_status,hubspot_owner_id,createdate,notes_last_contacted,lead_source,description&propertiesWithHistory=lifecyclestage,hs_lead_status`,
        { headers }
      ),
      getLeadSourcesMap().catch(() => ({})),
      getAllHubSpotOwners().catch(() => ({ active: [], archived: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/contacts/${idStr}/associations/companies`, { headers })
        .then(r => (r.ok ? r.json() : { results: [] }))
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/contacts/${idStr}/associations/deals`, { headers })
        .then(r => (r.ok ? r.json() : { results: [] }))
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/contacts/${idStr}/associations/notes`, { headers })
        .then(r => (r.ok ? r.json() : { results: [] }))
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/contacts/${idStr}/associations/tasks`, { headers })
        .then(r => (r.ok ? r.json() : { results: [] }))
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/contacts/${idStr}/associations/emails`, { headers })
        .then(r => (r.ok ? r.json() : { results: [] }))
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/contacts/${idStr}/associations/calls`, { headers })
        .then(r => (r.ok ? r.json() : { results: [] }))
        .catch(() => ({ results: [] })),
      fetch(`https://api.hubapi.com/crm/v4/objects/contacts/${idStr}/associations/meetings`, { headers })
        .then(r => (r.ok ? r.json() : { results: [] }))
        .catch(() => ({ results: [] }))
    ]);

    const contact = contactRes.ok ? await contactRes.json() : null;
    const allOwners = [...(ownersBundle.active || []), ...(ownersBundle.archived || [])];
    const resolveOwnerById = (oid) => {
      if (!oid) return null;
      const k = String(oid).trim();
      const found = allOwners.find(o => String(o.id) === k || (o.userId && String(o.userId) === k));
      return found ? formatHubSpotOwnerName(found) : null;
    };

    const companyIds = [...new Set((companiesAssoc.results || []).map(r => String(r.toObjectId)))].slice(0, 25);
    const dealIds = [...new Set((dealsAssoc.results || []).map(r => String(r.toObjectId)))].slice(0, 50);
    const noteIds = (notesAssoc.results || []).map(r => String(r.toObjectId));
    const taskIds = (tasksAssoc.results || []).map(r => String(r.toObjectId));
    const emailIds = (emailsAssoc.results || []).map(r => String(r.toObjectId));
    const callIds = (callsAssoc.results || []).map(r => String(r.toObjectId));
    const meetingIds = (meetingsAssoc.results || []).map(r => String(r.toObjectId));

    const [companiesData, dealsData, notesData, tasksData, emailsData, callsData, meetingsData] = await Promise.all([
      companyIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/companies/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: companyIds.map(id => ({ id })),
              properties: ['name', 'domain', 'industry', 'type']
            })
          }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      dealIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/deals/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: dealIds.map(id => ({ id })),
              properties: ['dealname', 'amount', 'pipeline', 'dealstage', 'closedate', 'hubspot_owner_id']
            })
          }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      noteIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/notes/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: noteIds.map(id => ({ id })),
              properties: ['hs_note_body', 'hs_timestamp', 'hubspot_owner_id', 'hs_createdate']
            })
          }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      taskIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/tasks/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: taskIds.map(id => ({ id })),
              properties: ['hs_task_subject', 'hs_task_body', 'hs_task_status', 'hs_task_priority', 'hs_task_type', 'hs_timestamp', 'hs_task_completion_date', 'hubspot_owner_id', 'hs_createdate']
            })
          }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      emailIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/emails/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: emailIds.map(id => ({ id })),
              properties: ['hs_email_subject', 'hs_email_text', 'hs_timestamp', 'hubspot_owner_id', 'hs_createdate']
            })
          }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      callIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/calls/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: callIds.map(id => ({ id })),
              properties: ['hs_call_title', 'hs_call_body', 'hs_call_status', 'hs_timestamp', 'hubspot_owner_id', 'hs_createdate']
            })
          }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] }),

      meetingIds.length > 0
        ? fetch('https://api.hubapi.com/crm/v3/objects/meetings/batch/read', {
            method: 'POST',
            headers,
            body: JSON.stringify({
              inputs: meetingIds.map(id => ({ id })),
              properties: ['hs_meeting_title', 'hs_meeting_body', 'hs_timestamp', 'hubspot_owner_id', 'hs_createdate']
            })
          }).then(r => (r.ok ? r.json() : { results: [] })).catch(() => ({ results: [] }))
        : Promise.resolve({ results: [] })
    ]);

    const stripHtml = (html) => (html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const srcInfo = sourcesMap[idStr] || null;
    const creatorName = srcInfo?.created_by || (srcInfo?.source === 'Website Form' ? 'Public Lead Form' : 'HubSpot CRM');
    const leadSource = srcInfo?.source || contact?.properties?.lead_source || 'HubSpot Direct';

    const activities = [];

    for (const t of tasksData.results || []) {
      const p = t.properties || {};
      activities.push({
        id: `task_${t.id}`,
        type: 'task',
        title: p.hs_task_subject || 'Task',
        body: stripHtml(p.hs_task_body),
        status: (p.hs_task_status || '').toUpperCase() === 'COMPLETED' ? 'COMPLETED' : 'NOT_STARTED',
        priority: (p.hs_task_priority || 'NONE').toUpperCase(),
        taskType: p.hs_task_type || 'TODO',
        dueDate: p.hs_timestamp || t.createdAt || p.hs_createdate,
        timestamp: p.hs_timestamp || t.createdAt || p.hs_createdate,
        completionDate: p.hs_task_completion_date || null,
        ownerId: p.hubspot_owner_id || null,
        ownerName: resolveOwnerById(p.hubspot_owner_id) || null,
        source: 'HubSpot Task'
      });
    }

    for (const n of notesData.results || []) {
      const p = n.properties || {};
      const rawText = p.hs_note_body || '';
      const authorMatch = rawText.match(/(?:Created By|Editor|Assigned By|Added by|Updated by):\s*([^\n\r•(]+)/i);
      activities.push({
        id: `note_${n.id}`,
        type: 'note',
        title: 'Note',
        body: stripHtml(rawText),
        timestamp: p.hs_timestamp || n.createdAt || p.hs_createdate,
        ownerId: p.hubspot_owner_id || null,
        ownerName: resolveOwnerById(p.hubspot_owner_id) || null,
        authorName: authorMatch?.[1]?.trim() || null,
        source: 'HubSpot Note'
      });
    }

    for (const e of emailsData.results || []) {
      const p = e.properties || {};
      activities.push({
        id: `email_${e.id}`,
        type: 'email',
        title: p.hs_email_subject || 'Email',
        body: stripHtml(p.hs_email_text),
        timestamp: p.hs_timestamp || e.createdAt || p.hs_createdate,
        ownerId: p.hubspot_owner_id || null,
        ownerName: resolveOwnerById(p.hubspot_owner_id) || null,
        source: 'HubSpot Email'
      });
    }

    for (const c of callsData.results || []) {
      const p = c.properties || {};
      activities.push({
        id: `call_${c.id}`,
        type: 'call',
        title: p.hs_call_title || 'Call',
        body: stripHtml(p.hs_call_body),
        status: p.hs_call_status || null,
        timestamp: p.hs_timestamp || c.createdAt || p.hs_createdate,
        ownerId: p.hubspot_owner_id || null,
        ownerName: resolveOwnerById(p.hubspot_owner_id) || null,
        source: 'HubSpot Call'
      });
    }

    for (const m of meetingsData.results || []) {
      const p = m.properties || {};
      activities.push({
        id: `meeting_${m.id}`,
        type: 'meeting',
        title: p.hs_meeting_title || 'Meeting',
        body: stripHtml(p.hs_meeting_body),
        timestamp: p.hs_timestamp || m.createdAt || p.hs_createdate,
        ownerId: p.hubspot_owner_id || null,
        ownerName: resolveOwnerById(p.hubspot_owner_id) || null,
        source: 'HubSpot Meeting'
      });
    }

    if (contact?.propertiesWithHistory?.lifecyclestage) {
      for (const h of contact.propertiesWithHistory.lifecyclestage) {
        activities.push({
          id: `lifecycle_${h.timestamp}_${h.value}`,
          type: 'stage_change',
          title: 'Lifecycle Updated',
          stageName: h.value,
          body: `Lifecycle stage updated to "${h.value}"`,
          timestamp: h.timestamp,
          authorName: h.updatedByUserId ? resolveOwnerById(h.updatedByUserId) : null,
          source: 'HubSpot CRM'
        });
      }
    }

    if (contact?.properties?.createdate) {
      const fullName = [contact.properties.firstname, contact.properties.lastname].filter(Boolean).join(' ') || contact.properties.email || 'Contact';
      activities.push({
        id: `created_${contact.id}`,
        type: 'created',
        title: 'Created',
        body: `${fullName} was created (${creatorName})`,
        timestamp: contact.properties.createdate,
        ownerId: contact.properties.hubspot_owner_id || null,
        ownerName: resolveOwnerById(contact.properties.hubspot_owner_id) || null,
        creatorName,
        source: leadSource
      });
    }

    activities.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

    const associatedCompanies = (companiesData.results || []).map(comp => ({
      id: String(comp.id),
      name: comp.properties?.name || comp.properties?.domain || 'Unnamed Company',
      domain: comp.properties?.domain || '',
      industry: comp.properties?.industry || '',
      type: comp.properties?.type || ''
    }));

    const associatedDeals = (dealsData.results || []).map(d => ({
      id: String(d.id),
      name: d.properties?.dealname || 'Unnamed Deal',
      amount: Number(d.properties?.amount || 0),
      pipeline: d.properties?.pipeline || '',
      stage: d.properties?.dealstage || '',
      closeDate: d.properties?.closedate || null,
      ownerId: d.properties?.hubspot_owner_id || null
    }));

    return {
      contactId: idStr,
      ownerId: contact?.properties?.hubspot_owner_id || '',
      ownerName: resolveOwnerById(contact?.properties?.hubspot_owner_id) || '',
      lastContacted: contact?.properties?.notes_last_contacted || null,
      creatorName,
      leadSource,
      associatedCompanies,
      associatedDeals,
      activities,
      totalCount: activities.length
    };
  } catch (err) {
    console.error(`🔥 [ContactActivities] Failed to load activities for contact ${contactId}:`, err);
    throw err;
  }
}
