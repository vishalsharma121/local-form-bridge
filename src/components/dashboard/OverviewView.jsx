import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import OverviewSkeleton from './OverviewSkeleton';
import { useAuth } from '../../context/AuthContext';
import {
  Users,
  Briefcase,
  TrendingUp,
  ShieldAlert,
  ArrowUpRight,
  Mail,
  ChevronRight,
  MessageSquare,
  Activity,
  Lock,
  CheckCircle2,
  CheckSquare,
  AlertTriangle,
  Award,
  ExternalLink,
  Target,
  Flame,
  Clock,
  ListTodo
} from 'lucide-react';
import { getSourceBadge } from './ContactsView';
import { resolveStageName } from '../../utils/stageResolver';
import { formatShortDate, formatTime, formatDateTime } from '../../utils/dateFilterUtils';
import { getDealColdStatus } from '../../utils/dealHealth';

function AnimatedNumber({ value, duration = 800 }) {
  const [displayValue, setDisplayValue] = useState(() => (typeof value === 'number' ? value : parseInt(value, 10) || 0));
  const latestDisplayRef = useRef(displayValue);

  useEffect(() => {
    let startTimestamp = null;
    let handle;
    const targetValue = typeof value === 'number' ? value : parseInt(value, 10) || 0;
    const startValue = latestDisplayRef.current;

    if (startValue === targetValue) return;

    const step = (timestamp) => {
      if (!startTimestamp) startTimestamp = timestamp;
      const progress = Math.min((timestamp - startTimestamp) / duration, 1);
      const easeOut = 1 - Math.pow(1 - progress, 3);
      const next = Math.floor(startValue + (targetValue - startValue) * easeOut);
      latestDisplayRef.current = next;
      setDisplayValue(next);

      if (progress < 1) {
        handle = window.requestAnimationFrame(step);
      } else {
        latestDisplayRef.current = targetValue;
        setDisplayValue(targetValue);
      }
    };

    handle = window.requestAnimationFrame(step);
    return () => {
      if (handle) window.cancelAnimationFrame(handle);
    };
  }, [value, duration]);

  return <span>{displayValue.toLocaleString()}</span>;
}

export default function OverviewView({
  contacts = [],
  companies = [],
  deals = [],
  tasks = [],
  pipelines = [],
  errorLogs = [],
  activities = [],
  loading,
  initialLoading,
  onNavigate,
  onSelectContact,
  onSelectTask,
  onScheduleFollowUp,
  totalContactsCount,
  totalCompaniesCount,
  totalDealsCount,
  contactStats
}) {
  const { user, can } = useAuth() || {};
  const myUserId = Number(user?.id || user?.userId || 0);
  const myEmailLower = (user?.email || '').toLowerCase().trim();
  const myNameLower = (user?.name || '').toLowerCase().trim();
  const canViewContacts = can ? can('view', 'contacts') : true;
  const canViewDeals = can ? can('view', 'deals') : true;
  const canViewTasks = can ? can('view', 'tasks') : true;
  const canCreateTask = can ? can('create', 'tasks') : true;
  const canViewLogs = can ? can('view', 'logs') : true;
  const canViewActivity = can ? can('view', 'activity') : true;

  // Interactive Card Tabs & Workspace / Pipeline Filters
  const [workspaceScope, setWorkspaceScope] = useState('all'); // 'all' | 'mine'
  const [perfTab, setPerfTab] = useState('team'); // 'team' | 'sources' | 'lost'
  const [selectedPipelineId, setSelectedPipelineId] = useState('ALL');
  const [activeRightTab, setActiveRightTab] = useState(() => (canViewDeals ? 'deals' : 'contacts'));
  const [renderNowMs] = useState(() => Date.now());

  // Directory & Error Counts
  const totalContacts = contactStats?.total ?? (totalContactsCount !== null && totalContactsCount !== undefined ? totalContactsCount : contacts.length);
  const totalCompanies = totalCompaniesCount !== null && totalCompaniesCount !== undefined ? totalCompaniesCount : companies.length;
  const totalDeals = totalDealsCount !== null && totalDealsCount !== undefined ? totalDealsCount : deals.length;
  const totalSyncFailures = errorLogs.filter(log => !log.resolved).length;

  const todayStr = new Date().toISOString().split('T')[0];
  const todayContactsCount = useMemo(() => {
    if (contactStats?.todayCount !== undefined && contactStats?.todayCount !== null) {
      return contactStats.todayCount;
    }
    return contacts.filter(c => {
      if (!c.createdate) return false;
      const dateStr = new Date(c.createdate).toISOString().split('T')[0];
      return dateStr === todayStr;
    }).length;
  }, [contacts, todayStr, contactStats]);

  const resolveStageLabel = useCallback((stageId) => {
    return resolveStageName(stageId, pipelines) || 'In Discussion';
  }, [pipelines]);

  const parseDealAmt = (d) => {
    const num = parseFloat(String(d?.amount || '0').replace(/[^0-9.]/g, ''));
    return !isNaN(num) && num > 0 ? num : 0;
  };

  const { scopedDeals, scopedTasks } = useMemo(() => {
    if (workspaceScope !== 'mine' || !myUserId) {
      return { scopedDeals: deals, scopedTasks: tasks };
    }
    const myDeals = (deals || []).filter((d) => {
      const handlerMatch = (d.assigned_handlers || []).some(h =>
        (h.id && Number(h.id) === myUserId) ||
        (myEmailLower && h.email && h.email.toLowerCase().trim() === myEmailLower) ||
        (myNameLower && h.name && h.name.toLowerCase().trim() === myNameLower)
      );
      const idMatch =
        (Array.isArray(d.assigned_user_ids) && d.assigned_user_ids.map(Number).includes(myUserId)) ||
        Number(d.assigned_user_id || 0) === myUserId ||
        Number(d.created_by_user_id || 0) === myUserId;
      return handlerMatch || idMatch;
    });
    const myTasks = (tasks || []).filter((t) => {
      const isOwner = myEmailLower && t.ownerEmail && t.ownerEmail.toLowerCase().trim() === myEmailLower;
      const isHandler = Array.isArray(t.dealHandlerUserIds) && t.dealHandlerUserIds.includes(myUserId);
      const isCreator = Number(t.created_by_user_id || 0) === myUserId;
      return Boolean(isOwner || isHandler || isCreator);
    });
    return { scopedDeals: myDeals, scopedTasks: myTasks };
  }, [workspaceScope, myUserId, myEmailLower, myNameLower, deals, tasks]);

  // Deal Pipeline, Team Performance, Sources & Lost Reasons Intelligence
  const {
    dealMetrics,
    teamLeaderboard,
    sourceBreakdown,
    lostReasons,
    priorityDeals,
    coldDeals,
    pipelineOptions,
    funnelStages,
    funnelTotals
  } = useMemo(() => {
    let openCount = 0;
    let openAmount = 0;
    let wonCount = 0;
    let wonAmount = 0;
    let lostCount = 0;
    let lostAmount = 0;

    const memberMap = new Map();
    const sourceMap = new Map();
    const lostMap = new Map();
    const openDealsList = [];

    const classifyStage = (label) => {
      const lower = (label || '').toLowerCase();
      if (lower.includes('won') || lower.includes('delivered')) return 'won';
      if (lower.includes('lost')) return 'lost';
      return 'open';
    };

    for (const d of scopedDeals) {
      const label = resolveStageLabel(d.dealstage || 'appointmentscheduled');
      const outcome = classifyStage(label);
      const amt = parseDealAmt(d);
      const coldInfo = outcome === 'open' ? getDealColdStatus(d, label, renderNowMs) : { isCold: false };

      if (outcome === 'won') {
        wonCount++;
        wonAmount += amt;
      } else if (outcome === 'lost') {
        lostCount++;
        lostAmount += amt;
        const reason = (d.lost_reason_category || d.closed_lost_reason || 'Unspecified Reason').trim();
        const lr = lostMap.get(reason) || { reason, count: 0, amount: 0 };
        lr.count++;
        lr.amount += amt;
        lostMap.set(reason, lr);
      } else {
        openCount++;
        openAmount += amt;
        openDealsList.push({ ...d, _stageLabel: label, _amt: amt });
      }

      // Source attribution (use HubSpot Lead Source if set, fallback to Bridge lead_source)
      const srcRaw = (d.hubspot_lead_source || '').split(';')[0]?.trim() || d.lead_source || 'Direct / Unspecified';
      const srcEntry = sourceMap.get(srcRaw) || { source: srcRaw, total: 0, open: 0, won: 0, wonAmt: 0, activeAmt: 0 };
      srcEntry.total++;
      if (outcome === 'won') {
        srcEntry.won++;
        srcEntry.wonAmt += amt;
      } else if (outcome === 'open') {
        srcEntry.open++;
        srcEntry.activeAmt += amt;
      }
      sourceMap.set(srcRaw, srcEntry);

      // Team Member Performance (`assigned_handlers` from HubSpot `deal_handled_by`)
      const handlers = Array.isArray(d.assigned_handlers) && d.assigned_handlers.length > 0
        ? d.assigned_handlers
        : [{ id: d.assigned_user_id || '__unassigned__', name: d.assigned_to || 'Unassigned' }];

      for (const h of handlers) {
        const key = String(h.id || h.name || '__unassigned__');
        const m = memberMap.get(key) || {
          id: h.id && h.id !== '__unassigned__' ? Number(h.id) : null,
          email: h.email ? h.email.toLowerCase().trim() : '',
          name: h.name || 'Unassigned',
          activeDeals: 0,
          activeAmt: 0,
          coldDeals: 0,
          wonDeals: 0,
          wonAmt: 0,
          lostDeals: 0,
          openTasks: 0,
          overdueTasks: 0,
          completedTasks: 0
        };
        if (outcome === 'won') {
          m.wonDeals++;
          m.wonAmt += amt;
        } else if (outcome === 'lost') {
          m.lostDeals++;
        } else {
          m.activeDeals++;
          m.activeAmt += amt;
          if (coldInfo.isCold) m.coldDeals++;
        }
        memberMap.set(key, m);
      }
    }

    // Attach open, overdue & completed follow-up task counts per team member
    for (const t of scopedTasks || []) {
      const isDone = t.status === 'COMPLETED';
      const isTaskOverdue = !isDone && t.dueDate && new Date(t.dueDate).getTime() < renderNowMs;
      const matchedMembers = new Set();
      for (const uid of t.dealHandlerUserIds || []) {
        const m = memberMap.get(String(uid));
        if (m) matchedMembers.add(m);
      }
      if (t.ownerEmail) {
        const tEmail = t.ownerEmail.toLowerCase().trim();
        for (const m of memberMap.values()) {
          if (m.email && m.email === tEmail) matchedMembers.add(m);
        }
      }
      for (const m of matchedMembers) {
        if (isDone) m.completedTasks++;
        else {
          m.openTasks++;
          if (isTaskOverdue) m.overdueTasks++;
        }
      }
    }

    const totalClosed = wonCount + lostCount;
    const winRatePct = totalClosed > 0 ? Math.round((wonCount / totalClosed) * 100) : 0;

    const leaderboard = [...memberMap.values()]
      .sort((a, b) => {
        if (a.name === 'Unassigned') return 1;
        if (b.name === 'Unassigned') return -1;
        return (b.wonAmt - a.wonAmt) || (b.activeAmt - a.activeAmt) || (b.activeDeals - a.activeDeals);
      })
      .slice(0, 6);

    const sources = [...sourceMap.values()]
      .sort((a, b) => (b.wonAmt + b.activeAmt) - (a.wonAmt + a.activeAmt) || b.total - a.total)
      .slice(0, 4);

    const lostList = [...lostMap.values()]
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const topOpenDeals = openDealsList
      .sort((a, b) => (b._amt - a._amt) || (new Date(b.createdate || 0) - new Date(a.createdate || 0)))
      .slice(0, 5);

    // Pipeline Funnel Breakdown (supports All or specific HubSpot Pipeline)
    const filteredForFunnel = selectedPipelineId === 'ALL'
      ? scopedDeals
      : scopedDeals.filter(d => String(d.pipeline) === String(selectedPipelineId));

    const stageBuckets = new Map();
    let fOpenAmt = 0;
    let fWonAmt = 0;
    let fWonCount = 0;
    let fLostCount = 0;

    for (const d of filteredForFunnel) {
      const label = resolveStageLabel(d.dealstage || 'appointmentscheduled');
      const outcome = classifyStage(label);
      const amt = parseDealAmt(d);
      if (outcome === 'won') {
        fWonCount++;
        fWonAmt += amt;
      } else if (outcome === 'lost') {
        fLostCount++;
      } else {
        fOpenAmt += amt;
      }
      if (outcome === 'open') {
        const b = stageBuckets.get(label) || { label, count: 0, amount: 0 };
        b.count++;
        b.amount += amt;
        stageBuckets.set(label, b);
      }
    }

    const fWinRate = (fWonCount + fLostCount) > 0
      ? Math.round((fWonCount / (fWonCount + fLostCount)) * 100)
      : 0;

    // Order active stages cleanly using pipeline stage order if a specific pipeline is chosen
    let orderedStages = [...stageBuckets.values()];
    if (selectedPipelineId !== 'ALL') {
      const pipeObj = pipelines.find(p => String(p.id) === String(selectedPipelineId));
      if (pipeObj?.stages?.length) {
        const orderIndex = new Map(pipeObj.stages.map((s, idx) => [s.label, idx]));
        orderedStages.sort((a, b) => (orderIndex.get(a.label) ?? 99) - (orderIndex.get(b.label) ?? 99));
      }
    } else {
      orderedStages.sort((a, b) => b.count - a.count);
    }

    const funnelMaxCount = Math.max(1, ...orderedStages.map(s => s.count));
    const funnelRows = orderedStages.slice(0, 5).map(s => ({
      ...s,
      barPct: Math.round((s.count / funnelMaxCount) * 100)
    }));

    const pipeOpts = pipelines
      .map(p => {
        const pDeals = scopedDeals.filter(d => String(d.pipeline) === String(p.id));
        const pOpenAmt = pDeals
          .filter(d => classifyStage(resolveStageLabel(d.dealstage || '')) === 'open')
          .reduce((sum, d) => sum + parseDealAmt(d), 0);
        return { id: String(p.id), label: p.label, count: pDeals.length, openAmt: pOpenAmt };
      })
      .filter(p => p.count > 0);

    const coldDealsList = openDealsList
      .map(d => ({ ...d, _cold: getDealColdStatus(d, d._stageLabel, renderNowMs) }))
      .filter(d => d._cold.isCold)
      .sort((a, b) => (b._cold.daysSilent - a._cold.daysSilent) || (b._amt - a._amt));

    return {
      dealMetrics: { openCount, openAmount, wonCount, wonAmount, lostCount, lostAmount, winRatePct },
      teamLeaderboard: leaderboard,
      sourceBreakdown: sources,
      lostReasons: lostList,
      priorityDeals: topOpenDeals,
      coldDeals: coldDealsList,
      pipelineOptions: pipeOpts,
      funnelStages: funnelRows,
      funnelTotals: { activeValue: fOpenAmt, wonValue: fWonAmt, winRate: fWinRate }
    };
  }, [scopedDeals, scopedTasks, pipelines, selectedPipelineId, resolveStageLabel, renderNowMs]);

  // Task SLA & Urgent Queue Intelligence
  const taskMetrics = useMemo(() => {
    const now = new Date();
    const nowTime = now.getTime();
    const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
    const endToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
    let open = 0;
    let overdue = 0;
    let dueToday = 0;
    let completed = 0;
    let completedToday = 0;
    const queueMap = new Map();
    const urgentList = [];

    for (const t of scopedTasks || []) {
      const isDone = t.status === 'COMPLETED';
      if (isDone) {
        completed++;
        const compMs = t.completionDate ? new Date(t.completionDate).getTime() : NaN;
        if (!isNaN(compMs) && compMs >= startToday && compMs <= endToday) {
          completedToday++;
        }
      } else {
        open++;
        const dueMs = t.dueDate ? new Date(t.dueDate).getTime() : NaN;
        if (!isNaN(dueMs)) {
          if (dueMs < nowTime) overdue++;
          if (dueMs >= startToday && dueMs <= endToday) dueToday++;
          if (dueMs <= endToday) {
            urgentList.push({ ...t, _dueMs: dueMs, _isOverdue: dueMs < nowTime });
          }
        }
      }

      for (const qName of t.queueNames || []) {
        const entry = queueMap.get(qName) || { name: qName, open: 0, completed: 0 };
        if (isDone) entry.completed++;
        else entry.open++;
        queueMap.set(qName, entry);
      }
    }

    const total = (scopedTasks || []).length;
    const completionRate = total > 0 ? Math.round((completed / total) * 100) : 0;
    const topQueues = [...queueMap.values()]
      .sort((a, b) => (b.open + b.completed) - (a.open + a.completed))
      .slice(0, 3);

    // Most recently due/overdue tasks first so reps tackle freshest follow-ups immediately
    urgentList.sort((a, b) => b._dueMs - a._dueMs);

    return {
      total,
      open,
      overdue,
      dueToday,
      completed,
      completedToday,
      completionRate,
      topQueues,
      urgentTasks: urgentList.slice(0, 3)
    };
  }, [scopedTasks]);

  const recentContacts = useMemo(() => {
    return [...contacts]
      .sort((a, b) => new Date(b.createdate || 0) - new Date(a.createdate || 0))
      .slice(0, 5);
  }, [contacts]);

  const recentActivities = useMemo(() => {
    return [...activities]
      .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0))
      .slice(0, 5);
  }, [activities]);

  if (initialLoading) {
    return <OverviewSkeleton />;
  }

  return (
    <div className="flex flex-col space-y-3 animate-fade-in font-sans w-full pb-2">

      {/* Workspace Scope Toggle Bar */}
      {myUserId > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white px-4 py-2 rounded-2xl border border-slate-200/80 shadow-[0_2px_12px_rgba(15,23,42,0.02)]">
          <div className="text-xs font-bold text-slate-600 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span>
              {workspaceScope === 'mine'
                ? `Showing ${user?.name || 'My'}'s assigned deals & follow-ups`
                : 'Showing organization-wide pipeline, leads & follow-ups'}
            </span>
          </div>
          <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs font-bold">
            <button
              type="button"
              onClick={() => setWorkspaceScope('all')}
              className={`px-3 py-1 rounded-lg cursor-pointer transition-all ${
                workspaceScope === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Team All
            </button>
            <button
              type="button"
              onClick={() => setWorkspaceScope('mine')}
              className={`px-3 py-1 rounded-lg cursor-pointer transition-all ${
                workspaceScope === 'mine' ? 'bg-slate-900 text-white shadow-2xs' : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              My Workspace
            </button>
          </div>
        </div>
      )}

      {/* Conditional Sync Error Alert (Shown only when actual sync errors exist) */}
      {canViewLogs && totalSyncFailures > 0 && (
        <div
          onClick={() => onNavigate('error-logs')}
          className="px-4 py-2.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center justify-between gap-3 cursor-pointer hover:bg-rose-100/80 transition-colors"
        >
          <div className="flex items-center gap-2.5 text-xs font-bold">
            <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
            <span>
              {totalSyncFailures} HubSpot sync failure{totalSyncFailures === 1 ? '' : 's'} require attention.
            </span>
          </div>
          <span className="text-xs font-extrabold text-rose-700 inline-flex items-center gap-1 shrink-0">
            Review Error Logs <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </div>
      )}

      {/* Band 1: 4 Real Revenue, Conversion, Follow-up & Lead KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 shrink-0">
        {/* 1. Active Pipeline (Excludes Closed Won/Lost!) */}
        <div
          onClick={() => canViewDeals && onNavigate('deals')}
          className={`bg-white rounded-2xl p-4 border border-slate-200/80 shadow-[0_2px_16px_rgba(15,23,42,0.03)] transition-all group relative overflow-hidden ${
            canViewDeals ? 'hover:shadow-md hover:border-indigo-200 hover:-translate-y-0.5 cursor-pointer' : 'opacity-85'
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-500 to-blue-500" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
              Active Pipeline
            </span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
              canViewDeals ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-100 text-slate-400'
            }`}>
              {canViewDeals ? <Briefcase className="w-4 h-4" /> : <Lock className="w-3.5 h-3.5" />}
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <div className="text-2xl sm:text-[28px] font-black text-slate-900 tracking-tight leading-none">
              {!canViewDeals ? '—' : loading ? '...' : `$${dealMetrics.openAmount.toLocaleString()}`}
            </div>
            {canViewDeals && (
              <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full">
                {dealMetrics.openCount} open
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 mt-2.5 font-semibold flex items-center justify-between">
            <span>{canViewDeals ? `${totalDeals} total CRM deals` : 'Restricted by admin'}</span>
            {canViewDeals && <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-all" />}
          </div>
        </div>

        {/* 2. Closed Won Revenue & Win Rate */}
        <div
          onClick={() => canViewDeals && onNavigate('deals')}
          className={`bg-white rounded-2xl p-4 border border-slate-200/80 shadow-[0_2px_16px_rgba(15,23,42,0.03)] transition-all group relative overflow-hidden ${
            canViewDeals ? 'hover:shadow-md hover:border-emerald-200 hover:-translate-y-0.5 cursor-pointer' : 'opacity-85'
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#00A389] to-emerald-500" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
              Closed Won Revenue
            </span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
              canViewDeals ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-400'
            }`}>
              {canViewDeals ? <Award className="w-4 h-4" /> : <Lock className="w-3.5 h-3.5" />}
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <div className="text-2xl sm:text-[28px] font-black text-slate-900 tracking-tight leading-none">
              {!canViewDeals ? '—' : loading ? '...' : `$${dealMetrics.wonAmount.toLocaleString()}`}
            </div>
            {canViewDeals && (
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                {dealMetrics.winRatePct}% win rate
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 mt-2.5 font-semibold flex items-center justify-between">
            <span>{canViewDeals ? `${dealMetrics.wonCount} won • ${dealMetrics.lostCount} lost` : 'Restricted by admin'}</span>
            {canViewDeals && <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all" />}
          </div>
        </div>

        {/* 3. Follow-ups & SLA */}
        <div
          onClick={() => canViewTasks && onNavigate('tasks')}
          className={`bg-white rounded-2xl p-4 border border-slate-200/80 shadow-[0_2px_16px_rgba(15,23,42,0.03)] transition-all group relative overflow-hidden ${
            canViewTasks ? 'hover:shadow-md hover:border-teal-200 hover:-translate-y-0.5 cursor-pointer' : 'opacity-85'
          }`}
        >
          <div className={`absolute inset-x-0 top-0 h-1 ${taskMetrics.overdue > 0 ? 'bg-gradient-to-r from-[#EE3124] to-[#F7941D]' : 'bg-gradient-to-r from-[#00A389] to-teal-500'}`} />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
              Follow-ups Queue
            </span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
              canViewTasks
                ? taskMetrics.overdue > 0 ? 'bg-rose-50 text-rose-600' : 'bg-teal-50 text-[#00A389]'
                : 'bg-slate-100 text-slate-400'
            }`}>
              {canViewTasks ? <CheckSquare className="w-4 h-4" /> : <Lock className="w-3.5 h-3.5" />}
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <div className="text-2xl sm:text-[28px] font-black text-slate-900 tracking-tight leading-none">
              {!canViewTasks ? '—' : loading ? '...' : <AnimatedNumber value={taskMetrics.open} />}
              {canViewTasks && !loading && <span className="text-xs font-bold text-slate-400 ml-1.5">open</span>}
            </div>
            {canViewTasks && (
              <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                taskMetrics.overdue > 0 ? 'text-rose-700 bg-rose-50' : 'text-teal-700 bg-teal-50'
              }`}>
                {taskMetrics.overdue > 0 ? `${taskMetrics.overdue} overdue` : `${taskMetrics.completionRate}% SLA`}
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 mt-2.5 font-semibold flex items-center justify-between">
            <span>{canViewTasks ? `${taskMetrics.dueToday} due today • ${taskMetrics.completionRate}% done` : 'Restricted by admin'}</span>
            {canViewTasks && <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#00A389] group-hover:translate-x-0.5 transition-all" />}
          </div>
        </div>

        {/* 4. Leads & Accounts */}
        <div
          onClick={() => canViewContacts && onNavigate('contacts')}
          className={`bg-white rounded-2xl p-4 border border-slate-200/80 shadow-[0_2px_16px_rgba(15,23,42,0.03)] transition-all group relative overflow-hidden ${
            canViewContacts ? 'hover:shadow-md hover:border-amber-200 hover:-translate-y-0.5 cursor-pointer' : 'opacity-85'
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#F7941D] to-amber-400" />
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
              Leads &amp; Accounts
            </span>
            <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${
              canViewContacts ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-400'
            }`}>
              {canViewContacts ? <Users className="w-4 h-4" /> : <Lock className="w-3.5 h-3.5" />}
            </div>
          </div>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <div className="text-2xl sm:text-[28px] font-black text-slate-900 tracking-tight leading-none">
              {!canViewContacts ? '—' : loading ? '...' : <AnimatedNumber value={totalContacts} />}
            </div>
            {canViewContacts && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                <TrendingUp className="w-3 h-3" />
                +{todayContactsCount} today
              </span>
            )}
          </div>
          <div className="text-[11px] text-slate-500 mt-2.5 font-semibold flex items-center justify-between">
            <span>{canViewContacts ? `${totalCompanies.toLocaleString()} linked companies` : 'Restricted by admin'}</span>
            {canViewContacts && <ChevronRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all" />}
          </div>
        </div>
      </div>

      {/* Band 2: Sales Team Scoreboard + Pipeline Stage Funnel (Equal Height 7 + 5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">

        {/* Left (7 cols): Sales Team Performance / Lead Sources / Lost Reasons */}
        <div className="lg:col-span-7 bg-white rounded-2xl p-4 sm:p-4.5 border border-slate-200/80 shadow-[0_2px_16px_rgba(15,23,42,0.03)] flex flex-col space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-orange-50 text-[#EE3124] flex items-center justify-center shrink-0">
                <Target className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Sales Team &amp; Channel Performance</h3>
                <p className="text-[11px] text-slate-500 font-medium">
                  Rep leaderboard, deal acquisition channels &amp; loss insights
                </p>
              </div>
            </div>

            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80 text-[11px] font-bold">
              {[
                { id: 'team', label: 'Team' },
                { id: 'sources', label: 'Sources' },
                { id: 'lost', label: 'Lost Reasons' }
              ].map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPerfTab(t.id)}
                  className={`px-2.5 py-1 rounded-lg cursor-pointer transition-all ${
                    perfTab === t.id ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {!canViewDeals ? (
            <div className="py-8 text-center text-xs text-slate-400">Deals analytics restricted by admin.</div>
          ) : perfTab === 'team' ? (
            <div className="flex-1 flex flex-col justify-between space-y-3">
              {teamLeaderboard.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">No deal handlers assigned yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 border-b border-slate-100">
                      <tr>
                        <th className="pb-2">Team Member</th>
                        <th className="pb-2 text-right">Active Deals</th>
                        <th className="pb-2 text-right">Going Cold</th>
                        <th className="pb-2 text-right">Won Revenue</th>
                        <th className="pb-2 text-right">Win Rate</th>
                        <th className="pb-2 text-right">Tasks (Open / Overdue)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {teamLeaderboard.map((m) => {
                        const isUnassigned = m.name === 'Unassigned';
                        const closed = m.wonDeals + m.lostDeals;
                        const repWinRate = closed > 0 ? Math.round((m.wonDeals / closed) * 100) : 0;
                        const totalRepTasks = m.openTasks + m.completedTasks;
                        const repTaskRate = totalRepTasks > 0 ? Math.round((m.completedTasks / totalRepTasks) * 100) : null;
                        const initials = isUnassigned
                          ? '?'
                          : m.name.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();
                        return (
                          <tr
                            key={m.name}
                            onClick={() => onNavigate('deals')}
                            className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                          >
                            <td className="py-2 pr-2">
                              <div className="flex items-center gap-2">
                                <span className={`w-6 h-6 rounded-lg text-[10px] font-black flex items-center justify-center shrink-0 ${
                                  isUnassigned
                                    ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                    : 'bg-gradient-to-tr from-[#F7941D] to-[#EE3124] text-white'
                                }`}>
                                  {initials}
                                </span>
                                <span className={`font-bold truncate max-w-[150px] ${isUnassigned ? 'text-amber-800' : 'text-slate-900'}`}>
                                  {isUnassigned ? 'Unassigned (Needs Handler)' : m.name}
                                </span>
                              </div>
                            </td>
                            <td className="py-2 text-right font-bold text-slate-700 whitespace-nowrap">
                              {m.activeDeals} <span className="text-[10px] text-slate-400 font-medium">(${m.activeAmt.toLocaleString()})</span>
                            </td>
                            <td className="py-2 text-right whitespace-nowrap">
                              {m.coldDeals > 0 ? (
                                <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-extrabold">
                                  {m.coldDeals}
                                </span>
                              ) : (
                                <span className="text-[11px] font-bold text-slate-400">0</span>
                              )}
                            </td>
                            <td className="py-2 text-right font-extrabold text-emerald-700 whitespace-nowrap">
                              ${m.wonAmt.toLocaleString()}
                            </td>
                            <td className="py-2 text-right whitespace-nowrap">
                              <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-extrabold text-[11px]">
                                {repWinRate}%
                              </span>
                            </td>
                            <td className="py-2 text-right whitespace-nowrap">
                              <span className="font-bold text-slate-700">{m.openTasks}</span>
                              {m.overdueTasks > 0 && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 text-[10px] font-extrabold">
                                  {m.overdueTasks} late
                                </span>
                              )}
                              {repTaskRate !== null && (
                                <span className="ml-1.5 text-[10px] font-semibold text-emerald-700">
                                  ({repTaskRate}%)
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Compact Top Acquisition Sources Strip */}
              {sourceBreakdown.length > 0 && (
                <div className="pt-2.5 border-t border-slate-100 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    <span>Top Deal Sources</span>
                    <button
                      type="button"
                      onClick={() => setPerfTab('sources')}
                      className="text-[#EE3124] hover:underline cursor-pointer normal-case font-bold"
                    >
                      Details →
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {sourceBreakdown.map(s => (
                      <div
                        key={s.source}
                        onClick={() => onNavigate('deals')}
                        className="px-2.5 py-2 rounded-xl bg-slate-50/80 hover:bg-slate-100/80 border border-slate-200/70 cursor-pointer transition-colors"
                      >
                        <div className="text-[11px] font-extrabold text-slate-900 truncate">{s.source}</div>
                        <div className="text-[10px] text-slate-500 font-semibold mt-0.5">
                          {s.total} deals • <span className="text-emerald-700 font-bold">${s.wonAmt.toLocaleString()}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : perfTab === 'sources' ? (
            <div className="flex-1 space-y-2.5">
              {sourceBreakdown.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">No deal source data yet.</div>
              ) : (
                sourceBreakdown.map((s) => {
                  const pct = totalDeals > 0 ? Math.round((s.total / totalDeals) * 100) : 0;
                  return (
                    <div
                      key={s.source}
                      onClick={() => onNavigate('deals')}
                      className="p-2.5 rounded-xl bg-slate-50/80 hover:bg-slate-100/70 border border-slate-200/70 cursor-pointer space-y-1.5 transition-colors"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-extrabold text-slate-900">{s.source}</span>
                        <div className="flex items-center gap-3 text-[11px]">
                          <span className="font-bold text-slate-600">{s.total} deals ({pct}%)</span>
                          <span className="font-extrabold text-emerald-700">${s.wonAmt.toLocaleString()} won</span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full bg-slate-200/80 rounded-full overflow-hidden">
                        <div style={{ width: `${Math.max(pct, 6)}%` }} className="h-full bg-gradient-to-r from-[#F7941D] to-[#EE3124] rounded-full" />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          ) : (
            <div className="flex-1 space-y-2.5">
              {lostReasons.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">No Closed Lost reason categories recorded yet.</div>
              ) : (
                lostReasons.map((lr) => {
                  const pct = dealMetrics.lostCount > 0 ? Math.round((lr.count / dealMetrics.lostCount) * 100) : 0;
                  return (
                    <div key={lr.reason} className="p-2.5 rounded-xl bg-slate-50/80 border border-slate-200/70 space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-extrabold text-slate-900 truncate pr-2">{lr.reason}</span>
                        <span className="text-[11px] font-bold text-rose-600 shrink-0">
                          {lr.count} lost ({pct}%) • ${lr.amount.toLocaleString()}
                        </span>
                      </div>
                      <div className="h-1.5 w-full bg-slate-200/80 rounded-full overflow-hidden">
                        <div style={{ width: `${Math.max(pct, 6)}%` }} className="h-full bg-rose-500 rounded-full" />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Right (5 cols): Pipeline Funnel Breakdown with Interactive Pipeline Pills */}
        <div className="lg:col-span-5 bg-white rounded-2xl p-4 sm:p-4.5 border border-slate-200/80 shadow-[0_2px_16px_rgba(15,23,42,0.03)] flex flex-col justify-between space-y-3">
          <div className="space-y-2.5 pb-2 border-b border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <Briefcase className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Pipeline Funnel</h3>
                  <p className="text-[11px] text-slate-500 font-medium">Open stages &amp; revenue</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('deals')}
                className="text-xs font-extrabold text-indigo-600 hover:underline inline-flex items-center gap-0.5 cursor-pointer shrink-0"
              >
                <span>Open</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {pipelineOptions.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedPipelineId('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                    selectedPipelineId === 'ALL'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                  }`}
                >
                  All ({totalDeals})
                </button>
                {pipelineOptions.map(p => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPipelineId(p.id)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      selectedPipelineId === p.id
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                    }`}
                  >
                    {p.label} • ${p.openAmt.toLocaleString()}
                  </button>
                ))}
              </div>
            )}
          </div>

          {!canViewDeals ? (
            <div className="py-10 text-center text-xs text-slate-400">Deals analytics restricted.</div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-2">
                <div className="p-2.5 rounded-xl bg-slate-50/80 border border-slate-200/70">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Open $</div>
                  <div className="text-sm sm:text-base font-black text-slate-900 mt-0.5">
                    ${funnelTotals.activeValue.toLocaleString()}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50/80 border border-slate-200/70">
                  <div className="text-[10px] font-bold uppercase text-emerald-600">Won $</div>
                  <div className="text-sm sm:text-base font-black text-emerald-700 mt-0.5">
                    ${funnelTotals.wonValue.toLocaleString()}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50/80 border border-slate-200/70">
                  <div className="text-[10px] font-bold uppercase text-indigo-600">Win Rate</div>
                  <div className="text-sm sm:text-base font-black text-indigo-700 mt-0.5">
                    {funnelTotals.winRate}%
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 flex-1 flex flex-col justify-center">
                {funnelStages.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400">No active open deals in this pipeline.</div>
                ) : (
                  funnelStages.map((st, idx) => {
                    const barBg = ['bg-indigo-500', 'bg-[#00A389]', 'bg-[#F7941D]', 'bg-blue-500', 'bg-purple-500'][idx % 5];
                    return (
                      <div
                        key={st.label}
                        onClick={() => onNavigate('deals')}
                        className="cursor-pointer group space-y-1"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-slate-700 group-hover:text-indigo-600 truncate pr-2">
                            {st.label}
                          </span>
                          <span className="font-extrabold text-slate-900 shrink-0">
                            {st.count} <span className="text-[11px] font-semibold text-slate-400">• ${st.amount.toLocaleString()}</span>
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div style={{ width: `${Math.max(st.barPct, 8)}%` }} className={`h-full ${barBg} rounded-full transition-all duration-500`} />
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <button
                type="button"
                onClick={() => onNavigate('deals')}
                className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <span>Open Deals Pipeline</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#F7941D]" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Band 3: Actionable Work Queues (Urgent Follow-ups + Priority Deals / Recent Contacts) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">

        {/* Left (6 cols): Urgent Follow-ups & Queue Progress */}
        <div className="lg:col-span-6 bg-white rounded-2xl p-4 sm:p-4.5 border border-slate-200/80 shadow-[0_2px_16px_rgba(15,23,42,0.03)] flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-[#00A389] flex items-center justify-center shrink-0">
                <CheckSquare className="w-4.5 h-4.5" />
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">Actionable Follow-ups</h3>
                <p className="text-[11px] text-slate-500 font-medium">
                  {taskMetrics.overdue} overdue • {taskMetrics.dueToday} due today • {taskMetrics.completionRate}% done
                </p>
              </div>
            </div>
            {canViewTasks && (
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="text-xs font-extrabold text-[#00A389] hover:underline inline-flex items-center gap-0.5 cursor-pointer shrink-0"
              >
                <span>View Queue</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {!canViewTasks ? (
            <div className="py-10 text-center text-xs text-slate-400">Tasks view restricted.</div>
          ) : (
            <>
              {taskMetrics.topQueues.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {taskMetrics.topQueues.map(q => {
                    const qTotal = q.open + q.completed;
                    const qPct = qTotal > 0 ? Math.round((q.completed / qTotal) * 100) : 0;
                    return (
                      <div
                        key={q.name}
                        onClick={() => onNavigate('tasks')}
                        className="p-2.5 rounded-xl bg-slate-50/80 hover:bg-slate-100/80 border border-slate-200/70 cursor-pointer transition-colors space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-1 text-[11px] font-bold text-slate-800">
                          <span className="truncate">{q.name}</span>
                          <span className="text-[10px] text-slate-500 shrink-0">{q.open} open</span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-200/80 rounded-full overflow-hidden">
                          <div style={{ width: `${qPct}%` }} className="h-full bg-[#00A389] rounded-full" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="space-y-2 flex-1">
                {taskMetrics.urgentTasks.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400 bg-slate-50/60 rounded-xl border border-dashed border-slate-200">
                    All urgent follow-ups are clear!
                  </div>
                ) : (
                  taskMetrics.urgentTasks.map(t => {
                    const linkedDeal = t.associatedDeals?.[0];
                    return (
                      <div
                        key={t.id}
                        onClick={() => (onSelectTask ? onSelectTask(t) : onNavigate('tasks'))}
                        className="p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-white hover:border-teal-200 transition-all cursor-pointer flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          {t._isOverdue
                            ? <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                            : <Clock className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />}
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-slate-900 truncate">{t.subject}</div>
                            <div className="text-[11px] text-slate-500 truncate">
                              {linkedDeal?.dealname ? `${linkedDeal.dealname} • ` : ''}
                              <span className={t._isOverdue ? 'text-rose-600 font-semibold' : 'text-amber-700 font-semibold'}>
                                {formatDateTime(t.dueDate)}
                              </span>
                            </div>
                          </div>
                        </div>
                        {linkedDeal?.platformThreadUrl && (
                          <a
                            href={linkedDeal.platformThreadUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            title="Open Upwork / Thread URL"
                            className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-[10px] font-extrabold inline-flex items-center gap-1 shrink-0"
                          >
                            <span>Thread</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <span>Open Tasks &amp; Follow-ups</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[#00A389]" />
              </button>
            </>
          )}
        </div>

        {/* Right (6 cols): Priority Active Deals / Recent Contacts / Activity Stream */}
        <div className="lg:col-span-6 bg-white rounded-2xl p-4 sm:p-4.5 border border-slate-200/80 shadow-[0_2px_16px_rgba(15,23,42,0.03)] flex flex-col justify-between space-y-3">
          <div className="flex flex-col flex-1">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0 gap-2">
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80">
                {canViewDeals && (
                  <button
                    type="button"
                    onClick={() => setActiveRightTab('deals')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1 ${
                      activeRightTab === 'deals'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <Flame className="w-3 h-3 text-[#EE3124]" />
                    <span>Priority Deals</span>
                  </button>
                )}
                {canViewDeals && (
                  <button
                    type="button"
                    onClick={() => setActiveRightTab('cold')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer inline-flex items-center gap-1 ${
                      activeRightTab === 'cold'
                        ? 'bg-white text-amber-800 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    <Clock className="w-3 h-3 text-amber-500" />
                    <span>Going Cold ({coldDeals.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveRightTab('contacts')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    activeRightTab === 'contacts'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  Recent Contacts
                </button>
                {canViewActivity && activities.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveRightTab('activities')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      activeRightTab === 'activities'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Activity
                  </button>
                )}
              </div>

              <button
                onClick={() => onNavigate((activeRightTab === 'deals' || activeRightTab === 'cold') ? 'deals' : activeRightTab === 'contacts' ? 'contacts' : 'activity-feed')}
                className="text-xs font-extrabold text-[#EE3124] hover:underline flex items-center gap-0.5 cursor-pointer shrink-0"
              >
                <span>View all</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {activeRightTab === 'cold' && canViewDeals && (
              <div className="mt-3 space-y-2 flex-1">
                {coldDeals.length === 0 ? (
                  <div className="py-8 text-center text-xs text-emerald-700 bg-emerald-50/50 rounded-xl border border-dashed border-emerald-200 font-bold">
                    No open deals have gone silent for 3+ days. Great momentum!
                  </div>
                ) : (
                  coldDeals.slice(0, 5).map(d => {
                    const handlerNames = (d.assigned_handlers || []).map(h => h.name).join(', ') || d.assigned_to || 'Unassigned';
                    return (
                      <div
                        key={`cold-${d.id}`}
                        onClick={() => onNavigate('deals')}
                        className="p-2.5 rounded-xl border border-amber-200/80 bg-amber-50/40 hover:bg-white hover:border-amber-300 transition-all cursor-pointer flex items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-extrabold text-slate-900 truncate">{d.dealname}</span>
                            <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold border shrink-0 ${d._cold.badgeClass}`}>
                              {d._cold.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-medium truncate mt-0.5">
                            <span className="text-indigo-700 font-bold">{d._stageLabel}</span> • {handlerNames} • ${d._amt.toLocaleString()}
                          </div>
                        </div>
                        {canCreateTask && onScheduleFollowUp && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onScheduleFollowUp({ deal: d });
                            }}
                            className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-[#00A389] text-[#007a8c] hover:text-white border border-teal-200 text-[10px] font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                            title="Schedule follow-up task"
                          >
                            <ListTodo className="w-3 h-3" />
                            <span>+ Task</span>
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {activeRightTab === 'deals' && canViewDeals && (
              <div className="mt-3 space-y-2 flex-1">
                {priorityDeals.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400 bg-slate-50/60 rounded-xl border border-dashed border-slate-200">
                    No active open deals found.
                  </div>
                ) : (
                  priorityDeals.map(d => {
                    const handlerNames = (d.assigned_handlers || []).map(h => h.name).join(', ') || d.assigned_to || 'Unassigned';
                    return (
                      <div
                        key={d.id}
                        onClick={() => onNavigate('deals')}
                        className="p-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-white hover:border-indigo-200 transition-all cursor-pointer flex items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-extrabold text-slate-900 truncate">{d.dealname}</div>
                          <div className="text-[11px] text-slate-500 font-medium truncate mt-0.5">
                            <span className="text-indigo-700 font-bold">{d._stageLabel}</span> • {handlerNames}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-black">
                            ${d._amt.toLocaleString()}
                          </span>
                          {d.platform_thread_url && (
                            <a
                              href={d.platform_thread_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              title="Open Upwork / Thread URL"
                              className="p-1.5 rounded-lg bg-slate-100 hover:bg-indigo-100 text-slate-600 hover:text-indigo-700"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {activeRightTab === 'contacts' && (
              <div className="mt-3 space-y-2 flex-1">
                {!canViewContacts ? (
                  <div className="py-10 text-center text-xs text-slate-400">Access Restricted</div>
                ) : loading ? (
                  <div className="space-y-2 py-2">
                    {[1, 2, 3, 4].map((n) => (
                      <div key={n} className="h-11 bg-slate-100 rounded-xl animate-pulse" />
                    ))}
                  </div>
                ) : recentContacts.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400 space-y-2 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                    <MessageSquare className="w-7 h-7 text-slate-300 mx-auto" />
                    <p className="font-semibold">No contacts found</p>
                  </div>
                ) : (
                  recentContacts.map((c) => {
                    const initials = c.name
                      ? c.name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase()
                      : 'LD';
                    const isPortal = (c.lead_source || '').toLowerCase().includes('bridge') ||
                                     (c.lead_source || '').toLowerCase().includes('portal') ||
                                     Boolean(c.created_by_user_id);
                    const avatarBg = isPortal
                      ? 'from-[#F7941D] to-[#EE3124]'
                      : 'from-blue-500 to-indigo-600';

                    return (
                      <div
                        key={c.id}
                        onClick={() => onSelectContact && onSelectContact(c)}
                        className="py-2 px-3 rounded-xl border border-slate-200/80 bg-slate-50/70 hover:bg-white hover:border-orange-200 transition-all cursor-pointer group flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`w-8 h-8 rounded-xl bg-gradient-to-tr ${avatarBg} text-white font-black text-[11px] flex items-center justify-center shrink-0`}>
                            {initials}
                          </div>
                          <div className="min-w-0">
                            <div className="font-extrabold text-xs text-slate-900 group-hover:text-[#EE3124] truncate">
                              {c.name || 'Unnamed Lead'}
                            </div>
                            <div className="text-[11px] text-slate-500 flex items-center gap-1 truncate">
                              <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{c.email || 'No email'}</span>
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-col items-end shrink-0 gap-0.5">
                          <span className="text-[10px] font-bold text-slate-400">{formatShortDate(c.createdate)}</span>
                          {getSourceBadge(c.lead_source, c.created_by)}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {activeRightTab === 'activities' && (
              <div className="mt-3 space-y-2 flex-1">
                {recentActivities.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400 space-y-2 bg-slate-50/50 rounded-xl border border-dashed border-slate-200">
                    <Activity className="w-7 h-7 text-slate-300 mx-auto" />
                    <p className="font-semibold">No sync activities recorded</p>
                  </div>
                ) : (
                  recentActivities.map((act) => (
                    <div
                      key={act.id}
                      className="py-2 px-3 rounded-xl border border-slate-200/80 bg-slate-50/60 hover:bg-white transition-all text-xs flex items-start gap-2.5"
                    >
                      <div className="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-600 border border-emerald-200/80 flex items-center justify-center shrink-0 mt-0.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 truncate">{act.message || 'Sync operation'}</div>
                        <div className="text-[10px] text-slate-400 font-medium mt-0.5">{formatTime(act.timestamp)}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate((activeRightTab === 'deals' || activeRightTab === 'cold') ? 'deals' : activeRightTab === 'contacts' ? 'contacts' : 'activity-feed')}
            className="w-full py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors shrink-0"
          >
            <span>
              {activeRightTab === 'cold'
                ? 'Review Going Cold Deals'
                : activeRightTab === 'deals'
                  ? 'Open Priority Deals'
                  : activeRightTab === 'contacts'
                    ? 'Open Contacts Directory'
                    : 'Open Activity Stream'}
            </span>
            <ArrowUpRight className="w-3.5 h-3.5 text-[#F7941D]" />
          </button>
        </div>
      </div>
    </div>
  );
}
