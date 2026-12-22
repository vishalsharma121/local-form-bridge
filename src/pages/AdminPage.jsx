import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Sidebar from '../components/dashboard/Sidebar';
import Header from '../components/dashboard/Header';
import OverviewView from '../components/dashboard/OverviewView';
import ContactsView from '../components/dashboard/ContactsView';
import CompaniesView from '../components/dashboard/CompaniesView';
import DealsView from '../components/dashboard/DealsView';
import TasksView from '../components/dashboard/TasksView';
import SettingsView from '../components/dashboard/SettingsView';
import ErrorLogsView from '../components/dashboard/ErrorLogsView';
import RetryQueueView from '../components/dashboard/RetryQueueView';
import ActivityFeedView from '../components/dashboard/ActivityFeedView';
import TeamMembersView from '../components/dashboard/TeamMembersView';
import AccessRestrictedView from '../components/dashboard/AccessRestrictedView';
import LoginModal from '../components/LoginModal';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { filterByDateRange } from '../utils/dateFilterUtils';

function AdminDashboardContent() {
  const { user, loading: authLoading, getAuthHeaders, logout, isSuperAdmin, can } = useAuth();

  // Data states
  const [contacts, setContacts] = useState([]);
  const [companies, setCompanies] = useState([]);
  const [deals, setDeals] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [taskQueues, setTaskQueues] = useState([]);
  const [taskTemplates, setTaskTemplates] = useState([]);
  const [pipelines, setPipelines] = useState([]);
  const [errorLogs, setErrorLogs] = useState([]);
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // Live Auto-Sync states
  const [autoSync, setAutoSync] = useState(true);
  const [countdown, setCountdown] = useState(60);
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const [syncSuccess, setSyncSuccess] = useState(false);

  // Date Range Filter State
  const [dateRange, setDateRangeState] = useState(() => sessionStorage.getItem('date_range') || 'all');
  const [customStart, setCustomStartState] = useState(() => sessionStorage.getItem('custom_start') || '');
  const [customEnd, setCustomEndState] = useState(() => sessionStorage.getItem('custom_end') || '');

  const setDateRange = (val) => {
    sessionStorage.setItem('date_range', val);
    setDateRangeState(val);
  };

  const setCustomStart = (val) => {
    sessionStorage.setItem('custom_start', val);
    setCustomStartState(val);
  };

  const setCustomEnd = (val) => {
    sessionStorage.setItem('custom_end', val);
    setCustomEndState(val);
  };

  // Filtered Datasets
  const filteredContacts = useMemo(() => {
    return filterByDateRange(contacts, 'createdate', dateRange, customStart, customEnd);
  }, [contacts, dateRange, customStart, customEnd]);

  const filteredCompanies = useMemo(() => {
    return filterByDateRange(companies, 'createdate', dateRange, customStart, customEnd);
  }, [companies, dateRange, customStart, customEnd]);

  const filteredDeals = useMemo(() => {
    return filterByDateRange(deals, 'createdate', dateRange, customStart, customEnd);
  }, [deals, dateRange, customStart, customEnd]);

  const filteredErrorLogs = useMemo(() => {
    return filterByDateRange(errorLogs, 'timestamp', dateRange, customStart, customEnd);
  }, [errorLogs, dateRange, customStart, customEnd]);

  const filteredActivities = useMemo(() => {
    return filterByDateRange(activities, 'timestamp', dateRange, customStart, customEnd);
  }, [activities, dateRange, customStart, customEnd]);

  const unresolvedErrorLogsCount = useMemo(() => {
    return (errorLogs || []).filter(log => !log.resolved && log.status !== 'resolved').length;
  }, [errorLogs]);

  // Dashboard layout state
  const [activeTab, setActiveTab] = useState('overview');
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedContact, setSelectedContact] = useState(null);
  const [selectedTask, setSelectedTask] = useState(null);
  const [taskViewTab, setTaskViewTab] = useState('all');
  const [initialLoading, setInitialLoading] = useState(true);
  const [totalContactsCount, setTotalContactsCount] = useState(null);
  const [totalCompaniesCount, setTotalCompaniesCount] = useState(null);
  const [totalDealsCount, setTotalDealsCount] = useState(null);
  const [totalTasksCount, setTotalTasksCount] = useState(null);
  const [contactStats, setContactStats] = useState(null);
  const [contactsRefreshKey, setContactsRefreshKey] = useState(0);

  // Track recently created records (5-min TTL) so HubSpot Search indexing delays never hide them
  const recentContactsRef = useRef(new Map());
  const recentCompaniesRef = useRef(new Map());
  const recentDealsRef = useRef(new Map());
  const recentTasksRef = useRef(new Map());
  const RECENT_TTL_MS = 5 * 60 * 1000;

  const mergeWithRecentRecords = (fetchedList, recentRef) => {
    const now = Date.now();
    const fetchedIds = new Set((fetchedList || []).map(item => String(item.id)));
    const extraItems = [];

    for (const [id, entry] of recentRef.current.entries()) {
      if (fetchedIds.has(id) || now >= entry.expiresAt) {
        // Now present in HubSpot Search response or expired
        recentRef.current.delete(id);
      } else {
        extraItems.push(entry.item);
      }
    }

    return extraItems.length > 0 ? [...extraItems, ...(fetchedList || [])] : (fetchedList || []);
  };

  // LOAD DATA FROM HUBSPOT & ERROR LOG APIs
  const loadContacts = useCallback(async (silent = false) => {
    const canViewContacts = can('view', 'contacts');
    const canAssociateContacts =
      canViewContacts ||
      can('view', 'deals') ||
      can('create', 'deals') ||
      can('edit', 'deals') ||
      can('view', 'companies') ||
      can('create', 'companies') ||
      can('edit', 'companies') ||
      can('view', 'tasks') ||
      can('create', 'tasks') ||
      can('edit', 'tasks');

    if (!canAssociateContacts) {
      setContacts([]);
      return null;
    }
    if (canViewContacts) {
      setError(null);
    }
    try {
      const url = canViewContacts
        ? (silent
          ? '/api/contacts?limit=50&includeStats=true'
          : '/api/contacts?limit=50&includeStats=true&refresh=true')
        : '/api/contacts?scope=association&limit=50';
      const res = await fetch(url, {
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        logout('contacts_401', 'Your account has been deleted or deactivated. Session terminated.');
        throw new Error('Session expired. Please log in again.');
      }
      if (res.status === 403) {
        setContacts([]);
        return null;
      }
      if (!res.ok) throw new Error('Failed to load contacts data');
      const data = await res.json();
      const mergedContacts = mergeWithRecentRecords(data.contacts || [], recentContactsRef);
      setContacts(mergedContacts);
      if (canViewContacts) {
        if (data.total !== undefined) {
          const extraCount = mergedContacts.length - (data.contacts || []).length;
          setTotalContactsCount(data.total + Math.max(0, extraCount));
        }
        if (data.channelStats) setContactStats(data.channelStats);
        setContactsRefreshKey(k => k + 1);
        setLastSyncedAt(new Date().toLocaleTimeString());
      }
      return data;
    } catch (err) {
      if (canViewContacts && !silent) setError(err.message);
      return null;
    }
  }, [getAuthHeaders, logout, can]);

  const loadCompanies = useCallback(async (forceRefresh = false) => {
    const canViewCompanies = can('view', 'companies');
    const canAssociateCompanies =
      canViewCompanies ||
      can('view', 'deals') ||
      can('create', 'deals') ||
      can('edit', 'deals') ||
      can('view', 'contacts') ||
      can('create', 'contacts') ||
      can('edit', 'contacts') ||
      can('view', 'tasks') ||
      can('create', 'tasks') ||
      can('edit', 'tasks');

    if (!canAssociateCompanies) {
      setCompanies([]);
      return null;
    }
    try {
      const url = canViewCompanies
        ? (forceRefresh ? '/api/companies?refresh=true' : '/api/companies')
        : '/api/companies?scope=association';
      const res = await fetch(url, {
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        logout('companies_401', 'Your account has been deleted or deactivated. Session terminated.');
        return null;
      }
      if (res.status === 403) {
        setCompanies([]);
        return null;
      }
      if (res.ok) {
        const data = await res.json();
        const mergedCompanies = mergeWithRecentRecords(data.companies || [], recentCompaniesRef);
        setCompanies(mergedCompanies);
        if (canViewCompanies && data.total !== undefined) {
          const extraCount = mergedCompanies.length - (data.companies || []).length;
          setTotalCompaniesCount(data.total + Math.max(0, extraCount));
        }
        return data;
      }
    } catch (err) {
      console.warn('Failed to load companies:', err);
    }
    return null;
  }, [getAuthHeaders, logout, can]);

  const loadDeals = useCallback(async (forceRefresh = false) => {
    const canViewDeals = can('view', 'deals');
    const canAssociateDeals =
      canViewDeals ||
      can('view', 'tasks') ||
      can('create', 'tasks') ||
      can('edit', 'tasks');

    if (!canAssociateDeals) {
      setDeals([]);
      return null;
    }
    try {
      const url = canViewDeals
        ? (forceRefresh ? '/api/deals?refresh=true' : '/api/deals')
        : '/api/deals?scope=association';
      const res = await fetch(url, {
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        logout('deals_401', 'Your account has been deleted or deactivated. Session terminated.');
        return null;
      }
      if (res.status === 403) {
        setDeals([]);
        return null;
      }
      if (res.ok) {
        const data = await res.json();
        const mergedDeals = mergeWithRecentRecords(data.deals || [], recentDealsRef);
        setDeals(mergedDeals);
        if (canViewDeals && data.total !== undefined) {
          const extraCount = mergedDeals.length - (data.deals || []).length;
          setTotalDealsCount(isSuperAdmin ? (data.total + Math.max(0, extraCount)) : mergedDeals.length);
        }
        if (data.pipelines) setPipelines(data.pipelines);
        return data;
      }
    } catch (err) {
      console.warn('Failed to load deals:', err);
    }
    return null;
  }, [getAuthHeaders, logout, can, isSuperAdmin]);

  const loadTasks = useCallback(async (forceRefresh = false) => {
    if (!can('view', 'tasks')) {
      setTasks([]);
      return null;
    }
    try {
      const url = forceRefresh ? '/api/tasks?refresh=true' : '/api/tasks';
      const res = await fetch(url, {
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        logout('tasks_401', 'Your account has been deleted or deactivated. Session terminated.');
        return null;
      }
      if (res.status === 403) {
        setTasks([]);
        return null;
      }
      if (res.ok) {
        const data = await res.json();
        const mergedTasks = mergeWithRecentRecords(data.tasks || [], recentTasksRef);
        setTasks(mergedTasks);
        if (Array.isArray(data.queues)) setTaskQueues(data.queues);
        if (Array.isArray(data.templates)) setTaskTemplates(data.templates);
        if (data.total !== undefined) {
          const extraCount = mergedTasks.length - (data.tasks || []).length;
          setTotalTasksCount(data.total + Math.max(0, extraCount));
        }
        return data;
      }
    } catch (err) {
      console.warn('Failed to load tasks:', err);
    }
    return null;
  }, [getAuthHeaders, logout, can]);

  const loadErrorLogs = useCallback(async () => {
    if (!can('view', 'logs')) {
      setErrorLogs([]);
      return null;
    }
    try {
      const res = await fetch('/api/sync-errors', {
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        logout('logs_401', 'Your account has been deleted or deactivated. Session terminated.');
        return null;
      }
      if (res.status === 403) {
        setErrorLogs([]);
        return null;
      }
      if (res.ok) {
        const data = await res.json();
        setErrorLogs(data.logs || []);
        return data;
      }
    } catch (err) {
      console.warn('Failed to load error logs:', err);
    }
    return null;
  }, [getAuthHeaders, logout, can]);

  const clearErrorLogsAPI = useCallback(async () => {
    try {
      const res = await fetch('/api/sync-errors', {
        method: 'DELETE',
        headers: getAuthHeaders(),
      });
      if (res.ok) {
        setErrorLogs([]);
      }
    } catch (err) {
      console.error('Failed to clear error logs:', err);
    }
  }, [getAuthHeaders]);

  const loadActivityLogs = useCallback(async (force = false) => {
    if (!can('view', 'activity')) {
      setActivities([]);
      return null;
    }
    try {
      const url = force ? '/api/sync-activity?force=true' : '/api/sync-activity';
      const res = await fetch(url, {
        headers: getAuthHeaders(),
      });
      if (res.status === 401) {
        logout('activity_401', 'Your account has been deleted or deactivated. Session terminated.');
        return null;
      }
      if (res.status === 403) {
        setActivities([]);
        return null;
      }
      if (res.ok) {
        const data = await res.json();
        setActivities(data.activities || data.logs || []);
        return data;
      }
    } catch (err) {
      console.warn('Failed to load activity logs:', err);
    }
    return null;
  }, [getAuthHeaders, logout, can]);

  const clearActivityLogsAPI = useCallback(async () => {
    const res = await fetch('/api/sync-activity', {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Failed to clear activity history.');
    }
    setActivities([]);
    return true;
  }, [getAuthHeaders]);

  const prependUniqueRecord = (list, item) => {
    if (!item || !item.id) return list;
    const idStr = String(item.id);
    return [item, ...list.filter(existing => String(existing.id) !== idStr)];
  };

  // Instant optimistic UI insert + deferred HubSpot search index reconciliation
  const handleOptimisticContactCreated = useCallback((newContact) => {
    if (newContact && newContact.id) {
      recentContactsRef.current.set(String(newContact.id), {
        item: newContact,
        expiresAt: Date.now() + RECENT_TTL_MS
      });
      setContacts(prev => prependUniqueRecord(prev, newContact));
      setTotalContactsCount(prev => (typeof prev === 'number' ? prev + 1 : prev));
    }
    loadActivityLogs();
    setTimeout(() => {
      loadContacts(false);
      loadActivityLogs();
    }, 3500);
  }, [loadContacts, loadActivityLogs]);

  const handleOptimisticCompanyCreated = useCallback((newCompany) => {
    if (newCompany && newCompany.id) {
      recentCompaniesRef.current.set(String(newCompany.id), {
        item: newCompany,
        expiresAt: Date.now() + RECENT_TTL_MS
      });
      setCompanies(prev => prependUniqueRecord(prev, newCompany));
      setTotalCompaniesCount(prev => (typeof prev === 'number' ? prev + 1 : prev));
    }
    loadActivityLogs();
    setTimeout(() => {
      loadCompanies(true);
      loadActivityLogs();
    }, 3500);
  }, [loadCompanies, loadActivityLogs]);

  const handleOptimisticDealCreated = useCallback((newDeal) => {
    if (newDeal && newDeal.id) {
      recentDealsRef.current.set(String(newDeal.id), {
        item: newDeal,
        expiresAt: Date.now() + RECENT_TTL_MS
      });
      setDeals(prev => prependUniqueRecord(prev, newDeal));
      setTotalDealsCount(prev => (typeof prev === 'number' ? prev + 1 : prev));
    }
    loadActivityLogs();
    setTimeout(() => {
      loadDeals(true);
      loadActivityLogs();
    }, 3500);
  }, [loadDeals, loadActivityLogs]);

  const handleOptimisticContactDeleted = useCallback((contactId) => {
    if (!contactId) return;
    recentContactsRef.current.delete(String(contactId));
    setContacts(prev => prev.filter(c => String(c.id) !== String(contactId)));
    setTotalContactsCount(prev => (typeof prev === 'number' && prev > 0 ? prev - 1 : prev));
  }, []);

  const handleOptimisticCompanyDeleted = useCallback((companyId) => {
    if (!companyId) return;
    recentCompaniesRef.current.delete(String(companyId));
    setCompanies(prev => prev.filter(c => String(c.id) !== String(companyId)));
    setTotalCompaniesCount(prev => (typeof prev === 'number' && prev > 0 ? prev - 1 : prev));
  }, []);

  const handleOptimisticDealDeleted = useCallback((dealId) => {
    if (!dealId) return;
    recentDealsRef.current.delete(String(dealId));
    setDeals(prev => prev.filter(d => String(d.id) !== String(dealId)));
    setTotalDealsCount(prev => (typeof prev === 'number' && prev > 0 ? prev - 1 : prev));
  }, []);

  const handleOptimisticTaskCreated = useCallback((newTask) => {
    if (newTask && newTask.id) {
      recentTasksRef.current.set(String(newTask.id), {
        item: newTask,
        expiresAt: Date.now() + RECENT_TTL_MS
      });
      setTasks(prev => prependUniqueRecord(prev, newTask));
      setTotalTasksCount(prev => (typeof prev === 'number' ? prev + 1 : prev));
    }
    loadActivityLogs();
    setTimeout(() => {
      loadTasks(true);
      loadActivityLogs();
    }, 3500);
  }, [loadTasks, loadActivityLogs]);

  const handleOptimisticTaskDeleted = useCallback((taskId) => {
    if (!taskId) return;
    recentTasksRef.current.delete(String(taskId));
    setTasks(prev => prev.filter(t => String(t.id) !== String(taskId)));
    setTotalTasksCount(prev => (typeof prev === 'number' && prev > 0 ? prev - 1 : prev));
  }, []);

  const handleQuickCompleteTask = useCallback(async (taskObj) => {
    if (!taskObj || !can('edit', 'tasks')) return;
    const prevStatus = taskObj.status;
    setTasks(prev => prev.map(item => (item.id === taskObj.id ? { ...item, status: 'COMPLETED' } : item)));
    if (selectedTask?.id === taskObj.id) {
      setSelectedTask(prev => (prev ? { ...prev, status: 'COMPLETED' } : prev));
    }
    try {
      const res = await fetch('/api/tasks', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({ id: taskObj.id, status: 'COMPLETED' })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to complete task');
      if (data.formattedTask) {
        setTasks(prev => {
          const updated = prev.map(item => (item.id === taskObj.id ? data.formattedTask : item));
          if (data.nextRecurringTask && !updated.some(item => item.id === data.nextRecurringTask.id)) {
            return [data.nextRecurringTask, ...updated];
          }
          return updated;
        });
      }
    } catch {
      setTasks(prev => prev.map(item => (item.id === taskObj.id ? { ...item, status: prevStatus } : item)));
    }
  }, [can, getAuthHeaders, selectedTask?.id]);

  const triggerAutoRetry = useCallback(async () => {
    if (!can('view', 'retry')) return;
    try {
      const res = await fetch('/api/cron-auto-retry', {
        headers: getAuthHeaders()
      });
      if (res.ok) {
        const data = await res.json();
        if (data.processed > 0) {
          loadErrorLogs();
          loadActivityLogs();
        }
      }
    } catch (err) {
      console.warn('Auto-retry trigger error:', err);
    }
  }, [getAuthHeaders, can, loadErrorLogs, loadActivityLogs]);

  const loadAllData = useCallback(async (silent = false, forceReconcile = false) => {
    if (!silent) setLoading(true);
    try {
      // Stagger primary CRM directories ahead of secondary logs/reconciliation to avoid HubSpot 429 burst limits
      await Promise.allSettled([
        loadContacts(silent),
        loadDeals(!silent || forceReconcile),
        loadTasks(!silent || forceReconcile)
      ]);
      await Promise.allSettled([
        loadCompanies(),
        loadErrorLogs(),
        loadActivityLogs(forceReconcile)
      ]);
    } catch (err) {
      console.warn('Sync load error:', err);
    } finally {
      if (!silent) setLoading(false);
      setInitialLoading(false);
    }
  }, [loadContacts, loadCompanies, loadDeals, loadTasks, loadErrorLogs, loadActivityLogs]);

  const pollCountRef = useRef(0);

  // Initial load when user logs in
  useEffect(() => {
    if (!user) return;
    loadAllData(false);
    triggerAutoRetry();
  }, [user, loadAllData, triggerAutoRetry]);

  // Refresh Activity Feed whenever user switches directly to Activity Feed tab
  useEffect(() => {
    if (!user || activeTab !== 'activity-feed') return;
    loadActivityLogs();
  }, [user, activeTab, loadActivityLogs]);

  // LIVE AUTO-SYNC COUNTDOWN (Optimized 60-second gentle polling to prevent API saturation)
  useEffect(() => {
    if (!user || !autoSync) return;

    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          loadAllData(true);
          pollCountRef.current += 1;
          if (pollCountRef.current % 3 === 0) {
            triggerAutoRetry();
          }
          return 60;
        }
        return prev - 1;
      });
    }, 1000);

    let lastFocusSyncTime = Date.now();
    const handleFocus = () => {
      const now = Date.now();
      // Only refresh on window focus if at least 45 seconds have passed
      if (now - lastFocusSyncTime > 45000) {
        lastFocusSyncTime = now;
        loadAllData(true);
        triggerAutoRetry();
        setCountdown(60);
      }
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', handleFocus);
    };
  }, [user, autoSync, loadAllData, triggerAutoRetry]);

  const handleManualRefresh = async () => {
    setSyncSuccess(false);
    loadAllData(false, true); // forceReconcile = true to immediately catch any HubSpot edits
    setCountdown(60);
    setTimeout(() => {
      setSyncSuccess(true);
      setTimeout(() => setSyncSuccess(false), 2500);
    }, 400);
  };

  // Export CSV Helper
  const handleExportCSV = (dataList = contacts, filename = 'hubspot-export.csv') => {
    if (!dataList || dataList.length === 0) return;

    const headers = Object.keys(dataList[0] || {}).join(',');
    const rows = dataList.map((item) =>
      Object.values(item)
        .map((val) => `"${String(val || '').replace(/"/g, '""')}"`)
        .join(',')
    );

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers, ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', filename);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Auth loading state
  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f4f6fa] flex items-center justify-center p-4 font-sans antialiased">
        <div className="bg-white/80 backdrop-blur-md rounded-3xl p-8 border border-slate-200/80 shadow-[0_4px_25px_rgba(0,0,0,0.03)] flex flex-col items-center gap-4 max-w-xs w-full animate-fade-in">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-[#F7941D] to-[#EE3124] text-white flex items-center justify-center shadow-md shadow-orange-500/20">
            <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin" />
          </div>
          <div className="text-center space-y-1">
            <h3 className="font-extrabold text-sm text-slate-900">StarkEdge Bridge</h3>
            <p className="text-xs text-slate-500 font-medium">Verifying session credentials...</p>
          </div>
        </div>
      </div>
    );
  }

  // Unauthenticated user -> Show Login Modal
  if (!user) {
    return <LoginModal />;
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#f4f6fa] text-slate-800 flex flex-col lg:flex-row gap-0 lg:gap-5 font-sans transition-colors antialiased selection:bg-[#EE3124]/10 selection:text-[#EE3124]">
      {/* Sidebar navigation */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        contactsCount={totalContactsCount !== null ? totalContactsCount : filteredContacts.length}
        companiesCount={totalCompaniesCount !== null ? totalCompaniesCount : filteredCompanies.length}
        dealsCount={!isSuperAdmin ? filteredDeals.length : (totalDealsCount !== null ? totalDealsCount : filteredDeals.length)}
        tasksCount={totalTasksCount !== null ? totalTasksCount : tasks.length}
        errorLogsCount={unresolvedErrorLogsCount}
        retryQueueCount={unresolvedErrorLogsCount}
        onLogout={logout}
        isMobileOpen={isMobileOpen}
        setIsMobileOpen={setIsMobileOpen}
        initialLoading={initialLoading}
      />

      {/* Main Content Area */}
      <div className={`flex-1 flex flex-col min-w-0 ${
        activeTab === 'overview'
          ? 'lg:h-[calc(100vh-2.5rem)] lg:my-5 lg:mr-0 overflow-y-auto pr-2'
          : activeTab === 'settings'
          ? 'lg:h-[calc(100vh-2.5rem)] lg:my-5 lg:mr-5 overflow-y-auto pr-1.5' 
          : 'lg:h-[calc(100vh-2.5rem)] lg:my-5 lg:mr-5 overflow-hidden'
      }`}>
        <Header
          activeTab={activeTab}
          onRefresh={handleManualRefresh}
          loading={loading}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          onLogout={logout}
          setIsMobileOpen={setIsMobileOpen}
          autoSync={autoSync}
          setAutoSync={setAutoSync}
          countdown={countdown}
          lastSyncedAt={lastSyncedAt}
          syncSuccess={syncSuccess}
          dateRange={dateRange}
          setDateRange={setDateRange}
          customStart={customStart}
          setCustomStart={setCustomStart}
          customEnd={customEnd}
          setCustomEnd={setCustomEnd}
          user={user}
          tasks={can('view', 'tasks') ? tasks : []}
          canEditTasks={can('edit', 'tasks')}
          onOpenTasks={(tab = 'all') => {
            setTaskViewTab(tab || 'all');
            setActiveTab('tasks');
          }}
          onSelectTask={(taskObj) => {
            setSelectedTask(taskObj);
            setActiveTab('tasks');
          }}
          onCompleteTask={handleQuickCompleteTask}
        />

        {/* Dynamic View Body */}
        <main className={`flex-1 px-4 sm:px-6 pt-4 sm:pt-6 pb-0 lg:pt-3 lg:pb-0 lg:px-0 w-full min-h-0 flex flex-col ${
          activeTab === 'settings' || activeTab === 'overview'
            ? 'overflow-visible' 
            : 'overflow-hidden'
        }`}>
          {activeTab === 'overview' && (
            <OverviewView
              contacts={filteredContacts}
              companies={filteredCompanies}
              deals={filteredDeals}
              tasks={tasks}
              pipelines={pipelines}
              totalContactsCount={totalContactsCount}
              totalCompaniesCount={totalCompaniesCount}
              totalDealsCount={!isSuperAdmin ? filteredDeals.length : totalDealsCount}
              contactStats={contactStats}
              errorLogs={filteredErrorLogs}
              activities={filteredActivities}
              loading={loading}
              initialLoading={initialLoading}
              error={error}
              onNavigate={(tab) => setActiveTab(tab)}
              onExportCSV={handleExportCSV}
              onSelectContact={(c) => {
                setSelectedContact(c);
                setActiveTab('contacts');
              }}
            />
          )}

          {activeTab === 'contacts' && (
            can('view', 'contacts') ? (
              <ContactsView
                contacts={filteredContacts}
                allContacts={contacts}
                totalContactsCount={totalContactsCount}
                dateRange={dateRange}
                customStart={customStart}
                customEnd={customEnd}
                refreshTrigger={contactsRefreshKey}
                companies={companies}
                deals={deals}
                pipelines={pipelines}
                loading={loading}
                error={error}
                searchQuery={searchQuery}
                setSearchQuery={setSearchQuery}
                onExportCSV={handleExportCSV}
                selectedContact={selectedContact}
                setSelectedContact={setSelectedContact}
                onRefreshContacts={() => loadContacts(false)}
                onRefreshCompanies={() => loadCompanies(true)}
                onRefreshDeals={() => loadDeals(true)}
                onContactCreated={handleOptimisticContactCreated}
                onContactDeleted={handleOptimisticContactDeleted}
                onCompanyCreated={handleOptimisticCompanyCreated}
                onDealCreated={handleOptimisticDealCreated}
              />
            ) : (
              <AccessRestrictedView
                title="Contacts Access Restricted"
                moduleName="Contacts"
                onBack={() => setActiveTab('overview')}
              />
            )
          )}

          {activeTab === 'companies' && (
            can('view', 'companies') ? (
              <CompaniesView
                companies={filteredCompanies}
                loading={loading}
                error={error}
                onRefreshCompanies={() => loadCompanies(true)}
                onCompanyCreated={handleOptimisticCompanyCreated}
                onCompanyDeleted={handleOptimisticCompanyDeleted}
              />
            ) : (
              <AccessRestrictedView
                title="Companies Access Restricted"
                moduleName="Companies"
                onBack={() => setActiveTab('overview')}
              />
            )
          )}

          {activeTab === 'deals' && (
            can('view', 'deals') ? (
              <DealsView
                deals={filteredDeals}
                setDeals={setDeals}
                pipelines={pipelines}
                loading={loading}
                error={error}
                contacts={contacts}
                companies={companies}
                onRefreshDeals={() => loadDeals(true)}
                onRefreshContacts={() => loadContacts(false)}
                onRefreshCompanies={() => loadCompanies(true)}
                onDealCreated={handleOptimisticDealCreated}
                onDealDeleted={handleOptimisticDealDeleted}
                onCompanyCreated={handleOptimisticCompanyCreated}
                onContactCreated={handleOptimisticContactCreated}
              />
            ) : (
              <AccessRestrictedView
                title="Deals Access Restricted"
                moduleName="Deals & Pipelines"
                onBack={() => setActiveTab('overview')}
              />
            )
          )}

          {activeTab === 'tasks' && (
            can('view', 'tasks') ? (
              <TasksView
                tasks={tasks}
                setTasks={setTasks}
                queues={taskQueues}
                templates={taskTemplates}
                contacts={contacts}
                companies={companies}
                deals={deals}
                pipelines={pipelines}
                loading={loading}
                error={error}
                globalSearchQuery={searchQuery}
                dateRange={dateRange}
                customStart={customStart}
                customEnd={customEnd}
                selectedTask={selectedTask}
                setSelectedTask={setSelectedTask}
                viewTab={taskViewTab}
                setViewTab={setTaskViewTab}
                onRefreshTasks={() => loadTasks(true)}
                onTaskCreated={handleOptimisticTaskCreated}
                onTaskDeleted={handleOptimisticTaskDeleted}
                onTemplatesSaved={setTaskTemplates}
              />
            ) : (
              <AccessRestrictedView
                title="Tasks Access Restricted"
                moduleName="Tasks & Follow-ups"
                onBack={() => setActiveTab('overview')}
              />
            )
          )}

          {activeTab === 'error-logs' && (
            can('view', 'logs') ? (
              <ErrorLogsView
                errorLogs={filteredErrorLogs}
                loading={loading}
                error={error}
                onRefreshLogs={() => loadErrorLogs()}
                onClearLogs={clearErrorLogsAPI}
              />
            ) : (
              <AccessRestrictedView
                title="Error Logs Access Restricted"
                moduleName="Sync Error Logs"
                onBack={() => setActiveTab('overview')}
              />
            )
          )}

          {activeTab === 'retry-queue' && (
            can('view', 'retry') ? (
              <RetryQueueView
                errorLogs={filteredErrorLogs}
                loading={loading}
                onRefreshLogs={() => loadErrorLogs()}
              />
            ) : (
              <AccessRestrictedView
                title="Retry Queue Access Restricted"
                moduleName="Retry Queue"
                onBack={() => setActiveTab('overview')}
              />
            )
          )}

          {activeTab === 'activity-feed' && (
            can('view', 'activity') ? (
              <ActivityFeedView
                activities={filteredActivities}
                loading={loading}
                error={error}
                onRefreshActivities={() => loadActivityLogs()}
                onClearActivities={clearActivityLogsAPI}
              />
            ) : (
              <AccessRestrictedView
                title="Activity Feed Access Restricted"
                moduleName="Activity & Audit Logs"
                onBack={() => setActiveTab('overview')}
              />
            )
          )}

          {activeTab === 'team-members' && isSuperAdmin && (
            <TeamMembersView />
          )}

          {activeTab === 'settings' && isSuperAdmin && (
            <SettingsView
              onLogout={logout}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function AdminPage() {
  return (
    <AuthProvider>
      <AdminDashboardContent />
    </AuthProvider>
  );
}