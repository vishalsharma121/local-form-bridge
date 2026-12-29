import { useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  Activity, 
  Search, 
  RefreshCw, 
  Trash2, 
  X, 
  Clock, 
  CheckCircle2, 
  AlertCircle, 
  Users, 
  Building2, 
  Briefcase, 
  CheckSquare,
  Info, 
  ChevronLeft, 
  ChevronRight, 
  PlusCircle, 
  RotateCw, 
  Bot, 
  ArrowRight, 
  Edit3, 
  UserCheck,
  User,
  Mail,
  Phone,
  Globe,
  Tag,
  DollarSign,
  Layers,
  Download,
  ExternalLink
} from 'lucide-react';
import { getSourceBadge, getCreatorBadge } from './ContactsView';
import { useAuth } from '../../context/AuthContext';
import { renderFormattedActivityMessage } from '../../utils/stageResolver';
import { formatDate, formatDateTime } from '../../utils/dateFilterUtils';

function extractRecordMeta(act) {
  if (!act) return { type: 'contact', id: null, hubspotUrl: null };
  const type = (act.type || 'contact').toLowerCase();
  const info = act.entityInfo || {};
  const msgId = act.message?.match(/\[ID #(\d+)\]/i)?.[1] || null;
  const rawId =
    (type === 'deal' && (info.dealId || info.hubspotDealId)) ||
    (type === 'company' && (info.companyId || info.hubspotCompanyId)) ||
    (type === 'task' && info.taskId) ||
    (type === 'contact' && (info.contactId || info.hubspotContactId)) ||
    info.syncedRecordId ||
    info.targetId ||
    info.hubspotId ||
    info.id ||
    msgId;
  const id = rawId ? String(rawId) : null;
  let hubspotUrl = null;
  if (id && /^\d+$/.test(id)) {
    if (type === 'contact') hubspotUrl = `https://app.hubspot.com/contacts/245317936/record/0-1/${id}`;
    else if (type === 'company') hubspotUrl = `https://app.hubspot.com/contacts/245317936/record/0-2/${id}`;
    else if (type === 'deal') hubspotUrl = `https://app.hubspot.com/contacts/245317936/record/0-3/${id}`;
    else if (type === 'task') hubspotUrl = `https://app-na2.hubspot.com/tasks/245317936/view/all/task/${id}`;
  }
  return { type, id, hubspotUrl };
}

function formatIsoDateUtc(val) {
  if (!val || typeof val !== 'string') return val;
  if (!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?$/.test(val.trim())) return val;
  const d = new Date(val.trim());
  if (isNaN(d.getTime())) return val;
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

function ActivityPropertiesCard({ activity }) {
  if (!activity) return null;
  const { entityInfo, details } = activity;
  if (!entityInfo && !details) return null;

  const combined = {};
  if (typeof entityInfo === 'object' && entityInfo !== null) {
    Object.assign(combined, entityInfo);
  }
  if (typeof details === 'object' && details !== null) {
    for (const [k, v] of Object.entries(details)) {
      if (combined[k] === undefined && typeof v !== 'object') {
        combined[k] = v;
      }
    }
  }

  // Filter out internal, actor-only, redundant, or already-displayed fields
  const ignoredKeys = new Set([
    'createdBy',
    'syncOrigin',
    'lead_source',
    'source',
    'cleanEmail',
    'userId',
    'userEmail',
    'userName',
    'changes',
    '_id',
    'password',
    'rawErrorMsg',
    'originalError',
    'details',
    'success',
    'error',
    'statusCode'
  ]);

  if (!combined.email && combined.cleanEmail) {
    combined.email = combined.cleanEmail;
  }

  const actorEmailLower = (activity.userEmail || '').toLowerCase().trim();
  const actorNameLower = (activity.userName || '').toLowerCase().trim();

  const entries = Object.entries(combined).filter(([k, v]) => {
    if (ignoredKeys.has(k)) return false;
    if (v === null || v === undefined || v === '') return false;
    // Never show the actor's personal email/name under Associated Record Details for Deals/Companies
    if (activity.type !== 'contact') {
      const valLower = String(v).toLowerCase().trim();
      if ((k === 'email' || k === 'cleanEmail') && actorEmailLower && valLower === actorEmailLower) {
        return false;
      }
      if (k === 'name' && actorNameLower && valLower === actorNameLower) {
        return false;
      }
    }
    return true;
  });

  if (entries.length === 0) return null;

  const getLabel = (k) => {
    const map = {
      email: 'Email Address',
      name: 'Full Name',
      firstname: 'First Name',
      lastname: 'Last Name',
      phone: 'Phone Number',
      domain: 'Company Domain',
      company: 'Company Name',
      companyName: 'Company Name',
      dealName: 'Deal Name',
      dealname: 'Deal Name',
      amount: 'Deal Value / Amount',
      dealstage: 'Pipeline Stage',
      pipeline: 'Sales Pipeline',
      closeDate: 'Projected Close Date',
      closedate: 'Projected Close Date',
      hubspotId: 'HubSpot Record ID',
      dealId: 'HubSpot Deal ID',
      hubspotDealId: 'HubSpot Deal ID',
      hubspotContactId: 'HubSpot Contact ID',
      hubspotCompanyId: 'HubSpot Company ID',
      taskId: 'HubSpot Task ID',
      syncedRecordId: 'HubSpot Synced ID',
      contactId: 'Associated Contact ID',
      companyId: 'Associated Company ID',
      city: 'City',
      state: 'State / Province',
      country: 'Country',
      subject: 'Title / Subject',
      message: 'Inquiry Message',
      notes: 'Internal Notes',
    };
    if (map[k]) return map[k];
    return k
      .replace(/([A-Z])/g, ' $1')
      .replace(/[_-]/g, ' ')
      .replace(/^\w/, (c) => c.toUpperCase())
      .trim();
  };

  const formatValue = (k, v) => {
    if (typeof v === 'boolean') {
      return v ? 'Yes' : 'No';
    }
    if (k.toLowerCase().includes('amount') || k === 'dealValue') {
      const num = Number(v);
      if (!isNaN(num)) {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(num);
      }
    }
    if (k.toLowerCase().includes('date') && typeof v === 'string') {
      return formatIsoDateUtc(v) || formatDate(v, String(v));
    }
    if (typeof v === 'object') {
      return Object.entries(v)
        .map(([sk, sv]) => `${sk}: ${sv}`)
        .join(', ');
    }
    return String(v);
  };

  const getPropertyIcon = (k) => {
    const lk = k.toLowerCase();
    if (lk.includes('email')) return <Mail className="w-3.5 h-3.5 text-blue-500" />;
    if (lk.includes('phone')) return <Phone className="w-3.5 h-3.5 text-emerald-500" />;
    if (lk.includes('deal') || lk.includes('amount')) return <DollarSign className="w-3.5 h-3.5 text-amber-500" />;
    if (lk.includes('company') || lk.includes('domain')) return <Building2 className="w-3.5 h-3.5 text-indigo-500" />;
    if (lk.includes('hubspot') || lk.includes('id')) return <Tag className="w-3.5 h-3.5 text-orange-500" />;
    if (lk.includes('name') || lk.includes('user')) return <Users className="w-3.5 h-3.5 text-purple-500" />;
    return <Layers className="w-3.5 h-3.5 text-slate-400" />;
  };

  return (
    <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
          <Layers className="w-3.5 h-3.5 text-[#EE3124]" />
          <span>Associated Record Details</span>
        </span>
        <span className="text-[10px] font-bold text-slate-400">
          {entries.length} {entries.length === 1 ? 'property' : 'properties'}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        {entries.map(([k, v]) => (
          <div key={k} className="bg-white p-2.5 rounded-xl border border-slate-200/80 shadow-2xs space-y-1">
            <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
              {getPropertyIcon(k)}
              <span>{getLabel(k)}</span>
            </div>
            <div className="font-bold text-slate-800 break-words text-xs">
              {formatValue(k, v)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function parseMessageDiffs(message) {
  if (!message) return [];
  const regex = /([A-Za-z0-9\s_]+)\s*\("([^"]*)"\s*→\s*"([^"]*)"\)/g;
  const matches = [];
  let match;
  while ((match = regex.exec(message)) !== null) {
    const field = match[1].trim();
    const rawOld = match[2];
    const rawNew = match[3];
    const isDateField = field.toLowerCase().includes('date');
    const oldVal = isDateField ? formatIsoDateUtc(rawOld) : rawOld;
    const newVal = isDateField ? formatIsoDateUtc(rawNew) : rawNew;

    // Skip formatting-only date no-ops (e.g. 2026-12-31T00:00:00Z -> 2026-12-31T00:00:00.000Z)
    if (isDateField && oldVal === newVal) {
      continue;
    }

    matches.push({ field, oldVal, newVal });
  }
  return matches;
}

export default function ActivityFeedView({
  activities = [],
  loading = false,
  error = null,
  onRefreshActivities,
  onClearActivities,
  onOpenRecord
}) {
  const { user, isSuperAdmin } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'success' | 'failure'
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'contact' | 'company' | 'deal'
  const [memberFilter, setMemberFilter] = useState('all');
  const [selectedActivity, setSelectedActivity] = useState(null);
  const [isClearing, setIsClearing] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearError, setClearError] = useState('');

  // List of unique team members found in activities (for Super Admin filter)
  const teamMembersList = useMemo(() => {
    if (!isSuperAdmin) return [];
    const set = new Set();
    for (const act of activities) {
      const name = act.userName || act.entityInfo?.createdBy?.name;
      if (name && !name.toLowerCase().includes('hubspot') && !name.toLowerCase().includes('webhook') && !name.toLowerCase().includes('public')) {
        set.add(name);
      }
    }
    return Array.from(set).sort();
  }, [activities, isSuperAdmin]);

  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 10;

  const filteredActivities = useMemo(() => {
    return activities.filter((act) => {
      const q = searchQuery.toLowerCase().trim();
      const matchesStatus = statusFilter === 'all' || act.status === statusFilter;
      const matchesType = typeFilter === 'all' || act.type === typeFilter;

      const authorName = act.userName || act.entityInfo?.createdBy?.name || '';
      const matchesMember =
        !isSuperAdmin ||
        memberFilter === 'all' ||
        authorName.toLowerCase().trim() === memberFilter.toLowerCase().trim();

      const entityStr = JSON.stringify(act.entityInfo || {}).toLowerCase();
      const msgStr = (act.message || '').toLowerCase();
      const statusStr = String(act.statusCode || '');

      const matchesSearch =
        !q ||
        entityStr.includes(q) ||
        msgStr.includes(q) ||
        authorName.toLowerCase().includes(q) ||
        statusStr.includes(q);

      return matchesStatus && matchesType && matchesMember && matchesSearch;
    });
  }, [activities, searchQuery, statusFilter, typeFilter, memberFilter, isSuperAdmin]);

  const totalPages = Math.ceil(filteredActivities.length / pageSize) || 1;
  const safePage = Math.min(currentPage, totalPages);

  const paginatedActivities = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredActivities.slice(start, start + pageSize);
  }, [filteredActivities, safePage, pageSize]);

  const handleExportActivityCSV = () => {
    if (!filteredActivities.length) return;
    const headers = ['Timestamp', 'Outcome', 'Category', 'Operation', 'Performed By', 'Record ID', 'Summary'];
    const rows = filteredActivities.map((act) => {
      const { id } = extractRecordMeta(act);
      return [
        act.timestamp || '',
        act.status || '',
        act.type || '',
        act.operation || '',
        act.userName || act.entityInfo?.createdBy?.name || act.userEmail || '',
        id || '',
        act.message || ''
      ]
        .map(v => `"${String(v ?? '').replace(/"/g, '""')}"`)
        .join(',');
    });
    const csv = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
    const link = document.createElement('a');
    link.setAttribute('href', encodeURI(csv));
    link.setAttribute('download', `activity-feed-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleConfirmClear = async () => {
    setIsClearing(true);
    setClearError('');
    try {
      if (onClearActivities) await onClearActivities();
      setSearchQuery('');
      setStatusFilter('all');
      setTypeFilter('all');
      setMemberFilter('all');
      setSelectedActivity(null);
      setShowClearConfirm(false);
    } catch (err) {
      setClearError(err.message || 'Failed to clear activity history.');
    } finally {
      setIsClearing(false);
    }
  };

  const getTypeIcon = (type) => {
    switch (type) {
      case 'contact': return <Users className="w-3.5 h-3.5" />;
      case 'company': return <Building2 className="w-3.5 h-3.5" />;
      case 'deal': return <Briefcase className="w-3.5 h-3.5" />;
      case 'task': return <CheckSquare className="w-3.5 h-3.5" />;
      default: return <Activity className="w-3.5 h-3.5" />;
    }
  };

  const getStatusBadge = (status) => {
    if (status === 'success') {
      return (
        <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1.5 uppercase tracking-wider">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
          <span>Success</span>
        </span>
      );
    }
    return (
      <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center gap-1.5 uppercase tracking-wider">
        <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
        <span>Failure</span>
      </span>
    );
  };

  const getOperationBadge = (operation) => {
    const op = (operation || '').toLowerCase().trim();

    if (op.includes('delete')) {
      return (
        <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200 inline-flex items-center gap-1.5 uppercase tracking-wider shadow-2xs">
          <Trash2 className="w-3.5 h-3.5 text-rose-500" />
          <span>Delete</span>
        </span>
      );
    }

    if (op.includes('update')) {
      return (
        <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-amber-50 text-amber-800 border border-amber-200 inline-flex items-center gap-1.5 uppercase tracking-wider shadow-2xs">
          <Edit3 className="w-3.5 h-3.5 text-amber-600" />
          <span>Update</span>
        </span>
      );
    }

    if (op.includes('create')) {
      return (
        <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-sky-50 text-sky-700 border border-sky-200 inline-flex items-center gap-1.5 uppercase tracking-wider shadow-2xs">
          <PlusCircle className="w-3.5 h-3.5 text-sky-500" />
          <span>Create</span>
        </span>
      );
    }

    if (op.includes('auto-retry')) {
      return (
        <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-purple-50 text-purple-700 border border-purple-200 inline-flex items-center gap-1.5 uppercase tracking-wider shadow-2xs">
          <Bot className="w-3.5 h-3.5 text-purple-500" />
          <span>Auto-Retry</span>
        </span>
      );
    }

    if (op.includes('retry')) {
      return (
        <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-violet-50 text-violet-700 border border-violet-200 inline-flex items-center gap-1.5 uppercase tracking-wider shadow-2xs">
          <RotateCw className="w-3.5 h-3.5 text-violet-500" />
          <span>Retry</span>
        </span>
      );
    }

    if (op.includes('lookup')) {
      return (
        <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-blue-50 text-blue-700 border border-blue-200 inline-flex items-center gap-1.5 uppercase tracking-wider shadow-2xs">
          <Search className="w-3.5 h-3.5 text-blue-500" />
          <span>Lookup</span>
        </span>
      );
    }

    return (
      <span className="px-2.5 py-1 rounded-full text-[11px] font-extrabold bg-slate-100 text-slate-700 border border-slate-200 inline-flex items-center gap-1.5 uppercase tracking-wider shadow-2xs">
        <Activity className="w-3.5 h-3.5 text-slate-400" />
        <span>{operation || 'System'}</span>
      </span>
    );
  };

  return (
    <div className="space-y-3.5 animate-fade-in font-sans flex flex-col h-full min-h-0">
      {/* Top Banner Bar */}
      <div className="bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-transparent bg-white p-3.5 sm:px-5 sm:py-3 rounded-2xl border border-emerald-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-emerald-600/20">
            <Activity className="w-6 h-6" />
          </div>
          <div>
            <h2 className="font-extrabold text-base text-slate-900 flex flex-wrap items-center gap-2">
              <span>{isSuperAdmin ? 'Live CRM Sync Activity Feed' : 'My Activity Stream'}</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200 font-extrabold">
                {filteredActivities.length} {filteredActivities.length === 1 ? 'Event' : 'Events'}
              </span>
              {!isSuperAdmin && (
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-orange-50 text-orange-700 border border-orange-200 font-extrabold inline-flex items-center gap-1 shadow-2xs">
                  <UserCheck className="w-3.5 h-3.5 text-[#EE3124]" />
                  <span>My Work Only</span>
                </span>
              )}
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 font-bold flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                Live Sync (10s)
              </span>
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              {isSuperAdmin
                ? 'Real-time chronological stream of every HubSpot sync event across all team members.'
                : `Real-time chronological stream of CRM sync operations and record updates performed by you (${user?.name || 'Team Member'}).`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-end sm:self-auto">
          {filteredActivities.length > 0 && (
            <button
              type="button"
              onClick={handleExportActivityCSV}
              className="px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export CSV</span>
            </button>
          )}

          <button
            onClick={onRefreshActivities}
            disabled={loading}
            className="px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-2xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Stream</span>
          </button>

          {isSuperAdmin && activities.length > 0 && (
            <button
              onClick={() => {
                setClearError('');
                setShowClearConfirm(true);
              }}
              disabled={isClearing}
              className="px-3.5 py-2.5 rounded-2xl bg-slate-100 hover:bg-rose-600 hover:text-white text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shadow-2xs"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{isClearing ? 'Clearing...' : 'Clear History'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white p-3 sm:px-4 sm:py-2.5 rounded-2xl border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 shrink-0">
        {/* Search Input */}
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            placeholder={isSuperAdmin ? "Search sync messages, team members, or status codes..." : "Search your sync messages or status codes..."}
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
            className="w-full pl-10 pr-4 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200/80 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all shadow-inner"
          />
        </div>

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Member Filter (Super Admin Only) */}
          {isSuperAdmin && teamMembersList.length > 0 && (
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-3 py-1.5 text-xs">
              <User className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={memberFilter}
                onChange={(e) => { setMemberFilter(e.target.value); setCurrentPage(1); }}
                className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer text-xs"
              >
                <option value="all">All Members ({teamMembersList.length})</option>
                {teamMembersList.map((m) => (
                  <option key={m} value={m}>{m}</option>
                ))}
              </select>
            </div>
          )}

          {/* Status Filter */}
          <div className="flex items-center bg-slate-50 p-1 rounded-xl border border-slate-200/80">
            {[
              { id: 'all', label: 'All Status' },
              { id: 'success', label: 'Successes' },
              { id: 'failure', label: 'Failures' },
            ].map((btn) => (
              <button
                key={btn.id}
                onClick={() => { setStatusFilter(btn.id); setCurrentPage(1); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all ${
                  statusFilter === btn.id
                    ? 'bg-gradient-to-r from-[#F7941D] to-[#EE3124] text-white shadow-md shadow-orange-600/20'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          {/* Type Filter */}
          <div className="flex items-center bg-slate-50 p-1 rounded-xl border border-slate-200/80">
            {[
              { id: 'all', label: 'All Types' },
              { id: 'contact', label: 'Contacts' },
              { id: 'company', label: 'Companies' },
              { id: 'deal', label: 'Deals' },
              { id: 'task', label: 'Tasks' },
            ].map((btn) => (
              <button
                key={btn.id}
                onClick={() => { setTypeFilter(btn.id); setCurrentPage(1); }}
                className={`px-3 py-1.5 rounded-lg text-xs font-extrabold transition-all ${
                  typeFilter === btn.id
                    ? 'bg-gradient-to-r from-[#F7941D] to-[#EE3124] text-white shadow-md shadow-orange-600/20'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main Table / Stream View */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] overflow-hidden flex flex-col flex-1 min-h-0">
        {loading && activities.length === 0 && (
          <div className="p-12 text-center text-slate-500 space-y-3">
            <div className="w-8 h-8 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs font-semibold">Loading sync activity stream...</p>
          </div>
        )}

        {error && !loading && (
          <div className="p-8 text-center text-rose-600 bg-rose-50 border border-rose-200 rounded-2xl m-4 space-y-2">
            <p className="text-sm font-bold">Failed to load sync activities: {error}</p>
          </div>
        )}

        {!loading && !error && filteredActivities.length === 0 && (
          <div className="p-12 text-center text-slate-400 space-y-3">
            <Activity className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">
              {isSuperAdmin ? 'No Activity Logged Yet' : 'No Activity Recorded for Your Account Yet'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {searchQuery || statusFilter !== 'all' || typeFilter !== 'all' || memberFilter !== 'all'
                ? 'No activities match your current search or filter criteria.'
                : isSuperAdmin
                  ? 'Submit a contact form or trigger a CRM operation to generate activity logs.'
                  : 'When you create, edit, or delete CRM contacts, companies, or deals, your personal activity history will appear here in real time.'}
            </p>
          </div>
        )}

        {!loading && !error && filteredActivities.length > 0 && (
          <>
            <div className="overflow-x-auto overflow-y-auto flex-1 min-h-0">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 z-10 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                  <tr>
                    <th className="px-4 py-4 font-extrabold">Timestamp</th>
                    <th className="px-4 py-4 font-extrabold">Outcome</th>
                    <th className="px-4 py-4 font-extrabold">Category</th>
                    <th className="px-4 py-4 font-extrabold">Operation</th>
                    <th className="px-4 py-4 font-extrabold">Performed By</th>
                    <th className="px-4 py-4 font-extrabold">Message & Summary</th>
                    <th className="px-4 py-4 font-extrabold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {paginatedActivities.map((act) => (
                    <tr key={act.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-4 py-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-slate-400" />
                          <span>{formatDateTime(act.timestamp)}</span>
                        </div>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        {getStatusBadge(act.status)}
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200 inline-flex items-center gap-1.5 uppercase tracking-wide">
                          {getTypeIcon(act.type)}
                          <span>{act.type}</span>
                        </span>
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        {getOperationBadge(act.operation)}
                      </td>

                      <td className="px-4 py-4 whitespace-nowrap">
                        {getCreatorBadge(act.userName || act.entityInfo?.createdBy?.name || act.userEmail || act.record_email)}
                      </td>

                      <td className="px-4 py-4 font-medium text-slate-900">
                        <div className="max-w-[320px] sm:max-w-[420px] truncate text-xs font-semibold">
                          {renderFormattedActivityMessage(act.message)}
                        </div>
                        {(() => {
                          const targetLabel = act.entityInfo?.dealname || act.entityInfo?.companyName || act.entityInfo?.subject || act.entityInfo?.email;
                          const { type: recType, id: recId, hubspotUrl } = extractRecordMeta(act);
                          const canJump = Boolean(onOpenRecord && recId && ['contact', 'company', 'deal', 'task'].includes(recType));
                          if (!targetLabel && !recId) return null;
                          return (
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              {targetLabel && (
                                <span className="text-[11px] font-mono text-slate-500 truncate max-w-[260px]">
                                  Target: {targetLabel}
                                </span>
                              )}
                              {canJump && (
                                <button
                                  type="button"
                                  onClick={() => onOpenRecord(recType, recId)}
                                  className="text-[10px] font-extrabold text-[#007a8c] hover:text-[#00A389] hover:underline cursor-pointer"
                                >
                                  Open in App
                                </button>
                              )}
                              {hubspotUrl && (
                                <a
                                  href={hubspotUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[10px] font-bold text-[#EE3124] hover:underline inline-flex items-center gap-0.5"
                                >
                                  <span>HubSpot</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              )}
                            </div>
                          );
                        })()}
                      </td>

                      <td className="px-4 py-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => setSelectedActivity(act)}
                          className="px-3 py-1.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-[#EE3124] border border-orange-200 font-bold text-xs inline-flex items-center gap-1 transition-colors"
                        >
                          <Info className="w-3.5 h-3.5" />
                          <span>View Details</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            {filteredActivities.length > pageSize && (
              <div className="shrink-0 px-4 py-3 bg-slate-50 border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
                <div>
                  Showing <span className="font-bold text-slate-800">{(safePage - 1) * pageSize + 1}</span> to{' '}
                  <span className="font-bold text-slate-800">
                    {Math.min(safePage * pageSize, filteredActivities.length)}
                  </span>{' '}
                  of <span className="font-bold text-slate-800">{filteredActivities.length}</span> entries
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    disabled={safePage === 1}
                    className="p-1.5 rounded-xl bg-white border border-slate-200 disabled:opacity-40 hover:bg-slate-100 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4 text-slate-600" />
                  </button>
                  <span className="font-bold text-slate-700">
                    Page {safePage} of {totalPages}
                  </span>
                  <button
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    disabled={safePage >= totalPages}
                    className="p-1.5 rounded-xl bg-white border border-slate-200 disabled:opacity-40 hover:bg-slate-100 transition-colors"
                  >
                    <ChevronRight className="w-4 h-4 text-slate-600" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* JSON Inspector Modal */}
      {selectedActivity && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 border border-slate-200 shadow-2xl space-y-5 my-auto max-h-[85vh] overflow-y-auto animate-modal-pop">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md shadow-emerald-600/20">
                  <Activity className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">Activity Record Details</h3>
                  <p className="text-xs text-slate-500 font-medium">Record ID: {selectedActivity.id}</p>
                </div>
              </div>
              <button
                onClick={() => setSelectedActivity(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Status</span>
                  {getStatusBadge(selectedActivity.status)}
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Operation</span>
                  {getOperationBadge(selectedActivity.operation)}
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Category</span>
                  <span className="font-extrabold capitalize text-slate-900">{selectedActivity.type}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Timestamp</span>
                  <span className="font-mono text-slate-700">{formatDateTime(selectedActivity.timestamp)}</span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Status Code</span>
                  <span className="font-mono font-bold text-slate-900">{selectedActivity.statusCode}</span>
                </div>
              </div>

              {/* Triggered By Attribution Card */}
              {(() => {
                const bracketName = selectedActivity.message?.match(/^\[([^\]]+)\]/)?.[1];
                const byName = selectedActivity.message?.match(/by ([^:]+):/)?.[1];
                const creatorName = selectedActivity.userName || selectedActivity.entityInfo?.createdBy?.name || bracketName || byName || selectedActivity.entityInfo?.createdBy?.email || 'HubSpot CRM';
                const msg = (selectedActivity.message || '').toLowerCase();
                const nameLower = creatorName.toLowerCase();

                const isHubSpot = nameLower.includes('hubspot') || msg.includes('[hubspot crm]');
                const isWebhook = msg.includes('[hubspot webhook]');
                const isPublicForm = nameLower.includes('public') || msg.includes('website form');

                let sourceName = selectedActivity.entityInfo?.syncOrigin || selectedActivity.entityInfo?.source || selectedActivity.entityInfo?.lead_source;
                if (sourceName === 'Admin Dashboard') sourceName = 'Bridge Portal';
                if (!sourceName) {
                  if (isWebhook) sourceName = 'HubSpot Webhook';
                  else if (isHubSpot) sourceName = 'HubSpot Direct';
                  else if (isPublicForm) sourceName = 'Website Form';
                  else sourceName = 'Bridge Portal';
                }

                let triggerTitle = 'Triggered By User';
                let triggerBadge;
                let badgeStyle = 'bg-purple-100 text-purple-800 border-purple-200';
                let iconEl = <UserCheck className="w-4 h-4 text-white" />;
                let iconBg = 'bg-purple-600';

                if (isHubSpot) {
                  triggerTitle = 'Triggered By Integration';
                  triggerBadge = 'CRM';
                  badgeStyle = 'bg-blue-100 text-blue-800 border-blue-200';
                  iconEl = <Activity className="w-4 h-4 text-white" />;
                  iconBg = 'bg-blue-600';
                } else if (isWebhook) {
                  triggerTitle = 'Triggered By Webhook';
                  triggerBadge = 'Webhook';
                  badgeStyle = 'bg-indigo-100 text-indigo-800 border-indigo-200';
                  iconEl = <Layers className="w-4 h-4 text-white" />;
                  iconBg = 'bg-indigo-600';
                } else if (isPublicForm) {
                  triggerTitle = 'Submitted By Visitor';
                  triggerBadge = 'Public Form';
                  badgeStyle = 'bg-sky-100 text-sky-800 border-sky-200';
                  iconEl = <Globe className="w-4 h-4 text-white" />;
                  iconBg = 'bg-sky-600';
                } else {
                  const rawRole = selectedActivity.entityInfo?.createdBy?.role || 'Admin';
                  triggerBadge = (rawRole.toLowerCase() === 'admin' || rawRole.toLowerCase() === 'user') ? 'User' : (rawRole.toLowerCase() === 'super_admin' ? 'Admin' : (rawRole.toLowerCase() === 'viewer' ? 'Viewer' : rawRole));
                }

                return (
                  <div className="p-3.5 rounded-2xl bg-gradient-to-r from-purple-50/80 via-slate-50 to-orange-50/40 border border-purple-200/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-2xs">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-8 h-8 rounded-xl ${iconBg} text-white flex items-center justify-center font-black text-xs shadow-2xs shrink-0`}>
                        {iconEl}
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-700">{triggerTitle}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold border uppercase tracking-wider ${badgeStyle}`}>
                            {triggerBadge}
                          </span>
                        </div>
                        <div className="text-xs font-black text-slate-900 mt-0.5">{creatorName}</div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Sync Origin:</span>
                      {getSourceBadge(sourceName, creatorName)}
                    </div>
                  </div>
                );
              })()}

              <div>
                <span className="text-xs font-bold text-slate-700 block mb-1">Message</span>
                <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-800 text-xs sm:text-sm font-medium leading-relaxed">
                  {renderFormattedActivityMessage(selectedActivity.message)}
                </div>
              </div>

              {/* Old vs New Diff Card */}
              {(() => {
                const diffs = parseMessageDiffs(selectedActivity.message);
                if (diffs.length === 0) return null;
                return (
                  <div className="space-y-2 p-3.5 bg-orange-50/60 border border-orange-200/80 rounded-2xl">
                    <span className="text-xs font-extrabold text-[#EE3124] uppercase tracking-wider flex items-center gap-1.5">
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>Field Changes Comparison (Old vs New)</span>
                    </span>
                    <div className="space-y-2">
                      {diffs.map((d, i) => (
                        <div key={i} className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 p-2.5 bg-white rounded-xl border border-orange-100 shadow-2xs text-xs font-semibold">
                          <span className="font-extrabold text-slate-800 uppercase tracking-wider text-[10px] sm:text-xs">
                            {d.field}
                          </span>
                          <div className="flex items-center gap-2 flex-wrap text-xs">
                            <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-mono line-through decoration-rose-400">
                              {d.oldVal || '—'}
                            </span>
                            <span className="text-slate-400 font-bold">→</span>
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono font-bold">
                              {d.newVal}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Retry Resolution Details Card */}
              {(() => {
                const matchPrior = selectedActivity.message?.match(/\[Prior Issue:\s*"([^"]+)"\]/i);
                const priorIssue = selectedActivity.entityInfo?.originalError || selectedActivity.details?.originalError || (matchPrior ? matchPrior[1] : null);
                const isRetryOp = selectedActivity.operation === 'retry' || selectedActivity.operation === 'auto-retry' || Boolean(priorIssue);

                if (!isRetryOp) return null;

                return (
                  <div className="space-y-3 p-4 bg-indigo-50/70 border border-indigo-200/80 rounded-2xl">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-indigo-700 uppercase tracking-wider flex items-center gap-1.5">
                        <RotateCw className="w-3.5 h-3.5 text-indigo-600" />
                        <span>Retry Resolution & Issue Summary</span>
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 uppercase">
                        Resolved
                      </span>
                    </div>

                    <div className="space-y-2 text-xs">
                      <div className="p-3 bg-white rounded-xl border border-rose-200 shadow-2xs space-y-1">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-rose-600 flex items-center gap-1">
                          <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                          Original Issue / Failed Error
                        </span>
                        <p className="font-semibold text-rose-900 font-mono text-[11px] leading-relaxed">
                          {priorIssue || 'Sync operation previously failed in HubSpot API'}
                        </p>
                      </div>

                      <div className="p-3 bg-white rounded-xl border border-emerald-200 shadow-2xs space-y-1">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-600 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          Resolution Outcome
                        </span>
                        <p className="font-bold text-emerald-900 leading-relaxed">
                          Successfully re-synced {selectedActivity.type || 'record'} to HubSpot CRM
                          {selectedActivity.entityInfo?.syncedRecordId ? ` (HubSpot ID: ${selectedActivity.entityInfo.syncedRecordId})` : ''}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Professional Associated Record Properties Card */}
              <ActivityPropertiesCard activity={selectedActivity} />
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const { type: recType, id: recId, hubspotUrl } = extractRecordMeta(selectedActivity);
                  const canJump = Boolean(onOpenRecord && recId && ['contact', 'company', 'deal', 'task'].includes(recType));
                  return (
                    <>
                      {canJump && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedActivity(null);
                            onOpenRecord(recType, recId);
                          }}
                          className="px-3.5 py-2 rounded-2xl bg-teal-50 hover:bg-[#00A389] text-[#007a8c] hover:text-white border border-teal-200 font-bold text-xs cursor-pointer transition-colors"
                        >
                          Open Record in App
                        </button>
                      )}
                      {hubspotUrl && (
                        <a
                          href={hubspotUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3.5 py-2 rounded-2xl bg-orange-50 hover:bg-orange-100 text-[#EE3124] border border-orange-200 font-bold text-xs inline-flex items-center gap-1"
                        >
                          <span>Open in HubSpot</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </>
                  );
                })()}
              </div>
              <button
                onClick={() => setSelectedActivity(null)}
                className="px-4 py-2.5 rounded-2xl bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 transition-colors ml-auto cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Clear Activity History Confirmation Modal */}
      {showClearConfirm && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-2xl space-y-5 animate-modal-pop">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="flex-1">
                <h3 className="font-extrabold text-base text-slate-900">Clear Activity History?</h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  This clears all existing activity stream events across the feed. Past HubSpot sync events will not be re-imported — only new updates after now will be logged.
                </p>
              </div>
            </div>

            {clearError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {clearError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={isClearing}
                onClick={() => setShowClearConfirm(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isClearing}
                onClick={handleConfirmClear}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-md shadow-rose-600/20 transition-all cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isClearing ? 'Clearing...' : 'Yes, Clear History'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

