/**
 * Shared helpers for determining whether an open HubSpot deal is going cold
 * based on `last_client_reply_date` (or `createdate` when no reply date is recorded).
 */
export function isDealOpenStage(stageLabel = '', stageId = '') {
  const combined = `${stageLabel} ${stageId}`.toLowerCase();
  return !(
    combined.includes('won') ||
    combined.includes('lost') ||
    combined.includes('delivered')
  );
}

export function getDealColdStatus(deal, stageLabel = '', nowMs = Date.now()) {
  if (!deal) {
    return { isOpen: false, isCold: false, level: 'closed', daysSilent: 0, label: '', badgeClass: '' };
  }

  const isOpen = isDealOpenStage(stageLabel, deal.dealstage);
  if (!isOpen) {
    return { isOpen: false, isCold: false, level: 'closed', daysSilent: 0, label: '', badgeClass: '' };
  }

  const rawDate = deal.last_client_reply_date || deal.createdate;
  if (!rawDate) {
    return { isOpen: true, isCold: false, level: 'healthy', daysSilent: 0, label: '', badgeClass: '' };
  }

  const refMs = new Date(rawDate).getTime();
  if (Number.isNaN(refMs)) {
    return { isOpen: true, isCold: false, level: 'healthy', daysSilent: 0, label: '', badgeClass: '' };
  }

  const daysSilent = Math.max(0, Math.floor((nowMs - refMs) / (24 * 60 * 60 * 1000)));

  if (daysSilent >= 7) {
    return {
      isOpen: true,
      isCold: true,
      level: 'at_risk',
      daysSilent,
      label: `${daysSilent}d silent`,
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200'
    };
  }

  if (daysSilent >= 3) {
    return {
      isOpen: true,
      isCold: true,
      level: 'going_cold',
      daysSilent,
      label: `${daysSilent}d silent`,
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200'
    };
  }

  return { isOpen: true, isCold: false, level: 'healthy', daysSilent, label: '', badgeClass: '' };
}
