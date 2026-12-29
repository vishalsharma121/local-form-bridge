import { getAppSetting, setAppSetting } from './appSettings.js';
import { hubspotFetchWithRetry } from './hubspot.js';
import { resolveStageName } from './stageResolver.js';
import { resolveValidHubSpotOwnerId } from './hubspotOwners.js';
import { saveTaskRecurrence } from './taskRecurrence.js';
import { recordLeadSource } from './leadSourceTracker.js';
import { logSyncActivity } from './activityLogger.js';

export const PLAYBOOKS_SETTINGS_KEY = 'stage_task_playbooks';

export const DEFAULT_STAGE_PLAYBOOKS = [
  {
    id: 'pb-onboarding',
    enabled: true,
    stageMatch: 'Onboarding',
    subjectTemplate: 'Onboard new client: {{dealname}}',
    bodyTemplate: 'Confirm contact details, gather project assets, and send kickoff summary.',
    dueBusinessDays: 1,
    priority: 'HIGH',
    queueName: 'Client delivery',
    repeatEnabled: false,
    repeatCount: 1,
    repeatUnit: 'WEEKS'
  },
  {
    id: 'pb-closed-won',
    enabled: false,
    stageMatch: 'Closed Won',
    subjectTemplate: 'Weekly client check-in: {{dealname}}',
    bodyTemplate: 'Send progress update and confirm next milestone with client.',
    dueBusinessDays: 3,
    priority: 'MEDIUM',
    queueName: 'Client delivery',
    repeatEnabled: true,
    repeatCount: 1,
    repeatUnit: 'WEEKS'
  }
];

export function computeBusinessDaysDueIso(businessDays = 1) {
  const days = Math.max(0, Math.min(60, parseInt(businessDays, 10) || 1));
  const d = new Date();
  let added = 0;
  while (added < days) {
    d.setUTCDate(d.getUTCDate() + 1);
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) added++;
  }
  d.setUTCHours(13, 0, 0, 0); // 8:00 AM EST / 13:00 UTC business start
  return d.toISOString();
}

export function renderPlaybookSubject(template = '', dealName = '') {
  const base = String(template || 'Follow up: {{dealname}}');
  const cleanDeal = String(dealName || 'Deal').trim();
  return base.replace(/\{\{\s*dealname\s*\}\}/gi, cleanDeal).trim();
}

export function doesPlaybookMatchStage(rule, stageId = '', stageLabel = '') {
  if (!rule || !rule.enabled) return false;
  const matcher = String(rule.stageMatch || '').trim().toLowerCase();
  if (!matcher) return false;
  const idLower = String(stageId || '').trim().toLowerCase();
  const labelLower = String(stageLabel || '').trim().toLowerCase();
  return idLower === matcher || labelLower === matcher || labelLower.includes(matcher);
}

export async function getStagePlaybooks() {
  try {
    const raw = await getAppSetting(PLAYBOOKS_SETTINGS_KEY, '');
    if (!raw) return DEFAULT_STAGE_PLAYBOOKS;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Fallback cleanly to defaults
  }
  return DEFAULT_STAGE_PLAYBOOKS;
}

export async function saveStagePlaybooks(playbooks = []) {
  const clean = (Array.isArray(playbooks) ? playbooks : []).map((p, idx) => ({
    id: String(p.id || `pb-${Date.now()}-${idx}`),
    enabled: Boolean(p.enabled),
    stageMatch: String(p.stageMatch || '').trim(),
    subjectTemplate: String(p.subjectTemplate || '').trim() || 'Follow up: {{dealname}}',
    bodyTemplate: String(p.bodyTemplate || '').trim(),
    dueBusinessDays: Math.max(0, Math.min(60, parseInt(p.dueBusinessDays, 10) || 1)),
    priority: ['HIGH', 'MEDIUM', 'LOW', 'NONE'].includes(String(p.priority || '').toUpperCase())
      ? String(p.priority).toUpperCase()
      : 'MEDIUM',
    queueName: String(p.queueName || '').trim(),
    repeatEnabled: Boolean(p.repeatEnabled),
    repeatCount: Math.max(1, Math.min(365, parseInt(p.repeatCount, 10) || 1)),
    repeatUnit: ['DAYS', 'WEEKS', 'MONTHS'].includes(String(p.repeatUnit || '').toUpperCase())
      ? String(p.repeatUnit).toUpperCase()
      : 'WEEKS'
  }));
  await setAppSetting(PLAYBOOKS_SETTINGS_KEY, JSON.stringify(clean));
  return clean;
}

async function resolveQueueIdByName(queueName, token) {
  const qLower = String(queueName || '').trim().toLowerCase();
  if (!qLower || !token) return '';
  try {
    const res = await hubspotFetchWithRetry('https://api.hubapi.com/engagements/v1/queues?limit=100', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) return '';
    const data = await res.json();
    const list = Array.isArray(data?.results) ? data.results : (Array.isArray(data) ? data : []);
    const matched = list.find((q) => {
      const name = String(q?.definition?.name || q?.name || '').trim().toLowerCase();
      return name === qLower || name.includes(qLower);
    });
    return matched ? String(matched.id || matched.definition?.id || '') : '';
  } catch {
    return '';
  }
}

async function fetchExistingDealOpenTaskSubjects(dealId, token) {
  const existing = new Set();
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  try {
    const assocRes = await hubspotFetchWithRetry(
      `https://api.hubapi.com/crm/v4/objects/deals/${encodeURIComponent(dealId)}/associations/tasks`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!assocRes.ok) return existing;
    const assocData = await assocRes.json();
    const taskIds = (assocData.results || []).map(r => String(r.toObjectId || r.id)).filter(Boolean);
    if (taskIds.length === 0) return existing;

    const batchRes = await hubspotFetchWithRetry('https://api.hubapi.com/crm/v3/objects/tasks/batch/read', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        inputs: taskIds.slice(0, 100).map(id => ({ id })),
        properties: ['hs_task_subject', 'hs_task_status']
      })
    });
    if (!batchRes.ok) return existing;
    const batchData = await batchRes.json();
    for (const rec of batchData.results || []) {
      const st = String(rec.properties?.hs_task_status || '').toUpperCase();
      if (st !== 'COMPLETED') {
        const subj = String(rec.properties?.hs_task_subject || '').trim().toLowerCase();
        if (subj) existing.add(subj);
      }
    }
  } catch {
    // Non-blocking deduplication fallback
  }
  return existing;
}

async function fetchDealLinkedIds(dealId, toObjectType, token) {
  try {
    const res = await hubspotFetchWithRetry(
      `https://api.hubapi.com/crm/v4/objects/deals/${encodeURIComponent(dealId)}/associations/${toObjectType}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) return [];
    const data = await res.json();
    return [...new Set((data.results || []).map(r => String(r.toObjectId || r.id)).filter(Boolean))];
  } catch {
    return [];
  }
}

/**
 * Triggers matching stage playbooks when a HubSpot deal transitions into a new stage.
 * Deduplicates against existing open tasks on the deal to prevent duplicates.
 */
export async function triggerPlaybooksForDealStageChange({
  dealId,
  dealName,
  oldStageId,
  newStageId,
  ownerId,
  user,
  token
}) {
  if (!dealId || !newStageId || String(oldStageId || '') === String(newStageId) || !token) {
    return [];
  }

  const playbooks = await getStagePlaybooks();
  const stageLabel = resolveStageName(newStageId) || newStageId;
  const matchingRules = playbooks.filter(rule => doesPlaybookMatchStage(rule, newStageId, stageLabel));
  if (matchingRules.length === 0) return [];

  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const [openSubjects, contactIds, companyIds, resolvedOwnerId] = await Promise.all([
    fetchExistingDealOpenTaskSubjects(dealId, token),
    fetchDealLinkedIds(dealId, 'contacts', token),
    fetchDealLinkedIds(dealId, 'companies', token),
    ownerId
      ? Promise.resolve(String(ownerId))
      : resolveValidHubSpotOwnerId(null, user?.email, true)
  ]);

  const createdTasks = [];

  for (const rule of matchingRules) {
    const subject = renderPlaybookSubject(rule.subjectTemplate, dealName);
    if (!subject || openSubjects.has(subject.toLowerCase())) {
      continue;
    }

    const dueIso = computeBusinessDaysDueIso(rule.dueBusinessDays);
    const props = {
      hs_task_subject: subject,
      hs_task_status: 'NOT_STARTED',
      hs_task_type: 'TODO',
      hs_task_priority: rule.priority || 'MEDIUM',
      hs_timestamp: dueIso
    };
    if (rule.bodyTemplate) {
      props.hs_task_body = rule.bodyTemplate;
    }
    if (resolvedOwnerId) {
      props.hubspot_owner_id = String(resolvedOwnerId);
    }
    if (rule.queueName) {
      const qid = await resolveQueueIdByName(rule.queueName, token);
      if (qid) props.hs_queue_membership_ids = qid;
    }

    const createRes = await hubspotFetchWithRetry('https://api.hubapi.com/crm/v3/objects/tasks', {
      method: 'POST',
      headers,
      body: JSON.stringify({ properties: props })
    });

    if (!createRes.ok) continue;
    const taskData = await createRes.json().catch(() => null);
    if (!taskData?.id) continue;

    const taskId = String(taskData.id);
    openSubjects.add(subject.toLowerCase());

    const assocCalls = [
      hubspotFetchWithRetry(`https://api.hubapi.com/crm/v4/objects/tasks/${taskId}/associations/default/deals/${dealId}`, {
        method: 'PUT',
        headers
      }),
      ...contactIds.map(cid =>
        hubspotFetchWithRetry(`https://api.hubapi.com/crm/v4/objects/tasks/${taskId}/associations/default/contacts/${cid}`, {
          method: 'PUT',
          headers
        })
      ),
      ...companyIds.map(coid =>
        hubspotFetchWithRetry(`https://api.hubapi.com/crm/v4/objects/tasks/${taskId}/associations/default/companies/${coid}`, {
          method: 'PUT',
          headers
        })
      )
    ];

    await Promise.allSettled([
      ...assocCalls,
      rule.repeatEnabled
        ? saveTaskRecurrence(taskId, {
            repeatEnabled: true,
            repeatCount: rule.repeatCount,
            repeatUnit: rule.repeatUnit
          })
        : Promise.resolve(),
      recordLeadSource(taskId, 'task', 'Admin Dashboard', user?.name || 'Stage Playbook', user?.userId || user?.id || null, user?.email || ''),
      logSyncActivity({
        status: 'success',
        type: 'task',
        operation: 'create',
        entityInfo: { id: taskId, taskId, subject, dealId, dealname: dealName, triggerStage: stageLabel },
        user,
        message: `[Playbook] Auto-created task "${subject}" on stage "${stageLabel}" [ID #${taskId}]`
      })
    ]);

    createdTasks.push({ id: taskId, subject, stage: stageLabel, dueDate: dueIso });
  }

  return createdTasks;
}
