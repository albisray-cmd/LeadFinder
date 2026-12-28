import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Search,
  SlidersHorizontal,
  Plus,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  ArrowUpDown,
  X,
  Trash2,
  GitBranch,
  AlertTriangle,
  Download,
  Globe,
  Sparkles,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { LocationAutocompleteInput } from './LocationAutocompleteInput.tsx';
import {
  downloadRecordsAsCsv,
  downloadRecordsAsXlsx,
} from '../utils/spreadsheet.ts';
import { formatCombinedAddress } from '../utils/address.ts';
import type {
  BooleanFilter,
  BusinessRecord,
  EnrichmentRunSummary,
  GeoapifySearchResponse,
  LeadStatus,
  LiveGeoapifyBusinessItem,
  LocationSuggestion,
  SearchFiltersState,
  SearchMode,
  SearchResponse,
  SortField,
} from '../types/app.ts';
import { DEFAULT_SEARCH_FILTERS, LEAD_STATUS_LABELS } from '../types/app.ts';

function safeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function formatVerificationLabel(status: string | undefined): string {
  switch (status) {
    case 'verified':
      return 'Verified';
    case 'needs_verification':
      return 'Needs verification';
    case 'not_found':
      return 'Not found';
    case 'not_checked':
    default:
      return 'Not checked';
  }
}

function formatWebsiteStatus(status: BusinessRecord['websiteStatus']): string {
  switch (status) {
    case 'has_website':
      return 'Has website';
    case 'no_website_found':
      return 'No website found';
    case 'needs_verification':
      return 'Needs verification';
    case 'unavailable':
      return 'Unavailable';
    default:
      return 'Not checked';
  }
}

const SEARCH_MODES: Array<{ id: SearchMode; label: string; placeholder: string }> = [
  { id: 'all', label: 'All Fields', placeholder: 'Search name, industry, location, email, phone, or URL...' },
  { id: 'name', label: 'Business Name', placeholder: 'e.g. ABC Construction, Santos Dental Clinic...' },
  { id: 'industry', label: 'Industry', placeholder: 'e.g. Construction, Restaurants, Dental clinics...' },
  { id: 'location', label: 'Location', placeholder: 'e.g. Lucena, Quezon, Philippines, 4301...' },
  { id: 'contact', label: 'Contact Info', placeholder: 'Search email, phone, website domain, social URL, or address...' },
  { id: 'advanced', label: 'Advanced', placeholder: 'Optional keyword combined with advanced filter rules...' },
];

const INDUSTRY_SUGGESTIONS = [
  'Construction companies',
  'Welding and fabrication shops',
  'Dental clinics',
  'Restaurants',
  'Hotels',
  'Automotive repair shops',
  'Real estate agencies',
  'Digital marketing agencies',
  'Manufacturing companies',
];

const inputClass =
  'w-full px-3 py-2 text-xs sm:text-sm rounded-lg bg-white dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40 dark:focus:ring-[#14B8A6]/40 focus:border-[#0F766E] dark:focus:border-[#14B8A6]';

const labelClass = 'block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1';

interface LeadFinderViewProps {
  refreshTick: number;
  initialFilters?: Partial<SearchFiltersState> | null;
  onConsumeInitialFilters?: () => void;
  onChanged: () => void;
}

function hasSearchCriteria(f: SearchFiltersState): boolean {
  return Boolean(
    f.q.trim() ||
      f.businessName.trim() ||
      f.industry.trim() ||
      f.country.trim() ||
      f.provinceState.trim() ||
      f.city.trim() ||
      f.municipality.trim() ||
      f.barangayDistrict.trim() ||
      f.streetAddress.trim() ||
      f.postalCode.trim() ||
      f.contactQuery.trim() ||
      f.cmsTech.trim() ||
      f.radiusKm.trim(),
  );
}

export function LeadFinderView({
  refreshTick,
  initialFilters,
  onConsumeInitialFilters,
  onChanged,
}: LeadFinderViewProps) {
  const [filters, setFilters] = useState<SearchFiltersState>(DEFAULT_SEARCH_FILTERS);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [data, setData] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [enrichingSelected, setEnrichingSelected] = useState(false);
  const [enrichBanner, setEnrichBanner] = useState<EnrichmentRunSummary | null>(null);

  // Database-first sequence banners
  const [dbMatchNotice, setDbMatchNotice] = useState(false);
  const [externalAutoNote, setExternalAutoNote] = useState<string | null>(null);

  // Live external provider discovery state (individual per-row saving — never auto-saves all)
  const [geoLoading, setGeoLoading] = useState(false);
  const [geoData, setGeoData] = useState<GeoapifySearchResponse | null>(null);
  const [geoPage, setGeoPage] = useState(1);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [geoSavingKeys, setGeoSavingKeys] = useState<Record<string, boolean>>({});
  const [geoRowFeedback, setGeoRowFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [dbSavingIds, setDbSavingIds] = useState<Record<number, boolean>>({});
  const skipNextRefreshRef = useRef(false);

  // Unified location search field state (supports Country, State/Region, Province, City, Municipality, District/Locality)
  const [locationQuery, setLocationQuery] = useState('');
  const [selectedLocation, setSelectedLocation] = useState<LocationSuggestion | null>(null);

  const toFiniteNumberOrNull = (raw: string, min?: number): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return null;
    if (min !== undefined && n < min) return null;
    return n;
  };

  const executeSearch = async (
    nextFilters: SearchFiltersState,
    nextPage: number,
    nextPageSize: number,
    recordHistory: boolean,
  ): Promise<SearchResponse | null> => {
    setLoading(true);
    setError(null);
    try {
      const payload = {
        queryMode: nextFilters.queryMode,
        logic: nextFilters.logic,
        q: nextFilters.q || undefined,
        businessName: nextFilters.businessName || undefined,
        industry: nextFilters.industry || undefined,
        businessStatus: nextFilters.businessStatus,
        country: nextFilters.country || undefined,
        provinceState: nextFilters.provinceState || undefined,
        city: nextFilters.city || undefined,
        municipality: nextFilters.municipality || undefined,
        barangayDistrict: nextFilters.barangayDistrict || undefined,
        streetAddress: nextFilters.streetAddress || undefined,
        postalCode: nextFilters.postalCode || undefined,
        radiusKm: toFiniteNumberOrNull(nextFilters.radiusKm, 1),
        centerLat: toFiniteNumberOrNull(nextFilters.centerLat),
        centerLng: toFiniteNumberOrNull(nextFilters.centerLng),
        contactQuery: nextFilters.contactQuery || undefined,
        hasEmail: nextFilters.hasEmail,
        hasProfessionalEmail: nextFilters.hasProfessionalEmail,
        hasPhone: nextFilters.hasPhone,
        hasWebsite: nextFilters.hasWebsite,
        hasSocial: nextFilters.hasSocial,
        websiteCondition: nextFilters.websiteCondition,
        cmsTech: nextFilters.cmsTech || undefined,
        leadStatus: nextFilters.leadStatus,
        dataQuality: nextFilters.dataQuality,
        sortBy: nextFilters.sortBy,
        sortDir: nextFilters.sortDir,
        page: nextPage,
        pageSize: nextPageSize,
        recordHistory,
      };

      const res = await authFetch('/api/search', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as SearchResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Search failed.');
      setData(json);
      setSelectedIds([]);
      if (recordHistory) {
        skipNextRefreshRef.current = true;
        onChanged();
      }
      return json;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to execute search.');
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialFilters) {
      skipNextRefreshRef.current = false;
      const merged: SearchFiltersState = {
        ...DEFAULT_SEARCH_FILTERS,
        ...initialFilters,
      };
      setFilters(merged);
      setLocationQuery(
        [
          merged.barangayDistrict,
          merged.municipality,
          merged.city,
          merged.provinceState,
          merged.country,
        ]
          .filter(Boolean)
          .join(', '),
      );
      setSelectedLocation(null);
      setPage(1);
      setShowAdvanced(merged.queryMode === 'advanced');
      void executeSearch(merged, 1, pageSize, false);
      onConsumeInitialFilters?.();
      return;
    }
    if (skipNextRefreshRef.current) {
      skipNextRefreshRef.current = false;
      return;
    }
    void executeSearch(filters, page, pageSize, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick, initialFilters]);

  const executeLiveExternalSearch = async (
    nextFilters: SearchFiltersState,
    nextPage: number,
  ) => {
    setGeoLoading(true);
    setGeoError(null);
    setGeoRowFeedback(null);
    try {
      const explicitLat = toFiniteNumberOrNull(nextFilters.centerLat);
      const explicitLng = toFiniteNumberOrNull(nextFilters.centerLng);
      const isLocalSelection =
        selectedLocation &&
        (selectedLocation.locationType === 'city' ||
          selectedLocation.locationType === 'municipality' ||
          selectedLocation.locationType === 'district_locality');

      const res = await authFetch('/api/search/live', {
        method: 'POST',
        body: JSON.stringify({
          query: nextFilters.q || undefined,
          businessName: nextFilters.businessName || undefined,
          industry: nextFilters.industry || undefined,
          country: nextFilters.country || undefined,
          provinceState: nextFilters.provinceState || undefined,
          city: nextFilters.city || undefined,
          municipality: nextFilters.municipality || undefined,
          barangayDistrict: nextFilters.barangayDistrict || undefined,
          postalCode: nextFilters.postalCode || undefined,
          locationType: selectedLocation?.locationType ?? null,
          placeId: selectedLocation?.source === 'geoapify' ? selectedLocation.placeId : null,
          radiusKm: toFiniteNumberOrNull(nextFilters.radiusKm, 1),
          centerLat:
            explicitLat ?? (isLocalSelection ? selectedLocation.latitude : null),
          centerLng:
            explicitLng ?? (isLocalSelection ? selectedLocation.longitude : null),
          page: nextPage,
          pageSize: 20,
        }),
      });
      const json = (await res.json()) as GeoapifySearchResponse & { error?: string };
      if (!res.ok) throw new Error(json.error || 'External search failed.');
      setGeoData(json);
      setGeoPage(nextPage);
    } catch (err) {
      setGeoError(
        err instanceof Error ? err.message : 'Unable to reach external search providers.',
      );
    } finally {
      setGeoLoading(false);
    }
  };

  const getGeoRowKey = (item: LiveGeoapifyBusinessItem, index: number): string =>
    item.externalProviderId || `${item.businessName}:${item.city ?? ''}:${index}`;

  const handleSaveSingleGeoapify = async (
    item: LiveGeoapifyBusinessItem,
    index: number,
  ) => {
    const rowKey = getGeoRowKey(item, index);
    if (item.isSaved || geoSavingKeys[rowKey]) return;
    setGeoSavingKeys((prev) => ({ ...prev, [rowKey]: true }));
    setGeoRowFeedback(null);
    try {
      const res = await authFetch('/api/leads/save-one', {
        method: 'POST',
        body: JSON.stringify({
          providerKey: item.providerKey,
          sourceName: item.sourceName,
          sourceUrl: item.sourceUrl,
          externalProviderId: item.externalProviderId,
          businessName: item.businessName,
          industry: item.industry,
          description: item.description,
          operatingHours: item.operatingHours,
          fullAddress: item.fullAddress,
          streetAddress: item.streetAddress,
          municipality: item.municipality,
          city: item.city,
          provinceState: item.provinceState,
          country: item.country,
          postalCode: item.postalCode,
          latitude: item.latitude,
          longitude: item.longitude,
          email: item.email,
          phone: item.phone,
          website: item.website,
          rating: item.rating,
          reviewCount: item.reviewCount,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save business.');

      // Update ONLY this row to Added ✓ — leave every other row untouched
      setGeoData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          items: prev.items.map((row, idx) =>
            idx === index
              ? {
                  ...row,
                  isSaved: true,
                  savedBusinessId: json.businessId ?? row.savedBusinessId,
                  savedLeadId: json.leadId ?? row.savedLeadId,
                }
              : row,
          ),
        };
      });
      setGeoRowFeedback({
        type: 'success',
        text: json.alreadySaved
          ? `${item.businessName} is already saved in your leads.`
          : `Saved ${item.businessName} to your Saved Leads.`,
      });
      skipNextRefreshRef.current = true;
      onChanged();
    } catch (err) {
      setGeoRowFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : `Unable to save ${item.businessName}.`,
      });
    } finally {
      setGeoSavingKeys((prev) => {
        const next = { ...prev };
        delete next[rowKey];
        return next;
      });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const withCriteria = hasSearchCriteria(filters);
    setPage(1);
    setDbMatchNotice(false);
    setExternalAutoNote(null);
    setGeoData(null);
    setGeoError(null);
    setGeoRowFeedback(null);
    setGeoPage(1);

    // Step 1: Always search the existing internal business database first
    const result = await executeSearch(filters, 1, pageSize, true);
    if (!result || !withCriteria) return;

    // Step 2: If internal matches exist, notify and let user choose "Search Internet Anyway"
    if (result.total > 0) {
      setDbMatchNotice(true);
      return;
    }

    // Step 3: No internal match found -> automatically search external providers (Geoapify first)
    setExternalAutoNote(
      'No matching business found in your database. Searching external providers starting with Geoapify Places...',
    );
    await executeLiveExternalSearch(filters, 1);
  };

  const updateFilter = <K extends keyof SearchFiltersState>(
    key: K,
    value: SearchFiltersState[K],
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const handleSelectLocationSuggestion = (suggestion: LocationSuggestion) => {
    setSelectedLocation(suggestion);
    const displayText = suggestion.hierarchy
      ? `${suggestion.name}, ${suggestion.hierarchy}`
      : suggestion.name;
    setLocationQuery(displayText);

    setFilters((prev) => ({
      ...prev,
      country:
        suggestion.country ??
        (suggestion.locationType === 'country' ? suggestion.name : ''),
      provinceState:
        suggestion.provinceState ??
        (suggestion.locationType === 'province' ||
        suggestion.locationType === 'state_region'
          ? suggestion.name
          : ''),
      city:
        suggestion.city ??
        (suggestion.locationType === 'city' ? suggestion.name : ''),
      municipality:
        suggestion.municipality ??
        (suggestion.locationType === 'municipality' ? suggestion.name : ''),
      barangayDistrict:
        suggestion.district ??
        (suggestion.locationType === 'district_locality' ? suggestion.name : ''),
    }));
  };

  const handleLocationTextChange = (nextText: string) => {
    setLocationQuery(nextText);
    const hadStructuredSelection = selectedLocation !== null;
    if (hadStructuredSelection) {
      setSelectedLocation(null);
    }
    setFilters((prev) => ({
      ...prev,
      ...(hadStructuredSelection
        ? {
            country: '',
            provinceState: '',
            municipality: '',
            barangayDistrict: '',
          }
        : {}),
      city: nextText,
    }));
  };

  const handleClearLocation = () => {
    setLocationQuery('');
    setSelectedLocation(null);
    setFilters((prev) => ({
      ...prev,
      country: '',
      provinceState: '',
      city: '',
      municipality: '',
      barangayDistrict: '',
    }));
  };

  const clearSingleFilter = (key: keyof SearchFiltersState) => {
    const next = { ...filters, [key]: DEFAULT_SEARCH_FILTERS[key] };
    setFilters(next);
    if (
      key === 'country' ||
      key === 'provinceState' ||
      key === 'city' ||
      key === 'municipality' ||
      key === 'barangayDistrict'
    ) {
      setSelectedLocation(null);
      setLocationQuery(
        [
          next.barangayDistrict,
          next.municipality,
          next.city,
          next.provinceState,
          next.country,
        ]
          .filter(Boolean)
          .join(', '),
      );
    }
    setPage(1);
    setDbMatchNotice(false);
    setExternalAutoNote(null);
    setGeoData(null);
    setGeoError(null);
    setGeoRowFeedback(null);
    void executeSearch(next, 1, pageSize, false);
  };

  const clearAllFilters = () => {
    setFilters(DEFAULT_SEARCH_FILTERS);
    setLocationQuery('');
    setSelectedLocation(null);
    setPage(1);
    setPageSize(20);
    setDbMatchNotice(false);
    setExternalAutoNote(null);
    setGeoData(null);
    setGeoError(null);
    setGeoRowFeedback(null);
    void executeSearch(DEFAULT_SEARCH_FILTERS, 1, 20, false);
  };

  const handleSort = (field: SortField) => {
    const nextDir: 'asc' | 'desc' =
      filters.sortBy === field && filters.sortDir === 'asc' ? 'desc' : 'asc';
    const next = { ...filters, sortBy: field, sortDir: nextDir };
    setFilters(next);
    void executeSearch(next, 1, pageSize, false);
  };

  const handleSaveAsLead = async (businessId: number) => {
    if (dbSavingIds[businessId]) return;
    setDbSavingIds((prev) => ({ ...prev, [businessId]: true }));
    setError(null);
    try {
      const res = await authFetch(`/api/businesses/${businessId}/lead`, {
        method: 'POST',
        body: JSON.stringify({ status: 'new' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Failed to save lead.');

      // Update ONLY this single row in place
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          items: prev.items.map((row) =>
            row.id === businessId
              ? {
                  ...row,
                  leadId: json.lead?.id ?? row.leadId,
                  leadStatus: json.lead?.status ?? 'new',
                }
              : row,
          ),
        };
      });
      skipNextRefreshRef.current = true;
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save business as lead.');
    } finally {
      setDbSavingIds((prev) => {
        const next = { ...prev };
        delete next[businessId];
        return next;
      });
    }
  };

  const handleStatusChange = async (leadId: number, status: LeadStatus) => {
    setBusyId(leadId);
    try {
      const res = await authFetch(`/api/leads/${leadId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        onChanged();
        await executeSearch(filters, page, pageSize, false);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleParentChange = async (
    businessId: number,
    parentCompanyId: number | null,
  ) => {
    setBusyId(businessId);
    try {
      const res = await authFetch(`/api/businesses/${businessId}/parent`, {
        method: 'PATCH',
        body: JSON.stringify({ parentCompanyId }),
      });
      if (res.ok) {
        await executeSearch(filters, page, pageSize, false);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (businessId: number) => {
    setBusyId(businessId);
    try {
      const res = await authFetch(`/api/businesses/${businessId}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        if (expandedId === businessId) setExpandedId(null);
        setSelectedIds((prev) => prev.filter((id) => id !== businessId));
        onChanged();
        await executeSearch(filters, page, pageSize, false);
      }
    } finally {
      setBusyId(null);
    }
  };

  const activeChips: Array<{ key: keyof SearchFiltersState; label: string }> = [];
  if (filters.q) activeChips.push({ key: 'q', label: `Query: ${filters.q}` });
  if (filters.businessName)
    activeChips.push({ key: 'businessName', label: `Name: ${filters.businessName}` });
  if (filters.industry)
    activeChips.push({ key: 'industry', label: `Industry: ${filters.industry}` });
  if (filters.businessStatus !== 'all')
    activeChips.push({ key: 'businessStatus', label: `Status: ${filters.businessStatus}` });
  if (filters.country)
    activeChips.push({ key: 'country', label: `Country: ${filters.country}` });
  if (filters.provinceState)
    activeChips.push({ key: 'provinceState', label: `Province: ${filters.provinceState}` });
  if (filters.city) activeChips.push({ key: 'city', label: `City: ${filters.city}` });
  if (filters.municipality)
    activeChips.push({ key: 'municipality', label: `Municipality: ${filters.municipality}` });
  if (filters.barangayDistrict)
    activeChips.push({ key: 'barangayDistrict', label: `Barangay: ${filters.barangayDistrict}` });
  if (filters.streetAddress)
    activeChips.push({ key: 'streetAddress', label: `Street: ${filters.streetAddress}` });
  if (filters.postalCode)
    activeChips.push({ key: 'postalCode', label: `Postal: ${filters.postalCode}` });
  if (filters.radiusKm)
    activeChips.push({ key: 'radiusKm', label: `Radius: ${filters.radiusKm} km` });
  if (filters.contactQuery)
    activeChips.push({ key: 'contactQuery', label: `Contact: ${filters.contactQuery}` });
  if (filters.hasEmail !== 'any')
    activeChips.push({ key: 'hasEmail', label: `Has email: ${filters.hasEmail}` });
  if (filters.hasProfessionalEmail !== 'any')
    activeChips.push({
      key: 'hasProfessionalEmail',
      label: `Business email: ${filters.hasProfessionalEmail}`,
    });
  if (filters.hasPhone !== 'any')
    activeChips.push({ key: 'hasPhone', label: `Has phone: ${filters.hasPhone}` });
  if (filters.hasWebsite !== 'any')
    activeChips.push({ key: 'hasWebsite', label: `Has website: ${filters.hasWebsite}` });
  if (filters.hasSocial !== 'any')
    activeChips.push({ key: 'hasSocial', label: `Has social: ${filters.hasSocial}` });
  if (filters.websiteCondition !== 'all')
    activeChips.push({
      key: 'websiteCondition',
      label: `Website: ${filters.websiteCondition.replace(/_/g, ' ')}`,
    });
  if (filters.cmsTech)
    activeChips.push({ key: 'cmsTech', label: `CMS/Tech: ${filters.cmsTech}` });
  if (filters.leadStatus !== 'all')
    activeChips.push({
      key: 'leadStatus',
      label: `Lead: ${filters.leadStatus.replace(/_/g, ' ')}`,
    });
  if (filters.dataQuality !== 'all')
    activeChips.push({
      key: 'dataQuality',
      label: `Quality: ${filters.dataQuality.replace(/_/g, ' ')}`,
    });

  const currentModeObj =
    SEARCH_MODES.find((m) => m.id === filters.queryMode) ?? SEARCH_MODES[0];

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;
  const duplicateRowsCount = items.filter((i) => (i.duplicates?.length ?? 0) > 0).length;
  const selectedItems = items.filter((item) => selectedIds.includes(item.id));
  const exportTargets = selectedItems.length > 0 ? selectedItems : items;
  const allOnPageSelected =
    items.length > 0 && items.every((item) => selectedIds.includes(item.id));

  const toggleSelectRow = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleSelectAllOnPage = () => {
    if (allOnPageSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((item) => item.id));
    }
  };

  const handleExportCsv = () => {
    if (exportTargets.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 10);
    const label = selectedItems.length > 0 ? 'selected' : `page-${page}`;
    downloadRecordsAsCsv(exportTargets, `fieldmark-search-${label}-${stamp}.csv`);
  };

  const handleExportXlsx = () => {
    if (exportTargets.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 10);
    const label = selectedItems.length > 0 ? 'selected' : `page-${page}`;
    downloadRecordsAsXlsx(exportTargets, `fieldmark-search-${label}-${stamp}.xlsx`);
  };

  const handleEnrichSelected = async () => {
    if (selectedIds.length === 0) return;
    setEnrichingSelected(true);
    setError(null);
    setEnrichBanner(null);
    try {
      const batch = selectedIds.slice(0, 25);
      const res = await authFetch('/api/enrichment/run', {
        method: 'POST',
        body: JSON.stringify({
          businessIds: batch,
          requestedFields: ['email', 'phone', 'website', 'social'],
        }),
      });
      const json = (await res.json()) as EnrichmentRunSummary & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Enrichment request failed.');
      setEnrichBanner(json);
      onChanged();
      await executeSearch(filters, page, pageSize, false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to enrich selected records.');
    } finally {
      setEnrichingSelected(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Lead Finder
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Searches your internal business database first, then checks Geoapify Places and
            configured external providers when needed. Save each business individually to Saved
            Leads.
          </p>
        </div>
      </div>

      {/* Central Search Panel */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 sm:p-5 space-y-4"
      >
        {/* Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {SEARCH_MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  updateFilter('queryMode', mode.id);
                  if (mode.id === 'advanced') setShowAdvanced(true);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filters.queryMode === mode.id
                    ? 'bg-[#0F766E]/12 text-[#0F766E] dark:bg-[#14B8A6]/15 dark:text-[#2DD4BF]'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => updateFilter('logic', 'AND')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                filters.logic === 'AND'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50'
                  : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              Match ALL (AND)
            </button>
            <button
              type="button"
              onClick={() => updateFilter('logic', 'OR')}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                filters.logic === 'OR'
                  ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-50'
                  : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200'
              }`}
            >
              Match ANY (OR)
            </button>
          </div>
        </div>

        {/* Primary Search Row */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4">
            <input
              type="text"
              value={filters.q}
              onChange={(e) => updateFilter('q', e.target.value)}
              placeholder={currentModeObj.placeholder}
              aria-label="Primary search query"
              className={inputClass}
            />
          </div>
          <div className="md:col-span-3">
            <input
              type="text"
              list="fieldmark-industry-list"
              value={filters.industry}
              onChange={(e) => updateFilter('industry', e.target.value)}
              placeholder="Industry / custom category"
              aria-label="Industry or custom category"
              className={inputClass}
            />
            <datalist id="fieldmark-industry-list">
              {INDUSTRY_SUGGESTIONS.map((item) => (
                <option key={item} value={item} />
              ))}
            </datalist>
          </div>
          <div className="md:col-span-3">
            <LocationAutocompleteInput
              value={locationQuery}
              selectedLocation={selectedLocation}
              onChangeText={handleLocationTextChange}
              onSelectLocation={handleSelectLocationSuggestion}
              onClear={handleClearLocation}
              placeholder="City, province, country..."
              className={inputClass}
              ariaLabel="Location (country, state, province, city, municipality, or district)"
            />
          </div>
          <div className="md:col-span-2 flex gap-2">
            <button
              type="submit"
              disabled={loading || geoLoading}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{loading || geoLoading ? 'Searching...' : 'Search'}</span>
            </button>
          </div>
        </div>

        {/* Toggle & Utility Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowAdvanced((s) => !s)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:text-[#0F766E] dark:hover:text-[#2DD4BF] cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{showAdvanced ? 'Hide Advanced Filters' : 'Advanced Filters'}</span>
            </button>
            {activeChips.length > 0 && (
              <button
                type="button"
                onClick={clearAllFilters}
                className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 underline cursor-pointer"
              >
                Clear all ({activeChips.length})
              </button>
            )}
          </div>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            Database-first search · Primary external provider: Geoapify Places API
          </span>
        </div>

        {/* Expandable Advanced Filters */}
        {showAdvanced && (
          <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className={labelClass}>Business name</label>
                <input
                  type="text"
                  value={filters.businessName}
                  onChange={(e) => updateFilter('businessName', e.target.value)}
                  placeholder="Exact or similar name"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Business status</label>
                <select
                  value={filters.businessStatus}
                  onChange={(e) => updateFilter('businessStatus', e.target.value)}
                  className={inputClass}
                >
                  <option value="all">Any status</option>
                  <option value="active">Active</option>
                  <option value="temporarily_closed">Temporarily closed</option>
                  <option value="permanently_closed">Permanently closed</option>
                  <option value="unknown">Unknown</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Contact lookup</label>
                <input
                  type="text"
                  value={filters.contactQuery}
                  onChange={(e) => updateFilter('contactQuery', e.target.value)}
                  placeholder="Email, phone, URL, or social"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Website CMS / tech</label>
                <input
                  type="text"
                  value={filters.cmsTech}
                  onChange={(e) => updateFilter('cmsTech', e.target.value)}
                  placeholder="e.g. WordPress, Shopify, Wix"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div>
                <label className={labelClass}>Country</label>
                <input
                  type="text"
                  value={filters.country}
                  onChange={(e) => updateFilter('country', e.target.value)}
                  placeholder="Philippines"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Province / State</label>
                <input
                  type="text"
                  value={filters.provinceState}
                  onChange={(e) => updateFilter('provinceState', e.target.value)}
                  placeholder="Quezon"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Municipality</label>
                <input
                  type="text"
                  value={filters.municipality}
                  onChange={(e) => updateFilter('municipality', e.target.value)}
                  placeholder="Sariaya"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Barangay / District</label>
                <input
                  type="text"
                  value={filters.barangayDistrict}
                  onChange={(e) => updateFilter('barangayDistrict', e.target.value)}
                  placeholder="Ibabang Dupay"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Street address</label>
                <input
                  type="text"
                  value={filters.streetAddress}
                  onChange={(e) => updateFilter('streetAddress', e.target.value)}
                  placeholder="Quezon Ave"
                  className={inputClass}
                />
              </div>
              <div>
                <label className={labelClass}>Postal code</label>
                <input
                  type="text"
                  value={filters.postalCode}
                  onChange={(e) => updateFilter('postalCode', e.target.value)}
                  placeholder="4301"
                  className={inputClass}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              <div>
                <label className={labelClass}>Has email</label>
                <select
                  value={filters.hasEmail}
                  onChange={(e) =>
                    updateFilter('hasEmail', e.target.value as BooleanFilter)
                  }
                  className={inputClass}
                >
                  <option value="any">Any</option>
                  <option value="yes">Yes</option>
                  <option value="no">No (missing)</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Professional email</label>
                <select
                  value={filters.hasProfessionalEmail}
                  onChange={(e) =>
                    updateFilter(
                      'hasProfessionalEmail',
                      e.target.value as BooleanFilter,
                    )
                  }
                  className={inputClass}
                >
                  <option value="any">Any</option>
                  <option value="yes">Custom domain</option>
                  <option value="no">Missing / free webmail</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Has phone</label>
                <select
                  value={filters.hasPhone}
                  onChange={(e) =>
                    updateFilter('hasPhone', e.target.value as BooleanFilter)
                  }
                  className={inputClass}
                >
                  <option value="any">Any</option>
                  <option value="yes">Yes</option>
                  <option value="no">No (missing)</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Has website</label>
                <select
                  value={filters.hasWebsite}
                  onChange={(e) =>
                    updateFilter('hasWebsite', e.target.value as BooleanFilter)
                  }
                  className={inputClass}
                >
                  <option value="any">Any</option>
                  <option value="yes">Yes</option>
                  <option value="no">No website</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Has social media</label>
                <select
                  value={filters.hasSocial}
                  onChange={(e) =>
                    updateFilter('hasSocial', e.target.value as BooleanFilter)
                  }
                  className={inputClass}
                >
                  <option value="any">Any</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Website condition</label>
                <select
                  value={filters.websiteCondition}
                  onChange={(e) => updateFilter('websiteCondition', e.target.value)}
                  className={inputClass}
                >
                  <option value="all">Any condition</option>
                  <option value="has_website">Has website</option>
                  <option value="no_website_found">No website found</option>
                  <option value="needs_verification">Needs verification</option>
                  <option value="unavailable">Website unavailable</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className={labelClass}>Lead qualification</label>
                <select
                  value={filters.leadStatus}
                  onChange={(e) => updateFilter('leadStatus', e.target.value)}
                  className={inputClass}
                >
                  <option value="all">All statuses</option>
                  <option value="not_saved">Not saved as lead</option>
                  {(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {LEAD_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelClass}>Data quality</label>
                <select
                  value={filters.dataQuality}
                  onChange={(e) => updateFilter('dataQuality', e.target.value)}
                  className={inputClass}
                >
                  <option value="all">Any quality</option>
                  <option value="complete">Complete records</option>
                  <option value="incomplete">Incomplete records</option>
                  <option value="verified">Verified records</option>
                  <option value="needs_verification">Needs verification</option>
                </select>
              </div>
              <div>
                <label className={labelClass}>Radius (km)</label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={filters.radiusKm}
                  onChange={(e) => updateFilter('radiusKm', e.target.value)}
                  placeholder="e.g. 25"
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelClass}>Center latitude</label>
                <input
                  type="number"
                  step="any"
                  value={filters.centerLat}
                  onChange={(e) => updateFilter('centerLat', e.target.value)}
                  placeholder="13.9314"
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className={labelClass}>Center longitude</label>
                <input
                  type="number"
                  step="any"
                  value={filters.centerLng}
                  onChange={(e) => updateFilter('centerLng', e.target.value)}
                  placeholder="121.6173"
                  className={`${inputClass} font-mono tabular-nums`}
                />
              </div>
            </div>
          </div>
        )}

        {/* Active removable filter controls */}
        {activeChips.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800/70">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => clearSingleFilter(chip.key)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-zinc-400 dark:hover:border-zinc-600 cursor-pointer"
              >
                <span>{chip.label}</span>
                <X className="w-3 h-3" />
              </button>
            ))}
          </div>
        )}
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      {enrichBanner && (
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-zinc-700 dark:text-zinc-300">
          <span>
            Enrichment finished: {enrichBanner.enrichedCount} enriched,{' '}
            {enrichBanner.skippedCount} skipped, {enrichBanner.failedCount} failed.
          </span>
          <button
            type="button"
            onClick={() => setEnrichBanner(null)}
            className="text-[11px] underline shrink-0 self-start sm:self-auto cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {dbMatchNotice && total > 0 && (
        <div
          role="status"
          className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="space-y-0.5 min-w-0">
            <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">
              Business Name already exists in your data.
            </div>
            <p className="text-xs text-amber-800 dark:text-amber-300">
              Showing {total} matching record{total === 1 ? '' : 's'} from your internal database.
              No duplicate record was created.
            </p>
          </div>
          <button
            type="button"
            disabled={geoLoading}
            onClick={() => {
              setExternalAutoNote(null);
              void executeLiveExternalSearch(filters, 1);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{geoLoading ? 'Searching...' : 'Search Internet Anyway'}</span>
          </button>
        </div>
      )}

      {externalAutoNote && (
        <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-300 flex items-center gap-2">
          <Globe className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF] shrink-0" />
          <span>{externalAutoNote}</span>
        </div>
      )}

      {!(externalAutoNote && items.length === 0 && !loading) && (
      <>
      {/* Results Summary Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-zinc-500 dark:text-zinc-400">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100 font-medium">
            {total}
          </span>
          <span>{total === 1 ? 'record' : 'records'} found</span>
          <span aria-hidden="true">·</span>
          <span>
            Page <span className="font-mono tabular-nums">{page}</span> of{' '}
            <span className="font-mono tabular-nums">{totalPages}</span>
          </span>
          {duplicateRowsCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                <AlertTriangle className="w-3 h-3" />
                <span>{duplicateRowsCount} with matching branch/duplicate records</span>
              </span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {items.length > 0 && (
            <>
              {selectedItems.length > 0 && (
                <>
                  <span className="text-[11px] font-medium text-[#0F766E] dark:text-[#2DD4BF]">
                    {selectedItems.length} selected
                  </span>
                  <button
                    type="button"
                    disabled={enrichingSelected}
                    onClick={() => void handleEnrichSelected()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] disabled:opacity-50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{enrichingSelected ? 'Enriching...' : 'Enrich Missing'}</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{selectedItems.length > 0 ? 'Export Selected CSV' : 'Export Page CSV'}</span>
              </button>
              <button
                type="button"
                onClick={handleExportXlsx}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{selectedItems.length > 0 ? 'Export Selected XLSX' : 'Export Page XLSX'}</span>
              </button>
            </>
          )}
          <label htmlFor="sort-select" className="sr-only">
            Sort results
          </label>
          <select
            id="sort-select"
            value={`${filters.sortBy}:${filters.sortDir}`}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':') as [
                SortField,
                'asc' | 'desc',
              ];
              const next = { ...filters, sortBy: field, sortDir: dir };
              setFilters(next);
              void executeSearch(next, 1, pageSize, false);
            }}
            className="px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300"
          >
            <option value="createdAt:desc">Newest first</option>
            <option value="createdAt:asc">Oldest first</option>
            <option value="businessName:asc">Name A–Z</option>
            <option value="businessName:desc">Name Z–A</option>
            <option value="industry:asc">Industry A–Z</option>
            <option value="city:asc">City A–Z</option>
            <option value="rating:desc">Highest rating</option>
            <option value="dataQuality:asc">Data quality</option>
          </select>
        </div>
      </div>

      {/* Results Container */}
      <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            Running database search...
          </div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              No business records matched your search criteria
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              Try switching to OR logic or clearing one or more filters. Submitting a search will
              automatically check Geoapify Places and configured external providers when no
              internal match is found.
            </p>
            {activeChips.length > 0 && (
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Clear Filters
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Sortable Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[1380px]">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 bg-zinc-50/60 dark:bg-zinc-900/40">
                  <tr>
                    <th className="py-3 pl-4 pr-2 w-10">
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        onChange={toggleSelectAllOnPage}
                        aria-label="Select all businesses on this page"
                        className="rounded border-zinc-300 dark:border-zinc-700 accent-[#0F766E] dark:accent-[#14B8A6] cursor-pointer"
                      />
                    </th>
                    <SortTh label="Business" field="businessName" sortBy={filters.sortBy} onSort={handleSort} />
                    <SortTh label="Industry" field="industry" sortBy={filters.sortBy} onSort={handleSort} />
                    <th className="py-3 px-3 font-medium whitespace-nowrap">Address</th>
                    <th className="py-3 px-3 font-medium whitespace-nowrap">Email Address</th>
                    <th className="py-3 px-3 font-medium whitespace-nowrap">Phone Number</th>
                    <th className="py-3 px-3 font-medium whitespace-nowrap">Website</th>
                    <th className="py-3 px-3 font-medium whitespace-nowrap">Facebook / Social</th>
                    <SortTh label="Rating / Reviews" field="rating" sortBy={filters.sortBy} onSort={handleSort} />
                    <th className="py-3 px-3 font-medium whitespace-nowrap">Data Source</th>
                    <SortTh label="Verification" field="dataQuality" sortBy={filters.sortBy} onSort={handleSort} />
                    <SortTh label="Lead Status" field="leadStatus" sortBy={filters.sortBy} onSort={handleSort} />
                    <th className="py-3 px-4 font-medium text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {items.map((biz) => {
                    const isOpen = expandedId === biz.id;
                    const safeWeb = safeExternalUrl(biz.website);
                    const safeSocial = safeExternalUrl(biz.socialUrl);
                    const safeSrc = safeExternalUrl(biz.sourceUrl);
                    const dupCount = biz.duplicates?.length ?? 0;
                    const combinedAddress = formatCombinedAddress(biz);

                    return (
                      <RowGroup key={biz.id} isOpen={isOpen}>
                        <tr
                          className={`hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors align-top ${
                            selectedIds.includes(biz.id)
                              ? 'bg-[#0F766E]/5 dark:bg-[#14B8A6]/8'
                              : ''
                          }`}
                        >
                          <td className="py-3 pl-4 pr-2 w-10">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(biz.id)}
                              onChange={() => toggleSelectRow(biz.id)}
                              aria-label={`Select ${biz.businessName}`}
                              className="rounded border-zinc-300 dark:border-zinc-700 accent-[#0F766E] dark:accent-[#14B8A6] cursor-pointer mt-1"
                            />
                          </td>
                          <td className="py-3 px-3 min-w-[290px]">
                            <div className="flex items-center gap-2">
                              {biz.leadId ? (
                                <button
                                  type="button"
                                  disabled
                                  className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 whitespace-nowrap cursor-default"
                                >
                                  <span>Added ✓</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={Boolean(dbSavingIds[biz.id])}
                                  onClick={() => void handleSaveAsLead(biz.id)}
                                  className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] whitespace-nowrap cursor-pointer disabled:opacity-60"
                                >
                                  <Plus className="w-3 h-3" />
                                  <span>
                                    {dbSavingIds[biz.id] ? 'Saving...' : 'Add Business'}
                                  </span>
                                </button>
                              )}
                              <div className="font-medium text-zinc-900 dark:text-zinc-100 min-w-0">
                                {biz.businessName}
                              </div>
                            </div>
                            {(biz.branchName || biz.parentCompanyName || dupCount > 0) && (
                              <div className="text-[11px] text-zinc-500 mt-1 space-x-1.5">
                                {biz.branchName && <span>{biz.branchName}</span>}
                                {biz.parentCompanyName && (
                                  <span>· Branch of {biz.parentCompanyName}</span>
                                )}
                                {dupCount > 0 && (
                                  <span className="text-amber-700 dark:text-amber-400">
                                    · {dupCount} match{dupCount > 1 ? 'es' : ''}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                            {biz.industry || <span className="text-zinc-500">Not found</span>}
                          </td>
                          <td
                            className="py-3 px-3 text-zinc-600 dark:text-zinc-300 min-w-[240px] max-w-[340px]"
                            title={combinedAddress || undefined}
                          >
                            {combinedAddress || <span className="text-zinc-500">Not found</span>}
                          </td>
                          <td className="py-3 px-3 font-mono whitespace-nowrap">
                            {biz.email ? (
                              <span className="text-zinc-800 dark:text-zinc-200">{biz.email}</span>
                            ) : (
                              <span className="text-zinc-500 font-sans">Not found</span>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                            {biz.phone ? (
                              <span className="text-zinc-800 dark:text-zinc-200">{biz.phone}</span>
                            ) : (
                              <span className="text-zinc-500 font-sans">Not found</span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {safeWeb ? (
                              <a
                                href={safeWeb}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
                              >
                                <span className="max-w-[140px] truncate">
                                  {biz.websiteDomain || new URL(safeWeb).hostname}
                                </span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-zinc-500">
                                {formatWebsiteStatus(biz.websiteStatus)}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {safeSocial ? (
                              <a
                                href={safeSocial}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
                              >
                                <span>Open page</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-zinc-500">Not found</span>
                            )}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap text-zinc-700 dark:text-zinc-300">
                            {biz.rating ? (
                              <span>
                                {Number(biz.rating).toFixed(1)}
                                {biz.reviewCount !== null ? ` (${biz.reviewCount})` : ''}
                              </span>
                            ) : (
                              <span className="text-zinc-500 font-sans">Not found</span>
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-zinc-600 dark:text-zinc-400">
                            {safeSrc ? (
                              <a
                                href={safeSrc}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 hover:underline"
                              >
                                <span>{biz.sourceName}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              biz.sourceName
                            )}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap text-zinc-600 dark:text-zinc-300">
                            {formatVerificationLabel(biz.verificationSummary)}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            {biz.leadId && biz.leadStatus ? (
                              <select
                                aria-label={`Lead status for ${biz.businessName}`}
                                value={biz.leadStatus}
                                disabled={busyId === biz.leadId}
                                onChange={(e) =>
                                  void handleStatusChange(
                                    biz.leadId!,
                                    e.target.value as LeadStatus,
                                  )
                                }
                                className="px-2 py-1 text-[11px] rounded-md bg-zinc-50 dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200"
                              >
                                {(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map(
                                  (st) => (
                                    <option key={st} value={st}>
                                      {LEAD_STATUS_LABELS[st]}
                                    </option>
                                  ),
                                )}
                              </select>
                            ) : (
                              <span className="text-[11px] text-zinc-500">Not saved</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2.5 justify-end">
                              <button
                                type="button"
                                onClick={() => setExpandedId(isOpen ? null : biz.id)}
                                className="inline-flex items-center gap-1 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-50 cursor-pointer"
                              >
                                <span>{isOpen ? 'Hide' : 'Expand'}</span>
                                {isOpen ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete ${biz.businessName}`}
                                disabled={busyId === biz.id}
                                onClick={() => void handleDelete(biz.id)}
                                className="text-zinc-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {isOpen && (
                          <tr className="bg-zinc-50/70 dark:bg-zinc-900/40">
                            <td colSpan={13} className="px-5 py-5">
                              <ExpandedBusinessDetail
                                biz={biz}
                                companyOptions={data?.companyOptions ?? []}
                                onLinkParent={handleParentChange}
                                busy={busyId === biz.id}
                              />
                            </td>
                          </tr>
                        )}
                      </RowGroup>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Compact Cards (Android / narrow viewports) */}
            <div className="md:hidden divide-y divide-zinc-200 dark:divide-zinc-800">
              {items.map((biz) => {
                const isOpen = expandedId === biz.id;
                const safeWeb = safeExternalUrl(biz.website);
                const combinedAddress = formatCombinedAddress(biz);
                return (
                  <div
                    key={biz.id}
                    className={`p-4 space-y-2.5 ${
                      selectedIds.includes(biz.id)
                        ? 'bg-[#0F766E]/5 dark:bg-[#14B8A6]/8'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(biz.id)}
                          onChange={() => toggleSelectRow(biz.id)}
                          aria-label={`Select ${biz.businessName}`}
                          className="rounded border-zinc-300 dark:border-zinc-700 accent-[#0F766E] dark:accent-[#14B8A6] cursor-pointer mt-1 shrink-0"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {biz.leadId ? (
                              <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                                <span>Added ✓</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={Boolean(dbSavingIds[biz.id])}
                                onClick={() => void handleSaveAsLead(biz.id)}
                                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md bg-[#0F766E] dark:bg-[#14B8A6] text-white dark:text-[#09090B] whitespace-nowrap cursor-pointer disabled:opacity-60"
                              >
                                <Plus className="w-3 h-3" />
                                <span>{dbSavingIds[biz.id] ? 'Saving...' : 'Add Business'}</span>
                              </button>
                            )}
                            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 break-words">
                              {biz.businessName}
                            </span>
                          </div>
                          <div className="text-xs text-zinc-500">
                            {[biz.branchName, biz.industry]
                              .filter(Boolean)
                              .join(' · ') || 'Uncategorized'}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : biz.id)}
                        className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] shrink-0 py-1 px-1.5"
                      >
                        {isOpen ? 'Hide' : 'Details'}
                      </button>
                    </div>
                    <div className="text-xs space-y-1 text-zinc-600 dark:text-zinc-300">
                      <div>
                        Address: {combinedAddress || 'Not found'}
                      </div>
                      <div>
                        Email: <span className="font-mono">{biz.email || 'Not found'}</span>
                      </div>
                      <div>
                        Phone: <span className="font-mono tabular-nums">{biz.phone || 'Not found'}</span>
                      </div>
                      <div>
                        Website:{' '}
                        {safeWeb ? (
                          <a
                            href={safeWeb}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#0F766E] dark:text-[#2DD4BF] underline"
                          >
                            {biz.websiteDomain || 'Visit'}
                          </a>
                        ) : (
                          formatWebsiteStatus(biz.websiteStatus)
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2">
                      {biz.leadId && biz.leadStatus ? (
                        <select
                          value={biz.leadStatus}
                          onChange={(e) =>
                            void handleStatusChange(
                              biz.leadId!,
                              e.target.value as LeadStatus,
                            )
                          }
                          className="px-2.5 py-1.5 text-xs rounded-md bg-zinc-50 dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700"
                        >
                          {(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map(
                            (st) => (
                              <option key={st} value={st}>
                                {LEAD_STATUS_LABELS[st]}
                              </option>
                            ),
                          )}
                        </select>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        onClick={() => void handleDelete(biz.id)}
                        className="text-xs text-zinc-500 hover:text-red-500 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                    {isOpen && (
                      <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800">
                        <ExpandedBusinessDetail
                          biz={biz}
                          companyOptions={data?.companyOptions ?? []}
                          onLinkParent={handleParentChange}
                          busy={busyId === biz.id}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Pagination Footer */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 text-xs">
              <div className="text-zinc-500 dark:text-zinc-400">
                Showing <span className="font-mono tabular-nums">{items.length}</span> of{' '}
                <span className="font-mono tabular-nums">{total}</span> results (page size:{' '}
                <span className="font-mono tabular-nums">{pageSize}</span>)
              </div>
              <div className="flex items-center gap-2">
                {data?.hasMore && (
                  <button
                    type="button"
                    onClick={() => {
                      const nextSize = Math.min(pageSize + 20, 100);
                      setPageSize(nextSize);
                      void executeSearch(filters, 1, nextSize, false);
                    }}
                    className="px-3 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                  >
                    Load more
                  </button>
                )}
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => {
                    const prev = Math.max(1, page - 1);
                    setPage(prev);
                    void executeSearch(filters, prev, pageSize, false);
                  }}
                  className="px-3 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                >
                  Previous
                </button>
                <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-300 px-1">
                  {page} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => {
                    const next = Math.min(totalPages, page + 1);
                    setPage(next);
                    void executeSearch(filters, next, pageSize, false);
                  }}
                  className="px-3 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
      </>
      )}

      {(geoLoading || geoData || geoError) && (
        <div className="space-y-4">
          {geoError && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-400">
              {geoError}
            </div>
          )}

          {geoRowFeedback && (
            <div
              className={`rounded-lg border px-4 py-3 text-xs flex items-center justify-between gap-2 ${
                geoRowFeedback.type === 'success'
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-400'
              }`}
            >
              <span>{geoRowFeedback.text}</span>
              <button
                type="button"
                onClick={() => setGeoRowFeedback(null)}
                className="text-[11px] underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {geoData && !geoData.configured && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-5 space-y-1.5">
              <div className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                Geoapify API key not configured
              </div>
              <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                {geoData.message ||
                  'Add GEOAPIFY_API_KEY in server environment secrets to run live external searches starting with Geoapify Places. No placeholder results are shown.'}
              </p>
            </div>
          )}

          {geoData && geoData.configured && !geoData.ok && geoData.message && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
              {geoData.message}
            </div>
          )}

          <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
            {geoLoading ? (
              <div className="p-10 text-center text-sm text-zinc-500">
                Searching external providers starting with Geoapify Places API...
              </div>
            ) : !geoData ? null : geoData.items.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                  No additional businesses returned by external providers
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Try broadening your business name, category, city, or radius and search again.
                </p>
              </div>
            ) : (
              <>
                <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    External results: <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100 font-medium">{geoData.items.length}</span>{' '}
                    business{geoData.items.length === 1 ? '' : 'es'} · Page{' '}
                    <span className="font-mono tabular-nums">{geoPage}</span>
                    {geoData.cacheHit ? ' · Served from cache' : ''}
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    {(geoData.providersChecked ?? []).length > 0 ? (
                      geoData.providersChecked!.map((p) => (
                        <span key={p.providerKey} className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {p.displayName}: {p.status === 'ok' ? `${p.found} found${p.cacheHit ? ' (cached)' : ''}` : p.status.replace(/_/g, ' ')}
                        </span>
                      ))
                    ) : (
                      <span>Source: Geoapify Places API</span>
                    )}
                  </span>
                </div>

                {/* Desktop Live External Results Table with inline + Add Business / Added ✓ before Business Name */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs min-w-[960px]">
                    <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 bg-zinc-50/60 dark:bg-zinc-900/40">
                      <tr>
                        <th className="py-3 px-4 font-medium">Business</th>
                        <th className="py-3 px-3 font-medium">Category</th>
                        <th className="py-3 px-3 font-medium">Address</th>
                        <th className="py-3 px-3 font-medium">Phone</th>
                        <th className="py-3 px-3 font-medium">Website</th>
                        <th className="py-3 px-3 font-medium">Coordinates</th>
                        <th className="py-3 px-3 font-medium">Source</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                      {geoData.items.map((item, idx) => {
                        const rowKey = getGeoRowKey(item, idx);
                        const isSaving = Boolean(geoSavingKeys[rowKey]);
                        const safeWeb = safeExternalUrl(item.website);
                        const combinedAddress = formatCombinedAddress(item);
                        return (
                          <tr
                            key={rowKey}
                            className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors align-middle"
                          >
                            <td className="py-3 px-4 min-w-[290px]">
                              <div className="flex items-center gap-2">
                                {item.isSaved ? (
                                  <button
                                    type="button"
                                    disabled
                                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 whitespace-nowrap cursor-default"
                                  >
                                    <span>Added ✓</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => void handleSaveSingleGeoapify(item, idx)}
                                    className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" />
                                    <span>{isSaving ? 'Saving...' : 'Add Business'}</span>
                                  </button>
                                )}
                                <div className="font-medium text-zinc-900 dark:text-zinc-100 min-w-0">
                                  {item.businessName}
                                </div>
                              </div>
                              <div className="text-[11px] text-zinc-500 mt-1">
                                Retrieved {new Date(item.retrievedAt).toLocaleDateString()}
                                {item.alreadyInDatabase && !item.isSaved ? (
                                  <span className="text-amber-700 dark:text-amber-400">
                                    {' '}· Already in database
                                  </span>
                                ) : null}
                              </div>
                            </td>
                            <td className="py-3 px-3 text-zinc-700 dark:text-zinc-300">
                              {item.industry || <span className="text-zinc-500">Not available</span>}
                            </td>
                            <td
                              className="py-3 px-3 text-zinc-600 dark:text-zinc-300 min-w-[240px] max-w-[340px]"
                              title={combinedAddress || undefined}
                            >
                              {combinedAddress || <span className="text-zinc-500">Not available</span>}
                            </td>
                            <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap text-zinc-700 dark:text-zinc-300">
                              {item.phone || <span className="text-zinc-500 font-sans">Not available</span>}
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              {safeWeb ? (
                                <a
                                  href={safeWeb}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
                                >
                                  <span className="max-w-[140px] truncate">
                                    {new URL(safeWeb).hostname}
                                  </span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              ) : (
                                <span className="text-zinc-500">Not available</span>
                              )}
                            </td>
                            <td className="py-3 px-3 font-mono tabular-nums text-[11px] text-zinc-500 whitespace-nowrap">
                              {item.latitude !== null && item.longitude !== null
                                ? `${item.latitude.toFixed(4)}, ${item.longitude.toFixed(4)}`
                                : '—'}
                            </td>
                            <td className="py-3 px-3 text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                              {item.sourceName}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Cards with inline + Add Business / Added ✓ before Business Name */}
                <div className="md:hidden divide-y divide-zinc-200 dark:divide-zinc-800">
                  {geoData.items.map((item, idx) => {
                    const rowKey = getGeoRowKey(item, idx);
                    const isSaving = Boolean(geoSavingKeys[rowKey]);
                    const safeWeb = safeExternalUrl(item.website);
                    const combinedAddress = formatCombinedAddress(item);
                    return (
                      <div key={rowKey} className="p-4 space-y-2 text-xs">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.isSaved ? (
                              <span className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                                <span>Added ✓</span>
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={isSaving}
                                onClick={() => void handleSaveSingleGeoapify(item, idx)}
                                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-md bg-[#0F766E] dark:bg-[#14B8A6] text-white dark:text-[#09090B] whitespace-nowrap cursor-pointer disabled:opacity-60"
                              >
                                <Plus className="w-3 h-3" />
                                <span>{isSaving ? 'Saving...' : 'Add Business'}</span>
                              </button>
                            )}
                            <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 break-words">
                              {item.businessName}
                            </span>
                          </div>
                          <div className="text-zinc-500">
                            {item.industry || 'Category unavailable'}
                          </div>
                          {item.alreadyInDatabase && !item.isSaved && (
                            <div className="text-[11px] text-amber-700 dark:text-amber-400">
                              Already in database
                            </div>
                          )}
                        </div>
                        <div className="text-zinc-600 dark:text-zinc-300 space-y-1">
                          <div>Address: {combinedAddress || 'Not available'}</div>
                          <div>Phone: <span className="font-mono">{item.phone || 'Not available'}</span></div>
                          <div>Source: {item.sourceName}</div>
                          <div>
                            Website:{' '}
                            {safeWeb ? (
                              <a
                                href={safeWeb}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[#0F766E] dark:text-[#2DD4BF] underline"
                              >
                                {new URL(safeWeb).hostname}
                              </a>
                            ) : (
                              'Not available'
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Pagination Footer */}
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-zinc-200 dark:border-zinc-800 text-xs">
                  <span className="text-zinc-500">
                    Page <span className="font-mono tabular-nums">{geoPage}</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={geoPage <= 1 || geoLoading}
                      onClick={() => void executeLiveExternalSearch(filters, Math.max(1, geoPage - 1))}
                      className="px-3 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      disabled={!geoData.hasMore || geoLoading}
                      onClick={() => void executeLiveExternalSearch(filters, geoPage + 1)}
                      className="px-3 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function RowGroup({
  children,
}: {
  isOpen: boolean;
  children: React.ReactNode;
}) {
  return <>{children}</>;
}

function SortTh({
  label,
  field,
  sortBy,
  onSort,
}: {
  label: string;
  field: SortField;
  sortBy: SortField;
  onSort: (field: SortField) => void;
}) {
  const active = sortBy === field;
  return (
    <th className="py-3 px-3 font-medium whitespace-nowrap">
      <button
        type="button"
        onClick={() => onSort(field)}
        className={`inline-flex items-center gap-1 cursor-pointer hover:text-zinc-900 dark:hover:text-zinc-100 ${
          active ? 'text-[#0F766E] dark:text-[#2DD4BF]' : ''
        }`}
      >
        <span>{label}</span>
        <ArrowUpDown className="w-3 h-3 opacity-60" />
      </button>
    </th>
  );
}

function ExpandedBusinessDetail({
  biz,
  companyOptions,
  onLinkParent,
  busy,
}: {
  biz: BusinessRecord;
  companyOptions: Array<{
    id: number;
    businessName: string;
    branchName: string | null;
    city: string | null;
  }>;
  onLinkParent: (businessId: number, parentCompanyId: number | null) => Promise<void>;
  busy: boolean;
}) {
  const safeSrc = safeExternalUrl(biz.sourceUrl);
  const availableParents = companyOptions.filter((opt) => opt.id !== biz.id);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-5 text-xs">
      <div className="space-y-2">
        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
          Location breakdown
        </div>
        <dl className="space-y-1 text-zinc-600 dark:text-zinc-300">
          <div>Street: {biz.streetAddress || 'Not found'}</div>
          <div>Barangay / District: {biz.barangayDistrict || 'Not found'}</div>
          <div>Municipality: {biz.municipality || 'Not found'}</div>
          <div>Postal code: {biz.postalCode || 'Not found'}</div>
          {biz.distanceKm !== null && biz.distanceKm !== undefined && (
            <div className="font-mono tabular-nums">
              Distance from center: {biz.distanceKm} km
            </div>
          )}
          <div>
            Status: {formatVerificationLabel(biz.locationVerificationStatus)}
          </div>
        </dl>
      </div>

      <div className="space-y-2">
        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
          Contacts, web & profile
        </div>
        <dl className="space-y-1 text-zinc-600 dark:text-zinc-300">
          <div>
            Email status: {formatVerificationLabel(biz.emailVerificationStatus)}
          </div>
          <div>
            Phone status: {formatVerificationLabel(biz.phoneVerificationStatus)}
          </div>
          <div>Website CMS / Tech: {biz.cmsOrTech || 'Not checked'}</div>
          <div>Operating hours: {biz.operatingHours || 'Not found'}</div>
          <div>Products / services: {biz.productsServices || 'Not found'}</div>
          <div>Description: {biz.description || 'Not found'}</div>
        </dl>
      </div>

      <div className="space-y-2">
        <div className="font-semibold text-zinc-900 dark:text-zinc-100">
          Source & attribution
        </div>
        <dl className="space-y-1 text-zinc-600 dark:text-zinc-300">
          <div>Provider: {biz.sourceName}</div>
          <div>
            Source URL:{' '}
            {safeSrc ? (
              <a
                href={safeSrc}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
              >
                Open original source
              </a>
            ) : (
              'Not provided'
            )}
          </div>
          <div>
            Retrieved:{' '}
            <span className="font-mono tabular-nums">
              {biz.retrievedAt
                ? new Date(biz.retrievedAt).toLocaleString()
                : 'Not recorded'}
            </span>
          </div>
          <div>
            Data quality: {biz.dataQualityStatus.replace(/_/g, ' ')}
          </div>
          <div>Business status: {biz.businessStatus || 'active'}</div>
        </dl>
      </div>

      <div className="space-y-3">
        <div className="space-y-1.5">
          <div className="font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
            <span>Parent company link</span>
          </div>
          <p className="text-[11px] text-zinc-500">
            Associate separate branch locations with one parent company without merging records.
          </p>
          <select
            aria-label={`Parent company for ${biz.businessName}`}
            disabled={busy}
            value={biz.parentCompanyId ?? ''}
            onChange={(e) => {
              const val = e.target.value ? Number(e.target.value) : null;
              void onLinkParent(biz.id, val);
            }}
            className="w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200"
          >
            <option value="">Standalone / parent record</option>
            {availableParents.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.businessName}
                {opt.branchName ? ` — ${opt.branchName}` : ''}
                {opt.city ? ` (${opt.city})` : ''}
              </option>
            ))}
          </select>
        </div>

        {(biz.duplicates?.length ?? 0) > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <div className="font-semibold text-amber-700 dark:text-amber-400">
              Matching records detected
            </div>
            <ul className="space-y-1 text-[11px] text-zinc-600 dark:text-zinc-300">
              {biz.duplicates!.map((dup) => (
                <li key={dup.businessId}>
                  <span className="font-medium">{dup.businessName}</span>
                  {dup.branchName ? ` (${dup.branchName})` : ''}
                  {dup.city ? ` · ${dup.city}` : ''} —{' '}
                  {dup.sameLocation ? 'Potential duplicate' : 'Separate branch'} via{' '}
                  {dup.reasons.join(', ')}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
