import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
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
  BellOff,
  BellRing,
  Clock,
  AlertTriangle,
  ExternalLink,
  Volume2,
  VolumeX,
  X,
  Users,
  Building2,
  Briefcase,
  CheckSquare
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatDateTime, formatTime } from '../../utils/dateFilterUtils';
import { canUserViewAllTasks } from '../../../lib/taskAccess';
import {
  ALERT_SNOOZE_PRESETS,
  createAlertSnoozeEntry,
  evaluateTaskAlertSnooze,
  getAlertInstanceKeyWithSnooze,
  getBaseAlertKey,
  isAlertHidden
} from '../../utils/alertSnoozeUtils';

function playSoftReminderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [659.25, 880]; // Gentle E5 -> A5 two-tone chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.12 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.3);
    });
  } catch {
    // Ignore autoplay-blocked audio context cleanly
  }
}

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
  contacts = [],
  companies = [],
  deals = [],
  tasks = [],
  onOpenTasks,
  onSelectContact,
  onSelectCompany,
  onSelectDeal,
  onSelectTask
}) {
  const myUserId = Number(user?.id || user?.userId || 0);
  const myNameLower = (user?.name || '').toLowerCase().trim();
  const myEmailLower = (user?.email || '').toLowerCase().trim();
  const canSeeAllTasks = canUserViewAllTasks(user);

  const myTasksStorageKey = `lfb_alerts_my_tasks_${myUserId || 'guest'}`;
  const soundStorageKey = `lfb_alert_sound_${myUserId || 'guest'}`;
  const alertsStorageKey = `lfb_alerts_enabled_${myUserId || 'guest'}`;
  const dismissedStorageKey = `lfb_dismissed_alerts_${myUserId || 'guest'}`;
  const snoozedStorageKey = `lfb_alert_snoozes_${myUserId || 'guest'}`;
  const hiddenStorageKey = `lfb_hidden_alerts_${myUserId || 'guest'}`;

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showReminderMenu, setShowReminderMenu] = useState(false);
  const [reminderFilterTab, setReminderFilterTab] = useState('auto'); // 'auto' | 'reminders' | 'overdue'
  const [onlyMyTasks, setOnlyMyTasks] = useState(() => {
    try {
      const saved = localStorage.getItem(myTasksStorageKey);
      if (saved !== null) return saved === 'true';
    } catch { /* ignore */ }
    return !canSeeAllTasks;
  });
  const [alertsEnabled, setAlertsEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem(alertsStorageKey);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      const saved = localStorage.getItem(soundStorageKey);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [dismissedMap, setDismissedMap] = useState(() => {
    try {
      const raw = localStorage.getItem(dismissedStorageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const [snoozedMap, setSnoozedMap] = useState(() => {
    try {
      const raw = localStorage.getItem(snoozedStorageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const [hiddenAlertMap, setHiddenAlertMap] = useState(() => {
    try {
      const raw = localStorage.getItem(hiddenStorageKey);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const [testAlert, setTestAlert] = useState(null);
  const [notifPerm, setNotifPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
  const [isOmniboxOpen, setIsOmniboxOpen] = useState(false);
  const [activeResultIdx, setActiveResultIdx] = useState(0);
  const notifiedIdsRef = useRef(new Set());
  const bellWrapRef = useRef(null);
  const searchWrapRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsOmniboxOpen(true);
      }
    };
    document.addEventListener('keydown', handleGlobalKeyDown);
    return () => document.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);

  useEffect(() => {
    if (!showReminderMenu && !isOmniboxOpen) return;
    const onOutside = (e) => {
      if (bellWrapRef.current && !bellWrapRef.current.contains(e.target)) {
        setShowReminderMenu(false);
      }
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target)) {
        setIsOmniboxOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [showReminderMenu, isOmniboxOpen]);

  const { omniboxSections, flatOmniboxItems } = useMemo(() => {
    const q = (searchQuery || '').toLowerCase().trim();
    if (q.length < 2) return { omniboxSections: [], flatOmniboxItems: [] };

    const contactMatches = (contacts || [])
      .filter(c =>
        (c.name || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.phone || '').toLowerCase().includes(q)
      )
      .slice(0, 4)
      .map(c => ({
        kind: 'contact',
        key: `contact-${c.id}`,
        title: c.name || c.email || `Contact #${c.id}`,
        subtitle: c.email || c.phone || 'Contact',
        badge: c.lifecyclestage || 'Contact',
        record: c
      }));

    const dealMatches = (deals || [])
      .filter(d =>
        (d.dealname || '').toLowerCase().includes(q) ||
        (d.assigned_to || '').toLowerCase().includes(q) ||
        (d.hubspot_lead_source || '').toLowerCase().includes(q)
      )
      .slice(0, 4)
      .map(d => ({
        kind: 'deal',
        key: `deal-${d.id}`,
        title: d.dealname || `Deal #${d.id}`,
        subtitle: `$${Number(d.amount || 0).toLocaleString()} • ${d.assigned_to || 'Unassigned'}`,
        badge: 'Deal',
        record: d
      }));

    const companyMatches = (companies || [])
      .filter(co =>
        (co.name || '').toLowerCase().includes(q) ||
        (co.domain || '').toLowerCase().includes(q) ||
        (co.industry || '').toLowerCase().includes(q)
      )
      .slice(0, 4)
      .map(co => ({
        kind: 'company',
        key: `company-${co.id}`,
        title: co.name || co.domain || `Company #${co.id}`,
        subtitle: co.domain || co.city || 'Company',
        badge: 'Company',
        record: co
      }));

    const taskMatches = (tasks || [])
      .filter(t =>
        (t.subject || '').toLowerCase().includes(q) ||
        (t.associatedDeals || []).some(d => (d.dealname || '').toLowerCase().includes(q)) ||
        (t.associatedContacts || []).some(c => (c.name || '').toLowerCase().includes(q))
      )
      .slice(0, 4)
      .map(t => ({
        kind: 'task',
        key: `task-${t.id}`,
        title: t.subject || `Task #${t.id}`,
        subtitle: (t.associatedDeals?.[0]?.dealname || t.associatedContacts?.[0]?.name || (t.dueDate ? formatDateTime(t.dueDate) : 'Task')),
        badge: t.status === 'COMPLETED' ? 'Completed' : 'Task',
        record: t
      }));

    const sections = [
      { id: 'deal', label: 'Deals', items: dealMatches },
      { id: 'contact', label: 'Contacts', items: contactMatches },
      { id: 'company', label: 'Companies', items: companyMatches },
      { id: 'task', label: 'Tasks', items: taskMatches }
    ].filter(s => s.items.length > 0);

    return {
      omniboxSections: sections,
      flatOmniboxItems: sections.flatMap(s => s.items)
    };
  }, [searchQuery, contacts, deals, companies, tasks]);

  const handleSelectOmniboxItem = useCallback((item) => {
    if (!item) return;
    setIsOmniboxOpen(false);
    if (item.kind === 'contact' && onSelectContact) onSelectContact(item.record);
    else if (item.kind === 'company' && onSelectCompany) onSelectCompany(item.record);
    else if (item.kind === 'deal' && onSelectDeal) onSelectDeal(item.record);
    else if (item.kind === 'task' && onSelectTask) onSelectTask(item.record);
  }, [onSelectContact, onSelectCompany, onSelectDeal, onSelectTask]);

  const getAlertInstanceKey = useCallback(
    (t) => getAlertInstanceKeyWithSnooze(t, snoozedMap, nowMs),
    [snoozedMap, nowMs]
  );

  const dismissAlert = useCallback((taskOrId) => {
    if (!taskOrId) return;
    const key = typeof taskOrId === 'object' ? getAlertInstanceKey(taskOrId) : String(taskOrId);
    if (!key || key === 'test-alert') {
      setTestAlert(null);
      return;
    }
    setDismissedMap(prev => {
      const next = { ...prev, [key]: Date.now() };
      try { localStorage.setItem(dismissedStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
    if (typeof taskOrId === 'object' && taskOrId.id && snoozedMap[String(taskOrId.id)]) {
      setSnoozedMap(prev => {
        const next = { ...prev };
        delete next[String(taskOrId.id)];
        try { localStorage.setItem(snoozedStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
        return next;
      });
    }
  }, [dismissedStorageKey, snoozedStorageKey, getAlertInstanceKey, snoozedMap]);

  const snoozeTaskAlert = useCallback((task, minutes = 60) => {
    if (!task) return;
    if (task.id === 'test-alert' || task._isTest) {
      setTestAlert(null);
      return;
    }
    const idStr = String(task.id);
    const baseKey = `${idStr}:${task.reminderAt || task.dueDate || ''}`;
    const prevEntry = snoozedMap[idStr];
    notifiedIdsRef.current.delete(baseKey);
    if (prevEntry?.snoozedUntil) {
      notifiedIdsRef.current.delete(`snooze:${idStr}:${prevEntry.snoozedUntil}`);
    }

    const entry = createAlertSnoozeEntry(minutes, Date.now());
    setSnoozedMap(prev => {
      const next = { ...prev, [idStr]: entry };
      try { localStorage.setItem(snoozedStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
    // Ensure a prior dismissal of this alert doesn't suppress the scheduled snooze re-alert
    setDismissedMap(prev => {
      if (!prev[baseKey] && !prev[idStr]) return prev;
      const next = { ...prev };
      delete next[baseKey];
      delete next[idStr];
      try { localStorage.setItem(dismissedStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [snoozedMap, snoozedStorageKey, dismissedStorageKey]);

  const clearTaskAlertSnooze = useCallback((taskId) => {
    if (!taskId) return;
    const idStr = String(taskId);
    setSnoozedMap(prev => {
      if (!prev[idStr]) return prev;
      const next = { ...prev };
      delete next[idStr];
      try { localStorage.setItem(snoozedStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  }, [snoozedStorageKey]);

  const hideTaskFromAlerts = useCallback((task) => {
    if (!task || !task.id) return;
    const baseKey = getBaseAlertKey(task);
    if (!baseKey) return;

    setHiddenAlertMap(prev => {
      const next = { ...prev, [baseKey]: Date.now() };
      try { localStorage.setItem(hiddenStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
    // Also clear any pending snooze so the removed item stays quiet until restored or rescheduled
    const idStr = String(task.id);
    if (snoozedMap[idStr]) {
      clearTaskAlertSnooze(idStr);
    }
  }, [hiddenStorageKey, snoozedMap, clearTaskAlertSnooze]);

  const restoreHiddenAlerts = useCallback(() => {
    setHiddenAlertMap({});
    try { localStorage.removeItem(hiddenStorageKey); } catch { /* ignore */ }
  }, [hiddenStorageKey]);

  const toggleMyTasksPref = () => {
    setOnlyMyTasks(prev => {
      const next = !prev;
      try { localStorage.setItem(myTasksStorageKey, String(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const toggleSoundPref = () => {
    setSoundEnabled(prev => {
      const next = !prev;
      try { localStorage.setItem(soundStorageKey, String(next)); } catch { /* ignore */ }
      if (next && alertsEnabled) playSoftReminderChime();
      return next;
    });
  };

  const toggleAlertsPref = async () => {
    const next = !alertsEnabled;
    try { localStorage.setItem(alertsStorageKey, String(next)); } catch { /* ignore */ }
    setAlertsEnabled(next);
    if (next) {
      if (soundEnabled) playSoftReminderChime();
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        try {
          const perm = await Notification.requestPermission();
          setNotifPerm(perm);
        } catch { /* ignore */ }
      }
    }
  };

  const { dueReminders, dueTodayList, overdueList, triggeredAlerts, hiddenActiveCount } = useMemo(() => {
    const nowDt = new Date(nowMs);
    const startToday = new Date(nowDt.getFullYear(), nowDt.getMonth(), nowDt.getDate(), 0, 0, 0, 0).getTime();
    const endToday = new Date(nowDt.getFullYear(), nowDt.getMonth(), nowDt.getDate(), 23, 59, 59, 999).getTime();

    const reminders = [];
    const todayItems = [];
    const overdue = [];
    const liveAlerts = [];
    let hiddenCount = 0;

    for (const t of tasks || []) {
      if (!t || t.status === 'COMPLETED') continue;
      if (canSeeAllTasks && onlyMyTasks && myUserId) {
        const isOwnerEmail = myEmailLower && t.ownerEmail && t.ownerEmail.toLowerCase().trim() === myEmailLower;
        const isHandler = Array.isArray(t.dealHandlerUserIds) && t.dealHandlerUserIds.includes(myUserId);
        const isCreator = Number(t.created_by_user_id || 0) === myUserId;
        const dealsMatch = myNameLower && (t.associatedDeals || []).some(d => (d.dealname || '').toLowerCase().includes(myNameLower));
        if (!isOwnerEmail && !isHandler && !isCreator && !dealsMatch) continue;
      }

      if (isAlertHidden(t, hiddenAlertMap)) {
        hiddenCount += 1;
        continue;
      }

      let isLiveTrigger = false;
      if (t.reminderAt) {
        const rMs = new Date(t.reminderAt).getTime();
        if (!isNaN(rMs) && rMs >= nowMs - 12 * 60 * 60 * 1000 && rMs <= nowMs + 24 * 60 * 60 * 1000) {
          reminders.push(t);
        }
        // Trigger both current and missed-today reminders (up to 12h lookback)
        if (!isNaN(rMs) && rMs <= nowMs + 2 * 60 * 1000 && rMs >= nowMs - 12 * 60 * 60 * 1000) {
          isLiveTrigger = true;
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
          // Also alert if task hits its exact due minute even without an explicit HubSpot reminder
          if (dMs <= nowMs + 5 * 60 * 1000 && dMs >= nowMs - 15 * 60 * 1000) {
            isLiveTrigger = true;
          }
        }
      }

      const snoozeState = evaluateTaskAlertSnooze(t.id, snoozedMap, nowMs);
      if (snoozeState.isSnoozeDue) {
        isLiveTrigger = true;
      }

      if (isLiveTrigger && !snoozeState.isSnoozed) {
        const alertKey = getAlertInstanceKey(t);
        const dismissedAt = Number(dismissedMap[alertKey] || dismissedMap[String(t.id)] || 0);
        if (!dismissedAt || (nowMs - dismissedAt) > 12 * 60 * 60 * 1000) {
          liveAlerts.push(t);
        }
      }
    }

    reminders.sort((a, b) => new Date(a.reminderAt) - new Date(b.reminderAt));
    todayItems.sort((a, b) => new Date(a.dueDate) - new Date(b.dueDate));
    overdue.sort((a, b) => new Date(b.dueDate) - new Date(a.dueDate));
    liveAlerts.sort((a, b) => new Date(b.reminderAt || b.dueDate || 0) - new Date(a.reminderAt || a.dueDate || 0));

    return {
      dueReminders: reminders,
      dueTodayList: todayItems,
      overdueList: overdue,
      triggeredAlerts: liveAlerts,
      hiddenActiveCount: hiddenCount
    };
  }, [tasks, nowMs, canSeeAllTasks, onlyMyTasks, myUserId, myNameLower, myEmailLower, dismissedMap, snoozedMap, hiddenAlertMap, getAlertInstanceKey]);

  useEffect(() => {
    if (!alertsEnabled) return;
    const newAlerts = triggeredAlerts.filter(t => !notifiedIdsRef.current.has(getAlertInstanceKey(t)));
    if (newAlerts.length === 0) return;

    newAlerts.forEach(t => notifiedIdsRef.current.add(getAlertInstanceKey(t)));
    if (soundEnabled) {
      playSoftReminderChime();
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      for (const t of newAlerts.slice(0, 3)) {
        const dealName = t.associatedDeals?.[0]?.dealname;
        const bodyText = [dealName, t.reminderLabel || (t.dueDate ? `Due ${formatDateTime(t.dueDate)}` : 'Task reminder due')]
          .filter(Boolean)
          .join(' • ');
        try {
          const n = new Notification(`Follow-up Alert: ${t.subject}`, { body: bodyText });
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
  }, [alertsEnabled, triggeredAlerts, soundEnabled, onOpenTasks, onSelectTask, getAlertInstanceKey]);

  const handleTriggerTestAlert = () => {
    const sampleTask = triggeredAlerts[0] || dueReminders[0] || overdueList[0];
    const preview = sampleTask
      ? { ...sampleTask, id: 'test-alert', _isTest: true }
      : {
          id: 'test-alert',
          _isTest: true,
          subject: 'Sample Follow-up Alert: Send Script 1 on Upwork',
          reminderLabel: '30 minutes before',
          dueDate: new Date().toISOString(),
          associatedDeals: [{ dealname: 'upwork - pooja - Nigel Damen' }]
        };
    setTestAlert(preview);
    if (soundEnabled) playSoftReminderChime();
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(`Test Alert: ${preview.subject}`, {
          body: 'Desktop + In-App Task Alerts are working!'
        });
      } catch { /* ignore */ }
    }
  };

  const activeUrgentCount = dueReminders.length + dueTodayList.length;
  const alertBadgeCount = activeUrgentCount > 0 ? activeUrgentCount : overdueList.length;
  const reminderTabItems = [...dueReminders, ...dueTodayList.filter(t => !dueReminders.some(r => r.id === t.id))];
  const effectiveBellTab = reminderFilterTab === 'auto'
    ? (reminderTabItems.length > 0 ? 'reminders' : 'overdue')
    : reminderFilterTab;
  const visibleBellItems = effectiveBellTab === 'reminders' ? reminderTabItems : overdueList;

  const visibleToastAlerts = [
    ...(testAlert ? [testAlert] : []),
    ...(alertsEnabled ? triggeredAlerts.filter(t => String(t.id) !== String(testAlert?.id || '')) : [])
  ].slice(0, 3);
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

        {/* Middle: Integrated Search Control + Ctrl+K Quick-Jump Omnibox */}
        <div ref={searchWrapRef} className="relative flex items-center gap-3 flex-1 max-w-md mx-0 md:mx-4">
          <div className="relative w-full">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchInputRef}
              type="text"
              placeholder="Search contacts, companies, deals, tasks..."
              value={searchQuery}
              onFocus={() => setIsOmniboxOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setActiveResultIdx(0);
                setIsOmniboxOpen(true);
              }}
              onKeyDown={(e) => {
                if (!isOmniboxOpen || flatOmniboxItems.length === 0) {
                  if (e.key === 'Escape') setIsOmniboxOpen(false);
                  return;
                }
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveResultIdx(prev => (prev + 1) % flatOmniboxItems.length);
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveResultIdx(prev => (prev - 1 + flatOmniboxItems.length) % flatOmniboxItems.length);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSelectOmniboxItem(flatOmniboxItems[activeResultIdx] || flatOmniboxItems[0]);
                } else if (e.key === 'Escape') {
                  setIsOmniboxOpen(false);
                  searchInputRef.current?.blur();
                }
              }}
              className="w-full pl-10 pr-16 py-2 text-xs sm:text-sm bg-slate-100/80 border border-slate-200/90 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] focus:bg-white transition-all shadow-inner"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setIsOmniboxOpen(false);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                Clear
              </button>
            ) : (
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold text-slate-400 bg-white border border-slate-200 rounded-md absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none">
                Ctrl K
              </kbd>
            )}
          </div>

          {isOmniboxOpen && searchQuery.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-full mt-2 bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden z-[9992] animate-fade-in">
              {flatOmniboxItems.length === 0 ? (
                <div className="p-5 text-center text-xs text-slate-400">
                  No matching CRM records for &quot;{searchQuery.trim()}&quot;.
                </div>
              ) : (
                <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                  {omniboxSections.map((sec) => (
                    <div key={sec.id} className="py-1.5">
                      <div className="px-3.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                        {sec.label}
                      </div>
                      {sec.items.map((item) => {
                        const globalIdx = flatOmniboxItems.findIndex(x => x.key === item.key);
                        const isActive = globalIdx === activeResultIdx;
                        const IconComp =
                          item.kind === 'deal'
                            ? Briefcase
                            : item.kind === 'contact'
                              ? Users
                              : item.kind === 'company'
                                ? Building2
                                : CheckSquare;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onMouseEnter={() => setActiveResultIdx(globalIdx)}
                            onClick={() => handleSelectOmniboxItem(item)}
                            className={`w-full text-left px-3.5 py-2 flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                              isActive ? 'bg-orange-50/80 text-slate-900' : 'hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <IconComp className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#EE3124]' : 'text-slate-400'}`} />
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold truncate">{item.title}</div>
                                <div className="text-[11px] text-slate-500 truncate">{item.subtitle}</div>
                              </div>
                            </div>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-bold shrink-0">
                              {item.badge}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
              <div className="px-3.5 py-2 bg-slate-50 border-t border-slate-100 flex items-center justify-between text-[10px] font-semibold text-slate-400">
                <span>↑↓ Navigate • Enter Open</span>
                <span>Esc Close</span>
              </div>
            </div>
          )}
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
                  !alertsEnabled
                    ? 'bg-slate-100 border-slate-200 text-slate-400 hover:bg-slate-200'
                    : reminderTabItems.length > 0
                      ? 'bg-amber-50 border-amber-200 text-amber-700 hover:bg-amber-100'
                      : overdueList.length > 0
                        ? 'bg-rose-50 border-rose-200 text-rose-600 hover:bg-rose-100'
                        : 'bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200'
                }`}
                title={alertsEnabled
                  ? `Task alerts: ${reminderTabItems.length} due/upcoming, ${overdueList.length} overdue`
                  : 'Task reminder alerts paused — click to re-enable'}
              >
                {alertsEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                {alertsEnabled && alertBadgeCount > 0 && (
                  <span className={`absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold text-white flex items-center justify-center ${
                    reminderTabItems.length > 0 ? 'bg-amber-500' : 'bg-rose-600'
                  }`}>
                    {alertBadgeCount > 99 ? '99+' : alertBadgeCount}
                  </span>
                )}
              </button>

              {showReminderMenu && (
                <div className="absolute right-0 mt-2 w-[400px] sm:w-[420px] max-w-[calc(100vw-24px)] bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden z-[9990]">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 whitespace-nowrap">
                          Task Reminders &amp; Overdue
                        </div>
                        <div className="text-[11px] text-slate-500 whitespace-nowrap">
                          {reminderTabItems.length} due/upcoming • {overdueList.length} overdue
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={toggleSoundPref}
                          title={soundEnabled ? 'Mute reminder chime' : 'Enable reminder chime'}
                          className={`p-1.5 rounded-lg border cursor-pointer transition-colors shrink-0 ${
                            soundEnabled ? 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100' : 'bg-slate-100 border-slate-200 text-slate-400'
                          }`}
                        >
                          {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={handleTriggerTestAlert}
                          title="Send test alert preview"
                          className="p-1.5 rounded-lg bg-white hover:bg-amber-50 border border-slate-200 text-amber-600 cursor-pointer transition-colors shrink-0"
                        >
                          <BellRing className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={toggleAlertsPref}
                          title={alertsEnabled ? 'Click to disable all task reminder alerts' : 'Alerts disabled — click to enable task reminder alerts'}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-extrabold cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                            alertsEnabled
                              ? 'bg-emerald-100 hover:bg-rose-100 text-emerald-700 hover:text-rose-700 border-emerald-200 hover:border-rose-200'
                              : 'bg-slate-200 hover:bg-emerald-100 text-slate-600 hover:text-emerald-700 border-slate-300 hover:border-emerald-200'
                          }`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${alertsEnabled ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                          <span>{alertsEnabled ? 'Alerts On' : 'Alerts Off'}</span>
                        </button>
                      </div>
                    </div>

                    {alertsEnabled && notifPerm === 'default' && (
                      <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200/80 text-[11px]">
                        <span className="text-amber-800 font-semibold truncate">
                          Browser desktop popups are not enabled
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const perm = await Notification.requestPermission();
                              setNotifPerm(perm);
                            } catch { /* ignore */ }
                          }}
                          className="text-amber-900 font-extrabold hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Allow Desktop Alerts →
                        </button>
                      </div>
                    )}

                    {alertsEnabled && notifPerm === 'denied' && (
                      <div className="px-2.5 py-1 rounded-xl bg-slate-100 border border-slate-200 text-[10px] font-semibold text-slate-500">
                        Browser desktop alerts blocked in site settings (in-app alerts remain active).
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center bg-white p-0.5 rounded-xl border border-slate-200 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() => setReminderFilterTab('reminders')}
                          className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                            effectiveBellTab === 'reminders' ? 'bg-amber-500 text-white' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Reminders ({reminderTabItems.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setReminderFilterTab('overdue')}
                          className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                            effectiveBellTab === 'overdue' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Overdue ({overdueList.length})
                        </button>
                      </div>

                      {canSeeAllTasks && myUserId > 0 && (
                        <button
                          type="button"
                          onClick={toggleMyTasksPref}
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
                        {effectiveBellTab === 'reminders'
                          ? 'No reminders or tasks due in the next 24 hours.'
                          : 'No overdue tasks found.'}
                      </div>
                    ) : (
                      visibleBellItems.slice(0, 20).map((t) => {
                        const dealObj = t.associatedDeals?.[0];
                        const contactObj = t.associatedContacts?.[0];
                        const contextLabel = dealObj?.dealname || contactObj?.name || (t.queueNames || [])[0] || '';
                        const isRemTab = effectiveBellTab === 'reminders';
                        const rowSnooze = evaluateTaskAlertSnooze(t.id, snoozedMap, nowMs);

                        return (
                          <div
                            key={`${effectiveBellTab}-${t.id}`}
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
                              {rowSnooze.isSnoozed ? (
                                <button
                                  type="button"
                                  onClick={() => clearTaskAlertSnooze(t.id)}
                                  title={`Snoozed until ${formatTime(rowSnooze.snoozedUntil)} — click to cancel snooze`}
                                  className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors"
                                >
                                  <Clock className="w-2.5 h-2.5 text-amber-600" />
                                  <span>{formatTime(rowSnooze.snoozedUntil)}</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => snoozeTaskAlert(t, 60)}
                                  title="Snooze alert for 1 hour (keeps HubSpot task due date unchanged)"
                                  className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-800 text-[10px] font-extrabold cursor-pointer transition-colors"
                                >
                                  +1h
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => hideTaskFromAlerts(t)}
                                title="Remove from alert list (HubSpot task stays unchanged)"
                                aria-label="Remove task from alerts"
                                className="p-1.5 rounded-lg bg-slate-100 hover:bg-rose-50 text-slate-400 hover:text-rose-600 border border-transparent hover:border-rose-200 cursor-pointer transition-colors"
                              >
                                <X className="w-3 h-3" />
                              </button>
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
                    <div className="flex items-center gap-2.5">
                      {hiddenActiveCount > 0 && (
                        <button
                          type="button"
                          onClick={restoreHiddenAlerts}
                          title="Restore tasks removed from your alert list"
                          className="text-[11px] font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                        >
                          Restore ({hiddenActiveCount})
                        </button>
                      )}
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

      {/* Live In-App Task Alert Toasts (Works even when OS Do Not Disturb / Focus Assist hides browser popups) */}
      {visibleToastAlerts.length > 0 && createPortal(
        <div className="fixed bottom-4 right-4 z-[9995] flex flex-col gap-2.5 w-[350px] max-w-[calc(100vw-24px)] pointer-events-none">
          {visibleToastAlerts.map((t) => {
            const dealObj = t.associatedDeals?.[0];
            const contactObj = t.associatedContacts?.[0];
            const contextLabel = dealObj?.dealname || contactObj?.name || (t.queueNames || [])[0] || '';
            const toastSnoozeState = !t._isTest ? evaluateTaskAlertSnooze(t.id, snoozedMap, nowMs) : null;
            return (
              <div
                key={`toast-${t.id}`}
                className="pointer-events-auto bg-white rounded-2xl border border-amber-300 shadow-2xl p-3.5 space-y-2.5 animate-fade-in"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                      <BellRing className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700">
                        {t._isTest
                          ? 'Test Alert Preview'
                          : toastSnoozeState?.isSnoozeDue
                            ? 'Snoozed Reminder Alert'
                            : 'Task Reminder Alert'}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (!t._isTest && onSelectTask) onSelectTask(t);
                          dismissAlert(t);
                        }}
                        className="text-left text-xs font-extrabold text-slate-900 hover:text-[#EE3124] line-clamp-1 cursor-pointer"
                      >
                        {t.subject}
                      </button>
                      {contextLabel && (
                        <div className="text-[11px] font-bold text-emerald-700 truncate">{contextLabel}</div>
                      )}
                      <div className="text-[10px] text-slate-500 font-semibold mt-0.5">
                        {t.reminderLabel ? `${t.reminderLabel} • ` : ''}
                        {t.reminderAt ? formatDateTime(t.reminderAt) : (t.dueDate ? `Due ${formatDateTime(t.dueDate)}` : 'Due now')}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => dismissAlert(t)}
                    title="Dismiss alert"
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-100">
                  <span className="text-[10px] font-bold text-slate-400 mr-0.5">Snooze:</span>
                  {ALERT_SNOOZE_PRESETS.map((preset) => (
                    <button
                      key={preset.minutes}
                      type="button"
                      onClick={() => snoozeTaskAlert(t, preset.minutes)}
                      title={`Re-notify in ${preset.label} (keeps HubSpot task date unchanged)`}
                      className={`px-2 py-1 rounded-lg text-[11px] font-extrabold cursor-pointer transition-colors ${
                        preset.minutes === 60
                          ? 'bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300/80'
                          : 'bg-slate-100 hover:bg-amber-100 text-slate-700 hover:text-amber-800'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}

                  {!t._isTest && onSelectTask && (
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTask(t);
                        dismissAlert(t);
                      }}
                      className="ml-auto px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Open
                    </button>
                  )}

                  {dealObj?.platformThreadUrl && (
                    <a
                      href={dealObj.platformThreadUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${!t._isTest && onSelectTask ? '' : 'ml-auto'} px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[11px] font-bold inline-flex items-center gap-1`}
                    >
                      <span>Thread</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>,
        document.body
      )}
    </header>
  );
}


