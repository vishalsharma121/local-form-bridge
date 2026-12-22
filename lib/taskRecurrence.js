import { neon } from '@neondatabase/serverless';

function getSql() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return null;
  return neon(connectionString);
}

let tableEnsured = false;

async function ensureTaskRecurrenceTable(sql) {
  if (tableEnsured || !sql) return;
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS task_recurrence (
        task_id TEXT PRIMARY KEY,
        repeat_enabled BOOLEAN NOT NULL DEFAULT FALSE,
        repeat_count INTEGER NOT NULL DEFAULT 1,
        repeat_unit TEXT NOT NULL DEFAULT 'WEEKS',
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      )
    `;
    tableEnsured = true;
  } catch (err) {
    console.warn('⚠️ [TaskRecurrence] Failed ensuring table:', err.message);
  }
}

export async function getTaskRecurrenceMap() {
  try {
    const sql = getSql();
    if (!sql) return {};
    await ensureTaskRecurrenceTable(sql);
    const rows = await sql`
      SELECT task_id, repeat_enabled, repeat_count, repeat_unit
      FROM task_recurrence
      WHERE repeat_enabled = TRUE
    `;
    const map = {};
    for (const r of rows || []) {
      map[String(r.task_id)] = {
        repeatEnabled: Boolean(r.repeat_enabled),
        repeatCount: Number(r.repeat_count || 1),
        repeatUnit: String(r.repeat_unit || 'WEEKS').toUpperCase()
      };
    }
    return map;
  } catch {
    return {};
  }
}

export async function saveTaskRecurrence(taskId, { repeatEnabled = false, repeatCount = 1, repeatUnit = 'WEEKS' } = {}) {
  if (!taskId) return;
  try {
    const sql = getSql();
    if (!sql) return;
    await ensureTaskRecurrenceTable(sql);
    if (!repeatEnabled) {
      await sql`DELETE FROM task_recurrence WHERE task_id = ${String(taskId)}`;
      return;
    }
    const cleanCount = Math.max(1, Math.min(365, parseInt(repeatCount, 10) || 1));
    const cleanUnit = ['DAYS', 'WEEKS', 'MONTHS', 'YEARS'].includes(String(repeatUnit || '').toUpperCase())
      ? String(repeatUnit).toUpperCase()
      : 'WEEKS';

    await sql`
      INSERT INTO task_recurrence (task_id, repeat_enabled, repeat_count, repeat_unit, updated_at)
      VALUES (${String(taskId)}, TRUE, ${cleanCount}, ${cleanUnit}, NOW())
      ON CONFLICT (task_id) DO UPDATE SET
        repeat_enabled = TRUE,
        repeat_count = EXCLUDED.repeat_count,
        repeat_unit = EXCLUDED.repeat_unit,
        updated_at = NOW()
    `;
  } catch (err) {
    console.warn(`⚠️ [TaskRecurrence] Failed saving rule for task ${taskId}:`, err.message);
  }
}

export function computeNextDueIso(baseDueIso, repeatCount = 1, repeatUnit = 'WEEKS') {
  const base = baseDueIso ? new Date(baseDueIso) : new Date();
  const d = isNaN(base.getTime()) ? new Date() : new Date(base.getTime());
  const count = Math.max(1, parseInt(repeatCount, 10) || 1);
  const unit = String(repeatUnit || 'WEEKS').toUpperCase();

  if (unit === 'DAYS') {
    d.setDate(d.getDate() + count);
  } else if (unit === 'MONTHS') {
    d.setMonth(d.getMonth() + count);
  } else if (unit === 'YEARS') {
    d.setFullYear(d.getFullYear() + count);
  } else {
    d.setDate(d.getDate() + count * 7);
  }
  return d.toISOString();
}
