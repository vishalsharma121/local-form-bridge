export function filterByDateRange(items = [], dateProp = 'createdate', rangeKey = 'all', customStart = '', customEnd = '') {
  if (!Array.isArray(items) || rangeKey === 'all') {
    return items;
  }

  const now = new Date();

  return items.filter((item) => {
    const rawVal = item[dateProp] || item.timestamp || item.createdate;
    if (!rawVal) return false;

    const itemDate = new Date(rawVal);
    if (isNaN(itemDate.getTime())) return false;

    if (rangeKey === 'today') {
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return itemDate >= todayStart;
    }

    if (rangeKey === '7days') {
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(now.getDate() - 7);
      return itemDate >= sevenDaysAgo;
    }

    if (rangeKey === '30days') {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(now.getDate() - 30);
      return itemDate >= thirtyDaysAgo;
    }

    if (rangeKey === 'custom') {
      let isAfterStart = true;
      let isBeforeEnd = true;

      if (customStart) {
        const startDate = new Date(customStart);
        isAfterStart = itemDate >= startDate;
      }

      if (customEnd) {
        const endDate = new Date(customEnd);
        endDate.setHours(23, 59, 59, 999);
        isBeforeEnd = itemDate <= endDate;
      }

      return isAfterStart && isBeforeEnd;
    }

    return true;
  });
}

/**
 * Formats a date into a clean, unambiguous display string: "Dec 1, 2026".
 */
export function formatDate(value, fallback = '—') {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Formats a compact date without year: "Dec 1".
 */
export function formatShortDate(value, fallback = 'Recent') {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return fallback;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Formats a time into clean 12-hour format: "12:13 PM".
 */
export function formatTime(value, fallback = '') {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return fallback;
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Formats date and time together cleanly: "Dec 1, 2026 at 12:13 PM".
 */
export function formatDateTime(value, fallback = '—') {
  if (!value) return fallback;
  const d = value instanceof Date ? value : new Date(value);
  if (isNaN(d.getTime())) return fallback;
  return `${formatDate(d)} at ${formatTime(d)}`;
}
