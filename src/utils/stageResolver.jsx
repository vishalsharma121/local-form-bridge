import React from 'react';

export const KNOWN_PIPELINE_NAMES = {
  '2741596885': 'Upwork',
  '2766123731': 'Wix',
  'default': 'Sales Pipeline',
  'sales_pipeline': 'Sales Pipeline',
  '2773420741': 'Client Delivery',
  '2780653664': 'Shared Selling'
};

export function resolvePipelineName(pipelineId) {
  if (!pipelineId) return 'Sales Pipeline';
  const key = String(pipelineId).trim();
  if (KNOWN_PIPELINE_NAMES[key]) return KNOWN_PIPELINE_NAMES[key];
  if (KNOWN_PIPELINE_NAMES[key.toLowerCase()]) return KNOWN_PIPELINE_NAMES[key.toLowerCase()];
  return key;
}

export const STAGE_NAME_MAP = {
  // Upwork Pipeline (2741596885)
  '4657038050': 'In Discussion',
  '4657038051': 'Price Shared',
  '4657038052': 'Follow Up 1',
  '4657038053': 'Follow up 2',
  '4657038054': 'Follow up 3',
  '4657038055': 'Closed Won',
  '4657038056': 'Closed Lost',

  // Wix Pipeline (2766123731)
  '4694509293': 'New Lead',
  '4694509294': 'Contacted',
  '4694509286': 'In Discussion',
  '4694509287': 'Price Shared',
  '4694509288': 'Follow Up 1',
  '4694509289': 'Follow up 2',
  '4694509290': 'Follow up 3',
  '4694509291': 'Closed Won',
  '4694509292': 'Closed Lost',

  // Sales Pipeline (default)
  appointmentscheduled: 'In Discussion',
  qualifiedtobuy: 'Price Shared',
  presentationscheduled: 'Follow Up 1',
  decisionmakerboughtin: 'Follow up 2',
  contractsent: 'Follow up 3',
  closedwon: 'Closed Won',
  closedlost: 'Closed Lost',
  'hs-eco-trx-sold': 'Closed / Sold',
  'hs_eco_trx_sold': 'Closed / Sold',
  'hs-fco-trs-sold': 'Closed / Sold',
  'hs_fco_trs_sold': 'Closed / Sold',

  // Client Delivery Pipeline (2773420741)
  '4707771097': 'Onboarding',
  '4707771098': 'In Progress',
  '4707771099': 'Delivered',
  '4707771100': 'Upsell / Retainer',
  '4707771101': 'Dormant',
  '4707771103': 'Cancelled',

  // Shared Selling Pipeline
  deal_registration_discovery: 'Discovery',
  'deal_registration_solution demo': 'Solution Demo',
  'deal_registration_business considerations': 'Business Considerations',
  'deal_registration_pricing and terms': 'Pricing and Terms',
  'deal_registration_out for signature': 'Out for Signature',
  deal_registration_closed_lost: 'Closed Lost',
  deal_registration_closed_won: 'Closed Won',

  // Contact Lifecycle Stages
  subscriber: 'Subscriber',
  lead: 'Lead',
  marketingqualifiedlead: 'Marketing Qualified Lead',
  salesqualifiedlead: 'Sales Qualified Lead',
  opportunity: 'Opportunity',
  customer: 'Customer',
  evangelist: 'Evangelist',
  other: 'Other'
};

/**
 * Resolves any stage ID or key to a human-readable stage name.
 */
export function resolveStageName(stageId, pipelines = []) {
  if (!stageId) return '';
  const key = String(stageId).trim();
  const lower = key.toLowerCase();

  // 1. Check live pipelines
  if (Array.isArray(pipelines)) {
    for (const p of pipelines) {
      const s = (p.stages || []).find(st => String(st.id) === key || String(st.id).toLowerCase() === lower);
      if (s && s.label) return s.label;
    }
  }

  // 2. Check static map
  if (STAGE_NAME_MAP[key]) return STAGE_NAME_MAP[key];
  if (STAGE_NAME_MAP[lower]) return STAGE_NAME_MAP[lower];

  // 3. Clean up slugs / identifiers
  return key
    .replace(/^hs-eco-trx-/, '')
    .replace(/^hs-/, '')
    .replace(/[-_]/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, l => l.toUpperCase());
}

/**
 * Replaces any [Stage: <id>] in message text with clean stage name and
 * normalizes raw ISO timestamps in date diffs into readable dates (e.g. "Dec 31, 2026").
 */
export function sanitizeStageMessage(message) {
  if (!message || typeof message !== 'string') return message || '';
  return message
    .replace(/\[Stage:\s*([^\]]+)\]/gi, (match, rawStage) => {
      const cleanStage = resolveStageName(rawStage);
      return `[Stage: ${cleanStage}]`;
    })
    .replace(/"(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)"/g, (match, isoStr) => {
      const d = new Date(isoStr);
      if (isNaN(d.getTime())) return match;
      const formatted = d.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC'
      });
      return `"${formatted}"`;
    });
}

/**
 * Renders an activity message with stylish inline badge pills for Stage, ID, Status, etc.
 */
export function renderFormattedActivityMessage(message) {
  if (!message) return '—';
  const cleanMsg = sanitizeStageMessage(message);

  // Regex to split on [Stage: ...], [Status: ...], [ID #...], [Lead Source: ...]
  const tagRegex = /(\[(?:Stage|Status|Lead Source|ID #)[^\]]*\])/gi;
  const parts = cleanMsg.split(tagRegex);

  return parts.map((part, index) => {
    if (!part) return null;

    // Stage badge
    const stageMatch = part.match(/^\[Stage:\s*([^\]]+)\]$/i);
    if (stageMatch) {
      return (
        <span
          key={index}
          className="inline-flex items-center px-2 py-0.5 mx-1 rounded-md text-[11px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200/90 shadow-2xs align-middle"
        >
          Stage: {stageMatch[1]}
        </span>
      );
    }

    // Status badge
    const statusMatch = part.match(/^\[Status:\s*([^\]]+)\]$/i);
    if (statusMatch) {
      return (
        <span
          key={index}
          className="inline-flex items-center px-1.5 py-0.5 mx-1 rounded-md text-[10px] font-extrabold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200/90 shadow-2xs align-middle"
        >
          {statusMatch[1]}
        </span>
      );
    }

    // ID badge
    const idMatch = part.match(/^\[ID\s*#?([^\]]+)\]$/i);
    if (idMatch) {
      return (
        <span
          key={index}
          className="inline-flex items-center px-1.5 py-0.5 mx-1 rounded-md text-[10px] font-mono font-bold bg-slate-100 text-slate-600 border border-slate-200 shadow-2xs align-middle"
        >
          ID #{idMatch[1].trim()}
        </span>
      );
    }

    // Default plain text segment
    return <span key={index}>{part}</span>;
  });
}
