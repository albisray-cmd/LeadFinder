import { loadAllUserBusinessRows } from '../db/search.ts';
import {
  LOCATION_TYPE_LABELS,
  suggestLocationsGeoapify,
  suggestLocationsNominatim,
} from './providers/adapters.ts';
import { getProviderEnvStatus } from './providers/registry.ts';
import type {
  LocationSuggestionItem,
  LocationSuggestionType,
} from './providers/types.ts';

interface LocationCacheEntry {
  items: LocationSuggestionItem[];
  providerUsed: 'geoapify' | 'nominatim';
  expiresAt: number;
}

const LOCATION_CACHE = new Map<string, LocationCacheEntry>();
const MAX_CACHE_ENTRIES = 400;
const CACHE_TTL_MS = 6 * 3600 * 1000; // 6 hours

function normalizeKey(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function getCachedLocations(query: string): LocationCacheEntry | null {
  const key = normalizeKey(query);
  const entry = LOCATION_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    LOCATION_CACHE.delete(key);
    return null;
  }
  return entry;
}

function setCachedLocations(
  query: string,
  items: LocationSuggestionItem[],
  providerUsed: 'geoapify' | 'nominatim',
): void {
  const key = normalizeKey(query);
  if (LOCATION_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldest = LOCATION_CACHE.keys().next().value;
    if (oldest) LOCATION_CACHE.delete(oldest);
  }
  LOCATION_CACHE.set(key, {
    items,
    providerUsed,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
}

const TYPE_ORDER: Record<LocationSuggestionType, number> = {
  country: 0,
  province: 1,
  state_region: 2,
  city: 3,
  municipality: 4,
  district_locality: 5,
};

function buildDisplayLine(
  name: string,
  locationType: LocationSuggestionType,
  parts: Array<string | null | undefined>,
): { locationTypeLabel: string; hierarchy: string; displayLine: string } {
  const seen = new Set<string>([normalizeKey(name)]);
  const cleaned: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    const t = part.trim();
    if (!t) continue;
    const k = normalizeKey(t);
    if (seen.has(k)) continue;
    seen.add(k);
    cleaned.push(t);
  }
  const locationTypeLabel = LOCATION_TYPE_LABELS[locationType];
  const hierarchy = cleaned.join(', ');
  const displayLine = hierarchy
    ? `${name} — ${locationTypeLabel}, ${hierarchy}`
    : `${name} — ${locationTypeLabel}`;
  return { locationTypeLabel, hierarchy, displayLine };
}

async function getDatabaseLocationSuggestions(
  ownerId: number,
  query: string,
  limit = 8,
): Promise<LocationSuggestionItem[]> {
  const rows = await loadAllUserBusinessRows(ownerId);
  const qNorm = normalizeKey(query);
  const map = new Map<string, LocationSuggestionItem>();

  const pushEntry = (item: Omit<LocationSuggestionItem, 'locationTypeLabel' | 'hierarchy' | 'displayLine'>, parts: Array<string | null | undefined>) => {
    const name = item.name.trim();
    if (!name) return;
    const { locationTypeLabel, hierarchy, displayLine } = buildDisplayLine(
      name,
      item.locationType,
      parts,
    );
    const dedupeKey = `${item.locationType}|${normalizeKey(name)}|${normalizeKey(hierarchy)}`;
    if (map.has(dedupeKey)) return;

    if (qNorm) {
      const hay = normalizeKey(`${name} ${hierarchy} ${locationTypeLabel}`);
      if (!hay.includes(qNorm)) return;
    }

    map.set(dedupeKey, {
      ...item,
      locationTypeLabel,
      hierarchy,
      displayLine,
    });
  };

  for (const r of rows) {
    if (r.country) {
      pushEntry(
        {
          id: `db:country:${normalizeKey(r.country)}`,
          name: r.country,
          locationType: 'country',
          country: r.country,
          countryCode: null,
          provinceState: null,
          region: null,
          city: null,
          municipality: null,
          district: null,
          postalCode: null,
          latitude: null,
          longitude: null,
          source: 'database',
          placeId: null,
        },
        [],
      );
    }
    if (r.provinceState) {
      const isPh = (r.country ?? '').trim().toLowerCase() === 'philippines';
      pushEntry(
        {
          id: `db:prov:${normalizeKey(r.provinceState)}:${normalizeKey(r.country ?? '')}`,
          name: r.provinceState,
          locationType: isPh ? 'province' : 'state_region',
          country: r.country ?? null,
          countryCode: isPh ? 'ph' : null,
          provinceState: r.provinceState,
          region: null,
          city: null,
          municipality: null,
          district: null,
          postalCode: null,
          latitude: null,
          longitude: null,
          source: 'database',
          placeId: null,
        },
        [r.country],
      );
    }
    if (r.city) {
      pushEntry(
        {
          id: `db:city:${normalizeKey(r.city)}:${normalizeKey(r.provinceState ?? '')}:${normalizeKey(r.country ?? '')}`,
          name: r.city,
          locationType: 'city',
          country: r.country ?? null,
          countryCode: null,
          provinceState: r.provinceState ?? null,
          region: null,
          city: r.city,
          municipality: null,
          district: null,
          postalCode: null,
          latitude: r.latitude ? Number(r.latitude) : null,
          longitude: r.longitude ? Number(r.longitude) : null,
          source: 'database',
          placeId: null,
        },
        [r.provinceState, r.country],
      );
    }
    if (r.municipality && normalizeKey(r.municipality) !== normalizeKey(r.city ?? '')) {
      pushEntry(
        {
          id: `db:muni:${normalizeKey(r.municipality)}:${normalizeKey(r.provinceState ?? '')}:${normalizeKey(r.country ?? '')}`,
          name: r.municipality,
          locationType: 'municipality',
          country: r.country ?? null,
          countryCode: null,
          provinceState: r.provinceState ?? null,
          region: null,
          city: null,
          municipality: r.municipality,
          district: null,
          postalCode: null,
          latitude: r.latitude ? Number(r.latitude) : null,
          longitude: r.longitude ? Number(r.longitude) : null,
          source: 'database',
          placeId: null,
        },
        [r.provinceState, r.country],
      );
    }
    if (r.barangayDistrict) {
      pushEntry(
        {
          id: `db:dist:${normalizeKey(r.barangayDistrict)}:${normalizeKey(r.city ?? r.municipality ?? '')}`,
          name: r.barangayDistrict,
          locationType: 'district_locality',
          country: r.country ?? null,
          countryCode: null,
          provinceState: r.provinceState ?? null,
          region: null,
          city: r.city ?? null,
          municipality: r.municipality ?? null,
          district: r.barangayDistrict,
          postalCode: null,
          latitude: r.latitude ? Number(r.latitude) : null,
          longitude: r.longitude ? Number(r.longitude) : null,
          source: 'database',
          placeId: null,
        },
        [r.municipality || r.city, r.provinceState, r.country],
      );
    }
  }

  return Array.from(map.values())
    .sort((a, b) => {
      if (qNorm) {
        const aExact = normalizeKey(a.name) === qNorm ? 0 : 1;
        const bExact = normalizeKey(b.name) === qNorm ? 0 : 1;
        if (aExact !== bExact) return aExact - bExact;
        const aStarts = normalizeKey(a.name).startsWith(qNorm) ? 0 : 1;
        const bStarts = normalizeKey(b.name).startsWith(qNorm) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
      }
      return TYPE_ORDER[a.locationType] - TYPE_ORDER[b.locationType] || a.name.localeCompare(b.name);
    })
    .slice(0, limit);
}

function rankAndDedupe(
  items: LocationSuggestionItem[],
  query: string,
  limit: number,
): LocationSuggestionItem[] {
  const qNorm = normalizeKey(query);
  const seen = new Set<string>();
  const unique: LocationSuggestionItem[] = [];

  for (const item of items) {
    const key = `${item.locationType}|${normalizeKey(item.name)}|${normalizeKey(item.hierarchy)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }

  unique.sort((a, b) => {
    const aName = normalizeKey(a.name);
    const bName = normalizeKey(b.name);
    const aExact = aName === qNorm ? 0 : 1;
    const bExact = bName === qNorm ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;

    const aStarts = aName.startsWith(qNorm) ? 0 : 1;
    const bStarts = bName.startsWith(qNorm) ? 0 : 1;
    if (aStarts !== bStarts) return aStarts - bStarts;

    // Prefer exact-name broad regions (Country/Province/State) slightly over tiny localities
    if (aExact === 0 && bExact === 0) {
      const typeDiff = TYPE_ORDER[a.locationType] - TYPE_ORDER[b.locationType];
      if (typeDiff !== 0) return typeDiff;
    }

    const aNameMatch = aName.includes(qNorm) ? 0 : 1;
    const bNameMatch = bName.includes(qNorm) ? 0 : 1;
    if (aNameMatch !== bNameMatch) return aNameMatch - bNameMatch;

    return TYPE_ORDER[a.locationType] - TYPE_ORDER[b.locationType] || a.name.localeCompare(b.name);
  });

  return unique.slice(0, limit);
}

export async function getUnifiedLocationSuggestions(
  ownerId: number,
  rawQuery: string,
  limit = 10,
): Promise<{
  items: LocationSuggestionItem[];
  source: 'geoapify' | 'nominatim' | 'database';
  cacheHit: boolean;
}> {
  const query = rawQuery.trim();

  // When field is clicked while empty, show real distinct locations from the user's database
  if (query.length < 2) {
    const dbItems = await getDatabaseLocationSuggestions(ownerId, query, limit);
    return { items: dbItems, source: 'database', cacheHit: false };
  }

  const dbMatches = await getDatabaseLocationSuggestions(ownerId, query, 5);

  // Check cache for worldwide geocoding results
  const cached = getCachedLocations(query);
  if (cached) {
    return {
      items: rankAndDedupe([...cached.items, ...dbMatches], query, limit),
      source: cached.providerUsed,
      cacheHit: true,
    };
  }

  let externalItems: LocationSuggestionItem[] = [];
  let providerUsed: 'geoapify' | 'nominatim' | 'database' = 'database';

  // 1. Primary: Geoapify Geocoding Autocomplete API (when GEOAPIFY_API_KEY is configured)
  if (getProviderEnvStatus('geoapify')) {
    try {
      externalItems = await suggestLocationsGeoapify(query, limit);
      providerUsed = 'geoapify';
      setCachedLocations(query, externalItems, 'geoapify');
    } catch (err) {
      console.warn(
        'Geoapify location autocomplete unavailable, falling back:',
        err instanceof Error ? err.message : err,
      );
    }
  }

  // 2. Fallback: OpenStreetMap Nominatim (worldwide keyless geocoding) when Geoapify is unconfigured or fails
  if (externalItems.length === 0 && providerUsed !== 'geoapify') {
    try {
      externalItems = await suggestLocationsNominatim(query, limit);
      providerUsed = 'nominatim';
      setCachedLocations(query, externalItems, 'nominatim');
    } catch (err) {
      console.warn(
        'Nominatim location autocomplete fallback failed:',
        err instanceof Error ? err.message : err,
      );
    }
  }

  return {
    items: rankAndDedupe([...externalItems, ...dbMatches], query, limit),
    source: providerUsed,
    cacheHit: false,
  };
}
