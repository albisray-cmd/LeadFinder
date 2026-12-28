export type ProviderCategory =
  | 'location'
  | 'web_search'
  | 'enrichment'
  | 'website_check'
  | 'sheets';

export type EnrichableField =
  | 'email'
  | 'phone'
  | 'website'
  | 'social'
  | 'description'
  | 'address'
  | 'rating';

export type LocationSuggestionType =
  | 'country'
  | 'state_region'
  | 'province'
  | 'city'
  | 'municipality'
  | 'district_locality';

export interface LocationSuggestionItem {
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

export interface SearchQueryInput {
  query?: string;
  businessName?: string;
  industry?: string;
  country?: string;
  provinceState?: string;
  city?: string;
  municipality?: string;
  barangayDistrict?: string;
  postalCode?: string;
  locationType?: LocationSuggestionType | null;
  placeId?: string | null;
  radiusKm?: number;
  centerLat?: number | null;
  centerLng?: number | null;
  limit?: number;
}

export interface DiscoveredSocialLink {
  platform: 'facebook' | 'instagram' | 'linkedin' | 'x' | 'youtube' | 'tiktok' | 'other';
  url: string;
  handle?: string | null;
}

export interface DiscoveredBusiness {
  businessName: string;
  branchName?: string | null;
  industry?: string | null;
  description?: string | null;
  operatingHours?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  fullAddress?: string | null;
  streetAddress?: string | null;
  municipality?: string | null;
  city?: string | null;
  provinceState?: string | null;
  country?: string | null;
  postalCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  socials?: DiscoveredSocialLink[];
  externalProviderId?: string | null;
  sourceName: string;
  sourceUrl?: string | null;
  providerKey: string;
  rawMetadata?: Record<string, unknown>;
}

export interface AdapterSearchResult {
  items: DiscoveredBusiness[];
  endpoint: string;
  statusCode: number;
  latencyMs: number;
}

export interface EnrichmentLookupInput {
  businessName: string;
  city?: string | null;
  provinceState?: string | null;
  country?: string | null;
  website?: string | null;
  websiteDomain?: string | null;
  missingFields: EnrichableField[];
}

export interface EnrichmentFieldFindings {
  email?: string | null;
  emailVerified?: boolean;
  phone?: string | null;
  website?: string | null;
  social?: DiscoveredSocialLink | null;
  description?: string | null;
  fullAddress?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  sourceUrl?: string | null;
  sourceName: string;
  endpoint: string;
  statusCode: number;
  latencyMs: number;
}

export interface ProviderTestResult {
  ok: boolean;
  status: 'ok' | 'not_configured' | 'error';
  message: string;
  statusCode: number | null;
  latencyMs: number | null;
  testedAt: string;
}

export interface ProviderDefinition {
  providerKey: string;
  displayName: string;
  category: ProviderCategory;
  envVarName: string;
  description: string;
  setupInstructions: string;
  defaultDailyLimit: number;
  defaultMonthlyLimit: number;
  defaultCacheTtlHours: number;
  estimatedCostPerRequest: string | null;
  phaseLabel: string;
}

export interface SearchProviderAdapter {
  definition: ProviderDefinition;
  isConfigured: () => boolean;
}
