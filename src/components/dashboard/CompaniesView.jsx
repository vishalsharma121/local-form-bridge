import { useState, useMemo, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { getSourceBadge, getCreatorBadge, getNormalizedSource } from './ContactsView';
import { 
  Building2, 
  Search, 
  Plus, 
  Globe, 
  ExternalLink, 
  X, 
  CheckCircle2, 
  Copy, 
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Edit3,
  Trash2,
  AlertTriangle,
  MapPin,
  Clock,
  DollarSign,
  Users,
  FileText,
  Sparkles,
  Tag,
  Layers,
  UserCheck,
  ArrowUpDown,
  RotateCcw,
  Eye,
  Activity,
  ListTodo,
  MessageSquare,
  RefreshCw,
  Loader2,
  Phone,
  Mail,
  Calendar
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { formatDate, formatShortDate, formatTime, formatDateTime } from '../../utils/dateFilterUtils';
import { useTableColumns } from '../../hooks/useTableColumns';
import TableSettingsModal, { TableSettingsButton } from './TableSettingsModal';

const COMPANY_TABLE_COLUMNS = [
  { id: 'company', label: 'Company Name', defaultVisible: true, pinned: true, description: 'Organization name and industry subtitle' },
  { id: 'domain', label: 'Domain Name', defaultVisible: true, description: 'Website domain with external link & copy' },
  { id: 'source', label: 'Source', defaultVisible: true, description: 'Origin platform badge' },
  { id: 'created_by', label: 'Created By', defaultVisible: true, description: 'Team member or system creator' },
  { id: 'createdate', label: 'Created Date', defaultVisible: true, description: 'Company creation date & time' },
  { id: 'hubspot_owner_id', label: 'Company Owner', defaultVisible: false, description: 'Assigned HubSpot CRM owner' },
  { id: 'industry', label: 'Industry', defaultVisible: false, description: 'Company industry vertical' },
  { id: 'type', label: 'Company Type', defaultVisible: false, description: 'Prospect, Partner, Reseller, Vendor' },
  { id: 'location', label: 'City / State', defaultVisible: false, description: 'Geographic city, state, or timezone' },
  { id: 'numberofemployees', label: 'Employees', defaultVisible: false, description: 'Headcount range or employee count' },
  { id: 'annualrevenue', label: 'Annual Revenue', defaultVisible: false, description: 'Reported annual revenue' }
];

function LinkedInIcon({ className = 'w-4 h-4' }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor">
      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.46 10.9v7.6H9.2v-7.6H6.46M7.83 6.64a1.66 1.66 0 1 0 1.66 1.66 1.66 1.66 0 0 0-1.66-1.66Z" />
    </svg>
  );
}

const DEFAULT_COMPANY_TYPES = [
  { value: '', label: '-- Select Type --' },
  { value: 'PROSPECT', label: 'Prospect' },
  { value: 'PARTNER', label: 'Partner' },
  { value: 'RESELLER', label: 'Reseller' },
  { value: 'VENDOR', label: 'Vendor' },
  { value: 'OTHER', label: 'Other' }
];

const DEFAULT_COMPANY_INDUSTRIES = [
  { value: '', label: '-- Select Industry --' },
  { value: 'ACCOUNTING', label: 'Accounting' },
  { value: 'AIRLINES_AVIATION', label: 'Airlines / Aviation' },
  { value: 'AUTOMOTIVE', label: 'Automotive' },
  { value: 'BANKING', label: 'Banking' },
  { value: 'BIOTECHNOLOGY', label: 'Biotechnology' },
  { value: 'COMPUTER_SOFTWARE', label: 'Computer Software' },
  { value: 'CONSTRUCTION', label: 'Construction' },
  { value: 'CONSUMER_GOODS', label: 'Consumer Goods' },
  { value: 'EDUCATION_MANAGEMENT', label: 'Education Management' },
  { value: 'FINANCIAL_SERVICES', label: 'Financial Services' },
  { value: 'HOSPITAL_HEALTH_CARE', label: 'Hospital & Health Care' },
  { value: 'INFORMATION_TECHNOLOGY_AND_SERVICES', label: 'Information Technology & Services' },
  { value: 'LEGAL_SERVICES', label: 'Legal Services' },
  { value: 'MANAGEMENT_CONSULTING', label: 'Management Consulting' },
  { value: 'MARKETING_AND_ADVERTISING', label: 'Marketing & Advertising' },
  { value: 'REAL_ESTATE', label: 'Real Estate' },
  { value: 'RETAIL', label: 'Retail' },
  { value: 'TELECOMMUNICATIONS', label: 'Telecommunications' },
  { value: 'OTHER', label: 'Other' }
];

const initialCompanyForm = {
  domain: '',
  name: '',
  hubspot_owner_id: '',
  industry: '',
  type: '',
  city: '',
  state: '',
  zip: '',
  numberofemployees: '',
  annualrevenue: '',
  timezone: '',
  description: '',
  linkedin_company_page: '',
};

export default function CompaniesView({
  companies = [],
  loading = false,
  error = null,
  globalSearchQuery = '',
  selectedCompany: externalSelectedCompany,
  setSelectedCompany: setExternalSelectedCompany,
  onRefreshCompanies,
  onCompanyCreated,
  onCompanyDeleted
}) {
  const { getAuthHeaders, can } = useAuth();
  const canCreate = can('create', 'companies');
  const canEdit = can('edit', 'companies');
  const canDelete = can('delete', 'companies');
  const {
    visibleColumnIds,
    visibleColumns,
    isSettingsOpen,
    setIsSettingsOpen,
    saveColumns,
    resetColumns,
    isSaving: isSavingColumns
  } = useTableColumns('companies', COMPANY_TABLE_COLUMNS);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSourceFilter, setSelectedSourceFilter] = useState('ALL');
  const [selectedIndustryFilter, setSelectedIndustryFilter] = useState('ALL');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState('ALL');
  const [selectedDomainFilter, setSelectedDomainFilter] = useState('ALL');
  const [selectedOwnerFilter, setSelectedOwnerFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('newest');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newCompanyData, setNewCompanyData] = useState(initialCompanyForm);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Metadata from HubSpot
  const [owners, setOwners] = useState([]);
  const [companyTypes, setCompanyTypes] = useState(DEFAULT_COMPANY_TYPES);
  const [companyIndustries, setCompanyIndustries] = useState(DEFAULT_COMPANY_INDUSTRIES);

  useEffect(() => {
    let isMounted = true;
    async function fetchMetadata() {
      try {
        const [ownersRes, propsRes] = await Promise.allSettled([
          fetch('/api/hubspot-owners', { headers: getAuthHeaders() }),
          fetch('/api/hubspot-properties', { headers: getAuthHeaders() })
        ]);

        if (isMounted && ownersRes.status === 'fulfilled' && ownersRes.value.ok) {
          const data = await ownersRes.value.json();
          if (data.owners && data.owners.length > 0) {
            setOwners(data.owners);
          }
        }

        if (isMounted && propsRes.status === 'fulfilled' && propsRes.value.ok) {
          const propData = await propsRes.value.json();
          if (Array.isArray(propData.companyTypes) && propData.companyTypes.length > 0) {
            setCompanyTypes(propData.companyTypes);
          }
          if (Array.isArray(propData.companyIndustries) && propData.companyIndustries.length > 0) {
            setCompanyIndustries(propData.companyIndustries);
          }
        }
      } catch {
        // Fallbacks remain active
      }
    }
    fetchMetadata();
    return () => { isMounted = false; };
  }, [getAuthHeaders]);

  // Edit & Delete state
  const [editingCompany, setEditingCompany] = useState(null);
  const [editCompanyData, setEditCompanyData] = useState(initialCompanyForm);
  const [deletingCompany, setDeletingCompany] = useState(null);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [createErrorMsg, setCreateErrorMsg] = useState('');

  // Company Details & Activity Modal states
  const [localSelectedCompany, setLocalSelectedCompany] = useState(null);
  const selectedCompany = externalSelectedCompany !== undefined ? externalSelectedCompany : localSelectedCompany;
  const setSelectedCompany = setExternalSelectedCompany || setLocalSelectedCompany;
  const [companyModalTab, setCompanyModalTab] = useState('about');
  const [companyActivities, setCompanyActivities] = useState([]);
  const [companyDetailMeta, setCompanyDetailMeta] = useState(null);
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

  const fetchActivitiesForCompany = useCallback(async (companyId) => {
    if (!companyId) return;
    setLoadingActivities(true);
    setActivitiesError('');
    try {
      const res = await fetch(`/api/companies?action=activities&companyId=${companyId}`, {
        headers: getAuthHeaders()
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load company activities.');
      setCompanyActivities(data.activities || []);
      setCompanyDetailMeta({
        associatedContacts: data.associatedContacts || [],
        associatedDeals: data.associatedDeals || [],
        lifecycleStage: data.lifecycleStage || '',
        leadStatus: data.leadStatus || '',
        lastContacted: data.lastContacted || null
      });
    } catch (err) {
      console.error('Failed to load company activities:', err);
      setActivitiesError(err.message || 'Failed to load company activities.');
    } finally {
      setLoadingActivities(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    if (selectedCompany && selectedCompany.id) {
      const companyId = selectedCompany.id;
      const timer = setTimeout(() => {
        fetchActivitiesForCompany(companyId);
      }, 0);
      return () => clearTimeout(timer);
    }
    const timer = setTimeout(() => {
      setCompanyActivities([]);
      setCompanyDetailMeta(null);
      setCompanyModalTab('about');
      setActivitySearchQuery('');
      setActivityTypeFilter('ALL');
    }, 0);
    return () => clearTimeout(timer);
  }, [selectedCompany, fetchActivitiesForCompany]);

  const activityCounts = useMemo(() => {
    const counts = { task: 0, note: 0, email: 0, call: 0, meeting: 0, created: 0 };
    for (const a of companyActivities) {
      if (counts[a.type] !== undefined) {
        counts[a.type]++;
      }
    }
    return counts;
  }, [companyActivities]);

  const filteredActivities = useMemo(() => {
    return companyActivities.filter(act => {
      if (activityTypeFilter !== 'ALL' && act.type !== activityTypeFilter) {
        return false;
      }
      if (activitySearchQuery.trim()) {
        const q = activitySearchQuery.toLowerCase();
        const titleMatch = (act.title || '').toLowerCase().includes(q);
        const bodyMatch = (act.body || '').toLowerCase().includes(q);
        const authorMatch = (act.authorName || act.creatorName || '').toLowerCase().includes(q);
        return titleMatch || bodyMatch || authorMatch;
      }
      return true;
    });
  }, [companyActivities, activityTypeFilter, activitySearchQuery]);

  // Real-time duplicate detection
  const typedName = (newCompanyData.name || '').trim().toLowerCase();
  const typedDomain = (newCompanyData.domain || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/.*$/, '');

  const exactMatchingDomainCompany = useMemo(() => {
    if (!typedDomain || typedDomain.length < 3) return null;
    return companies.find(c => {
      const cDomain = (c.domain || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//i, '')
        .replace(/^www\./i, '')
        .replace(/\/.*$/, '');
      return cDomain === typedDomain;
    }) || null;
  }, [companies, typedDomain]);

  const exactMatchingNameCompany = useMemo(() => {
    if (!typedName || typedName.length < 2) return null;
    return companies.find(c => {
      const cName = (c.name || '').trim().toLowerCase();
      return cName === typedName;
    }) || null;
  }, [companies, typedName]);

  const exactMatchingCompany = exactMatchingDomainCompany || exactMatchingNameCompany;

  const handleStartEdit = (c) => {
    setEditingCompany(c);
    setEditCompanyData({
      name: c.name || '',
      domain: c.domain && c.domain !== '—' ? c.domain : '',
      hubspot_owner_id: c.hubspot_owner_id || '',
      industry: c.industry || '',
      type: c.type || '',
      city: c.city || '',
      state: c.state || '',
      zip: c.zip || '',
      numberofemployees: c.numberofemployees || '',
      annualrevenue: c.annualrevenue || '',
      timezone: c.timezone || '',
      description: c.description || '',
      linkedin_company_page: c.linkedin_company_page || '',
    });
    setActionError('');
    setActionSuccess('');
  };

  const handleSaveCompanyEdit = async (e) => {
    e.preventDefault();
    if (!editingCompany || (!editCompanyData.name.trim() && !editCompanyData.domain.trim())) return;

    setIsSubmitting(true);
    setActionError('');
    setActionSuccess('');

    try {
      const res = await fetch('/api/companies', {
        method: 'PUT',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          id: editingCompany.id,
          name: editCompanyData.name.trim(),
          domain: editCompanyData.domain.trim(),
          hubspot_owner_id: editCompanyData.hubspot_owner_id || '',
          industry: editCompanyData.industry || '',
          type: editCompanyData.type || '',
          city: editCompanyData.city.trim(),
          state: editCompanyData.state.trim(),
          zip: editCompanyData.zip.trim(),
          numberofemployees: editCompanyData.numberofemployees,
          annualrevenue: editCompanyData.annualrevenue,
          timezone: editCompanyData.timezone.trim(),
          description: editCompanyData.description.trim(),
          linkedin_company_page: editCompanyData.linkedin_company_page.trim(),
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to update company in HubSpot.');
      }

      setActionSuccess('Company updated successfully in HubSpot CRM!');
      setTimeout(() => {
        setEditingCompany(null);
        setActionSuccess('');
        if (onRefreshCompanies) onRefreshCompanies();
      }, 1200);
    } catch (err) {
      setActionError(err.message || 'Error updating company.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDeleteCompany = async () => {
    if (!deletingCompany) return;

    setIsSubmitting(true);
    setActionError('');
    setActionSuccess('');

    try {
      const res = await fetch(`/api/companies?id=${deletingCompany.id}`, {
        method: 'DELETE',
        headers: getAuthHeaders()
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || data.message || 'Failed to delete company from HubSpot.');
      }

      if (onCompanyDeleted) onCompanyDeleted(deletingCompany.id);
      setActionSuccess('Company deleted successfully!');
      setTimeout(() => {
        setDeletingCompany(null);
        setActionSuccess('');
        if (onRefreshCompanies) onRefreshCompanies();
      }, 400);
    } catch (err) {
      setActionError(err.message || 'Error deleting company.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Available filters & counts dynamically computed from companies
  const filterStats = useMemo(() => {
    const stats = {
      sources: { ALL: companies.length, 'Bridge Portal': 0, 'HubSpot Direct': 0 },
      industries: {},
      types: {},
      domains: { ALL: companies.length, WITH_DOMAIN: 0, NO_DOMAIN: 0 },
      owners: { ALL: companies.length, UNASSIGNED: 0 }
    };

    for (const c of companies) {
      // Source
      const src = getNormalizedSource(c.lead_source, c.created_by);
      stats.sources[src] = (stats.sources[src] || 0) + 1;

      // Industry
      if (c.industry) {
        stats.industries[c.industry] = (stats.industries[c.industry] || 0) + 1;
      }

      // Type
      if (c.type) {
        stats.types[c.type] = (stats.types[c.type] || 0) + 1;
      }

      // Domain
      const hasDomain = Boolean(c.domain && c.domain !== '—');
      if (hasDomain) stats.domains.WITH_DOMAIN++;
      else stats.domains.NO_DOMAIN++;

      // Owner
      if (!c.hubspot_owner_id) {
        stats.owners.UNASSIGNED++;
      } else {
        stats.owners[c.hubspot_owner_id] = (stats.owners[c.hubspot_owner_id] || 0) + 1;
      }
    }

    return stats;
  }, [companies]);

  // List of industries actually present or in companyIndustries
  const availableIndustriesList = useMemo(() => {
    const presentKeys = Object.keys(filterStats.industries);
    const map = new Map();
    for (const ind of companyIndustries) {
      if (ind.value) map.set(ind.value.toUpperCase(), ind.label);
    }

    if (presentKeys.length === 0) {
      return companyIndustries
        .filter(i => i.value)
        .map(i => ({ value: i.value, label: i.label, count: 0 }));
    }

    return presentKeys.map(k => {
      const upper = k.toUpperCase();
      const label = map.get(upper) || k.replace(/_/g, ' ');
      return {
        value: k,
        label,
        count: filterStats.industries[k] || 0
      };
    }).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  }, [filterStats.industries, companyIndustries]);

  // List of company types
  const availableTypesList = useMemo(() => {
    const presentKeys = Object.keys(filterStats.types);
    const map = new Map();
    for (const t of companyTypes) {
      if (t.value) map.set(t.value.toUpperCase(), t.label);
    }
    if (presentKeys.length === 0) {
      return companyTypes
        .filter(t => t.value)
        .map(t => ({ value: t.value, label: t.label, count: 0 }));
    }
    return presentKeys.map(k => {
      const upper = k.toUpperCase();
      const label = map.get(upper) || k;
      return {
        value: k,
        label,
        count: filterStats.types[k] || 0
      };
    }).sort((a, b) => b.count - a.count);
  }, [filterStats.types, companyTypes]);

  // Authentic Sources list
  const availableSourcesList = useMemo(() => {
    const defaultSources = ['Bridge Portal', 'HubSpot Direct'];
    const set = new Set(defaultSources);
    for (const k of Object.keys(filterStats.sources)) {
      if (k !== 'ALL' && filterStats.sources[k] > 0) {
        set.add(k);
      }
    }
    return Array.from(set).map(s => ({
      value: s,
      label: s === 'Bridge Portal' ? 'Bridge Portal' : (s === 'HubSpot Direct' ? 'HubSpot Direct' : s),
      count: filterStats.sources[s] || 0
    }));
  }, [filterStats.sources]);

  const getOwnerName = (ownerId) => {
    if (!ownerId) return 'No owner';
    const found = owners.find(o => String(o.id) === String(ownerId));
    if (found) {
      return found.name || `${found.firstName || ''} ${found.lastName || ''}`.trim() || found.email || 'HubSpot Owner';
    }
    return `Owner #${ownerId}`;
  };

  const getIndustryLabel = (indVal) => {
    if (!indVal) return '—';
    const found = companyIndustries.find(i => (i.value || '').toUpperCase() === String(indVal).toUpperCase());
    if (found) return found.label;
    return String(indVal).replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  };

  const getTypeLabel = (typeVal) => {
    if (!typeVal) return '—';
    const found = companyTypes.find(t => (t.value || '').toUpperCase() === String(typeVal).toUpperCase());
    if (found) return found.label;
    return String(typeVal).replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  };

  const effectiveSearch = searchQuery.trim() !== '' ? searchQuery : (globalSearchQuery || '');

  const isFiltered =
    effectiveSearch.trim() !== '' ||
    selectedSourceFilter !== 'ALL' ||
    selectedIndustryFilter !== 'ALL' ||
    selectedTypeFilter !== 'ALL' ||
    selectedDomainFilter !== 'ALL' ||
    selectedOwnerFilter !== 'ALL' ||
    sortBy !== 'newest';

  const handleClearAllFilters = () => {
    setSearchQuery('');
    setSelectedSourceFilter('ALL');
    setSelectedIndustryFilter('ALL');
    setSelectedTypeFilter('ALL');
    setSelectedDomainFilter('ALL');
    setSelectedOwnerFilter('ALL');
    setSortBy('newest');
    setCurrentPage(1);
  };

  const filteredCompanies = useMemo(() => {
    let list = companies.filter((c) => {
      const q = effectiveSearch.toLowerCase().trim();
      const matchesQuery =
        !q ||
        (c.name && c.name.toLowerCase().includes(q)) ||
        (c.domain && c.domain.toLowerCase().includes(q)) ||
        (c.industry && c.industry.toLowerCase().includes(q)) ||
        (c.city && c.city.toLowerCase().includes(q)) ||
        (c.state && c.state.toLowerCase().includes(q));

      const matchesSource =
        selectedSourceFilter === 'ALL' ||
        getNormalizedSource(c.lead_source, c.created_by) === selectedSourceFilter;

      const matchesIndustry =
        selectedIndustryFilter === 'ALL' ||
        (c.industry || '').toUpperCase() === selectedIndustryFilter.toUpperCase();

      const matchesType =
        selectedTypeFilter === 'ALL' ||
        (c.type || '').toUpperCase() === selectedTypeFilter.toUpperCase();

      const hasDomain = Boolean(c.domain && c.domain !== '—');
      const matchesDomain =
        selectedDomainFilter === 'ALL' ||
        (selectedDomainFilter === 'WITH_DOMAIN' && hasDomain) ||
        (selectedDomainFilter === 'NO_DOMAIN' && !hasDomain);

      const matchesOwner =
        selectedOwnerFilter === 'ALL' ||
        (selectedOwnerFilter === 'UNASSIGNED' && (!c.hubspot_owner_id || c.hubspot_owner_id === '')) ||
        String(c.hubspot_owner_id) === String(selectedOwnerFilter);

      return (
        matchesQuery &&
        matchesSource &&
        matchesIndustry &&
        matchesType &&
        matchesDomain &&
        matchesOwner
      );
    });

    list = [...list].sort((a, b) => {
      if (sortBy === 'newest') {
        return new Date(b.createdate || 0) - new Date(a.createdate || 0);
      }
      if (sortBy === 'oldest') {
        return new Date(a.createdate || 0) - new Date(b.createdate || 0);
      }
      if (sortBy === 'name_asc') {
        return (a.name || '').localeCompare(b.name || '');
      }
      if (sortBy === 'name_desc') {
        return (b.name || '').localeCompare(a.name || '');
      }
      return 0;
    });

    return list;
  }, [
    companies,
    effectiveSearch,
    selectedSourceFilter,
    selectedIndustryFilter,
    selectedTypeFilter,
    selectedDomainFilter,
    selectedOwnerFilter,
    sortBy
  ]);

  const totalPages = Math.ceil(filteredCompanies.length / pageSize) || 1;
  const paginatedCompanies = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCompanies.slice(start, start + pageSize);
  }, [filteredCompanies, currentPage, pageSize]);

  const handleCopyDomain = (domain, id) => {
    navigator.clipboard.writeText(domain);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleCreateCompanySubmit = async (e, addAnother = false) => {
    if (e) e.preventDefault();
    if (!newCompanyData.name.trim() && !newCompanyData.domain.trim()) {
      setCreateErrorMsg('Company name or domain name is required.');
      return;
    }

    if (exactMatchingCompany) {
      setCreateErrorMsg(`A company with this ${exactMatchingDomainCompany ? 'domain' : 'name'} already exists in HubSpot CRM (${exactMatchingCompany.name}, ID #${exactMatchingCompany.id}). Duplicate creation is blocked.`);
      return;
    }

    setIsSubmitting(true);
    setCreateErrorMsg('');
    setSuccessMsg('');

    try {
      const res = await fetch('/api/companies', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          domain: newCompanyData.domain.trim(),
          name: newCompanyData.name.trim(),
          hubspot_owner_id: newCompanyData.hubspot_owner_id || '',
          industry: newCompanyData.industry || '',
          type: newCompanyData.type || '',
          city: newCompanyData.city.trim(),
          state: newCompanyData.state.trim(),
          zip: newCompanyData.zip.trim(),
          numberofemployees: newCompanyData.numberofemployees,
          annualrevenue: newCompanyData.annualrevenue,
          timezone: newCompanyData.timezone.trim(),
          description: newCompanyData.description.trim(),
          linkedin_company_page: newCompanyData.linkedin_company_page.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 409) {
          throw new Error(data.error || 'A company with this domain or name already exists in HubSpot CRM.');
        }
        throw new Error(data.error || data.message || `Failed to create company (HTTP ${res.status})`);
      }

      setSuccessMsg('Company created successfully in HubSpot CRM!');
      if (data.formattedCompany && onCompanyCreated) {
        onCompanyCreated(data.formattedCompany);
      } else if (onRefreshCompanies) {
        onRefreshCompanies();
      }

      if (addAnother) {
        setNewCompanyData(initialCompanyForm);
        setTimeout(() => {
          setSuccessMsg('');
        }, 1800);
      } else {
        setTimeout(() => {
          setSuccessMsg('');
          setCreateErrorMsg('');
          setShowCreateModal(false);
          setNewCompanyData(initialCompanyForm);
        }, 400);
      }
    } catch (err) {
      setCreateErrorMsg(err.message || 'Something went wrong creating the company.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-3.5 animate-fade-in font-sans flex flex-col h-full min-h-0">
      {/* Controls Bar */}
      <div className="bg-white p-3.5 sm:px-5 sm:py-3 rounded-2xl border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] space-y-2.5 shrink-0">
        {/* Row 1: Search + Primary Actions */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search companies by name, domain, city..."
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
            <TableSettingsButton
              onClick={() => setIsSettingsOpen(true)}
              visibleCount={visibleColumns.length}
              totalCount={COMPANY_TABLE_COLUMNS.length}
            />
            {canCreate && (
              <button
                onClick={() => setShowCreateModal(true)}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#F7941D] to-[#EE3124] hover:from-[#e58312] hover:to-[#d82417] text-white text-xs font-bold transition-all shadow-md shadow-orange-600/20 flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create HubSpot Company</span>
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Filter Dropdowns */}
        <div className="flex flex-wrap items-center gap-2 pt-2.5 border-t border-slate-100">

          {/* 1. Source Filter (Authentic sources with live counts) */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs shadow-inner">
            <Tag className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={selectedSourceFilter}
              onChange={(e) => {
                setSelectedSourceFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer pr-1"
            >
              <option value="ALL">All Sources ({companies.length})</option>
              {availableSourcesList.map(s => (
                <option key={s.value} value={s.value}>
                  {s.label} ({s.count})
                </option>
              ))}
            </select>
          </div>

          {/* 2. Industry Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs shadow-inner">
            <Building2 className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={selectedIndustryFilter}
              onChange={(e) => {
                setSelectedIndustryFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer pr-1 max-w-[150px] truncate"
            >
              <option value="ALL">All Industries</option>
              {availableIndustriesList.map(ind => (
                <option key={ind.value} value={ind.value}>
                  {ind.label} {ind.count > 0 ? `(${ind.count})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* 3. Company Type Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs shadow-inner">
            <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={selectedTypeFilter}
              onChange={(e) => {
                setSelectedTypeFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer pr-1"
            >
              <option value="ALL">All Types</option>
              {availableTypesList.map(t => (
                <option key={t.value} value={t.value}>
                  {t.label} {t.count > 0 ? `(${t.count})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* 4. Domain Status Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs shadow-inner">
            <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={selectedDomainFilter}
              onChange={(e) => {
                setSelectedDomainFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer pr-1"
            >
              <option value="ALL">All Domains</option>
              <option value="WITH_DOMAIN">Has Domain ({filterStats.domains.WITH_DOMAIN})</option>
              <option value="NO_DOMAIN">Missing Domain ({filterStats.domains.NO_DOMAIN})</option>
            </select>
          </div>

          {/* 5. Company Owner Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs shadow-inner">
            <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={selectedOwnerFilter}
              onChange={(e) => {
                setSelectedOwnerFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer pr-1 max-w-[140px] truncate"
            >
              <option value="ALL">All Owners</option>
              <option value="UNASSIGNED">Unassigned ({filterStats.owners.UNASSIGNED})</option>
              {owners.map(o => (
                <option key={o.id} value={o.id}>
                  {o.name || o.email} {filterStats.owners[o.id] ? `(${filterStats.owners[o.id]})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* 6. Sort By Filter */}
          <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200/80 rounded-xl px-2.5 py-1.5 text-xs shadow-inner">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <select
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setCurrentPage(1);
              }}
              className="bg-transparent text-slate-800 font-extrabold focus:outline-none cursor-pointer pr-1"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="name_asc">Name (A-Z)</option>
              <option value="name_desc">Name (Z-A)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Active Filters Bar */}
      {isFiltered && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs shrink-0 animate-fade-in">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-extrabold text-slate-700 mr-1">
              Showing <span className="text-[#EE3124] font-black">{filteredCompanies.length.toLocaleString()}</span> of {companies.length.toLocaleString()} companies:
            </span>
            {searchQuery && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-slate-800 font-bold text-[11px] shadow-2xs">
                <span>&quot;{searchQuery}&quot;</span>
                <button type="button" onClick={() => setSearchQuery('')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {selectedSourceFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-bold text-[11px] shadow-2xs">
                <span>Source: {selectedSourceFilter}</span>
                <button type="button" onClick={() => setSelectedSourceFilter('ALL')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {selectedIndustryFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-800 font-bold text-[11px] shadow-2xs">
                <span>Industry: {selectedIndustryFilter.replace(/_/g, ' ')}</span>
                <button type="button" onClick={() => setSelectedIndustryFilter('ALL')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {selectedTypeFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold text-[11px] shadow-2xs">
                <span>Type: {selectedTypeFilter}</span>
                <button type="button" onClick={() => setSelectedTypeFilter('ALL')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {selectedDomainFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-[11px] shadow-2xs">
                <span>{selectedDomainFilter === 'WITH_DOMAIN' ? 'Has Domain' : 'Missing Domain'}</span>
                <button type="button" onClick={() => setSelectedDomainFilter('ALL')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {selectedOwnerFilter !== 'ALL' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-50 border border-purple-200 text-purple-800 font-bold text-[11px] shadow-2xs">
                <span>Owner: {selectedOwnerFilter === 'UNASSIGNED' ? 'Unassigned' : getOwnerName(selectedOwnerFilter)}</span>
                <button type="button" onClick={() => setSelectedOwnerFilter('ALL')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
            {sortBy !== 'newest' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-slate-800 font-bold text-[11px] shadow-2xs">
                <span>Sorted: {sortBy === 'oldest' ? 'Oldest' : (sortBy === 'name_asc' ? 'A-Z' : 'Z-A')}</span>
                <button type="button" onClick={() => setSortBy('newest')} className="hover:text-rose-600 cursor-pointer">
                  <X className="w-3 h-3" />
                </button>
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={handleClearAllFilters}
            className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#EE3124] hover:underline cursor-pointer ml-auto"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset filters</span>
          </button>
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.02)] overflow-hidden flex flex-col flex-1 min-h-0">
        {loading && (
          <div className="p-12 text-center text-slate-500 space-y-3">
            <div className="w-8 h-8 border-4 border-[#EE3124] border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-xs font-semibold">Loading companies from HubSpot CRM...</p>
          </div>
        )}

        {error && !loading && (
          <div className="p-8 text-center text-red-600 bg-red-50 border border-red-200 rounded-2xl m-4 space-y-2">
            <p className="text-sm font-bold">Failed to load companies: {error}</p>
          </div>
        )}

        {!loading && !error && filteredCompanies.length === 0 && (
          <div className="p-12 text-center text-slate-400 space-y-3">
            <Building2 className="w-10 h-10 text-slate-300 mx-auto" />
            <p className="text-sm font-bold text-slate-700">No HubSpot companies found</p>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              {isFiltered
                ? 'No companies match the selected filter criteria. Try adjusting your search query or resetting filters.'
                : 'Create a new company or submit a contact with company details.'}
            </p>
            {isFiltered ? (
              <button
                type="button"
                onClick={handleClearAllFilters}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold cursor-pointer"
              >
                Reset all filters
              </button>
            ) : (
              canCreate && (
                <button
                  onClick={() => setShowCreateModal(true)}
                  className="px-4 py-2 rounded-2xl bg-gradient-to-r from-[#F7941D] to-[#EE3124] text-white text-xs font-bold cursor-pointer"
                >
                  + Create First Company
                </button>
              )
            )}
          </div>
        )}

        {!loading && !error && filteredCompanies.length > 0 && (
          <>
            <div className="overflow-x-auto overflow-y-auto flex-1 min-h-0">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-50 z-10 text-[11px] font-extrabold uppercase tracking-wider text-slate-500 border-b border-slate-200/80">
                  <tr>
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
                  {paginatedCompanies.map((c) => {
                    const renderCompanyCell = (colId) => {
                      switch (colId) {
                        case 'company':
                          return (
                            <td key={colId} className="px-4 py-3.5 font-bold text-slate-900">
                              <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-orange-50 to-amber-50 text-[#EE3124] flex items-center justify-center shrink-0 border border-orange-100/80 shadow-2xs group-hover:scale-105 transition-transform">
                                  <Building2 className="w-4 h-4" />
                                </div>
                                <div className="min-w-0">
                                  <button
                                    onClick={() => { setSelectedCompany(c); setCompanyModalTab('about'); }}
                                    className="truncate max-w-[220px] font-extrabold text-left block text-slate-900 text-xs sm:text-sm hover:text-amber-600 transition-colors cursor-pointer"
                                    title="Click to view company details & activities"
                                  >
                                    {c.name || '—'}
                                  </button>
                                  <span className="text-[11px] text-slate-400 font-medium block truncate max-w-[200px]">
                                    {c.industry ? c.industry.replace(/_/g, ' ') : (c.city && c.state ? `${c.city}, ${c.state}` : (c.city || 'HubSpot Organization'))}
                                  </span>
                                </div>
                              </div>
                            </td>
                          );
                        case 'domain':
                          return (
                            <td key={colId} className="px-4 py-3.5 font-medium text-slate-600 whitespace-nowrap">
                              {c.domain && c.domain !== '—' ? (
                                <div className="flex items-center gap-1.5">
                                  <Globe className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                  <a
                                    href={c.domain.startsWith('http') ? c.domain : `https://${c.domain}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-[#EE3124] hover:underline font-mono text-xs font-bold truncate max-w-[170px]"
                                  >
                                    {c.domain}
                                  </a>
                                  <button
                                    onClick={() => handleCopyDomain(c.domain, c.id)}
                                    className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                                    title="Copy domain"
                                  >
                                    {copiedId === c.id ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-slate-400 font-mono text-xs">—</span>
                              )}
                            </td>
                          );
                        case 'source':
                          return (
                            <td key={colId} className="px-4 py-3.5 whitespace-nowrap">
                              {getSourceBadge(c.lead_source, c.created_by)}
                            </td>
                          );
                        case 'created_by':
                          return (
                            <td key={colId} className="px-4 py-3.5 whitespace-nowrap">
                              {getCreatorBadge(c.created_by)}
                            </td>
                          );
                        case 'createdate':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-slate-500 text-xs font-medium whitespace-nowrap">
                              {c.createdate ? (
                                <div className="space-y-0.5">
                                  <div className="font-semibold text-slate-700">{formatDate(c.createdate)}</div>
                                  <div className="text-[10px] text-slate-400">{formatTime(c.createdate)}</div>
                                </div>
                              ) : '—'}
                            </td>
                          );
                        case 'hubspot_owner_id': {
                          const ownerObj = owners.find(o => String(o.id) === String(c.hubspot_owner_id));
                          const ownerLabel = ownerObj
                            ? (ownerObj.name || `${ownerObj.firstName || ''} ${ownerObj.lastName || ''}`.trim() || ownerObj.email)
                            : (c.hubspot_owner_id ? `Owner #${c.hubspot_owner_id}` : 'No owner');
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              <span className={!ownerObj && !c.hubspot_owner_id ? 'text-slate-400 font-medium' : ''}>
                                {ownerLabel}
                              </span>
                            </td>
                          );
                        }
                        case 'industry':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              {c.industry ? c.industry.replace(/_/g, ' ') : <span className="text-slate-300">—</span>}
                            </td>
                          );
                        case 'type': {
                          const typeOpt = companyTypes.find(t => t.value === c.type);
                          const typeLabel = typeOpt?.label || c.type || '';
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
                              {typeLabel || <span className="text-slate-300">—</span>}
                            </td>
                          );
                        }
                        case 'location': {
                          const loc = [c.city, c.state].filter(Boolean).join(', ') || c.timezone || '';
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-medium text-slate-700 whitespace-nowrap">
                              {loc || <span className="text-slate-300">—</span>}
                            </td>
                          );
                        }
                        case 'numberofemployees':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-semibold text-slate-700 whitespace-nowrap font-mono">
                              {c.numberofemployees ? Number(c.numberofemployees).toLocaleString() : <span className="text-slate-300">—</span>}
                            </td>
                          );
                        case 'annualrevenue':
                          return (
                            <td key={colId} className="px-4 py-3.5 text-xs font-extrabold text-emerald-600 whitespace-nowrap font-mono">
                              {c.annualrevenue ? `$${Number(c.annualrevenue).toLocaleString()}` : <span className="text-slate-300">—</span>}
                            </td>
                          );
                        default:
                          return null;
                      }
                    };

                    return (
                    <tr key={c.id} className="hover:bg-slate-50/80 transition-colors group">
                      {visibleColumns.map(col => renderCompanyCell(col.id))}

                      <td className="px-4 py-3.5 text-right whitespace-nowrap sticky right-0 bg-white group-hover:bg-slate-50 z-10 shadow-[-6px_0_10px_-6px_rgba(15,23,42,0.08)]">
                        <div className="flex items-center justify-end">
                          <div className="inline-flex items-center gap-0.5 p-1 rounded-2xl bg-slate-100/80 border border-slate-200/80 shadow-2xs hover:bg-slate-100 hover:border-slate-300 transition-all duration-200">
                            <button
                              onClick={() => { setSelectedCompany(c); setCompanyModalTab('about'); }}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold text-slate-700 hover:text-amber-600 hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 group/btn cursor-pointer"
                              title="View Company Details"
                            >
                              <Eye className="w-3.5 h-3.5 text-slate-400 group-hover/btn:text-amber-600 transition-colors" />
                              <span>Details</span>
                            </button>

                            <div className="w-px h-3.5 bg-slate-200/80 my-auto" />
                            <button
                              onClick={() => { setSelectedCompany(c); setCompanyModalTab('activities'); }}
                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-xl text-xs font-bold text-slate-700 hover:text-[#EE3124] hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 group/btn cursor-pointer"
                              title="View Company Activities Timeline"
                            >
                              <Activity className="w-3.5 h-3.5 text-slate-400 group-hover/btn:text-[#EE3124] transition-colors" />
                              <span className="hidden xl:inline">Activity</span>
                            </button>

                            {canEdit && (
                              <>
                                <div className="w-px h-3.5 bg-slate-200/80 my-auto" />
                                <button
                                  onClick={() => handleStartEdit(c)}
                                  className="p-1 rounded-xl text-slate-500 hover:text-blue-600 hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 cursor-pointer"
                                  title="Edit Company"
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
                                    setDeletingCompany(c);
                                    setActionError('');
                                    setActionSuccess('');
                                  }}
                                  className="p-1 rounded-xl text-slate-500 hover:text-rose-600 hover:bg-white transition-all shadow-none hover:shadow-2xs active:scale-95 cursor-pointer"
                                  title="Delete Company"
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
                    {Math.min(currentPage * pageSize, filteredCompanies.length).toLocaleString()}
                  </span>{' '}
                  of <span className="font-bold text-slate-800">{filteredCompanies.length.toLocaleString()}</span>{' '}
                  {filteredCompanies.length !== companies.length ? (
                    <span>filtered companies <span className="text-slate-400 font-medium">({companies.length.toLocaleString()} total in CRM)</span></span>
                  ) : (
                    <span>companies</span>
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

      {/* Drawer to Create New Company - HubSpot CRM Form */}
      {showCreateModal && createPortal(
        <div className="fixed inset-0 z-[9999] overflow-hidden">
          {/* Backdrop overlay */}
          <div 
            onClick={() => {
              setShowCreateModal(false);
              setNewCompanyData(initialCompanyForm);
            }}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs transition-opacity animate-fade-in" 
          />

          {/* Right Slide-over Panel matching HubSpot */}
          <div className="fixed inset-y-0 right-0 w-full sm:max-w-xl md:max-w-[560px] bg-white shadow-2xl flex flex-col z-[10000] border-l border-slate-200 animate-slide-left">
            
            {/* Drawer Header */}
            <div className="px-6 py-4.5 border-b border-slate-200 flex items-center justify-between shrink-0 bg-white">
              <h2 className="font-bold text-lg sm:text-xl text-slate-900 tracking-tight">Create Company</h2>
              <button
                type="button"
                onClick={() => {
                  setShowCreateModal(false);
                  setNewCompanyData(initialCompanyForm);
                }}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Form Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5">
              {successMsg ? (
                <div className="p-4 rounded-2xl bg-emerald-50 text-emerald-800 font-bold text-xs flex items-center gap-2.5 border border-emerald-200 animate-fade-in">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              ) : (
                <form id="create-company-form" onSubmit={(e) => handleCreateCompanySubmit(e, false)} className="space-y-4 text-xs sm:text-sm">
                  {createErrorMsg && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 text-rose-800 font-bold text-xs border border-rose-200 flex items-start gap-2.5 animate-shake">
                      <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">{createErrorMsg}</span>
                    </div>
                  )}

                  {/* 1. Company Domain Name (Primary identifier in HubSpot) */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-bold text-slate-800">
                        Company domain name
                      </label>
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        placeholder=""
                        value={newCompanyData.domain}
                        onChange={(e) => setNewCompanyData({ ...newCompanyData, domain: e.target.value })}
                        className={`w-full px-3.5 py-2.5 bg-white border rounded-xl text-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 transition-all ${
                          exactMatchingDomainCompany 
                            ? 'border-amber-400 ring-2 ring-amber-400/20 bg-amber-50/30' 
                            : 'border-slate-300 focus:ring-[#00A389]/20 focus:border-[#00A389]'
                        }`}
                      />
                      {newCompanyData.domain && (
                        <Globe className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      )}
                    </div>

                    {/* Real-time duplicate domain warning card */}
                    {exactMatchingDomainCompany && (
                      <div className="mt-2.5 p-3.5 rounded-xl bg-amber-50/95 border border-amber-300 space-y-2.5 animate-fade-in shadow-2xs">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <div className="w-6 h-6 rounded-lg bg-amber-500 text-white flex items-center justify-center shrink-0">
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </div>
                            <div>
                              <span className="text-xs font-black text-amber-950 uppercase tracking-wide">
                                Domain Already Exists in HubSpot CRM
                              </span>
                              <p className="text-[11px] text-amber-800 font-medium">
                                Duplicate creation is blocked to protect CRM data integrity.
                              </p>
                            </div>
                          </div>
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-200/90 text-amber-950 border border-amber-400 shrink-0 font-mono">
                            ID #{exactMatchingDomainCompany.id}
                          </span>
                        </div>

                        <div className="bg-white/80 p-2.5 rounded-xl border border-amber-200/80 flex items-center justify-between gap-3">
                          <div className="text-xs text-slate-800 min-w-0">
                            <div className="font-extrabold truncate text-slate-900 flex items-center gap-2">
                              <span>{exactMatchingDomainCompany.name}</span>
                              {exactMatchingDomainCompany.type && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 font-bold border border-slate-200">
                                  {exactMatchingDomainCompany.type}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono truncate mt-0.5">
                              {exactMatchingDomainCompany.domain} {exactMatchingDomainCompany.createdate ? `• Created ${formatDate(exactMatchingDomainCompany.createdate)}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setShowCreateModal(false);
                              handleStartEdit(exactMatchingDomainCompany);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white text-xs font-bold transition-all shadow-2xs shrink-0 cursor-pointer flex items-center gap-1.5"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>View / Edit Existing</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 2. Company Name */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-xs font-bold text-slate-800">
                        Company name
                      </label>
                    </div>
                    <input
                      type="text"
                      placeholder=""
                      value={newCompanyData.name}
                      onChange={(e) => setNewCompanyData({ ...newCompanyData, name: e.target.value })}
                      className={`w-full px-3.5 py-2.5 bg-white border rounded-xl text-slate-900 text-xs sm:text-sm focus:outline-none focus:ring-2 transition-all ${
                        exactMatchingNameCompany && !exactMatchingDomainCompany
                          ? 'border-amber-400 ring-2 ring-amber-400/20 bg-amber-50/30' 
                          : 'border-slate-300 focus:ring-[#00A389]/20 focus:border-[#00A389]'
                      }`}
                    />

                    {exactMatchingNameCompany && !exactMatchingDomainCompany && (
                      <div className="mt-2 p-2.5 rounded-xl bg-amber-50 border border-amber-300 flex items-center justify-between text-xs animate-fade-in">
                        <span className="font-bold text-amber-900 flex items-center gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                          Company with name "{exactMatchingNameCompany.name}" already exists (ID #{exactMatchingNameCompany.id})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setShowCreateModal(false);
                            handleStartEdit(exactMatchingNameCompany);
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-200 hover:bg-amber-300 text-amber-950 font-bold text-[11px] shrink-0"
                        >
                          Edit Existing
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Progressive Disclosure Section (Locked/Overlay until Domain or Name is entered) */}
                  <div className="relative pt-1">
                    {/* Centered Overlay Prompt matching HubSpot Screenshot 1 */}
                    {!newCompanyData.domain.trim() && !newCompanyData.name.trim() && (
                      <div className="absolute inset-0 z-20 flex items-start justify-center pt-24 pointer-events-none select-none px-4">
                        <div className="text-center max-w-[280px]">
                          <p className="text-sm font-medium text-slate-500 leading-relaxed">
                            Start by entering a domain name, an account name, or both.
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Lower Fields: Company owner, Industry, Type, etc. */}
                    <div className={`space-y-4 transition-all duration-200 ${
                      !newCompanyData.domain.trim() && !newCompanyData.name.trim() 
                        ? 'opacity-25 pointer-events-none select-none' 
                        : 'opacity-100'
                    }`}>
                      {/* 3. Company Owner */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Company owner
                        </label>
                        <select
                          value={newCompanyData.hubspot_owner_id}
                          onChange={(e) => setNewCompanyData({ ...newCompanyData, hubspot_owner_id: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer text-xs sm:text-sm"
                        >
                          <option value="">Hub Dev</option>
                          {owners.map((o) => (
                            <option key={o.id} value={o.id}>
                              {o.name || `${o.firstName || ''} ${o.lastName || ''}`.trim() || o.email} {o.email ? `(${o.email})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* 4. Industry */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Industry
                        </label>
                        <select
                          value={newCompanyData.industry}
                          onChange={(e) => setNewCompanyData({ ...newCompanyData, industry: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer text-xs sm:text-sm"
                        >
                          {companyIndustries.map((ind) => (
                            <option key={ind.value} value={ind.value}>
                              {ind.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* 5. Type */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Type
                        </label>
                        <select
                          value={newCompanyData.type}
                          onChange={(e) => setNewCompanyData({ ...newCompanyData, type: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all cursor-pointer text-xs sm:text-sm"
                        >
                          {companyTypes.map((t) => (
                            <option key={t.value} value={t.value}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* 6. City */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          City
                        </label>
                        <input
                          type="text"
                          placeholder=""
                          value={newCompanyData.city}
                          onChange={(e) => setNewCompanyData({ ...newCompanyData, city: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                        />
                      </div>

                      {/* 7. State/Region */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          State/Region
                        </label>
                        <input
                          type="text"
                          placeholder=""
                          value={newCompanyData.state}
                          onChange={(e) => setNewCompanyData({ ...newCompanyData, state: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                        />
                      </div>

                      {/* 8. Postal code */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Postal code
                        </label>
                        <input
                          type="text"
                          placeholder=""
                          value={newCompanyData.zip}
                          onChange={(e) => setNewCompanyData({ ...newCompanyData, zip: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                        />
                      </div>

                      {/* 9. Number of employees */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Number of employees
                        </label>
                        <input
                          type="number"
                          placeholder=""
                          value={newCompanyData.numberofemployees}
                          onChange={(e) => setNewCompanyData({ ...newCompanyData, numberofemployees: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                        />
                      </div>

                      {/* 10. Annual revenue */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Annual revenue
                        </label>
                        <input
                          type="number"
                          placeholder=""
                          value={newCompanyData.annualrevenue}
                          onChange={(e) => setNewCompanyData({ ...newCompanyData, annualrevenue: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                        />
                      </div>

                      {/* 11. Time zone */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Time zone
                        </label>
                        <input
                          type="text"
                          placeholder=""
                          value={newCompanyData.timezone}
                          onChange={(e) => setNewCompanyData({ ...newCompanyData, timezone: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                        />
                      </div>

                      {/* 12. Description */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          Description
                        </label>
                        <textarea
                          rows={3}
                          placeholder=""
                          value={newCompanyData.description}
                          onChange={(e) => setNewCompanyData({ ...newCompanyData, description: e.target.value })}
                          className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all resize-y text-xs sm:text-sm"
                        />
                      </div>

                      {/* 13. LinkedIn company page */}
                      <div>
                        <label className="block text-xs font-bold text-slate-800 mb-1.5">
                          LinkedIn company page
                        </label>
                        <div className="relative">
                          <input
                            type="url"
                            placeholder=""
                            value={newCompanyData.linkedin_company_page}
                            onChange={(e) => setNewCompanyData({ ...newCompanyData, linkedin_company_page: e.target.value })}
                            className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] transition-all text-xs sm:text-sm"
                          />
                          <LinkedInIcon className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                    </div>
                  </div>
                </form>
              )}
            </div>

            {/* Fixed Drawer Footer matching HubSpot Screenshot 1 */}
            <div className="px-6 py-4 border-t border-slate-200 bg-white flex items-center gap-2.5 shrink-0">
              {(() => {
                const isPrimaryFilled = Boolean(newCompanyData.domain.trim() || newCompanyData.name.trim());
                const isBlocked = isSubmitting || Boolean(exactMatchingCompany) || !isPrimaryFilled;

                return (
                  <>
                    <button
                      type="submit"
                      form="create-company-form"
                      disabled={isBlocked}
                      className={`px-4 py-2 rounded-full text-xs font-bold transition-all ${
                        isBlocked
                          ? 'bg-[#f5f8fa] text-[#b0c1d4] border border-[#cbd6e2] cursor-not-allowed'
                          : 'bg-[#00A389] hover:bg-[#008f77] text-white shadow-xs cursor-pointer'
                      }`}
                    >
                      {isSubmitting ? 'Creating...' : exactMatchingCompany ? 'Duplicate Blocked' : 'Create'}
                    </button>

                    <button
                      type="button"
                      onClick={(e) => handleCreateCompanySubmit(e, true)}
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
                        setShowCreateModal(false);
                        setNewCompanyData(initialCompanyForm);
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

      {/* Edit Company Modal - Full 13 HubSpot Properties */}
      {editingCompany && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 sm:p-7 border border-slate-200/90 shadow-2xl space-y-5 my-auto max-h-[92vh] overflow-y-auto animate-modal-pop">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/10 text-amber-600 flex items-center justify-center border border-amber-500/20 shadow-2xs">
                  <Edit3 className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-extrabold text-lg text-slate-900 tracking-tight">Edit HubSpot Company</h3>
                    <span className="text-[10px] font-mono font-extrabold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                      ID #{editingCompany.id}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 font-medium">Update company properties directly in HubSpot CRM</p>
                </div>
              </div>
              <button
                onClick={() => setEditingCompany(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {actionSuccess ? (
              <div className="p-4 rounded-2xl bg-emerald-50 text-emerald-800 font-bold text-xs flex items-center gap-2.5 border border-emerald-200 animate-fade-in">
                <Check className="w-5 h-5 text-emerald-600 shrink-0" />
                <span>{actionSuccess}</span>
              </div>
            ) : (
              <form onSubmit={handleSaveCompanyEdit} className="space-y-4 text-xs sm:text-sm">
                {actionError && (
                  <div className="p-3.5 rounded-2xl bg-rose-50 text-rose-800 font-bold text-xs border border-rose-200 flex items-start gap-2.5 animate-shake">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{actionError}</span>
                  </div>
                )}

                {/* Domain & Name */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Company domain name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. acme.com"
                      value={editCompanyData.domain}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, domain: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 font-mono text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Company name <span className="text-[#EE3124]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Company Name"
                      value={editCompanyData.name}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, name: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all"
                    />
                  </div>
                </div>

                {/* Owner */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Company owner
                  </label>
                  <select
                    value={editCompanyData.hubspot_owner_id}
                    onChange={(e) => setEditCompanyData({ ...editCompanyData, hubspot_owner_id: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all cursor-pointer text-xs sm:text-sm"
                  >
                    <option value="">-- No Owner (Unassigned) --</option>
                    {owners.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name || `${o.firstName || ''} ${o.lastName || ''}`.trim() || o.email} {o.email ? `(${o.email})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Industry & Type */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Industry
                    </label>
                    <select
                      value={editCompanyData.industry}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, industry: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all cursor-pointer text-xs sm:text-sm"
                    >
                      {companyIndustries.map((ind) => (
                        <option key={ind.value} value={ind.value}>
                          {ind.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Type
                    </label>
                    <select
                      value={editCompanyData.type}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, type: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all cursor-pointer text-xs sm:text-sm"
                    >
                      {companyTypes.map((t) => (
                        <option key={t.value} value={t.value}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* City & State/Region */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      City
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. San Francisco"
                      value={editCompanyData.city}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, city: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      State/Region
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. California"
                      value={editCompanyData.state}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, state: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all"
                    />
                  </div>
                </div>

                {/* Postal Code & Time Zone */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Postal code
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. 94107"
                      value={editCompanyData.zip}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, zip: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Time zone
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. America/Los_Angeles or GMT+5:30"
                      value={editCompanyData.timezone}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, timezone: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all"
                    />
                  </div>
                </div>

                {/* Employees & Revenue */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Number of employees
                    </label>
                    <input
                      type="number"
                      placeholder="e.g. 50"
                      value={editCompanyData.numberofemployees}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, numberofemployees: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Annual revenue
                    </label>
                    <input
                      type="number"
                      placeholder="e.g. 5000000"
                      value={editCompanyData.annualrevenue}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, annualrevenue: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all"
                    />
                  </div>
                </div>

                {/* Description */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Description
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Brief description of company..."
                    value={editCompanyData.description}
                    onChange={(e) => setEditCompanyData({ ...editCompanyData, description: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all resize-y"
                  />
                </div>

                {/* LinkedIn */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    LinkedIn company page
                  </label>
                  <div className="relative">
                    <input
                      type="url"
                      placeholder="https://www.linkedin.com/company/acme"
                      value={editCompanyData.linkedin_company_page}
                      onChange={(e) => setEditCompanyData({ ...editCompanyData, linkedin_company_page: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#00A389]/20 focus:border-[#00A389] focus:bg-white transition-all"
                    />
                    <LinkedInIcon className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="pt-4 border-t border-slate-100 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditingCompany(null)}
                    className="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="px-5 py-2.5 rounded-2xl bg-[#00A389] hover:bg-[#008f77] text-white text-xs font-bold shadow-md shadow-[#00A389]/20 disabled:opacity-50 transition-all cursor-pointer"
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

      {/* Delete Company Modal */}
      {deletingCompany && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 border border-slate-200 shadow-2xl space-y-5 my-auto max-h-[85vh] overflow-y-auto animate-modal-pop">
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center border border-rose-200">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-base text-slate-900">Delete Company</h3>
                  <p className="text-xs text-slate-500 font-medium">Remove company from HubSpot CRM</p>
                </div>
              </div>
              <button
                onClick={() => setDeletingCompany(null)}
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
                  Are you sure you want to delete company <strong className="text-slate-900">{deletingCompany.name}</strong> from HubSpot CRM? This action cannot be undone.
                </p>

                <div className="pt-2 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDeletingCompany(null)}
                    className="px-4 py-2.5 rounded-2xl bg-slate-100 text-slate-700 font-bold text-xs hover:bg-slate-200 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleConfirmDeleteCompany}
                    disabled={isSubmitting}
                    className="px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-md shadow-rose-600/20 disabled:opacity-50"
                  >
                    {isSubmitting ? 'Deleting...' : 'Delete Company'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
      {/* Company Details & Activities Modal */}
      {selectedCompany && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 sm:p-6 bg-slate-950/40 backdrop-blur-sm animate-fade-in overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 border border-slate-200 shadow-2xl space-y-5 my-auto max-h-[90vh] overflow-y-auto animate-modal-pop">
            
            {/* Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-100">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-amber-500 to-orange-600 text-white font-black text-base flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
                  <Building2 className="w-5 h-5 text-white" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-extrabold text-base sm:text-lg text-slate-900 leading-tight truncate">
                    {selectedCompany.name || 'Unnamed Company'}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 mt-1">
                    <span className="text-xs text-slate-500 font-semibold">ID: #{selectedCompany.id}</span>
                    {companyDetailMeta?.lifecycleStage && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[10px] font-black uppercase tracking-wider bg-blue-100 text-blue-800 border border-blue-200">
                        {companyDetailMeta.lifecycleStage}
                      </span>
                    )}
                    {selectedCompany.domain && selectedCompany.domain !== '—' && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-slate-100 text-slate-800 border border-slate-200 font-mono">
                        <Globe className="w-3 h-3 text-slate-400" />
                        <span>{selectedCompany.domain}</span>
                      </span>
                    )}
                    {selectedCompany.industry && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                        {getIndustryLabel(selectedCompany.industry)}
                      </span>
                    )}
                    {selectedCompany.type && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                        {getTypeLabel(selectedCompany.type)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedCompany(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer shrink-0 ml-2"
                title="Close"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Top Navigation Tabs: About Company vs Company Activities */}
            <div className="flex items-center gap-1.5 p-1 bg-slate-100/90 rounded-2xl border border-slate-200/80">
              <button
                type="button"
                onClick={() => setCompanyModalTab('about')}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                  companyModalTab === 'about'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/70'
                    : 'text-slate-500 hover:text-slate-800 hover:bg-white/60'
                }`}
              >
                <FileText className="w-3.5 h-3.5 text-amber-500" />
                <span>About Company</span>
              </button>

              <button
                type="button"
                onClick={() => setCompanyModalTab('activities')}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                  companyModalTab === 'activities'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/70'
                    : 'text-slate-500 hover:text-slate-800 hover:bg-white/60'
                }`}
              >
                <Activity className="w-3.5 h-3.5 text-[#EE3124]" />
                <span>Company Activities</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                  companyModalTab === 'activities'
                    ? 'bg-orange-100 text-[#EE3124]'
                    : 'bg-slate-200 text-slate-600'
                }`}>
                  {loadingActivities ? '...' : companyActivities.length}
                </span>
              </button>
            </div>

            {/* Content Details: About Company View */}
            {companyModalTab === 'about' && (
              <div className="space-y-4 text-xs sm:text-sm">
                
                {/* 1. Key Information (Matching HubSpot CRM Left Panel) */}
                <div className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/80 space-y-2.5">
                  <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                    <span>Key Information</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                    <div className="p-2.5 bg-white rounded-xl border border-slate-200/70">
                      <div className="text-[10px] uppercase font-semibold text-slate-400 mb-0.5">Company Owner</div>
                      <div className="font-extrabold text-slate-900 truncate">
                        {getOwnerName(selectedCompany.hubspot_owner_id)}
                      </div>
                    </div>

                    <div className="p-2.5 bg-white rounded-xl border border-slate-200/70">
                      <div className="text-[10px] uppercase font-semibold text-slate-400 mb-0.5">Lifecycle Stage</div>
                      <div className="font-extrabold text-blue-700 capitalize">
                        {companyDetailMeta?.lifecycleStage || selectedCompany.lifecyclestage || 'Lead'}
                      </div>
                    </div>

                    <div className="p-2.5 bg-white rounded-xl border border-slate-200/70">
                      <div className="text-[10px] uppercase font-semibold text-slate-400 mb-0.5">Lead Status</div>
                      <div className="font-extrabold text-slate-700">
                        {companyDetailMeta?.leadStatus || selectedCompany.hs_lead_status || '—'}
                      </div>
                    </div>

                    <div className="p-2.5 bg-white rounded-xl border border-slate-200/70">
                      <div className="text-[10px] uppercase font-semibold text-slate-400 mb-0.5">Last Contacted</div>
                      <div className="font-bold text-slate-800 text-[11px] truncate">
                        {companyDetailMeta?.lastContacted ? (
                          `${formatShortDate(companyDetailMeta.lastContacted)} ${formatTime(companyDetailMeta.lastContacted)}`
                        ) : '—'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2. Associated Contacts (Matching HubSpot CRM Right Panel Contacts) */}
                <div className="p-3.5 rounded-2xl bg-gradient-to-r from-blue-50/60 via-indigo-50/30 to-slate-50 border border-blue-200/80 space-y-2.5">
                  <div className="flex items-center justify-between text-blue-800">
                    <div className="text-[10px] uppercase font-black tracking-wider flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-blue-600" />
                      <span>Associated Contacts ({(companyDetailMeta?.associatedContacts || []).length})</span>
                    </div>
                    <span className="text-[10px] text-blue-600 font-medium">HubSpot CRM Links</span>
                  </div>

                  {loadingActivities ? (
                    <div className="py-4 text-center text-slate-400 text-xs">Loading associated contacts...</div>
                  ) : (companyDetailMeta?.associatedContacts || []).length === 0 ? (
                    <div className="p-3 bg-white/80 rounded-xl border border-blue-100 text-center text-xs text-slate-500 font-medium">
                      No contacts associated with this company in HubSpot CRM.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {companyDetailMeta.associatedContacts.map((ct) => (
                        <div key={ct.id} className="p-3 rounded-xl bg-white border border-blue-100 shadow-2xs space-y-1 hover:border-blue-300 transition-all">
                          <div className="flex items-start justify-between gap-1.5">
                            <div className="min-w-0">
                              <div className="font-extrabold text-xs text-slate-900 truncate">{ct.name}</div>
                              {ct.jobTitle && (
                                <div className="text-[11px] text-slate-500 truncate">{ct.jobTitle}</div>
                              )}
                            </div>
                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-blue-100 text-blue-800 shrink-0">
                              #{ct.id}
                            </span>
                          </div>

                          {ct.email && (
                            <div className="flex items-center gap-1 pt-1 text-[11px] text-slate-600 truncate font-mono">
                              <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                              <a href={`mailto:${ct.email}`} className="text-blue-600 hover:underline truncate">
                                {ct.email}
                              </a>
                            </div>
                          )}

                          {ct.phone && (
                            <div className="flex items-center gap-1 text-[11px] text-slate-600 font-mono">
                              <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                              <span>{ct.phone}</span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3. Associated Deals (Matching HubSpot CRM Right Panel Deals) */}
                <div className="p-3.5 rounded-2xl bg-gradient-to-r from-purple-50/60 via-pink-50/30 to-slate-50 border border-purple-200/80 space-y-2.5">
                  <div className="flex items-center justify-between text-purple-800">
                    <div className="text-[10px] uppercase font-black tracking-wider flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-purple-600" />
                      <span>Associated Deals ({(companyDetailMeta?.associatedDeals || []).length})</span>
                    </div>
                    <span className="text-[10px] text-purple-600 font-medium">Revenue Opportunities</span>
                  </div>

                  {(companyDetailMeta?.associatedDeals || []).length === 0 ? (
                    <div className="p-3 bg-white/80 rounded-xl border border-purple-100 text-center text-xs text-slate-500 font-medium">
                      No active revenue opportunities or deals currently associated with this company in HubSpot CRM.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {companyDetailMeta.associatedDeals.map((dl) => (
                        <div key={dl.id} className="p-3 rounded-xl bg-white border border-purple-100 shadow-2xs space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="font-extrabold text-xs text-slate-900 truncate">{dl.name}</span>
                            <span className="text-xs font-black text-emerald-700 font-mono">${dl.amount.toLocaleString()}</span>
                          </div>
                          <div className="flex items-center gap-2 text-[10px] text-slate-500">
                            <span>Stage: {dl.stage || 'In Discussion'}</span>
                            <span>•</span>
                            <span>ID: #{dl.id}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 4. Domain & Website Banner */}
                <div className="p-3.5 rounded-2xl bg-gradient-to-r from-orange-50/70 via-amber-50/40 to-slate-50 border border-orange-200/80 space-y-2">
                  <div className="text-[10px] uppercase font-bold text-orange-700 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-orange-600" />
                      <span>Company Website & Domain</span>
                    </div>
                    {selectedCompany.domain && selectedCompany.domain !== '—' && (
                      <button
                        onClick={() => handleCopyDomain(selectedCompany.domain, selectedCompany.id)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 bg-white/80 hover:bg-white px-2 py-0.5 rounded-lg border border-slate-200 shadow-2xs transition-all cursor-pointer"
                        title="Copy domain"
                      >
                        {copiedId === selectedCompany.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3 text-slate-400" />}
                        <span>{copiedId === selectedCompany.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-mono font-black text-slate-900 text-sm">
                      {selectedCompany.domain && selectedCompany.domain !== '—' ? selectedCompany.domain : 'No website domain configured'}
                    </div>

                    <div className="flex items-center gap-2">
                      {selectedCompany.domain && selectedCompany.domain !== '—' && (
                        <a
                          href={selectedCompany.domain.startsWith('http') ? selectedCompany.domain : `https://${selectedCompany.domain}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-bold text-[#EE3124] bg-white hover:bg-orange-50 border border-orange-200 shadow-2xs transition-all"
                        >
                          <span>Visit Website</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}

                      {selectedCompany.linkedin_company_page && (
                        <a
                          href={selectedCompany.linkedin_company_page.startsWith('http') ? selectedCompany.linkedin_company_page : `https://${selectedCompany.linkedin_company_page}`}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-bold text-[#0A66C2] bg-white hover:bg-blue-50 border border-blue-200 shadow-2xs transition-all"
                          title="View LinkedIn Page"
                        >
                          <LinkedInIcon className="w-3.5 h-3.5" />
                          <span>LinkedIn</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>

                {/* 5. Company Size & Revenue */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <DollarSign className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Annual Revenue</span>
                    </div>
                    <div className="font-black text-slate-900 text-base font-mono">
                      {selectedCompany.annualrevenue ? `$${Number(selectedCompany.annualrevenue).toLocaleString()}` : '—'}
                    </div>
                    <div className="text-[10px] text-slate-400 font-medium">Reported in CRM</div>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5 text-blue-500" />
                      <span>Number of Employees</span>
                    </div>
                    <div className="font-extrabold text-slate-900 text-sm">
                      {selectedCompany.numberofemployees ? Number(selectedCompany.numberofemployees).toLocaleString() : '—'}
                    </div>
                    <div className="text-[10px] text-slate-400 font-medium">Workforce size</div>
                  </div>
                </div>

                {/* 6. Industry & Company Type */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-amber-500" />
                      <span>Industry</span>
                    </div>
                    <div className="font-extrabold text-slate-900">
                      {getIndustryLabel(selectedCompany.industry)}
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Company Type</span>
                    </div>
                    <div className="font-extrabold text-slate-900">
                      {getTypeLabel(selectedCompany.type)}
                    </div>
                  </div>
                </div>

                {/* 7. Location & Timezone */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-rose-500" />
                      <span>Location</span>
                    </div>
                    <div className="font-extrabold text-slate-900 truncate">
                      {[selectedCompany.city, selectedCompany.state, selectedCompany.zip].filter(Boolean).join(', ') || '—'}
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Timezone</span>
                    </div>
                    <div className="font-extrabold text-slate-900">
                      {selectedCompany.timezone || '—'}
                    </div>
                  </div>
                </div>

                {/* 8. Lead Source & Created By */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-amber-500" />
                      <span>Lead Source</span>
                    </div>
                    <div>
                      {getSourceBadge(selectedCompany.lead_source, selectedCompany.created_by)}
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Created By / Ingestion</span>
                    </div>
                    <div>
                      {getCreatorBadge(selectedCompany.created_by)}
                    </div>
                  </div>
                </div>

                {/* Created Date & Time */}
                {selectedCompany.createdate && (
                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center justify-between">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-slate-500" />
                      <span>Created Date & Time</span>
                    </div>
                    <div className="text-xs font-bold text-slate-700">
                      {formatDateTime(selectedCompany.createdate)}
                    </div>
                  </div>
                )}

                {/* Description / Notes if any */}
                {selectedCompany.description && (
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
                    <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-400" />
                      <span>Description / Notes</span>
                    </div>
                    <div className="text-xs text-slate-800 whitespace-pre-wrap leading-relaxed max-h-32 overflow-y-auto font-sans p-2.5 bg-white rounded-xl border border-slate-200/80 font-medium">
                      {selectedCompany.description}
                    </div>
                  </div>
                )}

              </div>
            )}

            {/* Content Details: Company Activities Tab View */}
            {companyModalTab === 'activities' && (
              <div className="space-y-4 text-xs sm:text-sm">
                
                {/* Search & Filter Bar */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search activities, emails, notes, tasks..."
                      value={activitySearchQuery}
                      onChange={(e) => setActivitySearchQuery(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[#EE3124]/20 focus:border-[#EE3124] transition-all"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 self-end sm:self-auto">
                    <button
                      type="button"
                      disabled={loadingActivities}
                      onClick={() => fetchActivitiesForCompany(selectedCompany.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                      title="Refresh real-time activities from HubSpot CRM"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${loadingActivities ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                  </div>
                </div>

                {/* Sub-Filters Matching HubSpot CRM */}
                <div className="flex flex-wrap items-center gap-1.5 pb-2 border-b border-slate-100">
                  <button
                    type="button"
                    onClick={() => setActivityTypeFilter('ALL')}
                    className={`px-3 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                      activityTypeFilter === 'ALL'
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    All activities ({companyActivities.length})
                  </button>

                  <button
                    type="button"
                    onClick={() => setActivityTypeFilter('email')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                      activityTypeFilter === 'email'
                        ? 'bg-purple-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <Mail className="w-3 h-3" />
                    <span>Emails ({activityCounts.email || 0})</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActivityTypeFilter('task')}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                      activityTypeFilter === 'task'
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
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                      activityTypeFilter === 'note'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    <MessageSquare className="w-3 h-3" />
                    <span>Notes ({activityCounts.note || 0})</span>
                  </button>

                  {activityCounts.call > 0 && (
                    <button
                      type="button"
                      onClick={() => setActivityTypeFilter('call')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                        activityTypeFilter === 'call'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <Phone className="w-3 h-3" />
                      <span>Calls ({activityCounts.call})</span>
                    </button>
                  )}

                  {activityCounts.meeting > 0 && (
                    <button
                      type="button"
                      onClick={() => setActivityTypeFilter('meeting')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold text-xs transition-all cursor-pointer ${
                        activityTypeFilter === 'meeting'
                          ? 'bg-teal-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      <Calendar className="w-3 h-3" />
                      <span>Meetings ({activityCounts.meeting})</span>
                    </button>
                  )}
                </div>

                {/* Loading / Error States */}
                {loadingActivities && (
                  <div className="py-12 flex flex-col items-center justify-center gap-2.5 text-slate-400">
                    <Loader2 className="w-7 h-7 text-[#EE3124] animate-spin" />
                    <p className="text-xs font-semibold">Loading HubSpot company activities...</p>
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
                            : 'No emails, tasks, notes, or activities are currently associated with this company in HubSpot CRM.'}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
                        {filteredActivities.map((act) => {
                          const formattedDate = formatDateTime(act.timestamp);

                          // 1. Email Card (Matching HubSpot CRM Email Timeline)
                          if (act.type === 'email') {
                            return (
                              <div
                                key={act.id}
                                className="p-4 rounded-2xl bg-white border border-purple-200/90 shadow-2xs space-y-2.5 hover:border-purple-300 transition-all"
                              >
                                <div className="flex items-start justify-between gap-2 text-xs">
                                  <div className="flex items-start gap-2.5">
                                    <div className="w-7 h-7 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center shrink-0 mt-0.5">
                                      <Mail className="w-3.5 h-3.5" />
                                    </div>
                                    <div>
                                      <div className="font-extrabold text-slate-900 text-xs sm:text-sm">
                                        {act.title || 'Email'}
                                      </div>
                                      {act.recipientName && (
                                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 font-medium mt-0.5">
                                          <span>to</span>
                                          <strong className="text-slate-900">{act.recipientName}</strong>
                                          {act.recipientJobTitle && (
                                            <span className="text-slate-400">• {act.recipientJobTitle}</span>
                                          )}
                                          {act.recipientEmail && (
                                            <a href={`mailto:${act.recipientEmail}`} className="text-purple-600 hover:underline">
                                              ({act.recipientEmail})
                                            </a>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  </div>

                                  <div className="text-right shrink-0">
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800 mb-0.5">
                                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600"></span>
                                      <span>Sent</span>
                                    </span>
                                    <div className="text-[10px] text-slate-400 font-medium">
                                      {formattedDate}
                                    </div>
                                  </div>
                                </div>

                                <div className="p-3 bg-purple-50/40 rounded-xl border border-purple-100/80 text-xs text-slate-700 leading-relaxed font-sans">
                                  {act.body}
                                </div>
                              </div>
                            );
                          }

                          // 2. Task Card
                          if (act.type === 'task') {
                            const isCompleted = act.status === 'COMPLETED';
                            const isCollapsed = collapsedActivityIds.has(act.id);
                            const dueDateObj = act.dueDate || act.timestamp || null;
                            const dueDateStr = formatDate(dueDateObj);
                            const dueTimeStr = formatTime(dueDateObj);

                            return (
                              <div
                                key={act.id}
                                className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs hover:border-slate-300 transition-all space-y-3"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div 
                                    onClick={() => toggleActivityCollapse(act.id)}
                                    className="flex items-center gap-1.5 font-bold text-xs text-slate-800 cursor-pointer select-none hover:text-slate-950"
                                  >
                                    <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${isCollapsed ? '-rotate-90' : ''}`} />
                                    <span>Task assigned to <strong className="text-slate-900">{getOwnerName(act.ownerId)}</strong></span>
                                  </div>
                                  <div className="flex items-center gap-2 text-[11px] text-slate-400 font-medium shrink-0">
                                    <span>{formattedDate}</span>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2.5 pl-5">
                                  <div className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                                    isCompleted ? 'bg-emerald-600 text-white shadow-xs shadow-emerald-600/30' : 'border-2 border-slate-300 text-transparent'
                                  }`}>
                                    <Check className="w-3.5 h-3.5" />
                                  </div>
                                  <span className={`text-xs ${
                                    isCompleted ? 'line-through text-slate-500 font-semibold' : 'font-extrabold text-slate-900'
                                  }`}>
                                    {act.title}
                                  </span>
                                </div>

                                {!isCollapsed && (
                                  <>
                                    <div className="flex flex-wrap items-center gap-4 text-xs pt-1 pl-5">
                                      <div className="space-y-1">
                                        <div className="text-[11px] font-semibold text-slate-500">Due date</div>
                                        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50/70 text-slate-700 font-medium text-xs">
                                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                                          <span>{dueDateStr} {dueTimeStr}</span>
                                        </div>
                                      </div>

                                      <div className="space-y-1">
                                        <div className="text-[11px] font-semibold text-slate-500">Task Type</div>
                                        <div className="font-extrabold text-slate-900">{act.taskType || 'To-do'}</div>
                                      </div>

                                      <div className="space-y-1">
                                        <div className="text-[11px] font-semibold text-slate-500">Priority</div>
                                        <div className="font-extrabold text-slate-900 inline-flex items-center gap-1.5">
                                          <span className={`w-2 h-2 rounded-full ${act.priority === 'HIGH' ? 'bg-rose-500' : act.priority === 'MEDIUM' ? 'bg-amber-500' : 'bg-slate-300'}`} />
                                          <span>{act.priority && act.priority !== 'NONE' ? act.priority : 'None'}</span>
                                        </div>
                                      </div>
                                    </div>

                                    {act.body && (
                                      <div className="pt-2 pl-5 space-y-1.5">
                                        <div className="text-[11px] font-bold text-slate-700">Task Notes</div>
                                        <div className="p-3 bg-slate-50/90 rounded-xl border border-slate-200 text-xs text-slate-700 leading-relaxed font-sans whitespace-pre-wrap">
                                          {act.body}
                                        </div>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            );
                          }

                          // 3. Note Card
                          if (act.type === 'note') {
                            const isCollapsed = collapsedActivityIds.has(act.id);
                            const noteAuthor = act.authorName || (act.ownerId ? getOwnerName(act.ownerId) : (selectedCompany?.created_by || 'Team Member'));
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
                                    <span>{formattedDate}</span>
                                  </div>
                                </div>

                                {!isCollapsed && (
                                  <div className="p-3 bg-amber-50/30 rounded-xl border border-amber-200/60 text-xs text-slate-800 font-medium leading-relaxed font-sans whitespace-pre-wrap">
                                    {act.body || 'Empty note'}
                                  </div>
                                )}
                              </div>
                            );
                          }

                          // 4. Call Card
                          if (act.type === 'call') {
                            return (
                              <div
                                key={act.id}
                                className="p-3.5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-between gap-3 text-xs"
                              >
                                <div className="flex items-center gap-2.5 flex-wrap">
                                  <span className="px-2.5 py-1 rounded-lg bg-blue-100 text-blue-700 font-black text-[11px] flex items-center gap-1">
                                    <Phone className="w-3 h-3" />
                                    <span>Call</span>
                                  </span>
                                  <span className="text-slate-800 font-semibold">{act.title || 'Logged Call'}</span>
                                  {act.body && <span className="text-slate-500 truncate max-w-xs">{act.body}</span>}
                                </div>
                                <span className="text-[11px] text-slate-400 shrink-0 font-medium">
                                  {formattedDate}
                                </span>
                              </div>
                            );
                          }

                          // 5. Meeting Card
                          if (act.type === 'meeting') {
                            return (
                              <div
                                key={act.id}
                                className="p-3.5 rounded-2xl bg-white border border-slate-200/90 shadow-2xs flex items-center justify-between gap-3 text-xs"
                              >
                                <div className="flex items-center gap-2.5 flex-wrap">
                                  <span className="px-2.5 py-1 rounded-lg bg-teal-100 text-teal-700 font-black text-[11px] flex items-center gap-1">
                                    <Calendar className="w-3 h-3" />
                                    <span>Meeting</span>
                                  </span>
                                  <span className="text-slate-800 font-semibold">{act.title || 'Meeting'}</span>
                                  {act.body && <span className="text-slate-500 truncate max-w-xs">{act.body}</span>}
                                </div>
                                <span className="text-[11px] text-slate-400 shrink-0 font-medium">
                                  {formattedDate}
                                </span>
                              </div>
                            );
                          }

                          // 6. Creation Event Card
                          if (act.type === 'created') {
                            const creatorDisplay = act.creatorName || (selectedCompany && selectedCompany.created_by) || (act.ownerId ? getOwnerName(act.ownerId) : 'Local Form Bridge');
                            const isHubSpotDirect = creatorDisplay === 'HubSpot CRM' || creatorDisplay === 'HubSpot Direct';
                            const isPublicForm = creatorDisplay === 'Public Lead Form' || creatorDisplay === 'Website Form';

                            let creationText;
                            if (isPublicForm) {
                              creationText = <>This company was created via <strong className="text-slate-900">Public Lead Form</strong></>;
                            } else if (isHubSpotDirect) {
                              creationText = <>This company was created in <strong className="text-slate-900">HubSpot CRM</strong></>;
                            } else {
                              creationText = <>This company was created by <strong className="text-slate-900">{creatorDisplay}</strong></>;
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

                          return null;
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
                href={`https://app.hubspot.com/contacts/245317936/record/0-2/${selectedCompany.id}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-[#EE3124] bg-orange-50 hover:bg-orange-100 border border-orange-200/80 transition-colors shadow-2xs"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open in HubSpot CRM</span>
              </a>

              <div className="flex items-center gap-2">
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      const c = selectedCompany;
                      setSelectedCompany(null);
                      handleStartEdit(c);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 transition-colors cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Company</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setSelectedCompany(null)}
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
        title="Table Settings — Companies Directory"
        columnDefs={COMPANY_TABLE_COLUMNS}
        selectedIds={visibleColumnIds}
        onSave={saveColumns}
        onReset={resetColumns}
        isSaving={isSavingColumns}
      />
    </div>
  );
}

