import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Check,
  Plus,
  ArrowRight,
  Flame,
  Loader2,
  FileText,
  Sparkles
} from 'lucide-react';
import { formatDate, formatTime } from '../../../utils/dateFilterUtils';

export default function RecordOverviewPanel({
  metrics = [],
  stages = [],
  currentStageId = '',
  onSelectStage,
  updatingStage = false,
  healthStatus = null,
  tasks = [],
  onCompleteTask,
  onAddTask,
  recentActivities = [],
  resolveOwnerName,
  resolveStageLabel,
  onSwitchToActivities,
  onFocusNote
}) {
  const [renderNowMs] = useState(() => Date.now());
  const openTasks = (tasks || []).filter(
    (t) => String(t.status || '').toUpperCase() !== 'COMPLETED'
  );
  const currentIdx = stages.findIndex((s) => String(s.id) === String(currentStageId));

  return (
    <div className="space-y-4">
      {/* Going Cold / Deal Health Indicator */}
      {healthStatus && healthStatus.isCold && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 text-xs ${
            healthStatus.level === 'at_risk'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-amber-50 border-amber-200 text-amber-800'
          }`}
        >
          <div className="flex items-center gap-2 font-bold">
            <Flame className="w-4 h-4 shrink-0" />
            <span>
              {healthStatus.label || 'Going Cold'} — No logged activity or client reply in{' '}
              {healthStatus.daysSilent} days
            </span>
          </div>
          {onFocusNote && (
            <button
              type="button"
              onClick={onFocusNote}
              className="px-2.5 py-1 rounded-lg bg-white border border-current/20 text-[11px] font-extrabold hover:bg-white/80 cursor-pointer shrink-0"
            >
              Log Note
            </button>
          )}
        </div>
      )}

      {/* Interactive Deal Pipeline Stage Progress */}
      {stages.length > 0 && (
        <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Pipeline Progress {onSelectStage ? '• Click stage to move deal' : ''}
            </span>
            {updatingStage && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#D97706]">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Updating stage...</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {stages.map((st, idx) => {
              const isCurrent = String(st.id) === String(currentStageId);
              const isPast = currentIdx > -1 && idx < currentIdx;
              const isWon = (st.label || '').toLowerCase().includes('won');
              const isLost = (st.label || '').toLowerCase().includes('lost');

              let pillClass =
                'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:bg-slate-50';
              if (isCurrent) {
                pillClass = isLost
                  ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                  : isWon
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-[#F7941D] text-white border-[#F7941D] shadow-xs';
              } else if (isPast && !isLost) {
                pillClass =
                  'bg-orange-50 text-orange-800 border-orange-200 hover:bg-orange-100';
              }

              return (
                <button
                  key={st.id}
                  type="button"
                  disabled={!onSelectStage || updatingStage || isCurrent}
                  onClick={() => onSelectStage && onSelectStage(st.id)}
                  className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 transition-all ${pillClass} ${
                    onSelectStage && !isCurrent ? 'cursor-pointer' : 'cursor-default'
                  } disabled:opacity-90`}
                >
                  {isPast && !isCurrent && <Check className="w-3 h-3" />}
                  <span>{st.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* KPI Catch-Up Strip */}
      {metrics.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {metrics.map((m) => (
            <div
              key={m.label}
              className="p-3 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-1"
            >
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                {m.label}
              </p>
              <div className="text-sm font-extrabold text-slate-900 truncate">{m.value}</div>
              {m.sub && <p className="text-[10px] font-medium text-slate-500 truncate">{m.sub}</p>}
            </div>
          ))}
        </div>
      )}

      {/* Open Follow-ups Action Box */}
      <div className="rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="w-3.5 h-3.5 text-[#F7941D]" />
            <span className="text-xs font-extrabold text-slate-900">
              Open Follow-up Tasks ({openTasks.length})
            </span>
          </div>
          {onAddTask && (
            <button
              type="button"
              onClick={onAddTask}
              className="text-[11px] font-extrabold text-[#D97706] hover:text-[#B45309] inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Schedule Task</span>
            </button>
          )}
        </div>

        <div className="p-3 space-y-2 bg-white">
          {openTasks.length === 0 ? (
            <p className="text-xs text-slate-400 py-2 text-center">
              All caught up — no open tasks on this record.
            </p>
          ) : (
            openTasks.slice(0, 5).map((t) => {
              const dueRaw = t.dueDate || t.timestamp;
              const isOverdue = dueRaw ? new Date(dueRaw).getTime() < renderNowMs : false;
              return (
                <div
                  key={t.id}
                  className="p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/50 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {t.subject || t.title || 'Task'}
                    </p>
                    <p
                      className={`text-[11px] font-semibold mt-0.5 ${
                        isOverdue ? 'text-rose-600' : 'text-slate-500'
                      }`}
                    >
                      {dueRaw ? `${formatDate(dueRaw)} at ${formatTime(dueRaw)}` : 'No due date'}
                    </p>
                  </div>

                  {onCompleteTask && (
                    <button
                      type="button"
                      onClick={() => onCompleteTask(t)}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 text-[11px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Complete</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Recent Activity Highlights */}
      <div className="rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-3.5 h-3.5 text-[#F7941D]" />
            <span className="text-xs font-extrabold text-slate-900">Recent Catch-up</span>
          </div>
          {onSwitchToActivities && (
            <button
              type="button"
              onClick={onSwitchToActivities}
              className="text-[11px] font-extrabold text-[#D97706] hover:underline inline-flex items-center gap-1 cursor-pointer"
            >
              <span>Full Timeline ({recentActivities.length})</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          )}
        </div>

        <div className="divide-y divide-slate-100 bg-white">
          {recentActivities.length === 0 ? (
            <div className="p-4 text-center space-y-2">
              <p className="text-xs text-slate-400">No recent engagements logged yet.</p>
              {onFocusNote && (
                <button
                  type="button"
                  onClick={onFocusNote}
                  className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Add First Note</span>
                </button>
              )}
            </div>
          ) : (
            recentActivities.slice(0, 4).map((act) => {
              const actor =
                act.authorName ||
                act.ownerName ||
                act.creatorName ||
                (act.ownerId && resolveOwnerName ? resolveOwnerName(act.ownerId) : null) ||
                'HubSpot CRM';
              const summary =
                act.type === 'stage_change'
                  ? `${actor} moved stage to ${(resolveStageLabel && resolveStageLabel(act.stageId)) || act.stageName || act.stageId}`
                  : act.body || act.title || 'Activity logged';
              return (
                <div key={act.id} className="px-4 py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800 truncate">{act.title || act.type}</p>
                    <p className="text-[11px] text-slate-500 line-clamp-1 mt-0.5">{summary}</p>
                  </div>
                  <span className="text-[10px] font-semibold text-slate-400 shrink-0 whitespace-nowrap">
                    {act.timestamp ? formatDate(act.timestamp) : '--'}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
