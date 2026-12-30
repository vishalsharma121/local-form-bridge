/**
 * Pure utilities for non-destructive task reminder alert snoozing.
 * Snoozing an alert pauses notifications until `snoozedUntil` without
 * modifying the underlying HubSpot task dueDate (`hs_timestamp`).
 */

export const ALERT_SNOOZE_PRESETS = [
  { minutes: 15, label: '15m' },
  { minutes: 30, label: '30m' },
  { minutes: 60, label: '1h' },
  { minutes: 120, label: '2h' }
];

export function createAlertSnoozeEntry(minutes = 60, nowMs = Date.now()) {
  const mins = Math.max(1, Number(minutes) || 60);
  return {
    minutes: mins,
    snoozedAt: nowMs,
    snoozedUntil: nowMs + mins * 60 * 1000
  };
}

/**
 * Evaluates whether a task's alert is currently snoozed or has a snooze
 * whose timer has expired and should immediately re-trigger notifications.
 */
export function evaluateTaskAlertSnooze(taskId, snoozedMap = {}, nowMs = Date.now()) {
  const entry = snoozedMap ? snoozedMap[String(taskId)] : null;
  if (!entry || !entry.snoozedUntil) {
    return { isSnoozed: false, isSnoozeDue: false, snoozedUntil: null };
  }
  const until = Number(entry.snoozedUntil);
  if (Number.isNaN(until)) {
    return { isSnoozed: false, isSnoozeDue: false, snoozedUntil: null };
  }
  if (nowMs < until) {
    return { isSnoozed: true, isSnoozeDue: false, snoozedUntil: until };
  }
  return { isSnoozed: false, isSnoozeDue: true, snoozedUntil: until };
}

export function getBaseAlertKey(task) {
  if (!task || !task.id) return '';
  return `${task.id}:${task.reminderAt || task.dueDate || ''}`;
}

export function isAlertHidden(task, hiddenMap = {}) {
  if (!task || !task.id || !hiddenMap) return false;
  const key = getBaseAlertKey(task);
  return Boolean(hiddenMap[key]);
}

/**
 * Builds a deterministic alert instance key so each snooze expiry cycle
 * gets its own notification key and re-triggers toast + sound + OS popup cleanly.
 */
export function getAlertInstanceKeyWithSnooze(task, snoozedMap = {}, nowMs = Date.now()) {
  if (!task) return '';
  if (task.id === 'test-alert') return 'test-alert';
  const state = evaluateTaskAlertSnooze(task.id, snoozedMap, nowMs);
  if (state.isSnoozeDue && state.snoozedUntil) {
    return `snooze:${task.id}:${state.snoozedUntil}`;
  }
  return getBaseAlertKey(task);
}
