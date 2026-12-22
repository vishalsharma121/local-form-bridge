/**
 * Conditional property rules mirroring HubSpot Deal Creator Form logic (object 0-3).
 * Matches by explicit stage ID or resolved pipeline/stage labels so both live and fallback pipelines resolve cleanly.
 */
const STAGE_ID_RULES = {
  // Upwork pipeline (2741596885)
  '4657038050': [
    { key: 'service_line', label: 'Service Line', type: 'select', required: true },
    { key: 'platform_thread_url', label: 'Platform Thread URL', type: 'url', required: true }
  ],
  '4657038051': [
    { key: 'amount', label: 'Amount', type: 'number', required: true },
    { key: 'engagement_type', label: 'Engagement Type', type: 'select', required: true }
  ],
  '4657038056': [
    { key: 'lost_reason_category', label: 'Lost Reason Category', type: 'select', required: true }
  ],

  // Wix pipeline (2766123731)
  '4694509286': [
    { key: 'service_line', label: 'Service Line', type: 'select', required: true },
    { key: 'platform_thread_url', label: 'Platform Thread URL', type: 'url', required: false }
  ],
  '4694509287': [
    { key: 'amount', label: 'Amount', type: 'number', required: true },
    { key: 'engagement_type', label: 'Engagement Type', type: 'select', required: true }
  ],
  '4694509292': [
    { key: 'lost_reason_category', label: 'Lost Reason Category', type: 'select', required: true }
  ],

  // Client Delivery pipeline (2773420741)
  '4707771098': [
    { key: 'client_email_confirmed', label: 'Client Email Confirmed', type: 'boolean', required: true },
    { key: 'project_start_date', label: 'Project Start Date', type: 'date', required: true }
  ],
  '4707771099': [
    { key: 'delivery_date', label: 'Delivery Date', type: 'date', required: true }
  ]
};

export function resolveDealDependentFields(pipelineId, stageId, pipelines = []) {
  if (!stageId) return [];
  const stageKey = String(stageId).trim();
  if (STAGE_ID_RULES[stageKey]) {
    return STAGE_ID_RULES[stageKey];
  }

  const pipeObj = (pipelines || []).find(p => String(p.id) === String(pipelineId));
  const stageObj = pipeObj?.stages?.find(s => String(s.id) === stageKey);
  const pipeLabel = (pipeObj?.label || '').toLowerCase();
  const stageLabel = (stageObj?.label || '').toLowerCase();

  if (!pipeLabel || !stageLabel) return [];

  if (pipeLabel.includes('upwork')) {
    if (stageLabel === 'in discussion') return STAGE_ID_RULES['4657038050'];
    if (stageLabel === 'price shared') return STAGE_ID_RULES['4657038051'];
    if (stageLabel === 'closed lost') return STAGE_ID_RULES['4657038056'];
  }
  if (pipeLabel.includes('wix')) {
    if (stageLabel === 'in discussion') return STAGE_ID_RULES['4694509286'];
    if (stageLabel === 'price shared') return STAGE_ID_RULES['4694509287'];
    if (stageLabel === 'closed lost') return STAGE_ID_RULES['4694509292'];
  }
  if (pipeLabel.includes('client delivery')) {
    if (stageLabel === 'in progress') return STAGE_ID_RULES['4707771098'];
    if (stageLabel === 'delivered') return STAGE_ID_RULES['4707771099'];
  }

  return [];
}

export function validateDealDependentFields(formState, dependentFields = []) {
  const missing = [];
  for (const field of dependentFields) {
    if (!field.required) continue;
    const raw = formState?.[field.key];
    const isEmpty = raw === undefined || raw === null || String(raw).trim() === '';
    if (isEmpty) {
      missing.push(field.label);
    }
  }
  return {
    valid: missing.length === 0,
    missingLabels: missing,
    errorMessage: missing.length > 0
      ? `Please fill required dependent ${missing.length === 1 ? 'property' : 'properties'}: ${missing.join(', ')}.`
      : ''
  };
}
