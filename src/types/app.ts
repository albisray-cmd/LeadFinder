export type NavSection =
  | 'dashboard'
  | 'finder'
  | 'leads'
  | 'enrichment'
  | 'analysis'
  | 'spreadsheets'
  | 'history'
  | 'apis'
  | 'users'
  | 'activity'
  | 'settings';

export type EffectiveRole = 'master_admin' | 'administrator' | 'user';

export type LeadStatus =
  | 'new'
  | 'unreviewed'
  | 'qualified'
  | 'contacted'
  | 'follow_up'
  | 'converted'
  | 'not_interested';

export type SearchMode =
  | 'all'
  | 'name'
  | 'industry'
  | 'location'
  | 'contact'
  | 'advanced';

export type BooleanFilter = 'any' | 'yes' | 'no';

export type SortField =
  | 'businessName'
  | 'industry'
  | 'city'
  | 'provinceState'
  | 'country'
  | 'rating'
  | 'createdAt'
  | 'dataQuality'
  | 'leadStatus';

export interface UserProfile {
  id: number;
  uid: string;
  username: string | null;
  email: string;
  displayName: string | null;
  photoUrl: string | null;
  role: 'master_admin' | 'administrator' | 'user' | 'owner' | 'admin' | 'member';
  effectiveRole: EffectiveRole;
  accountStatus: 'active' | 'suspended';
  isDesignatedMasterAdmin: boolean;
  companyName: string | null;
  themePreference: 'dark' | 'light';
  lastLoginAt: string | null;
  createdAt: string;
}

export interface LiveGeoapifyBusinessItem {
  providerKey: string;
  sourceName: string;
  sourceUrl: string | null;
  externalProviderId: string | null;
  businessName: string;
  industry: string | null;
  description: string | null;
  operatingHours: string | null;
  fullAddress: string | null;
  streetAddress: string | null;
  municipality: string | null;
  city: string | null;
  provinceState: string | null;
  country: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  isSaved: boolean;
  alreadyInDatabase?: boolean;
  savedBusinessId: number | null;
  savedLeadId: number | null;
  retrievedAt: string;
}

export interface GeoapifySearchResponse {
  ok: boolean;
  configured: boolean;
  providerKey?: string;
  providersChecked?: Array<{
    providerKey: string;
    displayName: string;
    status: 'ok' | 'not_configured' | 'quota_exceeded' | 'error';
    found: number;
    cacheHit: boolean;
    message?: string;
  }>;
  items: LiveGeoapifyBusinessItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
  cacheHit: boolean;
  message?: string;
}

export interface AdminUserItem {
  id: number;
  uid: string;
  username: string | null;
  email: string;
  displayName: string | null;
  role: string;
  effectiveRole: EffectiveRole;
  accountStatus: 'active' | 'suspended';
  isDesignatedMasterAdmin: boolean;
  companyName: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AdminActivityLogItem {
  id: number;
  actorUserId: number;
  actorUsername: string;
  targetUserId: number | null;
  targetUsername: string | null;
  action: string;
  previousRole: string | null;
  newRole: string | null;
  details: string | null;
  createdAt: string;
}

export interface DuplicateMatchInfo {
  businessId: number;
  businessName: string;
  branchName: string | null;
  city: string | null;
  reasons: string[];
  sameLocation: boolean;
}

export interface BusinessRecord {
  id: number;
  leadId: number | null;
  parentCompanyId?: number | null;
  parentCompanyName?: string | null;
  branchCount?: number;
  businessName: string;
  branchName: string | null;
  industry: string | null;
  businessStatus?: string;
  description: string | null;
  productsServices?: string | null;
  operatingHours?: string | null;
  dataQualityStatus: 'incomplete' | 'needs_verification' | 'complete' | 'verified';
  rating: string | null;
  reviewCount: number | null;
  fullAddress: string | null;
  streetAddress?: string | null;
  barangayDistrict?: string | null;
  municipality?: string | null;
  city: string | null;
  provinceState: string | null;
  country: string | null;
  postalCode: string | null;
  latitude?: string | null;
  longitude?: string | null;
  locationVerificationStatus?: string;
  distanceKm?: number | null;
  email: string | null;
  emailVerificationStatus?: string;
  additionalEmails?: string[];
  phone: string | null;
  phoneVerificationStatus?: string;
  additionalPhones?: string[];
  website: string | null;
  websiteDomain?: string | null;
  websiteStatus:
    | 'has_website'
    | 'no_website_found'
    | 'needs_verification'
    | 'unavailable'
    | 'not_checked';
  cmsOrTech?: string | null;
  httpStatus?: number | null;
  socialUrl: string | null;
  socials?: Array<{
    platform: string;
    url: string;
    handle: string | null;
    verificationStatus: string;
  }>;
  sourceName: string;
  sourceUrl: string | null;
  retrievedAt?: string;
  verificationSummary?:
    | 'verified'
    | 'needs_verification'
    | 'not_checked'
    | 'not_found';
  leadStatus: LeadStatus | null;
  opportunityLevel: 'not_checked' | 'low' | 'medium' | 'high';
  duplicates?: DuplicateMatchInfo[];
  createdAt: string;
}

export type LocationSuggestionType =
  | 'country'
  | 'state_region'
  | 'province'
  | 'city'
  | 'municipality'
  | 'district_locality';

export interface LocationSuggestion {
  id: string;
  name: string;
  locationType: LocationSuggestionType;
  locationTypeLabel: string;
  hierarchy: string;
  displayLine: string;
  country: string | null;
  countryCode: string | null;
  provinceState: string | null;
  region: string | null;
  city: string | null;
  municipality: string | null;
  district: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  source: 'geoapify' | 'nominatim' | 'database';
  placeId: string | null;
}

export interface SearchFiltersState {
  queryMode: SearchMode;
  logic: 'AND' | 'OR';
  q: string;
  businessName: string;
  industry: string;
  businessStatus: string;
  country: string;
  provinceState: string;
  city: string;
  municipality: string;
  barangayDistrict: string;
  streetAddress: string;
  postalCode: string;
  radiusKm: string;
  centerLat: string;
  centerLng: string;
  contactQuery: string;
  hasEmail: BooleanFilter;
  hasProfessionalEmail: BooleanFilter;
  hasPhone: BooleanFilter;
  hasWebsite: BooleanFilter;
  hasSocial: BooleanFilter;
  websiteCondition: string;
  cmsTech: string;
  leadStatus: string;
  dataQuality: string;
  sortBy: SortField;
  sortDir: 'asc' | 'desc';
}

export interface SearchResponse {
  items: BusinessRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasMore: boolean;
  companyOptions: Array<{
    id: number;
    businessName: string;
    branchName: string | null;
    city: string | null;
  }>;
  externalProvidersConfigured: boolean;
}

export interface LeadTagItem {
  id: number;
  name: string;
  color: string;
}

export interface DetailedLeadRecord extends BusinessRecord {
  followUpAt: string | null;
  lastContactedAt: string | null;
  tags: LeadTagItem[];
  notesCount: number;
}

export interface LeadNoteItem {
  id: number;
  leadId: number;
  authorId: number;
  content: string;
  createdAt: string;
}

export interface SearchHistoryItem {
  id: number;
  queryMode: string;
  searchQuery: string | null;
  industry: string | null;
  country: string | null;
  provinceState: string | null;
  city: string | null;
  municipality?: string | null;
  postalCode?: string | null;
  radiusKm?: number | null;
  filtersJson?: Record<string, unknown> | null;
  resultCount: number;
  dbHits: number;
  externalApiCalls: number;
  cacheHit: boolean;
  createdAt: string;
}

export interface SpreadsheetImportItem {
  id: number;
  fileName: string;
  fileType: 'csv' | 'xlsx' | 'google_sheets';
  totalRows: number;
  importedRows: number;
  updatedRows: number;
  skippedRows: number;
  duplicateRows: number;
  status: 'completed' | 'partial' | 'failed';
  createdAt: string;
}

export interface EnrichmentHistoryItem {
  id: number;
  businessId: number;
  businessName: string | null;
  requestedFields: string[];
  enrichedFields: string[] | null;
  providerKey: string;
  status: 'pending' | 'completed' | 'partial' | 'failed' | 'skipped';
  errorMessage: string | null;
  createdAt: string;
}

export interface WebsiteAnalysisItem {
  id: number;
  businessId: number;
  businessName: string | null;
  url: string | null;
  isReachable: boolean | null;
  httpStatus: number | null;
  mobileFriendly: boolean | null;
  hasSsl: boolean | null;
  hasContactInfo: boolean | null;
  loadTimeMs: number | null;
  cmsDetected: string | null;
  opportunityLevel: 'not_checked' | 'low' | 'medium' | 'high';
  findingsJson: string[] | null;
  analyzedAt: string;
}

export interface WebsiteAnalysisCandidate {
  id: number;
  businessName: string;
  industry: string | null;
  city: string | null;
  provinceState: string | null;
  website: string | null;
  websiteDomain: string | null;
  websiteStatus: string;
  cmsOrTech: string | null;
  lastAnalyzedAt: string | null;
  lastOpportunityLevel: 'not_checked' | 'low' | 'medium' | 'high';
  lastHttpStatus: number | null;
}

export interface WebsiteAnalysisRunSummary {
  totalAnalyzed: number;
  highOpportunityCount: number;
  results: Array<{
    businessId: number;
    businessName: string;
    url: string | null;
    isReachable: boolean;
    httpStatus: number | null;
    cmsDetected: string | null;
    opportunityLevel: 'low' | 'medium' | 'high';
    findings: string[];
  }>;
}

export type EnrichableField =
  | 'email'
  | 'phone'
  | 'website'
  | 'social'
  | 'description'
  | 'address'
  | 'rating';

export interface EnrichmentCandidate {
  id: number;
  businessName: string;
  industry: string | null;
  city: string | null;
  provinceState: string | null;
  country: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  websiteDomain: string | null;
  socialUrl: string | null;
  description: string | null;
  dataQualityStatus: string;
  missingFields: EnrichableField[];
}

export interface EnrichmentRunSummary {
  totalProcessed: number;
  enrichedCount: number;
  skippedCount: number;
  failedCount: number;
  results: Array<{
    businessId: number;
    businessName: string;
    status: 'completed' | 'partial' | 'failed' | 'skipped';
    enrichedFields: string[];
    providerKey: string;
    message: string;
  }>;
}

export interface ExternalDiscoverySummary {
  ok: boolean;
  message: string;
  providersUsed: Array<{
    providerKey: string;
    status: string;
    found: number;
    cacheHit: boolean;
    message?: string;
  }>;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  totalDiscovered: number;
  cacheHitAny: boolean;
}

export interface ApiProviderItem {
  id: number;
  providerKey: string;
  displayName: string;
  category: 'location' | 'web_search' | 'enrichment' | 'website_check' | 'sheets';
  isEnabled: boolean;
  isConfigured: boolean;
  envVarName: string;
  description: string;
  setupInstructions: string;
  phaseLabel: string;
  dailyLimit: number;
  monthlyLimit: number;
  cacheTtlHours: number;
  estimatedCostPerRequest: string | null;
  lastTestedAt: string | null;
  lastTestStatus: string | null;
  lastError: string | null;
  totalRequests: number;
  totalErrors: number;
  cacheHits: number;
  totalCost: string;
}

export interface ApiUsageLogItem {
  id: number;
  providerKey: string;
  endpoint: string;
  requestSummary: string | null;
  cacheHit: boolean;
  statusCode: number | null;
  latencyMs: number | null;
  estimatedCost: string | null;
  errorMessage: string | null;
  createdAt: string;
}

export interface DashboardData {
  totals: {
    businessesDiscovered: number;
    savedLeads: number;
    newLeads: number;
    qualifiedLeads: number;
    withoutWebsites: number;
    missingEmails: number;
    missingPhones: number;
  };
  leadsByStatus: Array<{ status: string; count: number }>;
  leadsByIndustry: Array<{ industry: string; count: number }>;
  leadsByLocation: Array<{ location: string; count: number }>;
  recentSearches: SearchHistoryItem[];
  recentImports: SpreadsheetImportItem[];
  apiOverview: {
    configuredProviders: number;
    totalProviders: number;
    totalRequests: number;
    cacheHits: number;
    totalErrors: number;
    estimatedCost: string;
  };
}

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New',
  unreviewed: 'Unreviewed',
  qualified: 'Qualified',
  contacted: 'Contacted',
  follow_up: 'Follow-up',
  converted: 'Converted',
  not_interested: 'Not Interested',
};

export const DEFAULT_SEARCH_FILTERS: SearchFiltersState = {
  queryMode: 'all',
  logic: 'AND',
  q: '',
  businessName: '',
  industry: '',
  businessStatus: 'all',
  country: '',
  provinceState: '',
  city: '',
  municipality: '',
  barangayDistrict: '',
  streetAddress: '',
  postalCode: '',
  radiusKm: '',
  centerLat: '',
  centerLng: '',
  contactQuery: '',
  hasEmail: 'any',
  hasProfessionalEmail: 'any',
  hasPhone: 'any',
  hasWebsite: 'any',
  hasSocial: 'any',
  websiteCondition: 'all',
  cmsTech: '',
  leadStatus: 'all',
  dataQuality: 'all',
  sortBy: 'createdAt',
  sortDir: 'desc',
};
