import { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ArrowUpRight,
  Mail,
  Phone,
  Globe,
  Check,
  Clock,
  Plus
} from 'lucide-react';
import { formatDate, formatTime } from '../../../utils/dateFilterUtils';

function AssociationSection({ title, count, emptyMessage, actionButton = null, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
      <div className="px-4 py-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-2 text-left hover:text-[#D97706] transition-colors cursor-pointer"
        >
          {open ? (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronRight className="w-4 h-4 text-slate-400" />
          )}
          <span className="text-xs font-extrabold text-slate-900">
            {title} ({count})
          </span>
        </button>

        {actionButton}
      </div>

      {open && (
        <div className="px-4 pb-3.5 pt-0.5 space-y-2 border-t border-slate-100">
          {count === 0 ? (
            <p className="text-xs text-slate-400 py-2">{emptyMessage}</p>
          ) : (
            children
          )}
        </div>
      )}
    </div>
  );
}

export default function RecordAssociationsSidebar({
  tasks = [],
  onCompleteTask,
  onAddTask,
  contacts = [],
  companies = [],
  deals = [],
  showContacts = true,
  showCompanies = true,
  showDeals = false,
  onOpenContact,
  onOpenCompany,
  onOpenDeal,
  resolveDealStageLabel,
  extraCards = null
}) {
  const [renderNowMs] = useState(() => Date.now());
  const openTasks = (tasks || []).filter((t) => String(t.status || '').toUpperCase() !== 'COMPLETED');

  return (
    <div className="space-y-3.5">
      {/* Open Follow-up Tasks Panel */}
      <AssociationSection
        title="Open Tasks"
        count={openTasks.length}
        emptyMessage="No open tasks on this record."
        actionButton={onAddTask ? (
          <button
            type="button"
            onClick={onAddTask}
            className="text-[11px] font-extrabold text-[#D97706] hover:text-[#B45309] inline-flex items-center gap-0.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        ) : null}
      >
        {openTasks.slice(0, 6).map((t) => {
          const dueRaw = t.dueDate || t.timestamp;
          const isOverdue = dueRaw ? new Date(dueRaw).getTime() < renderNowMs : false;
          return (
            <div
              key={t.id}
              className="p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 flex items-start justify-between gap-2"
            >
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                  {t.subject || t.title || 'Follow-up Task'}
                </p>
                {dueRaw && (
                  <p className={`text-[10px] font-bold mt-1 inline-flex items-center gap-1 ${isOverdue ? 'text-rose-600' : 'text-slate-500'}`}>
                    <Clock className="w-3 h-3 shrink-0" />
                    <span>
                      {formatDate(dueRaw)} {formatTime(dueRaw)}
                    </span>
                  </p>
                )}
              </div>

              {onCompleteTask && (
                <button
                  type="button"
                  onClick={() => onCompleteTask(t)}
                  title="Mark Completed"
                  className="p-1.5 rounded-lg bg-white hover:bg-emerald-600 text-slate-500 hover:text-white border border-slate-200 hover:border-emerald-600 transition-colors cursor-pointer shrink-0"
                >
                  <Check className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </AssociationSection>

      {showContacts && (
        <AssociationSection
          title="Contacts"
          count={contacts.length}
          emptyMessage="No contacts associated with this record."
        >
          {contacts.map((c) => (
            <div
              key={c.id}
              onClick={() => onOpenContact && onOpenContact(c)}
              className={`p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 transition-all ${
                onOpenContact
                  ? 'hover:bg-orange-50/50 hover:border-orange-200 cursor-pointer group'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900 truncate group-hover:text-[#D97706]">
                  {c.name || c.email || `Contact #${c.id}`}
                </p>
                {onOpenContact && (
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#F7941D] shrink-0" />
                )}
              </div>
              {c.jobTitle && (
                <p className="text-[11px] text-slate-500 truncate mt-0.5">{c.jobTitle}</p>
              )}
              {c.email && (
                <p className="text-[11px] text-slate-500 truncate mt-0.5 inline-flex items-center gap-1 max-w-full">
                  <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="truncate">{c.email}</span>
                </p>
              )}
              {c.phone && (
                <p className="text-[11px] text-slate-500 truncate mt-0.5 flex items-center gap-1">
                  <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                  <span>{c.phone}</span>
                </p>
              )}
            </div>
          ))}
        </AssociationSection>
      )}

      {showCompanies && (
        <AssociationSection
          title="Companies"
          count={companies.length}
          emptyMessage="No companies associated with this record."
        >
          {companies.map((comp) => (
            <div
              key={comp.id}
              onClick={() => onOpenCompany && onOpenCompany(comp)}
              className={`p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 transition-all ${
                onOpenCompany
                  ? 'hover:bg-orange-50/50 hover:border-orange-200 cursor-pointer group'
                  : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900 truncate group-hover:text-[#D97706]">
                  {comp.name || comp.domain || `Company #${comp.id}`}
                </p>
                {onOpenCompany && (
                  <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#F7941D] shrink-0" />
                )}
              </div>
              {comp.domain && (
                <p className="text-[11px] text-slate-500 truncate mt-0.5 flex items-center gap-1">
                  <Globe className="w-3 h-3 text-slate-400 shrink-0" />
                  <span className="truncate">{comp.domain}</span>
                </p>
              )}
              {(comp.industry || comp.type) && (
                <p className="text-[11px] text-slate-400 truncate mt-0.5">
                  {[comp.industry, comp.type].filter(Boolean).join(' • ')}
                </p>
              )}
            </div>
          ))}
        </AssociationSection>
      )}

      {showDeals && (
        <AssociationSection
          title="Deals"
          count={deals.length}
          emptyMessage="No deals associated with this record."
        >
          {deals.map((d) => {
            const stageLabel =
              (resolveDealStageLabel && resolveDealStageLabel(d.stage || d.dealstage)) ||
              d.stage ||
              d.dealstage ||
              'In Progress';
            return (
              <div
                key={d.id}
                onClick={() => onOpenDeal && onOpenDeal(d)}
                className={`p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 transition-all ${
                  onOpenDeal
                    ? 'hover:bg-orange-50/50 hover:border-orange-200 cursor-pointer group'
                    : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-bold text-slate-900 truncate group-hover:text-[#D97706]">
                    {d.name || d.dealname || `Deal #${d.id}`}
                  </p>
                  {onOpenDeal && (
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#F7941D] shrink-0" />
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 mt-1 text-[11px]">
                  <span className="font-bold text-emerald-700">
                    ${Number(d.amount || 0).toLocaleString()}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold truncate max-w-[140px]">
                    {stageLabel}
                  </span>
                </div>
              </div>
            );
          })}
        </AssociationSection>
      )}

      {extraCards}
    </div>
  );
}
