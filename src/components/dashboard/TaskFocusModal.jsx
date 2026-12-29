import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  ExternalLink,
  Calendar,
  Clock,
  Briefcase,
  Users,
  Building2,
  UserCheck,
  Bell,
  Repeat,
  Tag,
  Edit3,
  SkipForward
} from 'lucide-react';
import RichTextEditor from '../common/RichTextEditor';
import { sanitizeTaskHtml } from '../../utils/taskHtmlUtils';
import { formatDateTime } from '../../utils/dateFilterUtils';

/**
 * Guided "Start Tasks" Queue Player for sequential follow-up execution.
 */
export default function TaskFocusModal({
  isOpen,
  onClose,
  queueTasks = [],
  currentIndex = 0,
  onSelectIndex,
  getOwnerLabel,
  getHandlerNames,
  pipelines = [],
  onCompleteTask,
  onSnoozeTask,
  onSaveNotes,
  canEdit = true
}) {
  const [copiedKey, setCopiedKey] = useState('');
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [draftNotes, setDraftNotes] = useState('');
  const [isBusy, setIsBusy] = useState(false);

  if (!isOpen) return null;

  const safeIndex = Math.min(Math.max(0, currentIndex), Math.max(0, queueTasks.length - 1));
  const task = queueTasks[safeIndex] || null;
  const total = queueTasks.length;

  const resolveDealStageLabel = (deal) => {
    const pipe = pipelines.find(p => String(p.id) === String(deal.pipeline));
    const st = pipe?.stages?.find(s => String(s.id) === String(deal.dealstage));
    return st?.label || deal.dealstage || 'Unknown Stage';
  };

  const handleCopy = (key, text) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1600);
  };

  const handleCompleteAndAdvance = async () => {
    if (!task || isBusy) return;
    setIsBusy(true);
    try {
      if (!isTaskDone) {
        await onCompleteTask(task);
      }
      setIsEditingNotes(false);
      onSelectIndex(safeIndex + 1 < total ? safeIndex + 1 : total);
    } finally {
      setIsBusy(false);
    }
  };

  const handleSnoozeAndAdvance = async (preset) => {
    if (!task || isBusy) return;
    setIsBusy(true);
    try {
      await onSnoozeTask(task, preset);
      setIsEditingNotes(false);
      onSelectIndex(safeIndex + 1 < total ? safeIndex + 1 : total);
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveInlineNotes = async () => {
    if (!task || isBusy) return;
    setIsBusy(true);
    try {
      await onSaveNotes(task, draftNotes);
      setIsEditingNotes(false);
    } finally {
      setIsBusy(false);
    }
  };

  const isAllDone = !task || currentIndex >= total;
  const isTaskDone = task?.status === 'COMPLETED';
  const isOverdue = task && !isTaskDone && task.dueDate && new Date(task.dueDate).getTime() < new Date().getTime();

  return createPortal(
    <div className="fixed inset-0 z-[9995] flex items-center justify-center p-3 sm:p-6 bg-slate-950/55 backdrop-blur-sm animate-fade-in">
      <div className="bg-white rounded-3xl max-w-4xl w-full border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/80 flex items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="px-3 py-1 rounded-full bg-gradient-to-r from-[#F7941D] to-[#EE3124] text-white text-xs font-extrabold">
              Focus Queue
            </span>
            {!isAllDone && (
              <span className="text-xs font-extrabold text-slate-700">
                Task {safeIndex + 1} of {total}
              </span>
            )}
            {task?.queueNames?.length > 0 && (
              <span className="px-2.5 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-bold inline-flex items-center gap-1">
                <Tag className="w-3 h-3" />
                {task.queueNames.join(', ')}
              </span>
            )}
            {isOverdue && (
              <span className="px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-bold">
                Overdue
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Progress Bar */}
        {total > 0 && (
          <div className="h-1 bg-slate-100 w-full shrink-0">
            <div
              className="h-full bg-gradient-to-r from-[#00A389] to-emerald-500 transition-all duration-300"
              style={{ width: `${Math.min(100, Math.round(((isAllDone ? total : safeIndex + 1) / total) * 100))}%` }}
            />
          </div>
        )}

        {/* Body */}
        {isAllDone ? (
          <div className="p-12 text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-9 h-9" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-extrabold text-slate-900">Queue Complete!</h3>
              <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
                You have reviewed all {total} task{total === 1 ? '' : 's'} in this queue.
              </p>
            </div>
            <div className="flex justify-center gap-2.5 pt-2">
              {total > 0 && (
                <button
                  type="button"
                  onClick={() => onSelectIndex(0)}
                  className="px-4 py-2 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  Restart Queue
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2 rounded-full bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer"
              >
                Back to Tasks
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Left Pane: Task Script & Notes */}
            <div className="lg:col-span-7 space-y-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                    isTaskDone
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-100 text-slate-700 border-slate-200'
                  }`}>
                    {task.status.replace(/_/g, ' ')}
                  </span>
                  <span className="text-xs text-slate-500 font-semibold flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-amber-500" />
                    {task.dueDate ? formatDateTime(task.dueDate) : 'No due date'}
                  </span>
                </div>
                <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 leading-snug">
                  {task.subject}
                </h2>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                    Follow-up Notes / Script
                  </span>
                  <div className="flex items-center gap-2">
                    {task.body && (
                      <button
                        type="button"
                        onClick={() => handleCopy('script', task.body)}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedKey === 'script' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedKey === 'script' ? 'Copied!' : 'Copy Script'}</span>
                      </button>
                    )}
                    {canEdit && !isEditingNotes && (
                      <button
                        type="button"
                        onClick={() => {
                          setDraftNotes(task.rawBody || task.body || '');
                          setIsEditingNotes(true);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 border border-slate-200 text-[11px] font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit Notes</span>
                      </button>
                    )}
                  </div>
                </div>

                {isEditingNotes ? (
                  <div className="space-y-2">
                    <RichTextEditor value={draftNotes} onChange={setDraftNotes} />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setIsEditingNotes(false)}
                        className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-600 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleSaveInlineNotes}
                        className="px-3.5 py-1.5 rounded-lg bg-[#00A389] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? 'Saving...' : 'Save Notes'}
                      </button>
                    </div>
                  </div>
                ) : task.rawBody || task.body ? (
                  <div
                    className="p-3.5 rounded-xl bg-white border border-slate-200/80 text-xs sm:text-sm text-slate-800 leading-relaxed max-h-64 overflow-y-auto [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-[#00A389] [&_a]:underline"
                    dangerouslySetInnerHTML={{ __html: sanitizeTaskHtml(task.rawBody || task.body) }}
                  />
                ) : (
                  <div className="p-4 rounded-xl bg-white border border-dashed border-slate-200 text-xs text-slate-400 text-center">
                    No notes or script attached to this task.
                  </div>
                )}
              </div>
            </div>

            {/* Right Pane: Linked Deal, Thread Link, Contact, Metadata */}
            <div className="lg:col-span-5 space-y-3">
              {/* Linked Deals */}
              {(task.associatedDeals || []).length > 0 && (
                <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-2.5">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                    <Briefcase className="w-3.5 h-3.5" />
                    <span>Associated Deal{task.associatedDeals.length > 1 ? 's' : ''}</span>
                  </div>
                  {task.associatedDeals.map((d) => {
                    const handlers = getHandlerNames ? getHandlerNames(d.handlerUserIds) : [];
                    return (
                      <div key={d.id} className="p-3 rounded-xl bg-white border border-emerald-200/80 space-y-2">
                        <div className="font-extrabold text-xs sm:text-sm text-slate-900">
                          {d.dealname}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold">
                            {resolveDealStageLabel(d)}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 font-extrabold">
                            ${Number(d.amount || 0).toLocaleString()}
                          </span>
                        </div>
                        {handlers.length > 0 && (
                          <div className="text-[11px] text-purple-700 font-bold">
                            Handled by: {handlers.join(', ')}
                          </div>
                        )}
                        {d.platformThreadUrl && (
                          <a
                            href={d.platformThreadUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full px-3 py-2 rounded-xl bg-[#00A389] hover:bg-[#008f77] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <span>Open Upwork / Thread URL</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Linked Contacts */}
              {(task.associatedContacts || []).length > 0 && (
                <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200 space-y-2">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    <span>Associated Contacts</span>
                  </div>
                  {task.associatedContacts.map((c) => (
                    <div key={c.id} className="p-2.5 rounded-xl bg-white border border-blue-200/80 text-xs space-y-1">
                      <div className="font-bold text-slate-900">{c.name}</div>
                      {c.email && (
                        <div className="flex items-center justify-between gap-2 text-slate-600">
                          <span className="truncate">{c.email}</span>
                          <button
                            type="button"
                            onClick={() => handleCopy(`email-${c.id}`, c.email)}
                            className="text-[10px] font-bold text-blue-600 hover:underline shrink-0 cursor-pointer"
                          >
                            {copiedKey === `email-${c.id}` ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      )}
                      {c.phone && <div className="text-slate-500 font-mono text-[11px]">{c.phone}</div>}
                    </div>
                  ))}
                </div>
              )}

              {/* Linked Companies */}
              {(task.associatedCompanies || []).length > 0 && (
                <div className="p-3.5 rounded-2xl bg-orange-50/70 border border-orange-200 space-y-1.5">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-orange-700 flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5" />
                    <span>Associated Companies</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {task.associatedCompanies.map(co => (
                      <span key={co.id} className="px-2.5 py-1 rounded-lg bg-white border border-orange-200 text-xs font-bold text-slate-900">
                        {co.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Task Meta */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 grid grid-cols-2 gap-2.5 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                    <UserCheck className="w-3 h-3" /> Assigned To
                  </span>
                  <div className="font-bold text-slate-800 mt-0.5">{getOwnerLabel(task.hubspot_owner_id)}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                    <Bell className="w-3 h-3" /> Reminder
                  </span>
                  <div className="font-bold text-slate-800 mt-0.5">{task.reminderLabel || 'No reminder'}</div>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                    <Repeat className="w-3 h-3" /> Repeat
                  </span>
                  <div className="font-bold text-slate-800 mt-0.5">
                    {task.repeatEnabled ? `Every ${task.repeatCount} ${(task.repeatUnit || '').toLowerCase()}` : 'No'}
                  </div>
                </div>
                {task.hubspotUrl && (
                  <div className="flex items-end">
                    <a
                      href={task.hubspotUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-bold text-[#EE3124] hover:underline inline-flex items-center gap-1"
                    >
                      <span>HubSpot</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Footer Control Bar */}
        {!isAllDone && (
          <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safeIndex === 0}
                onClick={() => { setIsEditingNotes(false); onSelectIndex(Math.max(0, safeIndex - 1)); }}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsEditingNotes(false);
                  onSelectIndex(safeIndex + 1 < total ? safeIndex + 1 : total);
                }}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" />
                <span>Skip</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 bg-white border border-slate-200 rounded-xl p-1">
                  <span className="px-1.5 text-[10px] font-extrabold uppercase text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3" /> Snooze:
                  </span>
                  {[
                    { key: 'IN_1_HOUR', label: '+1h' },
                    { key: 'IN_3_HOURS', label: '+3h' },
                    { key: 'TOMORROW', label: 'Tomorrow' },
                    { key: 'IN_2_BD', label: '+2 BD' }
                  ].map(s => (
                    <button
                      key={s.key}
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleSnoozeAndAdvance(s.key)}
                      className="px-2 py-1 rounded-lg hover:bg-amber-50 text-xs font-bold text-amber-700 cursor-pointer disabled:opacity-50"
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleCompleteAndAdvance}
                  className="px-5 py-2 rounded-full bg-[#00A389] hover:bg-[#008f77] text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isTaskDone ? 'Already Completed — Next' : 'Complete & Next'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
