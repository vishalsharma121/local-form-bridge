import { getHubSpotToken } from './hubspot.js';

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

export const KNOWN_STAGE_NAMES = {
  // Upwork Pipeline
  '4657038050': 'In Discussion',
  '4657038051': 'Price Shared',
  '4657038052': 'Follow Up 1',
  '4657038053': 'Follow up 2',
  '4657038054': 'Follow up 3',
  '4657038055': 'Closed Won',
  '4657038056': 'Closed Lost',

  // Wix Pipeline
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
  'appointmentscheduled': 'In Discussion',
  'qualifiedtobuy': 'Price Shared',
  'presentationscheduled': 'Follow Up 1',
  'decisionmakerboughtin': 'Follow up 2',
  'contractsent': 'Follow up 3',
  'closedwon': 'Closed Won',
  'closedlost': 'Closed Lost',

  // Client Delivery Pipeline
  '4707771097': 'Onboarding',
  '4707771098': 'In Progress',
  '4707771099': 'Delivered',
  '4707771100': 'Upsell / Retainer',
  '4707771101': 'Dormant',
  '4707771103': 'Cancelled',

  // Shared Selling Pipeline
  'deal_registration_discovery': 'Discovery',
  'deal_registration_Solution Demo': 'Solution Demo',
  'deal_registration_Business Considerations': 'Business Considerations',
  'deal_registration_Pricing and Terms': 'Pricing and Terms',
  'deal_registration_Out for Signature': 'Out for Signature',
  'deal_registration_closed_lost': 'Closed Lost',
  'deal_registration_closed_won': 'Closed Won',

  // Special HubSpot Ecommerce / Legacy stages
  'hs-eco-trx-sold': 'Closed / Sold',
  'hs_eco_trx_sold': 'Closed / Sold',
  'hs-fco-trs-sold': 'Closed / Sold',
  'hs_fco_trs_sold': 'Closed / Sold',

  // Contact Lifecycle Stages
  'subscriber': 'Subscriber',
  'lead': 'Lead',
  'marketingqualifiedlead': 'Marketing Qualified Lead',
  'salesqualifiedlead': 'Sales Qualified Lead',
  'opportunity': 'Opportunity',
  'customer': 'Customer',
  'evangelist': 'Evangelist',
  'other': 'Other'
};

let cachedDynamicStages = null;
let lastCacheTime = 0;
const CACHE_TTL_MS = 600000; // 10 minutes

/**
 * Resolves any raw HubSpot stage ID or key to its clean, professional human-readable label.
 */
export function resolveStageName(stageId) {
  if (!stageId) return '';
  const key = String(stageId).trim();
  if (KNOWN_STAGE_NAMES[key]) {
    return KNOWN_STAGE_NAMES[key];
  }
  if (cachedDynamicStages && cachedDynamicStages[key]) {
    return cachedDynamicStages[key];
  }

  // Capitalize snake_case or slug if not recognized
  if (key.includes('_')) {
    return key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  }
  return key;
}

/**
 * Replaces any raw `[Stage: 123456]` with `[Stage: Stage Name]` in an activity message string.
 */
export function formatStageInMessage(message) {
  if (!message || typeof message !== 'string') return message;

  return message.replace(/\[Stage:\s*([^\]]+)\]/gi, (match, rawStage) => {
    const trimmed = rawStage.trim();
    const resolved = resolveStageName(trimmed);
    return `[Stage: ${resolved}]`;
  });
}

/**
 * Optionally refreshes dynamic stage definitions from HubSpot Pipelines API in the background.
 */
export async function refreshDynamicStages() {
  const now = Date.now();
  if (cachedDynamicStages && now - lastCacheTime < CACHE_TTL_MS) {
    return cachedDynamicStages;
  }

  const token = getHubSpotToken();
  if (!token) return KNOWN_STAGE_NAMES;

  try {
    const res = await fetch('https://api.hubapi.com/crm/v3/pipelines/deals', {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) return KNOWN_STAGE_NAMES;

    const data = await res.json();
    const map = { ...KNOWN_STAGE_NAMES };
    for (const pipeline of data.results || []) {
      for (const stg of pipeline.stages || []) {
        if (stg.id && stg.label) {
          map[String(stg.id)] = stg.label;
        }
      }
    }
    cachedDynamicStages = map;
    lastCacheTime = now;
    return map;
  } catch {
    return KNOWN_STAGE_NAMES;
  }
}
