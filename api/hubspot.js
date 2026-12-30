import { getHubSpotToken } from '../lib/hubspot.js';
import { getAllHubSpotOwners, formatHubSpotOwnerName } from '../lib/hubspotOwners.js';
import { authenticateRequest } from '../lib/userAuth.js';

let cachedHealth = null;
let lastCheckTime = 0;
const CACHE_TTL_MS = 5000; // 5-second cache to prevent HubSpot API rate limits

let cachedOwners = null;
let lastOwnersCheckTime = 0;
const OWNERS_CACHE_TTL_MS = 300000; // 5-minute cache for team owners

let cachedProperties = null;
let lastPropertiesCheckTime = 0;
const PROPERTIES_CACHE_TTL_MS = 600000; // 10-minute cache for CRM properties metadata

const DEFAULT_LIFECYCLE_STAGES = [
  { value: 'subscriber', label: 'Subscriber' },
  { value: 'lead', label: 'Lead' },
  { value: 'marketingqualifiedlead', label: 'Marketing Qualified Lead' },
  { value: 'salesqualifiedlead', label: 'Sales Qualified Lead' },
  { value: 'opportunity', label: 'Opportunity' },
  { value: 'customer', label: 'Customer' },
  { value: 'evangelist', label: 'Evangelist' },
  { value: 'other', label: 'Other' }
];

const DEFAULT_LEAD_STATUS_OPTIONS = [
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

const DEFAULT_CONTACT_TECHNOLOGIES = [
  { value: 'Pardot', label: 'Pardot' },
  { value: 'UI/UX', label: 'UI/UX' },
  { value: 'Hubspot', label: 'Hubspot' },
  { value: 'Wordpress', label: 'Wordpress' },
  { value: 'Shopify', label: 'Shopify' },
  { value: 'SquareSpace', label: 'SquareSpace' }
];

const DEFAULT_CONTACT_LEAD_SOURCES = [
  { value: 'Upwork', label: 'Upwork' },
  { value: 'Email', label: 'Email' },
  { value: 'Cold Call', label: 'Cold Call' },
  { value: 'Dribble', label: 'Dribble' },
  { value: 'Shopify Partner', label: 'Shopify Partner' },
  { value: 'Shopify App', label: 'Shopify App' }
];

const DEFAULT_SERVICES_INTERESTED_IN = [
  { value: 'Free App Support', label: 'Free App Support' },
  { value: 'Internet Marketing', label: 'Internet Marketing' },
  { value: 'Web Designing', label: 'Web Designing' },
  { value: 'Web Development', label: 'Web Development' },
  { value: 'Graphic Designing', label: 'Graphic Designing' },
  { value: 'Email Templates', label: 'Email Templates' }
];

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

const DEFAULT_DEAL_TYPES = [
  { value: '', label: '-- Select Type --' },
  { value: 'newbusiness', label: 'New Business' },
  { value: 'existingbusiness', label: 'Existing Business' }
];

const DEFAULT_DEAL_PRIORITIES = [
  { value: '', label: '-- Select Priority --' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' }
];

const DEFAULT_DEAL_SERVICE_LINES = [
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
];

const DEFAULT_DEAL_ENGAGEMENT_TYPES = [
  { value: 'Fixed Price', label: 'Fixed Price' },
  { value: 'Hourly', label: 'Hourly' },
  { value: 'Retainer', label: 'Retainer' }
];

const DEFAULT_DEAL_LOST_REASON_CATEGORIES = [
  { value: 'No Response', label: 'No Response' },
  { value: 'Price', label: 'Price' },
  { value: 'Timing', label: 'Timing' },
  { value: 'Chose Competitor', label: 'Chose Competitor' },
  { value: 'Not a Fit', label: 'Not a Fit' },
  { value: 'Scope Changed', label: 'Scope Changed' }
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

async function handleHealth(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const now = Date.now();
  if (cachedHealth && now - lastCheckTime < CACHE_TTL_MS) {
    return res.status(200).json(cachedHealth);
  }

  try {
    const token = getHubSpotToken();
    if (!token) {
      cachedHealth = {
        connected: false,
        status: 'UNCONFIGURED',
        message: 'HubSpot token is not configured in environment variables (HUBSPOT_PRIVATE_APP_TOKEN).'
      };
      lastCheckTime = now;
      return res.status(200).json(cachedHealth);
    }

    const response = await fetch('https://api.hubapi.com/crm/v3/objects/contacts?limit=1', {
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      }
    });

    if (response.ok) {
      cachedHealth = {
        connected: true,
        status: 'HEALTHY',
        message: 'HubSpot API is connected and operational.'
      };
    } else {
      const errData = await response.json().catch(() => ({}));
      let msg = errData.message;
      if (response.status === 401 || response.status === 403) {
        msg = `Authentication Failed (HTTP ${response.status}): Token is invalid or unauthorized.`;
      } else if (response.status >= 500) {
        msg = `HubSpot Outage (HTTP ${response.status}): HubSpot CRM is temporarily unavailable.`;
      } else if (!msg) {
        msg = `HubSpot API error (HTTP ${response.status}).`;
      }

      cachedHealth = {
        connected: false,
        status: response.status === 401 || response.status === 403 ? 'UNAUTHORIZED' : 'ERROR',
        message: msg
      };
    }
  } catch (err) {
    console.error('❌ [API] HubSpot health check network error:', err);
    cachedHealth = {
      connected: false,
      status: 'NETWORK_ERROR',
      message: `Network/connection error: ${err.message || 'Failed to connect to HubSpot API'}`
    };
  }

  lastCheckTime = now;
  return res.status(200).json(cachedHealth);
}

async function handleOwners(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const now = Date.now();
  if (cachedOwners && now - lastOwnersCheckTime < OWNERS_CACHE_TTL_MS) {
    return res.status(200).json(cachedOwners);
  }

  try {
    const auth = await authenticateRequest(req);
    if (!auth.authenticated) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const { active: rawOwners, archived: rawArchived } = await getAllHubSpotOwners();
    let owners = (rawOwners || []).map(o => ({
      id: String(o.id),
      userId: o.userId ? String(o.userId) : undefined,
      name: formatHubSpotOwnerName(o) || `Owner #${o.id}`,
      email: o.email || o.primaryEmail || '',
      archived: Boolean(o.archived)
    })).filter(o => !o.archived);

    const archivedOwners = (rawArchived || []).map(o => ({
      id: String(o.id),
      userId: o.userId ? String(o.userId) : undefined,
      name: formatHubSpotOwnerName(o) || `Owner #${o.id}`,
      email: o.email || o.primaryEmail || '',
      archived: true
    }));

    if (owners.length === 0) {
      owners = [
        { id: '665213', name: 'Hub Dev', email: 'info@starkedge.com' },
        { id: '163543039', name: 'Dev stark', email: 'provider.starkedge@gmail.com' }
      ];
    }

    cachedOwners = { owners, archivedOwners };
    lastOwnersCheckTime = now;

    return res.status(200).json(cachedOwners);
  } catch (err) {
    console.error('❌ [API] /api/hubspot?type=owners error:', err);
    return res.status(500).json({
      owners: [
        { id: '665213', name: 'Hub Dev', email: 'info@starkedge.com' },
        { id: '163543039', name: 'Dev stark', email: 'provider.starkedge@gmail.com' }
      ],
      archivedOwners: []
    });
  }
}

/**
 * Parses a HubSpot CRM Property definition response into sorted `{ value, label }` options.
 */
async function extractPropertyOptions(resResult, fallback, { emptyOption = null, sortAlphabetical = false, includeDescription = false } = {}) {
  if (resResult?.status !== 'fulfilled' || !resResult.value?.ok) {
    return { options: fallback, dynamic: false };
  }
  const data = await resResult.value.json().catch(() => null);
  if (!Array.isArray(data?.options) || data.options.length === 0) {
    return { options: fallback, dynamic: false };
  }

  const visible = data.options.filter(o => !o.hidden);
  visible.sort((a, b) =>
    sortAlphabetical
      ? (a.label || a.value).localeCompare(b.label || b.value)
      : (a.displayOrder ?? 0) - (b.displayOrder ?? 0)
  );

  const mapped = visible.map(o => ({
    value: o.value,
    label: o.label || o.value,
    ...(includeDescription ? { description: o.description || '' } : {})
  }));

  return {
    options: emptyOption ? [emptyOption, ...mapped] : mapped,
    dynamic: true
  };
}

async function handleProperties(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const forceRefresh = req.query?.refresh === '1' || req.query?.refresh === 'true';
  const now = Date.now();
  if (!forceRefresh && cachedProperties && now - lastPropertiesCheckTime < PROPERTIES_CACHE_TTL_MS) {
    return res.status(200).json({ ...cachedProperties, cached: true });
  }

  try {
    const auth = await authenticateRequest(req);
    if (!auth.authenticated) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const DEFAULT_DEAL_LEAD_SOURCES = [
      { value: 'Upwork', label: 'Upwork' },
      { value: 'Cold Email', label: 'Cold Email' },
      { value: 'Wix', label: 'Wix' },
      { value: 'Contra', label: 'Contra' },
      { value: 'Direct', label: 'Direct' },
      { value: 'Dribble', label: 'Dribble' },
      { value: 'Old Client', label: 'Old Client' }
    ];

    const token = getHubSpotToken();
    if (!token) {
      return res.status(200).json({
        lifecycleStages: DEFAULT_LIFECYCLE_STAGES,
        leadStatuses: DEFAULT_LEAD_STATUS_OPTIONS,
        secondContactOwners: [],
        technologies: DEFAULT_CONTACT_TECHNOLOGIES,
        contactLeadSources: DEFAULT_CONTACT_LEAD_SOURCES,
        servicesInterestedIn: DEFAULT_SERVICES_INTERESTED_IN,
        countries: [],
        companyTypes: DEFAULT_COMPANY_TYPES,
        companyIndustries: DEFAULT_COMPANY_INDUSTRIES,
        dealTypes: DEFAULT_DEAL_TYPES,
        dealPriorities: DEFAULT_DEAL_PRIORITIES,
        dealLeadSources: DEFAULT_DEAL_LEAD_SOURCES,
        dealServiceLines: DEFAULT_DEAL_SERVICE_LINES,
        dealEngagementTypes: DEFAULT_DEAL_ENGAGEMENT_TYPES,
        dealLostReasonCategories: DEFAULT_DEAL_LOST_REASON_CATEGORIES,
        taskStatuses: DEFAULT_TASK_STATUSES,
        taskTypes: DEFAULT_TASK_TYPES,
        taskPriorities: DEFAULT_TASK_PRIORITIES,
        isDynamic: false
      });
    }

    const headers = { Authorization: `Bearer ${token}` };

    const [
      lifecycleRes,
      leadStatusRes,
      secondOwnerRes,
      techRes,
      contactLeadSourceRes,
      serviceInterestedRes,
      countryRes,
      compIndustryRes,
      compTypeRes,
      dealTypeRes,
      dealPriorityRes,
      dealLeadSourceRes,
      dealServiceLineRes,
      dealEngagementTypeRes,
      dealLostReasonCategoryRes,
      taskStatusRes,
      taskTypeRes,
      taskPriorityRes
    ] = await Promise.allSettled([
      fetch('https://api.hubapi.com/crm/v3/properties/contacts/lifecyclestage', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/contacts/hs_lead_status', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/contacts/old_contact_owner', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/contacts/technology', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/contacts/leadsource', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/contacts/service_interested_in', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/contacts/select_country', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/companies/industry', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/companies/type', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/deals/dealtype', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/deals/hs_priority', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/deals/lead_source', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/deals/service_line', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/deals/engagement_type', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/deals/lost_reason_category', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/tasks/hs_task_status', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/tasks/hs_task_type', { headers }),
      fetch('https://api.hubapi.com/crm/v3/properties/tasks/hs_task_priority', { headers })
    ]);

    const parsedLifecycle = await extractPropertyOptions(lifecycleRes, DEFAULT_LIFECYCLE_STAGES, { includeDescription: true });
    const parsedLeadStatus = await extractPropertyOptions(leadStatusRes, DEFAULT_LEAD_STATUS_OPTIONS, {
      emptyOption: { value: '', label: '-- Select Lead Status --' },
      includeDescription: true
    });
    const parsedSecondOwners = await extractPropertyOptions(secondOwnerRes, []);
    const parsedTech = await extractPropertyOptions(techRes, DEFAULT_CONTACT_TECHNOLOGIES);
    const parsedContactLeadSources = await extractPropertyOptions(contactLeadSourceRes, DEFAULT_CONTACT_LEAD_SOURCES);
    const parsedServices = await extractPropertyOptions(serviceInterestedRes, DEFAULT_SERVICES_INTERESTED_IN);
    const parsedCountries = await extractPropertyOptions(countryRes, []);
    const parsedIndustries = await extractPropertyOptions(compIndustryRes, DEFAULT_COMPANY_INDUSTRIES, {
      emptyOption: { value: '', label: '-- Select Industry --' },
      sortAlphabetical: true
    });
    const parsedCompTypes = await extractPropertyOptions(compTypeRes, DEFAULT_COMPANY_TYPES, {
      emptyOption: { value: '', label: '-- Select Type --' }
    });
    const parsedDealTypes = await extractPropertyOptions(dealTypeRes, DEFAULT_DEAL_TYPES, {
      emptyOption: { value: '', label: '-- Select Type --' }
    });
    const parsedDealPriorities = await extractPropertyOptions(dealPriorityRes, DEFAULT_DEAL_PRIORITIES, {
      emptyOption: { value: '', label: '-- Select Priority --' }
    });
    const parsedDealLeadSources = await extractPropertyOptions(dealLeadSourceRes, DEFAULT_DEAL_LEAD_SOURCES);
    const parsedDealServiceLines = await extractPropertyOptions(dealServiceLineRes, DEFAULT_DEAL_SERVICE_LINES);
    const parsedDealEngagementTypes = await extractPropertyOptions(dealEngagementTypeRes, DEFAULT_DEAL_ENGAGEMENT_TYPES);
    const parsedDealLostReasons = await extractPropertyOptions(dealLostReasonCategoryRes, DEFAULT_DEAL_LOST_REASON_CATEGORIES);
    const parsedTaskStatuses = await extractPropertyOptions(taskStatusRes, DEFAULT_TASK_STATUSES);
    const parsedTaskTypes = await extractPropertyOptions(taskTypeRes, DEFAULT_TASK_TYPES);
    const parsedTaskPriorities = await extractPropertyOptions(taskPriorityRes, DEFAULT_TASK_PRIORITIES);

    const isDynamic = [
      parsedLifecycle,
      parsedLeadStatus,
      parsedSecondOwners,
      parsedTech,
      parsedContactLeadSources,
      parsedServices,
      parsedCountries,
      parsedIndustries,
      parsedCompTypes,
      parsedDealTypes,
      parsedDealPriorities,
      parsedDealLeadSources,
      parsedDealServiceLines,
      parsedDealEngagementTypes,
      parsedDealLostReasons,
      parsedTaskStatuses,
      parsedTaskTypes,
      parsedTaskPriorities
    ].some(r => r.dynamic);

    const responsePayload = {
      lifecycleStages: parsedLifecycle.options,
      leadStatuses: parsedLeadStatus.options,
      secondContactOwners: parsedSecondOwners.options,
      technologies: parsedTech.options,
      contactLeadSources: parsedContactLeadSources.options,
      servicesInterestedIn: parsedServices.options,
      countries: parsedCountries.options,
      companyIndustries: parsedIndustries.options,
      companyTypes: parsedCompTypes.options,
      dealTypes: parsedDealTypes.options,
      dealPriorities: parsedDealPriorities.options,
      dealLeadSources: parsedDealLeadSources.options,
      dealServiceLines: parsedDealServiceLines.options,
      dealEngagementTypes: parsedDealEngagementTypes.options,
      dealLostReasonCategories: parsedDealLostReasons.options,
      taskStatuses: parsedTaskStatuses.options,
      taskTypes: parsedTaskTypes.options,
      taskPriorities: parsedTaskPriorities.options,
      isDynamic
    };

    if (isDynamic) {
      cachedProperties = responsePayload;
      lastPropertiesCheckTime = now;
    }

    return res.status(200).json(responsePayload);
  } catch (err) {
    console.error('❌ [API] /api/hubspot?type=properties error:', err);
    return res.status(200).json({
      lifecycleStages: DEFAULT_LIFECYCLE_STAGES,
      leadStatuses: DEFAULT_LEAD_STATUS_OPTIONS,
      secondContactOwners: [],
      technologies: DEFAULT_CONTACT_TECHNOLOGIES,
      contactLeadSources: DEFAULT_CONTACT_LEAD_SOURCES,
      servicesInterestedIn: DEFAULT_SERVICES_INTERESTED_IN,
      countries: [],
      companyTypes: DEFAULT_COMPANY_TYPES,
      companyIndustries: DEFAULT_COMPANY_INDUSTRIES,
      dealTypes: DEFAULT_DEAL_TYPES,
      dealPriorities: DEFAULT_DEAL_PRIORITIES,
      dealServiceLines: DEFAULT_DEAL_SERVICE_LINES,
      dealEngagementTypes: DEFAULT_DEAL_ENGAGEMENT_TYPES,
      dealLostReasonCategories: DEFAULT_DEAL_LOST_REASON_CATEGORIES,
      taskStatuses: DEFAULT_TASK_STATUSES,
      taskTypes: DEFAULT_TASK_TYPES,
      taskPriorities: DEFAULT_TASK_PRIORITIES,
      isDynamic: false,
      error: err.message
    });
  }
}

export default async function handler(req, res) {
  const type = req.query?.type || (
    req.url.includes('health') ? 'health' :
    req.url.includes('owners') ? 'owners' :
    req.url.includes('properties') ? 'properties' :
    null
  );

  if (type === 'health') {
    return handleHealth(req, res);
  }
  if (type === 'owners') {
    return handleOwners(req, res);
  }
  if (type === 'properties') {
    return handleProperties(req, res);
  }

  return res.status(400).json({
    error: 'Missing or invalid HubSpot operation. Use ?type=health, ?type=owners, or ?type=properties.'
  });
}

