import { getAppSetting, setAppSetting } from './appSettings.js';
import { getHubSpotToken, hubspotFetchWithRetry } from './hubspot.js';
import { resolveStageName } from './stageResolver.js';

export const SLACK_CONFIG_KEY = 'slack_alerts_config';

const DEFAULT_SLACK_CONFIG = {
  enabled: false,
  webhookUrl: '',
  notifyOnLead: true,
  notifyDailyDigest: true
};

export function maskWebhookUrl(url = '') {
  const s = String(url || '').trim();
  if (!s) return '';
  if (s.length <= 24) return '••••••••';
  return `${s.slice(0, 28)}••••${s.slice(-6)}`;
}

export async function getSlackConfig({ includeSecret = false } = {}) {
  let cfg = { ...DEFAULT_SLACK_CONFIG };
  try {
    const raw = await getAppSetting(SLACK_CONFIG_KEY, '');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        cfg = {
          enabled: Boolean(parsed.enabled),
          webhookUrl: String(parsed.webhookUrl || '').trim(),
          notifyOnLead: parsed.notifyOnLead !== false,
          notifyDailyDigest: parsed.notifyDailyDigest !== false
        };
      }
    }
  } catch {
    // Fallback cleanly to defaults
  }

  if (includeSecret) return cfg;
  return {
    enabled: cfg.enabled,
    hasWebhook: Boolean(cfg.webhookUrl),
    maskedWebhook: maskWebhookUrl(cfg.webhookUrl),
    notifyOnLead: cfg.notifyOnLead,
    notifyDailyDigest: cfg.notifyDailyDigest
  };
}

export async function saveSlackConfig({ enabled, webhookUrl, notifyOnLead, notifyDailyDigest } = {}) {
  const existing = await getSlackConfig({ includeSecret: true });
  const nextUrl = webhookUrl !== undefined && String(webhookUrl).trim() !== ''
    ? String(webhookUrl).trim()
    : (webhookUrl === '' ? '' : existing.webhookUrl);

  if (nextUrl && !/^https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+$/.test(nextUrl)) {
    throw new Error('Slack Webhook URL must start with https://hooks.slack.com/services/...');
  }

  const nextCfg = {
    enabled: enabled !== undefined ? Boolean(enabled) : existing.enabled,
    webhookUrl: nextUrl,
    notifyOnLead: notifyOnLead !== undefined ? Boolean(notifyOnLead) : existing.notifyOnLead,
    notifyDailyDigest: notifyDailyDigest !== undefined ? Boolean(notifyDailyDigest) : existing.notifyDailyDigest
  };

  await setAppSetting(SLACK_CONFIG_KEY, JSON.stringify(nextCfg));
  return {
    enabled: nextCfg.enabled,
    hasWebhook: Boolean(nextCfg.webhookUrl),
    maskedWebhook: maskWebhookUrl(nextCfg.webhookUrl),
    notifyOnLead: nextCfg.notifyOnLead,
    notifyDailyDigest: nextCfg.notifyDailyDigest
  };
}

export async function postSlackMessage(text, blocks = null, overrideUrl = '') {
  const cfg = await getSlackConfig({ includeSecret: true });
  const targetUrl = String(overrideUrl || cfg.webhookUrl || '').trim();
  if (!targetUrl) {
    return { sent: false, reason: 'missing_webhook' };
  }
  const payload = blocks ? { text, blocks } : { text };
  const res = await fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`Slack webhook failed (HTTP ${res.status}): ${bodyText || 'Unknown error'}`);
  }
  return { sent: true };
}

export async function sendNewLeadSlackPing({ name, email, phone, subject, source = 'Website Form' } = {}) {
  const cfg = await getSlackConfig({ includeSecret: true });
  if (!cfg.enabled || !cfg.notifyOnLead || !cfg.webhookUrl) {
    return { sent: false, reason: 'disabled' };
  }
  const lines = [
    `*New Lead Submission* (${source})`,
    `• *Name:* ${name || 'Unknown'}`,
    `• *Email:* ${email || '—'}`,
    phone ? `• *Phone:* ${phone}` : null,
    subject ? `• *Topic:* ${subject}` : null
  ].filter(Boolean);

  return postSlackMessage(lines.join('\n'));
}

export async function buildSalesDigestSummary() {
  const token = getHubSpotToken();
  if (!token) {
    throw new Error('HubSpot token missing for digest generation.');
  }

  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const now = new Date();
  const nowMs = now.getTime();
  const startToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
  const endToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999);

  const [tasksRes, dealsRes] = await Promise.all([
    hubspotFetchWithRetry('https://api.hubapi.com/crm/v3/objects/tasks/search', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        filterGroups: [{ filters: [{ propertyName: 'hs_task_status', operator: 'NEQ', value: 'COMPLETED' }] }],
        sorts: [{ propertyName: 'hs_timestamp', direction: 'ASCENDING' }],
        limit: 100,
        properties: ['hs_task_subject', 'hs_task_status', 'hs_timestamp']
      })
    }),
    hubspotFetchWithRetry('https://api.hubapi.com/crm/v3/objects/deals/search', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sorts: [{ propertyName: 'createdate', direction: 'DESCENDING' }],
        limit: 100,
        properties: ['dealname', 'dealstage', 'amount', 'last_client_reply_date', 'createdate']
      })
    })
  ]);

  const tasksData = tasksRes.ok ? await tasksRes.json() : { results: [] };
  const dealsData = dealsRes.ok ? await dealsRes.json() : { results: [] };

  let overdueCount = 0;
  let dueTodayCount = 0;
  const urgentTasks = [];

  for (const t of tasksData.results || []) {
    const dueIso = t.properties?.hs_timestamp;
    const dueMs = dueIso ? new Date(dueIso).getTime() : NaN;
    if (!Number.isNaN(dueMs)) {
      if (dueMs < nowMs) {
        overdueCount++;
        if (urgentTasks.length < 5) {
          urgentTasks.push(`• *${t.properties?.hs_task_subject || 'Task'}* (Due ${new Date(dueMs).toUTCString().slice(0, 16)})`);
        }
      } else if (dueMs >= startToday && dueMs <= endToday) {
        dueTodayCount++;
      }
    }
  }

  let atRiskDeals = 0;
  for (const d of dealsData.results || []) {
    const stageLabel = resolveStageName(d.properties?.dealstage || '');
    const stLower = `${stageLabel} ${d.properties?.dealstage || ''}`.toLowerCase();
    if (stLower.includes('won') || stLower.includes('lost') || stLower.includes('delivered')) continue;
    const refRaw = d.properties?.last_client_reply_date || d.properties?.createdate;
    const refMs = refRaw ? new Date(refRaw).getTime() : NaN;
    if (!Number.isNaN(refMs) && (nowMs - refMs) >= 7 * 86400000) {
      atRiskDeals++;
    }
  }

  const lines = [
    `*StarkEdge Daily Sales Digest*`,
    `• *Overdue Tasks:* ${overdueCount} | *Due Today:* ${dueTodayCount} | *Open Tasks Sampled:* ${(tasksData.results || []).length}`,
    `• *At-Risk Deals (7+ days silent):* ${atRiskDeals}`,
    urgentTasks.length > 0 ? `\n*Top Overdue Follow-ups:*\n${urgentTasks.join('\n')}` : '\nAll follow-ups are up to date!'
  ];

  return {
    overdueCount,
    dueTodayCount,
    atRiskDeals,
    text: lines.join('\n')
  };
}

export async function sendDailySalesDigest({ forceTest = false } = {}) {
  const cfg = await getSlackConfig({ includeSecret: true });
  if (!cfg.webhookUrl) {
    return { sent: false, reason: 'No Slack Incoming Webhook URL configured in Settings.' };
  }
  if (!forceTest && (!cfg.enabled || !cfg.notifyDailyDigest)) {
    return { sent: false, reason: 'Daily Slack digest is disabled.' };
  }
  const digest = await buildSalesDigestSummary();
  const prefix = forceTest ? '[Test Digest Preview]\n' : '';
  await postSlackMessage(`${prefix}${digest.text}`, null, cfg.webhookUrl);
  return { sent: true, ...digest };
}
