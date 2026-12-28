import type {
  AdapterSearchResult,
  DiscoveredBusiness,
  DiscoveredSocialLink,
  EnrichmentFieldFindings,
  EnrichmentLookupInput,
  LocationSuggestionItem,
  LocationSuggestionType,
  ProviderTestResult,
  SearchQueryInput,
} from './types.ts';

const REQUEST_TIMEOUT_MS = 12000;

export function sanitizeHttpUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractDomain(raw: string | null | undefined): string | null {
  const clean = sanitizeHttpUrl(raw);
  if (!clean) return null;
  try {
    return new URL(clean).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

function redactSecrets(message: string, secret: string | undefined): string {
  if (!secret || !secret.trim()) return message;
  return message.split(secret).join('[REDACTED]');
}

function classifySocialUrl(rawUrl: string): DiscoveredSocialLink | null {
  const clean = sanitizeHttpUrl(rawUrl);
  if (!clean) return null;
  let host = '';
  let pathname = '';
  try {
    const u = new URL(clean);
    host = u.hostname.toLowerCase().replace(/^www\./, '');
    pathname = u.pathname;
  } catch {
    return null;
  }
  const handle = pathname.split('/').filter(Boolean)[0] ?? null;
  if (host.includes('facebook.com') || host === 'fb.com') {
    return { platform: 'facebook', url: clean, handle };
  }
  if (host.includes('instagram.com')) {
    return { platform: 'instagram', url: clean, handle };
  }
  if (host.includes('linkedin.com')) {
    return { platform: 'linkedin', url: clean, handle };
  }
  if (host === 'x.com' || host.includes('twitter.com')) {
    return { platform: 'x', url: clean, handle };
  }
  if (host.includes('youtube.com')) {
    return { platform: 'youtube', url: clean, handle };
  }
  if (host.includes('tiktok.com')) {
    return { platform: 'tiktok', url: clean, handle };
  }
  return null;
}

const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const IGNORED_EMAIL_SUFFIXES = ['.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', 'sentry.io', 'example.com'];

function extractPublicEmail(text: string): string | null {
  const matches = text.match(EMAIL_REGEX) ?? [];
  for (const m of matches) {
    const lower = m.toLowerCase();
    if (IGNORED_EMAIL_SUFFIXES.some((s) => lower.endsWith(s) || lower.includes(s))) {
      continue;
    }
    return lower;
  }
  return null;
}

const PHONE_REGEX = /(?:\+?\d[\d\s().-]{7,}\d)/;
function extractPhone(text: string): string | null {
  const m = text.match(PHONE_REGEX);
  if (!m) return null;
  const digits = m[0].replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return m[0].trim();
}

const DIRECTORY_DOMAINS = [
  'facebook.com',
  'instagram.com',
  'linkedin.com',
  'twitter.com',
  'x.com',
  'youtube.com',
  'tiktok.com',
  'yelp.com',
  'yellowpages.com',
  'tripadvisor.com',
  'google.com',
  'wikipedia.org',
  'mapquest.com',
  'foursquare.com',
];

function isLikelyOfficialWebsite(url: string): boolean {
  const domain = extractDomain(url);
  if (!domain) return false;
  return !DIRECTORY_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}

export function buildSearchQueryString(input: SearchQueryInput): string {
  const parts = [
    input.businessName,
    input.query,
    input.industry,
    input.municipality,
    input.city,
    input.provinceState,
    input.country,
    input.postalCode,
  ]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  return parts.join(' ').trim();
}

function mapIndustryToGeoapifyCategory(industry: string | undefined): string {
  const lower = (industry ?? '').toLowerCase().trim();
  if (!lower) return 'commercial';
  if (lower.includes('restaurant') || lower.includes('food') || lower.includes('diner') || lower.includes('cafe') || lower.includes('coffee')) {
    return 'catering';
  }
  if (lower.includes('hotel') || lower.includes('resort') || lower.includes('lodging') || lower.includes('inn')) {
    return 'accommodation';
  }
  if (lower.includes('dental') || lower.includes('dentist')) return 'healthcare.dentist';
  if (lower.includes('clinic') || lower.includes('hospital') || lower.includes('medical') || lower.includes('health')) {
    return 'healthcare';
  }
  if (lower.includes('auto') || lower.includes('car') || lower.includes('vehicle') || lower.includes('repair')) {
    return 'service.vehicle';
  }
  if (lower.includes('real estate') || lower.includes('property')) return 'office.estate_agent';
  if (lower.includes('marketing') || lower.includes('agency') || lower.includes('office') || lower.includes('consult') || lower.includes('law') || lower.includes('account')) {
    return 'office';
  }
  if (lower.includes('construction') || lower.includes('weld') || lower.includes('fabricat') || lower.includes('manufactur') || lower.includes('industrial')) {
    return 'commercial,production,building';
  }
  if (lower.includes('salon') || lower.includes('spa') || lower.includes('beauty')) return 'service.beauty';
  if (lower.includes('school') || lower.includes('education') || lower.includes('academy')) return 'education';
  if (lower.includes('gym') || lower.includes('fitness')) return 'sport.fitness';
  if (lower.includes('bank') || lower.includes('finance')) return 'service.financial';
  return 'commercial,service,office';
}

interface GeoapifyGeocodeResponse {
  features?: Array<{
    properties?: {
      lat?: number;
      lon?: number;
      place_id?: string;
      city?: string;
      state?: string;
      country?: string;
      formatted?: string;
    };
  }>;
}

interface GeoapifyPlacesResponse {
  features?: Array<{
    properties?: {
      place_id?: string;
      name?: string;
      categories?: string[];
      formatted?: string;
      address_line1?: string;
      address_line2?: string;
      street?: string;
      housenumber?: string;
      suburb?: string;
      district?: string;
      city?: string;
      county?: string;
      state?: string;
      country?: string;
      postcode?: string;
      lat?: number;
      lon?: number;
      website?: string;
      contact?: {
        phone?: string;
        email?: string;
      };
      opening_hours?: string;
      datasource?: {
        sourcename?: string;
        url?: string;
      };
    };
  }>;
}

export async function searchGeoapifyPlaces(
  input: SearchQueryInput & { offset?: number },
): Promise<AdapterSearchResult & { hasMore: boolean; rateLimited?: boolean }> {
  const apiKey = process.env.GEOAPIFY_API_KEY?.trim();
  if (!apiKey) throw new Error('GEOAPIFY_API_KEY is not configured.');

  const limit = Math.min(Math.max(input.limit ?? 20, 1), 20);
  const offset = Math.max(input.offset ?? 0, 0);

  let lat = input.centerLat ?? null;
  let lon = input.centerLng ?? null;
  let placeId: string | null = input.placeId?.trim() || null;

  const locationText = [
    input.barangayDistrict,
    input.municipality,
    input.city,
    input.provinceState,
    input.country,
    input.postalCode,
  ]
    .map((v) => (typeof v === 'string' ? v.trim() : ''))
    .filter(Boolean)
    .join(', ');

  const isBroadArea =
    input.locationType === 'country' ||
    input.locationType === 'state_region' ||
    input.locationType === 'province' ||
    (!input.city && !input.municipality && !input.barangayDistrict && Boolean(input.country || input.provinceState));

  const started = Date.now();

  if ((!placeId && isBroadArea) || (lat === null || lon === null)) {
    const geoQuery = locationText || input.query?.trim() || '';
    if (geoQuery) {
      const geoUrl = new URL('https://api.geoapify.com/v1/geocode/search');
      geoUrl.searchParams.set('text', geoQuery);
      geoUrl.searchParams.set('limit', '1');
      geoUrl.searchParams.set('apiKey', apiKey);
      const geoRes = await fetch(geoUrl.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (geoRes.status === 429) {
        throw new Error('Geoapify rate limit reached. Please wait a moment and try again.');
      }
      if (!geoRes.ok) {
        const errText = redactSecrets(await geoRes.text(), apiKey).slice(0, 200);
        throw new Error(`Geoapify geocode error (${geoRes.status}): ${errText || geoRes.statusText}`);
      }
      const geoJson = (await geoRes.json()) as GeoapifyGeocodeResponse;
      const top = geoJson.features?.[0]?.properties;
      if (top) {
        if (lat === null) lat = typeof top.lat === 'number' ? top.lat : null;
        if (lon === null) lon = typeof top.lon === 'number' ? top.lon : null;
        if (!placeId) placeId = top.place_id ?? null;
      }
    }
  }

  const placesUrl = new URL('https://api.geoapify.com/v2/places');
  const categoryParam = mapIndustryToGeoapifyCategory(input.industry || input.query);
  placesUrl.searchParams.set('categories', categoryParam);
  placesUrl.searchParams.set('limit', String(limit));
  placesUrl.searchParams.set('offset', String(offset));
  placesUrl.searchParams.set('apiKey', apiKey);

  const nameQuery = input.businessName?.trim() || (locationText && input.query?.trim() ? input.query.trim() : '');
  if (nameQuery) {
    placesUrl.searchParams.set('name', nameQuery);
  }

  if (isBroadArea && placeId && !input.radiusKm) {
    placesUrl.searchParams.set('filter', `place:${placeId}`);
    if (lat !== null && lon !== null) {
      placesUrl.searchParams.set('bias', `proximity:${lon},${lat}`);
    }
  } else if (lat !== null && lon !== null) {
    const defaultKm = isBroadArea ? 50 : 15;
    const radiusMeters = Math.min(Math.max((input.radiusKm ?? defaultKm) * 1000, 1000), 50000);
    placesUrl.searchParams.set('filter', `circle:${lon},${lat},${radiusMeters}`);
    placesUrl.searchParams.set('bias', `proximity:${lon},${lat}`);
  } else if (placeId) {
    placesUrl.searchParams.set('filter', `place:${placeId}`);
  }

  const res = await fetch(placesUrl.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const latencyMs = Date.now() - started;

  if (res.status === 429) {
    throw new Error('Geoapify rate limit reached. Please wait a moment and try again.');
  }
  if (!res.ok) {
    const errText = redactSecrets(await res.text(), apiKey).slice(0, 240);
    throw new Error(`Geoapify Places error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as GeoapifyPlacesResponse;
  const rawFeatures = data.features ?? [];

  const items: DiscoveredBusiness[] = rawFeatures
    .map((f) => f.properties)
    .filter((p): p is NonNullable<typeof p> => Boolean(p && (p.name || p.address_line1)))
    .map((p) => {
      const catLabel = p.categories?.[0]
        ? p.categories[0]
            .split('.')
            .slice(-1)[0]
            .replace(/_/g, ' ')
        : input.industry?.trim() || null;

      const streetParts = [p.housenumber, p.street].filter(Boolean).join(' ').trim();
      const sourceUrl = sanitizeHttpUrl(p.datasource?.url) || null;
      return {
        businessName: (p.name || p.address_line1 || 'Unnamed Business').trim(),
        industry: input.industry?.trim() || catLabel || null,
        fullAddress: p.formatted?.trim() || null,
        streetAddress: streetParts || p.street?.trim() || null,
        municipality: p.suburb?.trim() || p.district?.trim() || input.municipality?.trim() || null,
        city: p.city?.trim() || input.city?.trim() || null,
        provinceState: p.state?.trim() || p.county?.trim() || input.provinceState?.trim() || null,
        country: p.country?.trim() || input.country?.trim() || null,
        postalCode: p.postcode?.trim() || null,
        latitude: typeof p.lat === 'number' ? p.lat : null,
        longitude: typeof p.lon === 'number' ? p.lon : null,
        phone: p.contact?.phone?.trim() || null,
        email: p.contact?.email?.trim().toLowerCase() || null,
        website: sanitizeHttpUrl(p.website),
        operatingHours: p.opening_hours?.trim() || null,
        externalProviderId: p.place_id || null,
        sourceName: 'Geoapify Places API',
        sourceUrl: sourceUrl || 'https://www.geoapify.com/',
        providerKey: 'geoapify',
      };
    });

  return {
    items,
    endpoint: 'v2/places',
    statusCode: res.status,
    latencyMs,
    hasMore: rawFeatures.length === limit,
  };
}

interface GooglePlacesResponse {
  places?: Array<{
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    primaryTypeDisplayName?: { text?: string };
    nationalPhoneNumber?: string;
    internationalPhoneNumber?: string;
    websiteUri?: string;
    googleMapsUri?: string;
    rating?: number;
    userRatingCount?: number;
    location?: { latitude?: number; longitude?: number };
    regularOpeningHours?: { weekdayDescriptions?: string[] };
    addressComponents?: Array<{
      longText?: string;
      types?: string[];
    }>;
  }>;
}

function getAddressComponent(
  components: NonNullable<GooglePlacesResponse['places']>[number]['addressComponents'],
  type: string,
): string | null {
  const found = components?.find((c) => c.types?.includes(type));
  return found?.longText?.trim() || null;
}

export async function searchGooglePlaces(
  input: SearchQueryInput,
): Promise<AdapterSearchResult> {
  const apiKey = process.env.GOOGLE_PLACES_API_KEY?.trim();
  if (!apiKey) throw new Error('GOOGLE_PLACES_API_KEY is not configured.');

  const textQuery = buildSearchQueryString(input);
  if (!textQuery) throw new Error('Enter a search term, industry, or location.');

  const maxResultCount = Math.min(Math.max(input.limit ?? 20, 1), 20);
  const body: Record<string, unknown> = {
    textQuery,
    pageSize: maxResultCount,
  };

  if (
    input.radiusKm &&
    input.centerLat !== null &&
    input.centerLat !== undefined &&
    input.centerLng !== null &&
    input.centerLng !== undefined
  ) {
    body.locationBias = {
      circle: {
        center: {
          latitude: input.centerLat,
          longitude: input.centerLng,
        },
        radius: Math.min(input.radiusKm * 1000, 50000),
      },
    };
  }

  const started = Date.now();
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask':
        'places.id,places.displayName,places.formattedAddress,places.primaryTypeDisplayName,places.nationalPhoneNumber,places.internationalPhoneNumber,places.websiteUri,places.googleMapsUri,places.rating,places.userRatingCount,places.location,places.regularOpeningHours,places.addressComponents',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const latencyMs = Date.now() - started;

  if (!res.ok) {
    const errText = redactSecrets(await res.text(), apiKey).slice(0, 240);
    throw new Error(`Google Places error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as GooglePlacesResponse;
  const items: DiscoveredBusiness[] = (data.places ?? [])
    .filter((p) => p.displayName?.text)
    .map((p) => ({
      businessName: p.displayName!.text!.trim(),
      industry: p.primaryTypeDisplayName?.text?.trim() || input.industry?.trim() || null,
      fullAddress: p.formattedAddress?.trim() || null,
      streetAddress: getAddressComponent(p.addressComponents, 'route'),
      city:
        getAddressComponent(p.addressComponents, 'locality') ||
        getAddressComponent(p.addressComponents, 'administrative_area_level_3') ||
        input.city?.trim() ||
        null,
      provinceState:
        getAddressComponent(p.addressComponents, 'administrative_area_level_1') ||
        getAddressComponent(p.addressComponents, 'administrative_area_level_2') ||
        input.provinceState?.trim() ||
        null,
      country: getAddressComponent(p.addressComponents, 'country') || input.country?.trim() || null,
      postalCode: getAddressComponent(p.addressComponents, 'postal_code') || null,
      latitude: p.location?.latitude ?? null,
      longitude: p.location?.longitude ?? null,
      phone: p.internationalPhoneNumber?.trim() || p.nationalPhoneNumber?.trim() || null,
      website: sanitizeHttpUrl(p.websiteUri),
      rating: typeof p.rating === 'number' ? p.rating : null,
      reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : null,
      operatingHours: p.regularOpeningHours?.weekdayDescriptions?.join('; ') || null,
      externalProviderId: p.id || null,
      sourceName: 'Google Places API',
      sourceUrl: sanitizeHttpUrl(p.googleMapsUri),
      providerKey: 'google_places',
    }));

  return {
    items,
    endpoint: 'places:searchText',
    statusCode: res.status,
    latencyMs,
  };
}

interface BraveSearchResponse {
  web?: {
    results?: Array<{
      title?: string;
      url?: string;
      description?: string;
    }>;
  };
}

export async function searchBraveWeb(
  query: string,
  limit = 10,
): Promise<{
  results: Array<{ title: string; url: string; snippet: string }>;
  endpoint: string;
  statusCode: number;
  latencyMs: number;
}> {
  const apiKey = process.env.BRAVE_SEARCH_API_KEY?.trim();
  if (!apiKey) throw new Error('BRAVE_SEARCH_API_KEY is not configured.');

  const url = new URL('https://api.search.brave.com/res/v1/web/search');
  url.searchParams.set('q', query);
  url.searchParams.set('count', String(Math.min(Math.max(limit, 1), 20)));

  const started = Date.now();
  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': apiKey,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const latencyMs = Date.now() - started;

  if (!res.ok) {
    const errText = redactSecrets(await res.text(), apiKey).slice(0, 240);
    throw new Error(`Brave Search error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as BraveSearchResponse;
  const results = (data.web?.results ?? [])
    .map((r) => {
      const cleanUrl = sanitizeHttpUrl(r.url);
      if (!cleanUrl || !r.title) return null;
      return {
        title: r.title.trim(),
        url: cleanUrl,
        snippet: (r.description ?? '').trim(),
      };
    })
    .filter((r): r is { title: string; url: string; snippet: string } => r !== null);

  return { results, endpoint: 'web/search', statusCode: res.status, latencyMs };
}

interface BingSearchResponse {
  webPages?: {
    value?: Array<{
      name?: string;
      url?: string;
      snippet?: string;
    }>;
  };
}

export async function searchBingWeb(
  query: string,
  limit = 10,
): Promise<{
  results: Array<{ title: string; url: string; snippet: string }>;
  endpoint: string;
  statusCode: number;
  latencyMs: number;
}> {
  const apiKey = process.env.BING_SEARCH_API_KEY?.trim();
  if (!apiKey) throw new Error('BING_SEARCH_API_KEY is not configured.');

  const url = new URL('https://api.bing.microsoft.com/v7.0/search');
  url.searchParams.set('q', query);
  url.searchParams.set('count', String(Math.min(Math.max(limit, 1), 20)));

  const started = Date.now();
  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'Ocp-Apim-Subscription-Key': apiKey,
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const latencyMs = Date.now() - started;

  if (!res.ok) {
    const errText = redactSecrets(await res.text(), apiKey).slice(0, 240);
    throw new Error(`Bing Search error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as BingSearchResponse;
  const results = (data.webPages?.value ?? [])
    .map((r) => {
      const cleanUrl = sanitizeHttpUrl(r.url);
      if (!cleanUrl || !r.name) return null;
      return {
        title: r.name.trim(),
        url: cleanUrl,
        snippet: (r.snippet ?? '').trim(),
      };
    })
    .filter((r): r is { title: string; url: string; snippet: string } => r !== null);

  return { results, endpoint: 'v7.0/search', statusCode: res.status, latencyMs };
}

interface TavilySearchResponse {
  results?: Array<{
    title?: string;
    url?: string;
    content?: string;
  }>;
}

export async function searchTavilyWeb(
  query: string,
  limit = 10,
): Promise<{
  results: Array<{ title: string; url: string; snippet: string }>;
  endpoint: string;
  statusCode: number;
  latencyMs: number;
}> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) throw new Error('TAVILY_API_KEY is not configured.');

  const started = Date.now();
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: Math.min(Math.max(limit, 1), 20),
      search_depth: 'basic',
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const latencyMs = Date.now() - started;

  if (!res.ok) {
    const errText = redactSecrets(await res.text(), apiKey).slice(0, 240);
    throw new Error(`Tavily error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as TavilySearchResponse;
  const results = (data.results ?? [])
    .map((r) => {
      const cleanUrl = sanitizeHttpUrl(r.url);
      if (!cleanUrl || !r.title) return null;
      return {
        title: r.title.trim(),
        url: cleanUrl,
        snippet: (r.content ?? '').trim(),
      };
    })
    .filter((r): r is { title: string; url: string; snippet: string } => r !== null);

  return { results, endpoint: 'search', statusCode: res.status, latencyMs };
}

interface SerpApiMapsResponse {
  local_results?: Array<{
    place_id?: string;
    title?: string;
    type?: string;
    address?: string;
    phone?: string;
    website?: string;
    rating?: number;
    reviews?: number;
    hours?: string;
    gps_coordinates?: { latitude?: number; longitude?: number };
    links?: { directions?: string };
  }>;
  organic_results?: Array<{
    title?: string;
    link?: string;
    snippet?: string;
  }>;
}

export async function searchSerpApiMaps(
  input: SearchQueryInput,
): Promise<AdapterSearchResult> {
  const apiKey = process.env.SERPAPI_API_KEY?.trim();
  if (!apiKey) throw new Error('SERPAPI_API_KEY is not configured.');

  const q = buildSearchQueryString(input);
  if (!q) throw new Error('Enter a search term, industry, or location.');

  const url = new URL('https://serpapi.com/search.json');
  url.searchParams.set('engine', 'google_maps');
  url.searchParams.set('q', q);
  url.searchParams.set('type', 'search');
  url.searchParams.set('api_key', apiKey);
  if (
    input.centerLat !== null &&
    input.centerLat !== undefined &&
    input.centerLng !== null &&
    input.centerLng !== undefined
  ) {
    url.searchParams.set('ll', `@${input.centerLat},${input.centerLng},13z`);
  }

  const started = Date.now();
  const res = await fetch(url.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const latencyMs = Date.now() - started;

  if (!res.ok) {
    const errText = redactSecrets(await res.text(), apiKey).slice(0, 240);
    throw new Error(`SerpAPI error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as SerpApiMapsResponse;
  const items: DiscoveredBusiness[] = (data.local_results ?? [])
    .filter((r) => r.title)
    .slice(0, Math.min(input.limit ?? 20, 20))
    .map((r) => ({
      businessName: r.title!.trim(),
      industry: r.type?.trim() || input.industry?.trim() || null,
      fullAddress: r.address?.trim() || null,
      city: input.city?.trim() || null,
      provinceState: input.provinceState?.trim() || null,
      country: input.country?.trim() || null,
      phone: r.phone?.trim() || null,
      website: sanitizeHttpUrl(r.website),
      rating: typeof r.rating === 'number' ? r.rating : null,
      reviewCount: typeof r.reviews === 'number' ? r.reviews : null,
      operatingHours: r.hours?.trim() || null,
      latitude: r.gps_coordinates?.latitude ?? null,
      longitude: r.gps_coordinates?.longitude ?? null,
      externalProviderId: r.place_id || null,
      sourceName: 'SerpAPI (Google Maps)',
      sourceUrl: sanitizeHttpUrl(r.links?.directions) || sanitizeHttpUrl(r.website),
      providerKey: 'serpapi',
    }));

  return {
    items,
    endpoint: 'search.json?engine=google_maps',
    statusCode: res.status,
    latencyMs,
  };
}

export async function searchSerpApiWeb(
  query: string,
  limit = 10,
): Promise<{
  results: Array<{ title: string; url: string; snippet: string }>;
  endpoint: string;
  statusCode: number;
  latencyMs: number;
}> {
  const apiKey = process.env.SERPAPI_API_KEY?.trim();
  if (!apiKey) throw new Error('SERPAPI_API_KEY is not configured.');

  const url = new URL('https://serpapi.com/search.json');
  url.searchParams.set('engine', 'google');
  url.searchParams.set('q', query);
  url.searchParams.set('num', String(Math.min(Math.max(limit, 1), 20)));
  url.searchParams.set('api_key', apiKey);

  const started = Date.now();
  const res = await fetch(url.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const latencyMs = Date.now() - started;

  if (!res.ok) {
    const errText = redactSecrets(await res.text(), apiKey).slice(0, 240);
    throw new Error(`SerpAPI error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as SerpApiMapsResponse;
  const results = (data.organic_results ?? [])
    .map((r) => {
      const cleanUrl = sanitizeHttpUrl(r.link);
      if (!cleanUrl || !r.title) return null;
      return {
        title: r.title.trim(),
        url: cleanUrl,
        snippet: (r.snippet ?? '').trim(),
      };
    })
    .filter((r): r is { title: string; url: string; snippet: string } => r !== null);

  return {
    results,
    endpoint: 'search.json?engine=google',
    statusCode: res.status,
    latencyMs,
  };
}

interface HunterDomainResponse {
  data?: {
    domain?: string;
    organization?: string;
    emails?: Array<{
      value?: string;
      confidence?: number;
      type?: string;
      verification?: { status?: string };
    }>;
  };
}

export async function lookupHunterDomainEmail(
  domain: string,
): Promise<{
  email: string | null;
  verified: boolean;
  confidence: number | null;
  endpoint: string;
  statusCode: number;
  latencyMs: number;
}> {
  const apiKey = process.env.HUNTER_API_KEY?.trim();
  if (!apiKey) throw new Error('HUNTER_API_KEY is not configured.');

  const url = new URL('https://api.hunter.io/v2/domain-search');
  url.searchParams.set('domain', domain);
  url.searchParams.set('limit', '5');
  url.searchParams.set('api_key', apiKey);

  const started = Date.now();
  const res = await fetch(url.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const latencyMs = Date.now() - started;

  if (!res.ok) {
    const errText = redactSecrets(await res.text(), apiKey).slice(0, 240);
    throw new Error(`Hunter.io error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as HunterDomainResponse;
  const emails = (data.data?.emails ?? []).filter((e) => typeof e.value === 'string');
  emails.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
  const best = emails[0];

  return {
    email: best?.value?.trim().toLowerCase() || null,
    verified: best?.verification?.status === 'valid',
    confidence: best?.confidence ?? null,
    endpoint: 'v2/domain-search',
    statusCode: res.status,
    latencyMs,
  };
}

export function webResultsToDiscoveredBusinesses(
  providerKey: string,
  sourceName: string,
  results: Array<{ title: string; url: string; snippet: string }>,
  input: SearchQueryInput,
): DiscoveredBusiness[] {
  return results.slice(0, Math.min(input.limit ?? 10, 20)).map((r) => {
    const social = classifySocialUrl(r.url);
    const officialWeb = !social && isLikelyOfficialWebsite(r.url) ? r.url : null;
    const cleanedTitle = r.title.split(/\s[|\-–—]\s/)[0]?.trim() || r.title;
    return {
      businessName: cleanedTitle.slice(0, 180),
      industry: input.industry?.trim() || null,
      description: r.snippet.slice(0, 600) || null,
      city: input.city?.trim() || null,
      provinceState: input.provinceState?.trim() || null,
      country: input.country?.trim() || null,
      email: extractPublicEmail(r.snippet),
      phone: extractPhone(r.snippet),
      website: officialWeb,
      socials: social ? [social] : undefined,
      sourceName,
      sourceUrl: r.url,
      providerKey,
    };
  });
}

export function extractEnrichmentFromWebResults(
  sourceName: string,
  results: Array<{ title: string; url: string; snippet: string }>,
  lookup: EnrichmentLookupInput,
  meta: { endpoint: string; statusCode: number; latencyMs: number },
): EnrichmentFieldFindings {
  const findings: EnrichmentFieldFindings = {
    sourceName,
    endpoint: meta.endpoint,
    statusCode: meta.statusCode,
    latencyMs: meta.latencyMs,
    sourceUrl: results[0]?.url ?? null,
  };

  for (const r of results) {
    const social = classifySocialUrl(r.url);
    if (lookup.missingFields.includes('social') && !findings.social && social) {
      findings.social = social;
    }
    if (
      lookup.missingFields.includes('website') &&
      !findings.website &&
      !social &&
      isLikelyOfficialWebsite(r.url)
    ) {
      findings.website = r.url;
    }
    if (lookup.missingFields.includes('email') && !findings.email) {
      const email = extractPublicEmail(`${r.title} ${r.snippet}`);
      if (email) findings.email = email;
    }
    if (lookup.missingFields.includes('phone') && !findings.phone) {
      const phone = extractPhone(`${r.title} ${r.snippet}`);
      if (phone) findings.phone = phone;
    }
    if (
      lookup.missingFields.includes('description') &&
      !findings.description &&
      r.snippet.length >= 25
    ) {
      findings.description = r.snippet.slice(0, 600);
    }
  }

  return findings;
}

export async function runProviderConnectionTest(
  providerKey: string,
): Promise<ProviderTestResult> {
  const testedAt = new Date().toISOString();
  try {
    switch (providerKey) {
      case 'geoapify': {
        if (!process.env.GEOAPIFY_API_KEY?.trim()) {
          return {
            ok: false,
            status: 'not_configured',
            message: 'Set GEOAPIFY_API_KEY in server environment secrets.',
            statusCode: null,
            latencyMs: null,
            testedAt,
          };
        }
        const res = await searchGeoapifyPlaces({
          city: 'Manila',
          country: 'Philippines',
          industry: 'restaurant',
          limit: 1,
        });
        return {
          ok: true,
          status: 'ok',
          message: `Connected cleanly to Geoapify (${res.items.length} sample result returned).`,
          statusCode: res.statusCode,
          latencyMs: res.latencyMs,
          testedAt,
        };
      }
      case 'google_places': {
        if (!process.env.GOOGLE_PLACES_API_KEY?.trim()) {
          return {
            ok: false,
            status: 'not_configured',
            message: 'Set GOOGLE_PLACES_API_KEY in server environment secrets.',
            statusCode: null,
            latencyMs: null,
            testedAt,
          };
        }
        const res = await searchGooglePlaces({ query: 'coffee shop', limit: 1 });
        return {
          ok: true,
          status: 'ok',
          message: `Connected cleanly (${res.items.length} sample result returned).`,
          statusCode: res.statusCode,
          latencyMs: res.latencyMs,
          testedAt,
        };
      }
      case 'brave_search': {
        if (!process.env.BRAVE_SEARCH_API_KEY?.trim()) {
          return {
            ok: false,
            status: 'not_configured',
            message: 'Set BRAVE_SEARCH_API_KEY in server environment secrets.',
            statusCode: null,
            latencyMs: null,
            testedAt,
          };
        }
        const res = await searchBraveWeb('local business directory', 1);
        return {
          ok: true,
          status: 'ok',
          message: `Connected cleanly (${res.results.length} result returned).`,
          statusCode: res.statusCode,
          latencyMs: res.latencyMs,
          testedAt,
        };
      }
      case 'bing_search': {
        if (!process.env.BING_SEARCH_API_KEY?.trim()) {
          return {
            ok: false,
            status: 'not_configured',
            message: 'Set BING_SEARCH_API_KEY in server environment secrets.',
            statusCode: null,
            latencyMs: null,
            testedAt,
          };
        }
        const res = await searchBingWeb('local business directory', 1);
        return {
          ok: true,
          status: 'ok',
          message: `Connected cleanly (${res.results.length} result returned).`,
          statusCode: res.statusCode,
          latencyMs: res.latencyMs,
          testedAt,
        };
      }
      case 'serpapi': {
        if (!process.env.SERPAPI_API_KEY?.trim()) {
          return {
            ok: false,
            status: 'not_configured',
            message: 'Set SERPAPI_API_KEY in server environment secrets.',
            statusCode: null,
            latencyMs: null,
            testedAt,
          };
        }
        const res = await searchSerpApiWeb('coffee shop', 1);
        return {
          ok: true,
          status: 'ok',
          message: `Connected cleanly (${res.results.length} result returned).`,
          statusCode: res.statusCode,
          latencyMs: res.latencyMs,
          testedAt,
        };
      }
      case 'tavily': {
        if (!process.env.TAVILY_API_KEY?.trim()) {
          return {
            ok: false,
            status: 'not_configured',
            message: 'Set TAVILY_API_KEY in server environment secrets.',
            statusCode: null,
            latencyMs: null,
            testedAt,
          };
        }
        const res = await searchTavilyWeb('coffee shop', 1);
        return {
          ok: true,
          status: 'ok',
          message: `Connected cleanly (${res.results.length} result returned).`,
          statusCode: res.statusCode,
          latencyMs: res.latencyMs,
          testedAt,
        };
      }
      case 'hunter': {
        if (!process.env.HUNTER_API_KEY?.trim()) {
          return {
            ok: false,
            status: 'not_configured',
            message: 'Set HUNTER_API_KEY in server environment secrets.',
            statusCode: null,
            latencyMs: null,
            testedAt,
          };
        }
        const res = await lookupHunterDomainEmail('stripe.com');
        return {
          ok: true,
          status: 'ok',
          message: 'Connected cleanly to Hunter.io domain search.',
          statusCode: res.statusCode,
          latencyMs: res.latencyMs,
          testedAt,
        };
      }
      case 'google_sheets': {
        const configured = Boolean(process.env.GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON?.trim());
        return {
          ok: configured,
          status: configured ? 'ok' : 'not_configured',
          message: configured
            ? 'Service account secret is present. Full live sync is scheduled separately.'
            : 'Set GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON in server environment secrets.',
          statusCode: null,
          latencyMs: null,
          testedAt,
        };
      }
      case 'python_service': {
        const configured = Boolean(process.env.PYTHON_SEARCH_SERVICE_URL?.trim());
        return {
          ok: false,
          status: configured ? 'ok' : 'not_configured',
          message: configured
            ? 'Endpoint URL is present. Custom service audits connect in Phase 5.'
            : 'Set PYTHON_SEARCH_SERVICE_URL in server environment secrets.',
          statusCode: null,
          latencyMs: null,
          testedAt,
        };
      }
      default:
        return {
          ok: false,
          status: 'error',
          message: 'Unknown provider key.',
          statusCode: null,
          latencyMs: null,
          testedAt,
        };
    }
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      message: err instanceof Error ? err.message : 'Connection test failed.',
      statusCode: null,
      latencyMs: null,
      testedAt,
    };
  }
}

export const LOCATION_TYPE_LABELS: Record<LocationSuggestionType, string> = {
  country: 'Country',
  state_region: 'State / Region',
  province: 'Province',
  city: 'City',
  municipality: 'Municipality',
  district_locality: 'District / Locality',
};

const PROVINCE_STATE_COUNTRIES = new Set([
  'ph',
  'ca',
  'id',
  'tr',
  'ar',
  'cl',
  'pe',
  'th',
  'vn',
  'pk',
  'za',
  'be',
  'pl',
  'nl',
  'cn',
  'ec',
  'co',
  'cr',
  'cu',
  'do',
  'ir',
  'ie',
  'it',
  'es',
  'kr',
  'lk',
  'sa',
  'uz',
]);

function dedupeHierarchyParts(primary: string, parts: Array<string | null | undefined>): string[] {
  const seen = new Set<string>([primary.trim().toLowerCase()]);
  const out: string[] = [];
  for (const part of parts) {
    const clean = typeof part === 'string' ? part.trim() : '';
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function formatLocationDisplay(
  name: string,
  locationType: LocationSuggestionType,
  hierarchyParts: string[],
): { locationTypeLabel: string; hierarchy: string; displayLine: string } {
  const locationTypeLabel = LOCATION_TYPE_LABELS[locationType];
  const hierarchy = hierarchyParts.join(', ');
  const displayLine = hierarchy
    ? `${name} — ${locationTypeLabel}, ${hierarchy}`
    : `${name} — ${locationTypeLabel}`;
  return { locationTypeLabel, hierarchy, displayLine };
}

interface GeoapifyAutocompleteFeature {
  properties?: {
    place_id?: string;
    name?: string;
    result_type?: string;
    category?: string;
    country?: string;
    country_code?: string;
    state?: string;
    region?: string;
    county?: string;
    city?: string;
    municipality?: string;
    town?: string;
    village?: string;
    suburb?: string;
    district?: string;
    quarter?: string;
    neighbourhood?: string;
    postcode?: string;
    lat?: number;
    lon?: number;
    formatted?: string;
  };
}

function classifyGeoapifyAutocompleteFeature(
  p: NonNullable<GeoapifyAutocompleteFeature['properties']>,
): LocationSuggestionItem | null {
  const rt = (p.result_type ?? '').toLowerCase();
  const cat = (p.category ?? '').toLowerCase();
  const cc = (p.country_code ?? '').toLowerCase();

  // Strictly exclude non-location entities (buildings, streets, amenities, postcodes)
  if (
    !['country', 'state', 'county', 'city', 'suburb', 'district', 'locality'].includes(rt)
  ) {
    return null;
  }

  let locationType: LocationSuggestionType | null = null;
  let name = '';
  let provinceState: string | null = p.state?.trim() || p.county?.trim() || null;
  let region: string | null = p.region?.trim() || null;
  let city: string | null = null;
  let municipality: string | null = null;
  let district: string | null = null;

  if (rt === 'country') {
    locationType = 'country';
    name = (p.country || p.name || '').trim();
    provinceState = null;
    region = null;
  } else if (rt === 'state') {
    const isProvince =
      cat.includes('province') ||
      (PROVINCE_STATE_COUNTRIES.has(cc) && !cat.includes('region'));
    locationType = isProvince ? 'province' : 'state_region';
    name = (p.name || p.state || p.region || '').trim();
    if (isProvince) {
      provinceState = name;
    } else {
      region = name;
      provinceState = name;
    }
  } else if (rt === 'county') {
    locationType = cc === 'us' ? 'state_region' : 'province';
    name = (p.county || p.name || '').trim();
    provinceState = name;
  } else if (rt === 'city') {
    const isTownOrMunicipality =
      Boolean(p.municipality && !p.city) ||
      Boolean(p.town && !p.city) ||
      cat.includes('municipality') ||
      cat.includes('town');
    if (isTownOrMunicipality) {
      locationType = 'municipality';
      name = (p.municipality || p.town || p.city || p.name || '').trim();
      municipality = name;
    } else {
      locationType = 'city';
      name = (p.city || p.name || '').trim();
      city = name;
    }
  } else if (rt === 'suburb' || rt === 'district' || rt === 'locality') {
    locationType = 'district_locality';
    name = (
      p.district ||
      p.suburb ||
      p.quarter ||
      p.neighbourhood ||
      p.village ||
      p.name ||
      ''
    ).trim();
    district = name;
    city = p.city?.trim() || null;
    municipality = p.municipality?.trim() || p.town?.trim() || null;
  }

  if (!locationType || !name) return null;

  // Prefer county as province when Geoapify returns region in `state` (e.g. PH: state="Calabarzon", county="Quezon")
  const parentProvince =
    locationType === 'country'
      ? null
      : locationType === 'province'
        ? p.state && p.state.trim().toLowerCase() !== name.toLowerCase()
          ? p.state.trim()
          : null
        : p.county?.trim() || p.state?.trim() || null;

  const formattedParentProvince =
    parentProvince &&
    (locationType === 'city' || locationType === 'municipality' || locationType === 'district_locality') &&
    parentProvince.toLowerCase() === name.toLowerCase() &&
    PROVINCE_STATE_COUNTRIES.has(cc)
      ? `${parentProvince} Province`
      : parentProvince;

  const hierarchyParts =
    locationType === 'country'
      ? []
      : dedupeHierarchyParts(name, [
          locationType === 'district_locality' ? municipality || city : null,
          formattedParentProvince,
          locationType === 'province' ? region : null,
          p.country,
        ]);

  const { locationTypeLabel, hierarchy, displayLine } = formatLocationDisplay(
    name,
    locationType,
    hierarchyParts,
  );

  return {
    id: p.place_id || `geo:${locationType}:${name}:${hierarchy}`,
    name,
    locationType,
    locationTypeLabel,
    hierarchy,
    displayLine,
    country: p.country?.trim() || (locationType === 'country' ? name : null),
    countryCode: cc || null,
    provinceState:
      locationType === 'country'
        ? null
        : locationType === 'province'
          ? name
          : locationType === 'state_region'
            ? name
            : p.county?.trim() || p.state?.trim() || null,
    region: region || null,
    city,
    municipality,
    district,
    postalCode: p.postcode?.trim() || null,
    latitude: typeof p.lat === 'number' ? p.lat : null,
    longitude: typeof p.lon === 'number' ? p.lon : null,
    source: 'geoapify',
    placeId: p.place_id ?? null,
  };
}

export async function suggestLocationsGeoapify(
  query: string,
  limit = 10,
): Promise<LocationSuggestionItem[]> {
  const apiKey = process.env.GEOAPIFY_API_KEY?.trim();
  if (!apiKey) throw new Error('GEOAPIFY_API_KEY is not configured.');

  const url = new URL('https://api.geoapify.com/v1/geocode/autocomplete');
  url.searchParams.set('text', query.trim());
  url.searchParams.set('limit', String(Math.min(Math.max(limit * 2, 10), 20)));
  url.searchParams.set('lang', 'en');
  url.searchParams.set('apiKey', apiKey);

  const res = await fetch(url.toString(), {
    method: 'GET',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (res.status === 429) {
    throw new Error('Geoapify rate limit reached. Please wait a moment.');
  }
  if (!res.ok) {
    const errText = redactSecrets(await res.text(), apiKey).slice(0, 200);
    throw new Error(`Geoapify autocomplete error (${res.status}): ${errText || res.statusText}`);
  }
  const data = (await res.json()) as { features?: GeoapifyAutocompleteFeature[] };
  const items: LocationSuggestionItem[] = [];
  for (const feature of data.features ?? []) {
    if (!feature.properties) continue;
    const mapped = classifyGeoapifyAutocompleteFeature(feature.properties);
    if (mapped) items.push(mapped);
  }
  return items;
}

interface NominatimResult {
  place_id?: number;
  osm_type?: string;
  osm_id?: number;
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
  addresstype?: string;
  place_rank?: number;
  name?: string;
  display_name?: string;
  address?: Record<string, string | undefined>;
}

const ALLOWED_NOMINATIM_ADDRESSTYPES = new Set([
  'country',
  'state',
  'region',
  'province',
  'county',
  'city',
  'municipality',
  'town',
  'village',
  'suburb',
  'district',
  'city_district',
  'borough',
  'quarter',
  'neighbourhood',
  'locality',
  'hamlet',
  'ward',
  'state_district',
]);

function classifyNominatimResult(row: NominatimResult): LocationSuggestionItem | null {
  const addrType = (row.addresstype || row.type || '').toLowerCase();
  const category = (row.category || '').toLowerCase();
  const addr = row.address ?? {};
  const cc = (addr.country_code || '').toLowerCase();

  // Strictly reject amenities, highways, buildings, shops, railways, water, etc.
  if (category && category !== 'boundary' && category !== 'place') {
    return null;
  }
  if (!ALLOWED_NOMINATIM_ADDRESSTYPES.has(addrType)) {
    return null;
  }

  let locationType: LocationSuggestionType;
  let provinceState: string | null = null;
  let region: string | null = addr.region?.trim() || null;
  let city: string | null = null;
  let municipality: string | null = null;
  let district: string | null = null;

  const rawName = (
    row.name ||
    addr[addrType] ||
    row.display_name?.split(',')[0] ||
    ''
  ).trim();
  if (!rawName) return null;

  if (addrType === 'country') {
    locationType = 'country';
  } else if (addrType === 'region') {
    locationType = 'state_region';
    provinceState = rawName;
    region = rawName;
  } else if (addrType === 'province') {
    locationType = 'province';
    provinceState = rawName;
  } else if (addrType === 'state') {
    const isProvince =
      PROVINCE_STATE_COUNTRIES.has(cc) ||
      Boolean(addr.region && addr.region.trim().toLowerCase() !== rawName.toLowerCase());
    locationType = isProvince ? 'province' : 'state_region';
    provinceState = rawName;
  } else if (addrType === 'county') {
    locationType = cc === 'us' ? 'state_region' : 'province';
    provinceState = rawName;
  } else if (addrType === 'city') {
    locationType = 'city';
    city = rawName;
    provinceState = addr.province?.trim() || addr.state?.trim() || addr.county?.trim() || addr.region?.trim() || null;
  } else if (addrType === 'municipality' || addrType === 'town') {
    locationType = 'municipality';
    municipality = rawName;
    provinceState = addr.province?.trim() || addr.state?.trim() || addr.county?.trim() || addr.region?.trim() || null;
  } else if (addrType === 'state_district') {
    locationType = 'district_locality';
    district = rawName;
    provinceState = addr.province?.trim() || addr.state?.trim() || addr.county?.trim() || null;
  } else {
    locationType = 'district_locality';
    district = rawName;
    city = addr.city?.trim() || null;
    municipality = addr.municipality?.trim() || addr.town?.trim() || null;
    provinceState = addr.province?.trim() || addr.state?.trim() || addr.county?.trim() || addr.region?.trim() || null;
  }

  const rawParentAdmin =
    locationType === 'city' || locationType === 'municipality' || locationType === 'district_locality'
      ? (addr.province || addr.state || addr.county || '').trim() || null
      : null;
  const formattedParentAdmin =
    rawParentAdmin &&
    rawParentAdmin.toLowerCase() === rawName.toLowerCase() &&
    (Boolean(addr.province) || PROVINCE_STATE_COUNTRIES.has(cc))
      ? `${rawParentAdmin} Province`
      : rawParentAdmin;

  const hierarchyParts =
    locationType === 'country'
      ? []
      : dedupeHierarchyParts(rawName, [
          locationType === 'district_locality' ? municipality || city : null,
          formattedParentAdmin,
          locationType === 'province' && cc !== 'ph' ? addr.region : null,
          locationType === 'city' && !addr.province && !addr.state ? addr.region : null,
          addr.country,
        ]);

  const { locationTypeLabel, hierarchy, displayLine } = formatLocationDisplay(
    rawName,
    locationType,
    hierarchyParts,
  );

  const lat = row.lat ? Number(row.lat) : null;
  const lon = row.lon ? Number(row.lon) : null;

  return {
    id: `nom:${row.osm_type ?? 'p'}:${row.osm_id ?? row.place_id ?? rawName}`,
    name: rawName,
    locationType,
    locationTypeLabel,
    hierarchy,
    displayLine,
    country: addr.country?.trim() || (locationType === 'country' ? rawName : null),
    countryCode: cc || null,
    provinceState: locationType === 'country' ? null : provinceState,
    region: region || null,
    city,
    municipality,
    district,
    postalCode: addr.postcode?.trim() || null,
    latitude: lat !== null && Number.isFinite(lat) ? lat : null,
    longitude: lon !== null && Number.isFinite(lon) ? lon : null,
    source: 'nominatim',
    placeId: null,
  };
}

let lastNominatimCallAt = 0;

export async function suggestLocationsNominatim(
  query: string,
  limit = 10,
): Promise<LocationSuggestionItem[]> {
  const now = Date.now();
  const waitMs = Math.max(0, 950 - (now - lastNominatimCallAt));
  if (waitMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastNominatimCallAt = Date.now();

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', query.trim());
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('limit', String(Math.min(Math.max(limit * 2, 10), 20)));
  url.searchParams.set('accept-language', 'en');

  const res = await fetch(url.toString(), {
    method: 'GET',
    headers: {
      'User-Agent': 'FieldmarkLeadFinder/1.0 (unified-location-search)',
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`Location lookup error (${res.status}): ${res.statusText}`);
  }
  const rows = (await res.json()) as NominatimResult[];
  const items: LocationSuggestionItem[] = [];
  for (const row of rows ?? []) {
    const mapped = classifyNominatimResult(row);
    if (mapped) items.push(mapped);
  }
  return items;
}

