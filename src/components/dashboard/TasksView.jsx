import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  Square,
  Check,
  X,
  Plus,
  Search,
  RotateCcw,
  Eye,
  Edit3,
  Trash2,
  Calendar,
  Clock,
  AlertTriangle,
  UserCheck,
  Users,
  Building2,
  Briefcase,
  Tag,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  CheckCircle2,
  Circle,
  Loader2,
  FileText,
  Download,
  Bell,
  Repeat,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  Play,
  Copy,
  Bookmark,
  BookmarkPlus,
  Sparkles,
  ArrowUpRight
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDate, formatTime, formatDateTime, filterByDateRange } from '../../utils/dateFilterUtils';
import { useTableColumns } from '../../hooks/useTableColumns';
import TableSettingsModal, { TableSettingsButton } from './TableSettingsModal';
import SearchableDropdown from '../common/SearchableDropdown';
import RichTextEditor from '../common/RichTextEditor';
import QuickFilterPill from '../common/QuickFilterPill';
import TaskFocusModal from './TaskFocusModal';
import { sanitizeTaskHtml } from '../../utils/taskHtmlUtils';

const TASK_TABLE_COLUMNS = [
  { id: 'subject', label: 'Task Title', defaultVisible: true, pinned: true, description: 'Task title with quick complete toggle' },
  { id: 'status', label: 'Task stage', defaultVisible: true, description: 'Not Started, In Progress, Completed, etc.' },
  { id: 'contacts', label: 'Task → Contacts', defaultVisible: true, description: 'Associated HubSpot contacts' },
  { id: 'companies', label: 'Task → Companies', defaultVisible: true, description: 'Associated HubSpot companies' },
  { id: 'deals', label: 'Task → Deals', defaultVisible: true, description: 'Associated HubSpot deals' },
  { id: 'dueDate', label: 'Due date', defaultVisible: true, description: 'Task due date & overdue indicator' },
  { id: 'owner', label: 'Assigned to', defaultVisible: true, description: 'Assigned HubSpot task owner' },
  { id: 'queue', label: 'Queue', defaultVisible: true, description: 'HubSpot follow-up queue' },
  { id: 'lastContacted', label: 'Last contacted', defaultVisible: false, description: 'Most recent contact date on linked contacts' },
  { id: 'lastEngagement', label: 'Last engagement', defaultVisible: false, description: 'Most recent sales activity timestamp' },
  { id: 'taskType', label: 'Task type', defaultVisible: false, description: 'To Do, Call, Email, or LinkedIn' },
  { id: 'priority', label: 'Priority', defaultVisible: false, description: 'High, Medium, Low, or None' },
  { id: 'createdate', label: 'Created Date', defaultVisible: false, description: 'Task creation timestamp' }
];

const DEFAULT_TASK_STATUSES = [
  { value: 'NOT_STARTED', label: 'Not Started' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'WAITING', label: 'Waiting' },
  { value: 'DEFERRED', label: 'Deferred' },
  { value: 'COMPLETED', label: 'Completed' }
];

const DEFAULT_TASK_TYPES = [
  { value: 'TODO', label: 'To Do' },
  { value: 'CALL', label: 'Call' },
  { value: 'EMAIL', label: 'Email' },
  { value: 'LINKED_IN_CONNECT', label: 'Sales Navigator - Connection Request' },
  { value: 'LINKED_IN_MESSAGE', label: 'Sales Navigator - InMail' }
];

const DEFAULT_TASK_PRIORITIES = [
  { value: 'NONE', label: 'None' },
  { value: 'LOW', label: 'Low' },
  { value: 'MEDIUM', label: 'Medium' },
  { value: 'HIGH', label: 'High' }
];

const REMINDER_OPTIONS = [
  { value: 'NONE', label: 'No reminder' },
  { value: 'AT_DUE', label: 'At task due time' },
  { value: '30M', label: '30 minutes before' },
  { value: '1H', label: '1 hour before' },
  { value: '1D', label: '1 day before' },
  { value: '1W', label: '1 week before' },
  { value: 'CUSTOM', label: 'Custom date & time...' }
];

const REPEAT_UNIT_OPTIONS = [
  { value: 'DAYS', label: 'Day(s)' },
  { value: 'WEEKS', label: 'Week(s)' },
  { value: 'MONTHS', label: 'Month(s)' },
  { value: 'YEARS', label: 'Year(s)' }
];

const DUE_FILTER_OPTIONS = [
  { value: 'OVERDUE', label: 'Overdue' },
  { value: 'TODAY', label: 'Due Today' },
  { value: 'TOMORROW', label: 'Due Tomorrow' },
  { value: 'THIS_WEEK', label: 'Next 7 Days' },
  { value: 'NEXT_WEEK', label: 'Next Week' },
  { value: 'UPCOMING', label: 'All Upcoming' },
  { value: 'NO_DATE', label: 'No Due Date' },
  { value: 'CUSTOM', label: 'Custom Date Range...' }
];

const ASSOC_MODE_OPTIONS = [
  { value: 'HAS_ANY', label: 'Has any associated record' },
  { value: 'NONE', label: 'Has no associated records' },
  { value: 'SPECIFIC', label: 'Is any of selected records' }
];

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toLocalDateStr(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function addBusinessDaysDate(days, baseDate = new Date()) {
  const result = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate());
  let remaining = days;
  while (remaining > 0) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  return result;
}

function getLocalTzLabel() {
  const offsetMins = -new Date().getTimezoneOffset();
  const sign = offsetMins >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMins);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m > 0 ? `GMT${sign}${h}:${pad2(m)}` : `GMT${sign}${h}`;
}

function computeDueDateStrForPreset(preset, customDateStr = '') {
  const now = new Date();
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (preset) {
    case 'TODAY':
      return toLocalDateStr(base);
    case 'TOMORROW': {
      const d = new Date(base);
      d.setDate(d.getDate() + 1);
      return toLocalDateStr(d);
    }
    case 'IN_2_BD':
      return toLocalDateStr(addBusinessDaysDate(2, base));
    case 'IN_3_BD':
      return toLocalDateStr(addBusinessDaysDate(3, base));
    case 'IN_1_WEEK': {
      const d = new Date(base);
      d.setDate(d.getDate() + 7);
      return toLocalDateStr(d);
    }
    case 'IN_2_WEEKS': {
      const d = new Date(base);
      d.setDate(d.getDate() + 14);
      return toLocalDateStr(d);
    }
    case 'IN_1_MONTH': {
      const d = new Date(base);
      d.setMonth(d.getMonth() + 1);
      return toLocalDateStr(d);
    }
    case 'CUSTOM':
    default:
      return customDateStr || toLocalDateStr(addBusinessDaysDate(3, base));
  }
}

function formatShortHubSpotDate(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function combineDateAndTimeToIso(dateStr, timeStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = (timeStr || '08:00').split(':').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, isNaN(hh) ? 8 : hh, isNaN(mm) ? 0 : mm, 0, 0);
  return isNaN(dt.getTime()) ? '' : dt.toISOString();
}

function buildDuePresetOptions() {
  const weekday = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-US', { weekday: 'long' });
  };
  return [
    { value: 'TODAY', label: `Today (${weekday(computeDueDateStrForPreset('TODAY'))})` },
    { value: 'TOMORROW', label: `Tomorrow (${weekday(computeDueDateStrForPreset('TOMORROW'))})` },
    { value: 'IN_2_BD', label: `In 2 business days (${weekday(computeDueDateStrForPreset('IN_2_BD'))})` },
    { value: 'IN_3_BD', label: `In 3 business days (${weekday(computeDueDateStrForPreset('IN_3_BD'))})` },
    { value: 'IN_1_WEEK', label: `In 1 week (${weekday(computeDueDateStrForPreset('IN_1_WEEK'))})` },
    { value: 'IN_2_WEEKS', label: 'In 2 weeks' },
    { value: 'IN_1_MONTH', label: 'In 1 month' },
    { value: 'CUSTOM', label: 'Custom date...' }
  ];
}

function buildTimeSlotOptions(tzLabel, extraTime = '') {
  const options = [];
  for (let h = 0; h < 24; h++) {
    for (const m of [0, 30]) {
      const value = `${pad2(h)}:${pad2(m)}`;
      const hour12 = h % 12 === 0 ? 12 : h % 12;
      const ampm = h < 12 ? 'AM' : 'PM';
      options.push({ value, label: `${hour12}:${pad2(m)} ${ampm} ${tzLabel}` });
    }
  }
  if (extraTime && !options.some(o => o.value === extraTime)) {
    const [hh, mm] = extraTime.split(':').map(Number);
    if (!isNaN(hh) && !isNaN(mm)) {
      const hour12 = hh % 12 === 0 ? 12 : hh % 12;
      const ampm = hh < 12 ? 'AM' : 'PM';
      options.push({ value: extraTime, label: `${hour12}:${pad2(mm)} ${ampm} ${tzLabel}` });
      options.sort((a, b) => a.value.localeCompare(b.value));
    }
  }
  return options;
}

function toDateTimeLocalInput(isoVal) {
  if (!isoVal) return '';
  const d = new Date(isoVal);
  if (isNaN(d.getTime())) return '';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function getDayBounds() {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
  const endToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
  const startTomorrow = startToday + 24 * 60 * 60 * 1000;
  const endTomorrow = endToday + 24 * 60 * 60 * 1000;
  const endWeek = startToday + 7 * 24 * 60 * 60 * 1000;
  const endNextWeek = startToday + 14 * 24 * 60 * 60 * 1000;
  return { nowMs: now.getTime(), startToday, endToday, startTomorrow, endTomorrow, endWeek, endNextWeek };
}

export default function TasksView({
  tasks = [],
  setTasks,
  queues = [],
  templates = [],
  contacts = [],
  companies = [],
  deals = [],
  pipelines = [],
  loading = false,
  error = null,
  globalSearchQuery = '',
  dateRange = 'all',
  customStart = '',
  customEnd = '',
  selectedTask: externalSelectedTask,
  setSelectedTask: setExternalSelectedTask,
  viewTab: externalViewTab,
  setViewTab: setExternalViewTab,
  onRefreshTasks,
  onTaskCreated,
  onTaskDeleted,
  onTemplatesSaved,
  draftTaskPrefill = null,
  onDraftConsumed
}) {
  const { user, getAuthHeaders, can } = useAuth();
  const canCreate = can('create', 'tasks');
  const canEdit = can('edit', 'tasks');
  const canDelete = can('delete', 'tasks');
  const isAdminUser = user?.role === 'super_admin' || user?.role === 'admin';
  const myUserId = Number(user?.id || user?.userId || 0);

  const {
    visibleColumns,
    isSettingsOpen,
    setIsSettingsOpen,
    saveColumns,
    resetColumns,
    isSaving: isSavingColumns
  } = useTableColumns('tasks', TASK_TABLE_COLUMNS);

  // Dynamic Metadata
  const [owners, setOwners] = useState([]);
  const [archivedOwners, setArchivedOwners] = useState([]);
  const [teamDirectory, setTeamDirectory] = useState([]);
  const [taskStatuses, setTaskStatuses] = useState(DEFAULT_TASK_STATUSES);
  const [taskTypes, setTaskTypes] = useState(DEFAULT_TASK_TYPES);
  const [taskPriorities, setTaskPriorities] = useState(DEFAULT_TASK_PRIORITIES);
  const [remoteSearchedContacts, setRemoteSearchedContacts] = useState([]);

  useEffect(() => {
    let isMounted = true;
    async function loadTaskMeta() {
      try {
        const [ownersRes, propsRes, usersRes] = await Promise.allSettled([
          fetch('/api/hubspot-owners', { headers: getAuthHeaders() }),
          fetch('/api/hubspot-properties', { headers: getAuthHeaders() }),
          fetch('/api/users?scope=directory', { headers: getAuthHeaders() })
        ]);
        if (isMounted && ownersRes.status === 'fulfilled' && ownersRes.value.ok) {
          const d = await ownersRes.value.json();
          if (Array.isArray(d.owners)) setOwners(d.owners);
          if (Array.isArray(d.archivedOwners)) setArchivedOwners(d.archivedOwners);
        }
        if (isMounted && propsRes.status === 'fulfilled' && propsRes.value.ok) {
          const p = await propsRes.value.json();
          if (Array.isArray(p.taskStatuses) && p.taskStatuses.length > 0) setTaskStatuses(p.taskStatuses);
          if (Array.isArray(p.taskTypes) && p.taskTypes.length > 0) setTaskTypes(p.taskTypes);
          if (Array.isArray(p.taskPriorities) && p.taskPriorities.length > 0) setTaskPriorities(p.taskPriorities);
        }
        if (isMounted && usersRes.status === 'fulfilled' && usersRes.value.ok) {
          const u = await usersRes.value.json();
          if (Array.isArray(u.users)) setTeamDirectory(u.users);
        }
      } catch {
        // Fallback options stay active
      }
    }
    loadTaskMeta();
    return () => { isMounted = false; };
  }, [getAuthHeaders]);

  const userEmailLower = (user?.email || '').toLowerCase();
  const defaultOwnerId = useMemo(() => {
    if (!owners.length) return '';
    const byUserEmail = userEmailLower
      ? owners.find(o => (o.email || '').toLowerCase() === userEmailLower)
      : null;
    if (byUserEmail) return String(byUserEmail.id);
    const hubDev = owners.find(o => (o.email || '').toLowerCase() === 'info@starkedge.com' || String(o.id) === '665213');
    return String(hubDev?.id || owners[0].id);
  }, [owners, userEmailLower]);

  // View Tabs & Filters (mirroring HubSpot Tasks screen)
  const [localViewTab, setLocalViewTab] = useState('all'); // 'all' | 'due_today' | 'overdue' | 'upcoming' | 'completed'
  const viewTab = externalViewTab !== undefined ? externalViewTab : localViewTab;
  const setViewTab = setExternalViewTab || setLocalViewTab;
  const [localSearch, setLocalSearch] = useState('');
  const [ownerFilters, setOwnerFilters] = useState([]);
  const [typeFilters, setTypeFilters] = useState([]);
  const [statusFilters, setStatusFilters] = useState([]);
  const [dueFilter, setDueFilter] = useState('ALL');
  const [dueCustomStart, setDueCustomStart] = useState('');
  const [dueCustomEnd, setDueCustomEnd] = useState('');
  const [queueFilters, setQueueFilters] = useState([]);
  const [sortBy, setSortBy] = useState('due_desc');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // HubSpot "All filters" Drawer & Association / Property Filters
  const [isFiltersDrawerOpen, setIsFiltersDrawerOpen] = useState(false);
  const [isQuickSectionOpen, setIsQuickSectionOpen] = useState(true);
  const [visibleAssocKeys, setVisibleAssocKeys] = useState([]);
  const [showAddAssocMenu, setShowAddAssocMenu] = useState(false);
  const [contactAssocMode, setContactAssocMode] = useState('ALL');
  const [contactFilterIds, setContactFilterIds] = useState([]);
  const [companyAssocMode, setCompanyAssocMode] = useState('ALL');
  const [companyFilterIds, setCompanyFilterIds] = useState([]);
  const [dealAssocMode, setDealAssocMode] = useState('ALL');
  const [dealFilterIds, setDealFilterIds] = useState([]);

  const [visiblePropKeys, setVisiblePropKeys] = useState([]);
  const [showAddPropMenu, setShowAddPropMenu] = useState(false);
  const [priorityFilters, setPriorityFilters] = useState([]);
  const [reminderFilter, setReminderFilter] = useState('ALL');
  const [repeatFilter, setRepeatFilter] = useState('ALL');
  const [creatorFilters, setCreatorFilters] = useState([]);
  const [handlerFilters, setHandlerFilters] = useState([]);

  // Focus Mode, Templates, Preview Popover, Bulk Menus, Saved Views
  const [isFocusOpen, setIsFocusOpen] = useState(false);
  const [focusQueueTasks, setFocusQueueTasks] = useState([]);
  const [focusIndex, setFocusIndex] = useState(0);
  const [recordPreview, setRecordPreview] = useState(null); // { type: 'deal' | 'contact', data, task }
  const [copiedPreviewKey, setCopiedPreviewKey] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [newTemplateName, setNewTemplateName] = useState('');
  const [showSaveTemplateInput, setShowSaveTemplateInput] = useState(false);
  const [bulkPanel, setBulkPanel] = useState(''); // '' | 'snooze' | 'owner' | 'queue' | 'delete'
  const [snoozeMenu, setSnoozeMenu] = useState(null); // { task, left, top, bottom }
  const snoozeMenuRef = useRef(null);

  useEffect(() => {
    if (!snoozeMenu) return;
    const onOutside = (e) => {
      if (snoozeMenuRef.current && !snoozeMenuRef.current.contains(e.target)) {
        setSnoozeMenu(null);
      }
    };
    const onClose = () => setSnoozeMenu(null);
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('scroll', onClose, true);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('scroll', onClose, true);
      window.removeEventListener('resize', onClose);
    };
  }, [snoozeMenu]);

  const savedViewsKey = `lfb_task_views_${myUserId || 'guest'}`;
  const [savedViews, setSavedViews] = useState(() => {
    try {
      const raw = localStorage.getItem(savedViewsKey);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [showSaveViewBox, setShowSaveViewBox] = useState(false);
  const [newViewName, setNewViewName] = useState('');

  // Selection & Modals
  const [selectedIds, setSelectedIds] = useState([]);
  const [localSelectedTask, setLocalSelectedTask] = useState(null);
  const selectedTask = externalSelectedTask !== undefined ? externalSelectedTask : localSelectedTask;
  const setSelectedTask = setExternalSelectedTask || setLocalSelectedTask;
  const [togglingTaskIds, setTogglingTaskIds] = useState(() => new Set());
  const [actionFeedback, setActionFeedback] = useState(null); // { id, kind: 'success' | 'error' | 'info', title, subtitle, task, prevStatus, undoStatus }
  const actionTimerRef = useRef(null);

  const showActionFeedback = useCallback((payload) => {
    if (actionTimerRef.current) clearTimeout(actionTimerRef.current);
    const id = Date.now();
    setActionFeedback({ id, ...payload });
    actionTimerRef.current = setTimeout(() => {
      setActionFeedback(prev => (prev && prev.id === id ? null : prev));
    }, payload?.kind === 'error' ? 9000 : 7000);
  }, []);

  useEffect(() => {
    return () => {
      if (actionTimerRef.current) clearTimeout(actionTimerRef.current);
    };
  }, []);
  const [isTaskDrawerOpen, setIsTaskDrawerOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [deletingTask, setDeletingTask] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isBulkActing, setIsBulkActing] = useState(false);
  const [formError, setFormError] = useState('');
  const [formSuccess, setFormSuccess] = useState('');

  const [isAssociateExpanded, setIsAssociateExpanded] = useState(false);

  const tzLabel = useMemo(() => getLocalTzLabel(), []);
  const duePresetOptions = useMemo(() => buildDuePresetOptions(), []);

  const buildEmptyTaskForm = useCallback(() => ({
    subject: '',
    body: '',
    status: 'NOT_STARTED',
    taskType: 'TODO',
    priority: 'NONE',
    duePreset: 'IN_3_BD',
    dueDateOnly: computeDueDateStrForPreset('IN_3_BD'),
    dueTime: '08:00',
    repeatEnabled: false,
    repeatCount: 1,
    repeatUnit: 'WEEKS',
    reminderType: 'NONE',
    reminderCustomAt: '',
    hubspot_owner_id: defaultOwnerId || '__NONE__',
    queueIds: [],
    contactIds: [],
    companyIds: [],
    dealIds: []
  }), [defaultOwnerId]);

  const [taskForm, setTaskForm] = useState(buildEmptyTaskForm);

  const timeSlotOptions = useMemo(
    () => buildTimeSlotOptions(tzLabel, taskForm.dueTime),
    [tzLabel, taskForm.dueTime]
  );

  // Preload extra association contacts when Create/Edit or Filters drawer opens
  useEffect(() => {
    if (!isTaskDrawerOpen && !isFiltersDrawerOpen) return;
    let active = true;
    fetch('/api/contacts?scope=association&limit=100', { headers: getAuthHeaders() })
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (active && Array.isArray(d?.contacts)) {
          setRemoteSearchedContacts(d.contacts);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [isTaskDrawerOpen, isFiltersDrawerOpen, getAuthHeaders]);

  // Derived option lists for SearchableDropdowns
  const ownerDropdownOptions = useMemo(() => {
    const map = new Map();
    for (const o of owners) {
      map.set(String(o.id), { value: String(o.id), label: o.name || o.email || `Owner #${o.id}`, sublabel: o.email || '' });
    }
    for (const t of tasks) {
      const oid = String(t.hubspot_owner_id || '');
      if (oid && !map.has(oid)) {
        map.set(oid, { value: oid, label: `Owner #${oid}` });
      }
    }
    return [...map.values()];
  }, [owners, tasks]);

  const queueOptions = useMemo(() => {
    const map = new Map();
    for (const q of queues) {
      map.set(String(q.value), { value: String(q.value), label: q.label || `Queue #${q.value}` });
    }
    for (const t of tasks) {
      (t.queueIds || []).forEach((qid, idx) => {
        if (qid && !map.has(String(qid))) {
          map.set(String(qid), { value: String(qid), label: t.queueNames?.[idx] || `Queue #${qid}` });
        }
      });
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [queues, tasks]);

  const contactAssociationOptions = useMemo(() => {
    const map = new Map();
    for (const c of [...remoteSearchedContacts, ...contacts]) {
      if (!c?.id) continue;
      map.set(String(c.id), {
        value: String(c.id),
        label: c.name || c.email || `Contact #${c.id}`,
        sublabel: c.email || ''
      });
    }
    for (const t of tasks) {
      for (const c of t.associatedContacts || []) {
        if (c?.id && !map.has(String(c.id))) {
          map.set(String(c.id), { value: String(c.id), label: c.name, sublabel: c.email || '' });
        }
      }
    }
    return [...map.values()];
  }, [contacts, remoteSearchedContacts, tasks]);

  const companyAssociationOptions = useMemo(() => {
    const map = new Map();
    for (const co of companies) {
      if (!co?.id) continue;
      map.set(String(co.id), {
        value: String(co.id),
        label: co.name || co.domain || `Company #${co.id}`,
        sublabel: co.domain && co.domain !== '—' ? co.domain : ''
      });
    }
    for (const t of tasks) {
      for (const co of t.associatedCompanies || []) {
        if (co?.id && !map.has(String(co.id))) {
          map.set(String(co.id), { value: String(co.id), label: co.name, sublabel: co.domain || '' });
        }
      }
    }
    return [...map.values()];
  }, [companies, tasks]);

  const dealAssociationOptions = useMemo(() => {
    const map = new Map();
    for (const d of deals) {
      if (!d?.id) continue;
      const pipe = pipelines.find(p => String(p.id) === String(d.pipeline));
      const stage = pipe?.stages?.find(s => String(s.id) === String(d.dealstage));
      map.set(String(d.id), {
        value: String(d.id),
        label: d.dealname || `Deal #${d.id}`,
        sublabel: stage ? `${pipe?.label || ''} • ${stage.label}` : ''
      });
    }
    for (const t of tasks) {
      for (const d of t.associatedDeals || []) {
        if (d?.id && !map.has(String(d.id))) {
          map.set(String(d.id), { value: String(d.id), label: d.dealname });
        }
      }
    }
    return [...map.values()];
  }, [deals, pipelines, tasks]);

  const ownerFilterOptions = useMemo(() => {
    const meOpt = defaultOwnerId
      ? ownerDropdownOptions.find(o => String(o.value) === String(defaultOwnerId))
      : null;
    const base = [
      ...(meOpt ? [{ value: meOpt.value, label: `${meOpt.label} (Me)`, sublabel: meOpt.sublabel }] : []),
      { value: '__UNASSIGNED__', label: 'Unassigned' }
    ];
    for (const o of ownerDropdownOptions) {
      if (meOpt && String(o.value) === String(meOpt.value)) continue;
      base.push(o);
    }
    return base;
  }, [ownerDropdownOptions, defaultOwnerId]);

  const queueFilterOptions = useMemo(
    () => [{ value: '__NONE__', label: 'None (No queue)' }, ...queueOptions],
    [queueOptions]
  );

  const creatorFilterOptions = useMemo(() => {
    const set = new Set();
    for (const t of tasks) {
      if (t.created_by) set.add(String(t.created_by).trim());
    }
    return [...set].sort().map(name => ({ value: name, label: name }));
  }, [tasks]);

  const handlerFilterOptions = useMemo(
    () => teamDirectory.map(u => ({
      value: String(u.id),
      label: u.id === myUserId ? `${u.name} (You)` : u.name,
      sublabel: u.email || ''
    })),
    [teamDirectory, myUserId]
  );

  const getHandlerNames = useCallback((handlerIds = []) => {
    if (!Array.isArray(handlerIds) || handlerIds.length === 0) return [];
    return handlerIds.map(hid => teamDirectory.find(u => Number(u.id) === Number(hid))?.name || `User #${hid}`);
  }, [teamDirectory]);

  const effectiveTemplates = useMemo(() => {
    if (Array.isArray(templates) && templates.length > 0) return templates;
    return [
      {
        id: 'upwork-fu-1',
        name: 'Upwork Follow-up 1 (Script 1)',
        subject: 'Upwork follow-up 1: send script 1 on Upwork',
        body: '<p>No client reply for 1 day. Send <strong>Script 1</strong> on the Upwork thread to re-engage the client.</p>',
        taskType: 'TODO',
        priority: 'MEDIUM',
        duePreset: 'TOMORROW',
        dueTime: '08:00',
        reminderType: '30M',
        queueNameMatch: 'Upwork follow-ups'
      },
      {
        id: 'upwork-fu-2',
        name: 'Upwork Follow-up 2 (Script 2)',
        subject: 'Upwork follow-up 2: send script 2 on Upwork',
        body: '<p>No reply 2 days after Follow-up 1. Send <strong>Script 2</strong> with relevant portfolio examples on the Upwork thread.</p>',
        taskType: 'TODO',
        priority: 'MEDIUM',
        duePreset: 'IN_2_BD',
        dueTime: '08:00',
        reminderType: '30M',
        queueNameMatch: 'Upwork follow-ups'
      },
      {
        id: 'upwork-fu-3',
        name: 'Upwork Follow-up 3 (Final Check-in)',
        subject: 'Upwork follow-up 3: send final check-in on Upwork',
        body: '<p>No reply 2 days after Follow-up 2. Send a polite <strong>Final Check-in</strong> on the Upwork thread.</p>',
        taskType: 'TODO',
        priority: 'LOW',
        duePreset: 'IN_2_BD',
        dueTime: '08:00',
        reminderType: '30M',
        queueNameMatch: 'Upwork follow-ups'
      },
      {
        id: 'strategy-call',
        name: 'Strategy / Discovery Call',
        subject: 'Set up strategy / discovery call with client',
        body: '<p>Confirm scope, timeline, and budget range. Share calendar booking link if needed.</p>',
        taskType: 'CALL',
        priority: 'HIGH',
        duePreset: 'IN_3_BD',
        dueTime: '09:00',
        reminderType: '1H',
        queueNameMatch: ''
      }
    ];
  }, [templates]);

  const getOwnerLabel = useCallback((ownerId) => {
    if (!ownerId || ownerId === '__NONE__') return 'Unassigned';
    const key = String(ownerId).trim();
    const match = ownerDropdownOptions.find(o => String(o.value) === key);
    if (match && !String(match.label || '').startsWith('Owner #')) return match.label;
    const archMatch = archivedOwners.find(o => String(o.id) === key || (o.userId && String(o.userId) === key));
    if (archMatch) return archMatch.name || archMatch.email || `Owner #${ownerId}`;
    return match ? match.label : `Owner #${ownerId}`;
  }, [ownerDropdownOptions, archivedOwners]);

  const getStatusMeta = (statusCode) => {
    const code = String(statusCode || 'NOT_STARTED').toUpperCase();
    const dyn = taskStatuses.find(s => String(s.value).toUpperCase() === code);
    const label = dyn?.label || code.replace(/_/g, ' ');
    switch (code) {
      case 'COMPLETED':
        return { label, badge: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
      case 'IN_PROGRESS':
        return { label, badge: 'bg-blue-50 text-blue-700 border-blue-200' };
      case 'WAITING':
        return { label, badge: 'bg-amber-50 text-amber-700 border-amber-200' };
      case 'DEFERRED':
        return { label, badge: 'bg-slate-100 text-slate-600 border-slate-300' };
      default:
        return { label, badge: 'bg-slate-100 text-slate-700 border-slate-200' };
    }
  };

  const getTypeLabel = (typeCode) => {
    const code = String(typeCode || 'TODO').toUpperCase();
    const dyn = taskTypes.find(t => String(t.value).toUpperCase() === code);
    if (dyn) return dyn.label;
    if (code === 'TODO') return 'To Do';
    if (code === 'CALL') return 'Call';
    if (code === 'EMAIL') return 'Email';
    return code.replace(/_/g, ' ');
  };

  const getPriorityBadge = (prio) => {
    const code = String(prio || 'NONE').toUpperCase();
    if (code === 'HIGH') return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">High</span>;
    if (code === 'MEDIUM') return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200">Medium</span>;
    if (code === 'LOW') return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-50 text-sky-700 border border-sky-200">Low</span>;
    return <span className="text-slate-400 text-xs">None</span>;
  };

  // Date-range filtered base list
  const rangeFilteredTasks = useMemo(() => {
    if (!dateRange || dateRange === 'all') return tasks;
    return filterByDateRange(tasks, 'dueDate', dateRange, customStart, customEnd);
  }, [tasks, dateRange, customStart, customEnd]);

  // Tab counts (excluding date/tab-specific filters so numbers stay meaningful)
  const tabCounts = useMemo(() => {
    const { nowMs, startToday, endToday } = getDayBounds();
    const counts = { all: rangeFilteredTasks.length, due_today: 0, overdue: 0, upcoming: 0, completed: 0 };
    for (const t of rangeFilteredTasks) {
      const isDone = t.status === 'COMPLETED';
      if (isDone) {
        counts.completed++;
        continue;
      }
      if (!t.dueDate) continue;
      const ms = new Date(t.dueDate).getTime();
      if (isNaN(ms)) continue;
      if (ms >= startToday && ms <= endToday) counts.due_today++;
      if (ms < nowMs) counts.overdue++;
      if (ms > endToday) counts.upcoming++;
    }
    return counts;
  }, [rangeFilteredTasks]);

  const combinedSearch = (localSearch || globalSearchQuery || '').trim().toLowerCase();

  const filteredTasks = useMemo(() => {
    const { nowMs, startToday, endToday, startTomorrow, endTomorrow, endWeek, endNextWeek } = getDayBounds();

    const customStartMs = dueCustomStart ? new Date(`${dueCustomStart}T00:00:00`).getTime() : NaN;
    const customEndMs = dueCustomEnd ? new Date(`${dueCustomEnd}T23:59:59.999`).getTime() : NaN;

    const list = rangeFilteredTasks.filter((t) => {
      const isDone = t.status === 'COMPLETED';
      const dueMs = t.dueDate ? new Date(t.dueDate).getTime() : NaN;

      if (viewTab === 'due_today' && (isDone || isNaN(dueMs) || dueMs < startToday || dueMs > endToday)) return false;
      if (viewTab === 'overdue' && (isDone || isNaN(dueMs) || dueMs >= nowMs)) return false;
      if (viewTab === 'upcoming' && (isDone || isNaN(dueMs) || dueMs <= endToday)) return false;
      if (viewTab === 'completed' && !isDone) return false;
      if (viewTab === 'mine') {
        const isMyOwner = defaultOwnerId && String(t.hubspot_owner_id) === String(defaultOwnerId);
        const isMyHandler = myUserId && Array.isArray(t.dealHandlerUserIds) && t.dealHandlerUserIds.includes(myUserId);
        if (!isMyOwner && !isMyHandler) return false;
      }

      if (handlerFilters.length > 0) {
        const hIds = Array.isArray(t.dealHandlerUserIds) ? t.dealHandlerUserIds.map(String) : [];
        if (!handlerFilters.some(hf => hIds.includes(String(hf)))) return false;
      }

      if (ownerFilters.length > 0) {
        const oid = String(t.hubspot_owner_id || '');
        const matchOwner = ownerFilters.some(f => (f === '__UNASSIGNED__' ? !oid : oid === f));
        if (!matchOwner) return false;
      }

      if (typeFilters.length > 0 && !typeFilters.includes(t.taskType)) return false;
      if (statusFilters.length > 0 && !statusFilters.includes(t.status)) return false;

      if (dueFilter === 'OVERDUE' && (isDone || isNaN(dueMs) || dueMs >= nowMs)) return false;
      if (dueFilter === 'TODAY' && (isNaN(dueMs) || dueMs < startToday || dueMs > endToday)) return false;
      if (dueFilter === 'TOMORROW' && (isNaN(dueMs) || dueMs < startTomorrow || dueMs > endTomorrow)) return false;
      if (dueFilter === 'THIS_WEEK' && (isNaN(dueMs) || dueMs < startToday || dueMs > endWeek)) return false;
      if (dueFilter === 'NEXT_WEEK' && (isNaN(dueMs) || dueMs <= endWeek || dueMs > endNextWeek)) return false;
      if (dueFilter === 'UPCOMING' && (isNaN(dueMs) || dueMs <= endToday)) return false;
      if (dueFilter === 'NO_DATE' && !isNaN(dueMs)) return false;
      if (dueFilter === 'CUSTOM') {
        if (!isNaN(customStartMs) && (isNaN(dueMs) || dueMs < customStartMs)) return false;
        if (!isNaN(customEndMs) && (isNaN(dueMs) || dueMs > customEndMs)) return false;
      }

      if (queueFilters.length > 0) {
        const tQueues = (t.queueIds || []).map(String);
        const matchQueue = queueFilters.some(qf => (qf === '__NONE__' ? tQueues.length === 0 : tQueues.includes(qf)));
        if (!matchQueue) return false;
      }

      // Association Filters
      if (contactAssocMode !== 'ALL') {
        const ids = (t.associatedContactIds || []).map(String);
        if (contactAssocMode === 'HAS_ANY' && ids.length === 0) return false;
        if (contactAssocMode === 'NONE' && ids.length > 0) return false;
        if (contactAssocMode === 'SPECIFIC' && contactFilterIds.length > 0 && !contactFilterIds.some(id => ids.includes(String(id)))) return false;
      }
      if (companyAssocMode !== 'ALL') {
        const ids = (t.associatedCompanyIds || []).map(String);
        if (companyAssocMode === 'HAS_ANY' && ids.length === 0) return false;
        if (companyAssocMode === 'NONE' && ids.length > 0) return false;
        if (companyAssocMode === 'SPECIFIC' && companyFilterIds.length > 0 && !companyFilterIds.some(id => ids.includes(String(id)))) return false;
      }
      if (dealAssocMode !== 'ALL') {
        const ids = (t.associatedDealIds || []).map(String);
        if (dealAssocMode === 'HAS_ANY' && ids.length === 0) return false;
        if (dealAssocMode === 'NONE' && ids.length > 0) return false;
        if (dealAssocMode === 'SPECIFIC' && dealFilterIds.length > 0 && !dealFilterIds.some(id => ids.includes(String(id)))) return false;
      }

      // Property Filters
      if (priorityFilters.length > 0 && !priorityFilters.includes(t.priority || 'NONE')) return false;
      if (reminderFilter !== 'ALL') {
        const rType = t.reminderType || 'NONE';
        if (reminderFilter === 'HAS_REMINDER' && rType === 'NONE') return false;
        if (reminderFilter !== 'HAS_REMINDER' && rType !== reminderFilter) return false;
      }
      if (repeatFilter === 'REPEATING' && !t.repeatEnabled) return false;
      if (repeatFilter === 'NON_REPEATING' && t.repeatEnabled) return false;
      if (creatorFilters.length > 0 && !creatorFilters.includes(String(t.created_by || ''))) return false;

      if (combinedSearch) {
        const hay = [
          t.subject,
          t.body,
          getOwnerLabel(t.hubspot_owner_id),
          ...(t.queueNames || []),
          ...(t.associatedContacts || []).map(c => `${c.name} ${c.email}`),
          ...(t.associatedCompanies || []).map(co => `${co.name} ${co.domain}`),
          ...(t.associatedDeals || []).map(d => d.dealname)
        ].join(' ').toLowerCase();
        if (!hay.includes(combinedSearch)) return false;
      }

      return true;
    });

    const priorityRank = { HIGH: 3, MEDIUM: 2, LOW: 1, NONE: 0 };
    return [...list].sort((a, b) => {
      if (sortBy === 'due_asc') return new Date(a.dueDate || '9999-12-31') - new Date(b.dueDate || '9999-12-31');
      if (sortBy === 'due_desc') return new Date(b.dueDate || 0) - new Date(a.dueDate || 0);
      if (sortBy === 'newest') return new Date(b.createdate || 0) - new Date(a.createdate || 0);
      if (sortBy === 'priority') return (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0);
      if (sortBy === 'subject_asc') return (a.subject || '').localeCompare(b.subject || '');
      return 0;
    });
  }, [
    rangeFilteredTasks, viewTab, ownerFilters, handlerFilters, typeFilters, statusFilters, dueFilter, dueCustomStart, dueCustomEnd,
    queueFilters, contactAssocMode, contactFilterIds, companyAssocMode, companyFilterIds, dealAssocMode, dealFilterIds,
    priorityFilters, reminderFilter, repeatFilter, creatorFilters, combinedSearch, sortBy, getOwnerLabel, defaultOwnerId, myUserId
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredTasks.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedTasks = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredTasks.slice(start, start + pageSize);
  }, [filteredTasks, safePage, pageSize]);

  const quickFilterCount =
    (ownerFilters.length > 0 ? 1 : 0) +
    (typeFilters.length > 0 ? 1 : 0) +
    (statusFilters.length > 0 ? 1 : 0) +
    (dueFilter !== 'ALL' ? 1 : 0) +
    (queueFilters.length > 0 ? 1 : 0);

  const advancedFilterCount =
    (contactAssocMode !== 'ALL' ? 1 : 0) +
    (companyAssocMode !== 'ALL' ? 1 : 0) +
    (dealAssocMode !== 'ALL' ? 1 : 0) +
    (priorityFilters.length > 0 ? 1 : 0) +
    (reminderFilter !== 'ALL' ? 1 : 0) +
    (repeatFilter !== 'ALL' ? 1 : 0) +
    (creatorFilters.length > 0 ? 1 : 0) +
    (handlerFilters.length > 0 ? 1 : 0);

  const totalFilterCount = quickFilterCount + advancedFilterCount;

  const isFiltered =
    localSearch.trim() !== '' ||
    totalFilterCount > 0 ||
    viewTab !== 'all';

  const handleClearFilters = () => {
    setViewTab('all');
    setLocalSearch('');
    setOwnerFilters([]);
    setHandlerFilters([]);
    setTypeFilters([]);
    setStatusFilters([]);
    setDueFilter('ALL');
    setDueCustomStart('');
    setDueCustomEnd('');
    setQueueFilters([]);
    setContactAssocMode('ALL');
    setContactFilterIds([]);
    setCompanyAssocMode('ALL');
    setCompanyFilterIds([]);
    setDealAssocMode('ALL');
    setDealFilterIds([]);
    setPriorityFilters([]);
    setReminderFilter('ALL');
    setRepeatFilter('ALL');
    setCreatorFilters([]);
    setVisibleAssocKeys([]);
    setVisiblePropKeys([]);
    setCurrentPage(1);
  };

  // Handlers
  const openCreateDrawer = () => {
    setEditingTask(null);
    setSelectedTemplateId('');
    setShowSaveTemplateInput(false);
    setNewTemplateName('');
    setTaskForm(buildEmptyTaskForm());
    setIsAssociateExpanded(false);
    setFormError('');
    setFormSuccess('');
    setIsTaskDrawerOpen(true);
  };

  const openFollowUpFromTask = (sourceTask) => {
    if (!sourceTask || !canCreate) return;
    setActionFeedback(null);
    setEditingTask(null);
    setSelectedTemplateId('');
    setShowSaveTemplateInput(false);
    setNewTemplateName('');
    const contactIds = Array.isArray(sourceTask.associatedContactIds) ? sourceTask.associatedContactIds : [];
    const companyIds = Array.isArray(sourceTask.associatedCompanyIds) ? sourceTask.associatedCompanyIds : [];
    const dealIds = Array.isArray(sourceTask.associatedDealIds) ? sourceTask.associatedDealIds : [];
    const assocCount = contactIds.length + companyIds.length + dealIds.length;
    setTaskForm({
      ...buildEmptyTaskForm(),
      subject: sourceTask.subject ? `Follow up: ${sourceTask.subject}` : '',
      taskType: sourceTask.taskType || 'TODO',
      priority: sourceTask.priority || 'NONE',
      duePreset: 'IN_2_BD',
      dueDateOnly: computeDueDateStrForPreset('IN_2_BD'),
      dueTime: '08:00',
      hubspot_owner_id: sourceTask.hubspot_owner_id || defaultOwnerId || '__NONE__',
      queueIds: Array.isArray(sourceTask.queueIds) ? sourceTask.queueIds : [],
      contactIds,
      companyIds,
      dealIds
    });
    setIsAssociateExpanded(assocCount > 0);
    setFormError('');
    setFormSuccess('');
    setIsTaskDrawerOpen(true);
  };

  useEffect(() => {
    if (!draftTaskPrefill || !canCreate) return undefined;
    const timer = setTimeout(() => {
      setActionFeedback(null);
      setEditingTask(null);
      setSelectedTemplateId('');
      setShowSaveTemplateInput(false);
      setNewTemplateName('');
      const contactIds = Array.isArray(draftTaskPrefill.contactIds) ? draftTaskPrefill.contactIds : [];
      const companyIds = Array.isArray(draftTaskPrefill.companyIds) ? draftTaskPrefill.companyIds : [];
      const dealIds = Array.isArray(draftTaskPrefill.dealIds) ? draftTaskPrefill.dealIds : [];
      const assocCount = contactIds.length + companyIds.length + dealIds.length;
      setTaskForm({
        ...buildEmptyTaskForm(),
        subject: draftTaskPrefill.subject || '',
        taskType: draftTaskPrefill.taskType || 'TODO',
        priority: draftTaskPrefill.priority || 'MEDIUM',
        duePreset: 'IN_2_BD',
        dueDateOnly: computeDueDateStrForPreset('IN_2_BD'),
        dueTime: '08:00',
        hubspot_owner_id: draftTaskPrefill.hubspot_owner_id || defaultOwnerId || '__NONE__',
        contactIds,
        companyIds,
        dealIds
      });
      setIsAssociateExpanded(assocCount > 0);
      setFormError('');
      setFormSuccess('');
      setIsTaskDrawerOpen(true);
      if (onDraftConsumed) onDraftConsumed();
    }, 0);
    return () => clearTimeout(timer);
  }, [draftTaskPrefill, canCreate, defaultOwnerId, buildEmptyTaskForm, onDraftConsumed]);

  const applyTemplateToForm = (tplId) => {
    setSelectedTemplateId(tplId);
    const tpl = effectiveTemplates.find(item => String(item.id) === String(tplId));
    if (!tpl) return;
    const duePreset = tpl.duePreset || 'IN_3_BD';
    const matchedQueue = tpl.queueNameMatch
      ? queueOptions.find(q => (q.label || '').toLowerCase().includes(tpl.queueNameMatch.toLowerCase()))
      : null;

    setTaskForm(prev => ({
      ...prev,
      subject: tpl.subject || tpl.name || prev.subject,
      body: tpl.body || '',
      taskType: tpl.taskType || 'TODO',
      priority: tpl.priority || 'NONE',
      duePreset,
      dueDateOnly: computeDueDateStrForPreset(duePreset, prev.dueDateOnly),
      dueTime: tpl.dueTime || '08:00',
      reminderType: tpl.reminderType || 'NONE',
      queueIds: matchedQueue ? [String(matchedQueue.value)] : prev.queueIds
    }));
  };

  const handleSaveCurrentAsTemplate = async () => {
    if (!newTemplateName.trim() || !taskForm.subject.trim()) return;
    const matchedQueueObj = taskForm.queueIds?.[0]
      ? queueOptions.find(q => String(q.value) === String(taskForm.queueIds[0]))
      : null;
    const nextList = [
      ...effectiveTemplates,
      {
        id: `tpl-${Date.now()}`,
        name: newTemplateName.trim(),
        subject: taskForm.subject.trim(),
        body: taskForm.body || '',
        taskType: taskForm.taskType || 'TODO',
        priority: taskForm.priority || 'NONE',
        duePreset: taskForm.duePreset || 'IN_3_BD',
        dueTime: taskForm.dueTime || '08:00',
        reminderType: taskForm.reminderType || 'NONE',
        queueNameMatch: matchedQueueObj?.label || ''
      }
    ];
    try {
      const res = await fetch('/api/tasks', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: 'saveTemplates', templates: nextList })
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(d.templates)) {
        if (onTemplatesSaved) onTemplatesSaved(d.templates);
        setShowSaveTemplateInput(false);
        setNewTemplateName('');
      }
    } catch {
      // Ignore template save error cleanly
    }
  };

  const handleQuickSnooze = async (taskObj, preset) => {
    if (!canEdit || !taskObj) return;
    let nextDueIso;
    if (preset === 'IN_1_HOUR') {
      nextDueIso = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    } else if (preset === 'IN_3_HOURS') {
      nextDueIso = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();
    } else {
      const nextDateStr = computeDueDateStrForPreset(preset);
      nextDueIso = combineDateAndTimeToIso(nextDateStr, '08:00');
    }
    setSnoozeMenu(null);
    try {
      const res = await fetch('/api/tasks', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id: taskObj.id, dueDate: nextDueIso })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Failed to reschedule task.');
      }
      if (data.formattedTask && typeof setTasks === 'function') {
        setTasks(prev => prev.map(item => (item.id === taskObj.id ? data.formattedTask : item)));
        setFocusQueueTasks(prev => prev.map(item => (item.id === taskObj.id ? data.formattedTask : item)));
        if (selectedTask?.id === taskObj.id) setSelectedTask(data.formattedTask);
      }
      showActionFeedback({
        kind: 'info',
        title: `Rescheduled: ${taskObj.subject}`,
        subtitle: `Due updated to ${formatDateTime(nextDueIso)} in HubSpot`
      });
    } catch (err) {
      showActionFeedback({
        kind: 'error',
        title: 'Could not reschedule task',
        subtitle: err.message || 'HubSpot rejected the due date update.'
      });
    }
  };

  const handleSaveFocusNotes = async (taskObj, html) => {
    if (!canEdit || !taskObj) return;
    const res = await fetch('/api/tasks', {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ id: taskObj.id, body: html })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.formattedTask && typeof setTasks === 'function') {
      setTasks(prev => prev.map(item => (item.id === taskObj.id ? data.formattedTask : item)));
      setFocusQueueTasks(prev => prev.map(item => (item.id === taskObj.id ? data.formattedTask : item)));
      if (selectedTask?.id === taskObj.id) setSelectedTask(data.formattedTask);
    }
  };

  const handleSaveView = () => {
    const cleanName = newViewName.trim();
    if (!cleanName) return;
    const viewSnapshot = {
      id: `view-${Date.now()}`,
      name: cleanName,
      viewTab,
      ownerFilters,
      handlerFilters,
      typeFilters,
      statusFilters,
      dueFilter,
      dueCustomStart,
      dueCustomEnd,
      queueFilters,
      priorityFilters,
      reminderFilter,
      repeatFilter,
      sortBy
    };
    const next = [...savedViews, viewSnapshot];
    setSavedViews(next);
    try { localStorage.setItem(savedViewsKey, JSON.stringify(next)); } catch { /* ignore */ }
    setNewViewName('');
    setShowSaveViewBox(false);
  };

  const applySavedView = (v) => {
    setViewTab(v.viewTab || 'all');
    setOwnerFilters(v.ownerFilters || []);
    setHandlerFilters(v.handlerFilters || []);
    setTypeFilters(v.typeFilters || []);
    setStatusFilters(v.statusFilters || []);
    setDueFilter(v.dueFilter || 'ALL');
    setDueCustomStart(v.dueCustomStart || '');
    setDueCustomEnd(v.dueCustomEnd || '');
    setQueueFilters(v.queueFilters || []);
    setPriorityFilters(v.priorityFilters || []);
    setReminderFilter(v.reminderFilter || 'ALL');
    setRepeatFilter(v.repeatFilter || 'ALL');
    if (v.sortBy) setSortBy(v.sortBy);
    setCurrentPage(1);
  };

  const deleteSavedView = (id) => {
    const next = savedViews.filter(v => v.id !== id);
    setSavedViews(next);
    try { localStorage.setItem(savedViewsKey, JSON.stringify(next)); } catch { /* ignore */ }
  };

  const openStartFocusQueue = () => {
    const candidates = viewTab === 'completed'
      ? filteredTasks
      : filteredTasks.filter(t => t.status !== 'COMPLETED');
    const queue = candidates.length > 0 ? candidates : filteredTasks;
    if (queue.length === 0) return;
    setFocusQueueTasks(queue);
    setFocusIndex(0);
    setIsFocusOpen(true);
  };

  const openEditDrawer = (t) => {
    setEditingTask(t);
    let duePreset = 'CUSTOM';
    let dueDateOnly = '';
    let dueTime = '08:00';
    if (t.dueDate) {
      const parsedDue = new Date(t.dueDate);
      if (!isNaN(parsedDue.getTime())) {
        dueDateOnly = toLocalDateStr(parsedDue);
        dueTime = `${pad2(parsedDue.getHours())}:${pad2(parsedDue.getMinutes())}`;
        const matchedPreset = ['TODAY', 'TOMORROW', 'IN_2_BD', 'IN_3_BD', 'IN_1_WEEK', 'IN_2_WEEKS', 'IN_1_MONTH']
          .find(p => computeDueDateStrForPreset(p) === dueDateOnly);
        duePreset = matchedPreset || 'CUSTOM';
      }
    }
    const assocCount = (t.associatedContactIds?.length || 0) + (t.associatedCompanyIds?.length || 0) + (t.associatedDealIds?.length || 0);
    setIsAssociateExpanded(assocCount > 0);
    setTaskForm({
      subject: t.subject || '',
      body: t.rawBody || t.body || '',
      status: t.status || 'NOT_STARTED',
      taskType: t.taskType || 'TODO',
      priority: t.priority || 'NONE',
      duePreset,
      dueDateOnly,
      dueTime,
      repeatEnabled: Boolean(t.repeatEnabled),
      repeatCount: t.repeatCount || 1,
      repeatUnit: t.repeatUnit || 'WEEKS',
      reminderType: t.reminderType || 'NONE',
      reminderCustomAt: t.reminderType === 'CUSTOM' ? toDateTimeLocalInput(t.reminderAt) : '',
      hubspot_owner_id: t.hubspot_owner_id || '__NONE__',
      queueIds: t.queueIds || [],
      contactIds: t.associatedContactIds || [],
      companyIds: t.associatedCompanyIds || [],
      dealIds: t.associatedDealIds || []
    });
    setFormError('');
    setFormSuccess('');
    setIsTaskDrawerOpen(true);
  };

  const handleToggleComplete = async (t, overrideStatus = null) => {
    if (!canEdit || !t || togglingTaskIds.has(t.id)) return;
    const nextStatus = overrideStatus || (t.status === 'COMPLETED' ? 'NOT_STARTED' : 'COMPLETED');
    setTogglingTaskIds(prev => new Set(prev).add(t.id));

    // Optimistic update
    const prevStatus = t.status;
    if (typeof setTasks === 'function') {
      setTasks(prev => prev.map(item => (item.id === t.id ? { ...item, status: nextStatus } : item)));
    }
    setFocusQueueTasks(prev => prev.map(item => (item.id === t.id ? { ...item, status: nextStatus } : item)));
    if (selectedTask?.id === t.id) {
      setSelectedTask(prev => (prev ? { ...prev, status: nextStatus } : prev));
    }

    try {
      const res = await fetch('/api/tasks', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id: t.id, status: nextStatus })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || data.error || 'Failed to update task stage');
      const savedTask = data.formattedTask || { ...t, status: nextStatus };
      if (data.formattedTask && typeof setTasks === 'function') {
        setTasks(prev => {
          const updated = prev.map(item => (item.id === t.id ? data.formattedTask : item));
          if (data.nextRecurringTask && !updated.some(item => item.id === data.nextRecurringTask.id)) {
            return [data.nextRecurringTask, ...updated];
          }
          return updated;
        });
        setFocusQueueTasks(prev => prev.map(item => (item.id === t.id ? data.formattedTask : item)));
        if (selectedTask?.id === t.id) setSelectedTask(data.formattedTask);
      }

      const dealName = savedTask.associatedDeals?.[0]?.dealname || savedTask.associatedContacts?.[0]?.name || '';
      if (nextStatus === 'COMPLETED') {
        showActionFeedback({
          kind: 'success',
          title: data.nextRecurringTask
            ? `Completed & next follow-up scheduled`
            : `Completed: ${savedTask.subject}`,
          subtitle: dealName
            ? `${dealName} • Synced with HubSpot CRM`
            : 'Synced with HubSpot CRM',
          task: savedTask,
          undoStatus: prevStatus
        });
      } else {
        showActionFeedback({
          kind: 'info',
          title: `Reopened: ${savedTask.subject}`,
          subtitle: 'Stage set back to Not Started in HubSpot CRM',
          task: savedTask,
          undoStatus: prevStatus
        });
      }
    } catch (err) {
      if (typeof setTasks === 'function') {
        setTasks(prev => prev.map(item => (item.id === t.id ? { ...item, status: prevStatus } : item)));
      }
      setFocusQueueTasks(prev => prev.map(item => (item.id === t.id ? { ...item, status: prevStatus } : item)));
      if (selectedTask?.id === t.id) {
        setSelectedTask(prev => (prev ? { ...prev, status: prevStatus } : prev));
      }
      showActionFeedback({
        kind: 'error',
        title: `Could not update "${t.subject}"`,
        subtitle: err.message || 'HubSpot task update failed. Check Sync Error History for details.'
      });
    } finally {
      setTogglingTaskIds(prev => {
        const next = new Set(prev);
        next.delete(t.id);
        return next;
      });
    }
  };

  const handleSaveTask = async (e, addAnother = false) => {
    if (e) e.preventDefault();
    if (!taskForm.subject.trim()) {
      setFormError('Task title is required.');
      return;
    }
    if (!taskForm.dueDateOnly) {
      setFormError('Due date is required.');
      return;
    }
    if (taskForm.reminderType === 'CUSTOM' && !taskForm.reminderCustomAt) {
      setFormError('Please select a custom reminder date and time.');
      return;
    }

    setIsSubmitting(true);
    setFormError('');
    setFormSuccess('');

    try {
      const dueIso = combineDateAndTimeToIso(taskForm.dueDateOnly, taskForm.dueTime);
      const reminderCustomIso =
        taskForm.reminderType === 'CUSTOM' && taskForm.reminderCustomAt
          ? new Date(taskForm.reminderCustomAt).toISOString()
          : '';

      const payload = {
        ...(editingTask ? { id: editingTask.id } : {}),
        subject: taskForm.subject.trim(),
        body: taskForm.body,
        status: taskForm.status,
        taskType: taskForm.taskType,
        priority: taskForm.priority,
        dueDate: dueIso,
        hubspot_owner_id: taskForm.hubspot_owner_id,
        queueIds: taskForm.queueIds,
        reminderType: taskForm.reminderType,
        reminderCustomAt: reminderCustomIso,
        repeatEnabled: Boolean(taskForm.repeatEnabled),
        repeatCount: Math.max(1, Number(taskForm.repeatCount) || 1),
        repeatUnit: taskForm.repeatUnit || 'WEEKS',
        contactIds: taskForm.contactIds,
        companyIds: taskForm.companyIds,
        dealIds: taskForm.dealIds
      };

      const res = await fetch('/api/tasks', {
        method: editingTask ? 'PUT' : 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || `Failed to save task (HTTP ${res.status})`);
      }

      if (editingTask) {
        if (data.formattedTask && typeof setTasks === 'function') {
          setTasks(prev => prev.map(item => (item.id === editingTask.id ? data.formattedTask : item)));
          if (selectedTask?.id === editingTask.id) setSelectedTask(data.formattedTask);
        } else if (onRefreshTasks) {
          onRefreshTasks();
        }
        setFormSuccess('Task updated successfully in HubSpot CRM!');
        setTimeout(() => {
          setIsTaskDrawerOpen(false);
          setEditingTask(null);
          setFormSuccess('');
        }, 500);
      } else {
        if (data.formattedTask && onTaskCreated) {
          onTaskCreated(data.formattedTask);
        } else if (onRefreshTasks) {
          onRefreshTasks();
        }

        if (addAnother) {
          setFormSuccess('Task created! Form reset for next task.');
          setTaskForm(buildEmptyTaskForm());
          setTimeout(() => setFormSuccess(''), 1800);
        } else {
          setFormSuccess('Task created successfully in HubSpot CRM!');
          setTimeout(() => {
            setIsTaskDrawerOpen(false);
            setFormSuccess('');
          }, 450);
        }
      }
    } catch (err) {
      setFormError(err.message || 'Failed to save task.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingTask) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/tasks?id=${deletingTask.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.error || 'Failed to delete task.');
      }
      if (onTaskDeleted) onTaskDeleted(deletingTask.id);
      if (selectedTask?.id === deletingTask.id) setSelectedTask(null);
      setDeletingTask(null);
    } catch (err) {
      setFormError(err.message || 'Delete failed.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleBulkUpdate = async (patchObj) => {
    if (!canEdit || selectedIds.length === 0) return;
    const count = selectedIds.length;
    setIsBulkActing(true);
    setBulkPanel('');
    try {
      const res = await fetch('/api/tasks', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ bulkIds: selectedIds, ...patchObj })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Bulk update failed.');
      }
      setSelectedIds([]);
      if (onRefreshTasks) onRefreshTasks();
      showActionFeedback({
        kind: 'success',
        title: `Updated ${count} task${count === 1 ? '' : 's'}`,
        subtitle: 'Changes synced with HubSpot CRM'
      });
    } catch (err) {
      showActionFeedback({
        kind: 'error',
        title: 'Bulk task update failed',
        subtitle: err.message || 'Could not update selected tasks in HubSpot.'
      });
    } finally {
      setIsBulkActing(false);
    }
  };

  const handleBulkDelete = async () => {
    if (!canDelete || selectedIds.length === 0) return;
    const count = selectedIds.length;
    setIsBulkActing(true);
    setBulkPanel('');
    try {
      const res = await fetch('/api/tasks', {
        method: 'DELETE',
        headers: getAuthHeaders(),
        body: JSON.stringify({ bulkIds: selectedIds })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.message || data.error || 'Bulk delete failed.');
      }
      if (typeof setTasks === 'function') {
        const idSet = new Set(selectedIds.map(String));
        setTasks(prev => prev.filter(t => !idSet.has(String(t.id))));
      }
      setSelectedIds([]);
      if (onRefreshTasks) onRefreshTasks();
      showActionFeedback({
        kind: 'info',
        title: `Deleted ${count} task${count === 1 ? '' : 's'}`,
        subtitle: 'Archived in HubSpot CRM'
      });
    } catch (err) {
      showActionFeedback({
        kind: 'error',
        title: 'Bulk task delete failed',
        subtitle: err.message || 'Could not delete selected tasks in HubSpot.'
      });
    } finally {
      setIsBulkActing(false);
    }
  };

  const handleExportTasksCSV = () => {
    if (!filteredTasks.length) return;
    const headers = ['ID', 'Task Title', 'Stage', 'Type', 'Priority', 'Due Date', 'Assigned To', 'Queue', 'Contacts', 'Companies', 'Deals'];
    const rows = filteredTasks.map(t => [
      t.id,
      t.subject,
      getStatusMeta(t.status).label,
      getTypeLabel(t.taskType),
      t.priority,
      t.dueDate || '',
      getOwnerLabel(t.hubspot_owner_id),
      (t.queueNames || []).join('; '),
      (t.associatedContacts || []).map(c => c.name).join('; '),
      (t.associatedCompanies || []).map(c => c.name).join('; '),
      (t.associatedDeals || []).map(d => d.dealname).join('; ')
    ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    const csv = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows].join('\n');
    const link = document.createElement('a');
    link.href = encodeURI(csv);
    link.download = `hubspot-tasks-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const nowDateMs = new Date().getTime();

  return (
    <div className="flex flex-col flex-1 min-h-0 space-y-3 font-sans">
      {/* Top View Tabs & Primary Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_2px_12px_rgba(0,0,0,0.02)] px-4 py-3 space-y-2.5 shrink-0">
        {/* Row 1: HubSpot-style Task Tabs + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/80 p-1 rounded-xl border border-slate-200/70">
            {[
              { id: 'all', label: 'All tasks', count: tabCounts.all },
              { id: 'due_today', label: 'Due today', count: tabCounts.due_today },
              { id: 'overdue', label: 'Overdue', count: tabCounts.overdue, alert: tabCounts.overdue > 0 },
              { id: 'upcoming', label: 'Upcoming', count: tabCounts.upcoming },
              { id: 'completed', label: 'Completed', count: tabCounts.completed },
              { id: 'mine', label: 'My follow-ups' }
            ].map(tab => {
              const isActive = viewTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => { setViewTab(tab.id); setCurrentPage(1); }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                    isActive
                      ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${
                      isActive
                        ? 'bg-[#EE3124]/10 text-[#EE3124]'
                        : tab.alert
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-slate-200/80 text-slate-600'
                    }`}>
                      {tab.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {filteredTasks.length > 0 && (
              <button
                type="button"
                onClick={openStartFocusQueue}
                className="px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 border border-[#0091ae]/30 text-[#007a8c] text-xs font-extrabold transition-all flex items-center gap-1.5 cursor-pointer"
                title="Step sequentially through filtered follow-up tasks"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start tasks ({viewTab === 'completed' ? filteredTasks.length : (filteredTasks.filter(t => t.status !== 'COMPLETED').length || filteredTasks.length)})</span>
              </button>
            )}
            <TableSettingsButton
              onClick={() => setIsSettingsOpen(true)}
              visibleCount={visibleColumns.length}
              totalCount={TASK_TABLE_COLUMNS.length}
            />
            <button
              type="button"
              onClick={handleExportTasksCSV}
              className="px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
              title="Export Filtered Tasks CSV"
            >
              <Download className="w-3.5 h-3.5 text-slate-500" />
              <span className="hidden sm:inline">Export CSV</span>
            </button>
            {canCreate && (
              <button
                type="button"
                onClick={openCreateDrawer}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#F7941D] to-[#EE3124] hover:from-[#e58312] hover:to-[#d82417] text-white text-xs font-bold transition-all shadow-md shadow-orange-600/20 flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>Add task</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Balanced Search + Filter + Result Summary + Sort */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2.5 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
            <div className="relative flex-1 min-w-[220px] max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={localSearch}
                onChange={(e) => { setLocalSearch(e.target.value); setCurrentPage(1); }}
                placeholder="Search tasks, contacts, deals, queues..."
                className="w-full h-[34px] pl-8.5 pr-7 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] focus:bg-white transition-all"
              />
              {localSearch && (
                <button
                  type="button"
                  onClick={() => { setLocalSearch(''); setCurrentPage(1); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setIsFiltersDrawerOpen(prev => !prev)}
              className={`h-[34px] px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all shrink-0 ${
                isFiltersDrawerOpen || totalFilterCount > 0
                  ? 'bg-teal-50 border-[#0091ae]/40 text-[#007a8c]'
                  : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Filter{totalFilterCount > 0 ? ` (${totalFilterCount})` : ''}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="hidden md:inline-flex items-center px-2.5 h-[34px] rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] font-bold text-slate-500">
              {filteredTasks.length === tasks.length
                ? `${tasks.length} tasks`
                : `${filteredTasks.length} of ${tasks.length} tasks`}
            </span>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              className="h-[34px] px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20"
            >
              <option value="due_desc">Sort: Due Date (Newest)</option>
              <option value="due_asc">Sort: Due Date (Earliest)</option>
              <option value="newest">Sort: Recently Created</option>
              <option value="priority">Sort: Highest Priority</option>
              <option value="subject_asc">Sort: Title (A–Z)</option>
            </select>
          </div>
        </div>

        {/* Row 3: Quick Filters Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100/80">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mr-1 hidden sm:inline">
              Quick filters:
            </span>
            <QuickFilterPill
              label="Assigned to"
              options={ownerFilterOptions}
              value={ownerFilters}
              onChange={(next) => { setOwnerFilters(next); setCurrentPage(1); }}
              multiple
              searchPlaceholder="Search owners..."
              headerAction={defaultOwnerId ? (
                <button
                  type="button"
                  onClick={() => {
                    const meId = String(defaultOwnerId);
                    setOwnerFilters(prev => (prev.includes(meId) ? prev : [...prev, meId]));
                    setCurrentPage(1);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 text-[#007a8c] text-[11px] font-extrabold cursor-pointer"
                >
                  + Select Me ({getOwnerLabel(defaultOwnerId)})
                </button>
              ) : null}
            />

            <QuickFilterPill
              label="Task type"
              options={taskTypes}
              value={typeFilters}
              onChange={(next) => { setTypeFilters(next); setCurrentPage(1); }}
              multiple
            />

            <QuickFilterPill
              label="Task stage"
              options={taskStatuses}
              value={statusFilters}
              onChange={(next) => { setStatusFilters(next); setCurrentPage(1); }}
              multiple
            />

            <QuickFilterPill
              label="Due date"
              options={DUE_FILTER_OPTIONS}
              value={dueFilter}
              onChange={(next) => { setDueFilter(next); setCurrentPage(1); }}
              multiple={false}
            />

            <QuickFilterPill
              label="Queue"
              options={queueFilterOptions}
              value={queueFilters}
              onChange={(next) => { setQueueFilters(next); setCurrentPage(1); }}
              multiple
              searchPlaceholder="Search queues..."
            />

            {isFiltered && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="px-2.5 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold hover:bg-rose-100 inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Clear all</span>
              </button>
            )}

            {savedViews.map(v => (
              <div
                key={v.id}
                className="inline-flex items-center rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-bold overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => applySavedView(v)}
                  className="px-2.5 py-1.5 hover:bg-indigo-100 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Bookmark className="w-3 h-3" />
                  <span>{v.name}</span>
                </button>
                <button
                  type="button"
                  onClick={() => deleteSavedView(v.id)}
                  title="Delete saved view"
                  className="px-1.5 py-1.5 hover:bg-indigo-200/70 text-indigo-500 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {showSaveViewBox ? (
              <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl p-1">
                <input
                  type="text"
                  value={newViewName}
                  onChange={(e) => setNewViewName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleSaveView(); } }}
                  placeholder="View name..."
                  className="w-32 px-2 py-1 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleSaveView}
                  className="px-2.5 py-1 rounded-lg bg-[#00A389] text-white text-[11px] font-bold cursor-pointer"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => { setShowSaveViewBox(false); setNewViewName(''); }}
                  className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowSaveViewBox(true)}
                className="px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                title="Save current filter & sort combination"
              >
                <BookmarkPlus className="w-3.5 h-3.5" />
                <span>Save view</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsFiltersDrawerOpen(true)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all shrink-0 ${
                advancedFilterCount > 0
                  ? 'bg-teal-50 border-[#0091ae]/40 text-[#007a8c]'
                  : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-700'
              }`}
              title="Filter by associated records, priority, reminder, repeat, or creator"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {advancedFilterCount > 0 ? `All filters (${totalFilterCount})` : 'More filters'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Expanded Bulk Action Bar */}
      {selectedIds.length > 0 && canEdit && (
        <div className="bg-slate-900 text-white rounded-2xl px-4 py-2.5 space-y-2.5 shrink-0 shadow-md animate-fade-in">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="text-xs font-bold">
              <span className="text-[#F7941D] font-extrabold">{selectedIds.length}</span> task{selectedIds.length === 1 ? '' : 's'} selected
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={isBulkActing}
                onClick={() => handleBulkUpdate({ status: 'COMPLETED' })}
                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Complete</span>
              </button>
              <button
                type="button"
                disabled={isBulkActing}
                onClick={() => handleBulkUpdate({ status: 'NOT_STARTED' })}
                className="px-3 py-1.5 rounded-xl bg-slate-700 hover:bg-slate-600 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                Reopen
              </button>
              <button
                type="button"
                disabled={isBulkActing}
                onClick={() => setBulkPanel(prev => (prev === 'snooze' ? '' : 'snooze'))}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${bulkPanel === 'snooze' ? 'bg-amber-500 text-slate-950' : 'bg-slate-700 hover:bg-slate-600'}`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Reschedule</span>
              </button>
              <button
                type="button"
                disabled={isBulkActing}
                onClick={() => setBulkPanel(prev => (prev === 'owner' ? '' : 'owner'))}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${bulkPanel === 'owner' ? 'bg-blue-500 text-white' : 'bg-slate-700 hover:bg-slate-600'}`}
              >
                <UserCheck className="w-3.5 h-3.5" />
                <span>Reassign</span>
              </button>
              {queueOptions.length > 0 && (
                <button
                  type="button"
                  disabled={isBulkActing}
                  onClick={() => setBulkPanel(prev => (prev === 'queue' ? '' : 'queue'))}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${bulkPanel === 'queue' ? 'bg-purple-500 text-white' : 'bg-slate-700 hover:bg-slate-600'}`}
                >
                  <Tag className="w-3.5 h-3.5" />
                  <span>Move Queue</span>
                </button>
              )}
              {canDelete && (
                <button
                  type="button"
                  disabled={isBulkActing}
                  onClick={() => setBulkPanel(prev => (prev === 'delete' ? '' : 'delete'))}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${bulkPanel === 'delete' ? 'bg-rose-600 text-white' : 'bg-rose-900/60 hover:bg-rose-700 text-rose-100'}`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => { setSelectedIds([]); setBulkPanel(''); }}
                className="px-2.5 py-1.5 rounded-xl text-slate-300 hover:text-white text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>

          {bulkPanel === 'snooze' && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-700/80 text-xs">
              <span className="text-slate-300 font-bold">Move due date to:</span>
              {[
                { key: 'TODAY', label: 'Today (8:00 AM)' },
                { key: 'TOMORROW', label: 'Tomorrow (8:00 AM)' },
                { key: 'IN_2_BD', label: 'In 2 business days' },
                { key: 'IN_1_WEEK', label: 'In 1 week' }
              ].map(opt => (
                <button
                  key={opt.key}
                  type="button"
                  disabled={isBulkActing}
                  onClick={() => handleBulkUpdate({ dueDate: combineDateAndTimeToIso(computeDueDateStrForPreset(opt.key), '08:00') })}
                  className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-amber-500 hover:text-slate-950 font-bold cursor-pointer transition-colors"
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {bulkPanel === 'owner' && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-700/80 text-xs">
              <span className="text-slate-300 font-bold">Assign to owner:</span>
              {ownerDropdownOptions.map(o => (
                <button
                  key={o.value}
                  type="button"
                  disabled={isBulkActing}
                  onClick={() => handleBulkUpdate({ hubspot_owner_id: o.value })}
                  className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-blue-500 font-bold cursor-pointer transition-colors"
                >
                  {o.label}
                </button>
              ))}
              <button
                type="button"
                disabled={isBulkActing}
                onClick={() => handleBulkUpdate({ hubspot_owner_id: '__NONE__' })}
                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-600 font-bold cursor-pointer"
              >
                Unassign
              </button>
            </div>
          )}

          {bulkPanel === 'queue' && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-700/80 text-xs">
              <span className="text-slate-300 font-bold">Set queue:</span>
              {queueOptions.map(q => (
                <button
                  key={q.value}
                  type="button"
                  disabled={isBulkActing}
                  onClick={() => handleBulkUpdate({ queueIds: [q.value] })}
                  className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-purple-500 font-bold cursor-pointer transition-colors"
                >
                  {q.label}
                </button>
              ))}
              <button
                type="button"
                disabled={isBulkActing}
                onClick={() => handleBulkUpdate({ queueIds: [] })}
                className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-600 font-bold cursor-pointer"
              >
                Clear queue
              </button>
            </div>
          )}

          {bulkPanel === 'delete' && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-700/80 text-xs">
              <span className="text-rose-200 font-bold">Permanently delete {selectedIds.length} selected HubSpot task(s)?</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isBulkActing}
                  onClick={handleBulkDelete}
                  className="px-3.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold cursor-pointer"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setBulkPanel('')}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 text-slate-300 font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tasks Table Card */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] overflow-hidden flex flex-col flex-1 min-h-0">
        {loading && tasks.length === 0 ? (
          <div className="p-12 text-center text-slate-500 space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-[#EE3124] mx-auto" />
            <p className="text-xs font-semibold">Loading HubSpot tasks...</p>
          </div>
        ) : error && tasks.length === 0 ? (
          <div className="p-8 text-center text-rose-600 bg-rose-50 border border-rose-200 rounded-2xl m-4">
            <p className="text-sm font-bold">{error}</p>
          </div>
        ) : paginatedTasks.length === 0 ? (
          <div className="p-12 text-center text-slate-400 space-y-3">
            <CheckSquare className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">No tasks found</p>
            <p className="text-xs text-slate-500">
              {isFiltered ? 'Try adjusting or clearing your filters.' : 'Create a follow-up task to track CRM activity.'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto overflow-y-auto flex-1 min-h-0">
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="sticky top-0 bg-slate-50 z-10 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                  <tr>
                    <th className="px-4 py-3 w-10">
                      <button
                        type="button"
                        onClick={() => {
                          const pageIds = paginatedTasks.map(t => t.id);
                          const allSelected = pageIds.length > 0 && pageIds.every(id => selectedIds.includes(id));
                          setSelectedIds(allSelected
                            ? selectedIds.filter(id => !pageIds.includes(id))
                            : [...new Set([...selectedIds, ...pageIds])]);
                        }}
                        className="text-slate-400 hover:text-slate-600 cursor-pointer"
                      >
                        {paginatedTasks.length > 0 && paginatedTasks.every(t => selectedIds.includes(t.id))
                          ? <CheckSquare className="w-4 h-4 text-[#EE3124]" />
                          : <Square className="w-4 h-4" />}
                      </button>
                    </th>
                    {visibleColumns.map(col => (
                      <th key={col.id} className="px-4 py-3 font-extrabold whitespace-nowrap">
                        {col.label}
                      </th>
                    ))}
                    <th className="px-4 py-3 font-extrabold text-right whitespace-nowrap sticky right-0 bg-slate-50 z-20 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.08)]">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  {paginatedTasks.map((t) => {
                    const isSelected = selectedIds.includes(t.id);
                    const isDone = t.status === 'COMPLETED';
                    const isOverdue = !isDone && t.dueDate && new Date(t.dueDate).getTime() < nowDateMs;
                    const statusMeta = getStatusMeta(t.status);

                    const renderCell = (colId) => {
                      switch (colId) {
                        case 'subject':
                          return (
                            <td key={colId} className="px-4 py-3 min-w-[240px]">
                              <div className="flex items-start gap-2.5">
                                <button
                                  type="button"
                                  disabled={!canEdit || togglingTaskIds.has(t.id)}
                                  onClick={() => handleToggleComplete(t)}
                                  title={isDone ? 'Mark as Not Started' : 'Mark as Completed'}
                                  className={`mt-0.5 shrink-0 transition-colors ${canEdit ? 'cursor-pointer' : 'cursor-default'} ${
                                    isDone ? 'text-emerald-600' : 'text-slate-300 hover:text-[#00A389]'
                                  }`}
                                >
                                  {isDone ? <CheckCircle2 className="w-4 h-4" /> : <Circle className="w-4 h-4" />}
                                </button>
                                <div className="min-w-0">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedTask(t)}
                                    className={`text-left font-bold text-xs sm:text-sm hover:text-[#EE3124] transition-colors cursor-pointer line-clamp-1 ${
                                      isDone ? 'line-through text-slate-400' : 'text-slate-900'
                                    }`}
                                    title={t.subject}
                                  >
                                    {t.subject}
                                  </button>
                                  {t.body && (
                                    <p className="text-[11px] text-slate-400 truncate max-w-[280px] mt-0.5">
                                      {t.body}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </td>
                          );
                        case 'status':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${statusMeta.badge}`}>
                                {statusMeta.label}
                              </span>
                            </td>
                          );
                        case 'contacts':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {(t.associatedContacts || []).length === 0 ? (
                                <span className="text-slate-300">--</span>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1 max-w-[210px]">
                                  {t.associatedContacts.slice(0, 2).map(c => (
                                    <button
                                      type="button"
                                      key={c.id}
                                      onClick={() => setRecordPreview({ type: 'contact', data: c, task: t })}
                                      className="px-2 py-0.5 rounded-md bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 text-[11px] font-bold truncate max-w-[160px] cursor-pointer transition-colors"
                                      title={`Preview contact: ${c.name}`}
                                    >
                                      {c.name}
                                    </button>
                                  ))}
                                  {t.associatedContacts.length > 2 && (
                                    <span className="text-[10px] font-bold text-slate-500">+{t.associatedContacts.length - 2}</span>
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        case 'companies':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {(t.associatedCompanies || []).length === 0 ? (
                                <span className="text-slate-300">--</span>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1 max-w-[200px]">
                                  {t.associatedCompanies.slice(0, 2).map(co => (
                                    <span key={co.id} className="px-2 py-0.5 rounded-md bg-orange-50 text-orange-700 border border-orange-200/80 text-[11px] font-bold truncate max-w-[150px]">
                                      {co.name}
                                    </span>
                                  ))}
                                  {t.associatedCompanies.length > 2 && (
                                    <span className="text-[10px] font-bold text-slate-500">+{t.associatedCompanies.length - 2}</span>
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        case 'deals':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {(t.associatedDeals || []).length === 0 ? (
                                <span className="text-slate-300">--</span>
                              ) : (
                                <div className="flex flex-wrap items-center gap-1 max-w-[240px]">
                                  {t.associatedDeals.slice(0, 2).map(d => (
                                    <button
                                      type="button"
                                      key={d.id}
                                      onClick={() => setRecordPreview({ type: 'deal', data: d, task: t })}
                                      className="px-2 py-0.5 rounded-md bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200/80 text-[11px] font-bold truncate max-w-[185px] inline-flex items-center gap-1 cursor-pointer transition-colors"
                                      title={`${d.dealname}${d.platformThreadUrl ? ' (Click to view & open thread)' : ''}`}
                                    >
                                      <span className="truncate">{d.dealname}</span>
                                      {d.platformThreadUrl && <ArrowUpRight className="w-3 h-3 shrink-0 text-emerald-600" />}
                                    </button>
                                  ))}
                                  {t.associatedDeals.length > 2 && (
                                    <span className="text-[10px] font-bold text-slate-500">+{t.associatedDeals.length - 2}</span>
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        case 'dueDate':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap text-xs">
                              {t.dueDate ? (
                                <div className={`font-bold ${isOverdue ? 'text-rose-600' : 'text-slate-700'}`}>
                                  <span>{formatDate(t.dueDate)}</span>
                                  <span className="block text-[10px] font-medium text-slate-400">
                                    {formatTime(t.dueDate)}{isOverdue ? ' • Overdue' : ''}
                                  </span>
                                </div>
                              ) : (
                                <span className="text-slate-300">--</span>
                              )}
                            </td>
                          );
                        case 'owner':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap text-xs font-semibold text-slate-700">
                              <div>{getOwnerLabel(t.hubspot_owner_id)}</div>
                              {(t.dealHandlerUserIds || []).length > 0 && (
                                <div className="text-[10px] font-bold text-purple-600 truncate max-w-[150px]">
                                  Handler: {getHandlerNames(t.dealHandlerUserIds).join(', ')}
                                </div>
                              )}
                            </td>
                          );
                        case 'queue':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {(t.queueNames || []).length === 0 ? (
                                <span className="text-slate-300">--</span>
                              ) : (
                                <div className="flex flex-wrap gap-1">
                                  {t.queueNames.map((qName, idx) => (
                                    <span key={idx} className="px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 border border-purple-200/80 text-[11px] font-bold">
                                      {qName}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                          );
                        case 'lastContacted':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap text-xs text-slate-600">
                              {t.lastContacted ? formatDate(t.lastContacted) : <span className="text-slate-300">--</span>}
                            </td>
                          );
                        case 'lastEngagement':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap text-xs text-slate-600">
                              {t.lastEngagement ? formatDate(t.lastEngagement) : <span className="text-slate-300">--</span>}
                            </td>
                          );
                        case 'taskType':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap text-xs font-semibold text-slate-700">
                              {getTypeLabel(t.taskType)}
                            </td>
                          );
                        case 'priority':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {getPriorityBadge(t.priority)}
                            </td>
                          );
                        case 'createdate':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap text-xs text-slate-500">
                              {t.createdate ? formatDateTime(t.createdate) : '--'}
                            </td>
                          );
                        default:
                          return null;
                      }
                    };

                    return (
                      <tr key={t.id} className={`group hover:bg-slate-50/80 transition-colors ${isSelected ? 'bg-orange-50/40' : ''}`}>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => setSelectedIds(prev => (prev.includes(t.id) ? prev.filter(id => id !== t.id) : [...prev, t.id]))}
                            className="text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            {isSelected ? <CheckSquare className="w-4 h-4 text-[#EE3124]" /> : <Square className="w-4 h-4" />}
                          </button>
                        </td>
                        {visibleColumns.map(col => renderCell(col.id))}
                        <td className="px-4 py-3 text-right whitespace-nowrap sticky right-0 bg-white group-hover:bg-slate-50 z-10 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.08)]">
                          <div className="inline-flex items-center gap-0.5 p-1 rounded-2xl bg-slate-100/80 border border-slate-200/80 shadow-2xs">
                            <button
                              type="button"
                              onClick={() => setSelectedTask(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold text-slate-700 hover:text-[#EE3124] hover:bg-white transition-all cursor-pointer"
                              title="View Task Details"
                            >
                              <Eye className="w-3.5 h-3.5 text-slate-400" />
                              <span>Details</span>
                            </button>
                            {canEdit && (
                              <>
                                <div className="w-px h-3.5 bg-slate-200/80 my-auto" />
                                {!isDone && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (snoozeMenu?.task?.id === t.id) {
                                        setSnoozeMenu(null);
                                        return;
                                      }
                                      const rect = e.currentTarget.getBoundingClientRect();
                                      const menuW = 168;
                                      const left = Math.min(rect.right - menuW, window.innerWidth - menuW - 12);
                                      const openUp = (window.innerHeight - rect.bottom) < 180 && rect.top > 180;
                                      setSnoozeMenu({
                                        task: t,
                                        left: Math.max(12, left),
                                        top: openUp ? undefined : rect.bottom + 6,
                                        bottom: openUp ? window.innerHeight - rect.top + 6 : undefined
                                      });
                                    }}
                                    className={`p-1.5 rounded-xl transition-all cursor-pointer ${
                                      snoozeMenu?.task?.id === t.id
                                        ? 'text-amber-700 bg-amber-100'
                                        : 'text-slate-500 hover:text-amber-600 hover:bg-white'
                                    }`}
                                    title="Quick Snooze / Reschedule"
                                  >
                                    <Clock className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditDrawer(t)}
                                  className="p-1.5 rounded-xl text-slate-500 hover:text-blue-600 hover:bg-white transition-all cursor-pointer"
                                  title="Edit Task"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            {canDelete && (
                              <>
                                <div className="w-px h-3.5 bg-slate-200/80 my-auto" />
                                <button
                                  type="button"
                                  onClick={() => setDeletingTask(t)}
                                  className="p-1.5 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-white transition-all cursor-pointer"
                                  title="Delete Task"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="shrink-0 px-5 py-3 bg-slate-50/70 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs font-bold text-slate-500">
              <div className="flex items-center gap-3">
                <div>
                  Showing <span className="text-slate-800">{((safePage - 1) * pageSize + 1).toLocaleString()}</span> to{' '}
                  <span className="text-slate-800">{Math.min(safePage * pageSize, filteredTasks.length).toLocaleString()}</span> of{' '}
                  <span className="text-slate-800">{filteredTasks.length.toLocaleString()}</span> tasks
                </div>
                <span className="text-slate-300">|</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 font-medium">Per page:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    {[10, 25, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  className="p-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-2.5 text-slate-700">Page {safePage} of {totalPages}</span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  className="p-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Create / Edit Task Slide-Over Drawer */}
      {isTaskDrawerOpen && createPortal(
        <div className="fixed inset-0 z-[9999] overflow-hidden">
          <div
            onClick={() => { setIsTaskDrawerOpen(false); setEditingTask(null); }}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs animate-fade-in"
          />
          <div className="fixed inset-y-0 right-0 w-full sm:max-w-xl bg-white shadow-2xl flex flex-col z-[10000] border-l border-slate-200 animate-slide-left">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <h2 className="font-bold text-lg text-slate-900">
                {editingTask ? 'Edit Task' : 'Create Task'}
              </h2>
              <button
                type="button"
                onClick={() => { setIsTaskDrawerOpen(false); setEditingTask(null); }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              {formSuccess ? (
                <div className="p-4 rounded-2xl bg-emerald-50 text-emerald-700 font-bold text-xs sm:text-sm flex items-center gap-2 border border-emerald-200">
                  <Check className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>{formSuccess}</span>
                </div>
              ) : (
                <form id="task-drawer-form" onSubmit={(e) => handleSaveTask(e, false)} className="space-y-4 text-xs sm:text-sm">
                  {formError && (
                    <div className="p-3 rounded-xl bg-rose-50 text-rose-700 font-semibold text-xs border border-rose-200 flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{formError}</span>
                    </div>
                  )}

                  {!editingTask && (
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-[#F7941D]" />
                          <span>Use Follow-up Template</span>
                        </span>
                        {isAdminUser && taskForm.subject.trim() && (
                          <button
                            type="button"
                            onClick={() => setShowSaveTemplateInput(prev => !prev)}
                            className="text-[11px] font-bold text-[#00A389] hover:underline cursor-pointer"
                          >
                            + Save as template
                          </button>
                        )}
                      </div>
                      <SearchableDropdown
                        options={effectiveTemplates.map(tpl => ({ value: tpl.id, label: tpl.name, sublabel: tpl.subject }))}
                        value={selectedTemplateId}
                        onChange={applyTemplateToForm}
                        emptyOption={{ value: '', label: 'Blank Task (Custom)' }}
                        placeholder="Choose a follow-up script template..."
                      />
                      {showSaveTemplateInput && (
                        <div className="flex items-center gap-2 pt-1">
                          <input
                            type="text"
                            value={newTemplateName}
                            onChange={(e) => setNewTemplateName(e.target.value)}
                            placeholder="Template name (e.g. Wix Follow-up 1)"
                            className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded-xl text-xs text-slate-900"
                          />
                          <button
                            type="button"
                            onClick={handleSaveCurrentAsTemplate}
                            className="px-3 py-1.5 rounded-xl bg-[#00A389] text-white text-xs font-bold cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">Task title *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Follow up on Upwork proposal"
                      value={taskForm.subject}
                      onChange={(e) => setTaskForm(prev => ({ ...prev, subject: e.target.value }))}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389]"
                    />
                  </div>

                  {/* Due date * (HubSpot Smart Date Presets + Timezone Time Selector) */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-800">Due date *</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <SearchableDropdown
                        options={duePresetOptions}
                        value={taskForm.duePreset}
                        onChange={(val) => {
                          const nextDate = computeDueDateStrForPreset(val, taskForm.dueDateOnly);
                          setTaskForm(prev => ({ ...prev, duePreset: val, dueDateOnly: nextDate }));
                        }}
                        placeholder="Select due date"
                      />
                      <SearchableDropdown
                        options={timeSlotOptions}
                        value={taskForm.dueTime}
                        onChange={(val) => setTaskForm(prev => ({ ...prev, dueTime: val }))}
                        placeholder="Select time"
                      />
                    </div>
                    {taskForm.duePreset === 'CUSTOM' && (
                      <div className="pt-1">
                        <input
                          type="date"
                          required
                          value={taskForm.dueDateOnly}
                          onChange={(e) => setTaskForm(prev => ({ ...prev, dueDateOnly: e.target.value }))}
                          className="w-full sm:w-56 px-3 py-2 bg-white border border-slate-300 rounded-xl text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389]"
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-xs text-slate-500 font-medium">
                        {taskForm.dueDateOnly ? formatShortHubSpotDate(taskForm.dueDateOnly) : 'Select a date'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setTaskForm(prev => ({
                            ...prev,
                            duePreset: 'IN_3_BD',
                            dueDateOnly: computeDueDateStrForPreset('IN_3_BD'),
                            dueTime: '08:00'
                          }));
                        }}
                        className="text-xs font-bold text-[#00A389] hover:text-[#008f77] hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                  </div>

                  {/* Set to repeat */}
                  <div className="space-y-2 pt-0.5">
                    <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(taskForm.repeatEnabled)}
                        onChange={(e) => setTaskForm(prev => ({ ...prev, repeatEnabled: e.target.checked }))}
                        className="w-4 h-4 rounded border-slate-300 text-[#00A389] focus:ring-[#00A389]"
                      />
                      <span className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                        <Repeat className="w-3.5 h-3.5 text-slate-500" />
                        <span>Set to repeat</span>
                      </span>
                    </label>
                    {taskForm.repeatEnabled && (
                      <div className="flex flex-wrap items-center gap-2 pl-6 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-xs font-semibold text-slate-600">Repeat every</span>
                        <input
                          type="number"
                          min={1}
                          max={365}
                          value={taskForm.repeatCount}
                          onChange={(e) => setTaskForm(prev => ({ ...prev, repeatCount: Math.max(1, parseInt(e.target.value, 10) || 1) }))}
                          className="w-16 px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389]"
                        />
                        <div className="w-36">
                          <SearchableDropdown
                            options={REPEAT_UNIT_OPTIONS}
                            value={taskForm.repeatUnit}
                            onChange={(val) => setTaskForm(prev => ({ ...prev, repeatUnit: val }))}
                            placeholder="Unit"
                          />
                        </div>
                        <span className="text-[11px] text-slate-500">Auto-creates next occurrence on completion</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">Assigned to</label>
                    <SearchableDropdown
                      options={ownerDropdownOptions}
                      value={taskForm.hubspot_owner_id}
                      onChange={(val) => setTaskForm(prev => ({ ...prev, hubspot_owner_id: val }))}
                      emptyOption={{ value: '__NONE__', label: 'Unassigned' }}
                      placeholder="Select owner"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1.5">Task type *</label>
                      <SearchableDropdown
                        options={taskTypes}
                        value={taskForm.taskType}
                        onChange={(val) => setTaskForm(prev => ({ ...prev, taskType: val }))}
                        placeholder="Select type"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1.5">Task stage</label>
                      <SearchableDropdown
                        options={taskStatuses}
                        value={taskForm.status}
                        onChange={(val) => setTaskForm(prev => ({ ...prev, status: val }))}
                        placeholder="Select stage"
                      />
                    </div>
                  </div>

                  {/* Associate Task with (Collapsible unified HubSpot summary selector) */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">Associate Task with</label>
                    {(() => {
                      const totalAssociated =
                        (taskForm.contactIds?.length || 0) +
                        (taskForm.companyIds?.length || 0) +
                        (taskForm.dealIds?.length || 0);
                      return (
                        <>
                          <button
                            type="button"
                            onClick={() => setIsAssociateExpanded(prev => !prev)}
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 hover:border-slate-400 rounded-xl text-left text-xs sm:text-sm text-slate-800 flex items-center justify-between cursor-pointer transition-colors"
                          >
                            <span className="font-medium">
                              Associated with {totalAssociated} {totalAssociated === 1 ? 'record' : 'records'}
                            </span>
                            {isAssociateExpanded ? (
                              <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                            ) : (
                              <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                            )}
                          </button>

                          {isAssociateExpanded && (
                            <div className="mt-2 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Contacts</label>
                                <SearchableDropdown
                                  multiple
                                  options={contactAssociationOptions}
                                  value={taskForm.contactIds}
                                  onChange={(val) => setTaskForm(prev => ({ ...prev, contactIds: val }))}
                                  placeholder="Select associated contacts"
                                />
                              </div>

                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Companies</label>
                                <SearchableDropdown
                                  multiple
                                  options={companyAssociationOptions}
                                  value={taskForm.companyIds}
                                  onChange={(val) => setTaskForm(prev => ({ ...prev, companyIds: val }))}
                                  placeholder="Select associated companies"
                                />
                              </div>

                              <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Deals</label>
                                <SearchableDropdown
                                  multiple
                                  options={dealAssociationOptions}
                                  value={taskForm.dealIds}
                                  onChange={(val) => setTaskForm(prev => ({ ...prev, dealIds: val }))}
                                  placeholder="Select associated deals"
                                />
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">Priority</label>
                    <SearchableDropdown
                      options={taskPriorities}
                      value={taskForm.priority}
                      onChange={(val) => setTaskForm(prev => ({ ...prev, priority: val }))}
                      placeholder="Select priority"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">Queue</label>
                    <SearchableDropdown
                      multiple
                      options={queueOptions}
                      value={taskForm.queueIds}
                      onChange={(val) => setTaskForm(prev => ({ ...prev, queueIds: val }))}
                      placeholder="None"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">Reminder</label>
                    <SearchableDropdown
                      options={REMINDER_OPTIONS}
                      value={taskForm.reminderType}
                      onChange={(val) => setTaskForm(prev => ({ ...prev, reminderType: val }))}
                      placeholder="No reminder"
                    />
                    {taskForm.reminderType === 'CUSTOM' && (
                      <div className="mt-2">
                        <input
                          type="datetime-local"
                          required
                          value={taskForm.reminderCustomAt}
                          onChange={(e) => setTaskForm(prev => ({ ...prev, reminderCustomAt: e.target.value }))}
                          className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389]"
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">Task notes</label>
                    <RichTextEditor
                      value={taskForm.body}
                      onChange={(html) => setTaskForm(prev => ({ ...prev, body: html }))}
                      placeholder="Add notes, follow-up script, or links..."
                    />
                  </div>
                </form>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-white flex items-center gap-2.5 shrink-0">
              <button
                type="submit"
                form="task-drawer-form"
                disabled={isSubmitting || !taskForm.subject.trim()}
                className="px-5 py-2 rounded-full bg-[#00A389] hover:bg-[#008f77] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                {isSubmitting ? 'Saving...' : editingTask ? 'Save Changes' : 'Create Task'}
              </button>
              {!editingTask && (
                <button
                  type="button"
                  disabled={isSubmitting || !taskForm.subject.trim()}
                  onClick={(e) => handleSaveTask(e, true)}
                  className="px-4 py-2 rounded-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  Create and add another
                </button>
              )}
              <button
                type="button"
                onClick={() => { setIsTaskDrawerOpen(false); setEditingTask(null); }}
                className="px-4 py-2 rounded-full bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Task Details Modal */}
      {selectedTask && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 border border-slate-200 shadow-2xl space-y-4 my-auto max-h-[88vh] overflow-y-auto animate-modal-pop">
            <div className="flex items-start justify-between pb-4 border-b border-slate-100 gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => handleToggleComplete(selectedTask)}
                  className={`mt-1 shrink-0 ${canEdit ? 'cursor-pointer' : 'cursor-default'} ${
                    selectedTask.status === 'COMPLETED' ? 'text-emerald-600' : 'text-slate-300 hover:text-[#00A389]'
                  }`}
                >
                  {selectedTask.status === 'COMPLETED' ? <CheckCircle2 className="w-6 h-6" /> : <Circle className="w-6 h-6" />}
                </button>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base sm:text-lg text-slate-900 leading-snug">
                    {selectedTask.subject}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <span className="text-xs text-slate-500 font-semibold">ID: #{selectedTask.id}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${getStatusMeta(selectedTask.status).badge}`}>
                      {getStatusMeta(selectedTask.status).label}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                      {getTypeLabel(selectedTask.taskType)}
                    </span>
                    {getPriorityBadge(selectedTask.priority)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTask(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-amber-500" />
                  <span>Due Date</span>
                </div>
                <div className="font-extrabold text-slate-900 mt-1">
                  {selectedTask.dueDate ? formatDateTime(selectedTask.dueDate) : 'No due date'}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-blue-500" />
                  <span>Assigned To</span>
                </div>
                <div className="font-extrabold text-slate-900 mt-1">
                  {getOwnerLabel(selectedTask.hubspot_owner_id)}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-purple-500" />
                  <span>Queue</span>
                </div>
                <div className="font-extrabold text-slate-900 mt-1">
                  {(selectedTask.queueNames || []).length > 0 ? selectedTask.queueNames.join(', ') : 'None'}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Completed At</span>
                </div>
                <div className="font-extrabold text-slate-900 mt-1">
                  {selectedTask.completionDate ? formatDateTime(selectedTask.completionDate) : '—'}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-amber-500" />
                  <span>Reminder</span>
                </div>
                <div className="font-extrabold text-slate-900 mt-1">
                  {selectedTask.reminderLabel || 'No reminder'}
                </div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                  <Repeat className="w-3.5 h-3.5 text-indigo-500" />
                  <span>Repeat</span>
                </div>
                <div className="font-extrabold text-slate-900 mt-1">
                  {selectedTask.repeatEnabled
                    ? `Every ${selectedTask.repeatCount || 1} ${(selectedTask.repeatUnit || 'WEEKS').toLowerCase()}`
                    : 'Does not repeat'}
                </div>
              </div>
            </div>

            {(selectedTask.rawBody || selectedTask.body) && (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-slate-400" />
                  <span>Task Notes</span>
                </div>
                <div
                  className="text-xs text-slate-800 leading-relaxed max-h-48 overflow-y-auto p-3 bg-white rounded-xl border border-slate-200/80 font-medium [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-[#00A389] [&_a]:underline"
                  dangerouslySetInnerHTML={{
                    __html: sanitizeTaskHtml(selectedTask.rawBody || selectedTask.body)
                  }}
                />
              </div>
            )}

            {/* Associations Summary */}
            {(selectedTask.associatedContacts?.length > 0 ||
              selectedTask.associatedCompanies?.length > 0 ||
              selectedTask.associatedDeals?.length > 0) && (
              <div className="space-y-2">
                {selectedTask.associatedDeals?.length > 0 && (
                  <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-1">
                    <div className="text-[10px] font-extrabold uppercase text-emerald-700 flex items-center gap-1">
                      <Briefcase className="w-3.5 h-3.5" />
                      <span>Associated Deals ({selectedTask.associatedDeals.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedTask.associatedDeals.map(d => (
                        <span key={d.id} className="px-2.5 py-1 rounded-lg bg-white border border-emerald-200 text-xs font-bold text-slate-900">
                          {d.dealname} (#{d.id})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {selectedTask.associatedContacts?.length > 0 && (
                  <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-200 space-y-1">
                    <div className="text-[10px] font-extrabold uppercase text-blue-700 flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" />
                      <span>Associated Contacts ({selectedTask.associatedContacts.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedTask.associatedContacts.map(c => (
                        <span key={c.id} className="px-2.5 py-1 rounded-lg bg-white border border-blue-200 text-xs font-bold text-slate-900">
                          {c.name} {c.email ? `(${c.email})` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {selectedTask.associatedCompanies?.length > 0 && (
                  <div className="p-3 rounded-2xl bg-orange-50/70 border border-orange-200 space-y-1">
                    <div className="text-[10px] font-extrabold uppercase text-orange-700 flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Associated Companies ({selectedTask.associatedCompanies.length})</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedTask.associatedCompanies.map(co => (
                        <span key={co.id} className="px-2.5 py-1 rounded-lg bg-white border border-orange-200 text-xs font-bold text-slate-900">
                          {co.name}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      const t = selectedTask;
                      setSelectedTask(null);
                      openEditDrawer(t);
                    }}
                    className="px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Task</span>
                  </button>
                )}
                {selectedTask.hubspotUrl && (
                  <a
                    href={selectedTask.hubspotUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 rounded-2xl bg-orange-50 hover:bg-orange-100 text-[#EE3124] border border-orange-200 font-bold text-xs flex items-center gap-1.5"
                  >
                    <span>Open in HubSpot</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelectedTask(null)}
                className="px-5 py-2 rounded-2xl bg-slate-900 text-white font-bold text-xs hover:bg-slate-800 cursor-pointer ml-auto"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Delete Task Confirmation Modal */}
      {deletingTask && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-sm">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">Delete Task</h3>
                  <p className="text-xs text-slate-500">Remove task from HubSpot CRM</p>
                </div>
              </div>
              <button onClick={() => setDeletingTask(null)} className="p-1.5 text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs sm:text-sm text-slate-600">
              Are you sure you want to delete task <strong className="text-slate-900">{deletingTask.subject}</strong>? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeletingTask(null)}
                className="px-4 py-2 rounded-2xl bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? 'Deleting...' : 'Delete Task'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      <TableSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        title="Table Settings — Tasks & Follow-ups"
        columnDefs={TASK_TABLE_COLUMNS}
        selectedIds={visibleColumns.map(c => c.id)}
        onSave={saveColumns}
        onReset={resetColumns}
        isSaving={isSavingColumns}
      />

      {/* HubSpot-style "All filters" Slide-Over Drawer */}
      {isFiltersDrawerOpen && createPortal(
        <div
          className="fixed inset-0 z-[9990] flex justify-end bg-slate-950/35 backdrop-blur-[1px] animate-fade-in"
          onClick={() => setIsFiltersDrawerOpen(false)}
        >
          <div
            className="w-full max-w-[420px] h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-lg text-slate-900">All filters</h2>
                {totalFilterCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-teal-50 text-[#007a8c] border border-[#0091ae]/30">
                    {totalFilterCount} active
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsFiltersDrawerOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Quick filters section */}
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setIsQuickSectionOpen(prev => !prev)}
                  className="w-full flex items-center justify-between text-left text-xs font-extrabold text-slate-800 cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    {isQuickSectionOpen ? <ChevronDown className="w-4 h-4 text-slate-500" /> : <ChevronRight className="w-4 h-4 text-slate-500" />}
                    <span>Quick filters ({quickFilterCount})</span>
                  </span>
                </button>

                {isQuickSectionOpen && (
                  <div className="space-y-2.5">
                    {/* Assigned to card */}
                    <div className={`p-3 rounded-xl border space-y-2 ${ownerFilters.length > 0 ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-800">
                          Assigned to <span className="font-normal text-slate-500">is any of</span>
                        </span>
                        <div className="flex items-center gap-2">
                          {defaultOwnerId && !ownerFilters.includes(String(defaultOwnerId)) && (
                            <button
                              type="button"
                              onClick={() => {
                                setOwnerFilters(prev => [...prev, String(defaultOwnerId)]);
                                setCurrentPage(1);
                              }}
                              className="text-[11px] font-extrabold text-[#00A389] hover:underline cursor-pointer"
                            >
                              + Me
                            </button>
                          )}
                          {ownerFilters.length > 0 && (
                            <button
                              type="button"
                              onClick={() => { setOwnerFilters([]); setCurrentPage(1); }}
                              title="Clear Assigned to filter"
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                      <SearchableDropdown
                        multiple
                        options={ownerFilterOptions}
                        value={ownerFilters}
                        onChange={(val) => { setOwnerFilters(val); setCurrentPage(1); }}
                        placeholder="Add a value"
                      />
                    </div>

                    {/* Task type card */}
                    <div className={`p-3 rounded-xl border space-y-2 ${typeFilters.length > 0 ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200'}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">Task type</span>
                        {typeFilters.length > 0 && (
                          <button
                            type="button"
                            onClick={() => { setTypeFilters([]); setCurrentPage(1); }}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <SearchableDropdown
                        multiple
                        options={taskTypes}
                        value={typeFilters}
                        onChange={(val) => { setTypeFilters(val); setCurrentPage(1); }}
                        placeholder="Add a value"
                      />
                    </div>

                    {/* Task stage card */}
                    <div className={`p-3 rounded-xl border space-y-2 ${statusFilters.length > 0 ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200'}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">Task stage</span>
                        {statusFilters.length > 0 && (
                          <button
                            type="button"
                            onClick={() => { setStatusFilters([]); setCurrentPage(1); }}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <SearchableDropdown
                        multiple
                        options={taskStatuses}
                        value={statusFilters}
                        onChange={(val) => { setStatusFilters(val); setCurrentPage(1); }}
                        placeholder="Add a value"
                      />
                    </div>

                    {/* Due date card */}
                    <div className={`p-3 rounded-xl border space-y-2 ${dueFilter !== 'ALL' ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200'}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">Due date</span>
                        {dueFilter !== 'ALL' && (
                          <button
                            type="button"
                            onClick={() => { setDueFilter('ALL'); setDueCustomStart(''); setDueCustomEnd(''); setCurrentPage(1); }}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <SearchableDropdown
                        options={DUE_FILTER_OPTIONS}
                        value={dueFilter === 'ALL' ? '' : dueFilter}
                        onChange={(val) => { setDueFilter(val || 'ALL'); setCurrentPage(1); }}
                        emptyOption={{ value: '', label: 'All dates' }}
                        placeholder="Add a value"
                      />
                      {dueFilter === 'CUSTOM' && (
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">From</label>
                            <input
                              type="date"
                              value={dueCustomStart}
                              onChange={(e) => { setDueCustomStart(e.target.value); setCurrentPage(1); }}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 mb-1">To</label>
                            <input
                              type="date"
                              value={dueCustomEnd}
                              onChange={(e) => { setDueCustomEnd(e.target.value); setCurrentPage(1); }}
                              className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900"
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Queue card */}
                    <div className={`p-3 rounded-xl border space-y-2 ${queueFilters.length > 0 ? 'bg-slate-50 border-slate-300' : 'bg-white border-slate-200'}`}>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">Queue</span>
                        {queueFilters.length > 0 && (
                          <button
                            type="button"
                            onClick={() => { setQueueFilters([]); setCurrentPage(1); }}
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <SearchableDropdown
                        multiple
                        options={queueFilterOptions}
                        value={queueFilters}
                        onChange={(val) => { setQueueFilters(val); setCurrentPage(1); }}
                        placeholder="Add a value"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* AND Separator */}
              <div className="flex items-center gap-3">
                <div className="flex-1 border-t border-slate-200" />
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">AND</span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              {/* Association Filter Section */}
              <div className="space-y-2.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Association</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Filter by associated object</p>
                </div>

                {[
                  {
                    key: 'contacts',
                    title: 'Task → Contacts',
                    mode: contactAssocMode,
                    setMode: setContactAssocMode,
                    ids: contactFilterIds,
                    setIds: setContactFilterIds,
                    options: contactAssociationOptions,
                    placeholder: 'Select contacts...'
                  },
                  {
                    key: 'companies',
                    title: 'Task → Companies',
                    mode: companyAssocMode,
                    setMode: setCompanyAssocMode,
                    ids: companyFilterIds,
                    setIds: setCompanyFilterIds,
                    options: companyAssociationOptions,
                    placeholder: 'Select companies...'
                  },
                  {
                    key: 'deals',
                    title: 'Task → Deals',
                    mode: dealAssocMode,
                    setMode: setDealAssocMode,
                    ids: dealFilterIds,
                    setIds: setDealFilterIds,
                    options: dealAssociationOptions,
                    placeholder: 'Select deals...'
                  }
                ]
                  .filter(cfg => visibleAssocKeys.includes(cfg.key) || cfg.mode !== 'ALL')
                  .map(cfg => (
                    <div key={cfg.key} className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-800">{cfg.title}</span>
                        <button
                          type="button"
                          onClick={() => {
                            cfg.setMode('ALL');
                            cfg.setIds([]);
                            setVisibleAssocKeys(prev => prev.filter(k => k !== cfg.key));
                            setCurrentPage(1);
                          }}
                          title={`Remove ${cfg.title} filter`}
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <SearchableDropdown
                        options={ASSOC_MODE_OPTIONS}
                        value={cfg.mode === 'ALL' ? 'HAS_ANY' : cfg.mode}
                        onChange={(val) => {
                          cfg.setMode(val || 'ALL');
                          if (val !== 'SPECIFIC') cfg.setIds([]);
                          setCurrentPage(1);
                        }}
                        placeholder="Select condition"
                      />
                      {cfg.mode === 'SPECIFIC' && (
                        <SearchableDropdown
                          multiple
                          options={cfg.options}
                          value={cfg.ids}
                          onChange={(val) => { cfg.setIds(val); setCurrentPage(1); }}
                          placeholder={cfg.placeholder}
                        />
                      )}
                    </div>
                  ))}

                {/* + Add Association filter dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => { setShowAddAssocMenu(prev => !prev); setShowAddPropMenu(false); }}
                    className="px-3.5 py-1.5 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add filter</span>
                  </button>
                  {showAddAssocMenu && (
                    <div className="mt-1.5 p-1.5 rounded-xl bg-white border border-slate-200 shadow-lg space-y-0.5 z-20 relative">
                      {[
                        { key: 'contacts', label: 'Associated Contacts', init: () => setContactAssocMode('HAS_ANY') },
                        { key: 'companies', label: 'Associated Companies', init: () => setCompanyAssocMode('HAS_ANY') },
                        { key: 'deals', label: 'Associated Deals', init: () => setDealAssocMode('HAS_ANY') }
                      ].map(opt => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => {
                            if (!visibleAssocKeys.includes(opt.key)) {
                              setVisibleAssocKeys(prev => [...prev, opt.key]);
                              opt.init();
                            }
                            setShowAddAssocMenu(false);
                            setCurrentPage(1);
                          }}
                          className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* AND Separator */}
              <div className="flex items-center gap-3">
                <div className="flex-1 border-t border-slate-200" />
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400">AND</span>
                <div className="flex-1 border-t border-slate-200" />
              </div>

              {/* Additional Task Properties Filters */}
              <div className="space-y-2.5">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Task properties</h3>
                  <p className="text-xs text-slate-500 mt-0.5">Filter by priority, reminder, repeat, or creator</p>
                </div>

                {(visiblePropKeys.includes('priority') || priorityFilters.length > 0) && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">Priority</span>
                      <button
                        type="button"
                        onClick={() => {
                          setPriorityFilters([]);
                          setVisiblePropKeys(prev => prev.filter(k => k !== 'priority'));
                          setCurrentPage(1);
                        }}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <SearchableDropdown
                      multiple
                      options={taskPriorities}
                      value={priorityFilters}
                      onChange={(val) => { setPriorityFilters(val); setCurrentPage(1); }}
                      placeholder="Select priorities..."
                    />
                  </div>
                )}

                {(visiblePropKeys.includes('reminder') || reminderFilter !== 'ALL') && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">Reminder</span>
                      <button
                        type="button"
                        onClick={() => {
                          setReminderFilter('ALL');
                          setVisiblePropKeys(prev => prev.filter(k => k !== 'reminder'));
                          setCurrentPage(1);
                        }}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <SearchableDropdown
                      options={[{ value: 'HAS_REMINDER', label: 'Has any reminder' }, ...REMINDER_OPTIONS]}
                      value={reminderFilter === 'ALL' ? '' : reminderFilter}
                      onChange={(val) => { setReminderFilter(val || 'ALL'); setCurrentPage(1); }}
                      emptyOption={{ value: '', label: 'Any reminder' }}
                      placeholder="Select reminder..."
                    />
                  </div>
                )}

                {(visiblePropKeys.includes('repeat') || repeatFilter !== 'ALL') && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">Set to repeat</span>
                      <button
                        type="button"
                        onClick={() => {
                          setRepeatFilter('ALL');
                          setVisiblePropKeys(prev => prev.filter(k => k !== 'repeat'));
                          setCurrentPage(1);
                        }}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <SearchableDropdown
                      options={[
                        { value: 'REPEATING', label: 'Repeating tasks only' },
                        { value: 'NON_REPEATING', label: 'Non-repeating tasks' }
                      ]}
                      value={repeatFilter === 'ALL' ? '' : repeatFilter}
                      onChange={(val) => { setRepeatFilter(val || 'ALL'); setCurrentPage(1); }}
                      emptyOption={{ value: '', label: 'All tasks' }}
                      placeholder="Select repeat status..."
                    />
                  </div>
                )}

                {(visiblePropKeys.includes('creator') || creatorFilters.length > 0) && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">Created by</span>
                      <button
                        type="button"
                        onClick={() => {
                          setCreatorFilters([]);
                          setVisiblePropKeys(prev => prev.filter(k => k !== 'creator'));
                          setCurrentPage(1);
                        }}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <SearchableDropdown
                      multiple
                      options={creatorFilterOptions}
                      value={creatorFilters}
                      onChange={(val) => { setCreatorFilters(val); setCurrentPage(1); }}
                      placeholder="Select creator(s)..."
                    />
                  </div>
                )}

                {(visiblePropKeys.includes('handler') || handlerFilters.length > 0) && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-800">Deal Handled By</span>
                      <button
                        type="button"
                        onClick={() => {
                          setHandlerFilters([]);
                          setVisiblePropKeys(prev => prev.filter(k => k !== 'handler'));
                          setCurrentPage(1);
                        }}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <SearchableDropdown
                      multiple
                      options={handlerFilterOptions}
                      value={handlerFilters}
                      onChange={(val) => { setHandlerFilters(val); setCurrentPage(1); }}
                      placeholder="Select deal handler(s)..."
                    />
                  </div>
                )}

                {/* + Add Property filter dropdown */}
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => { setShowAddPropMenu(prev => !prev); setShowAddAssocMenu(false); }}
                    className="px-3.5 py-1.5 rounded-full border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add filter</span>
                  </button>
                  {showAddPropMenu && (
                    <div className="mt-1.5 p-1.5 rounded-xl bg-white border border-slate-200 shadow-lg space-y-0.5 z-20 relative">
                      {[
                        { key: 'handler', label: 'Deal Handled By' },
                        { key: 'priority', label: 'Priority' },
                        { key: 'reminder', label: 'Reminder' },
                        { key: 'repeat', label: 'Set to repeat' },
                        { key: 'creator', label: 'Created by' }
                      ].map(opt => (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => {
                            if (!visiblePropKeys.includes(opt.key)) {
                              setVisiblePropKeys(prev => [...prev, opt.key]);
                            }
                            setShowAddPropMenu(false);
                          }}
                          className="w-full text-left px-3 py-2 rounded-lg hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 shrink-0">
              <span className="text-xs font-bold text-slate-600">
                {filteredTasks.length} of {tasks.length} tasks
              </span>
              <div className="flex items-center gap-2">
                {isFiltered && (
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="px-3.5 py-2 rounded-full bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Clear all
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsFiltersDrawerOpen(false)}
                  className="px-5 py-2 rounded-full bg-[#00A389] hover:bg-[#008f77] text-white text-xs font-bold cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Clickable Deal / Contact Quick Preview Modal */}
      {recordPreview && createPortal(
        <div
          className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-slate-950/40 backdrop-blur-xs animate-fade-in"
          onClick={() => setRecordPreview(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between pb-3 border-b border-slate-100 gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
                  recordPreview.type === 'deal' ? 'bg-emerald-100 text-emerald-700' : 'bg-blue-100 text-blue-700'
                }`}>
                  {recordPreview.type === 'deal' ? <Briefcase className="w-5 h-5" /> : <Users className="w-5 h-5" />}
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                    {recordPreview.type === 'deal' ? 'Associated Deal' : 'Associated Contact'}
                  </div>
                  <h3 className="font-extrabold text-sm sm:text-base text-slate-900 truncate">
                    {recordPreview.type === 'deal' ? recordPreview.data.dealname : recordPreview.data.name}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRecordPreview(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {recordPreview.type === 'deal' ? (
              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Deal Stage</div>
                    <div className="font-extrabold text-slate-900 mt-1">
                      {(() => {
                        const p = pipelines.find(pl => String(pl.id) === String(recordPreview.data.pipeline));
                        const s = p?.stages?.find(st => String(st.id) === String(recordPreview.data.dealstage));
                        return s?.label || recordPreview.data.dealstage || 'Unknown';
                      })()}
                    </div>
                  </div>
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Amount</div>
                    <div className="font-extrabold text-emerald-700 mt-1">
                      ${Number(recordPreview.data.amount || 0).toLocaleString()}
                    </div>
                  </div>
                </div>
                {getHandlerNames(recordPreview.data.handlerUserIds).length > 0 && (
                  <div className="p-3 rounded-2xl bg-purple-50/70 border border-purple-200">
                    <div className="text-[10px] font-bold uppercase text-purple-700">Deal Handled By</div>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {getHandlerNames(recordPreview.data.handlerUserIds).join(', ')}
                    </div>
                  </div>
                )}
                {recordPreview.data.platformThreadUrl && (
                  <a
                    href={recordPreview.data.platformThreadUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full px-4 py-2.5 rounded-2xl bg-[#00A389] hover:bg-[#008f77] text-white font-extrabold text-xs flex items-center justify-center gap-2 transition-colors"
                  >
                    <span>Open Upwork / Platform Thread</span>
                    <ExternalLink className="w-4 h-4" />
                  </a>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase text-slate-400">Email</div>
                    <div className="font-bold text-slate-900 truncate mt-0.5">{recordPreview.data.email || '—'}</div>
                  </div>
                  {recordPreview.data.email && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(recordPreview.data.email).catch(() => {});
                        setCopiedPreviewKey('email');
                        setTimeout(() => setCopiedPreviewKey(''), 1500);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-bold text-[11px] text-blue-600 cursor-pointer shrink-0 inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      <span>{copiedPreviewKey === 'email' ? 'Copied!' : 'Copy'}</span>
                    </button>
                  )}
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Phone</div>
                  <div className="font-bold text-slate-900 mt-0.5">{recordPreview.data.phone || '—'}</div>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Guided "Start Tasks" Focus Mode Player */}
      <TaskFocusModal
        isOpen={isFocusOpen}
        onClose={() => setIsFocusOpen(false)}
        queueTasks={focusQueueTasks}
        currentIndex={focusIndex}
        onSelectIndex={setFocusIndex}
        getOwnerLabel={getOwnerLabel}
        getHandlerNames={getHandlerNames}
        pipelines={pipelines}
        onCompleteTask={handleToggleComplete}
        onSnoozeTask={handleQuickSnooze}
        onSaveNotes={handleSaveFocusNotes}
        canEdit={canEdit}
      />

      {/* Portaled Row Quick Snooze Popover (Avoids stretching/clipping sticky Actions column) */}
      {snoozeMenu && createPortal(
        <div
          ref={snoozeMenuRef}
          style={{
            position: 'fixed',
            left: snoozeMenu.left,
            top: snoozeMenu.top,
            bottom: snoozeMenu.bottom
          }}
          className="z-[10050] w-44 bg-white border border-slate-200 rounded-xl shadow-2xl p-1.5 flex flex-col gap-0.5"
        >
          <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
            Reschedule to
          </div>
          {[
            { key: 'IN_1_HOUR', label: 'In 1 hour' },
            { key: 'IN_3_HOURS', label: 'In 3 hours' },
            { key: 'TOMORROW', label: 'Tomorrow 8:00 AM' },
            { key: 'IN_2_BD', label: 'In 2 business days' }
          ].map(s => (
            <button
              key={s.key}
              type="button"
              onClick={() => handleQuickSnooze(snoozeMenu.task, s.key)}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-amber-50 text-xs font-bold text-slate-700 hover:text-amber-800 cursor-pointer transition-colors"
            >
              {s.label}
            </button>
          ))}
        </div>,
        document.body
      )}
      {/* Sales Action & Error Toast Bar (Completion Undo + 1-Click Follow-up + Error Alerts) */}
      {actionFeedback && createPortal(
        <div
          className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[10060] max-w-[92vw] sm:max-w-lg rounded-2xl border shadow-2xl px-4 py-3 flex items-center gap-3 animate-fade-in ${
            actionFeedback.kind === 'error'
              ? 'bg-rose-950 text-white border-rose-700'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {actionFeedback.kind === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0" />
          ) : actionFeedback.kind === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <Clock className="w-4 h-4 text-amber-300 shrink-0" />
          )}
          <div className="min-w-0 flex-1">
            <div className="text-xs font-extrabold truncate">{actionFeedback.title}</div>
            {actionFeedback.subtitle && (
              <div className={`text-[11px] truncate ${actionFeedback.kind === 'error' ? 'text-rose-200' : 'text-slate-300'}`}>
                {actionFeedback.subtitle}
              </div>
            )}
          </div>
          {actionFeedback.task && actionFeedback.task.status === 'COMPLETED' && canCreate && (
            <button
              type="button"
              onClick={() => openFollowUpFromTask(actionFeedback.task)}
              className="px-2.5 py-1 rounded-xl bg-[#00A389] hover:bg-[#008f77] text-white text-[11px] font-extrabold shrink-0 cursor-pointer transition-colors"
            >
              + Follow-up
            </button>
          )}
          {actionFeedback.task && actionFeedback.undoStatus && canEdit && (
            <button
              type="button"
              onClick={() => {
                const { task: targetTask, undoStatus } = actionFeedback;
                setActionFeedback(null);
                handleToggleComplete(targetTask, undoStatus);
              }}
              className="px-2.5 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-white text-[11px] font-extrabold shrink-0 cursor-pointer transition-colors"
            >
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
            title="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>,
        document.body
      )}
    </div>
  );
}
