import { useState } from 'react';
import {
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Edit3,
  Trash2,
  ListTodo,
  RefreshCw,
  Search,
  FileText
} from 'lucide-react';

export default function RecordPageLayout({
  backLabel = 'Back',
  onBack,
  title,
  subtitle,
  icon,
  badges,
  highlights = [],
  aboutTitle = 'About this record',
  properties = [],
  headerActions,
  onEdit,
  onDelete,
  onScheduleTask,
  onRefresh,
  refreshing = false,
  canQuickNote = false,
  timelineComponent,
  associationsComponent,
  overviewComponent,
  initialTab = 'activities'
}) {
  const normalizedInitial = initialTab === 'about' ? 'overview' : initialTab;
  const [centerTab, setCenterTab] = useState(normalizedInitial || 'activities'); // 'overview' | 'activities'
  const [aboutOpen, setAboutOpen] = useState(true);
  const [aboutSearch, setAboutSearch] = useState('');

  const filteredProps = (properties || []).filter((prop) => {
    if (!aboutSearch.trim()) return true;
    const q = aboutSearch.trim().toLowerCase();
    return (
      String(prop.label || '').toLowerCase().includes(q) ||
      String(prop.searchText || prop.valueText || '').toLowerCase().includes(q)
    );
  });

  const handleFocusNoteComposer = () => {
    setCenterTab('activities');
    setTimeout(() => {
      document.getElementById('record-note-composer')?.focus();
    }, 50);
  };

  const renderedTimeline = typeof timelineComponent === 'function'
    ? timelineComponent({})
    : timelineComponent;

  const renderedOverview = typeof overviewComponent === 'function'
    ? overviewComponent({
        onSwitchToActivities: () => setCenterTab('activities'),
        onFocusNote: handleFocusNoteComposer
      })
    : overviewComponent;

  return (
    <div className="space-y-4">
      {/* Slim Top Breadcrumb & Primary Action Bar (no duplicate title) */}
      <div className="bg-white rounded-2xl border border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>{backLabel}</span>
          </button>

          {subtitle && (
            <span className="text-[11px] font-bold text-slate-400 px-2 py-0.5 rounded-lg bg-slate-50 border border-slate-200/80 hidden sm:inline-block">
              {subtitle}
            </span>
          )}

          {badges && <div className="flex items-center gap-1.5 flex-wrap">{badges}</div>}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {headerActions}

          {onScheduleTask && (
            <button
              type="button"
              onClick={onScheduleTask}
              className="px-3 py-1.5 rounded-xl border border-orange-200 bg-orange-50 hover:bg-orange-100 text-orange-800 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <ListTodo className="w-3.5 h-3.5" />
              <span>Add Task</span>
            </button>
          )}

          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>
          )}

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition-colors cursor-pointer disabled:opacity-50"
              title="Refresh record & activities"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          )}

          {onDelete && (
            <button
              type="button"
              onClick={onDelete}
              className="p-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 transition-colors cursor-pointer"
              title="Delete record"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* HubSpot 3-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN (~300px / 3 cols): Record Header Card + Quick Actions + About This Record */}
        <aside className="lg:col-span-4 xl:col-span-3 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3.5">
            <div className="flex items-start gap-3">
              {icon && (
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#F7941D] to-[#e6800a] text-white flex items-center justify-center shrink-0 shadow-xs">
                  {icon}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 leading-snug break-words">
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-[11px] font-medium text-slate-400 mt-0.5 truncate">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            {/* HubSpot Quick Action Strip */}
            {(canQuickNote || onScheduleTask || onEdit) && (
              <div className="flex items-center gap-2 pt-1">
                {canQuickNote && (
                  <button
                    type="button"
                    onClick={handleFocusNoteComposer}
                    className="flex-1 py-2 px-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-amber-50 hover:border-amber-200 text-slate-700 hover:text-amber-800 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Note</span>
                  </button>
                )}
                {onScheduleTask && (
                  <button
                    type="button"
                    onClick={onScheduleTask}
                    className="flex-1 py-2 px-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-orange-50 hover:border-orange-200 text-slate-700 hover:text-orange-800 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ListTodo className="w-3.5 h-3.5" />
                    <span>Task</span>
                  </button>
                )}
                {onEdit && (
                  <button
                    type="button"
                    onClick={onEdit}
                    className="flex-1 py-2 px-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit</span>
                  </button>
                )}
              </div>
            )}

            {highlights.length > 0 && (
              <div className="pt-2.5 border-t border-slate-100 space-y-2">
                {highlights.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="text-slate-500 font-medium shrink-0">{item.label}</span>
                    <div className="text-right font-bold text-slate-900 min-w-0">
                      {item.value}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* About This Record Collapsible Property Panel */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <button
              type="button"
              onClick={() => setAboutOpen((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50/70 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2">
                {aboutOpen ? (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                )}
                <span className="text-xs font-extrabold text-slate-900">{aboutTitle}</span>
              </div>
              <span className="text-[11px] font-bold text-slate-400">{properties.length}</span>
            </button>

            {aboutOpen && (
              <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-2.5">
                {properties.length > 6 && (
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={aboutSearch}
                      onChange={(e) => setAboutSearch(e.target.value)}
                      placeholder="Filter properties..."
                      className="w-full pl-8 pr-2.5 py-1.5 text-[11px] font-medium bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-orange-400/20 focus:border-[#F7941D]"
                    />
                  </div>
                )}

                <div className="divide-y divide-slate-100">
                  {filteredProps.map((prop) => (
                    <div key={prop.label} className="py-2 first:pt-0.5 last:pb-0">
                      <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                        {prop.label}
                      </p>
                      <div className="mt-0.5 text-xs font-semibold text-slate-800 break-words">
                        {prop.value || <span className="text-slate-400">--</span>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* CENTER COLUMN (flex-1 / 6 cols): Purposeful Overview vs Activities */}
        <section className="lg:col-span-8 xl:col-span-6 space-y-4 min-w-0">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="grid grid-cols-2 border-b border-slate-200 bg-slate-50/50">
              {[
                { id: 'overview', label: 'Overview & Catch-up' },
                { id: 'activities', label: 'Activities & Timeline' }
              ].map((tab) => {
                const isActive = centerTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCenterTab(tab.id)}
                    className={`py-3 text-xs font-extrabold transition-all border-b-2 cursor-pointer ${
                      isActive
                        ? 'bg-white text-slate-900 border-[#F7941D]'
                        : 'text-slate-500 hover:text-slate-800 border-transparent'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="p-4 sm:p-5">
              {centerTab === 'activities' && renderedTimeline}
              {centerTab === 'overview' && renderedOverview}
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN (~290px / 3 cols): Open Tasks & Live Associations */}
        <aside className="lg:col-span-12 xl:col-span-3 space-y-3.5">
          {associationsComponent}
        </aside>
      </div>
    </div>
  );
}
