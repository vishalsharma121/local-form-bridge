import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Menu,
  RefreshCw,
  Search,
  LogOut,
  ChevronRight,
  Radio,
  CheckCircle2,
  Calendar,
  Bell,
  Clock,
  AlertTriangle,
  ExternalLink,
  Check
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatDateTime } from '../../utils/dateFilterUtils';

export default function Header({
  activeTab,
  onRefresh,
  loading,
  searchQuery,
  setSearchQuery,
  onLogout,
  setIsMobileOpen,
  autoSync,
  setAutoSync,
  countdown = 10,
  syncSuccess = false,
  dateRange = 'all',
  setDateRange,
  customStart = '',
  setCustomStart,
  customEnd = '',
  setCustomEnd,
  user = null,
  tasks = [],
  canEditTasks = true,
  onOpenTasks,
  onSelectTask,
  onCompleteTask
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showReminderMenu, setShowReminderMenu] = useState(false);
  const [reminderFilterTab, setReminderFilterTab] = useState('overdue'); // 'reminders' | 'overdue'
  const [onlyMyTasks, setOnlyMyTasks] = useState(false);
  const [notifPerm, setNotifPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
  const notifiedIdsRef = useRef(new Set());
  const bellWrapRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!showReminderMenu) return;
    const onOutside = (e) => {
      if (bellWrapRef.current && !bellWrapRef.current.contains(e.target)) {
        setShowReminderMenu(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [showReminderMenu]);

  const myUserId = Number(user?.id || user?.userId || 0);
  const myNameLower = (user?.name || '').toLowerCase().trim();

  const { dueReminders, dueTodayList, overdueList } = useMemo(() => {
    const nowDt = new Date(nowMs);
    const startToday = new Date(nowDt.getFullYear(), nowDt.getMonth(), nowDt.getDate(), 0, 0, 0, 0).getTime();
    const endToday = new Date(nowDt.getFullYear(), nowDt.getMonth(), nowDt.getDate(), 23, 59, 59, 999).getTime();

    const reminders = [];
    const todayItems = [];
    const overdue = [];

    for (const t of tasks || []) {
      if (!t || t.status === 'COMPLETED') continue;
      if (onlyMyTasks && myUserId) {
        const isHandler = Array.isArray(t.dealHandlerUserIds) && t.dealHandlerUserIds.includes(myUserId);
        const isCreator = Number(t.created_by_user_id || 0) === myUserId;
        const dealsMatch = myNameLower && (t.associatedDeals || []).some(d => (d.dealname || '').toLowerCase().includes(myNameLower));
        if (!isHandler && !isCreator && !dealsMatch) continue;
      }

      if (t.reminderAt) {
        const rMs = new Date(t.reminderAt).getTime();
        if (!isNaN(rMs) && rMs >= nowMs - 12 * 60 * 60 * 1000 && rMs <= nowMs + 24 * 60 * 60 * 1000) {
          reminders.push(t);
        }
      }
      if (t.dueDate) {
        const dMs = new Date(t.dueDate).getTime();
        if (!isNaN(dMs)) {
          if (dMs < nowMs) {
            overdue.push(t);
          } else if (dMs >= startToday && dMs <= endToday) {
            todayItems.push(t);
          }
        }
      }
    }

    reminders.sort((a, b) => new Date(a.reminderAt) - new Date(b.reminderAt));
    todayItems.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
    overdue.sort((a, b) => new Date(b.dueDate) - new Date(a.dueDate));

    return { dueReminders: reminders, dueTodayList: todayItems, overdueList: overdue };
  }, [tasks, nowMs, onlyMyTasks, myUserId, myNameLower]);

  useEffect(() => {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    for (const t of dueReminders) {
      const rMs = new Date(t.reminderAt).getTime();
      if (rMs <= nowMs && rMs >= nowMs - 5 * 60 * 1000 && !notifiedIdsRef.current.has(t.id)) {
        notifiedIdsRef.current.add(t.id);
        try {
          const n = new Notification(`Task Reminder: ${t.subject}`, {
            body: t.reminderLabel || (t.dueDate ? `Due ${formatDateTime(t.dueDate)}` : 'Follow-up task reminder')
          });
          n.onclick = () => {
            window.focus();
            if (onSelectTask) onSelectTask(t);
            else if (onOpenTasks) onOpenTasks('due_today');
          };
        } catch {
          // Ignore browser notification exceptions
        }
      }
    }
  }, [dueReminders, nowMs, onOpenTasks, onSelectTask]);

  const activeUrgentCount = dueReminders.length + dueTodayList.length;
  const alertBadgeCount = activeUrgentCount > 0 ? activeUrgentCount : overdueList.length;
  const reminderTabItems = [...dueReminders, ...dueTodayList.filter(t => !dueReminders.some(r => r.id === t.id))];
  const visibleBellItems = (reminderFilterTab === 'reminders' && reminderTabItems.length > 0)
    ? reminderTabItems
    : (reminderFilterTab === 'reminders' ? [] : overdueList);
  const getBreadcrumbTitle = () => {
    switch (activeTab) {
      case 'overview':
        return { title: 'Executive Overview', desc: 'Real-time CRM metrics, analytics & activity stream' };
      case 'contacts':
        return { title: 'Contacts Directory', desc: 'Manage lead submissions, view contact details, and export data' };
      case 'companies':
        return { title: 'Companies Directory', desc: 'Manage HubSpot company organizations and domains' };
      case 'deals':
        return { title: 'Deals & Sales Pipeline', desc: 'Manage HubSpot deals, stages, and company associations' };
      case 'tasks':
        return { title: 'Tasks & Follow-ups', desc: 'Manage HubSpot tasks, due dates, queues, and CRM associations' };
      case 'error-logs':
        return { title: 'Sync Error History', desc: 'Audit sync failures and retry queue items' };
      case 'retry-queue':
        return { title: 'Retry Queue', desc: 'Manage automated re-sync pipeline operations' };
      case 'activity-feed':
        return { title: 'Activity Stream Log', desc: 'Live event stream of lead submissions & CRM updates' };
      case 'preview':
        return { title: 'Form Showcase & Live Tester', desc: 'Test lead submission pipeline & public form preview' };
      case 'team-members':
        return { title: 'Team Members & Role Access', desc: 'Manage independent sales team users and role permissions' };
      case 'settings':
        return { title: 'System Settings & Diagnostics', desc: 'API health checks & credentials status' };
      default:
        return { title: 'Analytics Dashboard', desc: 'Management console' };
    }
  };

  const breadcrumb = getBreadcrumbTitle();
  const formattedCountdown = String(countdown).padStart(2, '0');

  return (
    <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md transition-all py-3 px-4 sm:px-6 lg:rounded-2xl border-b lg:border border-slate-200/80 shadow-[0_4px_24px_rgba(0,0,0,0.03)] shrink-0">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">

        {/* Left: Title & Breadcrumbs */}
        <div className="flex items-center gap-3">
          <button
            onClick={() => setIsMobileOpen(true)}
            className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 lg:hidden"
            aria-label="Open Mobile Menu"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div>
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-400">
              <Link to="/" className="hover:text-[#EE3124] transition-colors">
                StarkEdge
              </Link>
              <ChevronRight className="w-3 h-3 text-slate-300" />
              <span className="text-slate-700 font-bold capitalize">{activeTab}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
              {breadcrumb.title}
            </h1>
          </div>
        </div>

        {/* Middle: Integrated Search Control */}
        <div className="flex items-center gap-3 flex-1 max-w-md mx-0 md:mx-4">
          <div className="relative w-full">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search contacts, companies, deals, tasks..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm bg-slate-100/80 border border-slate-200/90 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] focus:bg-white transition-all shadow-inner"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 hover:text-slate-600"
              >
                Clear
              </button>
            )}
          </div>
        </div>

        {/* Right: Actions & Date Filters */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Date Range Selector Pill */}
          <div className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-xl border border-slate-200/90 shadow-2xs">
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <span className="text-xs font-semibold text-slate-500 hidden sm:inline">Timeframe:</span>
            <select
              value={dateRange}
              onChange={(e) => setDateRange && setDateRange(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none cursor-pointer pr-1"
            >
              <option value="all">All-time</option>
              <option value="today">Today</option>
              <option value="7days">Last 7 Days</option>
              <option value="30days">Last 30 Days</option>
              <option value="custom">Custom Range</option>
            </select>

            {dateRange === 'custom' && (
              <div className="flex items-center gap-1.5 ml-1 border-l border-slate-200 pl-2">
                <input
                  type="date"
                  value={customStart}
                  onChange={(e) => setCustomStart && setCustomStart(e.target.value)}
                  className="bg-slate-100 px-1.5 py-0.5 rounded text-[11px] font-mono text-slate-800"
                />
                <span className="text-[10px] text-slate-400">to</span>
                <input
                  type="date"
                  value={customEnd}
                  onChange={(e) => setCustomEnd && setCustomEnd(e.target.value)}
                  className="bg-slate-100 px-1.5 py-0.5 rounded text-[11px] font-mono text-slate-800"
                />
              </div>
            )}
          </div>

          {/* Live Auto-Sync Toggle Button */}
          <button
            onClick={() => setAutoSync(!autoSync)}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
              autoSync
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200/80 hover:bg-emerald-100'
                : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
            }`}
            title={
              autoSync
                ? `Live Auto-sync active. Refetches in ${formattedCountdown}s. Click to pause.`
                : 'Auto-sync paused. Click to enable live countdown.'
            }
          >
            <Radio className={`w-3.5 h-3.5 ${autoSync ? 'text-emerald-600 animate-pulse' : 'text-slate-400'}`} />
            {autoSync ? (
              <span className="flex items-center gap-1 font-mono font-bold text-xs">
                <span>Sync in</span>
                <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-extrabold border border-emerald-300/80">
                  {formattedCountdown}s
                </span>
              </span>
            ) : (
              <span>Auto-Sync Off</span>
            )}
          </button>

          {/* StarkEdge Gradient "Sync Now" Button */}
          <button
            onClick={onRefresh}
            disabled={loading}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all border-0 shadow-sm disabled:opacity-60 cursor-pointer ${
              syncSuccess
                ? 'bg-emerald-600 text-white shadow-emerald-500/20'
                : 'bg-gradient-to-r from-[#F7941D] to-[#EE3124] hover:from-[#e58312] hover:to-[#d82417] text-white shadow-orange-500/20 active:scale-95'
            }`}
            title="Force immediate sync of contacts, companies, and deals from HubSpot"
          >
            {syncSuccess ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-white animate-bounce" />
                <span>Synced!</span>
              </>
            ) : (
              <>
                <RefreshCw className={`w-4 h-4 text-white ${loading ? 'animate-spin' : ''}`} />
                <span>{loading ? 'Syncing...' : 'Sync Now'}</span>
              </>
            )}
          </button>

          {/* Live Task Reminder & Overdue Bell */}
          {tasks.length > 0 && (
            <div ref={bellWrapRef} className="relative">
              <button
                type="button"
                onClick={() => setShowReminderMenu(prev => !prev)}
                className={`relative p-2 rounded-xl border transition-colors cursor-pointer ${
                  dueReminders.length > 0
                    ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
                    : overdueList.length > 0
                      ? 'bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100'
                      : 'bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200'
                }`}
                title="Task reminders & overdue follow-ups"
              >
                <Bell className="w-4 h-4" />
                {alertBadgeCount > 0 && (
                  <span className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold text-white flex items-center justify-center ${
                    dueReminders.length > 0 ? 'bg-amber-500' : 'bg-rose-600'
                  }`}>
                    {alertBadgeCount > 99 ? '99+' : alertBadgeCount}
                  </span>
                )}
              </button>

              {showReminderMenu && (
                <div className="absolute right-0 mt-2 w-[380px] max-w-[calc(100vw-24px)] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden z-[9990]">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-extrabold text-slate-900">Task Reminders &amp; Overdue</div>
                        <div className="text-[11px] text-slate-500">
                          {reminderTabItems.length} due/upcoming • {overdueList.length} overdue
                        </div>
                      </div>
                      {notifPerm === 'default' && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const perm = await Notification.requestPermission();
                              setNotifPerm(perm);
                            } catch { /* ignore */ }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-800 text-[10px] font-extrabold cursor-pointer"
                        >
                          Enable Alerts
                        </button>
                      )}
                      {notifPerm === 'granted' && (
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-700 text-[10px] font-extrabold">
                          Alerts On
                        </span>
                      )}
                      {notifPerm === 'denied' && (
                        <span
                          title="Notifications are blocked in your browser site settings"
                          className="px-2 py-0.5 rounded-lg bg-slate-200 text-slate-600 text-[10px] font-bold"
                        >
                          Blocked
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center bg-white p-0.5 rounded-xl border border-slate-200 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setReminderFilterTab('reminders')}
                          className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                            reminderFilterTab === 'reminders' ? 'bg-amber-500 text-white' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Reminders ({reminderTabItems.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setReminderFilterTab('overdue')}
                          className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                            reminderFilterTab === 'overdue' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Overdue ({overdueList.length})
                        </button>
                      </div>

                      {myUserId > 0 && (
                        <button
                          type="button"
                          onClick={() => setOnlyMyTasks(prev => !prev)}
                          className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors ${
                            onlyMyTasks
                              ? 'bg-teal-50 border-[#0091ae]/40 text-[#007a8c]'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {onlyMyTasks ? 'My Tasks ✓' : 'All Tasks'}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {visibleBellItems.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-400">
                        {reminderFilterTab === 'reminders'
                          ? 'No reminders or tasks due in the next 24 hours.'
                          : 'No overdue tasks found.'}
                      </div>
                    ) : (
                      visibleBellItems.slice(0, 20).map((t) => {
                        const dealObj = t.associatedDeals?.[0];
                        const contactObj = t.associatedContacts?.[0];
                        const contextLabel = dealObj?.dealname || contactObj?.name || (t.queueNames || [])[0] || '';
                        const isRemTab = reminderFilterTab === 'reminders';

                        return (
                          <div
                            key={`${reminderFilterTab}-${t.id}`}
                            onClick={() => {
                              setShowReminderMenu(false);
                              if (onSelectTask) onSelectTask(t);
                              else if (onOpenTasks) onOpenTasks(isRemTab ? 'due_today' : 'overdue');
                            }}
                            className={`px-4 py-2.5 transition-colors cursor-pointer flex items-start justify-between gap-2.5 ${
                              isRemTab ? 'hover:bg-amber-50/50' : 'hover:bg-rose-50/40'
                            }`}
                          >
                            <div className="flex items-start gap-2.5 min-w-0 flex-1">
                              {isRemTab
                                ? <Clock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                                : <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />}
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="text-xs font-bold text-slate-900 truncate">{t.subject}</div>
                                {contextLabel && (
                                  <div className="text-[11px] font-bold text-emerald-700 truncate">
                                    {contextLabel}
                                  </div>
                                )}
                                <div className={`text-[10px] font-semibold ${isRemTab ? 'text-amber-700' : 'text-rose-600'}`}>
                                  {isRemTab && t.reminderAt
                                    ? `${t.reminderLabel || 'Reminder'} • ${formatDateTime(t.reminderAt)}`
                                    : (t.dueDate ? `Due ${formatDateTime(t.dueDate)}` : 'No due date')}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0 pt-0.5" onClick={(e) => e.stopPropagation()}>
                              {dealObj?.platformThreadUrl && (
                                <a
                                  href={dealObj.platformThreadUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title="Open Upwork / Thread URL"
                                  className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                              {canEditTasks && onCompleteTask && (
                                <button
                                  type="button"
                                  onClick={() => onCompleteTask(t)}
                                  title="Mark Completed"
                                  className="p-1.5 rounded-lg bg-slate-100 hover:bg-emerald-600 hover:text-white text-slate-600 cursor-pointer transition-colors"
                                >
                                  <Check className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowReminderMenu(false);
                        if (onOpenTasks) onOpenTasks('overdue');
                      }}
                      className="text-xs font-extrabold text-rose-600 hover:underline cursor-pointer"
                    >
                      View Overdue ({overdueList.length}) →
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowReminderMenu(false);
                        if (onOpenTasks) onOpenTasks('all');
                      }}
                      className="text-xs font-extrabold text-[#00A389] hover:underline cursor-pointer"
                    >
                      All Tasks →
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Logout Action */}
          <button
            onClick={onLogout}
            className="p-2 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 transition-colors"
            title="Sign out of admin session"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
}


