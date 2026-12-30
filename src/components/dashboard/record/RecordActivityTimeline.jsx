import { useState, useMemo } from 'react';
import {
  Search,
  RefreshCw,
  Loader2,
  AlertTriangle,
  Activity,
  ListTodo,
  FileText,
  Mail,
  Phone,
  Calendar,
  Sparkles,
  Plus,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Clock,
  ChevronsDownUp,
  ChevronsUpDown,
  Check,
  Send
} from 'lucide-react';
import { formatDate, formatTime } from '../../../utils/dateFilterUtils';
import {
  matchesActivityTypeFilter,
  computeActivityCounts,
  groupActivitiesByMonth
} from '../../../utils/recordTimelineUtils';

const SUB_TABS = [
  { id: 'ALL', label: 'All activities' },
  { id: 'note', label: 'Notes' },
  { id: 'email', label: 'Emails' },
  { id: 'call', label: 'Calls' },
  { id: 'task', label: 'Tasks' },
  { id: 'meeting', label: 'Meetings' },
  { id: 'history', label: 'History' }
];

function getActivityTypeMeta(type) {
  switch (type) {
    case 'task':
      return {
        label: 'Task',
        icon: ListTodo,
        badgeClass: 'bg-sky-50 text-sky-700 border-sky-200'
      };
    case 'note':
      return {
        label: 'Note',
        icon: FileText,
        badgeClass: 'bg-amber-50 text-amber-700 border-amber-200'
      };
    case 'email':
      return {
        label: 'Email',
        icon: Mail,
        badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200'
      };
    case 'call':
      return {
        label: 'Call',
        icon: Phone,
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
      };
    case 'meeting':
      return {
        label: 'Meeting',
        icon: Calendar,
        badgeClass: 'bg-purple-50 text-purple-700 border-purple-200'
      };
    case 'stage_change':
      return {
        label: 'Stage Activity',
        icon: Sparkles,
        badgeClass: 'bg-orange-50 text-orange-700 border-orange-200'
      };
    case 'created':
    default:
      return {
        label: 'Created',
        icon: Plus,
        badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
      };
  }
}

export default function RecordActivityTimeline({
  activities = [],
  loading = false,
  error = '',
  onRefresh,
  resolveOwnerName,
  resolveStageLabel,
  recordTitle = '',
  emptyHint = 'No CRM engagements found for this record yet.',
  onAddNote,
  onCompleteTask,
  noteInputRef = null
}) {
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedIds, setCollapsedIds] = useState(() => new Set());
  const [defaultCollapsed, setDefaultCollapsed] = useState(false);

  const [noteDraft, setNoteDraft] = useState('');
  const [isSavingNote, setIsSavingNote] = useState(false);
  const [noteError, setNoteError] = useState('');

  const counts = useMemo(() => computeActivityCounts(activities), [activities]);

  const filteredActivities = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (activities || []).filter((act) => {
      if (!matchesActivityTypeFilter(act, typeFilter)) return false;
      if (!q) return true;
      const hay = [
        act.title,
        act.body,
        act.stageName,
        act.stageId,
        act.authorName,
        act.ownerName,
        act.creatorName,
        act.source
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [activities, typeFilter, searchQuery]);

  const monthGroups = useMemo(
    () => groupActivitiesByMonth(filteredActivities),
    [filteredActivities]
  );

  const isCollapsed = (id) => {
    if (defaultCollapsed) return !collapsedIds.has(id);
    return collapsedIds.has(id);
  };

  const toggleItemCollapse = (id) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleCollapseAll = () => {
    setDefaultCollapsed((prev) => !prev);
    setCollapsedIds(new Set());
  };

  const handleNoteSubmit = async (e) => {
    e.preventDefault();
    const text = noteDraft.trim();
    if (!text || !onAddNote) return;
    setIsSavingNote(true);
    setNoteError('');
    try {
      await onAddNote(text);
      setNoteDraft('');
    } catch (err) {
      setNoteError(err?.message || 'Failed to save note.');
    } finally {
      setIsSavingNote(false);
    }
  };

  const getTabCount = (id) => {
    if (id === 'ALL') return counts.all;
    return counts[id] || 0;
  };

  return (
    <div className="space-y-4">
      {/* Quick Add Note Composer (HubSpot inline timeline bar) */}
      {onAddNote && (
        <form
          onSubmit={handleNoteSubmit}
          className="rounded-2xl border border-amber-200/80 bg-amber-50/40 p-3 space-y-2"
        >
          <textarea
            id="record-note-composer"
            ref={noteInputRef}
            rows={2}
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value)}
            placeholder={`Add a quick note to ${recordTitle || 'this record'} (syncs to HubSpot CRM)...`}
            className="w-full px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400/30 focus:border-[#F7941D] resize-y"
          />
          <div className="flex items-center justify-between gap-2">
            {noteError ? (
              <span className="text-[11px] font-bold text-rose-600">{noteError}</span>
            ) : (
              <span className="text-[11px] text-slate-400 font-medium">
                Saved directly to HubSpot Notes &amp; Activity Feed
              </span>
            )}
            <button
              type="submit"
              disabled={isSavingNote || !noteDraft.trim()}
              className="px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              {isSavingNote ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>{isSavingNote ? 'Saving...' : 'Save Note'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Sub-navigation filter strip (matching HubSpot Activities sub-tabs) */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 pb-2.5">
        {SUB_TABS.map((tab) => {
          const count = getTabCount(tab.id);
          const isActive = typeFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? 'bg-orange-50 text-[#D97706] border border-orange-200 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 border border-transparent'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                  isActive ? 'bg-orange-200/70 text-orange-900' : 'bg-slate-100 text-slate-500'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search + Collapse all + Refresh bar */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 justify-between">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search activities..."
            className="w-full pl-9 pr-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-400/30 focus:border-[#F7941D] transition-all"
          />
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button
            type="button"
            onClick={toggleCollapseAll}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer"
          >
            {defaultCollapsed ? (
              <>
                <ChevronsUpDown className="w-3.5 h-3.5" />
                <span>Expand all</span>
              </>
            ) : (
              <>
                <ChevronsDownUp className="w-3.5 h-3.5" />
                <span>Collapse all</span>
              </>
            )}
          </button>

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          )}
        </div>
      </div>

      {/* Loading / Error / Empty / Month-Grouped Timeline */}
      {loading && activities.length === 0 ? (
        <div className="py-12 flex flex-col items-center justify-center text-slate-500 bg-white rounded-2xl border border-slate-200">
          <Loader2 className="w-6 h-6 animate-spin text-[#F7941D] mb-2" />
          <p className="text-xs font-bold">Loading live CRM activities...</p>
        </div>
      ) : error ? (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-rose-800 text-xs font-semibold">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{error}</span>
          </div>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-100 cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      ) : monthGroups.length === 0 ? (
        <div className="py-12 px-6 text-center bg-slate-50/50 rounded-2xl border border-dashed border-slate-200">
          <Activity className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-bold text-slate-700">No matching activities</p>
          <p className="text-xs text-slate-400 mt-1">
            {searchQuery || typeFilter !== 'ALL'
              ? 'Try clearing the search query or switching to All activities.'
              : emptyHint}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {monthGroups.map((group) => (
            <div key={group.key} className="space-y-3">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-extrabold text-slate-800">{group.label}</h3>
                <span className="text-[11px] font-bold text-slate-400">
                  ({group.items.length})
                </span>
              </div>

              <div className="space-y-2.5">
                {group.items.map((act) => {
                  const meta = getActivityTypeMeta(act.type);
                  const Icon = meta.icon;
                  const collapsed = isCollapsed(act.id);

                  const actorName =
                    act.authorName ||
                    act.ownerName ||
                    act.creatorName ||
                    (act.ownerId && resolveOwnerName ? resolveOwnerName(act.ownerId) : null) ||
                    (act.updatedBy && resolveOwnerName ? resolveOwnerName(act.updatedBy) : null);

                  const resolvedStage =
                    act.type === 'stage_change'
                      ? (resolveStageLabel ? resolveStageLabel(act.stageId) : null) ||
                        act.stageName ||
                        act.stageId
                      : null;

                  const rawTaskId = act.type === 'task' ? String(act.id).replace(/^task_/, '') : null;

                  return (
                    <div
                      key={act.id}
                      className="bg-white rounded-2xl border border-slate-200 hover:border-slate-300 shadow-2xs transition-all overflow-hidden"
                    >
                      <div
                        onClick={() => toggleItemCollapse(act.id)}
                        className="px-4 py-3 flex items-start justify-between gap-3 cursor-pointer select-none"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <button
                            type="button"
                            className="mt-0.5 text-slate-400 hover:text-slate-600 shrink-0"
                            aria-label={collapsed ? 'Expand activity' : 'Collapse activity'}
                          >
                            {collapsed ? (
                              <ChevronRight className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>

                          <div
                            className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 ${meta.badgeClass}`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </div>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-xs font-extrabold text-slate-900">
                                {act.title || meta.label}
                              </span>

                              {act.type === 'task' && (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border inline-flex items-center gap-1 ${
                                    act.status === 'COMPLETED'
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-amber-50 text-amber-800 border-amber-200'
                                  }`}
                                >
                                  {act.status === 'COMPLETED' ? (
                                    <CheckCircle2 className="w-3 h-3" />
                                  ) : (
                                    <Clock className="w-3 h-3" />
                                  )}
                                  {act.status === 'COMPLETED' ? 'Completed' : 'Open'}
                                </span>
                              )}

                              {act.priority && act.priority !== 'NONE' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
                                  {act.priority}
                                </span>
                              )}

                              {act.source && (
                                <span className="text-[11px] font-semibold text-slate-400">
                                  {act.source}
                                </span>
                              )}
                            </div>

                            {act.type === 'stage_change' && (
                              <p className="text-xs text-slate-700 mt-1">
                                <span className="font-bold text-slate-900">
                                  {actorName || 'CRM Update'}
                                </span>{' '}
                                updated{' '}
                                {recordTitle ? (
                                  <span className="font-semibold text-slate-900">{recordTitle}</span>
                                ) : (
                                  'stage'
                                )}{' '}
                                to{' '}
                                <span className="font-bold text-[#D97706]">{resolvedStage}</span>
                              </p>
                            )}

                            {act.type !== 'stage_change' && collapsed && act.body && (
                              <p className="text-xs text-slate-500 mt-1 line-clamp-1">
                                {act.body}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {act.type === 'task' && act.status !== 'COMPLETED' && onCompleteTask && rawTaskId && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onCompleteTask({ id: rawTaskId, subject: act.title });
                              }}
                              title="Mark Task Completed"
                              className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white border border-emerald-200 text-[10px] font-extrabold inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Check className="w-3 h-3" />
                              <span>Complete</span>
                            </button>
                          )}

                          <div className="text-right text-[11px] font-semibold text-slate-400 whitespace-nowrap">
                            {act.timestamp ? (
                              <>
                                <span>{formatDate(act.timestamp)}</span>
                                <span className="mx-1">at</span>
                                <span>{formatTime(act.timestamp)}</span>
                              </>
                            ) : (
                              '—'
                            )}
                          </div>
                        </div>
                      </div>

                      {!collapsed && act.type !== 'stage_change' && (
                        <div className="px-4 pb-3.5 pt-0 pl-14 space-y-2 border-t border-slate-50">
                          {act.body ? (
                            <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap pt-2">
                              {act.body}
                            </p>
                          ) : (
                            <p className="text-xs text-slate-400 italic pt-2">
                              No additional notes attached.
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                            {actorName && (
                              <span>
                                By <strong className="text-slate-700">{actorName}</strong>
                              </span>
                            )}
                            {act.dueDate && act.type === 'task' && (
                              <span>
                                Due{' '}
                                <strong className="text-slate-700">
                                  {formatDate(act.dueDate)} {formatTime(act.dueDate)}
                                </strong>
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
