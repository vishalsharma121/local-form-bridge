/**
 * Normalizes activity type filters and groups CRM timeline activities by month
 * (e.g. "December 2026"), matching HubSpot's native record activity timeline.
 */

export function matchesActivityTypeFilter(activity, typeFilter = 'ALL') {
  if (!typeFilter || typeFilter === 'ALL') return true;
  if (typeFilter === 'history') {
    return activity?.type === 'stage_change' || activity?.type === 'created';
  }
  return activity?.type === typeFilter;
}

export function computeActivityCounts(activities = []) {
  const counts = {
    all: 0,
    note: 0,
    email: 0,
    call: 0,
    task: 0,
    meeting: 0,
    history: 0
  };
  for (const act of activities) {
    counts.all += 1;
    if (act.type === 'stage_change' || act.type === 'created') {
      counts.history += 1;
    } else if (counts[act.type] !== undefined) {
      counts[act.type] += 1;
    }
  }
  return counts;
}

export function groupActivitiesByMonth(activities = []) {
  const groups = [];
  const groupIndexByKey = new Map();

  for (const act of activities) {
    const rawTs = act?.timestamp || act?.dueDate || null;
    const d = rawTs ? new Date(rawTs) : null;
    const isValid = d && !Number.isNaN(d.getTime());

    const key = isValid
      ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      : 'earlier';

    const label = isValid
      ? d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
      : 'Earlier Activity';

    let idx = groupIndexByKey.get(key);
    if (idx === undefined) {
      idx = groups.length;
      groupIndexByKey.set(key, idx);
      groups.push({ key, label, items: [] });
    }
    groups[idx].items.push(act);
  }

  return groups;
}
