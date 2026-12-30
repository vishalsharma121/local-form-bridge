import { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { 
  Search, 
  Download, 
  User, 
  ChevronLeft, 
  ChevronRight, 
  CheckSquare, 
  Square, 
  Copy, 
  Check, 
  X, 
  ArrowUpDown, 
  Edit3, 
  Trash2, 
  AlertTriangle, 
  Eye, 
  Plus, 
  Building2, 
  UserCheck, 
  Laptop, 
  Cloud,
  Briefcase,
  Globe,
  Tag,
  ChevronDown,
  Loader2,
  ExternalLink,
  SlidersHorizontal
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDate, formatTime, formatDateTime } from '../../utils/dateFilterUtils';
import { useTableColumns } from '../../hooks/useTableColumns';
import TableSettingsModal, { TableSettingsButton } from './TableSettingsModal';
import SearchableDropdown from '../common/SearchableDropdown';
import RecordPageLayout from './record/RecordPageLayout';
import RecordActivityTimeline from './record/RecordActivityTimeline';
import RecordAssociationsSidebar from './record/RecordAssociationsSidebar';
import RecordOverviewPanel from './record/RecordOverviewPanel';

const RECENT_CONTACT_CACHE_TTL_MS = 5 * 60 * 1000;
const getRecentContactExpiry = () => Date.now() + RECENT_CONTACT_CACHE_TTL_MS;

const CONTACT_TABLE_COLUMNS = [
  { id: 'contact', label: 'Contact Name', defaultVisible: true, pinned: true, description: 'Full name and job title' },
  { id: 'email', label: 'Email Address', defaultVisible: true, description: 'Primary email with one-click copy' },
  { id: 'owner_stage', label: 'Owner & Stage', defaultVisible: true, description: 'Lifecycle stage, lead status, and owner' },
  { id: 'phone', label: 'Phone Number', defaultVisible: true, description: 'Contact phone number' },
  { id: 'record_source', label: 'Record Source', defaultVisible: true, description: 'HubSpot object source channel' },
  { id: 'channel', label: 'Channel', defaultVisible: true, description: 'Origin platform badge' },
  { id: 'created_by', label: 'Created By', defaultVisible: true, description: 'Team member or system creator' },
  { id: 'jobtitle', label: 'Job Title', defaultVisible: false, description: 'Contact role or title' },
  { id: 'lifecyclestage', label: 'Lifecycle Stage', defaultVisible: false, description: 'Standalone HubSpot lifecycle stage' },
  { id: 'hs_lead_status', label: 'Lead Status', defaultVisible: false, description: 'Standalone HubSpot lead status' },
  { id: 'hubspot_owner_id', label: 'Contact Owner', defaultVisible: false, description: 'Assigned HubSpot owner' },
  { id: 'old_contact_owner', label: 'Second Contact Owner', defaultVisible: false, description: 'Secondary assigned contact owner(s)' },
  { id: 'technology', label: 'Technology', defaultVisible: false, description: 'HubSpot Technology multi-select field' },
  { id: 'leadsource', label: 'Leadsource', defaultVisible: false, description: 'HubSpot contact Leadsource' },
  { id: 'service_interested_in', label: 'Service Interested In', defaultVisible: false, description: 'Requested services multi-select' },
  { id: 'wix_market_place_service', label: 'Wix Market Place Service', defaultVisible: false, description: 'Wix Marketplace service detail' },
  { id: 'select_country', label: 'Select Country', defaultVisible: false, description: 'HubSpot Select Country field' },
  { id: 'createdate', label: 'Created Date', defaultVisible: false, description: 'Contact creation date & time' }
];

// eslint-disable-next-line react-refresh/only-export-components
export const RECORD_SOURCE_OPTIONS = [
  { value: 'INTEGRATION', label: 'Integration' },
  { value: 'CRM_UI', label: 'CRM UI' },
  { value: 'EXTENSION', label: 'Sales Extension' },
  { value: 'FORM', label: 'Forms' },
  { value: 'IMPORT', label: 'Import' },
  { value: 'CONVERSATIONS', label: 'Conversations' },
  { value: 'MEETINGS', label: 'Meetings' },
  { value: 'EMAIL_INTEGRATION', label: 'Email Integration' },
  { value: 'BCC_TO_CRM', label: 'BCC to CRM' },
  { value: 'FORWARD_TO_CRM', label: 'Forward to CRM' },
  { value: 'MOBILE_ANDROID', label: 'Mobile Android' },
  { value: 'MOBILE_IOS', label: 'Mobile iOS' },
  { value: 'API', label: 'API' }
];

// eslint-disable-next-line react-refresh/only-export-components
export function getRecordSourceBadge(rawSource = '', label = '', detail = '') {
  const code = String(rawSource || '').toUpperCase().trim();
  const displayLabel = label && label !== '—' ? label : (RECORD_SOURCE_OPTIONS.find(o => o.value === code)?.label || (code ? code.replace(/_/g, ' ') : '—'));

  if (!code && (!displayLabel || displayLabel === '—')) {
    return <span className="text-slate-400 text-xs font-medium">—</span>;
  }

  const styleMap = {
    INTEGRATION: 'bg-indigo-50 text-indigo-800 border-indigo-200/90',
    CRM_UI: 'bg-sky-50 text-sky-800 border-sky-200/90',
    EXTENSION: 'bg-amber-50 text-amber-800 border-amber-200/90',
    FORM: 'bg-emerald-50 text-emerald-800 border-emerald-200/90',
    IMPORT: 'bg-slate-100 text-slate-700 border-slate-200/90',
    CONVERSATIONS: 'bg-teal-50 text-teal-800 border-teal-200/90',
    MEETINGS: 'bg-purple-50 text-purple-800 border-purple-200/90',
    EMAIL_INTEGRATION: 'bg-cyan-50 text-cyan-800 border-cyan-200/90',
    API: 'bg-violet-50 text-violet-800 border-violet-200/90'
  };

  const pillClass = styleMap[code] || 'bg-slate-50 text-slate-700 border-slate-200/90';

  return (
    <div className="inline-flex flex-col items-start gap-0.5 max-w-[160px]" title={detail ? `${displayLabel}: ${detail}` : displayLabel}>
      <span className={`px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold border whitespace-nowrap inline-flex items-center gap-1 shadow-2xs ${pillClass}`}>
        <span>{displayLabel}</span>
      </span>
      {detail && (
        <span className="text-[10px] text-slate-400 font-medium truncate max-w-[150px] pl-0.5">
          {detail}
        </span>
      )}
    </div>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const LIFECYCLE_STAGES = [
  { value: 'subscriber', label: 'Subscriber' },
  { value: 'lead', label: 'Lead' },
  { value: 'marketingqualifiedlead', label: 'Marketing Qualified Lead' },
  { value: 'salesqualifiedlead', label: 'Sales Qualified Lead' },
  { value: 'opportunity', label: 'Opportunity' },
  { value: 'customer', label: 'Customer' },
  { value: 'evangelist', label: 'Evangelist' },
  { value: 'other', label: 'Other' }
];

// eslint-disable-next-line react-refresh/only-export-components
export const LEAD_STATUS_OPTIONS = [
  { value: '', label: '-- Select Lead Status --' },
  { value: 'NEW', label: 'New' },
  { value: 'OPEN', label: 'Open' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'OPEN_DEAL', label: 'Open Deal' },
  { value: 'UNQUALIFIED', label: 'Unqualified' },
  { value: 'ATTEMPTED_TO_CONTACT', label: 'Attempted to Contact' },
  { value: 'CONNECTED', label: 'Connected' },
  { value: 'BAD_TIMING', label: 'Bad Timing' }
];

// eslint-disable-next-line react-refresh/only-export-components
export const DEAL_STAGES = [
  { value: 'appointmentscheduled', label: 'Appointment Scheduled' },
  { value: 'qualifiedtobuy', label: 'Qualified to Buy' },
  { value: 'presentationscheduled', label: 'Presentation Scheduled' },
  { value: 'decisionmakerboughtin', label: 'Decision Maker Bought-In' },
  { value: 'contractsent', label: 'Contract Sent' },
  { value: 'closedwon', label: 'Closed Won' },
  { value: 'closedlost', label: 'Closed Lost' }
];

// eslint-disable-next-line react-refresh/only-export-components
export function formatDealStageLabel(stageId, pipelines = []) {
  if (!stageId) return 'In Discussion';
  const sId = String(stageId).trim();
  const sLower = sId.toLowerCase();

  if (Array.isArray(pipelines)) {
    for (const p of pipelines) {
      const found = (p.stages || []).find(st => String(st.id) === sId || String(st.id).toLowerCase() === sLower);
      if (found && found.label) return found.label;
    }
  }

  const KNOWN_MAP = {
    appointmentscheduled: 'In Discussion',
    qualifiedtobuy: 'Price Shared',
    presentationscheduled: 'Follow Up 1',
    decisionmakerboughtin: 'Follow up 2',
    contractsent: 'Follow up 3',
    closedwon: 'Closed Won',
    closedlost: 'Closed Lost',
    '4657038050': 'In Discussion',
    '4657038051': 'Price Shared',
    '4657038052': 'Follow Up 1',
    '4657038053': 'Follow up 2',
    '4657038054': 'Follow up 3',
    '4657038055': 'Closed Won',
    '4657038056': 'Closed Lost',
    '4694509293': 'New Lead',
    '4694509294': 'Contacted',
    '4694509286': 'In Discussion',
    '4694509287': 'Price Shared',
    '4694509288': 'Follow Up 1',
    '4694509289': 'Follow up 2',
    '4694509290': 'Follow up 3',
    '4694509291': 'Closed Won',
    '4694509292': 'Closed Lost',
  };

  if (KNOWN_MAP[sId]) return KNOWN_MAP[sId];
  if (KNOWN_MAP[sLower]) return KNOWN_MAP[sLower];

  return sId
    .replace(/^hs-eco-trx-/, '')
    .replace(/^hs-/, '')
    .replace(/[-_]/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (l) => l.toUpperCase());
}

// eslint-disable-next-line react-refresh/only-export-components
export function getLifecycleBadge(stage) {
  const s = (stage || 'lead').toLowerCase().trim();
  const config = {
    subscriber: { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200', label: 'Subscriber' },
    lead: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200', label: 'Lead' },
    marketingqualifiedlead: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200', label: 'MQL' },
    salesqualifiedlead: { bg: 'bg-indigo-50', text: 'text-indigo-700', border: 'border-indigo-200', label: 'SQL' },
    opportunity: { bg: 'bg-amber-50', text: 'text-amber-800', border: 'border-amber-200', label: 'Opportunity' },
    customer: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', label: 'Customer' },
    evangelist: { bg: 'bg-rose-50', text: 'text-rose-700', border: 'border-rose-200', label: 'Evangelist' },
    other: { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200', label: 'Other' },
  }[s] || { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200', label: stage || 'Lead' };

  return (
    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${config.bg} ${config.text} ${config.border} inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current opacity-70" />
      {config.label}
    </span>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function getLeadStatusBadge(status) {
  if (!status) return null;
  const s = status.toUpperCase().trim();
  const labels = {
    NEW: 'New',
    OPEN: 'Open',
    IN_PROGRESS: 'In Progress',
    OPEN_DEAL: 'Open Deal',
    UNQUALIFIED: 'Unqualified',
    ATTEMPTED_TO_CONTACT: 'Attempted to Contact',
    CONNECTED: 'Connected',
    BAD_TIMING: 'Bad Timing'
  };
  const label = labels[s] || status;
  return (
    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-slate-100 text-slate-700 border border-slate-200 inline-flex items-center gap-1 shadow-2xs">
      <Tag className="w-2.5 h-2.5 text-slate-400" />
      {label}
    </span>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function getNormalizedSource(source, created_by = '') {
  const src = (source || '').toLowerCase().trim();
  const author = (created_by || '').toLowerCase().trim();

  // 1. If explicit HubSpot CRM / Direct
  if (src.includes('hubspot direct') || src === 'hubspot crm' || src === 'crm' || src === 'hubspot' || src.includes('direct')) {
    return 'HubSpot Direct';
  }

  // 2. If explicit HubSpot Webhook event
  if (src.includes('webhook')) {
    return 'HubSpot Webhook';
  }

  // 3. If public website form
  if (src === 'website form' || src === 'website' || author.includes('public') || author.includes('website')) {
    return 'Website Form';
  }

  // 4. If portal source
  if (src === 'admin dashboard' || src === 'admin' || src.includes('bridge') || src.includes('portal')) {
    return 'Bridge Portal';
  }

  // 5. Default HubSpot Direct
  return 'HubSpot Direct';
}

// eslint-disable-next-line react-refresh/only-export-components
export function getSourceBadge(source, created_by = '') {
  const norm = getNormalizedSource(source, created_by);

  if (norm === 'Bridge Portal') {
    return (
      <span className="px-3 py-1 rounded-full text-[11px] font-extrabold bg-gradient-to-r from-amber-50 to-orange-50 text-amber-900 border border-amber-200/80 inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs">
        <Laptop className="w-3 h-3 text-[#F7941D]" />
        Bridge Portal
      </span>
    );
  }

  if (norm === 'Website Form') {
    return (
      <span className="px-3 py-1 rounded-full text-[11px] font-extrabold bg-gradient-to-r from-sky-50 to-blue-50 text-sky-900 border border-sky-200/80 inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs">
        <Globe className="w-3 h-3 text-sky-600" />
        Website Form
      </span>
    );
  }

  if (norm === 'HubSpot Webhook') {
    return (
      <span className="px-3 py-1 rounded-full text-[11px] font-extrabold bg-gradient-to-r from-emerald-50 to-teal-50 text-emerald-800 border border-emerald-200/90 inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs">
        <Cloud className="w-3 h-3 text-emerald-600" />
        HubSpot Webhook
      </span>
    );
  }

  return (
    <span className="px-3 py-1 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 border border-slate-200/80 inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs">
      <Cloud className="w-3 h-3 text-slate-400" />
      HubSpot Direct
    </span>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function getCreatorBadge(created_by) {
  const author = (created_by || '').trim();
  const lower = author.toLowerCase();

  if (!author || lower.includes('hubspot')) {
    return (
      <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-slate-100/90 text-slate-700 border border-slate-200/90 shadow-2xs hover:bg-slate-200/60 transition-all">
        <div className="w-4 h-4 rounded-full bg-orange-500 text-white flex items-center justify-center font-black text-[9px] shadow-2xs shrink-0">
          H
        </div>
        <span className="font-extrabold text-slate-800">HubSpot CRM</span>
      </span>
    );
  }

  if (lower.includes('public') || lower.includes('website')) {
    return (
      <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold bg-sky-50 text-sky-800 border border-sky-200/90 shadow-2xs">
        <div className="w-4 h-4 rounded-full bg-sky-600 text-white flex items-center justify-center font-black text-[9px] shadow-2xs shrink-0">
          W
        </div>
        <span className="font-extrabold text-sky-900">Public Lead Form</span>
      </span>
    );
  }

  const nameParts = author.split(' ').filter(Boolean);
  const initials = nameParts.map(n => n[0]).join('').substring(0, 2).toUpperCase() || 'U';

  return (
    <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-extrabold bg-gradient-to-r from-purple-50 via-indigo-50/50 to-purple-50 text-purple-900 border border-purple-200/90 shadow-2xs">
      <div className="w-4 h-4 rounded-full bg-gradient-to-tr from-[#F7941D] to-[#EE3124] text-white flex items-center justify-center font-black text-[9px] shadow-2xs shrink-0">
        {initials}
      </div>
      <span className="truncate max-w-[130px] font-extrabold">{author}</span>
    </span>
  );
}

export default function ContactsView({
  contacts = [],
  totalContactsCount,
  dateRange = 'all',
  customStart = '',
  customEnd = '',
  refreshTrigger = 0,
  companies = [],
  deals = [],
  tasks = [],
  pipelines = [],
  loading = false,
  error = null,
  searchQuery = '',
  setSearchQuery,
  onExportCSV,
  selectedContact,
  setSelectedContact,
  onRefreshContacts,
  onRefreshCompanies,
  onRefreshDeals,
  onContactCreated,
  onContactDeleted,
  onCompanyCreated,
  onDealCreated,
  onScheduleFollowUp,
  onCompleteTask,
  onOpenCompany,
  onOpenDeal
}) {
  const { getAuthHeaders, can } = useAuth();
  const canCreateTask = can('create', 'tasks');
  const canEditTask = can('edit', 'tasks');
  const canCreate = can('create', 'contacts');
  const canEdit = can('edit', 'contacts');
  const canDelete = can('delete', 'contacts');
  const {
    visibleColumnIds,
    visibleColumns,
    isSettingsOpen,
    setIsSettingsOpen,
    saveColumns,
    resetColumns,
    isSaving: isSavingColumns
  } = useTableColumns('contacts', CONTACT_TABLE_COLUMNS);

  const sanitizePhoneInput = (val) => {
    if (!val) return '';
    return val.replace(/[^0-9+\-\s()xX]/g, '');
  };

  // Real HubSpot Owners fetched from HubSpot CRM
  const [owners, setOwners] = useState([
    { id: '665213', name: 'Hub Dev', email: 'info@starkedge.com' },
    { id: '163543039', name: 'Dev stark', email: 'provider.starkedge@gmail.com' }
  ]);
  const [archivedOwners, setArchivedOwners] = useState([]);

  // Dynamic Lifecycle Stages, Lead Statuses, and Contact Properties fetched directly from HubSpot
  const [lifecycleStages, setLifecycleStages] = useState(LIFECYCLE_STAGES);
  const [leadStatusOptions, setLeadStatusOptions] = useState(LEAD_STATUS_OPTIONS);
  const [secondContactOwnerOptions, setSecondContactOwnerOptions] = useState([]);
  const [technologyOptions, setTechnologyOptions] = useState([]);
  const [contactLeadSourceOptions, setContactLeadSourceOptions] = useState([]);
  const [serviceInterestedOptions, setServiceInterestedOptions] = useState([]);
  const [countryOptions, setCountryOptions] = useState([]);

  const ownerDropdownOptions = useMemo(
    () => owners.map(o => ({ value: String(o.id), label: o.name, sublabel: o.email || '' })),
    [owners]
  );

  const parseMultiSelect = useCallback((val) => {
    if (Array.isArray(val)) return val.map(String).filter(Boolean);
    if (!val) return [];
    return String(val).split(';').map(s => s.trim()).filter(Boolean);
  }, []);

  const formatMultiSelectLabels = useCallback((val, optionsList = []) => {
    const items = parseMultiSelect(val);
    if (items.length === 0) return '—';
    return items
      .map(item => optionsList.find(o => String(o.value) === item)?.label || item)
      .join(', ');
  }, [parseMultiSelect]);

  const [selectedSourceFilter, setSelectedSourceFilter] = useState('ALL');
  const [selectedLifecycleFilter, setSelectedLifecycleFilter] = useState('ALL');
  const [selectedRecordSources, setSelectedRecordSources] = useState([]);
  const [recordSourceOperator, setRecordSourceOperator] = useState('IN'); // 'IN' (is any of) | 'NOT_IN' (is none of)
  const [isRecordSourcePopoverOpen, setIsRecordSourcePopoverOpen] = useState(false);
  const [recordSourceSearch, setRecordSourceSearch] = useState('');
  const recordSourcePopoverRef = useRef(null);
  const [sortBy, setSortBy] = useState('newest'); // 'newest' | 'oldest' | 'name'
  const [selectedIds, setSelectedIds] = useState([]);
  const [copiedId, setCopiedId] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Close Record Source filter popover on click outside
  useEffect(() => {
    if (!isRecordSourcePopoverOpen) return;
    const handleOutsideClick = (event) => {
      if (recordSourcePopoverRef.current && !recordSourcePopoverRef.current.contains(event.target)) {
        setIsRecordSourcePopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isRecordSourcePopoverOpen]);

  const toggleRecordSourceValue = (val) => {
    setSelectedRecordSources(prev =>
      prev.includes(val) ? prev.filter(item => item !== val) : [...prev, val]
    );
    setCurrentPage(1);
  };

  // Edit & Delete State
  const [editingContact, setEditingContact] = useState(null);
  const [editForm, setEditForm] = useState({ 
    firstname: '', 
    lastname: '', 
    email: '', 
    phone: '', 
    jobtitle: '', 
    hubspot_owner_id: '', 
    old_contact_owner: [],
    technology: [],
    leadsource: '',
    service_interested_in: [],
    lifecyclestage: 'lead', 
    wix_market_place_service: '',
    hs_lead_status: '',
    select_country: ''
  });
  const [deletingContact, setDeletingContact] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  const defaultValidOwnerId = useMemo(() => {
    const preferred = owners.find(o => o.email?.toLowerCase() === 'info@starkedge.com' || o.name?.toLowerCase() === 'hub dev') || owners[0];
    return preferred ? String(preferred.id) : '665213';
  }, [owners]);

  // Initial Create Form - Pure HubSpot Fields + Associations
  const initialContactState = {
    email: '',
    firstname: '',
    lastname: '',
    hubspot_owner_id: defaultValidOwnerId,
    old_contact_owner: [],
    technology: [],
    leadsource: '',
    jobtitle: '',
    phone: '',
    service_interested_in: [],
    lifecyclestage: 'lead',
    wix_market_place_service: '',
    hs_lead_status: '',
    select_country: '',
    companyId: '',
    companyName: '',
    companyDomain: '',
    dealId: '',
    dealName: '',
    dealStage: '4657038050',
    dealAmount: '',
    pipeline: '2741596885'
  };

  // Create Contact State
  const [showCreateContactModal, setShowCreateContactModal] = useState(false);
  const [newContactData, setNewContactData] = useState(initialContactState);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);
  const [createErrorMsg, setCreateErrorMsg] = useState('');
  const [createSuccessMsg, setCreateSuccessMsg] = useState('');
  const recentPageContactsRef = useRef(new Map());

  useEffect(() => {
    let isMounted = true;
    async function fetchDynamicMetadata() {
      try {
        const [ownersRes, propsRes] = await Promise.allSettled([
          fetch('/api/hubspot-owners', { headers: getAuthHeaders() }),
          fetch('/api/hubspot-properties', { headers: getAuthHeaders() })
        ]);

        if (isMounted && ownersRes.status === 'fulfilled' && ownersRes.value.ok) {
          const data = await ownersRes.value.json();
          if (Array.isArray(data.archivedOwners)) {
            setArchivedOwners(data.archivedOwners);
          }
          if (data.owners && data.owners.length > 0) {
            setOwners(data.owners);
            const preferredOwner =
              data.owners.find(o => o.email?.toLowerCase() === 'info@starkedge.com' || o.name?.toLowerCase() === 'hub dev') ||
              data.owners[0];
            if (preferredOwner) {
              setNewContactData(prev => {
                const isCurrentValid =
                  prev.hubspot_owner_id === '__NONE__' ||
                  data.owners.some(o => String(o.id) === String(prev.hubspot_owner_id));
                return isCurrentValid ? prev : { ...prev, hubspot_owner_id: String(preferredOwner.id) };
              });
            }
          }
        }

        if (isMounted && propsRes.status === 'fulfilled' && propsRes.value.ok) {
          const propData = await propsRes.value.json();
          if (Array.isArray(propData.lifecycleStages) && propData.lifecycleStages.length > 0) {
            setLifecycleStages(propData.lifecycleStages);
          }
          if (Array.isArray(propData.leadStatuses) && propData.leadStatuses.length > 0) {
            setLeadStatusOptions(propData.leadStatuses);
          }
          if (Array.isArray(propData.secondContactOwners)) {
            setSecondContactOwnerOptions(propData.secondContactOwners);
          }
          if (Array.isArray(propData.technologies)) {
            setTechnologyOptions(propData.technologies);
          }
          if (Array.isArray(propData.contactLeadSources)) {
            setContactLeadSourceOptions(propData.contactLeadSources);
          }
          if (Array.isArray(propData.servicesInterestedIn)) {
            setServiceInterestedOptions(propData.servicesInterestedIn);
          }
          if (Array.isArray(propData.countries)) {
            setCountryOptions(propData.countries);
          }
        }
      } catch {
        // Fallbacks remain active
      }
    }
    fetchDynamicMetadata();
    return () => { isMounted = false; };
  }, [getAuthHeaders]);

  // Advanced Company Search & Quick Create
  const companySelectRef = useRef(null);
  const [companySearchText, setCompanySearchText] = useState('');
  const [isCompanyDropdownOpen, setIsCompanyDropdownOpen] = useState(false);
  const [isQuickCreateCompanyOpen, setIsQuickCreateCompanyOpen] = useState(false);
  const [quickCompanyData, setQuickCompanyData] = useState({ name: '', domain: '' });
  const [isCreatingCompany, setIsCreatingCompany] = useState(false);
  const [quickCompanyError, setQuickCompanyError] = useState('');

  // Advanced Deal Search & Quick Create
  const dealSelectRef = useRef(null);
  const [dealSearchText, setDealSearchText] = useState('');
  const [isDealDropdownOpen, setIsDealDropdownOpen] = useState(false);
  const [isQuickCreateDealOpen, setIsQuickCreateDealOpen] = useState(false);
  const [quickDealData, setQuickDealData] = useState({ name: '', amount: '', stage: '4657038050', pipeline: '2741596885' });
  const [isCreatingDeal, setIsCreatingDeal] = useState(false);
  const [quickDealError, setQuickDealError] = useState('');

  // Close dropdowns on click outside
  useEffect(() => {
    function handleClickOutside(event) {
      if (companySelectRef.current && !companySelectRef.current.contains(event.target)) {
        setIsCompanyDropdownOpen(false);
      }
      if (dealSelectRef.current && !dealSelectRef.current.contains(event.target)) {
        setIsDealDropdownOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Filtered Companies for typeahead
  const filteredModalCompanies = useMemo(() => {
    if (!companySearchText.trim()) return companies || [];
    const q = companySearchText.toLowerCase().trim();
    return (companies || []).filter(c => 
      (c.name || '').toLowerCase().includes(q) ||
      (c.domain || '').toLowerCase().includes(q) ||
      String(c.id).includes(q)
    );
  }, [companies, companySearchText]);

  // Real-time duplicate company check
  const quickCompanyExistingMatch = useMemo(() => {
    if (!quickCompanyData.name.trim() && !quickCompanyData.domain.trim()) return null;
    const nameNorm = quickCompanyData.name.trim().toLowerCase();
    const domainNorm = quickCompanyData.domain.trim().toLowerCase();
    return (companies || []).find(c => {
      const cName = (c.name || '').toLowerCase();
      const cDomain = (c.domain || '').toLowerCase();
      if (nameNorm && cName === nameNorm) return true;
      if (domainNorm && cDomain === domainNorm && cDomain !== '—') return true;
      return false;
    });
  }, [quickCompanyData.name, quickCompanyData.domain, companies]);

  // Selected Company Object
  const selectedCompanyObj = useMemo(() => {
    if (!newContactData.companyId) return null;
    return (companies || []).find(c => String(c.id) === String(newContactData.companyId)) || {
      id: newContactData.companyId,
      name: newContactData.companyName || 'Associated Company',
      domain: newContactData.companyDomain || ''
    };
  }, [newContactData.companyId, newContactData.companyName, newContactData.companyDomain, companies]);

  // Filtered Deals for typeahead
  const filteredModalDeals = useMemo(() => {
    if (!dealSearchText.trim()) return deals || [];
    const q = dealSearchText.toLowerCase().trim();
    return (deals || []).filter(d => 
      (d.dealname || d.name || '').toLowerCase().includes(q) ||
      (d.dealstage || '').toLowerCase().includes(q) ||
      String(d.id).includes(q) ||
      String(d.amount || '').includes(q)
    );
  }, [deals, dealSearchText]);

  // Real-time duplicate deal check
  const quickDealExistingMatch = useMemo(() => {
    if (!quickDealData.name.trim()) return null;
    const nameNorm = quickDealData.name.trim().toLowerCase();
    return (deals || []).find(d => {
      const dName = (d.dealname || d.name || '').toLowerCase();
      return nameNorm && dName === nameNorm;
    });
  }, [quickDealData.name, deals]);

  // Selected Deal Object
  const selectedDealObj = useMemo(() => {
    if (!newContactData.dealId) return null;
    return (deals || []).find(d => String(d.id) === String(newContactData.dealId)) || {
      id: newContactData.dealId,
      dealname: newContactData.dealName || 'Associated Deal',
      dealstage: newContactData.dealStage || 'appointmentscheduled',
      amount: newContactData.dealAmount || '0'
    };
  }, [newContactData.dealId, newContactData.dealName, newContactData.dealStage, newContactData.dealAmount, deals]);

  // Real-time duplicate contact check by email in Create Modal
  const newContactEmailExistingMatch = useMemo(() => {
    const trimmed = (newContactData.email || '').trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@') || trimmed.length < 5) return null;
    return (contacts || []).find(c => c.email && c.email.trim().toLowerCase() === trimmed) || null;
  }, [newContactData.email, contacts]);

  // Real-time duplicate contact check by email in Edit Modal
  const editContactEmailConflictMatch = useMemo(() => {
    if (!editingContact) return null;
    const trimmed = (editForm.email || '').trim().toLowerCase();
    if (!trimmed || !trimmed.includes('@') || trimmed.length < 5) return null;
    return (contacts || []).find(c => String(c.id) !== String(editingContact.id) && c.email && c.email.trim().toLowerCase() === trimmed) || null;
  }, [editingContact, editForm.email, contacts]);

  const openQuickCreateCompany = (prefillName = '') => {
    setQuickCompanyData({
      name: prefillName || companySearchText || '',
      domain: ''
    });
    setQuickCompanyError('');
    setIsQuickCreateCompanyOpen(true);
    setIsCompanyDropdownOpen(false);
  };

  const openQuickCreateDeal = (prefillName = '') => {
    const defaultDealName = prefillName || (newContactData.firstname ? `${newContactData.firstname}'s Deal` : 'New Sales Deal');
    setQuickDealData({
      name: defaultDealName,
      amount: '5000',
      stage: '4657038050',
      pipeline: '2741596885'
    });
    setQuickDealError('');
    setIsQuickCreateDealOpen(true);
    setIsDealDropdownOpen(false);
  };

  // Quick Create Company Handler
  const handleQuickCreateCompany = async () => {
    if (!quickCompanyData.name.trim()) {
      setQuickCompanyError('Company name is required.');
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
          domain: quickCompanyData.domain.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to create company');
      }
      const createdId = data.id || data.company?.id;
      setNewContactData(prev => ({
        ...prev,
        companyId: String(createdId),
        companyName: quickCompanyData.name.trim(),
        companyDomain: quickCompanyData.domain.trim()
      }));
      setIsQuickCreateCompanyOpen(false);
      setCompanySearchText('');
      if (data.formattedCompany && onCompanyCreated) {
        onCompanyCreated(data.formattedCompany);
      } else if (onRefreshCompanies) {
        onRefreshCompanies();
      }
    } catch (err) {
      setQuickCompanyError(err.message || 'Failed to create company');
    } finally {
      setIsCreatingCompany(false);
    }
  };

  // Quick Create Deal Handler
  const handleQuickCreateDeal = async () => {
    if (!quickDealData.name.trim()) {
      setQuickDealError('Deal name is required.');
      return;
    }
    setIsCreatingDeal(true);
    setQuickDealError('');
    try {
      const res = await fetch('/api/deals', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          dealname: quickDealData.name.trim(),
          amount: quickDealData.amount.trim() || '0',
          dealstage: quickDealData.stage,
          pipeline: quickDealData.pipeline || 'default'
        })
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to create deal');
      }
      const createdId = data.id || data.deal?.id;
      setNewContactData(prev => ({
        ...prev,
        dealId: String(createdId),
        dealName: quickDealData.name.trim(),
        dealStage: quickDealData.stage,
        dealAmount: quickDealData.amount.trim() || '0'
      }));
      setIsQuickCreateDealOpen(false);
      setDealSearchText('');
      if (data.formattedDeal && onDealCreated) {
        onDealCreated(data.formattedDeal);
      } else if (onRefreshDeals) {
        onRefreshDeals();
      }
    } catch (err) {
      setQuickDealError(err.message || 'Failed to create deal');
    } finally {
      setIsCreatingDeal(false);
    }
  };

  // Main Submit Create Contact
  const handleCreateContactSubmit = async (e, addAnother = false) => {
    if (e) e.preventDefault();
    if (!newContactData.email.trim()) {
      setCreateErrorMsg('Email Address is required.');
      return;
    }
    if (newContactEmailExistingMatch) {
      setCreateErrorMsg(`A contact with email "${newContactData.email.trim()}" already exists in HubSpot CRM (${newContactEmailExistingMatch.name || 'Contact'}, ID #${newContactEmailExistingMatch.id}). Duplicate creation is blocked. Please edit the existing contact or enter a different email.`);
      return;
    }
    if (!newContactData.firstname.trim()) {
      setCreateErrorMsg('First name is required.');
      return;
    }

    if (newContactData.phone.trim()) {
      const digitsCount = (newContactData.phone.match(/\d/g) || []).length;
      if (digitsCount < 7 || digitsCount > 15) {
        setCreateErrorMsg('Please enter a valid phone number containing 7 to 15 digits (e.g. +1 555 000 0000).');
        return;
      }
    }

    setIsSubmittingCreate(true);
    setCreateErrorMsg('');
    setCreateSuccessMsg('');

    try {
      const fullName = `${newContactData.firstname.trim()} ${newContactData.lastname.trim()}`.trim();
      const payload = {
        email: newContactData.email.trim(),
        firstname: newContactData.firstname.trim(),
        lastname: newContactData.lastname.trim(),
        name: fullName,
        phone: newContactData.phone.trim(),
        jobtitle: newContactData.jobtitle.trim(),
        hubspot_owner_id: newContactData.hubspot_owner_id,
        old_contact_owner: newContactData.old_contact_owner,
        technology: newContactData.technology,
        leadsource: newContactData.leadsource,
        service_interested_in: newContactData.service_interested_in,
        lifecyclestage: newContactData.lifecyclestage,
        wix_market_place_service: newContactData.wix_market_place_service.trim(),
        hs_lead_status: newContactData.hs_lead_status,
        select_country: newContactData.select_country,
        leadSource: 'Admin Dashboard',
        ...(newContactData.companyId ? { companyId: newContactData.companyId } : {}),
        ...(newContactData.companyName ? { companyName: newContactData.companyName.trim() } : {}),
        ...(newContactData.companyDomain ? { companyDomain: newContactData.companyDomain.trim() } : {}),
        ...(newContactData.dealId ? { dealId: newContactData.dealId } : {}),
        ...(newContactData.dealName ? {
          dealName: newContactData.dealName.trim(),
          dealStage: newContactData.dealStage,
          dealAmount: newContactData.dealAmount,
          pipeline: newContactData.pipeline
        } : {})
      };

      const res = await fetch('/api/contacts', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify(payload)
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || `Failed to create contact (HTTP ${res.status})`);
      }

      // Instant optimistic UI insertion on page 1 so contact appears immediately
      if (data.formattedContact) {
        recentPageContactsRef.current.set(String(data.formattedContact.id), {
          item: data.formattedContact,
          expiresAt: getRecentContactExpiry()
        });
        setServerContacts(prev => [
          data.formattedContact,
          ...prev.filter(c => String(c.id) !== String(data.formattedContact.id))
        ]);
        setServerFilteredTotal(prev => prev + 1);
        setServerCrmTotal(prev => (typeof prev === 'number' ? prev + 1 : prev));
        if (onContactCreated) onContactCreated(data.formattedContact);
      } else if (onRefreshContacts) {
        onRefreshContacts();
      }

      if (addAnother) {
        setCreateSuccessMsg('Contact created successfully! Form reset for next contact.');
        setNewContactData(initialContactState);
        setIsQuickCreateCompanyOpen(false);
        setIsQuickCreateDealOpen(false);
        if (!data.formattedContact && onRefreshContacts) onRefreshContacts();
        if (onRefreshCompanies && (newContactData.companyId || newContactData.companyName)) onRefreshCompanies();
        if (onRefreshDeals && (newContactData.dealId || newContactData.dealName)) onRefreshDeals();
        setTimeout(() => setCreateSuccessMsg(''), 2000);
      } else {
        setCreateSuccessMsg('Contact created successfully in HubSpot CRM!');
        setTimeout(() => {
          setCreateSuccessMsg('');
          setCreateErrorMsg('');
          setShowCreateContactModal(false);
          setNewContactData(initialContactState);
          setIsQuickCreateCompanyOpen(false);
          setIsQuickCreateDealOpen(false);
          if (!data.formattedContact && onRefreshContacts) onRefreshContacts();
          if (onRefreshCompanies && (newContactData.companyId || newContactData.companyName)) onRefreshCompanies();
          if (onRefreshDeals && (newContactData.dealId || newContactData.dealName)) onRefreshDeals();
        }, 400);
      }
    } catch (err) {
      setCreateErrorMsg(err.message || 'Something went wrong creating the contact.');
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  // Edit Handlers
  const handleStartEdit = (c) => {
    setEditingContact(c);
    setEditForm({
      firstname: c.firstname || (c.name ? c.name.split(' ')[0] : ''),
      lastname: c.lastname || (c.name ? c.name.split(' ').slice(1).join(' ') : ''),
      email: c.email || '',
      phone: c.phone || '',
      jobtitle: c.jobtitle || '',
      hubspot_owner_id: c.hubspot_owner_id || '__NONE__',
      old_contact_owner: parseMultiSelect(c.old_contact_owner),
      technology: parseMultiSelect(c.technology),
      leadsource: c.leadsource || '',
      service_interested_in: parseMultiSelect(c.service_interested_in),
      lifecyclestage: c.lifecyclestage || 'lead',
      wix_market_place_service: c.wix_market_place_service || '',
      hs_lead_status: c.hs_lead_status || '',
      select_country: c.select_country || ''
    });
    setActionError('');
    setActionSuccess('');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editingContact || !editForm.email.trim() || !editForm.firstname.trim()) return;

    if (editContactEmailConflictMatch) {
      setActionError(`Email "${editForm.email.trim()}" is already assigned to another contact (${editContactEmailConflictMatch.name || 'Contact'}, ID #${editContactEmailConflictMatch.id}). Duplicate emails are not permitted.`);
      return;
    }

    if (editForm.phone.trim()) {
      const digitsCount = (editForm.phone.match(/\d/g) || []).length;
      if (digitsCount < 7 || digitsCount > 15) {
        setActionError('Please enter a valid phone number containing 7 to 15 digits (e.g. +1 555 000 0000).');
        return;
      }
    }

    setIsSubmitting(true);
    setActionError('');
    setActionSuccess('');

    try {
      const res = await fetch('/api/contacts', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          id: editingContact.id,
          firstname: editForm.firstname.trim(),
          lastname: editForm.lastname.trim(),
          name: `${editForm.firstname.trim()} ${editForm.lastname.trim()}`.trim(),
          email: editForm.email.trim(),
          phone: editForm.phone.trim(),
          jobtitle: editForm.jobtitle.trim(),
          hubspot_owner_id: editForm.hubspot_owner_id,
          old_contact_owner: editForm.old_contact_owner,
          technology: editForm.technology,
          leadsource: editForm.leadsource,
          service_interested_in: editForm.service_interested_in,
          lifecyclestage: editForm.lifecyclestage,
          wix_market_place_service: editForm.wix_market_place_service.trim(),
          hs_lead_status: editForm.hs_lead_status,
          select_country: editForm.select_country
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to update contact in HubSpot');
      }

      setActionSuccess('Contact updated successfully in HubSpot!');
      setTimeout(() => {
        setEditingContact(null);
        setActionSuccess('');
        if (onRefreshContacts) onRefreshContacts();
      }, 1200);
    } catch (err) {
      setActionError(err.message || 'Error updating contact.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Delete Handler
  const handleConfirmDelete = async () => {
    if (!deletingContact) return;

    setIsSubmitting(true);
    setActionError('');
    setActionSuccess('');

    try {
      const res = await fetch(`/api/contacts?id=${deletingContact.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to delete contact from HubSpot');
      }

      recentPageContactsRef.current.delete(String(deletingContact.id));
      setServerContacts(prev => prev.filter(c => String(c.id) !== String(deletingContact.id)));
      setServerFilteredTotal(prev => (prev > 0 ? prev - 1 : 0));
      setServerCrmTotal(prev => (typeof prev === 'number' && prev > 0 ? prev - 1 : prev));
      if (onContactDeleted) onContactDeleted(deletingContact.id);
      setActionSuccess('Contact deleted successfully!');
      setTimeout(() => {
        setDeletingContact(null);
        setActionSuccess('');
        if (onRefreshContacts) onRefreshContacts();
      }, 400);
    } catch (err) {
      setActionError(err.message || 'Error deleting contact.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyEmail = (email, id) => {
    navigator.clipboard.writeText(email);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  // Server-side pagination & live HubSpot Search state (supports browsing & searching all CRM contacts)
  const [serverContacts, setServerContacts] = useState(() => contacts.slice(0, pageSize));
  const [serverFilteredTotal, setServerFilteredTotal] = useState(
    totalContactsCount !== null && totalContactsCount !== undefined ? totalContactsCount : contacts.length
  );
  const [serverCrmTotal, setServerCrmTotal] = useState(
    totalContactsCount !== null && totalContactsCount !== undefined ? totalContactsCount : contacts.length
  );
  const [serverTotalPages, setServerTotalPages] = useState(() =>
    Math.max(1, Math.ceil(((totalContactsCount ?? contacts.length) || 1) / pageSize))
  );
  const [pageLoading, setPageLoading] = useState(false);
  const [pageError, setPageError] = useState(null);
  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery);

  // Debounce search query (350ms) so live HubSpot Search doesn't fire on every keystroke
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Reset to page 1 when global timeframe filter changes
  useEffect(() => {
    const timer = setTimeout(() => setCurrentPage(1), 0);
    return () => clearTimeout(timer);
  }, [dateRange, customStart, customEnd]);

  // Compute server-side date bounds from global dateRange
  const { startDateParam, endDateParam } = useMemo(() => {
    if (!dateRange || dateRange === 'all') return { startDateParam: '', endDateParam: '' };
    const now = new Date();
    if (dateRange === 'today') {
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      return { startDateParam: todayStart.toISOString(), endDateParam: '' };
    }
    if (dateRange === '7days') {
      const d = new Date();
      d.setDate(now.getDate() - 7);
      return { startDateParam: d.toISOString(), endDateParam: '' };
    }
    if (dateRange === '30days') {
      const d = new Date();
      d.setDate(now.getDate() - 30);
      return { startDateParam: d.toISOString(), endDateParam: '' };
    }
    if (dateRange === 'custom') {
      return { startDateParam: customStart || '', endDateParam: customEnd || '' };
    }
    return { startDateParam: '', endDateParam: '' };
  }, [dateRange, customStart, customEnd]);

  const prevRefreshTriggerRef = useRef(refreshTrigger);

  // Fetch active page directly from HubSpot via /api/contacts server-side pagination
  useEffect(() => {
    const controller = new AbortController();
    let isMounted = true;
    const isManualRefresh = prevRefreshTriggerRef.current !== refreshTrigger;
    prevRefreshTriggerRef.current = refreshTrigger;

    async function fetchContactsPage() {
      setPageLoading(true);
      setPageError(null);
      try {
        const params = new URLSearchParams({
          page: String(currentPage),
          limit: String(pageSize),
          sort: sortBy,
          stage: selectedLifecycleFilter,
          source: selectedSourceFilter
        });
        if (isManualRefresh) params.set('refresh', 'true');
        if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim());
        if (selectedRecordSources.length > 0) {
          params.set('recordSource', selectedRecordSources.join(','));
          params.set('recordSourceOp', recordSourceOperator);
        }
        if (startDateParam) params.set('startDate', startDateParam);
        if (endDateParam) params.set('endDate', endDateParam);

        const res = await fetch(`/api/contacts?${params.toString()}`, {
          headers: getAuthHeaders(),
          signal: controller.signal
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || `Failed to load contacts (HTTP ${res.status})`);
        }

        const data = await res.json();
        if (!isMounted) return;

        let mergedContacts = data.contacts || [];
        let extraInserted = 0;

        // Preserve newly created contacts on page 1 newest/unfiltered if HubSpot Search hasn't indexed them yet
        if (
          currentPage === 1 &&
          sortBy === 'newest' &&
          !debouncedSearch.trim() &&
          selectedLifecycleFilter === 'ALL' &&
          (selectedSourceFilter === 'ALL' || selectedSourceFilter === 'Bridge Portal') &&
          selectedRecordSources.length === 0
        ) {
          const nowMs = Date.now();
          const fetchedIds = new Set(mergedContacts.map(c => String(c.id)));
          const extras = [];
          for (const [cid, entry] of recentPageContactsRef.current.entries()) {
            if (fetchedIds.has(cid) || nowMs >= entry.expiresAt) {
              recentPageContactsRef.current.delete(cid);
            } else {
              extras.push(entry.item);
            }
          }
          if (extras.length > 0) {
            extraInserted = extras.length;
            mergedContacts = [...extras, ...mergedContacts].slice(0, pageSize);
          }
        }

        setServerContacts(mergedContacts);
        setServerFilteredTotal((data.filteredTotal !== undefined ? data.filteredTotal : mergedContacts.length) + extraInserted);
        if (data.total !== undefined) setServerCrmTotal(data.total + extraInserted);
        setServerTotalPages(data.totalPages || Math.max(1, Math.ceil((data.filteredTotal || 0) / pageSize)));
        setSelectedIds([]);
      } catch (err) {
        if (err.name === 'AbortError' || !isMounted) return;
        setPageError(err.message || 'Failed to load contacts page.');
      } finally {
        if (isMounted) setPageLoading(false);
      }
    }

    fetchContactsPage();
    return () => {
      isMounted = false;
      controller.abort();
    };
  }, [
    currentPage,
    pageSize,
    debouncedSearch,
    selectedLifecycleFilter,
    selectedSourceFilter,
    selectedRecordSources,
    recordSourceOperator,
    sortBy,
    startDateParam,
    endDateParam,
    refreshTrigger,
    getAuthHeaders
  ]);

  const filteredContacts = serverContacts;
  const paginatedContacts = serverContacts;
  const totalPages = serverTotalPages;
  const activeFilteredTotal = serverFilteredTotal;
  const activeCrmTotal = totalContactsCount ?? serverCrmTotal;
  const isFilteredView = Boolean(
    debouncedSearch.trim() ||
    selectedLifecycleFilter !== 'ALL' ||
    selectedSourceFilter !== 'ALL' ||
    selectedRecordSources.length > 0 ||
    startDateParam ||
    endDateParam
  );
  const displayError = pageError || error;
  const isInitialEmptyLoading = (loading || pageLoading) && paginatedContacts.length === 0;

  const handleSelectAll = () => {
    if (selectedIds.length === paginatedContacts.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(paginatedContacts.map(c => c.id));
    }
  };

  const handleToggleSelect = (id) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const getOwnerName = useCallback((ownerId) => {
    if (!ownerId || ownerId === '__NONE__') return 'No owner';
    const key = String(ownerId).trim();
    const allKnown = [...owners, ...archivedOwners];
    const found = allKnown.find(o => String(o.id) === key || (o.userId && String(o.userId) === key));
    return found ? found.name : `Owner #${ownerId}`;
  }, [owners, archivedOwners]);

  /**
   * Renders the shared HubSpot Contact properties block for both Create and Edit modals.
   */
  const renderHubSpotContactFields = (formState, setFormState) => (
    <div className="space-y-4">
      {/* Contact Owner */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-slate-800 flex items-center justify-between">
          <span>Contact owner</span>
          <span className="text-[10px] text-slate-400 font-normal">HubSpot CRM</span>
        </label>
        <SearchableDropdown
          options={ownerDropdownOptions}
          value={formState.hubspot_owner_id}
          onChange={(val) => setFormState(prev => ({ ...prev, hubspot_owner_id: val }))}
          emptyOption={{ value: '__NONE__', label: 'No owner' }}
          placeholder="Select contact owner"
        />
      </div>

      {/* Second Contact Owner (Multi-select) */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-slate-800 block">
          Second contact owner
        </label>
        <SearchableDropdown
          multiple
          options={secondContactOwnerOptions}
          value={formState.old_contact_owner}
          onChange={(val) => setFormState(prev => ({ ...prev, old_contact_owner: val }))}
          placeholder="Select second contact owner(s)"
        />
      </div>

      {/* Technology (Multi-select) */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-slate-800 block">
          Technology
        </label>
        <SearchableDropdown
          multiple
          options={technologyOptions}
          value={formState.technology}
          onChange={(val) => setFormState(prev => ({ ...prev, technology: val }))}
          placeholder="Select technology stack"
        />
      </div>

      {/* Leadsource & Phone Number */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-800 block">
            Leadsource
          </label>
          <SearchableDropdown
            options={contactLeadSourceOptions}
            value={formState.leadsource}
            onChange={(val) => setFormState(prev => ({ ...prev, leadsource: val }))}
            emptyOption={{ value: '', label: '-- None --' }}
            placeholder="Select leadsource"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-800 block">
            Phone number
          </label>
          <input
            type="tel"
            placeholder="e.g. +1 (555) 000-0000"
            value={formState.phone}
            onChange={(e) => setFormState(prev => ({ ...prev, phone: sanitizePhoneInput(e.target.value) }))}
            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
          />
        </div>
      </div>

      {/* Service Interested In (Multi-select) */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-slate-800 block">
          Service Interested In
        </label>
        <SearchableDropdown
          multiple
          options={serviceInterestedOptions}
          value={formState.service_interested_in}
          onChange={(val) => setFormState(prev => ({ ...prev, service_interested_in: val }))}
          placeholder="Select services interested in"
        />
      </div>

      {/* Lifecycle Stage & Lead Status */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-800 block">
            Lifecycle stage
          </label>
          <SearchableDropdown
            options={lifecycleStages}
            value={formState.lifecyclestage}
            onChange={(val) => setFormState(prev => ({ ...prev, lifecyclestage: val }))}
            emptyOption={{ value: '', label: 'Select a stage' }}
            placeholder="Select a stage"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-800 block">
            Lead status
          </label>
          <SearchableDropdown
            options={leadStatusOptions}
            value={formState.hs_lead_status}
            onChange={(val) => setFormState(prev => ({ ...prev, hs_lead_status: val }))}
            emptyOption={{ value: '', label: '-- Select Lead Status --' }}
            placeholder="Select lead status"
          />
        </div>
      </div>

      {/* Wix Market Place Service & Select Country */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-800 block">
            Wix Market Place Service
          </label>
          <input
            type="text"
            placeholder="Enter service details"
            value={formState.wix_market_place_service}
            onChange={(e) => setFormState(prev => ({ ...prev, wix_market_place_service: e.target.value }))}
            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-slate-800 block">
            Select Country
          </label>
          <SearchableDropdown
            options={countryOptions}
            value={formState.select_country}
            onChange={(val) => setFormState(prev => ({ ...prev, select_country: val }))}
            emptyOption={{ value: '', label: '-- Select Country --' }}
            placeholder="Select country"
          />
        </div>
      </div>

      {/* Job Title */}
      <div className="space-y-1.5">
        <label className="text-xs font-bold text-slate-800 block">
          Job title
        </label>
        <input
          type="text"
          placeholder="e.g. Project Lead"
          value={formState.jobtitle}
          onChange={(e) => setFormState(prev => ({ ...prev, jobtitle: e.target.value }))}
          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
        />
      </div>
    </div>
  );

  const detailAssociatedCompany = useMemo(() => {
    if (!selectedContact) return null;
    if (selectedContact.associatedCompanyIds && selectedContact.associatedCompanyIds.length > 0) {
      const match = companies.find(c => selectedContact.associatedCompanyIds.includes(String(c.id)));
      if (match) return match;
    }
    return null;
  }, [selectedContact, companies]);

  const detailAssociatedDeals = useMemo(() => {
    if (!selectedContact) return [];
    const assocIds = selectedContact.associatedDealIds || selectedContact.associated_deal_ids || [];
    if (assocIds.length > 0) {
      return deals.filter(d => assocIds.includes(String(d.id)));
    }
    return [];
  }, [selectedContact, deals]);

  // Live Contact Activities & Associations state
  const [contactActivities, setContactActivities] = useState([]);
  const [contactDetailMeta, setContactDetailMeta] = useState(null);
  const [loadingContactActivities, setLoadingContactActivities] = useState(false);
  const [contactActivitiesError, setContactActivitiesError] = useState('');

  const fetchActivitiesForContact = useCallback(async (contactId) => {
    if (!contactId) return;
    setLoadingContactActivities(true);
    setContactActivitiesError('');
    try {
      const res = await fetch(`/api/contacts?action=activities&contactId=${contactId}`, {
        headers: getAuthHeaders()
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load contact activities.');
      setContactActivities(data.activities || []);
      setContactDetailMeta({
        ownerName: data.ownerName || '',
        lastContacted: data.lastContacted || null,
        associatedCompanies: data.associatedCompanies || [],
        associatedDeals: data.associatedDeals || []
      });
    } catch (err) {
      console.error('Failed to load contact activities:', err);
      setContactActivitiesError(err.message || 'Failed to load contact activities.');
    } finally {
      setLoadingContactActivities(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    if (selectedContact && selectedContact.id) {
      const contactId = selectedContact.id;
      const timer = setTimeout(() => {
        fetchActivitiesForContact(contactId);
      }, 0);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      setContactActivities([]);
      setContactDetailMeta(null);
      setContactActivitiesError('');
    }, 0);
    return () => clearTimeout(timer);
  }, [selectedContact, fetchActivitiesForContact]);

  const mergedContactCompanies = useMemo(() => {
    const map = new Map();
    for (const comp of contactDetailMeta?.associatedCompanies || []) {
      map.set(String(comp.id), comp);
    }
    if (detailAssociatedCompany && !map.has(String(detailAssociatedCompany.id))) {
      map.set(String(detailAssociatedCompany.id), {
        id: String(detailAssociatedCompany.id),
        name: detailAssociatedCompany.name,
        domain: detailAssociatedCompany.domain || '',
        industry: detailAssociatedCompany.industry || '',
        type: detailAssociatedCompany.type || ''
      });
    }
    return Array.from(map.values());
  }, [contactDetailMeta, detailAssociatedCompany]);

  const mergedContactDeals = useMemo(() => {
    const map = new Map();
    for (const d of contactDetailMeta?.associatedDeals || []) {
      map.set(String(d.id), d);
    }
    for (const d of detailAssociatedDeals) {
      const key = String(d.id);
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          name: d.dealname || d.name,
          amount: Number(d.amount || 0),
          stage: d.dealstage || d.stage || ''
        });
      }
    }
    return Array.from(map.values());
  }, [contactDetailMeta, detailAssociatedDeals]);

  const selectedContactProperties = useMemo(() => {
    if (!selectedContact) return [];
    const resolvedOwner = contactDetailMeta?.ownerName || getOwnerName(selectedContact.hubspot_owner_id);
    const props = [
      {
        label: 'Email',
        searchText: selectedContact.email || '',
        value: selectedContact.email ? (
          <a href={`mailto:${selectedContact.email}`} className="text-[#EE3124] hover:underline break-all">
            {selectedContact.email}
          </a>
        ) : '--'
      },
      {
        label: 'Phone',
        searchText: selectedContact.phone || '',
        value: selectedContact.phone && !/[a-wy-z]/i.test(selectedContact.phone) ? (
          <a href={`tel:${selectedContact.phone}`} className="text-slate-800 hover:underline">
            {selectedContact.phone}
          </a>
        ) : '--'
      },
      {
        label: 'Contact owner',
        searchText: resolvedOwner,
        value: <span className="font-bold text-slate-900">{resolvedOwner}</span>
      },
      {
        label: 'Job title',
        searchText: selectedContact.jobtitle || selectedContact.jobTitle || '',
        value: selectedContact.jobtitle || selectedContact.jobTitle || '--'
      },
      {
        label: 'Lifecycle stage',
        searchText: selectedContact.lifecyclestage || selectedContact.lifecycleStage || '',
        value: getLifecycleBadge(selectedContact.lifecyclestage || selectedContact.lifecycleStage)
      },
      {
        label: 'Lead status',
        searchText: selectedContact.hs_lead_status || selectedContact.leadStatus || '',
        value: (selectedContact.hs_lead_status || selectedContact.leadStatus)
          ? getLeadStatusBadge(selectedContact.hs_lead_status || selectedContact.leadStatus)
          : '--'
      },
      {
        label: 'Last contacted',
        value: contactDetailMeta?.lastContacted ? formatDateTime(contactDetailMeta.lastContacted) : '--'
      },
      {
        label: 'Record source',
        value: getRecordSourceBadge(
          selectedContact.record_source,
          selectedContact.record_source_label,
          selectedContact.record_source_detail
        )
      },
      {
        label: 'Ingestion channel',
        value: getSourceBadge(selectedContact.lead_source, selectedContact.created_by)
      },
      {
        label: 'Created by',
        value: getCreatorBadge(selectedContact.created_by)
      }
    ];

    if (selectedContact.old_contact_owner) {
      props.push({
        label: 'Second contact owner',
        value: formatMultiSelectLabels(selectedContact.old_contact_owner, secondContactOwnerOptions)
      });
    }
    if (selectedContact.technology) {
      props.push({
        label: 'Technology',
        value: formatMultiSelectLabels(selectedContact.technology, technologyOptions)
      });
    }
    if (selectedContact.leadsource) {
      props.push({ label: 'Leadsource', value: selectedContact.leadsource });
    }
    if (selectedContact.service_interested_in) {
      props.push({
        label: 'Service interested in',
        value: formatMultiSelectLabels(selectedContact.service_interested_in, serviceInterestedOptions)
      });
    }
    if (selectedContact.wix_market_place_service) {
      props.push({ label: 'Wix market place service', value: selectedContact.wix_market_place_service });
    }
    if (selectedContact.select_country) {
      props.push({ label: 'Country', value: selectedContact.select_country });
    }
    if (selectedContact.hs_marketable_status) {
      props.push({
        label: 'Marketing status',
        value: String(selectedContact.hs_marketable_status) === 'true' ? 'Marketing contact' : 'Non-marketing contact'
      });
    }
    if (selectedContact.createdate) {
      props.push({ label: 'Created date', value: formatDateTime(selectedContact.createdate) });
    }
    if (selectedContact.subject || selectedContact.message) {
      props.push({
        label: 'Website form inquiry',
        searchText: `${selectedContact.subject || ''} ${selectedContact.message || ''}`,
        value: (
          <div className="space-y-1">
            {selectedContact.subject && <div className="font-bold">{selectedContact.subject}</div>}
            {selectedContact.message && <div className="whitespace-pre-wrap text-slate-600">{selectedContact.message}</div>}
          </div>
        )
      });
    }

    return props;
  }, [selectedContact, contactDetailMeta, secondContactOwnerOptions, technologyOptions, serviceInterestedOptions, formatMultiSelectLabels, getOwnerName]);

  const handleAddContactNote = useCallback(async (noteText) => {
    if (!selectedContact?.id) return;
    const res = await fetch('/api/contacts', {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({
        action: 'add-note',
        contactId: selectedContact.id,
        recordName: selectedContact.name || selectedContact.email || '',
        noteText
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Failed to save note to HubSpot.');
    }
    await fetchActivitiesForContact(selectedContact.id);
  }, [selectedContact, getAuthHeaders, fetchActivitiesForContact]);

  const handleCompleteContactTask = useCallback(async (taskObj) => {
    if (!onCompleteTask || !taskObj?.id) return;
    const rawId = String(taskObj.id).replace(/^task_/, '');
    setContactActivities(prev => prev.map(a => (
      a.type === 'task' && String(a.id).replace(/^task_/, '') === rawId
        ? { ...a, status: 'COMPLETED' }
        : a
    )));
    await onCompleteTask({ ...taskObj, id: rawId });
  }, [onCompleteTask]);

  const selectedContactTasks = useMemo(() => {
    if (!selectedContact) return [];
    const contactIdStr = String(selectedContact.id);
    const map = new Map();
    for (const t of tasks || []) {
      if ((t.associatedContacts || []).some(c => String(c.id) === contactIdStr)) {
        map.set(String(t.id), {
          id: String(t.id),
          subject: t.subject,
          status: t.status,
          dueDate: t.dueDate
        });
      }
    }
    for (const a of contactActivities || []) {
      if (a.type === 'task') {
        const rawId = String(a.id).replace(/^task_/, '');
        if (!map.has(rawId)) {
          map.set(rawId, {
            id: rawId,
            subject: a.title,
            status: a.status,
            dueDate: a.dueDate || a.timestamp
          });
        }
      }
    }
    return Array.from(map.values());
  }, [selectedContact, tasks, contactActivities]);

  return (
    <div className="space-y-3.5 animate-fade-in font-sans flex flex-col h-full min-h-0">
      {selectedContact ? (
        <div className="flex-1 min-h-0 overflow-y-auto pb-6 pr-0.5">
          <RecordPageLayout
            key={selectedContact.id}
            initialTab="overview"
            backLabel="Contacts"
            onBack={() => setSelectedContact(null)}
            title={selectedContact.name || 'Unnamed Contact'}
            subtitle={`Contact ID #${selectedContact.id}`}
            icon={(
              <span className="font-black text-base">
                {(selectedContact.name || 'C')[0].toUpperCase()}
              </span>
            )}
            badges={(
              <>
                {getLifecycleBadge(selectedContact.lifecyclestage || selectedContact.lifecycleStage)}
                {(selectedContact.hs_lead_status || selectedContact.leadStatus) &&
                  getLeadStatusBadge(selectedContact.hs_lead_status || selectedContact.leadStatus)}
              </>
            )}
            highlights={[
              {
                label: 'Email',
                value: selectedContact.email || '--'
              },
              {
                label: 'Phone',
                value: selectedContact.phone && !/[a-wy-z]/i.test(selectedContact.phone)
                  ? selectedContact.phone
                  : '--'
              },
              {
                label: 'Lifecycle',
                value: getLifecycleBadge(selectedContact.lifecyclestage || selectedContact.lifecycleStage)
              }
            ]}
            aboutTitle="About this contact"
            properties={selectedContactProperties}
            canQuickNote={canEdit}
            headerActions={(
              <a
                href={`https://app.hubspot.com/contacts/245317936/record/0-1/${selectedContact.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-[#EE3124] bg-orange-50 hover:bg-orange-100 border border-orange-200/80 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open in HubSpot</span>
              </a>
            )}
            onScheduleTask={canCreateTask && onScheduleFollowUp ? () => {
              const comp = mergedContactCompanies?.[0] || detailAssociatedCompany || null;
              const firstDeal = mergedContactDeals?.[0] || null;
              onScheduleFollowUp({ contact: selectedContact, company: comp, deal: firstDeal });
            } : undefined}
            onEdit={canEdit ? () => handleStartEdit(selectedContact) : undefined}
            onDelete={canDelete ? () => setDeletingContact(selectedContact) : undefined}
            onRefresh={() => fetchActivitiesForContact(selectedContact.id)}
            refreshing={loadingContactActivities}
            overviewComponent={({ onSwitchToActivities, onFocusNote }) => {
              const dealsPipelineVal = mergedContactDeals.reduce((sum, d) => sum + Number(d.amount || 0), 0);
              return (
                <RecordOverviewPanel
                  metrics={[
                    {
                      label: 'Linked Deals',
                      value: mergedContactDeals.length,
                      sub: dealsPipelineVal > 0 ? `$${dealsPipelineVal.toLocaleString()} total value` : 'No deal value yet'
                    },
                    {
                      label: 'Open Tasks',
                      value: selectedContactTasks.filter(t => String(t.status || '').toUpperCase() !== 'COMPLETED').length,
                      sub: `${selectedContactTasks.length} total tasks`
                    },
                    {
                      label: 'Activities',
                      value: loadingContactActivities ? '...' : contactActivities.length,
                      sub: 'Emails, calls & notes'
                    },
                    {
                      label: 'Contact Owner',
                      value: contactDetailMeta?.ownerName || getOwnerName(selectedContact.hubspot_owner_id),
                      sub: selectedContact.jobtitle || selectedContact.jobTitle || 'HubSpot Contact'
                    }
                  ]}
                  tasks={selectedContactTasks}
                  onCompleteTask={canEditTask && onCompleteTask ? handleCompleteContactTask : undefined}
                  onAddTask={canCreateTask && onScheduleFollowUp ? () => {
                    const comp = mergedContactCompanies?.[0] || detailAssociatedCompany || null;
                    const firstDeal = mergedContactDeals?.[0] || null;
                    onScheduleFollowUp({ contact: selectedContact, company: comp, deal: firstDeal });
                  } : undefined}
                  recentActivities={contactActivities}
                  resolveOwnerName={getOwnerName}
                  onSwitchToActivities={onSwitchToActivities}
                  onFocusNote={canEdit ? onFocusNote : undefined}
                />
              );
            }}
            timelineComponent={({ noteInputRef }) => (
              <RecordActivityTimeline
                activities={contactActivities}
                loading={loadingContactActivities}
                error={contactActivitiesError}
                onRefresh={() => fetchActivitiesForContact(selectedContact.id)}
                resolveOwnerName={getOwnerName}
                recordTitle={selectedContact.name || 'this contact'}
                emptyHint="No emails, calls, notes, tasks, or meetings found for this contact."
                onAddNote={canEdit ? handleAddContactNote : undefined}
                onCompleteTask={canEditTask && onCompleteTask ? handleCompleteContactTask : undefined}
                noteInputRef={noteInputRef}
              />
            )}
            associationsComponent={(
              <RecordAssociationsSidebar
                tasks={selectedContactTasks}
                onCompleteTask={canEditTask && onCompleteTask ? handleCompleteContactTask : undefined}
                onAddTask={canCreateTask && onScheduleFollowUp ? () => {
                  const comp = mergedContactCompanies?.[0] || detailAssociatedCompany || null;
                  const firstDeal = mergedContactDeals?.[0] || null;
                  onScheduleFollowUp({ contact: selectedContact, company: comp, deal: firstDeal });
                } : undefined}
                companies={mergedContactCompanies}
                deals={mergedContactDeals}
                showContacts={false}
                showCompanies
                showDeals
                onOpenCompany={onOpenCompany}
                onOpenDeal={onOpenDeal}
                resolveDealStageLabel={(st) => formatDealStageLabel(st, pipelines)}
              />
            )}
          />
        </div>
      ) : (
        <>
          {/* Top Filter & Action Bar */}
      <div className="bg-white p-3.5 sm:px-5 sm:py-3 rounded-2xl border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] space-y-2.5 shrink-0">
        {/* Row 1: Search + Primary Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          {/* Search Bar */}
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search contacts, email, title..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] focus:bg-white transition-all shadow-inner"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Right Actions: Table Settings, Export & Create Contact Button */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <TableSettingsButton
              onClick={() => setIsSettingsOpen(true)}
              visibleCount={visibleColumns.length}
              totalCount={CONTACT_TABLE_COLUMNS.length}
            />
            {onExportCSV && (
              <button
                onClick={() => onExportCSV(filteredContacts)}
                className="px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 shadow-2xs cursor-pointer"
                title="Export Current Page as CSV"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline">Export CSV</span>
              </button>
            )}

            {canCreate && (
              <button
                onClick={() => {
                  setCreateErrorMsg('');
                  setCreateSuccessMsg('');
                  setNewContactData(prev => {
                    const isCurrentValid =
                      prev.hubspot_owner_id === '__NONE__' ||
                      owners.some(o => String(o.id) === String(prev.hubspot_owner_id));
                    return isCurrentValid ? prev : { ...prev, hubspot_owner_id: defaultValidOwnerId };
                  });
                  setShowCreateContactModal(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#F7941D] to-[#EE3124] hover:from-[#e58312] hover:to-[#d82417] text-white text-xs font-bold transition-all shadow-md shadow-orange-600/20 flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>Create HubSpot Contact</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Filters */}
        <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">

          {/* Lifecycle Filter */}
          <div className="relative">
            <select
              value={selectedLifecycleFilter}
              onChange={(e) => {
                setSelectedLifecycleFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="appearance-none bg-slate-50 border border-slate-200 rounded-2xl pl-3.5 pr-8 py-2 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] cursor-pointer shadow-inner"
            >
              <option value="ALL">All Stages</option>
              {lifecycleStages.map(s => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Record Source Multi-Select Filter (HubSpot Advanced Filter Style) */}
          <div className="relative" ref={recordSourcePopoverRef}>
            <button
              type="button"
              onClick={() => setIsRecordSourcePopoverOpen(o => !o)}
              className={`flex items-center gap-1.5 rounded-2xl pl-3 pr-3 py-2 text-xs font-bold border transition-all cursor-pointer shadow-inner ${
                selectedRecordSources.length > 0
                  ? 'bg-indigo-50 border-indigo-300 text-indigo-800 hover:bg-indigo-100/70'
                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
              title="Filter by HubSpot Record Source (is any of / is none of)"
            >
              <SlidersHorizontal className={`w-3.5 h-3.5 ${selectedRecordSources.length > 0 ? 'text-indigo-600' : 'text-slate-400'}`} />
              <span>
                {selectedRecordSources.length === 0
                  ? 'Record Source'
                  : selectedRecordSources.length === 1
                  ? `${recordSourceOperator === 'NOT_IN' ? 'Not ' : ''}${RECORD_SOURCE_OPTIONS.find(o => o.value === selectedRecordSources[0])?.label || selectedRecordSources[0]}`
                  : `Record Source (${selectedRecordSources.length})`}
              </span>
              <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isRecordSourcePopoverOpen ? 'rotate-180' : ''} ${selectedRecordSources.length > 0 ? 'text-indigo-500' : 'text-slate-400'}`} />
            </button>

            {isRecordSourcePopoverOpen && (
              <div className="absolute left-0 mt-2 w-72 bg-white rounded-2xl shadow-2xl border border-slate-200/90 z-50 p-3 space-y-2.5 animate-modal-pop text-xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="font-extrabold text-slate-900 text-xs">Filter by Record Source</span>
                  {selectedRecordSources.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedRecordSources([]);
                        setRecordSourceOperator('IN');
                        setCurrentPage(1);
                      }}
                      className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      Clear all
                    </button>
                  )}
                </div>

                {/* HubSpot-style Operator Toggle: is any of / is none of */}
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setRecordSourceOperator('IN');
                      setCurrentPage(1);
                    }}
                    className={`py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                      recordSourceOperator === 'IN'
                        ? 'bg-white text-indigo-700 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    is any of
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecordSourceOperator('NOT_IN');
                      setCurrentPage(1);
                    }}
                    className={`py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer ${
                      recordSourceOperator === 'NOT_IN'
                        ? 'bg-white text-rose-700 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    is none of
                  </button>
                </div>

                {/* Quick Search inside Popover */}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Find record source..."
                    value={recordSourceSearch}
                    onChange={(e) => setRecordSourceSearch(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-400"
                  />
                </div>

                {/* Multi-select Checkbox Options */}
                <div className="max-h-48 overflow-y-auto space-y-0.5 pr-1">
                  {RECORD_SOURCE_OPTIONS.filter(opt =>
                    opt.label.toLowerCase().includes(recordSourceSearch.toLowerCase().trim()) ||
                    opt.value.toLowerCase().includes(recordSourceSearch.toLowerCase().trim())
                  ).map((opt) => {
                    const checked = selectedRecordSources.includes(opt.value);
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => toggleRecordSourceValue(opt.value)}
                        className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl text-left transition-colors cursor-pointer ${
                          checked ? 'bg-indigo-50/80 text-indigo-900 font-extrabold' : 'text-slate-700 font-semibold hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {checked ? (
                            <CheckSquare className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          ) : (
                            <Square className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                          )}
                          <span>{opt.label}</span>
                        </div>
                        {checked && <Check className="w-3.5 h-3.5 text-indigo-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>

                {/* 1-Click Quick Presets */}
                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setRecordSourceOperator('IN');
                      setSelectedRecordSources(['INTEGRATION']);
                      setCurrentPage(1);
                      setIsRecordSourcePopoverOpen(false);
                    }}
                    className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[10px] border border-indigo-200/80 cursor-pointer"
                  >
                    Integrations Only
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecordSourceOperator('NOT_IN');
                      setSelectedRecordSources(['IMPORT']);
                      setCurrentPage(1);
                      setIsRecordSourcePopoverOpen(false);
                    }}
                    className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-[10px] border border-amber-200/80 cursor-pointer"
                  >
                    Exclude Imports
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Source Filter */}
          <div className="relative">
            <select
              value={selectedSourceFilter}
              onChange={(e) => {
                setSelectedSourceFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="appearance-none bg-slate-50 border border-slate-200 rounded-2xl pl-3.5 pr-8 py-2 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] cursor-pointer shadow-inner"
            >
              <option value="ALL">All Channels</option>
              <option value="Bridge Portal">Bridge Portal</option>
              <option value="Website Form">Website Form</option>
              <option value="HubSpot Webhook">HubSpot Webhook</option>
              <option value="HubSpot Direct">HubSpot Direct</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          {/* Sort By */}
          <div className="relative">
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setCurrentPage(1);
              }}
              className="appearance-none bg-slate-50 border border-slate-200 rounded-2xl pl-3.5 pr-8 py-2 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] cursor-pointer shadow-inner"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="name">Name (A-Z)</option>
            </select>
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        </div>
      </div>

      {/* Active Record Source Filter Pill Bar (HubSpot Advanced Filter Style) */}
      {selectedRecordSources.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-2xl bg-indigo-50/70 border border-indigo-200/80 text-xs animate-fade-in shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-indigo-900">
              <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" />
              <span>Record source</span>
              <span className="font-semibold text-indigo-600">
                {recordSourceOperator === 'NOT_IN' ? 'is none of' : 'is any of'}
              </span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {selectedRecordSources.map((val) => {
                const lbl = RECORD_SOURCE_OPTIONS.find(o => o.value === val)?.label || val;
                return (
                  <span
                    key={val}
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white text-indigo-800 border border-indigo-200 font-extrabold text-[11px] shadow-2xs"
                  >
                    <span>{lbl}</span>
                    <button
                      type="button"
                      onClick={() => toggleRecordSourceValue(val)}
                      className="text-indigo-400 hover:text-rose-600 cursor-pointer"
                      title={`Remove ${lbl}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                );
              })}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedRecordSources([]);
              setRecordSourceOperator('IN');
              setCurrentPage(1);
            }}
            className="text-[11px] font-extrabold text-indigo-700 hover:text-rose-600 hover:underline cursor-pointer"
          >
            Clear filter
          </button>
        </div>
      )}

      {/* Main Table Container */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] overflow-hidden flex flex-col flex-1 min-h-0">
        {isInitialEmptyLoading && (
          <div className="p-12 text-center text-slate-500 space-y-3">
            <div className="w-8 h-8 border-4 border-[#EE3124] border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs font-semibold">Loading contacts from HubSpot API...</p>
          </div>
        )}

        {displayError && !isInitialEmptyLoading && (
          <div className="p-8 text-center text-red-600 bg-red-50 border border-red-200 rounded-2xl m-4 space-y-2">
            <p className="text-sm font-bold">Failed to load contacts: {displayError}</p>
            <p className="text-xs text-slate-500">Please check your HubSpot connection or network status.</p>
          </div>
        )}

        {!isInitialEmptyLoading && !displayError && paginatedContacts.length === 0 && (
          <div className="p-12 text-center text-slate-400 space-y-2">
            <User className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">No contacts found</p>
            <p className="text-xs text-slate-500">
              {isFilteredView
                ? 'Try adjusting your search query or filters.'
                : 'No contacts found.'}
            </p>
          </div>
        )}

        {!isInitialEmptyLoading && !displayError && paginatedContacts.length > 0 && (
          <>
            <div className={`overflow-x-auto overflow-y-auto flex-1 min-h-0 transition-opacity duration-200 ${pageLoading ? 'opacity-60 pointer-events-none' : 'opacity-100'}`}>
              <table className="w-full text-left text-xs sm:text-sm">
                <thead className="sticky top-0 bg-slate-50 z-10 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                  <tr>
                    <th className="px-4 py-3 w-10">
                      <button onClick={handleSelectAll} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                        {selectedIds.length === paginatedContacts.length && paginatedContacts.length > 0 ? (
                          <CheckSquare className="w-4 h-4 text-[#EE3124]" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    </th>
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
                  {paginatedContacts.map((c) => {
                    const isSelected = selectedIds.includes(c.id);
                    const renderContactCell = (colId) => {
                      switch (colId) {
                        case 'contact':
                          return (
                            <td
                              key={colId}
                              onClick={() => setSelectedContact(c)}
                              className="px-4 py-3 font-bold text-slate-900 cursor-pointer hover:text-[#EE3124] transition-colors"
                            >
                              <div className="flex items-center gap-2.5">
                                <div className="w-7 h-7 rounded-full bg-gradient-to-tr from-slate-100 to-slate-200 text-slate-800 font-extrabold text-[11px] flex items-center justify-center shrink-0 border border-slate-300/80 shadow-2xs">
                                  {(c.name || 'C')[0].toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <span className="truncate max-w-[160px] font-extrabold block text-slate-900 text-xs sm:text-sm">{c.name || '—'}</span>
                                  {c.jobtitle && (
                                    <span className="text-[10px] text-slate-400 font-medium block truncate max-w-[150px]">
                                      {c.jobtitle}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                          );
                        case 'email':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {c.email ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate max-w-[180px] font-medium text-slate-600">
                                    {c.email}
                                  </span>
                                  <button
                                    onClick={() => handleCopyEmail(c.email, c.id)}
                                    className="text-slate-400 hover:text-[#EE3124] p-1 cursor-pointer"
                                    title="Copy Email"
                                  >
                                    {copiedId === c.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                  </button>
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                          );
                        case 'owner_stage':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-1.5">
                                  {getLifecycleBadge(c.lifecyclestage)}
                                  {c.hs_lead_status && getLeadStatusBadge(c.hs_lead_status)}
                                </div>
                                <div className="text-[10px] text-slate-500 font-medium flex items-center gap-1">
                                  <UserCheck className="w-3 h-3 text-slate-400" />
                                  <span>{getOwnerName(c.hubspot_owner_id)}</span>
                                </div>
                              </div>
                            </td>
                          );
                        case 'phone':
                          return (
                            <td key={colId} className="px-4 py-3 font-medium text-slate-600 whitespace-nowrap">
                              {c.phone && !/[a-wy-z]/i.test(c.phone) ? c.phone : '—'}
                            </td>
                          );
                        case 'record_source':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {getRecordSourceBadge(c.record_source, c.record_source_label, c.record_source_detail)}
                            </td>
                          );
                        case 'channel':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {getSourceBadge(c.lead_source, c.created_by)}
                            </td>
                          );
                        case 'created_by':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {getCreatorBadge(c.created_by)}
                            </td>
                          );
                        case 'jobtitle':
                          return (
                            <td key={colId} className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                              <span className="truncate max-w-[160px] block">{c.jobtitle || '—'}</span>
                            </td>
                          );
                        case 'lifecyclestage':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {getLifecycleBadge(c.lifecyclestage)}
                            </td>
                          );
                        case 'hs_lead_status':
                          return (
                            <td key={colId} className="px-4 py-3 whitespace-nowrap">
                              {c.hs_lead_status ? getLeadStatusBadge(c.hs_lead_status) : <span className="text-slate-300">—</span>}
                            </td>
                          );
                        case 'hubspot_owner_id':
                          return (
                            <td key={colId} className="px-4 py-3 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              {getOwnerName(c.hubspot_owner_id)}
                            </td>
                          );
                        case 'old_contact_owner':
                          return (
                            <td key={colId} className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                              <span className="truncate max-w-[180px] block">
                                {formatMultiSelectLabels(c.old_contact_owner, secondContactOwnerOptions)}
                              </span>
                            </td>
                          );
                        case 'technology':
                          return (
                            <td key={colId} className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                              <span className="truncate max-w-[180px] block">
                                {formatMultiSelectLabels(c.technology, technologyOptions)}
                              </span>
                            </td>
                          );
                        case 'leadsource':
                          return (
                            <td key={colId} className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                              {c.leadsource || '—'}
                            </td>
                          );
                        case 'service_interested_in':
                          return (
                            <td key={colId} className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                              <span className="truncate max-w-[180px] block">
                                {formatMultiSelectLabels(c.service_interested_in, serviceInterestedOptions)}
                              </span>
                            </td>
                          );
                        case 'wix_market_place_service':
                          return (
                            <td key={colId} className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                              <span className="truncate max-w-[160px] block">{c.wix_market_place_service || '—'}</span>
                            </td>
                          );
                        case 'select_country':
                          return (
                            <td key={colId} className="px-4 py-3 text-xs font-medium text-slate-700 whitespace-nowrap">
                              {c.select_country || '—'}
                            </td>
                          );
                        case 'createdate':
                          return (
                            <td key={colId} className="px-4 py-3 text-slate-500 text-xs font-medium whitespace-nowrap">
                              {c.createdate ? (
                                <div className="space-y-0.5">
                                  <div className="font-semibold text-slate-700">{formatDate(c.createdate)}</div>
                                  <div className="text-[10px] text-slate-400">{formatTime(c.createdate)}</div>
                                </div>
                              ) : '—'}
                            </td>
                          );
                        default:
                          return null;
                      }
                    };

                    return (
                      <tr
                        key={c.id}
                        className={`group hover:bg-slate-50/80 transition-colors ${
                          isSelected ? 'bg-orange-50/40' : ''
                        }`}
                      >
                        <td className="px-4 py-3">
                          <button onClick={() => handleToggleSelect(c.id)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                            {isSelected ? (
                              <CheckSquare className="w-4 h-4 text-[#EE3124]" />
                            ) : (
                              <Square className="w-4 h-4" />
                            )}
                          </button>
                        </td>

                        {visibleColumns.map(col => renderContactCell(col.id))}

                        <td className="px-4 py-3 text-right whitespace-nowrap sticky right-0 bg-white group-hover:bg-slate-50 z-10 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.08)]">
                          <div className="flex items-center justify-end">
                            <div className="inline-flex items-center gap-0.5 p-1 rounded-2xl bg-slate-100/80 border border-slate-200/80 shadow-2xs hover:bg-slate-100 hover:border-slate-300 transition-all duration-200">
                              <button
                                onClick={() => setSelectedContact(c)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold text-slate-700 hover:text-[#EE3124] hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 group/btn cursor-pointer"
                                title="View Details"
                              >
                                <Eye className="w-3.5 h-3.5 text-slate-400 group-hover/btn:text-[#EE3124] transition-colors" />
                                <span>Details</span>
                              </button>

                              {canEdit && (
                                <>
                                  <div className="w-px h-3.5 bg-slate-200/80 my-auto" />
                                  <button
                                    onClick={() => handleStartEdit(c)}
                                    className="p-1 rounded-xl text-slate-500 hover:text-blue-600 hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 cursor-pointer"
                                    title="Edit Contact"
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
                                      setDeletingContact(c);
                                      setActionError('');
                                      setActionSuccess('');
                                    }}
                                    className="p-1 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 cursor-pointer"
                                    title="Delete Contact"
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

            {/* Pagination */}
            <div className="shrink-0 px-5 py-3 bg-slate-50/70 border-t border-slate-200/80 flex flex-wrap items-center justify-between gap-3 text-xs font-bold text-slate-500">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  {pageLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#EE3124]" />}
                  <span>
                    Showing <span className="font-bold text-slate-800">{((currentPage - 1) * pageSize + 1).toLocaleString()}</span> to{' '}
                    <span className="font-bold text-slate-800">{Math.min(currentPage * pageSize, activeFilteredTotal).toLocaleString()}</span> of{' '}
                    <span className="font-bold text-slate-800">{activeFilteredTotal.toLocaleString()}</span>{' '}
                    {isFilteredView && activeCrmTotal > activeFilteredTotal ? (
                      <span>matching contacts <span className="text-slate-400 font-medium">({activeCrmTotal.toLocaleString()} total in CRM)</span></span>
                    ) : (
                      <span>contacts</span>
                    )}
                  </span>
                </span>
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
                    <option value={100}>100</option>
                  </select>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  disabled={currentPage === 1 || pageLoading}
                  onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold disabled:opacity-40 hover:bg-slate-100 transition-all cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="font-bold text-slate-700">
                  Page {currentPage.toLocaleString()} of {totalPages.toLocaleString()}
                </span>
                <button
                  disabled={currentPage === totalPages || pageLoading}
                  onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold disabled:opacity-40 hover:bg-slate-100 transition-all cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>

      {/* Contact Details Modal removed — replaced by HubSpot-style 3-column RecordPageLayout */}
        </>
      )}

      {/* Edit Contact Modal - Pure HubSpot Native Fields */}
      {editingContact && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 border border-slate-200 shadow-2xl space-y-5 my-auto max-h-[88vh] overflow-y-auto animate-modal-pop">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-[#F7941D] to-[#EE3124] text-white flex items-center justify-center shadow-md shadow-orange-500/20">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">Edit Contact</h3>
                  <p className="text-xs text-slate-500 font-medium">Update contact properties in HubSpot CRM</p>
                </div>
              </div>
              <button
                onClick={() => setEditingContact(null)}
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
              <form onSubmit={handleSaveEdit} className="space-y-4 text-xs sm:text-sm">
                {actionError && (
                  <div className="p-3 rounded-2xl bg-rose-50 text-rose-700 font-bold text-xs border border-rose-200">
                    {actionError}
                  </div>
                )}

                {/* Email Address */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold uppercase text-slate-500 flex items-center justify-between">
                    <span>Email *</span>
                    {editContactEmailConflictMatch && (
                      <span className="text-[10px] text-rose-600 font-extrabold uppercase px-1.5 py-0.2 rounded bg-rose-100 border border-rose-200">
                        Email Conflict
                      </span>
                    )}
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      required
                      placeholder="e.g. john@example.com"
                      value={editForm.email}
                      onChange={(e) => {
                        setEditForm({ ...editForm, email: e.target.value });
                        if (actionError) setActionError('');
                      }}
                      className={`w-full px-3.5 py-2.5 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 transition-all ${
                        editContactEmailConflictMatch
                          ? 'bg-rose-50/60 border-2 border-rose-400 text-rose-950 focus:border-rose-500 focus:ring-rose-500/20'
                          : 'bg-slate-50 border border-slate-200 focus:ring-[#EE3124]/20 focus:border-[#EE3124] focus:bg-white'
                      }`}
                    />
                    {editContactEmailConflictMatch && (
                      <div className="absolute right-3 top-1/2 -translate-y-1/2">
                        <AlertTriangle className="w-4 h-4 text-rose-500" />
                      </div>
                    )}
                  </div>
                  {editContactEmailConflictMatch && (
                    <div className="p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs font-semibold flex items-center gap-2 animate-fade-in">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                      <span>
                        This email is already in use by <strong>{editContactEmailConflictMatch.name || 'another contact'}</strong> (ID #{editContactEmailConflictMatch.id}).
                      </span>
                    </div>
                  )}
                </div>

                {/* First & Last Name */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                      First Name *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. John"
                      value={editForm.firstname}
                      onChange={(e) => setEditForm({ ...editForm, firstname: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] focus:bg-white transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                      Last Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Doe"
                      value={editForm.lastname}
                      onChange={(e) => setEditForm({ ...editForm, lastname: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] focus:bg-white transition-all"
                    />
                  </div>
                </div>

                {/* Dynamic HubSpot Contact Fields */}
                {renderHubSpotContactFields(editForm, setEditForm)}

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingContact(null)}
                    className="px-4 py-2.5 rounded-2xl bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || Boolean(editContactEmailConflictMatch)}
                    className={`px-5 py-2.5 rounded-2xl text-xs font-bold shadow-md transition-all ${
                      editContactEmailConflictMatch
                        ? 'bg-rose-100 text-rose-600 border border-rose-200 cursor-not-allowed shadow-none'
                        : 'bg-gradient-to-r from-[#F7941D] to-[#EE3124] hover:from-[#e58312] hover:to-[#d82417] text-white shadow-orange-600/20 cursor-pointer disabled:opacity-50'
                    }`}
                  >
                    {isSubmitting ? 'Saving...' : editContactEmailConflictMatch ? 'Email Taken (Blocked)' : 'Save Changes'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Delete Contact Modal */}
      {deletingContact && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-2xl space-y-5 my-auto max-h-[85vh] overflow-y-auto animate-modal-pop">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center border border-rose-200">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">Delete Contact</h3>
                  <p className="text-xs text-slate-500 font-medium">Remove contact from HubSpot CRM</p>
                </div>
              </div>
              <button
                onClick={() => setDeletingContact(null)}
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
              <div className="space-y-4 text-xs sm:text-sm">
                {actionError && (
                  <div className="p-3 rounded-2xl bg-rose-50 text-rose-700 font-bold text-xs border border-rose-200">
                    {actionError}
                  </div>
                )}

                <p className="text-slate-600 leading-relaxed">
                  Are you sure you want to delete <strong className="text-slate-900">{deletingContact.name || deletingContact.email}</strong> from HubSpot CRM? This action cannot be undone.
                </p>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeletingContact(null)}
                    className="px-4 py-2.5 rounded-2xl bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleConfirmDelete}
                    disabled={isSubmitting}
                    className="px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-md shadow-rose-600/20 disabled:opacity-50 cursor-pointer"
                  >
                    {isSubmitting ? 'Deleting...' : 'Delete Contact'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* CREATE HUBSPOT CONTACT DRAWER (Strictly HubSpot CRM Fields + Company & Deal Advanced Search) */}
      {showCreateContactModal && createPortal(
        <div className="fixed inset-0 z-[9999] overflow-hidden">
          {/* Backdrop overlay */}
          <div 
            onClick={() => {
              setShowCreateContactModal(false);
              setCreateErrorMsg('');
              setCreateSuccessMsg('');
            }}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity animate-fade-in" 
          />

          {/* Right Slide-over Panel matching HubSpot */}
          <div className="fixed inset-y-0 right-0 w-full sm:max-w-xl md:max-w-[560px] bg-white shadow-2xl flex flex-col z-[10000] border-l border-slate-200 animate-slide-left">
            
            {/* Drawer Header */}
            <div className="px-6 py-4.5 border-b border-slate-200 flex items-center justify-between shrink-0 bg-white">
              <h2 className="font-bold text-lg sm:text-xl text-slate-900 tracking-tight">Create Contact</h2>
              <button
                type="button"
                onClick={() => {
                  setShowCreateContactModal(false);
                  setCreateErrorMsg('');
                  setCreateSuccessMsg('');
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5">
              {createSuccessMsg ? (
                <div className="p-4 rounded-2xl bg-emerald-50 text-emerald-700 font-bold text-xs sm:text-sm flex items-center gap-2.5 border border-emerald-200 animate-fade-in">
                  <Check className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>{createSuccessMsg}</span>
                </div>
              ) : (
                <form id="create-contact-form" onSubmit={(e) => handleCreateContactSubmit(e, false)} className="space-y-4 text-xs sm:text-sm">
                  {createErrorMsg && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 text-rose-700 font-semibold text-xs border border-rose-200 flex items-start gap-2.5 animate-fade-in">
                      <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                      <div className="flex-1 leading-snug">{createErrorMsg}</div>
                    </div>
                  )}

                  {/* Email Address (First Field like HubSpot Drawer) */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-800 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <span>Email</span>
                        {newContactEmailExistingMatch && (
                          <span className="text-[10px] text-rose-600 font-extrabold uppercase px-1.5 py-0.2 rounded bg-rose-100 border border-rose-200">
                            Duplicate Found
                          </span>
                        )}
                      </span>
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        required
                        placeholder=""
                        value={newContactData.email}
                        onChange={(e) => {
                          setNewContactData({ ...newContactData, email: e.target.value });
                          if (createErrorMsg) setCreateErrorMsg('');
                        }}
                        className={`w-full px-3.5 py-2.5 rounded-xl text-slate-900 focus:outline-none focus:ring-2 transition-all font-medium text-xs sm:text-sm ${
                          newContactEmailExistingMatch
                            ? 'bg-rose-50/60 border-2 border-rose-400 text-rose-950 focus:border-rose-500 focus:ring-rose-500/20'
                            : 'bg-white border border-slate-300 focus:ring-[#00A389]/20 focus:border-[#00A389]'
                        }`}
                      />
                      {newContactEmailExistingMatch && (
                        <div className="absolute right-3 top-1/2 -translate-y-1/2">
                          <AlertTriangle className="w-4 h-4 text-rose-500" />
                        </div>
                      )}
                    </div>

                    {/* Real-time duplicate contact warning banner */}
                    {newContactEmailExistingMatch && (
                      <div className="p-3 bg-gradient-to-r from-rose-50 via-amber-50/70 to-rose-50 border-2 border-rose-300 rounded-xl space-y-2 animate-fade-in shadow-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 text-xs font-black text-rose-950 min-w-0">
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                            <span className="truncate">Contact Already Exists in HubSpot CRM</span>
                          </div>
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-200/90 text-rose-950 border border-rose-300 shrink-0">
                            ID: #{newContactEmailExistingMatch.id}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 pt-0.5">
                          <div className="text-xs text-slate-700 min-w-0">
                            <span className="font-extrabold text-slate-900 truncate block">
                              {newContactEmailExistingMatch.name || 'Unnamed Contact'}
                            </span>
                            <span className="text-[11px] text-slate-500 truncate block">
                              {newContactEmailExistingMatch.email} • Stage: {newContactEmailExistingMatch.lifecyclestage || 'Lead'} {newContactEmailExistingMatch.jobtitle ? `• ${newContactEmailExistingMatch.jobtitle}` : ''}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setShowCreateContactModal(false);
                                setCreateErrorMsg('');
                                handleStartEdit(newContactEmailExistingMatch);
                              }}
                              className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-[#F7941D] to-[#EE3124] hover:from-[#e58312] hover:to-[#d82417] text-white font-bold text-xs shadow-xs transition-colors cursor-pointer flex items-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Edit Existing</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* First Name */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-800 block">
                      First name
                    </label>
                    <input
                      type="text"
                      placeholder=""
                      value={newContactData.firstname}
                      onChange={(e) => setNewContactData({ ...newContactData, firstname: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                    />
                  </div>

                  {/* Last Name */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-800 block">
                      Last name
                    </label>
                    <input
                      type="text"
                      placeholder=""
                      value={newContactData.lastname}
                      onChange={(e) => setNewContactData({ ...newContactData, lastname: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                    />
                  </div>

                  {/* Progressive Disclosure Section (Locked/Overlay until Email, First name, or Last name is typed) */}
                  <div className="relative pt-1">
                    {/* Centered Overlay Prompt matching HubSpot Screenshot 2 */}
                    {!newContactData.email.trim() && !newContactData.firstname.trim() && !newContactData.lastname.trim() && (
                      <div className="absolute inset-0 z-20 flex items-start justify-center pt-24 pointer-events-none select-none px-4">
                        <div className="text-center max-w-[280px]">
                          <p className="text-sm font-medium text-slate-500 leading-relaxed">
                            Start by entering the Contact's name, email, or both.
                          </p>
                        </div>
                      </div>
                    )}

                    <div className={`space-y-4 transition-all duration-200 ${
                      !newContactData.email.trim() && !newContactData.firstname.trim() && !newContactData.lastname.trim()
                        ? 'opacity-25 pointer-events-none select-none'
                        : 'opacity-100'
                    }`}>

                {/* Dynamic HubSpot Contact Fields */}
                {renderHubSpotContactFields(newContactData, setNewContactData)}

                {/* ======================================================== */}
                {/* ADVANCED SEARCH & SELECT COMPANY (HubSpot Association) */}
                {/* ======================================================== */}
                <div className="space-y-1.5 pt-1" ref={companySelectRef}>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase text-slate-600 flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-blue-600" />
                      <span>Associate HubSpot Company (Optional)</span>
                    </label>
                    {!isQuickCreateCompanyOpen && !selectedCompanyObj && (
                      <button
                        type="button"
                        onClick={() => openQuickCreateCompany()}
                        className="text-[11px] font-extrabold text-blue-600 hover:text-blue-700 flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>+ Create New Company</span>
                      </button>
                    )}
                    {selectedCompanyObj && (
                      <span className="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200">
                        1 Company Linked
                      </span>
                    )}
                  </div>

                  {/* Quick Create Company Form */}
                  {isQuickCreateCompanyOpen ? (
                    <div className="p-4 bg-gradient-to-b from-blue-50/50 via-slate-50/30 to-white border border-blue-200 rounded-2xl space-y-3.5 shadow-2xs animate-fade-in">
                      <div className="flex items-center justify-between pb-2 border-b border-blue-100">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-blue-500 to-indigo-600 text-white flex items-center justify-center shadow-2xs">
                            <Building2 className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <div className="text-xs font-extrabold text-slate-900">Create & Link New Company</div>
                            <div className="text-[10px] text-slate-500 font-medium">Will be saved to HubSpot CRM and linked to this contact</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsQuickCreateCompanyOpen(false)}
                          className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                          title="Cancel"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {quickCompanyError && (
                        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          <span>{quickCompanyError}</span>
                        </div>
                      )}

                      {/* Real-time duplicate company alert */}
                      {quickCompanyExistingMatch && (
                        <div className="p-3 bg-amber-50/90 border border-amber-200/90 rounded-xl space-y-1.5 animate-fade-in shadow-2xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-black text-amber-900 min-w-0">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span className="truncate">Company Already Exists in HubSpot</span>
                            </div>
                            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-200/80 text-amber-900 border border-amber-300 shrink-0">
                              ID: #{quickCompanyExistingMatch.id}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <div className="text-[11px] text-slate-700 min-w-0">
                              <span className="font-extrabold text-slate-900 truncate block">{quickCompanyExistingMatch.name}</span>
                              <span className="text-[10px] text-slate-500 truncate block">
                                {quickCompanyExistingMatch.domain && quickCompanyExistingMatch.domain !== '—' ? quickCompanyExistingMatch.domain : 'No domain registered'}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setNewContactData(prev => ({
                                  ...prev,
                                  companyId: String(quickCompanyExistingMatch.id),
                                  companyName: quickCompanyExistingMatch.name,
                                  companyDomain: quickCompanyExistingMatch.domain || ''
                                }));
                                setIsQuickCreateCompanyOpen(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10px] shrink-0 cursor-pointer shadow-xs transition-colors"
                            >
                              Link Existing Company
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                            Company Name *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="e.g. StarkEdge"
                            value={quickCompanyData.name}
                            onChange={(e) => setQuickCompanyData(prev => ({ ...prev, name: e.target.value }))}
                            className={`w-full px-3 py-2 bg-white border rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 transition-all ${
                              quickCompanyExistingMatch
                                ? 'border-amber-300 focus:ring-amber-400/20 focus:border-amber-500'
                                : 'border-slate-200 focus:ring-blue-500/20 focus:border-blue-500'
                            }`}
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                            Domain (starkedge.com)
                          </label>
                          <input
                            type="text"
                            placeholder="starkedge.com"
                            value={quickCompanyData.domain}
                            onChange={(e) => setQuickCompanyData(prev => ({ ...prev, domain: e.target.value }))}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                          />
                        </div>
                      </div>

                      <div className="pt-1 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setIsQuickCreateCompanyOpen(false)}
                          className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                        >
                          Back to Search
                        </button>
                        <button
                          type="button"
                          disabled={isCreatingCompany}
                          onClick={handleQuickCreateCompany}
                          className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          {isCreatingCompany ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Creating & Linking...</span>
                            </>
                          ) : (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>{quickCompanyExistingMatch ? 'Create Duplicate Anyway' : 'Create & Link Company'}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : selectedCompanyObj && !isCompanyDropdownOpen ? (
                    /* Selected Company Card */
                    <div className="p-3 bg-gradient-to-r from-blue-50/70 via-indigo-50/40 to-slate-50 border border-blue-200/90 rounded-2xl flex items-center justify-between gap-3 shadow-2xs transition-all">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-500 to-indigo-600 text-white font-extrabold text-xs flex items-center justify-center shrink-0 shadow-2xs">
                          <Building2 className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-xs text-slate-900 truncate">
                              {selectedCompanyObj.name || 'Unnamed Company'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-blue-100/90 text-blue-800 border border-blue-200 flex items-center gap-1">
                              <Check className="w-2.5 h-2.5" />
                              Associated
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-medium truncate flex items-center gap-1.5 mt-0.5">
                            <Globe className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="truncate">{selectedCompanyObj.domain && selectedCompanyObj.domain !== '—' ? selectedCompanyObj.domain : 'No domain registered'}</span>
                            <span className="text-slate-400">• ID: #{selectedCompanyObj.id}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setIsCompanyDropdownOpen(true);
                            setCompanySearchText('');
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-all shadow-2xs cursor-pointer"
                        >
                          Change
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNewContactData(prev => ({ ...prev, companyId: '', companyName: '', companyDomain: '' }));
                            setCompanySearchText('');
                          }}
                          className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Remove association"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Typeahead Search Input & Dropdown */
                    <div className="relative">
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                          <Search className="w-4 h-4" />
                        </div>
                        <input
                          type="text"
                          value={companySearchText}
                          onChange={(e) => {
                            setCompanySearchText(e.target.value);
                            if (!isCompanyDropdownOpen) setIsCompanyDropdownOpen(true);
                          }}
                          onFocus={() => setIsCompanyDropdownOpen(true)}
                          placeholder="Search existing companies by name or domain..."
                          className="w-full pl-10 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 focus:bg-white transition-all shadow-inner"
                        />
                        {companySearchText && (
                          <button
                            type="button"
                            onClick={() => setCompanySearchText('')}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Dropdown Menu */}
                      {isCompanyDropdownOpen && (
                        <div className="mt-2 bg-slate-50 border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col max-h-56 shadow-md transition-all">
                          <div className="px-3.5 py-2 bg-slate-100/70 border-b border-slate-200/60 flex items-center justify-between text-[11px] font-bold text-slate-600">
                            <span>
                              {companySearchText 
                                ? `Found ${filteredModalCompanies.length} matching ${filteredModalCompanies.length === 1 ? 'company' : 'companies'}` 
                                : `Select from ${companies.length} HubSpot Companies`}
                            </span>
                            <span className="text-[10px] text-slate-400 font-normal">Click to link</span>
                          </div>

                          <div className="overflow-y-auto p-1.5 space-y-1">
                            {/* Option: No company selected */}
                            <button
                              type="button"
                              onClick={() => {
                                setNewContactData(prev => ({ ...prev, companyId: '', companyName: '', companyDomain: '' }));
                                setIsCompanyDropdownOpen(false);
                                setCompanySearchText('');
                              }}
                              className="w-full px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-500 hover:bg-slate-200/70 transition-colors flex items-center gap-2.5 cursor-pointer"
                            >
                              <div className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-400 shadow-2xs">
                                <X className="w-3.5 h-3.5" />
                              </div>
                              <span>No Company Selected (Skip association)</span>
                            </button>

                            {filteredModalCompanies.length === 0 ? (
                              <div className="py-5 px-3 text-center space-y-3">
                                <div className="text-xs text-slate-500 font-medium">
                                  No company found matching &ldquo;<span className="font-bold text-slate-800">{companySearchText}</span>&rdquo;
                                </div>
                                <button
                                  type="button"
                                  onClick={() => openQuickCreateCompany(companySearchText)}
                                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 mx-auto cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>+ Create & Link &ldquo;{companySearchText}&rdquo;</span>
                                </button>
                              </div>
                            ) : (
                              <>
                                {filteredModalCompanies.map((c) => {
                                  const isSelected = String(newContactData.companyId) === String(c.id);
                                  return (
                                    <button
                                      key={c.id}
                                      type="button"
                                      onClick={() => {
                                        setNewContactData(prev => ({
                                          ...prev,
                                          companyId: c.id,
                                          companyName: c.name || '',
                                          companyDomain: c.domain && c.domain !== '—' ? c.domain : ''
                                        }));
                                        setIsCompanyDropdownOpen(false);
                                        setCompanySearchText('');
                                      }}
                                      className={`w-full px-3 py-2 rounded-xl text-left transition-all flex items-center justify-between gap-2.5 cursor-pointer group ${
                                        isSelected 
                                          ? 'bg-blue-50/90 border border-blue-200 text-blue-700' 
                                          : 'hover:bg-white bg-slate-50/50 border border-transparent hover:border-slate-200 text-slate-800'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                                          isSelected 
                                            ? 'bg-gradient-to-tr from-blue-500 to-indigo-600 text-white shadow-2xs' 
                                            : 'bg-white border border-slate-200 text-slate-600 group-hover:bg-blue-50 group-hover:text-blue-600'
                                        }`}>
                                          <Building2 className="w-4 h-4" />
                                        </div>
                                        <div className="min-w-0">
                                          <div className="font-bold text-xs truncate group-hover:text-blue-600 transition-colors">
                                            {c.name || 'Unnamed Company'}
                                          </div>
                                          <div className="text-[11px] text-slate-400 font-medium truncate">
                                            {c.domain && c.domain !== '—' ? c.domain : 'No domain registered'}
                                          </div>
                                        </div>
                                      </div>
                                      {isSelected && (
                                        <Check className="w-4 h-4 text-blue-600 shrink-0" />
                                      )}
                                    </button>
                                  );
                                })}

                                <div className="pt-1.5 mt-1 border-t border-slate-200/70">
                                  <button
                                    type="button"
                                    onClick={() => openQuickCreateCompany(companySearchText)}
                                    className="w-full px-3 py-2 rounded-xl text-left text-xs font-bold text-blue-600 hover:bg-blue-50/80 transition-colors flex items-center gap-2 cursor-pointer"
                                  >
                                    <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center">
                                      <Plus className="w-3.5 h-3.5" />
                                    </div>
                                    <span>+ Create & Link New Company</span>
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* ======================================================== */}
                {/* ADVANCED SEARCH & SELECT DEAL (HubSpot Association) */}
                {/* ======================================================== */}
                <div className="space-y-1.5 pt-1" ref={dealSelectRef}>
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold uppercase text-slate-600 flex items-center gap-1.5">
                      <Briefcase className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Associate HubSpot Deal (Optional)</span>
                    </label>
                    {!isQuickCreateDealOpen && !selectedDealObj && (
                      <button
                        type="button"
                        onClick={() => openQuickCreateDeal()}
                        className="text-[11px] font-extrabold text-emerald-600 hover:text-emerald-700 flex items-center gap-1 hover:underline cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>+ Create New Deal</span>
                      </button>
                    )}
                    {selectedDealObj && (
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                        1 Deal Linked
                      </span>
                    )}
                  </div>

                  {/* Quick Create Deal Form */}
                  {isQuickCreateDealOpen ? (
                    <div className="p-4 bg-gradient-to-b from-emerald-50/50 via-slate-50/30 to-white border border-emerald-200 rounded-2xl space-y-3.5 shadow-2xs animate-fade-in">
                      <div className="flex items-center justify-between pb-2 border-b border-emerald-100">
                        <div className="flex items-center gap-2">
                          <div className="w-7 h-7 rounded-lg bg-gradient-to-tr from-emerald-500 to-teal-600 text-white flex items-center justify-center shadow-2xs">
                            <Briefcase className="w-3.5 h-3.5" />
                          </div>
                          <div>
                            <div className="text-xs font-extrabold text-slate-900">Create & Link New Deal</div>
                            <div className="text-[10px] text-slate-500 font-medium">Will be saved to HubSpot CRM and linked to this contact</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setIsQuickCreateDealOpen(false)}
                          className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 cursor-pointer"
                          title="Cancel"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      {quickDealError && (
                        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                          <span>{quickDealError}</span>
                        </div>
                      )}

                      {/* Real-time duplicate deal alert */}
                      {quickDealExistingMatch && (
                        <div className="p-3 bg-amber-50/90 border border-amber-200/90 rounded-xl space-y-1.5 animate-fade-in shadow-2xs">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-black text-amber-900 min-w-0">
                              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span className="truncate">Deal with Similar Name Exists</span>
                            </div>
                            <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded-full bg-amber-200/80 text-amber-900 border border-amber-300 shrink-0">
                              ID: #{quickDealExistingMatch.id}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 pt-0.5">
                            <div className="text-[11px] text-slate-700 min-w-0">
                              <span className="font-extrabold text-slate-900 truncate block">{quickDealExistingMatch.dealname || quickDealExistingMatch.name}</span>
                              <span className="text-[10px] text-slate-500 truncate block">
                                Stage: {formatDealStageLabel(quickDealExistingMatch.dealstage, pipelines)} • ${Number(quickDealExistingMatch.amount || 0).toLocaleString()}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setNewContactData(prev => ({
                                  ...prev,
                                  dealId: String(quickDealExistingMatch.id),
                                  dealName: quickDealExistingMatch.dealname || quickDealExistingMatch.name,
                                  dealStage: quickDealExistingMatch.dealstage,
                                  dealAmount: String(quickDealExistingMatch.amount || '0')
                                }));
                                setIsQuickCreateDealOpen(false);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-[10px] shrink-0 cursor-pointer shadow-xs transition-colors"
                            >
                              Link Existing Deal
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                            Deal Name *
                          </label>
                          <input
                            type="text"
                            required
                            placeholder="e.g. Q4 Website Redesign Deal"
                            value={quickDealData.name}
                            onChange={(e) => setQuickDealData(prev => ({ ...prev, name: e.target.value }))}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                            Amount ($)
                          </label>
                          <input
                            type="text"
                            placeholder="e.g. 5000"
                            value={quickDealData.amount}
                            onChange={(e) => setQuickDealData(prev => ({ ...prev, amount: e.target.value }))}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                            Deal Stage
                          </label>
                          <select
                            value={quickDealData.stage}
                            onChange={(e) => setQuickDealData(prev => ({ ...prev, stage: e.target.value }))}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all font-semibold"
                          >
                            {DEAL_STAGES.map(s => (
                              <option key={s.value} value={s.value}>{s.label}</option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                            Pipeline
                          </label>
                          <select
                            value={quickDealData.pipeline}
                            onChange={(e) => setQuickDealData(prev => ({ ...prev, pipeline: e.target.value }))}
                            className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 transition-all font-semibold"
                          >
                            <option value="default">Sales Pipeline (Default)</option>
                            {pipelines.map(p => (
                              <option key={p.id} value={p.id}>{p.label}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="pt-1 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setIsQuickCreateDealOpen(false)}
                          className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                        >
                          Back to Search
                        </button>
                        <button
                          type="button"
                          disabled={isCreatingDeal}
                          onClick={handleQuickCreateDeal}
                          className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          {isCreatingDeal ? (
                            <>
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              <span>Creating & Linking...</span>
                            </>
                          ) : (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>{quickDealExistingMatch ? 'Create Duplicate Anyway' : 'Create & Link Deal'}</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ) : selectedDealObj && !isDealDropdownOpen ? (
                    /* Selected Deal Card */
                    <div className="p-3 bg-gradient-to-r from-emerald-50/70 via-teal-50/40 to-slate-50 border border-emerald-200/90 rounded-2xl flex items-center justify-between gap-3 shadow-2xs transition-all">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-emerald-500 to-teal-600 text-white font-extrabold text-xs flex items-center justify-center shrink-0 shadow-2xs">
                          <Briefcase className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-xs text-slate-900 truncate">
                              {selectedDealObj.dealname || selectedDealObj.name || 'Unnamed Deal'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100/90 text-emerald-800 border border-emerald-200 flex items-center gap-1">
                              <Check className="w-2.5 h-2.5" />
                              Associated
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-medium truncate flex items-center gap-1.5 mt-0.5">
                            <span className="font-bold text-emerald-700">${Number(selectedDealObj.amount || 0).toLocaleString()}</span>
                            <span className="text-slate-400">• Stage: {formatDealStageLabel(selectedDealObj.dealstage, pipelines)}</span>
                            <span className="text-slate-400">• ID: #{selectedDealObj.id}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setIsDealDropdownOpen(true);
                            setDealSearchText('');
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-all shadow-2xs cursor-pointer"
                        >
                          Change
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setNewContactData(prev => ({ ...prev, dealId: '', dealName: '', dealAmount: '', dealStage: 'appointmentscheduled' }));
                            setDealSearchText('');
                          }}
                          className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                          title="Remove association"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    /* Typeahead Search Input & Dropdown */
                    <div className="relative">
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                          <Search className="w-4 h-4" />
                        </div>
                        <input
                          type="text"
                          value={dealSearchText}
                          onChange={(e) => {
                            setDealSearchText(e.target.value);
                            if (!isDealDropdownOpen) setIsDealDropdownOpen(true);
                          }}
                          onFocus={() => setIsDealDropdownOpen(true)}
                          placeholder="Search existing deals by name, stage, or amount..."
                          className="w-full pl-10 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 focus:bg-white transition-all shadow-inner"
                        />
                        {dealSearchText && (
                          <button
                            type="button"
                            onClick={() => setDealSearchText('')}
                            className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Dropdown Menu */}
                      {isDealDropdownOpen && (
                        <div className="mt-2 bg-slate-50 border border-slate-200/90 rounded-2xl overflow-hidden flex flex-col max-h-56 shadow-md transition-all">
                          <div className="px-3.5 py-2 bg-slate-100/70 border-b border-slate-200/60 flex items-center justify-between text-[11px] font-bold text-slate-600">
                            <span>
                              {dealSearchText 
                                ? `Found ${filteredModalDeals.length} matching ${filteredModalDeals.length === 1 ? 'deal' : 'deals'}` 
                                : `Select from ${deals.length} HubSpot Deals`}
                            </span>
                            <span className="text-[10px] text-slate-400 font-normal">Click to link</span>
                          </div>

                          <div className="overflow-y-auto p-1.5 space-y-1">
                            {/* Option: No deal selected */}
                            <button
                              type="button"
                              onClick={() => {
                                setNewContactData(prev => ({ ...prev, dealId: '', dealName: '', dealAmount: '', dealStage: 'appointmentscheduled' }));
                                setIsDealDropdownOpen(false);
                                setDealSearchText('');
                              }}
                              className="w-full px-3 py-2 rounded-xl text-left text-xs font-semibold text-slate-500 hover:bg-slate-200/70 transition-colors flex items-center gap-2.5 cursor-pointer"
                            >
                              <div className="w-7 h-7 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-400 shadow-2xs">
                                <X className="w-3.5 h-3.5" />
                              </div>
                              <span>No Deal Selected (Skip association)</span>
                            </button>

                            {filteredModalDeals.length === 0 ? (
                              <div className="py-5 px-3 text-center space-y-3">
                                <div className="text-xs text-slate-500 font-medium">
                                  No deal found matching &ldquo;<span className="font-bold text-slate-800">{dealSearchText}</span>&rdquo;
                                </div>
                                <button
                                  type="button"
                                  onClick={() => openQuickCreateDeal(dealSearchText)}
                                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 mx-auto cursor-pointer"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                  <span>+ Create & Link &ldquo;{dealSearchText}&rdquo;</span>
                                </button>
                              </div>
                            ) : (
                              <>
                                {filteredModalDeals.map((d) => {
                                  const isSelected = String(newContactData.dealId) === String(d.id);
                                  return (
                                    <button
                                      key={d.id}
                                      type="button"
                                      onClick={() => {
                                        setNewContactData(prev => ({
                                          ...prev,
                                          dealId: d.id,
                                          dealName: d.dealname || d.name || '',
                                          dealStage: d.dealstage || 'appointmentscheduled',
                                          dealAmount: String(d.amount || '0')
                                        }));
                                        setIsDealDropdownOpen(false);
                                        setDealSearchText('');
                                      }}
                                      className={`w-full px-3 py-2 rounded-xl text-left transition-all flex items-center justify-between gap-2.5 cursor-pointer group ${
                                        isSelected 
                                          ? 'bg-emerald-50/90 border border-emerald-200 text-emerald-800' 
                                          : 'hover:bg-white bg-slate-50/50 border border-transparent hover:border-slate-200 text-slate-800'
                                      }`}
                                    >
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs shrink-0 ${
                                          isSelected 
                                            ? 'bg-gradient-to-tr from-emerald-500 to-teal-600 text-white shadow-2xs' 
                                            : 'bg-white border border-slate-200 text-slate-600 group-hover:bg-emerald-50 group-hover:text-emerald-700'
                                        }`}>
                                          <Briefcase className="w-4 h-4" />
                                        </div>
                                        <div className="min-w-0">
                                          <div className="font-bold text-xs truncate group-hover:text-emerald-700 transition-colors">
                                            {d.dealname || d.name || 'Unnamed Deal'}
                                          </div>
                                          <div className="text-[11px] text-slate-400 font-medium truncate flex items-center gap-1.5">
                                            <span className="font-bold text-slate-700">${Number(d.amount || 0).toLocaleString()}</span>
                                            <span>• {formatDealStageLabel(d.dealstage, pipelines)}</span>
                                          </div>
                                        </div>
                                      </div>
                                      {isSelected && (
                                        <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                                      )}
                                    </button>
                                  );
                                })}

                                <div className="pt-1.5 mt-1 border-t border-slate-200/70">
                                  <button
                                    type="button"
                                    onClick={() => openQuickCreateDeal(dealSearchText)}
                                    className="w-full px-3 py-2 rounded-xl text-left text-xs font-bold text-emerald-600 hover:bg-emerald-50/80 transition-colors flex items-center gap-2 cursor-pointer"
                                  >
                                    <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-600 flex items-center justify-center">
                                      <Plus className="w-3.5 h-3.5" />
                                    </div>
                                    <span>+ Create & Link New Deal</span>
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
            </form>
          )}
        </div>

        {/* Fixed Drawer Footer matching HubSpot Screenshot 2 */}
        <div className="px-6 py-4 border-t border-slate-200 bg-white flex items-center gap-2.5 shrink-0">
          {(() => {
            const isPrimaryFilled = Boolean(newContactData.email.trim() || newContactData.firstname.trim() || newContactData.lastname.trim());
            const isBlocked = isSubmittingCreate || Boolean(newContactEmailExistingMatch) || !isPrimaryFilled;

            return (
              <>
                <button
                  type="submit"
                  form="create-contact-form"
                  disabled={isBlocked}
                  className={`px-4 py-2 rounded-full text-xs font-bold transition-all ${
                    isBlocked
                      ? 'bg-[#f5f8fa] text-[#b0c1d4] border border-[#cbd6e2] cursor-not-allowed'
                      : 'bg-[#00A389] hover:bg-[#008f77] text-white shadow-xs cursor-pointer'
                  }`}
                >
                  {isSubmittingCreate ? 'Creating...' : newContactEmailExistingMatch ? 'Duplicate Blocked' : 'Create'}
                </button>

                <button
                  type="button"
                  onClick={(e) => handleCreateContactSubmit(e, true)}
                  disabled={isBlocked}
                  className={`px-4 py-2 rounded-full text-xs font-bold transition-all ${
                    isBlocked
                      ? 'bg-[#f5f8fa] text-[#b0c1d4] border border-[#cbd6e2] cursor-not-allowed'
                      : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 shadow-2xs cursor-pointer'
                  }`}
                >
                  Create and add another
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowCreateContactModal(false);
                    setCreateErrorMsg('');
                    setCreateSuccessMsg('');
                  }}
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

      <TableSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        title="Table Settings — Contacts Directory"
        columnDefs={CONTACT_TABLE_COLUMNS}
        selectedIds={visibleColumnIds}
        onSave={saveColumns}
        onReset={resetColumns}
        isSaving={isSavingColumns}
      />
    </div>
  );
}
