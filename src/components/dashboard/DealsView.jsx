import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { getSourceBadge, getCreatorBadge, getNormalizedSource } from './ContactsView';
import {
  Briefcase,
  Search,
  Plus,
  Filter,
  Building2,
  CheckCircle2,
  X,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Trash2,
  AlertTriangle,
  Check,
  Users,
  Mail,
  UserCheck,
  UserPlus,
  Loader2,
  Globe,
  Calendar,
  ExternalLink,
  Info,
  ChevronDown,
  Eye,
  DollarSign,
  Clock,
  Tag,
  ShieldCheck,
  Layers,
  FileText,
  Activity,
  ListTodo,
  RefreshCw,
  User,
  MessageSquare,
  ArrowUpDown,
  RotateCcw,
  Flame,
  LayoutGrid,
  Table2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { resolveStageName } from '../../utils/stageResolver';
import { formatDate, formatTime, formatDateTime } from '../../utils/dateFilterUtils';
import { useTableColumns } from '../../hooks/useTableColumns';
import TableSettingsModal, { TableSettingsButton } from './TableSettingsModal';
import SearchableDropdown from '../common/SearchableDropdown';
import { resolveDealDependentFields, validateDealDependentFields } from '../../utils/dealConditionalRules';
import DealsKanbanBoard from './DealsKanbanBoard';
import { getDealColdStatus } from '../../utils/dealHealth';

const DEAL_TABLE_COLUMNS = [
  { id: 'dealname', label: 'Deal Name', defaultVisible: true, pinned: true, description: 'Deal title and HubSpot Deal ID' },
  { id: 'handled_by', label: 'Handled By', defaultVisible: true, description: 'Assigned sales team members' },
  { id: 'pipeline', label: 'Pipeline', defaultVisible: true, description: 'Sales pipeline name' },
  { id: 'dealstage', label: 'Deal Stage', defaultVisible: true, description: 'Current stage in pipeline' },
  { id: 'amount', label: 'Amount', defaultVisible: true, description: 'Deal revenue amount' },
  { id: 'lead_source', label: 'Lead Source', defaultVisible: true, description: 'Acquisition channel (Upwork, Wix, etc.)' },
  { id: 'sync_origin', label: 'Sync Origin', defaultVisible: true, description: 'Origin platform (Bridge Portal vs HubSpot)' },
  { id: 'created_by', label: 'Created By', defaultVisible: true, description: 'Team member or system creator' },
  { id: 'createdate', label: 'Created Date', defaultVisible: true, description: 'Deal creation date & time' },
  { id: 'closedate', label: 'Close Date', defaultVisible: false, description: 'Projected deal close date' },
  { id: 'hubspot_owner_id', label: 'Deal Owner', defaultVisible: false, description: 'Assigned HubSpot CRM owner' },
  { id: 'dealtype', label: 'Deal Type', defaultVisible: false, description: 'New Business or Existing Business' },
  { id: 'hs_priority', label: 'Priority', defaultVisible: false, description: 'Deal priority level (High, Medium, Low)' },
  { id: 'service_line', label: 'Service Line', defaultVisible: false, description: 'HubSpot Service Line property' },
  { id: 'engagement_type', label: 'Engagement Type', defaultVisible: false, description: 'Fixed Price, Hourly, or Retainer' },
  { id: 'lost_reason_category', label: 'Lost Reason Category', defaultVisible: false, description: 'Categorized Closed Lost reason' },
  { id: 'delivery_date', label: 'Delivery Date', defaultVisible: false, description: 'Client delivery completion date' },
  { id: 'project_start_date', label: 'Project Start Date', defaultVisible: false, description: 'Client delivery start date' }
];

const getDefaultCloseDate = () => {
  const now = new Date();
  const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const yyyy = lastDay.getFullYear();
  const mm = String(lastDay.getMonth() + 1).padStart(2, '0');
  const dd = String(lastDay.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

export default function DealsView({
  deals = [],
  setDeals,
  pipelines = [],
  loading = false,
  error = null,
  globalSearchQuery = '',
  selectedDeal: externalSelectedDeal,
  setSelectedDeal: setExternalSelectedDeal,
  contacts = [],
  companies = [],
  onRefreshDeals,
  onRefreshContacts,
  onRefreshCompanies,
  onRefreshTasks,
  onDealCreated,
  onDealDeleted,
  onCompanyCreated,
  onContactCreated,
  onScheduleFollowUp
}) {
  const { user, getAuthHeaders, can, isSuperAdmin } = useAuth();
  const canCreateTask = can('create', 'tasks');
  const currentUserId = user?.id || user?.userId ? Number(user?.id || user?.userId) : null;
  const canCreate = can('create', 'deals');
  const canEdit = can('edit', 'deals');
  const canDelete = can('delete', 'deals');
  const canEditHandlers = can('editHandlers', 'deals');
  const canCreateContact = can('create', 'contacts');
  const canCreateCompany = can('create', 'companies');
  const {
    visibleColumnIds,
    visibleColumns,
    isSettingsOpen,
    setIsSettingsOpen,
    saveColumns,
    resetColumns,
    isSaving: isSavingColumns
  } = useTableColumns('deals', DEAL_TABLE_COLUMNS);
  const [searchQuery, setSearchQuery] = useState('');
  const [pipelineFilter, setPipelineFilter] = useState('ALL');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [selectedSourceFilter, setSelectedSourceFilter] = useState('ALL');
  const [leadSourceFilter, setLeadSourceFilter] = useState('ALL');
  const [handlerFilter, setHandlerFilter] = useState('ALL');
  const [goingColdOnly, setGoingColdOnly] = useState(false);
  const [viewMode, setViewMode] = useState('table'); // 'table' | 'board'
  const [movingDealId, setMovingDealId] = useState(null);
  const [renderNowMs] = useState(() => Date.now());
  const [sortBy, setSortBy] = useState('newest');
  const [selectedDealIds, setSelectedDealIds] = useState([]);
  const [assignDropdownOpenDealId, setAssignDropdownOpenDealId] = useState(null);
  const [isAssigning, setIsAssigning] = useState(false);
  const [teamMembers, setTeamMembers] = useState([]);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Metadata from HubSpot
  const [owners, setOwners] = useState([]);

  // Resolve default HubSpot owner: logged-in user's matching HubSpot seat first, otherwise Hub Dev (info@starkedge.com)
  const currentUserEmail = (user?.email || '').toLowerCase().trim();
  const defaultOwnerId = useMemo(() => {
    if (!owners || owners.length === 0) return '';
    const emailMatch = currentUserEmail
      ? owners.find(o => (o.email || '').toLowerCase().trim() === currentUserEmail)
      : null;
    if (emailMatch) return String(emailMatch.id);

    const hubDev = owners.find(o =>
      (o.email || '').toLowerCase().trim() === 'info@starkedge.com' ||
      `${o.firstName || ''} ${o.lastName || ''}`.trim().toLowerCase() === 'hub dev' ||
      String(o.id) === '665213'
    );
    return String(hubDev?.id || owners[0].id);
  }, [owners, currentUserEmail]);
  const [dealTypes, setDealTypes] = useState([
    { value: '', label: '-- Select Deal Type --' },
    { value: 'newbusiness', label: 'New Business' },
    { value: 'existingbusiness', label: 'Existing Business' }
  ]);
  const [dealPriorities, setDealPriorities] = useState([
    { value: '', label: '-- Select Priority --' },
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' }
  ]);
  const [dealLeadSources, setDealLeadSources] = useState([
    { value: 'Upwork', label: 'Upwork' },
    { value: 'Cold Email', label: 'Cold Email' },
    { value: 'Wix', label: 'Wix' },
    { value: 'Contra', label: 'Contra' },
    { value: 'Direct', label: 'Direct' },
    { value: 'Dribble', label: 'Dribble' },
    { value: 'Old Client', label: 'Old Client' }
  ]);
  const [dealServiceLines, setDealServiceLines] = useState([
    { value: 'HubSpot', label: 'HubSpot' },
    { value: 'Shopify', label: 'Shopify' },
    { value: 'Wix', label: 'Wix' },
    { value: 'Webflow', label: 'Webflow' },
    { value: 'Squarespace', label: 'Squarespace' },
    { value: 'WordPress', label: 'WordPress' },
    { value: 'Custom Development', label: 'Custom Development' },
    { value: 'Mobile App', label: 'Mobile App' },
    { value: 'SEO and Marketing', label: 'SEO and Marketing' },
    { value: 'Design', label: 'Design' }
  ]);
  const [dealEngagementTypes, setDealEngagementTypes] = useState([
    { value: 'Fixed Price', label: 'Fixed Price' },
    { value: 'Hourly', label: 'Hourly' },
    { value: 'Retainer', label: 'Retainer' }
  ]);
  const [dealLostReasonCategories, setDealLostReasonCategories] = useState([
    { value: 'No Response', label: 'No Response' },
    { value: 'Price', label: 'Price' },
    { value: 'Timing', label: 'Timing' },
    { value: 'Chose Competitor', label: 'Chose Competitor' },
    { value: 'Not a Fit', label: 'Not a Fit' },
    { value: 'Scope Changed', label: 'Scope Changed' }
  ]);

  const ownerDropdownOptions = useMemo(
    () => owners.map(o => ({
      value: String(o.id),
      label: o.name || `${o.firstName || ''} ${o.lastName || ''}`.trim() || o.email || `Owner #${o.id}`,
      sublabel: o.email || ''
    })),
    [owners]
  );

  const clientEmailConfirmedOptions = [
    { value: 'true', label: 'Yes' },
    { value: 'false', label: 'No' }
  ];

  const defaultLeadSourceValue = useMemo(() => {
    const match = (dealLeadSources || []).find(
      s => (s.value || '').toLowerCase() === 'upwork' || (s.label || '').toLowerCase() === 'upwork'
    );
    return match ? match.value : 'Upwork';
  }, [dealLeadSources]);

  useEffect(() => {
    let isMounted = true;
    async function fetchMetadata() {
      try {
        const [ownersRes, propsRes, usersRes] = await Promise.allSettled([
          fetch('/api/hubspot-owners', { headers: getAuthHeaders() }),
          fetch('/api/hubspot-properties', { headers: getAuthHeaders() }),
          fetch(isSuperAdmin ? '/api/users' : '/api/users?scope=directory', { headers: getAuthHeaders() })
        ]);

        if (isMounted && ownersRes.status === 'fulfilled' && ownersRes.value.ok) {
          const data = await ownersRes.value.json();
          if (data.owners && data.owners.length > 0) {
            setOwners(data.owners);
          }
        }

        if (isMounted && propsRes.status === 'fulfilled' && propsRes.value.ok) {
          const propData = await propsRes.value.json();
          if (Array.isArray(propData.dealTypes) && propData.dealTypes.length > 0) {
            setDealTypes(propData.dealTypes);
          }
          if (Array.isArray(propData.dealPriorities) && propData.dealPriorities.length > 0) {
            setDealPriorities(propData.dealPriorities);
          }
          if (Array.isArray(propData.dealLeadSources) && propData.dealLeadSources.length > 0) {
            setDealLeadSources(propData.dealLeadSources);
          }
          if (Array.isArray(propData.dealServiceLines) && propData.dealServiceLines.length > 0) {
            setDealServiceLines(propData.dealServiceLines);
          }
          if (Array.isArray(propData.dealEngagementTypes) && propData.dealEngagementTypes.length > 0) {
            setDealEngagementTypes(propData.dealEngagementTypes);
          }
          if (Array.isArray(propData.dealLostReasonCategories) && propData.dealLostReasonCategories.length > 0) {
            setDealLostReasonCategories(propData.dealLostReasonCategories);
          }
        }

        if (isMounted && usersRes.status === 'fulfilled' && usersRes.value.ok) {
          const uData = await usersRes.value.json();
          if (Array.isArray(uData.users)) {
            setTeamMembers(uData.users.filter(u => u.is_active));
          }
        }
      } catch {
        // Fallbacks remain active
      }
    }
    fetchMetadata();
    return () => { isMounted = false; };
  }, [isSuperAdmin, getAuthHeaders]);

  // Active pipelines from HubSpot API (with fallback if empty, prioritizing Upwork as default)
  const activePipelines = useMemo(() => {
    if (pipelines && pipelines.length > 0) return pipelines;
    return [
      {
        id: '2741596885',
        label: 'Upwork',
        stages: [
          { id: '4657038050', label: 'In Discussion' },
          { id: '4657038051', label: 'Price Shared' },
          { id: '4657038052', label: 'Follow Up 1' },
          { id: '4657038053', label: 'Follow up 2' },
          { id: '4657038054', label: 'Follow up 3' },
          { id: '4657038055', label: 'Closed Won' },
          { id: '4657038056', label: 'Closed Lost' }
        ]
      },
      {
        id: 'default',
        label: 'Sales Pipeline',
        stages: [
          { id: 'appointmentscheduled', label: 'In Discussion' },
          { id: 'qualifiedtobuy', label: 'Price Shared' },
          { id: 'presentationscheduled', label: 'Follow Up 1' },
          { id: 'decisionmakerboughtin', label: 'Follow up 2' },
          { id: 'contractsent', label: 'Follow up 3' },
          { id: 'closedwon', label: 'Closed Won' },
          { id: 'closedlost', label: 'Closed Lost' }
        ]
      }
    ];
  }, [pipelines]);

  // Primary default pipeline is always Upwork
  const defaultUpworkPipeline = useMemo(() => {
    return activePipelines.find(p => p.label?.toLowerCase().includes('upwork') || p.id === '2741596885') || activePipelines[0];
  }, [activePipelines]);

  // Helper to resolve human-readable pipeline label
  const getPipelineLabel = useCallback((pipeId) => {
    if (!pipeId) return 'Sales Pipeline';
    const found = activePipelines.find(p => p.id === pipeId || (p.id === 'default' && pipeId === 'default'));
    if (found) return found.label;
    if (pipeId === 'default') return 'Sales Pipeline';
    return pipeId
      .replace(/^hs-/, '')
      .replace(/-/g, ' ')
      .replace(/\b\w/g, l => l.toUpperCase());
  }, [activePipelines]);

  // Helper to format stage badge with dynamic label and color
  const getStageBadge = (stageId) => {
    const label = resolveStageName(stageId, activePipelines) || 'Unknown';

    const lower = (stageId || '').toLowerCase();
    const labelLower = (label || '').toLowerCase();
    let color = 'bg-blue-50 text-blue-700 border-blue-200 font-bold';

    if (lower.includes('won') || lower.includes('sold') || labelLower.includes('sold') || labelLower.includes('won') || lower.includes('success')) {
      color = 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold';
    } else if (lower.includes('lost') || lower.includes('failed') || lower.includes('closedlost')) {
      color = 'bg-rose-50 text-rose-700 border-rose-200 font-bold';
    } else if (lower.includes('contract') || lower.includes('opportunity') || lower.includes('proposal')) {
      color = 'bg-amber-50 text-amber-700 border-amber-200 font-bold';
    } else if (lower.includes('presentation') || lower.includes('demo') || lower.includes('qualified') || lower.includes('visit')) {
      color = 'bg-purple-50 text-purple-700 border-purple-200 font-bold';
    }

    return (
      <span className={`inline-flex items-center px-3 py-1 rounded-xl text-xs border ${color}`}>
        {label}
      </span>
    );
  };

  const unassignedDealsCount = useMemo(() => {
    return deals.filter(d => !d.assigned_user_id && !d.assigned_to).length;
  }, [deals]);

  // Render Deal Handled By badge (supports single & multiple team members, prioritizing logged-in user as "You")
  const getHandlerBadge = (d) => {
    const rawHandlers = (d.assigned_handlers && d.assigned_handlers.length > 0)
      ? d.assigned_handlers
      : (d.assigned_to
        ? d.assigned_to.split(',').map(name => ({ id: d.assigned_user_id, name: name.trim() })).filter(h => h.name)
        : []);

    if (rawHandlers.length === 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-50 text-amber-800 border border-amber-200/80 text-[11px] font-bold">
          <UserPlus className="w-3 h-3 text-amber-600" />
          <span>Needs Handler</span>
        </span>
      );
    }

    const userEmailLower = (user?.email || '').toLowerCase().trim();
    const userNameLower = (user?.name || '').toLowerCase().trim();
    const isSelfHandler = (h) => Boolean(
      (currentUserId && h.id && Number(h.id) === currentUserId) ||
      (userEmailLower && h.email && h.email.toLowerCase().trim() === userEmailLower) ||
      (userNameLower && h.name && h.name.toLowerCase().trim() === userNameLower)
    );

    const getInitials = (name) => (name || 'User')
      .split(' ')
      .map(n => n[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();

    // Put the logged-in user first when they are one of the deal handlers
    const handlers = [...rawHandlers].sort((a, b) => {
      const aSelf = isSelfHandler(a);
      const bSelf = isSelfHandler(b);
      if (aSelf && !bSelf) return -1;
      if (!aSelf && bSelf) return 1;
      return 0;
    });

    if (handlers.length === 1) {
      const h = handlers[0];
      const self = isSelfHandler(h);
      return (
        <span
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-purple-50 text-purple-900 border border-purple-200/80 shadow-2xs font-extrabold text-xs"
          title={self ? `${h.name} (You)` : h.name}
        >
          <span className="w-5 h-5 rounded-full bg-gradient-to-tr from-purple-600 to-indigo-600 text-white text-[10px] font-black flex items-center justify-center shrink-0">
            {getInitials(h.name)}
          </span>
          <span className="truncate max-w-[120px]">{h.name}</span>
        </span>
      );
    }

    const firstIsSelf = isSelfHandler(handlers[0]);
    const primaryLabel = firstIsSelf ? 'You' : handlers[0].name.split(' ')[0];
    const tooltipText = handlers.map(h => (isSelfHandler(h) ? `${h.name} (You)` : h.name)).join(', ');

    // Multiple handlers badge with stacked avatar bubbles
    return (
      <span
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-xl bg-purple-50 text-purple-900 border border-purple-200/80 shadow-2xs font-extrabold text-xs"
        title={tooltipText}
      >
        <div className="flex -space-x-1.5 overflow-hidden shrink-0">
          {handlers.slice(0, 3).map((h, idx) => (
            <span
              key={h.id || idx}
              className="inline-flex items-center justify-center w-5 h-5 rounded-full ring-1.5 ring-white bg-gradient-to-tr from-purple-600 to-indigo-600 text-white text-[9px] font-black shrink-0"
            >
              {getInitials(h.name)}
            </span>
          ))}
        </div>
        <span className="truncate max-w-[130px]">
          {primaryLabel} +{handlers.length - 1}
        </span>
      </span>
    );
  };

  const [assignStatusMsg, setAssignStatusMsg] = useState(null); // { type: 'success' | 'error', text: string }

  // Toggle deal handler in multi-select mode (Two-Way Sync with HubSpot `deal_handled_by`)
  const handleToggleDealHandler = async (deal, member) => {
    const currentIds = (deal.assigned_user_ids && deal.assigned_user_ids.length > 0)
      ? deal.assigned_user_ids.map(Number)
      : (deal.assigned_user_id ? [Number(deal.assigned_user_id)] : []);

    const memberId = Number(member.id);
    const isCurrentlySelected = currentIds.includes(memberId);

    let nextIds = [];
    if (isCurrentlySelected) {
      nextIds = currentIds.filter(id => id !== memberId);
    } else {
      nextIds = [...currentIds, memberId];
    }

    const nextMembers = teamMembers.filter(m => nextIds.includes(Number(m.id)));
    const nextNames = nextMembers.map(m => m.name).join(', ');
    const nextEmails = nextMembers.map(m => m.email).join(', ');

    // Optimistic in-memory update
    deal.assigned_user_ids = nextIds;
    deal.assigned_user_id = nextIds[0] || null;
    deal.assigned_to = nextNames || null;
    deal.assigned_handlers = nextMembers.map(m => ({ id: m.id, name: m.name, email: m.email }));

    try {
      setIsAssigning(true);
      setAssignStatusMsg(null);
      const res = await fetch('/api/deals', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          action: 'assign',
          dealId: deal.id,
          assignedUserIds: nextIds,
          assignedTo: nextNames || null,
          assignedUserEmail: nextEmails || null
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setAssignStatusMsg({
          type: 'success',
          text: nextIds.length > 0
            ? `Updated handlers for "${deal.dealname}" (${nextNames}) & synced to HubSpot.`
            : `Cleared handlers on "${deal.dealname}" & synced to HubSpot.`
        });
        setTimeout(() => setAssignStatusMsg(null), 3000);
        if (onRefreshDeals) onRefreshDeals();
      } else {
        setAssignStatusMsg({
          type: 'error',
          text: data.error || 'Failed to sync deal handlers to HubSpot.'
        });
      }
    } catch (err) {
      console.error('Failed to toggle deal handler:', err);
      setAssignStatusMsg({ type: 'error', text: err.message || 'Network error while assigning deal.' });
    } finally {
      setIsAssigning(false);
    }
  };

  // Clear all handlers on a deal
  const handleClearAllHandlers = async (dealId) => {
    try {
      setIsAssigning(true);
      setAssignStatusMsg(null);
      const res = await fetch('/api/deals', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          action: 'assign',
          dealId,
          assignedUserIds: [],
          assignedTo: null,
          assignedUserEmail: null
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setAssignStatusMsg({
          type: 'success',
          text: 'Cleared all handlers & synced to HubSpot CRM.'
        });
        setTimeout(() => setAssignStatusMsg(null), 3000);
        if (onRefreshDeals) onRefreshDeals();
      } else {
        setAssignStatusMsg({
          type: 'error',
          text: data.error || 'Failed to clear deal handlers.'
        });
      }
    } catch (err) {
      console.error('Failed to clear handlers:', err);
      setAssignStatusMsg({ type: 'error', text: err.message || 'Network error while clearing handlers.' });
    } finally {
      setIsAssigning(false);
    }
  };

  // Bulk assign selected deals to a team member (Two-Way Sync with HubSpot `deal_handled_by`)
  const handleBulkAssign = async (member) => {
    if (selectedDealIds.length === 0) return;
    try {
      setIsAssigning(true);
      setAssignStatusMsg(null);
      const res = await fetch('/api/deals', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          action: 'assign',
          dealIds: selectedDealIds,
          assignedUserIds: member ? [member.id] : [],
          assignedTo: member ? member.name : null,
          assignedUserEmail: member ? member.email : null
        })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        const count = selectedDealIds.length;
        setSelectedDealIds([]);
        setAssignStatusMsg({
          type: 'success',
          text: member
            ? `Assigned ${count} deal(s) to ${member.name} & synced to HubSpot CRM.`
            : `Cleared handler on ${count} deal(s) & synced to HubSpot CRM.`
        });
        setTimeout(() => setAssignStatusMsg(null), 3500);
        if (onRefreshDeals) onRefreshDeals();
      } else {
        setAssignStatusMsg({
          type: 'error',
          text: data.error || 'Failed to bulk sync deal assignments to HubSpot.'
        });
      }
    } catch (err) {
      console.error('Failed to bulk assign deals:', err);
      setAssignStatusMsg({ type: 'error', text: err.message || 'Network error while bulk assigning deals.' });
    } finally {
      setIsAssigning(false);
    }
  };

  // View deal details modal state
  const [localSelectedDeal, setLocalSelectedDeal] = useState(null);
  const selectedDeal = externalSelectedDeal !== undefined ? externalSelectedDeal : localSelectedDeal;
  const setSelectedDeal = setExternalSelectedDeal || setLocalSelectedDeal;

  // Helper to resolve human-readable owner name
  const getOwnerName = (ownerId) => {
    if (!ownerId) return 'No owner';
    const found = owners.find(o => String(o.id) === String(ownerId));
    if (found) {
      return found.name || `${found.firstName || ''} ${found.lastName || ''}`.trim() || found.email || 'HubSpot CRM';
    }
    const teamFound = teamMembers.find(m => String(m.id) === String(ownerId) || String(m.userId) === String(ownerId) || m.email === ownerId);
    if (teamFound) {
      return teamFound.name;
    }
    return `Owner #${ownerId}`;
  };

  // Associated contacts for selected deal
  const detailAssociatedContacts = useMemo(() => {
    if (!selectedDeal) return [];
    const dealNameLower = (selectedDeal.dealname || '').toLowerCase();
    const dealIdStr = String(selectedDeal.id);
    return contacts.filter(c => {
      if (Array.isArray(c.associated_deal_ids) && c.associated_deal_ids.includes(dealIdStr)) return true;
      if (c.associated_deal_id && String(c.associated_deal_id) === dealIdStr) return true;
      if (c.name && c.name.length > 2 && dealNameLower.includes(c.name.toLowerCase())) return true;
      return false;
    });
  }, [selectedDeal, contacts]);

  // Associated company for selected deal
  const detailAssociatedCompany = useMemo(() => {
    if (!selectedDeal) return null;
    const dealNameLower = (selectedDeal.dealname || '').toLowerCase();
    const dealIdStr = String(selectedDeal.id);
    return companies.find(comp => {
      if (Array.isArray(comp.associated_deal_ids) && comp.associated_deal_ids.includes(dealIdStr)) return true;
      if (comp.name && comp.name.length > 3 && dealNameLower.includes(comp.name.toLowerCase())) return true;
      return false;
    }) || null;
  }, [selectedDeal, companies]);

  // Deal Details Modal tab state: 'about' | 'activities'
  const [dealModalTab, setDealModalTab] = useState('about');
  const [dealActivities, setDealActivities] = useState([]);
  const [loadingActivities, setLoadingActivities] = useState(false);
  const [activitiesError, setActivitiesError] = useState('');
  const [activityTypeFilter, setActivityTypeFilter] = useState('ALL');
  const [activitySearchQuery, setActivitySearchQuery] = useState('');
  const [collapsedActivityIds, setCollapsedActivityIds] = useState(new Set());

  const toggleActivityCollapse = (id) => {
    setCollapsedActivityIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const fetchActivitiesForDeal = useCallback(async (dealId) => {
    if (!dealId) return;
    setLoadingActivities(true);
    setActivitiesError('');
    try {
      const res = await fetch(`/api/deals?action=activities&dealId=${dealId}`, {
        headers: getAuthHeaders()
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load deal activities.');
      setDealActivities(data.activities || []);
    } catch (err) {
      console.error('Failed to load deal activities:', err);
      setActivitiesError(err.message || 'Failed to load deal activities.');
    } finally {
      setLoadingActivities(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    if (selectedDeal && selectedDeal.id) {
      const dealId = selectedDeal.id;
      const timer = setTimeout(() => {
        fetchActivitiesForDeal(dealId);
      }, 0);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      setDealActivities([]);
      setDealModalTab('about');
      setActivitySearchQuery('');
      setActivityTypeFilter('ALL');
    }, 0);
    return () => clearTimeout(timer);
  }, [selectedDeal, fetchActivitiesForDeal]);

  const filteredActivities = useMemo(() => {
    return dealActivities.filter(act => {
      if (activityTypeFilter !== 'ALL' && act.type !== activityTypeFilter) {
        return false;
      }
      if (activitySearchQuery.trim()) {
        const q = activitySearchQuery.toLowerCase();
        const titleMatch = (act.title || '').toLowerCase().includes(q);
        const bodyMatch = (act.body || '').toLowerCase().includes(q);
        const stageMatch = (act.stageId || '').toLowerCase().includes(q);
        return titleMatch || bodyMatch || stageMatch;
      }
      return true;
    });
  }, [dealActivities, activityTypeFilter, activitySearchQuery]);

  const activityCounts = useMemo(() => {
    const counts = { ALL: dealActivities.length, task: 0, note: 0, stage_change: 0 };
    for (const a of dealActivities) {
      if (counts[a.type] !== undefined) counts[a.type]++;
    }
    return counts;
  }, [dealActivities]);

  // Edit & Delete state for deals
  const [editingDeal, setEditingDeal] = useState(null);
  const [editDealData, setEditDealData] = useState({
    dealname: '',
    pipeline: 'default',
    dealstage: 'appointmentscheduled',
    amount: '',
    closedate: '',
    hubspot_owner_id: '',
    assigned_user_id: '',
    assigned_user_ids: [],
    assigned_to: '',
    deal_lead_source: [],
    dealtype: '',
    hs_priority: '',
    service_line: '',
    platform_thread_url: '',
    engagement_type: '',
    lost_reason_category: '',
    closed_lost_reason: '',
    delivery_date: '',
    client_email_confirmed: '',
    project_start_date: '',
    last_client_reply_date: ''
  });
  const [deletingDeal, setDeletingDeal] = useState(null);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  const toDateInputValue = (val) => {
    if (!val) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(val).trim())) return String(val).trim();
    try {
      const d = new Date(val);
      return !isNaN(d.getTime()) ? d.toISOString().split('T')[0] : '';
    } catch {
      return '';
    }
  };

  const handleStartEditDeal = (d) => {
    const pipeId = d.pipeline || activePipelines[0]?.id || 'default';
    const stageId = d.dealstage || activePipelines[0]?.stages[0]?.id || 'appointmentscheduled';
    const formattedCloseDate = toDateInputValue(d.closedate);
    const existingLeadSources = d.hubspot_lead_source
      ? String(d.hubspot_lead_source).split(';').map(s => s.trim()).filter(Boolean)
      : [];
    const initialHandlerIds = Array.isArray(d.assigned_user_ids) && d.assigned_user_ids.length > 0
      ? d.assigned_user_ids.map(Number)
      : (d.assigned_user_id ? [Number(d.assigned_user_id)] : []);

    setEditingDeal(d);
    setEditDealData({
      dealname: d.dealname || '',
      pipeline: pipeId,
      dealstage: stageId,
      amount: d.amount || '',
      closedate: formattedCloseDate,
      hubspot_owner_id: d.hubspot_owner_id || '__NONE__',
      assigned_user_id: initialHandlerIds[0] || '',
      assigned_user_ids: initialHandlerIds,
      assigned_to: d.assigned_to || '',
      deal_lead_source: existingLeadSources,
      dealtype: d.dealtype || '',
      hs_priority: d.hs_priority || '',
      service_line: d.service_line || '',
      platform_thread_url: d.platform_thread_url || '',
      engagement_type: d.engagement_type || '',
      lost_reason_category: d.lost_reason_category || '',
      closed_lost_reason: d.closed_lost_reason || '',
      delivery_date: toDateInputValue(d.delivery_date),
      client_email_confirmed: d.client_email_confirmed || '',
      project_start_date: toDateInputValue(d.project_start_date),
      last_client_reply_date: toDateInputValue(d.last_client_reply_date)
    });
    setActionError('');
    setActionSuccess('');
  };

  const handleMoveDealStage = async (deal, targetStageId) => {
    if (!canEdit || !deal || !targetStageId || String(deal.dealstage) === String(targetStageId)) return;
    const depFields = resolveDealDependentFields(deal.pipeline, targetStageId, activePipelines);
    const depCheck = validateDealDependentFields(deal, depFields);
    if (!depCheck.valid) {
      handleStartEditDeal({ ...deal, dealstage: targetStageId });
      setActionError(`Additional details required for "${resolveStageName(targetStageId, activePipelines)}": ${depCheck.errorMessage}`);
      return;
    }

    const prevStage = deal.dealstage;
    setMovingDealId(deal.id);
    setAssignStatusMsg(null);
    if (typeof setDeals === 'function') {
      setDeals(prev => (prev || []).map(item => (item.id === deal.id ? { ...item, dealstage: targetStageId } : item)));
    }
    try {
      const res = await fetch('/api/deals', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          id: deal.id,
          dealname: deal.dealname,
          pipeline: deal.pipeline,
          dealstage: targetStageId
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to update deal stage in HubSpot.');
      }
      const pbCount = Array.isArray(data.playbookTasks) ? data.playbookTasks.length : 0;
      setAssignStatusMsg({
        type: 'success',
        text: pbCount > 0
          ? `Moved "${deal.dealname}" → ${resolveStageName(targetStageId, activePipelines)} (+${pbCount} playbook task created)`
          : `Moved "${deal.dealname}" → ${resolveStageName(targetStageId, activePipelines)}`
      });
      if (pbCount > 0 && onRefreshTasks) {
        onRefreshTasks();
      }
    } catch (err) {
      if (typeof setDeals === 'function') {
        setDeals(prev => (prev || []).map(item => (item.id === deal.id ? { ...item, dealstage: prevStage } : item)));
      }
      setAssignStatusMsg({
        type: 'error',
        text: err.message || 'Failed to move deal stage.'
      });
    } finally {
      setMovingDealId(null);
    }
  };

  const handleEditPipelineChange = (newPipeId) => {
    const targetPipe = activePipelines.find(p => p.id === newPipeId) || activePipelines[0];
    const firstStage = targetPipe?.stages[0]?.id || 'appointmentscheduled';
    setEditDealData(prev => ({
      ...prev,
      pipeline: newPipeId,
      dealstage: firstStage
    }));
  };

  const handleSaveDealEdit = async (e) => {
    e.preventDefault();
    if (!editingDeal || !editDealData.dealname.trim()) return;

    const editDependentFields = resolveDealDependentFields(editDealData.pipeline, editDealData.dealstage, activePipelines);
    const depCheck = validateDealDependentFields(editDealData, editDependentFields);
    if (!depCheck.valid) {
      setActionError(depCheck.errorMessage);
      return;
    }

    setIsSubmitting(true);
    setActionError('');
    setActionSuccess('');

    try {
      const assignedIds = canEditHandlers
        ? (Array.isArray(editDealData.assigned_user_ids)
          ? editDealData.assigned_user_ids.map(Number)
          : (editDealData.assigned_user_id ? [Number(editDealData.assigned_user_id)] : []))
        : [];

      const assignedMembers = canEditHandlers ? teamMembers.filter(m => assignedIds.includes(Number(m.id))) : [];
      const assignedNames = assignedMembers.map(m => m.name).join(', ');
      const assignedEmails = assignedMembers.map(m => m.email).filter(Boolean);

      const editPayload = {
        id: editingDeal.id,
        dealname: editDealData.dealname.trim(),
        pipeline: editDealData.pipeline,
        dealstage: editDealData.dealstage,
        amount: editDealData.amount,
        closedate: editDealData.closedate || '',
        hubspot_owner_id: editDealData.hubspot_owner_id || '',
        deal_lead_source: editDealData.deal_lead_source,
        dealtype: editDealData.dealtype || '',
        hs_priority: editDealData.hs_priority || '',
        service_line: editDealData.service_line || '',
        platform_thread_url: editDealData.platform_thread_url?.trim() || '',
        engagement_type: editDealData.engagement_type || '',
        lost_reason_category: editDealData.lost_reason_category || '',
        closed_lost_reason: editDealData.closed_lost_reason?.trim() || '',
        delivery_date: editDealData.delivery_date || '',
        client_email_confirmed: editDealData.client_email_confirmed || '',
        project_start_date: editDealData.project_start_date || '',
        last_client_reply_date: editDealData.last_client_reply_date || ''
      };

      if (canEditHandlers) {
        editPayload.assigned_user_id = assignedIds[0] || null;
        editPayload.assigned_user_ids = assignedIds;
        editPayload.assigned_to = assignedNames || null;
        editPayload.assigned_user_email = assignedEmails[0] || null;
        editPayload.assigned_user_emails = assignedEmails;
      }

      const res = await fetch('/api/deals', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify(editPayload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to update deal in HubSpot.');
      }

      // Optimistic in-memory deal update
      const updatedFields = {
        ...editDealData,
        hubspot_lead_source: Array.isArray(editDealData.deal_lead_source)
          ? editDealData.deal_lead_source.join(';')
          : (editDealData.deal_lead_source || ''),
        ...(canEditHandlers ? {
          assigned_user_ids: assignedIds,
          assigned_user_id: assignedIds[0] || null,
          assigned_to: assignedNames || null,
          assigned_handlers: assignedMembers.map(m => ({ id: m.id, name: m.name, email: m.email }))
        } : {})
      };

      if (typeof setDeals === 'function') {
        setDeals(prev => (prev || []).map(item => (
          item.id === editingDeal.id ? { ...item, ...updatedFields } : item
        )));
      }
      if (selectedDeal && selectedDeal.id === editingDeal.id) {
        setSelectedDeal(prev => (prev ? { ...prev, ...updatedFields } : prev));
      }

      setActionSuccess(
        Array.isArray(data.playbookTasks) && data.playbookTasks.length > 0
          ? `Deal updated & ${data.playbookTasks.length} stage playbook follow-up task created!`
          : 'Deal updated successfully in HubSpot CRM!'
      );
      if (Array.isArray(data.playbookTasks) && data.playbookTasks.length > 0 && onRefreshTasks) {
        onRefreshTasks();
      }
      setTimeout(() => {
        setEditingDeal(null);
        setActionSuccess('');
        if (onRefreshDeals) onRefreshDeals();
      }, 1200);
    } catch (err) {
      setActionError(err.message || 'Error updating deal.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDeleteDeal = async () => {
    if (!deletingDeal) return;

    setIsSubmitting(true);
    setActionError('');
    setActionSuccess('');

    try {
      const res = await fetch(`/api/deals?id=${deletingDeal.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to delete deal from HubSpot.');
      }

      if (onDealDeleted) onDealDeleted(deletingDeal.id);
      setActionSuccess('Deal deleted successfully!');
      setTimeout(() => {
        setDeletingDeal(null);
        setActionSuccess('');
        if (onRefreshDeals) onRefreshDeals();
      }, 400);
    } catch (err) {
      setActionError(err.message || 'Error deleting deal.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const buildInitialNewDealState = (targetPipeline, targetStage) => ({
    dealname: '',
    pipeline: targetPipeline?.id || '2741596885',
    dealstage: targetStage || targetPipeline?.stages?.[0]?.id || '4657038050',
    amount: '',
    closedate: getDefaultCloseDate(),
    hubspot_owner_id: defaultOwnerId || '',
    assigned_user_id: currentUserId ? String(currentUserId) : '',
    assigned_user_ids: currentUserId ? [currentUserId] : [],
    deal_lead_source: [defaultLeadSourceValue],
    dealtype: '',
    hs_priority: '',
    service_line: '',
    platform_thread_url: '',
    engagement_type: '',
    lost_reason_category: '',
    closed_lost_reason: '',
    delivery_date: '',
    client_email_confirmed: '',
    project_start_date: '',
    last_client_reply_date: '',
    contactId: '',
    addContactTimeline: true,
    companyId: '',
    companyName: '',
    companyDomain: '',
    addCompanyTimeline: true,
    lineItem: '',
    quantity: 0
  });

  // Form state for creating a new deal matching HubSpot Screenshot 3 (Upwork as permanent default pipeline)
  const [newDealData, setNewDealData] = useState({
    dealname: '',
    pipeline: '2741596885',
    dealstage: '4657038050',
    amount: '',
    closedate: getDefaultCloseDate(),
    hubspot_owner_id: '',
    assigned_user_id: user?.id || user?.userId ? String(user?.id || user?.userId) : '',
    assigned_user_ids: (user?.id || user?.userId) ? [Number(user?.id || user?.userId)] : [],
    deal_lead_source: ['Upwork'],
    dealtype: '',
    hs_priority: '',
    service_line: '',
    platform_thread_url: '',
    engagement_type: '',
    lost_reason_category: '',
    closed_lost_reason: '',
    delivery_date: '',
    client_email_confirmed: '',
    project_start_date: '',
    last_client_reply_date: '',
    contactId: '',
    addContactTimeline: true,
    companyId: '',
    companyName: '',
    companyDomain: '',
    addCompanyTimeline: true,
    lineItem: '',
    quantity: 0
  });

  // Whenever the activePipelines or defaultUpworkPipeline resolves, ensure Upwork is defaulted
  useEffect(() => {
    if (!defaultUpworkPipeline) return;
    const timer = setTimeout(() => {
      setNewDealData(prev => {
        if (!prev.pipeline || prev.pipeline === 'default') {
          return {
            ...prev,
            pipeline: defaultUpworkPipeline.id,
            dealstage: defaultUpworkPipeline.stages[0]?.id || '4657038050'
          };
        }
        return prev;
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [defaultUpworkPipeline]);

  // Whenever HubSpot owners load, default Deal owner to Hub Dev (or user's matching owner) if unset
  useEffect(() => {
    if (!defaultOwnerId) return;
    const timer = setTimeout(() => {
      setNewDealData(prev => (
        prev.hubspot_owner_id ? prev : { ...prev, hubspot_owner_id: defaultOwnerId }
      ));
    }, 0);
    return () => clearTimeout(timer);
  }, [defaultOwnerId]);

  // Whenever the authenticated user is known/loaded, ensure newDealData defaults to the creator
  useEffect(() => {
    if (!currentUserId) return;
    const timer = setTimeout(() => {
      setNewDealData(prev => {
        if (!prev.assigned_user_ids || prev.assigned_user_ids.length === 0) {
          return {
            ...prev,
            assigned_user_id: String(currentUserId),
            assigned_user_ids: [currentUserId]
          };
        }
        return prev;
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [currentUserId]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createSuccessMsg, setCreateSuccessMsg] = useState('');
  const [createErrorMsg, setCreateErrorMsg] = useState('');
  const [contactSearchText, setContactSearchText] = useState('');
  const [isContactDropdownOpen, setIsContactDropdownOpen] = useState(false);
  const [isQuickCreateOpen, setIsQuickCreateOpen] = useState(false);
  const [quickContactData, setQuickContactData] = useState({ name: '', email: '', phone: '' });
  const [isCreatingContact, setIsCreatingContact] = useState(false);
  const [quickContactError, setQuickContactError] = useState('');
  const [createdContacts, setCreatedContacts] = useState([]);
  const [remoteSearchedContacts, setRemoteSearchedContacts] = useState([]);
  const [isSearchingContacts, setIsSearchingContacts] = useState(false);
  const contactSelectRef = useRef(null);

  // Company selection & creation state
  const [companySearchText, setCompanySearchText] = useState('');
  const [isCompanyDropdownOpen, setIsCompanyDropdownOpen] = useState(false);
  const [isQuickCreateCompanyOpen, setIsQuickCreateCompanyOpen] = useState(false);
  const [quickCompanyData, setQuickCompanyData] = useState({ name: '', domain: '' });
  const [isCreatingCompany, setIsCreatingCompany] = useState(false);
  const [quickCompanyError, setQuickCompanyError] = useState('');
  const [createdCompanies, setCreatedCompanies] = useState([]);
  const companySelectRef = useRef(null);

  // Merge prop companies with any newly created companies in this session
  const allAvailableCompanies = useMemo(() => {
    const existingIds = new Set(companies.map(c => String(c.id)));
    const extra = createdCompanies.filter(c => !existingIds.has(String(c.id)));
    return [...extra, ...companies];
  }, [companies, createdCompanies]);

  // Close company dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (companySelectRef.current && !companySelectRef.current.contains(event.target)) {
        setIsCompanyDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Filter companies for modal typeahead search
  const filteredModalCompanies = useMemo(() => {
    const q = companySearchText.toLowerCase().trim();
    if (!q) return allAvailableCompanies.slice(0, 40);
    return allAvailableCompanies.filter(c => {
      const name = (c.name || '').toLowerCase();
      const domain = (c.domain || '').toLowerCase();
      const id = String(c.id || '');
      return name.includes(q) || domain.includes(q) || id.includes(q);
    }).slice(0, 40);
  }, [allAvailableCompanies, companySearchText]);

  // Find currently selected company object
  const selectedCompanyObj = useMemo(() => {
    if (newDealData.companyId) {
      return allAvailableCompanies.find(c => String(c.id) === String(newDealData.companyId)) || null;
    }
    if (newDealData.companyName) {
      return allAvailableCompanies.find(c => (c.name || '').toLowerCase().trim() === newDealData.companyName.toLowerCase().trim()) || null;
    }
    return null;
  }, [allAvailableCompanies, newDealData.companyId, newDealData.companyName]);

  // Open Quick Create Company
  const openQuickCreateCompany = (prefillName = '') => {
    setQuickCompanyData({
      name: prefillName || companySearchText.trim() || '',
      domain: ''
    });
    setQuickCompanyError('');
    setIsQuickCreateCompanyOpen(true);
    setIsCompanyDropdownOpen(false);
  };

  // Quick Create Company Handler
  const handleQuickCreateCompany = async (e) => {
    if (e) e.preventDefault();
    if (!quickCompanyData.name.trim() && !quickCompanyData.domain.trim()) {
      setQuickCompanyError('Please provide a company name or domain.');
      return;
    }

    setIsCreatingCompany(true);
    setQuickCompanyError('');

    try {
      const res = await fetch('/api/companies', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          name: quickCompanyData.name.trim(),
          domain: quickCompanyData.domain.trim(),
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || `Failed to create company (HTTP ${res.status})`);
      }

      const newId = String(data.id || data.companyId || (data.company && data.company.id));
      const newlyCreated = {
        id: newId,
        name: quickCompanyData.name.trim() || quickCompanyData.domain.trim(),
        domain: quickCompanyData.domain.trim(),
        lead_source: 'Admin Dashboard',
        createdate: new Date().toISOString()
      };

      setCreatedCompanies(prev => [newlyCreated, ...prev]);
      setNewDealData(prev => ({
        ...prev,
        companyId: newId,
        companyName: newlyCreated.name,
        companyDomain: newlyCreated.domain
      }));
      setIsQuickCreateCompanyOpen(false);
      setIsCompanyDropdownOpen(false);
      setCompanySearchText('');
      setQuickCompanyData({ name: '', domain: '' });

      if (data.formattedCompany && onCompanyCreated) {
        onCompanyCreated(data.formattedCompany);
      } else if (onRefreshCompanies) {
        onRefreshCompanies();
      }
    } catch (err) {
      setQuickCompanyError(err.message || 'Error creating company in HubSpot.');
    } finally {
      setIsCreatingCompany(false);
    }
  };

  // Debounced live HubSpot search for contacts in Create Deal picker (handles 6,000+ contacts)
  useEffect(() => {
    const q = contactSearchText.trim();
    if (!isContactDropdownOpen || q.length < 2) {
      const resetTimer = setTimeout(() => setIsSearchingContacts(false), 0);
      return () => clearTimeout(resetTimer);
    }

    const controller = new AbortController();
    const startTimer = setTimeout(() => setIsSearchingContacts(true), 0);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/contacts?scope=association&search=${encodeURIComponent(q)}&limit=30`,
          { headers: getAuthHeaders(), signal: controller.signal }
        );
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.contacts)) {
            setRemoteSearchedContacts(prev => {
              const merged = [...data.contacts, ...prev];
              const seen = new Set();
              return merged.filter(item => {
                const key = String(item.id);
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
              }).slice(0, 100);
            });
          }
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          console.warn('Contact association search warning:', err.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsSearchingContacts(false);
        }
      }
    }, 250);

    return () => {
      clearTimeout(startTimer);
      clearTimeout(timer);
      controller.abort();
    };
  }, [isContactDropdownOpen, contactSearchText, getAuthHeaders]);

  // Merge prop contacts, session-created contacts, and live HubSpot search matches
  const allAvailableContacts = useMemo(() => {
    const seen = new Set();
    const combined = [...createdContacts, ...remoteSearchedContacts, ...contacts];
    return combined.filter(c => {
      const id = String(c?.id || '');
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }, [contacts, createdContacts, remoteSearchedContacts]);

  // Close contact dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (contactSelectRef.current && !contactSelectRef.current.contains(event.target)) {
        setIsContactDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Filter contacts for modal typeahead search
  const filteredModalContacts = useMemo(() => {
    const q = contactSearchText.toLowerCase().trim();
    if (!q) return allAvailableContacts.slice(0, 40);
    return allAvailableContacts.filter(c => {
      const name = (c.name || '').toLowerCase();
      const email = (c.email || '').toLowerCase();
      const phone = (c.phone || '').toLowerCase();
      const id = String(c.id || '');
      return name.includes(q) || email.includes(q) || phone.includes(q) || id.includes(q);
    }).slice(0, 40);
  }, [allAvailableContacts, contactSearchText]);

  // Find currently selected contact object
  const selectedContactObj = useMemo(() => {
    if (!newDealData.contactId) return null;
    return allAvailableContacts.find(c => String(c.id) === String(newDealData.contactId)) || null;
  }, [allAvailableContacts, newDealData.contactId]);

  // Open Quick Create modal/form
  const openQuickCreate = (prefillName = '') => {
    setQuickContactData({
      name: prefillName || contactSearchText.trim() || '',
      email: '',
      phone: ''
    });
    setQuickContactError('');
    setIsQuickCreateOpen(true);
    setIsContactDropdownOpen(false);
  };

  // Quick Create Contact Handler
  const handleQuickCreateContact = async (e) => {
    if (e) e.preventDefault();
    if (!quickContactData.name.trim()) {
      setQuickContactError('Please enter a contact name.');
      return;
    }
    if (!quickContactData.email.trim()) {
      setQuickContactError('Please enter an email address.');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(quickContactData.email.trim())) {
      setQuickContactError('Please enter a valid email address format.');
      return;
    }
    if (quickContactData.phone.trim()) {
      const digits = (quickContactData.phone.match(/\d/g) || []).length;
      if (digits < 7 || digits > 15) {
        setQuickContactError('Phone number must contain between 7 and 15 digits.');
        return;
      }
    }

    setIsCreatingContact(true);
    setQuickContactError('');

    try {
      const res = await fetch('/api/contacts', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          name: quickContactData.name.trim(),
          email: quickContactData.email.trim(),
          phone: quickContactData.phone.trim(),
          leadSource: 'Admin Dashboard'
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || `Failed to create contact (HTTP ${res.status})`);
      }

      const newId = String(data.id || data.contactId);
      const newlyCreated = {
        id: newId,
        name: quickContactData.name.trim(),
        email: quickContactData.email.trim(),
        phone: quickContactData.phone.trim(),
        lead_source: 'Admin Dashboard',
        createdate: new Date().toISOString()
      };

      setCreatedContacts(prev => [newlyCreated, ...prev]);
      setNewDealData(prev => ({ ...prev, contactId: newId }));
      setIsQuickCreateOpen(false);
      setIsContactDropdownOpen(false);
      setContactSearchText('');
      setQuickContactData({ name: '', email: '', phone: '' });

      if (data.formattedContact && onContactCreated) {
        onContactCreated(data.formattedContact);
      } else if (onRefreshContacts) {
        onRefreshContacts();
      }
    } catch (err) {
      setQuickContactError(err.message || 'Error creating contact in HubSpot.');
    } finally {
      setIsCreatingContact(false);
    }
  };

  const resetCreateDealModal = () => {
    setShowCreateModal(false);
    const targetPipeline = defaultUpworkPipeline;
    const targetStage = targetPipeline?.stages[0]?.id || '4657038050';
    setNewDealData(buildInitialNewDealState(targetPipeline, targetStage));
    setContactSearchText('');
    setIsContactDropdownOpen(false);
    setIsQuickCreateOpen(false);
    setQuickContactError('');
    setQuickContactData({ name: '', email: '', phone: '' });

    setCompanySearchText('');
    setIsCompanyDropdownOpen(false);
    setIsQuickCreateCompanyOpen(false);
    setQuickCompanyError('');
    setQuickCompanyData({ name: '', domain: '' });
  };

  const handleOpenCreateModal = () => {
    const targetPipeline = defaultUpworkPipeline;
    const targetStage = targetPipeline?.stages[0]?.id || '4657038050';

    setNewDealData(prev => ({
      ...prev,
      pipeline: (prev.pipeline && prev.pipeline !== 'default') ? prev.pipeline : (targetPipeline?.id || '2741596885'),
      dealstage: (prev.pipeline && prev.pipeline !== 'default') ? prev.dealstage : targetStage,
      hubspot_owner_id: prev.hubspot_owner_id || defaultOwnerId || '665213',
      deal_lead_source: (prev.deal_lead_source && prev.deal_lead_source.length > 0)
        ? prev.deal_lead_source
        : [defaultLeadSourceValue],
      assigned_user_id: (prev.assigned_user_ids && prev.assigned_user_ids.length > 0)
        ? String(prev.assigned_user_ids[0])
        : (currentUserId ? String(currentUserId) : ''),
      assigned_user_ids: (prev.assigned_user_ids && prev.assigned_user_ids.length > 0)
        ? prev.assigned_user_ids
        : (currentUserId ? [currentUserId] : [])
    }));
    setShowCreateModal(true);
  };

  const handleCreatePipelineChange = (newPipeId) => {
    const targetPipe = activePipelines.find(p => p.id === newPipeId) || activePipelines[0];
    const firstStage = targetPipe?.stages[0]?.id || 'appointmentscheduled';
    setNewDealData(prev => ({
      ...prev,
      pipeline: newPipeId,
      dealstage: firstStage
    }));
  };

  // Authentic filter stats dynamically computed from live deals
  const dealFilterStats = useMemo(() => {
    const stats = {
      sources: { ALL: deals.length, 'Bridge Portal': 0, 'HubSpot Direct': 0 },
      pipelines: {},
      stages: {},
      leadSources: {}
    };

    for (const d of deals) {
      const src = getNormalizedSource(d.lead_source, d.created_by);
      stats.sources[src] = (stats.sources[src] || 0) + 1;

      if (d.pipeline) {
        stats.pipelines[d.pipeline] = (stats.pipelines[d.pipeline] || 0) + 1;
      }

      if (d.dealstage) {
        stats.stages[d.dealstage] = (stats.stages[d.dealstage] || 0) + 1;
      }

      if (d.hubspot_lead_source) {
        const parts = String(d.hubspot_lead_source).split(';').map(s => s.trim()).filter(Boolean);
        for (const p of parts) {
          stats.leadSources[p] = (stats.leadSources[p] || 0) + 1;
        }
      }
    }

    return stats;
  }, [deals]);

  const availableSourcesList = useMemo(() => {
    const defaultSources = ['Bridge Portal', 'HubSpot Direct'];
    const set = new Set(defaultSources);
    for (const k of Object.keys(dealFilterStats.sources)) {
      if (k !== 'ALL' && dealFilterStats.sources[k] > 0) {
        set.add(k);
      }
    }
    return Array.from(set).map(s => ({
      value: s,
      label: s,
      count: dealFilterStats.sources[s] || 0
    }));
  }, [dealFilterStats.sources]);

  const availableLeadSourcesList = useMemo(() => {
    const counts = dealFilterStats.leadSources;
    const keys = new Set([
      ...dealLeadSources.map(s => s.value).filter(Boolean),
      ...Object.keys(counts)
    ]);
    return Array.from(keys)
      .filter(k => (counts[k] || 0) > 0)
      .map(k => ({ value: k, label: k, count: counts[k] || 0 }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [dealFilterStats.leadSources, dealLeadSources]);

  const goingColdCount = useMemo(() => {
    return deals.filter(d => {
      const stageLabel = resolveStageName(d.dealstage, activePipelines) || '';
      return getDealColdStatus(d, stageLabel, renderNowMs).isCold;
    }).length;
  }, [deals, activePipelines, renderNowMs]);

  const effectiveSearch = searchQuery.trim() !== '' ? searchQuery : (globalSearchQuery || '');

  const isFiltered =
    effectiveSearch.trim() !== '' ||
    pipelineFilter !== 'ALL' ||
    stageFilter !== 'ALL' ||
    selectedSourceFilter !== 'ALL' ||
    leadSourceFilter !== 'ALL' ||
    handlerFilter !== 'ALL' ||
    goingColdOnly ||
    sortBy !== 'newest';

  const handleClearAllFilters = () => {
    setSearchQuery('');
    setPipelineFilter('ALL');
    setStageFilter('ALL');
    setSelectedSourceFilter('ALL');
    setLeadSourceFilter('ALL');
    setHandlerFilter('ALL');
    setGoingColdOnly(false);
    setSortBy('newest');
    setCurrentPage(1);
  };

  // Filtered and sorted deals
  const filteredDeals = useMemo(() => {
    let list = deals.filter((d) => {
      const q = effectiveSearch.toLowerCase().trim();
      const pipeLabel = getPipelineLabel(d.pipeline).toLowerCase();
      const stageLabel = resolveStageName(d.dealstage, activePipelines) || '';
      const matchesQuery =
        !q ||
        (d.dealname && d.dealname.toLowerCase().includes(q)) ||
        (d.pipeline && d.pipeline.toLowerCase().includes(q)) ||
        pipeLabel.includes(q) ||
        (d.dealstage && d.dealstage.toLowerCase().includes(q)) ||
        stageLabel.toLowerCase().includes(q) ||
        (d.hubspot_lead_source && d.hubspot_lead_source.toLowerCase().includes(q)) ||
        (d.assigned_to && d.assigned_to.toLowerCase().includes(q));

      const matchesPipeline =
        pipelineFilter === 'ALL'
          ? true
          : d.pipeline === pipelineFilter;

      const matchesStage = stageFilter === 'ALL' || d.dealstage === stageFilter;
      const matchesSource = selectedSourceFilter === 'ALL' || getNormalizedSource(d.lead_source, d.created_by) === selectedSourceFilter;
      const matchesLeadSource =
        leadSourceFilter === 'ALL' ||
        String(d.hubspot_lead_source || '')
          .split(';')
          .map(v => v.trim().toLowerCase())
          .includes(leadSourceFilter.toLowerCase());

      const matchesHandler =
        handlerFilter === 'ALL'
          ? true
          : handlerFilter === 'UNASSIGNED'
            ? (!d.assigned_user_id && !d.assigned_to && (!d.assigned_user_ids || d.assigned_user_ids.length === 0))
            : handlerFilter === 'ASSIGNED'
              ? Boolean(d.assigned_user_id || d.assigned_to || (d.assigned_user_ids && d.assigned_user_ids.length > 0))
              : (d.assigned_user_ids && d.assigned_user_ids.map(String).includes(String(handlerFilter))) ||
              (d.assigned_user_id && String(d.assigned_user_id) === String(handlerFilter)) ||
              (d.assigned_to && d.assigned_to.toLowerCase().includes(String(handlerFilter).toLowerCase()));

      const matchesCold = !goingColdOnly || getDealColdStatus(d, stageLabel, renderNowMs).isCold;

      return matchesQuery && matchesPipeline && matchesStage && matchesSource && matchesLeadSource && matchesHandler && matchesCold;
    });

    list = [...list].sort((a, b) => {
      if (sortBy === 'newest') return new Date(b.createdate || 0) - new Date(a.createdate || 0);
      if (sortBy === 'oldest') return new Date(a.createdate || 0) - new Date(b.createdate || 0);
      if (sortBy === 'amount_desc') return Number(b.amount || 0) - Number(a.amount || 0);
      if (sortBy === 'amount_asc') return Number(a.amount || 0) - Number(b.amount || 0);
      if (sortBy === 'name_asc') return (a.dealname || '').localeCompare(b.dealname || '');
      return 0;
    });

    return list;
  }, [deals, effectiveSearch, pipelineFilter, stageFilter, selectedSourceFilter, leadSourceFilter, handlerFilter, goingColdOnly, renderNowMs, sortBy, activePipelines, getPipelineLabel]);

  const totalPages = Math.ceil(filteredDeals.length / pageSize) || 1;
  const paginatedDeals = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredDeals.slice(start, start + pageSize);
  }, [filteredDeals, currentPage, pageSize]);

  // Create Deal submit handler matching HubSpot native drawer
  const handleCreateDealSubmit = async (e, addAnother = false) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!newDealData.dealname.trim()) {
      setCreateErrorMsg('Deal name is required.');
      return;
    }

    const createDependentFields = resolveDealDependentFields(newDealData.pipeline, newDealData.dealstage, activePipelines);
    const depCheck = validateDealDependentFields(newDealData, createDependentFields);
    if (!depCheck.valid) {
      setCreateErrorMsg(depCheck.errorMessage);
      return;
    }

    setIsSubmitting(true);
    setCreateErrorMsg('');
    setCreateSuccessMsg('');

    try {
      // Resolve companyId: use already linked company or create on-the-fly
      let companyId = newDealData.companyId || null;
      if (!companyId && newDealData.companyName.trim()) {
        const compRes = await fetch('/api/companies', {
          method: 'POST',
          headers: getAuthHeaders(),
          body: JSON.stringify({
            name: newDealData.companyName.trim(),
            domain: newDealData.companyDomain.trim(),
            contactId: newDealData.contactId || null
          })
        });
        if (compRes.ok) {
          const compData = await compRes.json();
          companyId = compData.id || compData.company?.id;
          if (compData.formattedCompany && onCompanyCreated) {
            onCompanyCreated(compData.formattedCompany);
          }
        }
      }

      const assignedIds = Array.isArray(newDealData.assigned_user_ids) && newDealData.assigned_user_ids.length > 0
        ? newDealData.assigned_user_ids.map(Number)
        : (newDealData.assigned_user_id ? [Number(newDealData.assigned_user_id)] : []);

      const chosenMembers = teamMembers.filter(m => assignedIds.includes(Number(m.id)));
      const chosenNames = chosenMembers.map(m => m.name).join(', ');
      const chosenEmails = chosenMembers.map(m => m.email).filter(Boolean);

      // Create Deal with all HubSpot native properties
      const dealRes = await fetch('/api/deals', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          dealname: newDealData.dealname.trim(),
          pipeline: newDealData.pipeline || 'default',
          dealstage: newDealData.dealstage || 'appointmentscheduled',
          amount: newDealData.amount || '0',
          closedate: newDealData.closedate || null,
          hubspot_owner_id: newDealData.hubspot_owner_id || null,
          assigned_user_id: assignedIds[0] || null,
          assigned_user_ids: assignedIds,
          assigned_to: chosenNames || null,
          assigned_user_email: chosenEmails[0] || null,
          assigned_user_emails: chosenEmails,
          deal_lead_source: newDealData.deal_lead_source || [],
          dealtype: newDealData.dealtype || null,
          hs_priority: newDealData.hs_priority || null,
          service_line: newDealData.service_line || null,
          platform_thread_url: newDealData.platform_thread_url?.trim() || null,
          engagement_type: newDealData.engagement_type || null,
          lost_reason_category: newDealData.lost_reason_category || null,
          closed_lost_reason: newDealData.closed_lost_reason?.trim() || null,
          delivery_date: newDealData.delivery_date || null,
          client_email_confirmed: newDealData.client_email_confirmed || null,
          project_start_date: newDealData.project_start_date || null,
          last_client_reply_date: newDealData.last_client_reply_date || null,
          contactId: newDealData.contactId || null,
          companyId: companyId || null
        })
      });

      const dealData = await dealRes.json().catch(() => ({}));

      if (!dealRes.ok) {
        throw new Error(dealData.error || dealData.message || dealData.details?.message || `Failed to create deal (HTTP ${dealRes.status})`);
      }

      // Instant optimistic UI update so the new deal appears immediately
      if (dealData.formattedDeal && onDealCreated) {
        onDealCreated(dealData.formattedDeal);
      } else if (onRefreshDeals) {
        onRefreshDeals();
      }

      if (addAnother) {
        setCreateSuccessMsg('Deal created successfully! Form reset for next deal.');
        const targetPipeline = defaultUpworkPipeline;
        const targetStage = targetPipeline?.stages[0]?.id || '4657038050';
        setNewDealData(buildInitialNewDealState(targetPipeline, targetStage));
        setContactSearchText('');
        setCompanySearchText('');
        if (!dealData.formattedDeal && onRefreshDeals) onRefreshDeals();
        if (onRefreshCompanies && companyId && !newDealData.companyName) onRefreshCompanies();
        if (onRefreshContacts && newDealData.contactId) onRefreshContacts();
        setTimeout(() => setCreateSuccessMsg(''), 2000);
      } else {
        setCreateSuccessMsg('Deal created successfully in HubSpot CRM!');
        setTimeout(() => {
          setCreateSuccessMsg('');
          setCreateErrorMsg('');
          resetCreateDealModal();
          if (!dealData.formattedDeal && onRefreshDeals) onRefreshDeals();
          if (onRefreshCompanies && companyId && !newDealData.companyName) onRefreshCompanies();
          if (onRefreshContacts && newDealData.contactId) onRefreshContacts();
        }, 400);
      }
    } catch (err) {
      setCreateErrorMsg(err.message || 'Something went wrong creating the deal.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const sortedTeamMembers = useMemo(() => {
    const list = [...teamMembers];
    // Keep current user first so team members immediately see themselves pre-assigned
    if (currentUserId) {
      list.sort((a, b) => {
        if (Number(a.id) === currentUserId) return -1;
        if (Number(b.id) === currentUserId) return 1;
        return (a.name || '').localeCompare(b.name || '');
      });
    }
    return list;
  }, [teamMembers, currentUserId]);

  const renderDependentFieldInput = (field, formState, setFormState) => {
    const val = formState[field.key] ?? '';
    const updateField = (nextVal) => setFormState(prev => ({ ...prev, [field.key]: nextVal }));

    switch (field.key) {
      case 'service_line':
        return (
          <SearchableDropdown
            options={dealServiceLines}
            value={val}
            onChange={updateField}
            emptyOption={{ value: '', label: '-- Select Service Line --' }}
            placeholder="Select service line"
          />
        );
      case 'engagement_type':
        return (
          <SearchableDropdown
            options={dealEngagementTypes}
            value={val}
            onChange={updateField}
            emptyOption={{ value: '', label: '-- Select Engagement Type --' }}
            placeholder="Select engagement type"
          />
        );
      case 'lost_reason_category':
        return (
          <SearchableDropdown
            options={dealLostReasonCategories}
            value={val}
            onChange={updateField}
            emptyOption={{ value: '', label: '-- Select Lost Reason Category --' }}
            placeholder="Select lost reason"
          />
        );
      case 'client_email_confirmed':
        return (
          <SearchableDropdown
            options={clientEmailConfirmedOptions}
            value={val}
            onChange={updateField}
            emptyOption={{ value: '', label: '-- Select --' }}
            placeholder="Select Yes / No"
          />
        );
      case 'platform_thread_url':
        return (
          <input
            type="url"
            placeholder="https://..."
            value={val}
            onChange={(e) => updateField(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
          />
        );
      case 'amount':
        return (
          <input
            type="number"
            step="any"
            placeholder="0"
            value={val}
            onChange={(e) => updateField(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
          />
        );
      case 'delivery_date':
      case 'project_start_date':
        return (
          <input
            type="date"
            value={val}
            onChange={(e) => updateField(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
          />
        );
      default:
        return null;
    }
  };

  const renderDependentPropertiesBox = (formState, setFormState, dependentFields) => {
    if (!dependentFields || dependentFields.length === 0) return null;
    const depStatus = validateDealDependentFields(formState, dependentFields);

    return (
      <div className="p-3.5 rounded-xl border border-slate-300 bg-slate-50/70 space-y-3 animate-fade-in">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <span>Dependent properties</span>
            <span
              className="text-slate-400"
              title="Shown automatically based on the selected Pipeline and Deal Stage"
            >
              <Info className="w-3.5 h-3.5" />
            </span>
          </div>
          {!depStatus.valid && (
            <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
              Required for this stage
            </span>
          )}
        </div>

        <div className="space-y-3">
          {dependentFields.map((field) => (
            <div key={field.key}>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                {field.label}{field.required ? ' *' : ''}
              </label>
              {renderDependentFieldInput(field, formState, setFormState)}
            </div>
          ))}
        </div>
      </div>
    );
  };

  const renderHandlerSelector = (selectedIds = [], onUpdateIds, helperText = null) => {
    const normalizedIds = (selectedIds || []).map(Number).filter(Boolean);
    const displayMembers = sortedTeamMembers.length > 0
      ? sortedTeamMembers
      : (currentUserId && user?.name ? [{ id: currentUserId, name: user.name, email: user.email || '' }] : []);

    return (
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <label className="block text-xs font-bold text-slate-800">
            Deal Handled By (Assign Sales Team Members)
          </label>
          <span className="text-[11px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-200">
            {normalizedIds.length} selected
          </span>
        </div>
        {helperText && (
          <p className="text-[11px] text-slate-500 mb-1.5">{helperText}</p>
        )}
        <div className="flex flex-wrap gap-1.5 p-2 bg-slate-50/80 border border-slate-200 rounded-xl max-h-40 overflow-y-auto">
          {displayMembers.length === 0 ? (
            <div className="text-xs text-slate-400 italic py-1 px-1">No active team members</div>
          ) : (
            displayMembers.map((m) => {
              const mId = Number(m.id);
              const isSelf = Boolean(currentUserId && mId === currentUserId);
              const isChecked = normalizedIds.includes(mId);
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    let next = isChecked
                      ? normalizedIds.filter(id => id !== mId)
                      : [...normalizedIds, mId];
                    // Ensure non-admins without handler reassignment rights don't leave a deal completely unassigned
                    if (!canEditHandlers && currentUserId && next.length === 0) {
                      next = [currentUserId];
                    }
                    onUpdateIds(next);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${isChecked
                    ? 'bg-purple-600 text-white border-purple-600 shadow-2xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-purple-300 hover:bg-purple-50/40'
                    }`}
                >
                  {isChecked && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                  <span>{m.name}</span>
                  {isSelf && (
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-extrabold ${isChecked ? 'bg-white/20 text-white' : 'bg-purple-100 text-purple-700'
                      }`}>
                      You
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3.5 animate-fade-in font-sans flex flex-col h-full min-h-0">
      {/* Top Controls Bar */}
      <div className="bg-white p-3.5 sm:px-5 sm:py-3 rounded-2xl border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] space-y-2.5 shrink-0">
        {/* Row 1: Search + Primary Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search deals by name, pipeline, or stage..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-10 pr-8 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200/80 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] focus:bg-white transition-all shadow-inner"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200 text-xs font-bold">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                  viewMode === 'table' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>List</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className={`px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                  viewMode === 'board' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[#EE3124]" />
                <span>Board</span>
              </button>
            </div>
            {viewMode === 'table' && (
              <TableSettingsButton
                onClick={() => setIsSettingsOpen(true)}
                visibleCount={visibleColumns.length}
                totalCount={DEAL_TABLE_COLUMNS.length}
              />
            )}
            {canCreate && (
              <button
                onClick={handleOpenCreateModal}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#F7941D] to-[#EE3124] hover:from-[#e58312] hover:to-[#d82417] text-white text-xs font-bold transition-all shadow-md shadow-orange-600/20 flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create HubSpot Deal</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Filter Dropdowns */}
        <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">
          {/* Pipeline Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={pipelineFilter}
              onChange={(e) => {
                setPipelineFilter(e.target.value);
                setStageFilter('ALL');
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Pipelines ({deals.length})</option>
              {activePipelines.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} {dealFilterStats.pipelines[p.id] ? `(${dealFilterStats.pipelines[p.id]})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Handled By Filter (Admins) */}
          {isSuperAdmin && (
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs">
              <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={handlerFilter}
                onChange={(e) => {
                  setHandlerFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer"
              >
                <option value="ALL">All Handlers</option>
                <option value="UNASSIGNED">Needs Handler ({unassignedDealsCount})</option>
                <option value="ASSIGNED">Assigned Deals ({deals.length - unassignedDealsCount})</option>
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name || m.email}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Stage Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs">
            <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={stageFilter}
              onChange={(e) => {
                setStageFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Deal Stages</option>
              {(pipelineFilter === 'ALL'
                ? activePipelines.flatMap(p => p.stages || [])
                : activePipelines.find(p => p.id === pipelineFilter)?.stages || []
              ).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label} {dealFilterStats.stages[s.id] ? `(${dealFilterStats.stages[s.id]})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Sync Origin Filter (Bridge Portal, HubSpot Direct, etc.) */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs">
            <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={selectedSourceFilter}
              onChange={(e) => {
                setSelectedSourceFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer"
            >
              <option value="ALL">All Sync Origins ({deals.length})</option>
              {availableSourcesList.map(s => (
                <option key={s.value} value={s.value}>
                  {s.label} ({s.count})
                </option>
              ))}
            </select>
          </div>

          {/* Lead Source Filter (HubSpot Acquisition Channel: Upwork, Wix, Dribble, etc.) */}
          {availableLeadSourcesList.length > 0 && (
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs">
              <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <select
                value={leadSourceFilter}
                onChange={(e) => {
                  setLeadSourceFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer"
              >
                <option value="ALL">All Lead Sources</option>
                {availableLeadSourcesList.map(ls => (
                  <option key={ls.value} value={ls.value}>
                    {ls.label} ({ls.count})
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Sort By Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="amount_desc">Highest Amount</option>
              <option value="amount_asc">Lowest Amount</option>
              <option value="name_asc">Name (A-Z)</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              setGoingColdOnly(prev => !prev);
              setCurrentPage(1);
            }}
            className={`px-2.5 py-1.5 rounded-xl border text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
              goingColdOnly
                ? 'bg-amber-100 border-amber-300 text-amber-900 shadow-2xs'
                : 'bg-slate-50 hover:bg-amber-50/70 border-slate-200/80 text-slate-700'
            }`}
            title="Show open deals with 3+ days since last client reply or creation"
          >
            <Flame className={`w-3.5 h-3.5 ${goingColdOnly ? 'text-amber-700' : 'text-amber-500'}`} />
            <span>Going Cold ({goingColdCount})</span>
          </button>
        </div>
      </div>

      {/* Active Filters Bar */}
      {isFiltered && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs shrink-0 animate-fade-in">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-extrabold text-slate-700 mr-1">
              Showing <span className="text-[#EE3124] font-black">{filteredDeals.length.toLocaleString()}</span> of {deals.length.toLocaleString()} deals:
            </span>
            {searchQuery && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-800 font-bold text-[11px] shadow-2xs">
                <span>&quot;{searchQuery}&quot;</span>
                <button type="button" onClick={() => setSearchQuery('')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {pipelineFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-800 font-bold text-[11px] shadow-2xs">
                <span>Pipeline: {getPipelineLabel(pipelineFilter)}</span>
                <button type="button" onClick={() => { setPipelineFilter('ALL'); setStageFilter('ALL'); }} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {stageFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold text-[11px] shadow-2xs">
                <span>Stage: {resolveStageName(stageFilter, activePipelines)}</span>
                <button type="button" onClick={() => setStageFilter('ALL')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {selectedSourceFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-bold text-[11px] shadow-2xs">
                <span>Sync Origin: {selectedSourceFilter}</span>
                <button type="button" onClick={() => setSelectedSourceFilter('ALL')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {leadSourceFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[11px] shadow-2xs">
                <span>Lead Source: {leadSourceFilter}</span>
                <button type="button" onClick={() => setLeadSourceFilter('ALL')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {handlerFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-50 border border-purple-200 text-purple-800 font-bold text-[11px] shadow-2xs">
                <span>Handler: {handlerFilter === 'UNASSIGNED' ? 'Needs Handler' : handlerFilter === 'ASSIGNED' ? 'Assigned' : (teamMembers.find(m => String(m.id) === String(handlerFilter))?.name || handlerFilter)}</span>
                <button type="button" onClick={() => setHandlerFilter('ALL')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {sortBy !== 'newest' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-slate-800 font-bold text-[11px] shadow-2xs">
                <span>Sorted: {sortBy}</span>
                <button type="button" onClick={() => setSortBy('newest')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleClearAllFilters}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-white hover:bg-rose-50 text-slate-600 hover:text-rose-700 border border-slate-200 font-bold text-[11px] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Filters</span>
          </button>
        </div>
      )}

      {/* Deal Assignment Sync Feedback Banner */}
      {assignStatusMsg && (
        <div
          className={`px-4 py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-between gap-2 animate-fade-in shrink-0 ${assignStatusMsg.type === 'error'
            ? 'bg-rose-50 border-rose-200 text-rose-800'
            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
        >
          <div className="flex items-center gap-2">
            {assignStatusMsg.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            )}
            <span>{assignStatusMsg.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setAssignStatusMsg(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Bulk Assignment Bar */}
      {isSuperAdmin && selectedDealIds.length > 0 && (
        <div className="bg-gradient-to-r from-slate-900 to-slate-800 text-white px-4 py-2.5 rounded-2xl shadow-lg flex flex-wrap items-center justify-between gap-3 animate-fade-in text-xs font-semibold shrink-0">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-[#EE3124] text-white flex items-center justify-center font-black text-xs">
              {selectedDealIds.length}
            </span>
            <span>deal(s) selected for bulk assignment</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-slate-300 text-xs font-medium">Assign to:</span>
            <select
              onChange={(e) => {
                if (!e.target.value) return;
                if (e.target.value === '__CLEAR__') {
                  handleBulkAssign(null);
                } else {
                  const member = teamMembers.find(m => String(m.id) === String(e.target.value));
                  handleBulkAssign(member || null);
                }
                e.target.value = '';
              }}
              disabled={isAssigning}
              className="bg-slate-800 text-white text-xs font-bold border border-slate-600 rounded-xl px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-[#EE3124] cursor-pointer"
            >
              <option value="">Select sales team member...</option>
              {teamMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.email})
                </option>
              ))}
              <option value="__CLEAR__">-- Clear Handler (Unassign) --</option>
            </select>
            <button
              type="button"
              onClick={() => setSelectedDealIds([])}
              className="px-2.5 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer text-xs font-bold"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Deals Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] overflow-hidden flex flex-col flex-1 min-h-0">
        {loading && (
          <div className="p-12 text-center text-slate-500 space-y-3">
            <div className="w-8 h-8 border-4 border-[#EE3124] border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs font-semibold">Loading deals from HubSpot CRM...</p>
          </div>
        )}

        {error && !loading && (
          <div className="p-8 text-center text-red-600 bg-red-50 border border-red-200 rounded-2xl m-4 space-y-2">
            <p className="text-sm font-bold">Failed to load deals: {error}</p>
          </div>
        )}

        {!loading && !error && filteredDeals.length === 0 && (
          <div className="p-12 text-center text-slate-400 space-y-3">
            <Briefcase className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">
              {!isSuperAdmin ? 'No self-created deals found' : 'No HubSpot deals found'}
            </p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {!isSuperAdmin
                ? 'Only deals created by your account are displayed in this view. Create your first deal to start tracking your sales pipeline.'
                : 'Create a new deal or associate deals with contacts/companies.'
              }
            </p>
            {canCreate && (
              <button
                onClick={handleOpenCreateModal}
                className="px-4 py-2 rounded-2xl bg-gradient-to-r from-[#F7941D] to-[#EE3124] text-white text-xs font-bold shadow-md shadow-orange-600/20 cursor-pointer"
              >
                + Create First Deal
              </button>
            )}
          </div>
        )}

        {!loading && !error && filteredDeals.length > 0 && viewMode === 'board' && (
          <DealsKanbanBoard
            deals={filteredDeals}
            pipelines={activePipelines}
            selectedPipelineId={pipelineFilter}
            onSelectPipeline={(pid) => {
              setPipelineFilter(pid);
              setStageFilter('ALL');
            }}
            onSelectDeal={(d) => { setSelectedDeal(d); setDealModalTab('about'); }}
            onMoveDealStage={handleMoveDealStage}
            onScheduleFollowUp={onScheduleFollowUp}
            getHandlerBadge={getHandlerBadge}
            canEdit={canEdit}
            canCreateTask={canCreateTask}
            movingDealId={movingDealId}
          />
        )}

        {!loading && !error && filteredDeals.length > 0 && viewMode === 'table' && (
          <>
            <div className="overflow-x-auto overflow-y-auto flex-1 min-h-0">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 z-10 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                  <tr>
                    {isSuperAdmin && (
                      <th className="w-10 px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          checked={
                            paginatedDeals.length > 0 &&
                            paginatedDeals.every(d => selectedDealIds.includes(d.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              const idsOnPage = paginatedDeals.map(d => d.id);
                              setSelectedDealIds(prev => Array.from(new Set([...prev, ...idsOnPage])));
                            } else {
                              const idsOnPageSet = new Set(paginatedDeals.map(d => d.id));
                              setSelectedDealIds(prev => prev.filter(id => !idsOnPageSet.has(id)));
                            }
                          }}
                          className="rounded border-slate-300 text-[#EE3124] focus:ring-[#EE3124] cursor-pointer"
                        />
                      </th>
                    )}
                    {visibleColumns.map((col) => (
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
                  {paginatedDeals.map((d) => {
                    const renderDealCell = (colId) => {
                      switch (colId) {
                        case 'dealname': {
                          const cold = getDealColdStatus(d, resolveStageName(d.dealstage, activePipelines) || '', renderNowMs);
                          return (
                            <td key={colId} className="px-4 py-3.5 font-bold text-slate-900">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-50 to-orange-50 text-amber-600 flex items-center justify-center shrink-0 border border-amber-100/80 shadow-2xs group-hover:scale-105 transition-transform">
                                  <Briefcase className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      onClick={() => setSelectedDeal(d)}
                                      className="truncate max-w-[200px] font-extrabold block text-slate-900 text-xs sm:text-sm hover:text-amber-600 transition-colors cursor-pointer hover:underline"
                                      title="Click to view deal details"
                                    >
                                      {d.dealname || '—'}
                                    </span>
                                    {cold.isCold && (
                                      <span
                                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold border inline-flex items-center gap-0.5 shrink-0 ${cold.badgeClass}`}
                                        title={`Open deal with ${cold.daysSilent} days since last client reply/creation`}
                                      >
                                        <Flame className="w-2.5 h-2.5" />
                                        {cold.daysSilent}d
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-slate-400 font-medium block truncate max-w-[180px]">
                                    {d.id ? `ID #${d.id}` : 'HubSpot Sales Pipeline'}
                                  </span>
                                </div>
                              </div>
                            </td>
                          );
                        }
                        case 'handled_by':
                          return (
                            <td key={colId} className="px-4 py-3.5 whitespace-nowrap">
                              <div className="relative inline-block text-left">
                                {canEditHandlers ? (
                                  <button
                                    type="button"
                                    onClick={() => setAssignDropdownOpenDealId(assignDropdownOpenDealId === d.id ? null : d.id)}
                                    className="group/assign inline-flex items-center gap-1.5 focus:outline-none cursor-pointer rounded-xl hover:ring-2 hover:ring-purple-400/40 transition-all"
                                    title="Click to assign deal to a sales team member"
                                  >
                                    {getHandlerBadge(d)}
                                    <ChevronDown className="w-3 h-3 text-slate-400 group-hover/assign:text-purple-600 transition-colors" />
                                  </button>
                                ) : (
                                  getHandlerBadge(d)
                                )}

                                {canEditHandlers && assignDropdownOpenDealId === d.id && (
                                  <>
                                    <div
                                      className="fixed inset-0 z-40"
                                      onClick={() => setAssignDropdownOpenDealId(null)}
                                    />
                                    <div className="absolute left-0 mt-1.5 w-64 bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 py-2 animate-modal-pop text-xs">
                                      <div className="px-3 pb-2 border-b border-slate-100 flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                                            Assign Handlers
                                          </span>
                                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-black bg-purple-100 text-purple-700">
                                            Multi-select
                                          </span>
                                        </div>
                                        {isAssigning ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin text-purple-600" />
                                        ) : (
                                          <span className="text-[10px] font-bold text-slate-400">
                                            {((d.assigned_user_ids?.length) || (d.assigned_to ? d.assigned_to.split(',').length : 0))} selected
                                          </span>
                                        )}
                                      </div>
                                      <div className="max-h-52 overflow-y-auto py-1 px-1 space-y-0.5">
                                        {teamMembers.length === 0 ? (
                                          <div className="px-3 py-2 text-slate-400 text-xs italic">No active team members</div>
                                        ) : (
                                          teamMembers.map((m) => {
                                            const currentIds = (d.assigned_user_ids && d.assigned_user_ids.length > 0)
                                              ? d.assigned_user_ids.map(Number)
                                              : (d.assigned_user_id ? [Number(d.assigned_user_id)] : []);
                                            const isSelected = currentIds.includes(Number(m.id)) || (d.assigned_to && d.assigned_to.includes(m.name));
                                            const initials = (m.name || 'U')
                                              .split(' ')
                                              .map(n => n[0])
                                              .join('')
                                              .substring(0, 2)
                                              .toUpperCase();

                                            return (
                                              <div
                                                key={m.id}
                                                onClick={() => handleToggleDealHandler(d, m)}
                                                className={`w-full text-left px-2.5 py-1.5 rounded-xl flex items-center justify-between transition-all cursor-pointer select-none ${isSelected
                                                  ? 'bg-purple-50 text-purple-900 font-bold border border-purple-200/60 shadow-2xs'
                                                  : 'text-slate-700 hover:bg-slate-50 font-medium'
                                                  }`}
                                              >
                                                <div className="flex items-center gap-2 truncate pr-2">
                                                  <div className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 transition-all ${isSelected
                                                    ? 'bg-purple-600 border-purple-600 text-white shadow-2xs'
                                                    : 'border-slate-300 bg-white hover:border-purple-400'
                                                    }`}>
                                                    {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                                                  </div>
                                                  <span className="w-5 h-5 rounded-full bg-gradient-to-tr from-purple-600 to-indigo-600 text-white text-[9px] font-black flex items-center justify-center shrink-0">
                                                    {initials}
                                                  </span>
                                                  <div className="truncate">
                                                    <div className="text-xs truncate">{m.name}</div>
                                                    <div className="text-[10px] text-slate-400 font-normal truncate">{m.email}</div>
                                                  </div>
                                                </div>
                                              </div>
                                            );
                                          })
                                        )}
                                      </div>
                                      <div className="border-t border-slate-100 pt-1.5 px-3 flex items-center justify-between">
                                        {(d.assigned_to || (d.assigned_user_ids && d.assigned_user_ids.length > 0)) ? (
                                          <button
                                            type="button"
                                            disabled={isAssigning}
                                            onClick={() => handleClearAllHandlers(d.id)}
                                            className="text-rose-600 hover:text-rose-800 font-bold text-[11px] cursor-pointer hover:underline disabled:opacity-50"
                                          >
                                            Clear All (Unassign)
                                          </button>
                                        ) : <span />}
                                        <button
                                          type="button"
                                          onClick={() => setAssignDropdownOpenDealId(null)}
                                          className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[10px] cursor-pointer shadow-2xs"
                                        >
                                          Done
                                        </button>
                                      </div>
                                    </div>
                                  </>
                                )}
                              </div>
                            </td>
                          );
                        case 'pipeline':
                          return (
                            <td key={colId} className="px-4 py-3.5 whitespace-nowrap">
                              <span className="font-semibold text-xs px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 border border-slate-200/80 whitespace-nowrap inline-flex items-center">
                                {getPipelineLabel(d.pipeline)}
                              </span>
                            </td>
                          );
                        case 'dealstage':
                          return (
                            <td key={colId} className="px-4 py-3.5 whitespace-nowrap">
                              {getStageBadge(d.dealstage, d.pipeline)}
                            </td>
                          );
                        case 'amount':
                          return (
                            <td key={colId} className="px-4 py-3.5 font-extrabold text-emerald-600 font-mono text-xs sm:text-sm whitespace-nowrap">
                              ${Number(d.amount || 0).toLocaleString()}
                            </td>
                          );
                        case 'lead_source':
                          return (
                            <td key={colId} className="px-4 py-3.5 whitespace-nowrap">
                              {(() => {
                                const lsList = d.hubspot_lead_source
                                  ? String(d.hubspot_lead_source).split(';').map(s => s.trim()).filter(Boolean)
                                  : [];
                                if (lsList.length === 0) {
                                  return <span className="text-slate-300 font-semibold">—</span>;
                                }
                                return (
                                  <span
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80 shadow-2xs"
                                    title={lsList.join(', ')}
                                  >
                                    <Tag className="w-3 h-3 text-emerald-600 shrink-0" />
                                    <span>{lsList[0]}{lsList.length > 1 ? ` +${lsList.length - 1}` : ''}</span>
                                  </span>
                                );
                              })()}
                            </td>
                          );
                        case 'sync_origin':
                          return (
                            <td key={colId} className="px-4 py-3.5 whitespace-nowrap">
                              {getSourceBadge(d.lead_source, d.created_by)}
                            </td>
                          );
                        case 'created_by':
                          return (
                            <td key={colId} className="px-4 py-3.5 whitespace-nowrap">
                              {getCreatorBadge(d.created_by)}
                            </td>
                          );
                        case 'createdate':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-slate-500 text-xs font-medium whitespace-nowrap">
                              {d.createdate ? (
                                <div className="space-y-0.5">
                                  <div className="font-semibold text-slate-700">{formatDate(d.createdate)}</div>
                                  <div className="text-[10px] text-slate-400">{formatTime(d.createdate)}</div>
                                </div>
                              ) : '—'}
                            </td>
                          );
                        case 'closedate':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              {d.closedate ? formatDate(d.closedate) : <span className="text-slate-300">—</span>}
                            </td>
                          );
                        case 'hubspot_owner_id': {
                          const ownerObj = owners.find(o => String(o.id) === String(d.hubspot_owner_id));
                          const ownerLabel = ownerObj
                            ? (ownerObj.name || `${ownerObj.firstName || ''} ${ownerObj.lastName || ''}`.trim() || ownerObj.email)
                            : (d.hubspot_owner_id ? `Owner #${d.hubspot_owner_id}` : 'No owner');
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              <span className={!ownerObj && !d.hubspot_owner_id ? 'text-slate-400 font-medium' : ''}>
                                {ownerLabel}
                              </span>
                            </td>
                          );
                        }
                        case 'dealtype': {
                          const dtOpt = dealTypes.find(t => t.value === d.dealtype);
                          const dtLabel = dtOpt?.label || d.dealtype || '';
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              {dtLabel || <span className="text-slate-300">—</span>}
                            </td>
                          );
                        }
                        case 'hs_priority': {
                          const pKey = String(d.hs_priority || '').toLowerCase();
                          const badgeMap = {
                            high: 'bg-rose-50 text-rose-700 border-rose-200',
                            medium: 'bg-amber-50 text-amber-700 border-amber-200',
                            low: 'bg-sky-50 text-sky-700 border-sky-200'
                          };
                          return (
                            <td key={colId} className="px-4 py-3.5 whitespace-nowrap">
                              {pKey ? (
                                <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border capitalize ${badgeMap[pKey] || 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                                  {pKey}
                                </span>
                              ) : <span className="text-slate-300 font-semibold">—</span>}
                            </td>
                          );
                        }
                        case 'service_line':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              {d.service_line || <span className="text-slate-300">—</span>}
                            </td>
                          );
                        case 'engagement_type':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              {d.engagement_type || <span className="text-slate-300">—</span>}
                            </td>
                          );
                        case 'lost_reason_category':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              {d.lost_reason_category || <span className="text-slate-300">—</span>}
                            </td>
                          );
                        case 'delivery_date':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              {d.delivery_date ? formatDate(d.delivery_date) : <span className="text-slate-300">—</span>}
                            </td>
                          );
                        case 'project_start_date':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              {d.project_start_date ? formatDate(d.project_start_date) : <span className="text-slate-300">—</span>}
                            </td>
                          );
                        default:
                          return null;
                      }
                    };

                    return (
                    <tr key={d.id} className="hover:bg-slate-50/80 transition-colors group">
                      {isSuperAdmin && (
                        <td className="w-10 px-3 py-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={selectedDealIds.includes(d.id)}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedDealIds(prev => [...prev, d.id]);
                              } else {
                                setSelectedDealIds(prev => prev.filter(id => id !== d.id));
                              }
                            }}
                            className="rounded border-slate-300 text-[#EE3124] focus:ring-[#EE3124] cursor-pointer"
                          />
                        </td>
                      )}
                      {visibleColumns.map(col => renderDealCell(col.id))}

                      <td className="px-4 py-3.5 text-right whitespace-nowrap sticky right-0 bg-white group-hover:bg-slate-50 z-10 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.08)]">
                        <div className="flex items-center justify-end">
                          <div className="inline-flex items-center gap-0.5 p-1 rounded-2xl bg-slate-100/80 border border-slate-200/80 shadow-2xs hover:bg-slate-100 hover:border-slate-300 transition-all duration-200">
                            <button
                              onClick={() => { setSelectedDeal(d); setDealModalTab('about'); }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold text-slate-700 hover:text-amber-600 hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 group/btn cursor-pointer"
                              title="View Deal Details"
                            >
                              <Eye className="w-3.5 h-3.5 text-slate-400 group-hover/btn:text-amber-600 transition-colors" />
                              <span>Details</span>
                            </button>

                            <div className="w-px h-3.5 bg-slate-200/80 my-auto" />
                            <button
                              onClick={() => { setSelectedDeal(d); setDealModalTab('activities'); }}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-xl text-xs font-bold text-slate-700 hover:text-[#EE3124] hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 group/btn cursor-pointer"
                              title="View Deal Activities Timeline"
                            >
                              <Activity className="w-3.5 h-3.5 text-slate-400 group-hover/btn:text-[#EE3124] transition-colors" />
                              <span className="hidden xl:inline">Activity</span>
                            </button>

                            {canEdit && (
                              <>
                                <div className="w-px h-3.5 bg-slate-200/80 my-auto" />
                                <button
                                  onClick={() => handleStartEditDeal(d)}
                                  className="p-1 rounded-xl text-slate-500 hover:text-blue-600 hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 cursor-pointer"
                                  title="Edit Deal"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}

                            {canDelete && (
                              <>
                                <div className="w-px h-3.5 bg-slate-200/80 my-auto" />
                                <button
                                  onClick={() => {
                                    setDeletingDeal(d);
                                    setActionError('');
                                    setActionSuccess('');
                                  }}
                                  className="p-1 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 cursor-pointer"
                                  title="Delete Deal"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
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
                  Showing <span className="font-bold text-slate-800">{((currentPage - 1) * pageSize + 1).toLocaleString()}</span> to{' '}
                  <span className="font-bold text-slate-800">
                    {Math.min(currentPage * pageSize, filteredDeals.length).toLocaleString()}
                  </span>{' '}
                  of <span className="font-bold text-slate-800">{filteredDeals.length.toLocaleString()}</span>{' '}
                  {pipelineFilter !== 'ALL' ? (
                    <span>{getPipelineLabel(pipelineFilter)} deals <span className="text-slate-400 font-medium">({deals.length} total across all pipelines)</span></span>
                  ) : filteredDeals.length !== deals.length ? (
                    <span>filtered deals <span className="text-slate-400 font-medium">({deals.length} total in CRM)</span></span>
                  ) : (
                    <span>deals</span>
                  )}
                </div>
                <span className="text-slate-300">|</span>
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-400 font-medium">Per page:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => {
                      setPageSize(Number(e.target.value));
                      setCurrentPage(1);
                    }}
                    className="bg-white border border-slate-200 rounded-lg px-2 py-0.5 text-xs font-bold text-slate-700 cursor-pointer focus:outline-none focus:ring-1 focus:ring-[#EE3124]"
                  >
                    <option value={10}>10</option>
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold disabled:opacity-40 hover:bg-slate-100 transition-all cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-bold text-slate-700">
                  Page {currentPage} of {totalPages}
                </span>
                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold disabled:opacity-40 hover:bg-slate-100 transition-all cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* CREATE HUBSPOT DEAL DRAWER (Strictly matching HubSpot Screenshot 3) */}
      {showCreateModal && createPortal(
        <div className="fixed inset-0 z-[9999] overflow-hidden">
          {/* Backdrop overlay */}
          <div
            onClick={resetCreateDealModal}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity animate-fade-in"
          />

          {/* Right Slide-over Panel matching HubSpot */}
          <div className="fixed inset-y-0 right-0 w-full sm:max-w-xl md:max-w-[560px] bg-white shadow-2xl flex flex-col z-[10000] border-l border-slate-200 animate-slide-left">

            {/* Drawer Header */}
            <div className="px-6 py-4.5 border-b border-slate-200 flex items-center justify-between shrink-0 bg-white">
              <h2 className="font-bold text-lg sm:text-xl text-slate-900 tracking-tight">Create Deal</h2>
              <button
                type="button"
                onClick={resetCreateDealModal}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5">
              {createSuccessMsg ? (
                <div className="p-4 rounded-2xl bg-emerald-50 text-emerald-800 font-bold text-xs flex items-center gap-2.5 border border-emerald-200 animate-fade-in">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>{createSuccessMsg}</span>
                </div>
              ) : (
                <form id="create-deal-form" onSubmit={(e) => handleCreateDealSubmit(e, false)} className="space-y-4 text-xs sm:text-sm">
                  {createErrorMsg && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 text-rose-800 font-bold text-xs border border-rose-200 flex items-start gap-2.5 animate-shake">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{createErrorMsg}</span>
                    </div>
                  )}

                  {/* 1. Deal name * */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      Deal name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder=""
                      value={newDealData.dealname}
                      onChange={(e) => {
                        setNewDealData({ ...newDealData, dealname: e.target.value });
                        if (createErrorMsg) setCreateErrorMsg('');
                      }}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm font-medium"
                    />
                  </div>

                  {/* 2. Pipeline * */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      Pipeline *
                    </label>
                    <div className="relative">
                      <select
                        value={newDealData.pipeline}
                        onChange={(e) => handleCreatePipelineChange(e.target.value)}
                        className="w-full appearance-none px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer text-xs sm:text-sm pr-9"
                      >
                        {activePipelines.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {/* 3. Deal stage * */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      Deal stage *
                    </label>
                    <div className="relative">
                      <select
                        value={newDealData.dealstage}
                        onChange={(e) => setNewDealData({ ...newDealData, dealstage: e.target.value })}
                        className="w-full appearance-none px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer text-xs sm:text-sm pr-9"
                      >
                        {(activePipelines.find(p => p.id === newDealData.pipeline)?.stages || activePipelines[0]?.stages || []).map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {/* Dependent properties triggered by Deal Stage */}
                  {renderDependentPropertiesBox(
                    newDealData,
                    setNewDealData,
                    resolveDealDependentFields(newDealData.pipeline, newDealData.dealstage, activePipelines)
                  )}

                  {/* 4. Amount (Hidden when Amount * is already shown inside Dependent properties) */}
                  {!resolveDealDependentFields(newDealData.pipeline, newDealData.dealstage, activePipelines).some(f => f.key === 'amount') && (
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1.5">
                        Amount
                      </label>
                      <input
                        type="number"
                        step="any"
                        placeholder=""
                        value={newDealData.amount}
                        onChange={(e) => setNewDealData({ ...newDealData, amount: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                      />
                    </div>
                  )}

                  {/* 5. Close date */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      Close date
                    </label>
                    <div className="relative">
                      <input
                        type="date"
                        value={newDealData.closedate}
                        onChange={(e) => setNewDealData({ ...newDealData, closedate: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                      />
                    </div>
                  </div>

                  {/* 6. Deal owner */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      Deal owner
                    </label>
                    <SearchableDropdown
                      options={ownerDropdownOptions}
                      value={newDealData.hubspot_owner_id}
                      onChange={(val) => setNewDealData(prev => ({ ...prev, hubspot_owner_id: val }))}
                      emptyOption={{ value: '__NONE__', label: 'No owner (Unassigned)' }}
                      placeholder="Select deal owner"
                    />
                  </div>

                  {/* 6b. Deal Handled By (Creator pre-assigned + Multi-Select Co-Handlers) */}
                  {renderHandlerSelector(
                    newDealData.assigned_user_ids,
                    (next) => setNewDealData(prev => ({
                      ...prev,
                      assigned_user_ids: next,
                      assigned_user_id: next[0] ? String(next[0]) : ''
                    })),
                    !isSuperAdmin
                      ? 'You are assigned by default. Click any team member below to add them as a co-handler.'
                      : null
                  )}

                  {/* 6c. HubSpot Lead Source (Multiple Checkboxes) */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-bold text-slate-800">
                        Lead Source
                      </label>
                      <span className="text-[10px] font-semibold text-slate-400">
                        Acquisition Channel
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 p-2.5 bg-slate-50/80 border border-slate-200 rounded-xl">
                      {dealLeadSources.map((src) => {
                        const isChecked = (newDealData.deal_lead_source || []).includes(src.value);
                        return (
                          <button
                            key={src.value}
                            type="button"
                            onClick={() => {
                              setNewDealData((prev) => {
                                const current = prev.deal_lead_source || [];
                                const next = current.includes(src.value)
                                  ? current.filter(v => v !== src.value)
                                  : [...current, src.value];
                                return { ...prev, deal_lead_source: next };
                              });
                            }}
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${isChecked
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40'
                              }`}
                          >
                            {isChecked && <Check className="w-3 h-3" />}
                            <span>{src.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 7. Deal type */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      Deal type
                    </label>
                    <div className="relative">
                      <select
                        value={newDealData.dealtype}
                        onChange={(e) => setNewDealData({ ...newDealData, dealtype: e.target.value })}
                        className="w-full appearance-none px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer text-xs sm:text-sm pr-9"
                      >
                        <option value=""></option>
                        {dealTypes.filter(dt => dt.value).map((dt) => (
                          <option key={dt.value} value={dt.value}>
                            {dt.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {/* 8. Priority */}
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1.5">
                      Priority
                    </label>
                    <div className="relative">
                      <select
                        value={newDealData.hs_priority}
                        onChange={(e) => setNewDealData({ ...newDealData, hs_priority: e.target.value })}
                        className="w-full appearance-none px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer text-xs sm:text-sm pr-9"
                      >
                        <option value=""></option>
                        {dealPriorities.filter(dp => dp.value).map((dp) => (
                          <option key={dp.value} value={dp.value}>
                            {dp.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    </div>
                  </div>

                  {/* SECTION: Associate Deal with */}
                  <div className="pt-3 pb-1 border-t border-slate-200">
                    <h3 className="text-sm font-bold text-slate-900 mb-3">
                      Associate Deal with
                    </h3>

                    {/* Contact Association */}
                    <div className="space-y-1.5 mb-3" ref={contactSelectRef}>
                      <label className="block text-xs font-bold text-slate-800">
                        Contact
                      </label>

                      {/* Quick Create Contact Inline */}
                      {isQuickCreateOpen ? (
                        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3 animate-fade-in shadow-2xs">
                          <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
                            <span className="text-xs font-bold text-slate-900">Create & Link New Contact</span>
                            <button
                              type="button"
                              onClick={() => setIsQuickCreateOpen(false)}
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {quickContactError && (
                            <div className="p-2 rounded-lg bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">
                              {quickContactError}
                            </div>
                          )}

                          <div className="space-y-2">
                            <input
                              type="text"
                              placeholder="Full Name *"
                              value={quickContactData.name}
                              onChange={(e) => setQuickContactData({ ...quickContactData, name: e.target.value })}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#00A389] focus:border-[#00A389]"
                            />
                            <input
                              type="email"
                              placeholder="Email Address *"
                              value={quickContactData.email}
                              onChange={(e) => setQuickContactData({ ...quickContactData, email: e.target.value })}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#00A389] focus:border-[#00A389]"
                            />
                            <input
                              type="text"
                              placeholder="Phone Number (optional)"
                              value={quickContactData.phone}
                              onChange={(e) => setQuickContactData({ ...quickContactData, phone: e.target.value })}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#00A389] focus:border-[#00A389]"
                            />
                          </div>

                          <div className="flex justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setIsQuickCreateOpen(false)}
                              className="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-200"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isCreatingContact}
                              onClick={handleQuickCreateContact}
                              className="px-3 py-1 rounded-lg text-xs font-bold text-white bg-[#00A389] hover:bg-[#008f77] shadow-xs cursor-pointer"
                            >
                              {isCreatingContact ? 'Creating...' : 'Create & Link'}
                            </button>
                          </div>
                        </div>
                      ) : selectedContactObj && !isContactDropdownOpen ? (
                        /* Selected Contact Display */
                        <div className="px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl flex items-center justify-between text-xs sm:text-sm">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-bold text-slate-900 truncate">
                              {selectedContactObj.name || selectedContactObj.email}
                            </span>
                            {selectedContactObj.email && (
                              <span className="text-slate-400 text-xs truncate">
                                ({selectedContactObj.email})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setIsContactDropdownOpen(true);
                                setContactSearchText('');
                              }}
                              className="text-xs font-bold text-[#00A389] hover:underline px-2 py-1 cursor-pointer"
                            >
                              Change
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setNewDealData(prev => ({ ...prev, contactId: '' }));
                                setContactSearchText('');
                              }}
                              className="p-1 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* Search / Dropdown Input */
                        <div className="relative">
                          <div className="relative">
                            <input
                              type="text"
                              value={contactSearchText}
                              onChange={(e) => {
                                setContactSearchText(e.target.value);
                                if (!isContactDropdownOpen) setIsContactDropdownOpen(true);
                              }}
                              onFocus={() => setIsContactDropdownOpen(true)}
                              placeholder="Search"
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm pr-9"
                            />
                            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>

                          {/* Dropdown Menu */}
                          {isContactDropdownOpen && (
                            <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-30 max-h-56 overflow-y-auto p-1 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  setNewDealData(prev => ({ ...prev, contactId: '' }));
                                  setIsContactDropdownOpen(false);
                                  setContactSearchText('');
                                }}
                                className="w-full px-3 py-2 rounded-lg text-left text-slate-500 hover:bg-slate-50 flex items-center justify-between cursor-pointer"
                              >
                                <span>No Contact (Skip association)</span>
                              </button>

                              {isSearchingContacts ? (
                                <div className="py-3 px-3 text-center text-slate-500 flex items-center justify-center gap-2">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00A389]" />
                                  <span>Searching HubSpot contacts...</span>
                                </div>
                              ) : filteredModalContacts.length === 0 ? (
                                <div className="py-3 px-3 text-center space-y-2">
                                  <div className="text-slate-500">No contact found</div>
                                  {canCreateContact && (
                                    <button
                                      type="button"
                                      onClick={() => openQuickCreate(contactSearchText)}
                                      className="px-3 py-1.5 rounded-full bg-[#00A389] text-white text-xs font-bold hover:bg-[#008f77] mx-auto cursor-pointer"
                                    >
                                      + Create & Link Contact
                                    </button>
                                  )}
                                </div>
                              ) : (
                                filteredModalContacts.map((c) => (
                                  <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => {
                                      setNewDealData(prev => ({ ...prev, contactId: c.id }));
                                      setIsContactDropdownOpen(false);
                                      setContactSearchText('');
                                    }}
                                    className="w-full px-3 py-2 rounded-lg text-left hover:bg-slate-100 flex items-center justify-between transition-colors cursor-pointer"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900 truncate">{c.name || 'Unnamed'}</div>
                                      <div className="text-[11px] text-slate-500 truncate">{c.email || 'No email'}</div>
                                    </div>
                                    {String(newDealData.contactId) === String(c.id) && (
                                      <Check className="w-4 h-4 text-[#00A389] shrink-0" />
                                    )}
                                  </button>
                                ))
                              )}

                              {canCreateContact && (
                                <div className="pt-1 mt-1 border-t border-slate-100">
                                  <button
                                    type="button"
                                    onClick={() => openQuickCreate(contactSearchText)}
                                    className="w-full px-3 py-1.5 rounded-lg text-left text-xs font-bold text-[#00A389] hover:bg-[#00A389]/10 cursor-pointer"
                                  >
                                    + Create New Contact
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Add timeline activity checkbox */}
                      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none pt-1">
                        <input
                          type="checkbox"
                          checked={newDealData.addContactTimeline}
                          onChange={(e) => setNewDealData({ ...newDealData, addContactTimeline: e.target.checked })}
                          className="rounded text-[#00A389] focus:ring-[#00A389] border-slate-300 cursor-pointer w-3.5 h-3.5"
                        />
                        <span className="flex items-center gap-1">
                          <span>Add timeline activity from this Contact</span>
                          <Info className="w-3.5 h-3.5 text-slate-400" />
                        </span>
                      </label>
                    </div>

                    {/* Company Association */}
                    <div className="space-y-1.5 mb-3" ref={companySelectRef}>
                      <label className="block text-xs font-bold text-slate-800 flex items-center gap-1">
                        <span>Company</span>
                        <Info className="w-3.5 h-3.5 text-slate-400" />
                      </label>

                      {/* Quick Create Company Inline */}
                      {isQuickCreateCompanyOpen ? (
                        <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3 animate-fade-in shadow-2xs">
                          <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
                            <span className="text-xs font-bold text-slate-900">Create & Link New Company</span>
                            <button
                              type="button"
                              onClick={() => setIsQuickCreateCompanyOpen(false)}
                              className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-200/60"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          {quickCompanyError && (
                            <div className="p-2 rounded-lg bg-rose-50 text-rose-700 text-xs font-medium border border-rose-200">
                              {quickCompanyError}
                            </div>
                          )}

                          <div className="space-y-2">
                            <input
                              type="text"
                              placeholder="Company Name *"
                              value={quickCompanyData.name}
                              onChange={(e) => setQuickCompanyData({ ...quickCompanyData, name: e.target.value })}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#00A389] focus:border-[#00A389]"
                            />
                            <input
                              type="text"
                              placeholder="Domain (e.g. acme.com)"
                              value={quickCompanyData.domain}
                              onChange={(e) => setQuickCompanyData({ ...quickCompanyData, domain: e.target.value })}
                              className="w-full px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-xs text-slate-900 focus:outline-none focus:ring-1 focus:ring-[#00A389] focus:border-[#00A389]"
                            />
                          </div>

                          <div className="flex justify-end gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => setIsQuickCreateCompanyOpen(false)}
                              className="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-200"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isCreatingCompany}
                              onClick={handleQuickCreateCompany}
                              className="px-3 py-1 rounded-lg text-xs font-bold text-white bg-[#00A389] hover:bg-[#008f77] shadow-xs cursor-pointer"
                            >
                              {isCreatingCompany ? 'Creating...' : 'Create & Link'}
                            </button>
                          </div>
                        </div>
                      ) : selectedCompanyObj && !isCompanyDropdownOpen ? (
                        /* Selected Company Display */
                        <div className="px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl flex items-center justify-between text-xs sm:text-sm">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-bold text-slate-900 truncate">
                              {selectedCompanyObj.name || selectedCompanyObj.domain}
                            </span>
                            {selectedCompanyObj.domain && selectedCompanyObj.domain !== '—' && (
                              <span className="text-slate-400 text-xs truncate">
                                ({selectedCompanyObj.domain})
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setIsCompanyDropdownOpen(true);
                                setCompanySearchText('');
                              }}
                              className="text-xs font-bold text-[#00A389] hover:underline px-2 py-1 cursor-pointer"
                            >
                              Change
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setNewDealData(prev => ({ ...prev, companyId: '', companyName: '', companyDomain: '' }));
                                setCompanySearchText('');
                              }}
                              className="p-1 text-slate-400 hover:text-slate-600 rounded cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        /* Search / Dropdown Input */
                        <div className="relative">
                          <div className="relative">
                            <input
                              type="text"
                              value={companySearchText}
                              onChange={(e) => {
                                setCompanySearchText(e.target.value);
                                if (!isCompanyDropdownOpen) setIsCompanyDropdownOpen(true);
                              }}
                              onFocus={() => setIsCompanyDropdownOpen(true)}
                              placeholder="Search"
                              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm pr-9"
                            />
                            <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          </div>

                          {/* Dropdown Menu */}
                          {isCompanyDropdownOpen && (
                            <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-xl shadow-lg z-30 max-h-56 overflow-y-auto p-1 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  setNewDealData(prev => ({ ...prev, companyId: '', companyName: '', companyDomain: '' }));
                                  setIsCompanyDropdownOpen(false);
                                  setCompanySearchText('');
                                }}
                                className="w-full px-3 py-2 rounded-lg text-left text-slate-500 hover:bg-slate-50 flex items-center justify-between cursor-pointer"
                              >
                                <span>No Company (Skip association)</span>
                              </button>

                              {filteredModalCompanies.length === 0 ? (
                                <div className="py-3 px-3 text-center space-y-2">
                                  <div className="text-slate-500">No company found</div>
                                  {canCreateCompany && (
                                    <button
                                      type="button"
                                      onClick={() => openQuickCreateCompany(companySearchText)}
                                      className="px-3 py-1.5 rounded-full bg-[#00A389] text-white text-xs font-bold hover:bg-[#008f77] mx-auto cursor-pointer"
                                    >
                                      + Create & Link Company
                                    </button>
                                  )}
                                </div>
                              ) : (
                                filteredModalCompanies.map((c) => (
                                  <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => {
                                      setNewDealData(prev => ({
                                        ...prev,
                                        companyId: c.id,
                                        companyName: c.name || '',
                                        companyDomain: c.domain || ''
                                      }));
                                      setIsCompanyDropdownOpen(false);
                                      setCompanySearchText('');
                                    }}
                                    className="w-full px-3 py-2 rounded-lg text-left hover:bg-slate-100 flex items-center justify-between transition-colors cursor-pointer"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-900 truncate">{c.name || 'Unnamed'}</div>
                                      <div className="text-[11px] text-slate-500 truncate">{c.domain || 'No domain'}</div>
                                    </div>
                                    {String(newDealData.companyId) === String(c.id) && (
                                      <Check className="w-4 h-4 text-[#00A389] shrink-0" />
                                    )}
                                  </button>
                                ))
                              )}

                              {canCreateCompany && (
                                <div className="pt-1 mt-1 border-t border-slate-100">
                                  <button
                                    type="button"
                                    onClick={() => openQuickCreateCompany(companySearchText)}
                                    className="w-full px-3 py-1.5 rounded-lg text-left text-xs font-bold text-[#00A389] hover:bg-[#00A389]/10 cursor-pointer"
                                  >
                                    + Create New Company
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Add timeline activity checkbox */}
                      <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none pt-1">
                        <input
                          type="checkbox"
                          checked={newDealData.addCompanyTimeline}
                          onChange={(e) => setNewDealData({ ...newDealData, addCompanyTimeline: e.target.checked })}
                          className="rounded text-[#00A389] focus:ring-[#00A389] border-slate-300 cursor-pointer w-3.5 h-3.5"
                        />
                        <span className="flex items-center gap-1">
                          <span>Add timeline activity from this Company</span>
                          <Info className="w-3.5 h-3.5 text-slate-400" />
                        </span>
                      </label>
                    </div>

                    {/* Add line item & Quantity Row matching Screenshot 3 */}
                    <div className="grid grid-cols-[1fr_90px] gap-3 pt-1">
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Add line item
                        </label>
                        <div className="relative">
                          <select
                            value={newDealData.lineItem}
                            onChange={(e) => setNewDealData({ ...newDealData, lineItem: e.target.value })}
                            className="w-full appearance-none px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer text-xs sm:text-sm pr-9"
                          >
                            <option value="">Add a line item</option>
                            <option value="standard_pkg">Standard Implementation Package</option>
                            <option value="enterprise_lic">Enterprise License (Annual)</option>
                            <option value="pro_services">Professional Services (Hourly)</option>
                            <option value="support_plan">Support & Maintenance Plan</option>
                            <option value="custom_integration">Custom Integration Service</option>
                          </select>
                          <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Quantity
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={newDealData.quantity}
                          onChange={(e) => setNewDealData({ ...newDealData, quantity: parseInt(e.target.value, 10) || 0 })}
                          className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm text-center"
                        />
                      </div>
                    </div>
                  </div>
                </form>
              )}
            </div>

            {/* Fixed Drawer Footer matching Screenshot 3 */}
            <div className="px-6 py-4 border-t border-slate-200 bg-white flex items-center gap-2.5 shrink-0">
              {(() => {
                const createDependentFields = resolveDealDependentFields(newDealData.pipeline, newDealData.dealstage, activePipelines);
                const depStatus = validateDealDependentFields(newDealData, createDependentFields);
                const isBlocked = !newDealData.dealname.trim() || !depStatus.valid || isSubmitting;
                return (
                  <>
                    <button
                      type="submit"
                      form="create-deal-form"
                      disabled={isBlocked}
                      className={`px-4 py-2 rounded-full text-xs font-bold transition-all ${isBlocked
                        ? 'bg-[#f5f8fa] text-[#b0c1d4] border border-[#cbd6e2] cursor-not-allowed'
                        : 'bg-[#00A389] hover:bg-[#008f77] text-white shadow-xs cursor-pointer'
                        }`}
                    >
                      {isSubmitting ? 'Creating...' : 'Create'}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => handleCreateDealSubmit(e, true)}
                      disabled={isBlocked}
                      className={`px-4 py-2 rounded-full text-xs font-bold transition-all ${isBlocked
                        ? 'bg-[#f5f8fa] text-[#b0c1d4] border border-[#cbd6e2] cursor-not-allowed'
                        : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 shadow-2xs cursor-pointer'
                        }`}
                    >
                      Create and add another
                    </button>

                    <button
                      type="button"
                      onClick={resetCreateDealModal}
                      className="px-4 py-2 rounded-full bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs border border-slate-300 transition-colors cursor-pointer text-center"
                    >
                      Cancel
                    </button>
                  </>
                );
              })()}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Edit Deal Modal */}
      {editingDeal && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 border border-slate-200 shadow-2xl space-y-5 my-auto max-h-[88vh] overflow-y-auto animate-modal-pop">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-[#00A389]/10 text-[#00A389] flex items-center justify-center border border-[#00A389]/20">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">Edit HubSpot Deal</h3>
                  <p className="text-xs text-slate-500 font-medium">Update deal details in HubSpot CRM</p>
                </div>
              </div>
              <button
                onClick={() => setEditingDeal(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {actionSuccess ? (
              <div className="p-4 rounded-2xl bg-emerald-50 text-emerald-700 font-bold text-xs flex items-center gap-2 border border-emerald-200">
                <Check className="w-5 h-5 text-emerald-600" />
                {actionSuccess}
              </div>
            ) : (
              <form onSubmit={handleSaveDealEdit} className="space-y-4 text-xs sm:text-sm">
                {actionError && (
                  <div className="p-3 rounded-2xl bg-rose-50 text-rose-700 font-bold text-xs border border-rose-200">
                    {actionError}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    Deal Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Deal Name"
                    value={editDealData.dealname}
                    onChange={(e) => setEditDealData({ ...editDealData, dealname: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all"
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Pipeline *
                    </label>
                    <select
                      value={editDealData.pipeline}
                      onChange={(e) => handleEditPipelineChange(e.target.value)}
                      className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer"
                    >
                      {activePipelines.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Deal Stage *
                    </label>
                    <select
                      value={editDealData.dealstage}
                      onChange={(e) => setEditDealData({ ...editDealData, dealstage: e.target.value })}
                      className="w-full px-3 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer"
                    >
                      {(activePipelines.find(p => p.id === editDealData.pipeline)?.stages || activePipelines[0]?.stages || []).map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Stage-Dependent Properties in Edit Deal */}
                {renderDependentPropertiesBox(
                  editDealData,
                  setEditDealData,
                  resolveDealDependentFields(editDealData.pipeline, editDealData.dealstage, activePipelines)
                )}

                <div className="grid grid-cols-2 gap-4">
                  {!resolveDealDependentFields(editDealData.pipeline, editDealData.dealstage, activePipelines).some(f => f.key === 'amount') && (
                    <div>
                      <label className="block text-xs font-bold text-slate-800 mb-1">
                        Amount ($)
                      </label>
                      <input
                        type="number"
                        step="any"
                        placeholder="e.g. 5000"
                        value={editDealData.amount}
                        onChange={(e) => setEditDealData({ ...editDealData, amount: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Close Date
                    </label>
                    <input
                      type="date"
                      value={editDealData.closedate}
                      onChange={(e) => setEditDealData({ ...editDealData, closedate: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Deal Owner
                    </label>
                    <SearchableDropdown
                      options={ownerDropdownOptions}
                      value={editDealData.hubspot_owner_id}
                      onChange={(val) => setEditDealData(prev => ({ ...prev, hubspot_owner_id: val }))}
                      emptyOption={{ value: '__NONE__', label: 'No owner' }}
                      placeholder="Select owner"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Deal Type
                    </label>
                    <select
                      value={editDealData.dealtype}
                      onChange={(e) => setEditDealData({ ...editDealData, dealtype: e.target.value })}
                      className="w-full px-2.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer text-xs"
                    >
                      <option value=""></option>
                      {dealTypes.filter(dt => dt.value).map((dt) => (
                        <option key={dt.value} value={dt.value}>
                          {dt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      Priority
                    </label>
                    <select
                      value={editDealData.hs_priority}
                      onChange={(e) => setEditDealData({ ...editDealData, hs_priority: e.target.value })}
                      className="w-full px-2.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer text-xs"
                    >
                      <option value=""></option>
                      {dealPriorities.filter(dp => dp.value).map((dp) => (
                        <option key={dp.value} value={dp.value}>
                          {dp.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* HubSpot Lead Source (Multiple Checkboxes) */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="block text-xs font-bold text-slate-800">
                      Lead Source
                    </label>
                    <span className="text-[10px] font-semibold text-slate-400">
                      Acquisition Channel
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 p-2.5 bg-slate-50/80 border border-slate-200 rounded-xl">
                    {dealLeadSources.map((src) => {
                      const isChecked = (editDealData.deal_lead_source || []).includes(src.value);
                      return (
                        <button
                          key={src.value}
                          type="button"
                          onClick={() => {
                            setEditDealData((prev) => {
                              const current = prev.deal_lead_source || [];
                              const next = current.includes(src.value)
                                ? current.filter(v => v !== src.value)
                                : [...current, src.value];
                              return { ...prev, deal_lead_source: next };
                            });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1 ${isChecked
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40'
                            }`}
                        >
                          {isChecked && <Check className="w-3 h-3" />}
                          <span>{src.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {canEditHandlers ? (
                  renderHandlerSelector(
                    editDealData.assigned_user_ids,
                    (next) => setEditDealData(prev => ({
                      ...prev,
                      assigned_user_ids: next,
                      assigned_user_id: next[0] ? String(next[0]) : ''
                    }))
                  )
                ) : (
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-bold text-slate-800">
                        Deal Handled By (Assigned Sales Team Members)
                      </label>
                      <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full border border-slate-200 inline-flex items-center gap-1">
                        <ShieldCheck className="w-3 h-3 text-slate-400" />
                        <span>Admin Managed</span>
                      </span>
                    </div>
                    <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between gap-2">
                      <div>{getHandlerBadge(editingDeal)}</div>
                      <span className="text-[11px] text-slate-400 font-medium">Only admins can change handlers</span>
                    </div>
                  </div>
                )}

                {/* Additional Stage & Delivery Details (excluding fields already in Dependent properties above) */}
                {(() => {
                  const activeDepKeys = new Set(
                    resolveDealDependentFields(editDealData.pipeline, editDealData.dealstage, activePipelines).map(f => f.key)
                  );
                  const optionalEditFields = [
                    { key: 'service_line', label: 'Service Line' },
                    { key: 'platform_thread_url', label: 'Platform Thread URL' },
                    { key: 'engagement_type', label: 'Engagement Type' },
                    { key: 'lost_reason_category', label: 'Lost Reason Category' },
                    { key: 'client_email_confirmed', label: 'Client Email Confirmed' },
                    { key: 'project_start_date', label: 'Project Start Date' },
                    { key: 'delivery_date', label: 'Delivery Date' }
                  ].filter(f => !activeDepKeys.has(f.key));

                  return (
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                      <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        Additional Deal Properties
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {optionalEditFields.map((field) => (
                          <div key={field.key} className={field.key === 'platform_thread_url' ? 'sm:col-span-2' : ''}>
                            <label className="block text-xs font-bold text-slate-800 mb-1">
                              {field.label}
                            </label>
                            {renderDependentFieldInput(field, editDealData, setEditDealData)}
                          </div>
                        ))}
                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            Last Client Reply Date
                          </label>
                          <input
                            type="date"
                            value={editDealData.last_client_reply_date}
                            onChange={(e) => setEditDealData(prev => ({ ...prev, last_client_reply_date: e.target.value }))}
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            Closed Lost Reason
                          </label>
                          <textarea
                            rows={2}
                            placeholder="Optional notes on lost reason..."
                            value={editDealData.closed_lost_reason}
                            onChange={(e) => setEditDealData(prev => ({ ...prev, closed_lost_reason: e.target.value }))}
                            className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingDeal(null)}
                    className="px-4 py-2.5 rounded-2xl bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2.5 rounded-2xl bg-[#00A389] hover:bg-[#008f77] text-white text-xs font-bold shadow-md shadow-teal-600/20 disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmitting ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Delete Deal Modal */}
      {deletingDeal && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-2xl space-y-5 my-auto max-h-[85vh] overflow-y-auto animate-modal-pop">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center border border-rose-200">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">Delete Deal</h3>
                  <p className="text-xs text-slate-500 font-medium">Remove deal from HubSpot CRM</p>
                </div>
              </div>
              <button
                onClick={() => setDeletingDeal(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {actionSuccess ? (
              <div className="p-4 rounded-2xl bg-emerald-50 text-emerald-700 font-bold text-xs flex items-center gap-2 border border-emerald-200">
                <Check className="w-5 h-5 text-emerald-600" />
                {actionSuccess}
              </div>
            ) : (
              <div className="space-y-4 text-xs sm:text-sm">
                {actionError && (
                  <div className="p-3 rounded-2xl bg-rose-50 text-rose-700 font-bold text-xs border border-rose-200">
                    {actionError}
                  </div>
                )}

                <p className="text-slate-600 leading-relaxed">
                  Are you sure you want to delete deal <strong className="text-slate-900">{deletingDeal.dealname}</strong> from HubSpot CRM? This action cannot be undone.
                </p>

                {/* Additional Stage & Delivery Details (excluding fields already in Dependent properties above) */}
                {(() => {
                  const activeDepKeys = new Set(
                    resolveDealDependentFields(editDealData.pipeline, editDealData.dealstage, activePipelines).map(f => f.key)
                  );
                  const optionalEditFields = [
                    { key: 'service_line', label: 'Service Line' },
                    { key: 'platform_thread_url', label: 'Platform Thread URL' },
                    { key: 'engagement_type', label: 'Engagement Type' },
                    { key: 'lost_reason_category', label: 'Lost Reason Category' },
                    { key: 'client_email_confirmed', label: 'Client Email Confirmed' },
                    { key: 'project_start_date', label: 'Project Start Date' },
                    { key: 'delivery_date', label: 'Delivery Date' }
                  ].filter(f => !activeDepKeys.has(f.key));

                  return (
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                      <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                        Additional Deal Properties
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {optionalEditFields.map((field) => (
                          <div key={field.key} className={field.key === 'platform_thread_url' ? 'sm:col-span-2' : ''}>
                            <label className="block text-xs font-bold text-slate-800 mb-1">
                              {field.label}
                            </label>
                            {renderDependentFieldInput(field, editDealData, setEditDealData)}
                          </div>
                        ))}
                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            Last Client Reply Date
                          </label>
                          <input
                            type="date"
                            value={editDealData.last_client_reply_date}
                            onChange={(e) => setEditDealData(prev => ({ ...prev, last_client_reply_date: e.target.value }))}
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            Closed Lost Reason
                          </label>
                          <textarea
                            rows={2}
                            placeholder="Optional notes on lost reason..."
                            value={editDealData.closed_lost_reason}
                            onChange={(e) => setEditDealData(prev => ({ ...prev, closed_lost_reason: e.target.value }))}
                            className="w-full px-3.5 py-2 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()}

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeletingDeal(null)}
                    className="px-4 py-2.5 rounded-2xl bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleConfirmDeleteDeal}
                    disabled={isSubmitting}
                    className="px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-md shadow-rose-600/20 disabled:opacity-50"
                  >
                    {isSubmitting ? 'Deleting...' : 'Delete Deal'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Deal Details Modal */}
      {selectedDeal && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 border border-slate-200 shadow-2xl space-y-5 my-auto max-h-[88vh] overflow-y-auto animate-modal-pop">

            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-amber-500 to-orange-600 text-white font-black text-base flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
                  <Briefcase className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base sm:text-lg text-slate-900 leading-tight truncate">
                    {selectedDeal.dealname || 'Unnamed Deal'}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <span className="text-xs text-slate-500 font-semibold">ID: #{selectedDeal.id}</span>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-800 border border-slate-200">
                      {getPipelineLabel(selectedDeal.pipeline)}
                    </span>
                    {getStageBadge(selectedDeal.dealstage, selectedDeal.pipeline)}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedDeal(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 ml-2"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Top Navigation Tabs: About Deal vs Deal Activities */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100/90 rounded-2xl border border-slate-200/80">
              <button
                type="button"
                onClick={() => setDealModalTab('about')}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${dealModalTab === 'about'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200/70'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-white/60'
                  }`}
              >
                <FileText className="w-3.5 h-3.5 text-amber-500" />
                <span>About Deal</span>
              </button>

              <button
                type="button"
                onClick={() => setDealModalTab('activities')}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${dealModalTab === 'activities'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200/70'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-white/60'
                  }`}
              >
                <Activity className="w-3.5 h-3.5 text-[#EE3124]" />
                <span>Deal Activities</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${dealModalTab === 'activities'
                  ? 'bg-orange-100 text-[#EE3124]'
                  : 'bg-slate-200 text-slate-600'
                  }`}>
                  {loadingActivities ? '...' : dealActivities.length}
                </span>
              </button>
            </div>

            {/* Content Details: About Deal View */}
            {dealModalTab === 'about' && (
              <div className="space-y-3.5 text-xs sm:text-sm">

                {/* Amount & Projected Close Date Banner */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3.5 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-emerald-700 flex items-center gap-1.5">
                      <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Deal Amount</span>
                    </div>
                    <div className="text-xl font-black text-emerald-700 font-mono">
                      ${Number(selectedDeal.amount || 0).toLocaleString()}
                    </div>
                    <div className="text-[10px] text-emerald-600 font-medium">HubSpot CRM Value</div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-blue-500" />
                      <span>Projected Close Date</span>
                    </div>
                    <div className="font-extrabold text-slate-900 text-sm">
                      {formatDate(selectedDeal.closedate)}
                    </div>
                    <div className="text-[10px] text-slate-400 font-medium">Target close date</div>
                  </div>
                </div>

                {/* Deal Handled By & HubSpot Owner */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-purple-500" />
                      <span>Deal Handled By</span>
                    </div>
                    <div>
                      {getHandlerBadge(selectedDeal)}
                    </div>
                    {selectedDeal.assigned_to && (
                      <div className="text-[11px] font-semibold text-slate-600 truncate" title={selectedDeal.assigned_to}>
                        {selectedDeal.assigned_to}
                      </div>
                    )}
                    {selectedDeal.assigned_user_email && (
                      <div className="text-[10px] text-slate-400 truncate">{selectedDeal.assigned_user_email}</div>
                    )}
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-blue-500" />
                      <span>HubSpot Deal Owner</span>
                    </div>
                    <div className="font-extrabold text-slate-900">
                      {getOwnerName(selectedDeal.hubspot_owner_id)}
                    </div>
                    <div className="text-[10px] text-slate-400 font-medium">HubSpot CRM Owner</div>
                  </div>
                </div>

                {/* Sync Origin & Created By */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-amber-500" />
                      <span>Sync Origin</span>
                    </div>
                    <div>
                      {getSourceBadge(selectedDeal.lead_source, selectedDeal.created_by)}
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Created By / Ingestion</span>
                    </div>
                    <div>
                      {getCreatorBadge(selectedDeal.created_by)}
                    </div>
                  </div>
                </div>

                {/* HubSpot Lead Source (Acquisition Channel) */}
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                  <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Lead Source</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(() => {
                      const lsList = selectedDeal.hubspot_lead_source
                        ? String(selectedDeal.hubspot_lead_source).split(';').map(s => s.trim()).filter(Boolean)
                        : [];
                      if (lsList.length === 0) {
                        return <span className="text-xs font-semibold text-slate-400">—</span>;
                      }
                      return lsList.map(ls => (
                        <span
                          key={ls}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shadow-2xs"
                        >
                          <Check className="w-3 h-3 text-emerald-600" />
                          <span>{ls}</span>
                        </span>
                      ));
                    })()}
                  </div>
                </div>

                {/* Deal Type & Priority */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-teal-500" />
                      <span>Deal Type</span>
                    </div>
                    <div className="font-extrabold text-slate-900 capitalize">
                      {selectedDeal.dealtype ? selectedDeal.dealtype.replace(/([a-z])([A-Z])/g, '$1 $2') : '—'}
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-rose-500" />
                      <span>Priority</span>
                    </div>
                    <div className="font-extrabold text-slate-900 capitalize">
                      {selectedDeal.hs_priority || 'Normal'}
                    </div>
                  </div>
                </div>

                {/* Stage-Specific & Delivery Properties (About This Deal) */}
                {(selectedDeal.service_line ||
                  selectedDeal.platform_thread_url ||
                  selectedDeal.engagement_type ||
                  selectedDeal.lost_reason_category ||
                  selectedDeal.closed_lost_reason ||
                  selectedDeal.last_client_reply_date ||
                  selectedDeal.delivery_date ||
                  selectedDeal.project_start_date ||
                  selectedDeal.client_email_confirmed) && (
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {selectedDeal.service_line && (
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Service Line</div>
                        <div className="font-bold text-xs text-slate-800 mt-0.5">{selectedDeal.service_line}</div>
                      </div>
                    )}
                    {selectedDeal.engagement_type && (
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Engagement Type</div>
                        <div className="font-bold text-xs text-slate-800 mt-0.5">{selectedDeal.engagement_type}</div>
                      </div>
                    )}
                    {selectedDeal.platform_thread_url && (
                      <div className="sm:col-span-2">
                        <div className="text-[10px] uppercase font-bold text-slate-400">Platform Thread URL</div>
                        <a
                          href={selectedDeal.platform_thread_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-bold text-xs text-[#0091ae] hover:underline break-all inline-flex items-center gap-1 mt-0.5"
                        >
                          <span>{selectedDeal.platform_thread_url}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      </div>
                    )}
                    {selectedDeal.lost_reason_category && (
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Lost Reason Category</div>
                        <div className="font-bold text-xs text-rose-700 mt-0.5">{selectedDeal.lost_reason_category}</div>
                      </div>
                    )}
                    {selectedDeal.closed_lost_reason && (
                      <div className="sm:col-span-2">
                        <div className="text-[10px] uppercase font-bold text-slate-400">Closed Lost Reason</div>
                        <div className="font-medium text-xs text-slate-700 mt-0.5 whitespace-pre-wrap">{selectedDeal.closed_lost_reason}</div>
                      </div>
                    )}
                    {selectedDeal.client_email_confirmed && (
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Client Email Confirmed</div>
                        <div className="font-bold text-xs text-slate-800 mt-0.5">
                          {selectedDeal.client_email_confirmed === 'true' ? 'Yes' : 'No'}
                        </div>
                      </div>
                    )}
                    {selectedDeal.project_start_date && (
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Project Start Date</div>
                        <div className="font-bold text-xs text-slate-800 mt-0.5">{formatDate(selectedDeal.project_start_date)}</div>
                      </div>
                    )}
                    {selectedDeal.delivery_date && (
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Delivery Date</div>
                        <div className="font-bold text-xs text-slate-800 mt-0.5">{formatDate(selectedDeal.delivery_date)}</div>
                      </div>
                    )}
                    {selectedDeal.last_client_reply_date && (
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Last Client Reply Date</div>
                        <div className="font-bold text-xs text-slate-800 mt-0.5">{formatDate(selectedDeal.last_client_reply_date)}</div>
                      </div>
                    )}
                  </div>
                )}

                {/* Created Date & Time */}
                {selectedDeal.createdate && (
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-500" />
                      <span>Created Date & Time</span>
                    </div>
                    <div className="text-xs font-bold text-slate-700">
                      {formatDateTime(selectedDeal.createdate)}
                    </div>
                  </div>
                )}

                {/* Description / Notes if any */}
                {selectedDeal.description && (
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-400" />
                      <span>Description / Notes</span>
                    </div>
                    <div className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed max-h-32 overflow-y-auto font-sans p-2.5 bg-white rounded-xl border border-slate-200/80 font-medium">
                      {selectedDeal.description}
                    </div>
                  </div>
                )}

                {/* Associated Contacts */}
                {detailAssociatedContacts.length > 0 && (
                  <div className="p-3 rounded-2xl bg-gradient-to-r from-blue-50/70 via-indigo-50/30 to-slate-50 border border-blue-200 space-y-2">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-blue-700 flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-blue-600" />
                      <span>Associated Contact(s) ({detailAssociatedContacts.length})</span>
                    </div>
                    <div className="space-y-1.5">
                      {detailAssociatedContacts.map(c => (
                        <div key={c.id} className="p-2.5 rounded-xl bg-white border border-blue-100 flex items-center justify-between shadow-2xs">
                          <div>
                            <div className="font-bold text-xs text-slate-900">{c.name || 'Unnamed Contact'}</div>
                            <div className="text-[10px] text-slate-500">{c.email || c.phone || 'No email'}</div>
                          </div>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 border border-blue-200">
                            #{c.id}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Associated Company */}
                {detailAssociatedCompany && (
                  <div className="p-3 rounded-2xl bg-gradient-to-r from-purple-50/70 via-pink-50/30 to-slate-50 border border-purple-200 space-y-1.5">
                    <div className="text-[10px] font-extrabold uppercase tracking-wider text-purple-700 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-purple-600" />
                      <span>Associated Company</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="font-extrabold text-xs text-slate-900">{detailAssociatedCompany.name}</div>
                        <div className="text-[11px] text-slate-500">{detailAssociatedCompany.domain || 'No domain'}</div>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                        ID: #{detailAssociatedCompany.id}
                      </span>
                    </div>
                  </div>
                )}

              </div>
            )}

            {/* Deal Activities Tab View */}
            {dealModalTab === 'activities' && (
              <div className="space-y-4 text-xs sm:text-sm">

                {/* Search & Filter Bar */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search activities, notes, tasks..."
                      value={activitySearchQuery}
                      onChange={(e) => setActivitySearchQuery(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] transition-all"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 self-end sm:self-auto">
                    <button
                      type="button"
                      disabled={loadingActivities}
                      onClick={() => fetchActivitiesForDeal(selectedDeal.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                      title="Refresh real-time activities from HubSpot CRM"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingActivities ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>
                </div>

                {/* Sub-Filters Matching HubSpot */}
                <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-100">
                  <button
                    type="button"
                    onClick={() => setActivityTypeFilter('ALL')}
                    className={`px-3 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${activityTypeFilter === 'ALL'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                  >
                    All activities ({dealActivities.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActivityTypeFilter('task')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${activityTypeFilter === 'task'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                  >
                    <ListTodo className="w-3 h-3" />
                    <span>Tasks ({activityCounts.task || 0})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActivityTypeFilter('note')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${activityTypeFilter === 'note'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>Notes ({activityCounts.note || 0})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActivityTypeFilter('stage_change')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${activityTypeFilter === 'stage_change'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                  >
                    <Activity className="w-3 h-3" />
                    <span>Stage Changes ({activityCounts.stage_change || 0})</span>
                  </button>
                </div>

                {/* Loading / Error States */}
                {loadingActivities && (
                  <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-slate-400">
                    <Loader2 className="w-7 h-7 text-[#EE3124] animate-spin" />
                    <p className="text-xs font-semibold">Loading HubSpot deal activities...</p>
                  </div>
                )}

                {activitiesError && (
                  <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-rose-500" />
                    <span>{activitiesError}</span>
                  </div>
                )}

                {/* Timeline Cards Feed */}
                {!loadingActivities && !activitiesError && (
                  <>
                    {filteredActivities.length === 0 ? (
                      <div className="py-12 text-center space-y-2 bg-slate-50/60 rounded-2xl border border-dashed border-slate-200 p-6">
                        <Activity className="w-8 h-8 text-slate-300 mx-auto" />
                        <div className="font-extrabold text-xs text-slate-700">No activities found</div>
                        <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                          {activitySearchQuery
                            ? `No activities match "${activitySearchQuery}".`
                            : 'No tasks, notes, or activities are currently associated with this deal in HubSpot CRM.'}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
                        {filteredActivities.map((act) => {
                          const formattedDate = formatDateTime(act.timestamp);

                          // Task Card
                          if (act.type === 'task') {
                            const isCompleted = act.status === 'COMPLETED';
                            const isCollapsed = collapsedActivityIds.has(act.id);
                            const dueDateObj = act.dueDate || act.timestamp || null;
                            const dueDateStr = formatDate(dueDateObj);
                            const dueTimeStr = formatTime(dueDateObj, '11:20 AM');

                            return (
                              <div
                                key={act.id}
                                className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs hover:border-slate-300 transition-all space-y-3"
                              >
                                {/* Header: Expand toggle, Title, Actions, Timestamp */}
                                <div className="flex items-start justify-between gap-2">
                                  <div
                                    onClick={() => toggleActivityCollapse(act.id)}
                                    className="flex items-center gap-1.5 font-bold text-xs text-slate-800 cursor-pointer select-none hover:text-slate-950"
                                  >
                                    <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
                                    <span>Task assigned to <strong className="text-slate-900">{getOwnerName(act.ownerId)}</strong> via UPW: No next activity</span>
                                  </div>
                                  <div className="flex items-center gap-2 text-[11px] text-slate-400 font-medium shrink-0">
                                    <span className="text-slate-500 hover:text-slate-700 cursor-pointer">Actions ▾</span>
                                    <span>•</span>
                                    <span>{formattedDate}</span>
                                  </div>
                                </div>

                                {/* Checkbox / Strikethrough Task Subject */}
                                <div className="flex items-center gap-2.5 pl-5">
                                  <div className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${isCompleted ? 'bg-emerald-600 text-white shadow-xs shadow-emerald-600/30' : 'border-2 border-slate-300 text-transparent'
                                    }`}>
                                    <Check className="w-3.5 h-3.5" />
                                  </div>
                                  <span className={`text-xs ${isCompleted ? 'line-through text-slate-500 font-semibold' : 'font-extrabold text-slate-900'
                                    }`}>
                                    {act.title}
                                  </span>
                                </div>

                                {!isCollapsed && (
                                  <>
                                    {/* Due date & Reminder row */}
                                    <div className="flex flex-wrap items-center gap-4 text-xs pt-1 pl-5">
                                      <div className="space-y-1">
                                        <div className="text-[11px] font-semibold text-slate-500">Due date</div>
                                        <div className="flex items-center gap-1.5">
                                          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-700 font-medium text-xs">
                                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                            <span>{dueDateStr}</span>
                                          </div>
                                          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-700 font-medium text-xs">
                                            <Clock className="w-3.5 h-3.5 text-slate-400" />
                                            <span>{dueTimeStr}</span>
                                          </div>
                                        </div>
                                      </div>

                                      <div className="space-y-1">
                                        <div className="text-[11px] font-semibold text-slate-500">Reminder</div>
                                        <div className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-700 font-medium text-xs cursor-pointer">
                                          <span>No reminder</span>
                                          <ChevronDown className="w-3 h-3 text-slate-400" />
                                        </div>
                                      </div>

                                      <div className="space-y-1 pt-4">
                                        <label className="inline-flex items-center gap-1.5 text-slate-600 text-xs font-medium cursor-pointer">
                                          <input type="checkbox" disabled className="rounded border-slate-300 text-[#EE3124]" />
                                          <span>Set to repeat</span>
                                        </label>
                                      </div>
                                    </div>

                                    {/* Task Attributes 5-column grid */}
                                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-3 pl-5 border-t border-slate-100 text-xs">
                                      <div>
                                        <div className="text-[10px] uppercase font-bold text-slate-400 mb-0.5">Task stage</div>
                                        <div className="font-extrabold text-slate-900 inline-flex items-center gap-1">
                                          <span className={isCompleted ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                                            {isCompleted ? 'Completed' : 'Pending'}
                                          </span>
                                          <ChevronDown className="w-3 h-3 text-slate-400" />
                                        </div>
                                      </div>

                                      <div>
                                        <div className="text-[10px] uppercase font-bold text-slate-400 mb-0.5">Task Type</div>
                                        <div className="font-extrabold text-slate-900">
                                          {act.taskType || 'To-do'}
                                        </div>
                                      </div>

                                      <div>
                                        <div className="text-[10px] uppercase font-bold text-slate-400 mb-0.5">Priority</div>
                                        <div className="font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                                          <span className={`w-2 h-2 rounded-full ${act.priority === 'HIGH' ? 'bg-rose-500' : act.priority === 'MEDIUM' ? 'bg-amber-500' : 'bg-slate-300'}`} />
                                          <span>{act.priority && act.priority !== 'NONE' ? act.priority : 'None'}</span>
                                        </div>
                                      </div>

                                      <div>
                                        <div className="text-[10px] uppercase font-bold text-slate-400 mb-0.5">Queue</div>
                                        <div className="font-extrabold text-slate-900 inline-flex items-center gap-1">
                                          <span className="truncate">{act.queue || 'Upwork follow-ups'}</span>
                                          <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
                                        </div>
                                      </div>

                                      <div>
                                        <div className="text-[10px] uppercase font-bold text-slate-400 mb-0.5">Assigned to</div>
                                        <div className="font-extrabold text-slate-900 truncate">
                                          {getOwnerName(act.ownerId)}
                                        </div>
                                      </div>
                                    </div>

                                    {/* Task Notes Section */}
                                    <div className="pt-2 pl-5 space-y-1.5">
                                      <div className="text-[11px] font-bold text-slate-700">Task Notes</div>
                                      <div className="p-3 bg-slate-50/90 rounded-xl border border-slate-200 text-xs text-slate-700 leading-relaxed font-sans whitespace-pre-wrap relative group/note">
                                        {act.body || 'This open Upwork deal has had no scheduled task or meeting for a day. Check the Upwork thread and either schedule the next touchpoint or move the deal to the right stage.'}
                                        <Edit3 className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 bottom-2.5 opacity-60 hover:opacity-100 cursor-pointer" />
                                      </div>

                                      <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 font-medium">
                                        <button type="button" className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 cursor-pointer">
                                          <MessageSquare className="w-3 h-3 text-slate-400" />
                                          <span>Add comment</span>
                                        </button>
                                        <div className="inline-flex items-center gap-1 text-slate-500 cursor-pointer hover:text-slate-800">
                                          <span>1 association</span>
                                          <ChevronDown className="w-3 h-3 text-slate-400" />
                                        </div>
                                      </div>
                                    </div>
                                  </>
                                )}
                              </div>
                            );
                          }

                          // Note Card
                          if (act.type === 'note') {
                            const isCollapsed = collapsedActivityIds.has(act.id);
                            const noteAuthor = act.authorName || (act.ownerId ? getOwnerName(act.ownerId) : (selectedDeal?.created_by || 'Team Member'));
                            return (
                              <div
                                key={act.id}
                                className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-2.5 hover:border-slate-300 transition-all"
                              >
                                <div className="flex items-center justify-between text-xs">
                                  <div
                                    onClick={() => toggleActivityCollapse(act.id)}
                                    className="flex items-center gap-1.5 font-extrabold text-slate-900 cursor-pointer select-none hover:text-amber-700"
                                  >
                                    <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
                                    <span>Note by {noteAuthor}</span>
                                  </div>
                                  <div className="flex items-center gap-2 text-[11px] text-slate-400 font-medium">
                                    <span className="text-slate-500 hover:text-slate-700 cursor-pointer">Actions ▾</span>
                                    <span>•</span>
                                    <span>{formattedDate}</span>
                                  </div>
                                </div>

                                {!isCollapsed && (
                                  <>
                                    <div className="p-3 bg-amber-50/30 rounded-xl border border-amber-200/60 text-xs text-slate-800 font-medium leading-relaxed font-sans whitespace-pre-wrap">
                                      {act.body || 'Empty note'}
                                    </div>

                                    <div className="flex items-center justify-between text-[11px] text-slate-500 font-medium pt-1">
                                      <button type="button" className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-800 cursor-pointer">
                                        <MessageSquare className="w-3 h-3 text-slate-400" />
                                        <span>Add comment</span>
                                      </button>
                                      <div className="inline-flex items-center gap-1 text-slate-500 cursor-pointer hover:text-slate-800">
                                        <span>1 association</span>
                                        <ChevronDown className="w-3 h-3 text-slate-400" />
                                      </div>
                                    </div>
                                  </>
                                )}
                              </div>
                            );
                          }

                          // Stage Change Card
                          if (act.type === 'stage_change') {
                            const actorName = act.authorName || (act.updatedBy ? getOwnerName(act.updatedBy) : (selectedDeal?.created_by || 'Team Member'));
                            return (
                              <div
                                key={act.id}
                                className="p-3.5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-between gap-3 text-xs"
                              >
                                <div className="flex items-center gap-2.5 flex-wrap">
                                  <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-700 font-black text-[11px]">
                                    Deal Activity
                                  </span>
                                  <span className="text-slate-700 font-medium">
                                    <strong className="text-slate-900">{actorName}</strong> moved{' '}
                                    <strong className="text-slate-900">{selectedDeal.dealname}</strong> to{' '}
                                    {getStageBadge(act.stageName || act.stageId, selectedDeal.pipeline)}
                                  </span>
                                  <button type="button" className="text-blue-600 font-bold hover:underline cursor-pointer text-xs">
                                    View details
                                  </button>
                                </div>
                                <span className="text-[11px] text-slate-400 shrink-0 font-medium">
                                  {formattedDate}
                                </span>
                              </div>
                            );
                          }

                          // Creation Event Card
                          if (act.type === 'created') {
                            const creatorDisplay = act.creatorName || (selectedDeal && selectedDeal.created_by) || (act.ownerId ? getOwnerName(act.ownerId) : 'Local Form Bridge');
                            const isHubSpotDirect = creatorDisplay === 'HubSpot CRM' || creatorDisplay === 'HubSpot Direct';
                            const isPublicForm = creatorDisplay === 'Public Lead Form' || creatorDisplay === 'Website Form';

                            let creationText;
                            if (isPublicForm) {
                              creationText = <>This deal was created via <strong className="text-slate-900">Public Lead Form</strong></>;
                            } else if (isHubSpotDirect) {
                              creationText = <>This deal was created from <strong className="text-slate-900">HubSpot CRM</strong></>;
                            } else {
                              creationText = <>This deal was created by <strong className="text-slate-900">{creatorDisplay}</strong></>;
                            }

                            return (
                              <div
                                key={act.id}
                                className="p-3.5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-between gap-3 text-xs"
                              >
                                <div className="flex items-center gap-2.5">
                                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-black text-[11px]">
                                    Created
                                  </span>
                                  <span className="text-slate-700 font-medium">
                                    {creationText}
                                  </span>
                                </div>
                                <span className="text-[11px] text-slate-400 shrink-0 font-medium">
                                  {formattedDate}
                                </span>
                              </div>
                            );
                          }

                          // Generic fallback (call, email, meeting)
                          return (
                            <div
                              key={act.id}
                              className="p-3.5 rounded-2xl bg-white border border-slate-200 shadow-2xs space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="font-extrabold text-xs text-slate-900 capitalize">
                                  {act.type}: {act.title}
                                </div>
                                <span className="text-[10px] text-slate-400 font-medium">
                                  {formattedDate}
                                </span>
                              </div>
                              {act.body && (
                                <p className="text-xs text-slate-600">{act.body}</p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

              </div>
            )}

            {/* Modal Actions Footer */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
              <a
                href={`https://app.hubspot.com/contacts/245317936/record/0-3/${selectedDeal.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-[#EE3124] bg-orange-50 hover:bg-orange-100 border border-orange-200/80 transition-colors shadow-2xs"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open in HubSpot CRM</span>
              </a>

              <div className="flex items-center gap-2">
                {canCreateTask && onScheduleFollowUp && (
                  <button
                    type="button"
                    onClick={() => {
                      const d = selectedDeal;
                      setSelectedDeal(null);
                      onScheduleFollowUp({ deal: d });
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-[#007a8c] bg-teal-50 hover:bg-[#00A389] hover:text-white border border-teal-200 transition-colors cursor-pointer"
                  >
                    <ListTodo className="w-3.5 h-3.5" />
                    <span>+ Follow-up Task</span>
                  </button>
                )}

                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      const d = selectedDeal;
                      setSelectedDeal(null);
                      handleStartEditDeal(d);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Deal</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSelectedDeal(null)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 transition-colors shadow-md shadow-slate-900/10 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>

          </div>
        </div>,
        document.body
      )}

      <TableSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        title="Table Settings — Deals & Sales Pipeline"
        columnDefs={DEAL_TABLE_COLUMNS}
        selectedIds={visibleColumnIds}
        onSave={saveColumns}
        onReset={resetColumns}
        isSaving={isSavingColumns}
      />
    </div>
  );
}


