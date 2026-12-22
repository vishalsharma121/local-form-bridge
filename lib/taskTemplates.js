import { getAppSetting, setAppSetting } from './appSettings.js';

const SETTINGS_KEY = 'task_templates';

export const DEFAULT_TASK_TEMPLATES = [
  {
    id: 'upwork-fu-1',
    name: 'Upwork Follow-up 1 (Script 1)',
    subject: 'Upwork follow-up 1: send script 1 on Upwork',
    body: '<p>No client reply for 1 day. Send <strong>Script 1</strong> on the Upwork thread to re-engage the client.</p>',
    taskType: 'TODO',
    priority: 'MEDIUM',
    duePreset: 'TOMORROW',
    dueTime: '08:00',
    reminderType: '30M',
    queueNameMatch: 'Upwork follow-ups'
  },
  {
    id: 'upwork-fu-2',
    name: 'Upwork Follow-up 2 (Script 2)',
    subject: 'Upwork follow-up 2: send script 2 on Upwork',
    body: '<p>No reply 2 days after Follow-up 1. Send <strong>Script 2</strong> with relevant portfolio examples on the Upwork thread.</p>',
    taskType: 'TODO',
    priority: 'MEDIUM',
    duePreset: 'IN_2_BD',
    dueTime: '08:00',
    reminderType: '30M',
    queueNameMatch: 'Upwork follow-ups'
  },
  {
    id: 'upwork-fu-3',
    name: 'Upwork Follow-up 3 (Final Check-in)',
    subject: 'Upwork follow-up 3: send final check-in on Upwork',
    body: '<p>No reply 2 days after Follow-up 2. Send a polite <strong>Final Check-in</strong> on the Upwork thread.</p>',
    taskType: 'TODO',
    priority: 'LOW',
    duePreset: 'IN_2_BD',
    dueTime: '08:00',
    reminderType: '30M',
    queueNameMatch: 'Upwork follow-ups'
  },
  {
    id: 'strategy-call',
    name: 'Strategy / Discovery Call',
    subject: 'Set up strategy / discovery call with client',
    body: '<p>Confirm scope, timeline, and budget range. Share calendar booking link if needed.</p>',
    taskType: 'CALL',
    priority: 'HIGH',
    duePreset: 'IN_3_BD',
    dueTime: '09:00',
    reminderType: '1H',
    queueNameMatch: ''
  }
];

export async function getTaskTemplates() {
  try {
    const raw = await getAppSetting(SETTINGS_KEY, '');
    if (!raw) return DEFAULT_TASK_TEMPLATES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_TASK_TEMPLATES;
  } catch {
    return DEFAULT_TASK_TEMPLATES;
  }
}

export async function saveTaskTemplates(templates) {
  if (!Array.isArray(templates)) return DEFAULT_TASK_TEMPLATES;
  const cleaned = templates
    .filter(t => t && typeof t === 'object' && String(t.name || '').trim())
    .map((t, idx) => ({
      id: String(t.id || `tpl-${Date.now()}-${idx}`),
      name: String(t.name).trim(),
      subject: String(t.subject || t.name).trim(),
      body: String(t.body || ''),
      taskType: String(t.taskType || 'TODO').toUpperCase(),
      priority: String(t.priority || 'NONE').toUpperCase(),
      duePreset: String(t.duePreset || 'IN_3_BD'),
      dueTime: String(t.dueTime || '08:00'),
      reminderType: String(t.reminderType || 'NONE'),
      queueNameMatch: String(t.queueNameMatch || '')
    }));
  const finalList = cleaned.length > 0 ? cleaned : DEFAULT_TASK_TEMPLATES;
  await setAppSetting(SETTINGS_KEY, JSON.stringify(finalList));
  return finalList;
}
