import crypto from 'node:crypto';
import { and, count, eq, gte, inArray } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  apiProviders,
  apiUsageLogs,
  businessContacts,
  businesses,
  businessLocations,
  businessWebsites,
  dataSources,
  enrichmentHistory,
  leadRecords,
  searchHistory,
  searchResults,
  socialMediaAccounts,
} from '../../db/schema.ts';
import { ensureApiProvidersForUser } from '../../db/repository.ts';
import { loadAllUserBusinessRows } from '../../db/search.ts';
import {
  buildSearchQueryString,
  extractDomain,
  extractEnrichmentFromWebResults,
  lookupHunterDomainEmail,
  runProviderConnectionTest,
  sanitizeHttpUrl,
  searchBingWeb,
  searchBraveWeb,
  searchGeoapifyPlaces,
  searchGooglePlaces,
  searchSerpApiMaps,
  searchSerpApiWeb,
  searchTavilyWeb,
  webResultsToDiscoveredBusinesses,
} from './adapters.ts';
import { getProviderDefinition, getProviderEnvStatus } from './registry.ts';
import type {
  DiscoveredBusiness,
  EnrichableField,
  EnrichmentFieldFindings,
  ProviderTestResult,
  SearchQueryInput,
} from './types.ts';

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const RESPONSE_CACHE = new Map<string, CacheEntry<unknown>>();
const MAX_CACHE_ENTRIES = 500;

function makeCacheKey(ownerId: number, providerKey: string, payload: unknown): string {
  const hash = crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex')
    .slice(0, 24);
  return `${ownerId}:${providerKey}:${hash}`;
}

function getCached<T>(key: string): T | null {
  const entry = RESPONSE_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    RESPONSE_CACHE.delete(key);
    return null;
  }
  return entry.value as T;
}

function setCached<T>(key: string, value: T, ttlHours: number): void {
  if (RESPONSE_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = RESPONSE_CACHE.keys().next().value;
    if (oldestKey) RESPONSE_CACHE.delete(oldestKey);
  }
  const safeTtlHours = Math.max(1, Math.min(ttlHours, 720));
  RESPONSE_CACHE.set(key, {
    value,
    expiresAt: Date.now() + safeTtlHours * 3600 * 1000,
  });
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function computeQualityStatus(flags: {
  hasLocation: boolean;
  hasEmail: boolean;
  hasPhone: boolean;
  hasWebsite: boolean;
}): 'incomplete' | 'complete' {
  return flags.hasLocation && (flags.hasEmail || flags.hasPhone) && flags.hasWebsite
    ? 'complete'
    : 'incomplete';
}

async function getProviderRow(ownerId: number, providerKey: string) {
  await ensureApiProvidersForUser(ownerId);
  const [row] = await db
    .select()
    .from(apiProviders)
    .where(
      and(
        eq(apiProviders.ownerId, ownerId),
        eq(apiProviders.providerKey, providerKey),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function checkProviderQuota(
  ownerId: number,
  providerKey: string,
): Promise<{
  allowed: boolean;
  dailyUsed: number;
  dailyLimit: number;
  monthlyUsed: number;
  monthlyLimit: number;
  reason?: string;
}> {
  const provider = await getProviderRow(ownerId, providerKey);
  const dailyLimit = provider?.dailyLimit ?? 100;
  const monthlyLimit = provider?.monthlyLimit ?? 1000;

  const now = new Date();
  const startOfDay = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const startOfMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );

  const [dailyRow] = await db
    .select({ total: count(apiUsageLogs.id) })
    .from(apiUsageLogs)
    .where(
      and(
        eq(apiUsageLogs.ownerId, ownerId),
        eq(apiUsageLogs.providerKey, providerKey),
        eq(apiUsageLogs.cacheHit, false),
        gte(apiUsageLogs.createdAt, startOfDay),
      ),
    );

  const [monthlyRow] = await db
    .select({ total: count(apiUsageLogs.id) })
    .from(apiUsageLogs)
    .where(
      and(
        eq(apiUsageLogs.ownerId, ownerId),
        eq(apiUsageLogs.providerKey, providerKey),
        eq(apiUsageLogs.cacheHit, false),
        gte(apiUsageLogs.createdAt, startOfMonth),
      ),
    );

  const dailyUsed = Number(dailyRow?.total ?? 0);
  const monthlyUsed = Number(monthlyRow?.total ?? 0);

  if (dailyUsed >= dailyLimit) {
    return {
      allowed: false,
      dailyUsed,
      dailyLimit,
      monthlyUsed,
      monthlyLimit,
      reason: `Daily limit reached (${dailyUsed}/${dailyLimit}). Increase limit in API Management to continue.`,
    };
  }
  if (monthlyUsed >= monthlyLimit) {
    return {
      allowed: false,
      dailyUsed,
      dailyLimit,
      monthlyUsed,
      monthlyLimit,
      reason: `Monthly limit reached (${monthlyUsed}/${monthlyLimit}). Increase limit in API Management to continue.`,
    };
  }
  return { allowed: true, dailyUsed, dailyLimit, monthlyUsed, monthlyLimit };
}

async function logUsage(params: {
  ownerId: number;
  providerKey: string;
  endpoint: string;
  requestSummary: string;
  cacheHit: boolean;
  statusCode?: number | null;
  latencyMs?: number | null;
  estimatedCost?: string | null;
  errorMessage?: string | null;
}) {
  await db.insert(apiUsageLogs).values({
    ownerId: params.ownerId,
    providerKey: params.providerKey,
    endpoint: params.endpoint,
    requestSummary: params.requestSummary.slice(0, 240),
    cacheHit: params.cacheHit,
    statusCode: params.statusCode ?? null,
    latencyMs: params.latencyMs ?? null,
    estimatedCost: params.cacheHit ? '0' : (params.estimatedCost ?? null),
    errorMessage: params.errorMessage ? params.errorMessage.slice(0, 400) : null,
  });
}

export async function testAndRecordProvider(
  ownerId: number,
  providerKey: string,
): Promise<ProviderTestResult> {
  await ensureApiProvidersForUser(ownerId);
  const def = getProviderDefinition(providerKey);
  const result = await runProviderConnectionTest(providerKey);

  await db
    .update(apiProviders)
    .set({
      lastTestedAt: new Date(result.testedAt),
      lastTestStatus: result.status,
      lastError: result.ok ? null : result.message.slice(0, 400),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(apiProviders.ownerId, ownerId),
        eq(apiProviders.providerKey, providerKey),
      ),
    );

  if (result.status !== 'not_configured') {
    await logUsage({
      ownerId,
      providerKey,
      endpoint: 'connection_test',
      requestSummary: 'Provider connection verification',
      cacheHit: false,
      statusCode: result.statusCode,
      latencyMs: result.latencyMs,
      estimatedCost: def?.estimatedCostPerRequest ?? null,
      errorMessage: result.ok ? null : result.message,
    });
  }

  return result;
}

export async function getReadyProviders(ownerId: number) {
  await ensureApiProvidersForUser(ownerId);
  const rows = await db
    .select()
    .from(apiProviders)
    .where(eq(apiProviders.ownerId, ownerId));

  return rows.map((row) => ({
    ...row,
    isConfigured: getProviderEnvStatus(row.providerKey),
  }));
}

async function upsertDiscoveredBusiness(
  ownerId: number,
  item: DiscoveredBusiness,
): Promise<'created' | 'updated' | 'skipped'> {
  const normalizedName = normalizeText(item.businessName);
  if (!normalizedName) return 'skipped';

  const existingRows = await loadAllUserBusinessRows(ownerId);
  const itemDomain = extractDomain(item.website);
  const itemCityNorm = item.city ? normalizeText(item.city) : '';

  const match = existingRows.find((existing) => {
    if (
      item.externalProviderId &&
      existing.businessName &&
      normalizeText(existing.businessName) === normalizedName &&
      existing.city &&
      itemCityNorm &&
      normalizeText(existing.city) === itemCityNorm
    ) {
      return true;
    }
    if (
      itemDomain &&
      existing.websiteDomain &&
      existing.websiteDomain.toLowerCase() === itemDomain &&
      (!itemCityNorm ||
        !existing.city ||
        normalizeText(existing.city) === itemCityNorm)
    ) {
      return true;
    }
    if (
      normalizeText(existing.businessName) === normalizedName &&
      itemCityNorm &&
      existing.city &&
      normalizeText(existing.city) === itemCityNorm
    ) {
      return true;
    }
    return false;
  });

  const [sourceRow] = await db
    .insert(dataSources)
    .values({
      ownerId,
      providerKey: item.providerKey,
      sourceName: item.sourceName,
      sourceUrl: sanitizeHttpUrl(item.sourceUrl),
      externalId: item.externalProviderId ?? null,
      recordType: 'business',
    })
    .returning();

  if (match) {
    // Only fill missing fields—never overwrite already populated or verified values
    let touched = false;
    const bizUpdates: Partial<typeof businesses.$inferInsert> = {};
    if (!match.industry && item.industry) {
      bizUpdates.industry = item.industry;
      touched = true;
    }
    if (!match.description && item.description) {
      bizUpdates.description = item.description;
      touched = true;
    }
    if (!match.operatingHours && item.operatingHours) {
      bizUpdates.operatingHours = item.operatingHours;
      touched = true;
    }
    if (!match.rating && item.rating !== null && item.rating !== undefined) {
      bizUpdates.rating = item.rating.toFixed(2);
      touched = true;
    }
    if (
      match.reviewCount === null &&
      item.reviewCount !== null &&
      item.reviewCount !== undefined
    ) {
      bizUpdates.reviewCount = item.reviewCount;
      touched = true;
    }
    if (Object.keys(bizUpdates).length > 0) {
      bizUpdates.updatedAt = new Date();
      await db
        .update(businesses)
        .set(bizUpdates)
        .where(and(eq(businesses.id, match.id), eq(businesses.ownerId, ownerId)));
    }

    if (!match.fullAddress && item.fullAddress) {
      await db.insert(businessLocations).values({
        businessId: match.id,
        fullAddress: item.fullAddress,
        streetAddress: item.streetAddress ?? null,
        municipality: item.municipality ?? null,
        city: item.city ?? null,
        provinceState: item.provinceState ?? null,
        country: item.country ?? null,
        postalCode: item.postalCode ?? null,
        latitude: item.latitude !== null && item.latitude !== undefined ? String(item.latitude) : null,
        longitude: item.longitude !== null && item.longitude !== undefined ? String(item.longitude) : null,
        isPrimary: true,
        verificationStatus: 'needs_verification',
        sourceId: sourceRow.id,
      });
      touched = true;
    }

    if (!match.email && item.email) {
      await db.insert(businessContacts).values({
        businessId: match.id,
        contactType: 'email',
        value: item.email.toLowerCase(),
        normalizedValue: item.email.toLowerCase(),
        isPrimary: true,
        verificationStatus: 'needs_verification',
        sourceId: sourceRow.id,
      });
      touched = true;
    }
    if (!match.phone && item.phone) {
      await db.insert(businessContacts).values({
        businessId: match.id,
        contactType: 'phone',
        value: item.phone,
        normalizedValue: item.phone.replace(/\D/g, ''),
        isPrimary: true,
        verificationStatus: 'needs_verification',
        sourceId: sourceRow.id,
      });
      touched = true;
    }
    if (!match.website && item.website) {
      const cleanWeb = sanitizeHttpUrl(item.website);
      if (cleanWeb) {
        await db.insert(businessWebsites).values({
          businessId: match.id,
          url: cleanWeb,
          normalizedDomain: extractDomain(cleanWeb),
          status: 'has_website',
          isPrimary: true,
          sourceId: sourceRow.id,
        });
        touched = true;
      }
    }
    if (!match.socialUrl && item.socials?.length) {
      for (const s of item.socials.slice(0, 3)) {
        await db.insert(socialMediaAccounts).values({
          businessId: match.id,
          platform: s.platform,
          url: s.url,
          handle: s.handle ?? null,
          verificationStatus: 'needs_verification',
          sourceId: sourceRow.id,
        });
        touched = true;
      }
    }

    return touched ? 'updated' : 'skipped';
  }

  const cleanWeb = sanitizeHttpUrl(item.website);
  const quality = computeQualityStatus({
    hasLocation: Boolean(item.fullAddress || item.city || item.provinceState),
    hasEmail: Boolean(item.email),
    hasPhone: Boolean(item.phone),
    hasWebsite: Boolean(cleanWeb),
  });

  const [created] = await db
    .insert(businesses)
    .values({
      ownerId,
      businessName: item.businessName,
      normalizedName,
      industry: item.industry ?? null,
      description: item.description ?? null,
      operatingHours: item.operatingHours ?? null,
      businessStatus: 'active',
      dataQualityStatus: quality,
      rating:
        item.rating !== null && item.rating !== undefined
          ? item.rating.toFixed(2)
          : null,
      reviewCount: item.reviewCount ?? null,
      primarySourceId: sourceRow.id,
      externalProviderId: item.externalProviderId ?? null,
    })
    .returning();

  if (
    item.fullAddress ||
    item.city ||
    item.provinceState ||
    item.country ||
    item.postalCode
  ) {
    await db.insert(businessLocations).values({
      businessId: created.id,
      fullAddress: item.fullAddress ?? null,
      streetAddress: item.streetAddress ?? null,
      municipality: item.municipality ?? null,
      city: item.city ?? null,
      provinceState: item.provinceState ?? null,
      country: item.country ?? null,
      postalCode: item.postalCode ?? null,
      latitude:
        item.latitude !== null && item.latitude !== undefined
          ? String(item.latitude)
          : null,
      longitude:
        item.longitude !== null && item.longitude !== undefined
          ? String(item.longitude)
          : null,
      isPrimary: true,
      verificationStatus: 'needs_verification',
      sourceId: sourceRow.id,
    });
  }

  if (item.email) {
    await db.insert(businessContacts).values({
      businessId: created.id,
      contactType: 'email',
      value: item.email.toLowerCase(),
      normalizedValue: item.email.toLowerCase(),
      isPrimary: true,
      verificationStatus: 'needs_verification',
      sourceId: sourceRow.id,
    });
  }

  if (item.phone) {
    await db.insert(businessContacts).values({
      businessId: created.id,
      contactType: 'phone',
      value: item.phone,
      normalizedValue: item.phone.replace(/\D/g, ''),
      isPrimary: true,
      verificationStatus: 'needs_verification',
      sourceId: sourceRow.id,
    });
  }

  await db.insert(businessWebsites).values({
    businessId: created.id,
    url: cleanWeb,
    normalizedDomain: extractDomain(cleanWeb),
    status: cleanWeb ? 'has_website' : 'no_website_found',
    isPrimary: true,
    sourceId: sourceRow.id,
  });

  if (item.socials?.length) {
    for (const s of item.socials.slice(0, 3)) {
      await db.insert(socialMediaAccounts).values({
        businessId: created.id,
        platform: s.platform,
        url: s.url,
        handle: s.handle ?? null,
        verificationStatus: 'needs_verification',
        sourceId: sourceRow.id,
      });
    }
  }

  return 'created';
}

const DISCOVERY_PRIORITY = [
  'geoapify',
  'google_places',
  'serpapi',
  'brave_search',
  'bing_search',
  'tavily',
];

export interface LiveSearchBusinessItem extends DiscoveredBusiness {
  isSaved: boolean;
  savedBusinessId: number | null;
  savedLeadId: number | null;
  retrievedAt: string;
}

/**
 * Primary Geoapify Places discovery search returning live results annotated
 * with per-user saved status (never auto-saves all results).
 */
export async function searchGeoapifyLive(
  ownerId: number,
  input: SearchQueryInput & { page?: number; pageSize?: number },
): Promise<{
  ok: boolean;
  configured: boolean;
  providerKey: 'geoapify';
  items: LiveSearchBusinessItem[];
  page: number;
  pageSize: number;
  hasMore: boolean;
  cacheHit: boolean;
  message?: string;
}> {
  const page = Math.max(input.page ?? 1, 1);
  const pageSize = Math.min(Math.max(input.pageSize ?? 20, 1), 20);
  const offset = (page - 1) * pageSize;

  const isConfigured = getProviderEnvStatus('geoapify');
  if (!isConfigured) {
    return {
      ok: false,
      configured: false,
      providerKey: 'geoapify',
      items: [],
      page,
      pageSize,
      hasMore: false,
      cacheHit: false,
      message:
        'Geoapify API is not connected yet. Set GEOAPIFY_API_KEY in server environment secrets to search live business listings.',
    };
  }

  const provRow = await getProviderRow(ownerId, 'geoapify');
  const ttlHours = provRow?.cacheTtlHours ?? 72;
  const querySummary = buildSearchQueryString(input) || 'geoapify discovery';

  const cacheKey = makeCacheKey(ownerId, 'geoapify', {
    mode: 'live_places',
    businessName: input.businessName ?? '',
    query: input.query ?? '',
    industry: input.industry ?? '',
    country: input.country ?? '',
    provinceState: input.provinceState ?? '',
    city: input.city ?? '',
    municipality: input.municipality ?? '',
    barangayDistrict: input.barangayDistrict ?? '',
    postalCode: input.postalCode ?? '',
    locationType: input.locationType ?? '',
    placeId: input.placeId ?? '',
    radiusKm: input.radiusKm ?? null,
    centerLat: input.centerLat ?? null,
    centerLng: input.centerLng ?? null,
    page,
    pageSize,
  });

  type CachedGeo = { items: DiscoveredBusiness[]; hasMore: boolean; retrievedAt: string };
  let cached = getCached<CachedGeo>(cacheKey);
  let cacheHit = false;
  let externalApiCalls = 0;

  if (cached) {
    cacheHit = true;
    await logUsage({
      ownerId,
      providerKey: 'geoapify',
      endpoint: 'v2/places_cached',
      requestSummary: querySummary,
      cacheHit: true,
      statusCode: 200,
      latencyMs: 0,
    });
  } else {
    const quota = await checkProviderQuota(ownerId, 'geoapify');
    if (!quota.allowed) {
      return {
        ok: false,
        configured: true,
        providerKey: 'geoapify',
        items: [],
        page,
        pageSize,
        hasMore: false,
        cacheHit: false,
        message: quota.reason || 'Geoapify usage quota reached.',
      };
    }
    try {
      externalApiCalls = 1;
      const res = await searchGeoapifyPlaces({ ...input, limit: pageSize, offset });
      cached = {
        items: res.items,
        hasMore: res.hasMore,
        retrievedAt: new Date().toISOString(),
      };
      setCached(cacheKey, cached, ttlHours);
      await logUsage({
        ownerId,
        providerKey: 'geoapify',
        endpoint: res.endpoint,
        requestSummary: querySummary,
        cacheHit: false,
        statusCode: res.statusCode,
        latencyMs: res.latencyMs,
        estimatedCost: provRow?.estimatedCostPerRequest ?? '0.00000',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Geoapify request failed.';
      await logUsage({
        ownerId,
        providerKey: 'geoapify',
        endpoint: 'v2/places_error',
        requestSummary: querySummary,
        cacheHit: false,
        errorMessage: msg,
      });
      return {
        ok: false,
        configured: true,
        providerKey: 'geoapify',
        items: [],
        page,
        pageSize,
        hasMore: false,
        cacheHit: false,
        message: msg,
      };
    }
  }

  // Cross-check against THIS user's saved leads & businesses
  const existingRows = await loadAllUserBusinessRows(ownerId);
  const ownedExtIds = await db
    .select({
      id: businesses.id,
      externalProviderId: businesses.externalProviderId,
    })
    .from(businesses)
    .where(eq(businesses.ownerId, ownerId));
  const extIdToBizId = new Map<string, number>();
  for (const r of ownedExtIds) {
    if (r.externalProviderId) extIdToBizId.set(r.externalProviderId, r.id);
  }
  const bizIdToRow = new Map(existingRows.map((r) => [r.id, r]));

  const annotated: LiveSearchBusinessItem[] = cached.items.map((item) => {
    let matchedRow = item.externalProviderId
      ? bizIdToRow.get(extIdToBizId.get(item.externalProviderId) ?? -1) ?? null
      : null;

    if (!matchedRow) {
      const normName = normalizeText(item.businessName);
      const normCity = item.city ? normalizeText(item.city) : '';
      const itemDom = extractDomain(item.website);
      matchedRow =
        existingRows.find((e) => {
          if (
            normName &&
            normalizeText(e.businessName) === normName &&
            normCity &&
            e.city &&
            normalizeText(e.city) === normCity
          ) {
            return true;
          }
          if (
            itemDom &&
            e.websiteDomain &&
            e.websiteDomain.toLowerCase() === itemDom &&
            (!normCity || !e.city || normalizeText(e.city) === normCity)
          ) {
            return true;
          }
          return false;
        }) ?? null;
    }

    return {
      ...item,
      isSaved: Boolean(matchedRow && matchedRow.leadId),
      savedBusinessId: matchedRow?.id ?? null,
      savedLeadId: matchedRow?.leadId ?? null,
      retrievedAt: cached!.retrievedAt,
    };
  });

  await db.insert(searchHistory).values({
    ownerId,
    queryMode: 'geoapify_places',
    searchQuery: input.query?.trim() || input.businessName?.trim() || querySummary,
    industry: input.industry?.trim() || null,
    country: input.country?.trim() || null,
    provinceState: input.provinceState?.trim() || null,
    city: input.city?.trim() || null,
    municipality: input.municipality?.trim() || null,
    postalCode: input.postalCode?.trim() || null,
    radiusKm: input.radiusKm ?? null,
    filtersJson: { provider: 'geoapify', page, pageSize },
    resultCount: annotated.length,
    dbHits: annotated.filter((a) => a.isSaved).length,
    externalApiCalls,
    cacheHit,
  });

  return {
    ok: true,
    configured: true,
    providerKey: 'geoapify',
    items: annotated,
    page,
    pageSize,
    hasMore: cached.hasMore,
    cacheHit,
  };
}

export interface LiveExternalSearchResponse {
  ok: boolean;
  configured: boolean;
  providersChecked: Array<{
    providerKey: string;
    displayName: string;
    status: 'ok' | 'not_configured' | 'quota_exceeded' | 'error';
    found: number;
    cacheHit: boolean;
    message?: string;
  }>;
  items: Array<
    LiveSearchBusinessItem & {
      alreadyInDatabase: boolean;
    }
  >;
  page: number;
  pageSize: number;
  hasMore: boolean;
  cacheHit: boolean;
  message?: string;
}

/**
 * Non-destructive live external search:
 * 1) Always starts with Geoapify Places API (primary provider).
 * 2) Continues with other configured & enabled providers per API Management settings.
 * 3) Deduplicates across providers and annotates against the user's internal DB
 *    WITHOUT overwriting or auto-creating records.
 */
export async function searchExternalProvidersLive(
  ownerId: number,
  input: SearchQueryInput & { page?: number; pageSize?: number },
): Promise<LiveExternalSearchResponse> {
  const page = Math.max(input.page ?? 1, 1);
  const pageSize = Math.min(Math.max(input.pageSize ?? 20, 1), 20);
  const queryText = buildSearchQueryString(input);
  const providersChecked: LiveExternalSearchResponse['providersChecked'] = [];
  const combinedRaw: LiveSearchBusinessItem[] = [];
  let hasMore = false;
  let anyCacheHit = false;
  let anyConfigured = false;

  // 1. Always start with Geoapify Places API (primary)
  const geoRes = await searchGeoapifyLive(ownerId, { ...input, page, pageSize });
  if (geoRes.configured) {
    anyConfigured = true;
    anyCacheHit = anyCacheHit || geoRes.cacheHit;
    hasMore = geoRes.hasMore;
    if (geoRes.ok) {
      combinedRaw.push(...geoRes.items);
      providersChecked.push({
        providerKey: 'geoapify',
        displayName: 'Geoapify Places API',
        status: 'ok',
        found: geoRes.items.length,
        cacheHit: geoRes.cacheHit,
      });
    } else {
      providersChecked.push({
        providerKey: 'geoapify',
        displayName: 'Geoapify Places API',
        status: geoRes.message?.toLowerCase().includes('limit')
          ? 'quota_exceeded'
          : 'error',
        found: 0,
        cacheHit: false,
        message: geoRes.message,
      });
    }
  } else {
    providersChecked.push({
      providerKey: 'geoapify',
      displayName: 'Geoapify Places API',
      status: 'not_configured',
      found: 0,
      cacheHit: false,
      message: geoRes.message,
    });
  }

  // 2. Continue with other configured & enabled discovery providers (page 1 only to avoid unnecessary quotas)
  if (page === 1 && queryText) {
    const allProviders = await getReadyProviders(ownerId);
    const secondaryKeys = [
      'google_places',
      'serpapi',
      'brave_search',
      'bing_search',
      'tavily',
    ];
    const activeSecondary = secondaryKeys
      .map((key) => allProviders.find((p) => p.providerKey === key))
      .filter((p): p is NonNullable<typeof p> =>
        Boolean(p && p.isConfigured && p.isEnabled),
      );

    const nowIso = new Date().toISOString();
    for (const prov of activeSecondary) {
      anyConfigured = true;
      const cacheKey = makeCacheKey(ownerId, prov.providerKey, {
        mode: 'live_secondary',
        queryText,
        limit: pageSize,
        radiusKm: input.radiusKm ?? null,
      });
      const cached = getCached<{ items: DiscoveredBusiness[]; retrievedAt: string }>(
        cacheKey,
      );
      let items: DiscoveredBusiness[] = [];
      let retrievedAt = nowIso;
      let isCacheHit = false;

      if (cached) {
        items = cached.items;
        retrievedAt = cached.retrievedAt;
        isCacheHit = true;
        anyCacheHit = true;
        await logUsage({
          ownerId,
          providerKey: prov.providerKey,
          endpoint: 'live_cached',
          requestSummary: queryText,
          cacheHit: true,
          statusCode: 200,
          latencyMs: 0,
        });
      } else {
        const quota = await checkProviderQuota(ownerId, prov.providerKey);
        if (!quota.allowed) {
          providersChecked.push({
            providerKey: prov.providerKey,
            displayName: prov.displayName,
            status: 'quota_exceeded',
            found: 0,
            cacheHit: false,
            message: quota.reason,
          });
          continue;
        }
        try {
          if (prov.providerKey === 'google_places') {
            const res = await searchGooglePlaces({ ...input, limit: pageSize });
            items = res.items;
            await logUsage({
              ownerId,
              providerKey: prov.providerKey,
              endpoint: res.endpoint,
              requestSummary: queryText,
              cacheHit: false,
              statusCode: res.statusCode,
              latencyMs: res.latencyMs,
              estimatedCost: prov.estimatedCostPerRequest,
            });
          } else if (prov.providerKey === 'serpapi') {
            const res = await searchSerpApiMaps({ ...input, limit: pageSize });
            items = res.items;
            await logUsage({
              ownerId,
              providerKey: prov.providerKey,
              endpoint: res.endpoint,
              requestSummary: queryText,
              cacheHit: false,
              statusCode: res.statusCode,
              latencyMs: res.latencyMs,
              estimatedCost: prov.estimatedCostPerRequest,
            });
          } else if (prov.providerKey === 'brave_search') {
            const res = await searchBraveWeb(queryText, pageSize);
            items = webResultsToDiscoveredBusinesses(
              prov.providerKey,
              'Brave Search API',
              res.results,
              input,
            );
            await logUsage({
              ownerId,
              providerKey: prov.providerKey,
              endpoint: res.endpoint,
              requestSummary: queryText,
              cacheHit: false,
              statusCode: res.statusCode,
              latencyMs: res.latencyMs,
              estimatedCost: prov.estimatedCostPerRequest,
            });
          } else if (prov.providerKey === 'bing_search') {
            const res = await searchBingWeb(queryText, pageSize);
            items = webResultsToDiscoveredBusinesses(
              prov.providerKey,
              'Bing Search API',
              res.results,
              input,
            );
            await logUsage({
              ownerId,
              providerKey: prov.providerKey,
              endpoint: res.endpoint,
              requestSummary: queryText,
              cacheHit: false,
              statusCode: res.statusCode,
              latencyMs: res.latencyMs,
              estimatedCost: prov.estimatedCostPerRequest,
            });
          } else if (prov.providerKey === 'tavily') {
            const res = await searchTavilyWeb(queryText, pageSize);
            items = webResultsToDiscoveredBusinesses(
              prov.providerKey,
              'Tavily API',
              res.results,
              input,
            );
            await logUsage({
              ownerId,
              providerKey: prov.providerKey,
              endpoint: res.endpoint,
              requestSummary: queryText,
              cacheHit: false,
              statusCode: res.statusCode,
              latencyMs: res.latencyMs,
              estimatedCost: prov.estimatedCostPerRequest,
            });
          }
          setCached(cacheKey, { items, retrievedAt }, prov.cacheTtlHours);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'External search failed.';
          await logUsage({
            ownerId,
            providerKey: prov.providerKey,
            endpoint: 'live_error',
            requestSummary: queryText,
            cacheHit: false,
            errorMessage: msg,
          });
          providersChecked.push({
            providerKey: prov.providerKey,
            displayName: prov.displayName,
            status: 'error',
            found: 0,
            cacheHit: false,
            message: msg,
          });
          continue;
        }
      }

      providersChecked.push({
        providerKey: prov.providerKey,
        displayName: prov.displayName,
        status: 'ok',
        found: items.length,
        cacheHit: isCacheHit,
      });

      for (const it of items) {
        combinedRaw.push({
          ...it,
          isSaved: false,
          savedBusinessId: null,
          savedLeadId: null,
          retrievedAt,
        });
      }
    }
  }

  // Deduplicate across providers & annotate against THIS user's internal DB (never overwriting)
  const existingRows = await loadAllUserBusinessRows(ownerId);
  const ownedExtIds = await db
    .select({
      id: businesses.id,
      externalProviderId: businesses.externalProviderId,
    })
    .from(businesses)
    .where(eq(businesses.ownerId, ownerId));
  const extIdToBizId = new Map<string, number>();
  for (const r of ownedExtIds) {
    if (r.externalProviderId) extIdToBizId.set(r.externalProviderId, r.id);
  }
  const bizIdToRow = new Map(existingRows.map((r) => [r.id, r]));

  const seenKeys = new Set<string>();
  const finalItems: LiveExternalSearchResponse['items'] = [];

  for (const item of combinedRaw) {
    const normName = normalizeText(item.businessName);
    if (!normName) continue;
    const normAddr = item.fullAddress ? normalizeText(item.fullAddress) : '';
    const normCity = item.city ? normalizeText(item.city) : '';
    const dedupKey = `${normName}|${normAddr || normCity}`;
    if (seenKeys.has(dedupKey)) continue;
    seenKeys.add(dedupKey);

    let matchedRow = item.externalProviderId
      ? bizIdToRow.get(extIdToBizId.get(item.externalProviderId) ?? -1) ?? null
      : null;

    if (!matchedRow) {
      const itemDom = extractDomain(item.website);
      const itemPhoneDigits = item.phone ? item.phone.replace(/\D/g, '') : '';
      matchedRow =
        existingRows.find((e) => {
          const eName = normalizeText(e.businessName);
          const eAddr = e.fullAddress ? normalizeText(e.fullAddress) : '';
          const eCity = e.city ? normalizeText(e.city) : '';
          const ePhoneDigits = e.phone ? e.phone.replace(/\D/g, '') : '';

          if (eName === normName && normAddr && eAddr && eAddr === normAddr) {
            return true;
          }
          if (eName === normName && normCity && eCity && eCity === normCity) {
            return true;
          }
          if (
            eName === normName &&
            itemPhoneDigits.length >= 7 &&
            ePhoneDigits === itemPhoneDigits
          ) {
            return true;
          }
          if (
            itemDom &&
            e.websiteDomain &&
            e.websiteDomain.toLowerCase() === itemDom &&
            (!normCity || !eCity || eCity === normCity)
          ) {
            return true;
          }
          return false;
        }) ?? null;
    }

    finalItems.push({
      ...item,
      isSaved: Boolean(matchedRow?.leadId),
      alreadyInDatabase: Boolean(matchedRow),
      savedBusinessId: matchedRow?.id ?? null,
      savedLeadId: matchedRow?.leadId ?? null,
    });
  }

  const anyOk = providersChecked.some((p) => p.status === 'ok');
  const firstErrorMsg = providersChecked.find(
    (p) => p.status === 'error' || p.status === 'quota_exceeded',
  )?.message;

  return {
    ok: anyOk,
    configured: anyConfigured,
    providersChecked,
    items: finalItems,
    page,
    pageSize,
    hasMore,
    cacheHit: anyCacheHit,
    message: !anyConfigured
      ? 'Geoapify API is not connected yet. Set GEOAPIFY_API_KEY in server environment secrets (and optionally enable other providers in API Management) to search external business listings.'
      : !anyOk
        ? firstErrorMsg || 'External search providers returned an error.'
        : undefined,
  };
}

/**
 * Saves ONE individual discovered business into the current user's database
 * and Saved Leads table, preventing duplicate saves for that user.
 */
export async function saveSingleExternalBusiness(
  ownerId: number,
  item: DiscoveredBusiness,
): Promise<{
  alreadySaved: boolean;
  businessId: number;
  leadId: number;
}> {
  const normalizedName = normalizeText(item.businessName);
  if (!normalizedName) {
    throw new Error('Business name is required.');
  }

  // Check duplicates scoped strictly to this user (name, address, city, phone, domain, external ID)
  let existingBizId: number | null = null;

  if (item.externalProviderId) {
    const [extMatch] = await db
      .select({ id: businesses.id })
      .from(businesses)
      .where(
        and(
          eq(businesses.ownerId, ownerId),
          eq(businesses.externalProviderId, item.externalProviderId),
        ),
      )
      .limit(1);
    if (extMatch) existingBizId = extMatch.id;
  }

  if (!existingBizId) {
    const existingRows = await loadAllUserBusinessRows(ownerId);
    const normAddr = item.fullAddress ? normalizeText(item.fullAddress) : '';
    const normCity = item.city ? normalizeText(item.city) : '';
    const itemDomain = extractDomain(item.website);
    const itemPhoneDigits = item.phone ? item.phone.replace(/\D/g, '') : '';
    const matched = existingRows.find((e) => {
      const eName = normalizeText(e.businessName);
      const eAddr = e.fullAddress ? normalizeText(e.fullAddress) : '';
      const eCity = e.city ? normalizeText(e.city) : '';
      const ePhoneDigits = e.phone ? e.phone.replace(/\D/g, '') : '';

      if (eName === normalizedName && normAddr && eAddr && eAddr === normAddr) {
        return true;
      }
      if (eName === normalizedName && normCity && eCity && eCity === normCity) {
        return true;
      }
      if (
        eName === normalizedName &&
        itemPhoneDigits.length >= 7 &&
        ePhoneDigits === itemPhoneDigits
      ) {
        return true;
      }
      if (
        itemDomain &&
        e.websiteDomain &&
        e.websiteDomain.toLowerCase() === itemDomain &&
        (!normCity || !eCity || eCity === normCity)
      ) {
        return true;
      }
      return false;
    });
    if (matched) existingBizId = matched.id;
  }

  if (existingBizId) {
    const [existingLead] = await db
      .select({ id: leadRecords.id })
      .from(leadRecords)
      .where(
        and(
          eq(leadRecords.ownerId, ownerId),
          eq(leadRecords.businessId, existingBizId),
        ),
      )
      .limit(1);

    if (existingLead) {
      return {
        alreadySaved: true,
        businessId: existingBizId,
        leadId: existingLead.id,
      };
    }

    const [createdLead] = await db
      .insert(leadRecords)
      .values({
        ownerId,
        businessId: existingBizId,
        status: 'new',
      })
      .returning();

    return {
      alreadySaved: false,
      businessId: existingBizId,
      leadId: createdLead.id,
    };
  }

  const [sourceRow] = await db
    .insert(dataSources)
    .values({
      ownerId,
      providerKey: item.providerKey || 'geoapify',
      sourceName: item.sourceName || 'Geoapify Places API',
      sourceUrl: sanitizeHttpUrl(item.sourceUrl) || 'https://www.geoapify.com/',
      externalId: item.externalProviderId ?? null,
      recordType: 'business',
    })
    .returning();

  const cleanWeb = sanitizeHttpUrl(item.website);
  const quality = computeQualityStatus({
    hasLocation: Boolean(item.fullAddress || item.city || item.provinceState),
    hasEmail: Boolean(item.email),
    hasPhone: Boolean(item.phone),
    hasWebsite: Boolean(cleanWeb),
  });

  const [createdBiz] = await db
    .insert(businesses)
    .values({
      ownerId,
      businessName: item.businessName.trim(),
      normalizedName,
      industry: item.industry?.trim() || null,
      description: item.description?.trim() || null,
      operatingHours: item.operatingHours?.trim() || null,
      businessStatus: 'active',
      dataQualityStatus: quality,
      rating:
        item.rating !== null && item.rating !== undefined
          ? Number(item.rating).toFixed(2)
          : null,
      reviewCount: item.reviewCount ?? null,
      primarySourceId: sourceRow.id,
      externalProviderId: item.externalProviderId ?? null,
    })
    .returning();

  if (
    item.fullAddress ||
    item.city ||
    item.provinceState ||
    item.country ||
    item.postalCode ||
    (item.latitude !== null && item.latitude !== undefined)
  ) {
    await db.insert(businessLocations).values({
      businessId: createdBiz.id,
      fullAddress: item.fullAddress ?? null,
      streetAddress: item.streetAddress ?? null,
      municipality: item.municipality ?? null,
      city: item.city ?? null,
      provinceState: item.provinceState ?? null,
      country: item.country ?? null,
      postalCode: item.postalCode ?? null,
      latitude:
        item.latitude !== null && item.latitude !== undefined
          ? String(item.latitude)
          : null,
      longitude:
        item.longitude !== null && item.longitude !== undefined
          ? String(item.longitude)
          : null,
      isPrimary: true,
      verificationStatus: 'needs_verification',
      sourceId: sourceRow.id,
    });
  }

  if (item.email) {
    const cleanEmail = item.email.trim().toLowerCase();
    await db.insert(businessContacts).values({
      businessId: createdBiz.id,
      contactType: 'email',
      value: cleanEmail,
      normalizedValue: cleanEmail,
      isPrimary: true,
      verificationStatus: 'needs_verification',
      sourceId: sourceRow.id,
    });
  }

  if (item.phone) {
    await db.insert(businessContacts).values({
      businessId: createdBiz.id,
      contactType: 'phone',
      value: item.phone.trim(),
      normalizedValue: item.phone.replace(/\D/g, ''),
      isPrimary: true,
      verificationStatus: 'needs_verification',
      sourceId: sourceRow.id,
    });
  }

  await db.insert(businessWebsites).values({
    businessId: createdBiz.id,
    url: cleanWeb,
    normalizedDomain: extractDomain(cleanWeb),
    status: cleanWeb ? 'has_website' : 'no_website_found',
    isPrimary: true,
    sourceId: sourceRow.id,
  });

  if (item.socials?.length) {
    for (const s of item.socials.slice(0, 3)) {
      const cleanSocial = sanitizeHttpUrl(s.url);
      if (!cleanSocial) continue;
      await db.insert(socialMediaAccounts).values({
        businessId: createdBiz.id,
        platform: s.platform,
        url: cleanSocial,
        handle: s.handle ?? null,
        verificationStatus: 'needs_verification',
        sourceId: sourceRow.id,
      });
    }
  }

  const [createdLead] = await db
    .insert(leadRecords)
    .values({
      ownerId,
      businessId: createdBiz.id,
      status: 'new',
    })
    .returning();

  return {
    alreadySaved: false,
    businessId: createdBiz.id,
    leadId: createdLead.id,
  };
}

export async function runExternalDiscovery(
  ownerId: number,
  input: SearchQueryInput & { providerKeys?: string[] },
) {
  const queryText = buildSearchQueryString(input);
  if (!queryText) {
    return {
      ok: false,
      message: 'Enter a business name, industry, or location before running external discovery.',
      providersUsed: [] as Array<{
        providerKey: string;
        status: string;
        found: number;
        cacheHit: boolean;
        message?: string;
      }>,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      totalDiscovered: 0,
      cacheHitAny: false,
    };
  }

  const allProviders = await getReadyProviders(ownerId);
  const requested = input.providerKeys?.length
    ? input.providerKeys.filter((k) => DISCOVERY_PRIORITY.includes(k))
    : DISCOVERY_PRIORITY;

  const activeProviders = requested
    .map((key) => allProviders.find((p) => p.providerKey === key))
    .filter((p): p is NonNullable<typeof p> => Boolean(p && p.isConfigured && p.isEnabled));

  if (activeProviders.length === 0) {
    const anyConfigured = allProviders.some(
      (p) => DISCOVERY_PRIORITY.includes(p.providerKey) && p.isConfigured,
    );
    return {
      ok: false,
      message: anyConfigured
        ? 'No discovery providers are currently enabled. Enable a configured provider in API Management.'
        : 'No external discovery API keys are configured on the server yet. Configure GEOAPIFY_API_KEY (primary) or optional provider secrets in API Management.',
      providersUsed: [],
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      totalDiscovered: 0,
      cacheHitAny: false,
    };
  }

  let createdCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let totalDiscovered = 0;
  let externalApiCalls = 0;
  let cacheHitAny = false;
  const providersUsed: Array<{
    providerKey: string;
    status: string;
    found: number;
    cacheHit: boolean;
    message?: string;
  }> = [];

  const discoveredIds: number[] = [];

  for (const prov of activeProviders) {
    const cacheKey = makeCacheKey(ownerId, prov.providerKey, {
      mode: 'discover',
      queryText,
      limit: input.limit ?? 20,
      radiusKm: input.radiusKm ?? null,
    });
    const cached = getCached<DiscoveredBusiness[]>(cacheKey);

    let items: DiscoveredBusiness[] = [];
    let isCacheHit = false;

    if (cached) {
      items = cached;
      isCacheHit = true;
      cacheHitAny = true;
      await logUsage({
        ownerId,
        providerKey: prov.providerKey,
        endpoint: 'discover_cached',
        requestSummary: queryText,
        cacheHit: true,
        statusCode: 200,
        latencyMs: 0,
      });
    } else {
      const quota = await checkProviderQuota(ownerId, prov.providerKey);
      if (!quota.allowed) {
        providersUsed.push({
          providerKey: prov.providerKey,
          status: 'quota_exceeded',
          found: 0,
          cacheHit: false,
          message: quota.reason,
        });
        continue;
      }

      try {
        externalApiCalls += 1;
        if (prov.providerKey === 'geoapify') {
          const res = await searchGeoapifyPlaces({ ...input, limit: Math.min(input.limit ?? 20, 20), offset: 0 });
          items = res.items;
          await logUsage({
            ownerId,
            providerKey: prov.providerKey,
            endpoint: res.endpoint,
            requestSummary: queryText,
            cacheHit: false,
            statusCode: res.statusCode,
            latencyMs: res.latencyMs,
            estimatedCost: prov.estimatedCostPerRequest,
          });
        } else if (prov.providerKey === 'google_places') {
          const res = await searchGooglePlaces(input);
          items = res.items;
          await logUsage({
            ownerId,
            providerKey: prov.providerKey,
            endpoint: res.endpoint,
            requestSummary: queryText,
            cacheHit: false,
            statusCode: res.statusCode,
            latencyMs: res.latencyMs,
            estimatedCost: prov.estimatedCostPerRequest,
          });
        } else if (prov.providerKey === 'serpapi') {
          const res = await searchSerpApiMaps(input);
          items = res.items;
          await logUsage({
            ownerId,
            providerKey: prov.providerKey,
            endpoint: res.endpoint,
            requestSummary: queryText,
            cacheHit: false,
            statusCode: res.statusCode,
            latencyMs: res.latencyMs,
            estimatedCost: prov.estimatedCostPerRequest,
          });
        } else if (prov.providerKey === 'brave_search') {
          const res = await searchBraveWeb(queryText, Math.min(input.limit ?? 10, 20));
          items = webResultsToDiscoveredBusinesses(
            prov.providerKey,
            'Brave Search API',
            res.results,
            input,
          );
          await logUsage({
            ownerId,
            providerKey: prov.providerKey,
            endpoint: res.endpoint,
            requestSummary: queryText,
            cacheHit: false,
            statusCode: res.statusCode,
            latencyMs: res.latencyMs,
            estimatedCost: prov.estimatedCostPerRequest,
          });
        } else if (prov.providerKey === 'bing_search') {
          const res = await searchBingWeb(queryText, Math.min(input.limit ?? 10, 20));
          items = webResultsToDiscoveredBusinesses(
            prov.providerKey,
            'Bing Search API',
            res.results,
            input,
          );
          await logUsage({
            ownerId,
            providerKey: prov.providerKey,
            endpoint: res.endpoint,
            requestSummary: queryText,
            cacheHit: false,
            statusCode: res.statusCode,
            latencyMs: res.latencyMs,
            estimatedCost: prov.estimatedCostPerRequest,
          });
        } else if (prov.providerKey === 'tavily') {
          const res = await searchTavilyWeb(queryText, Math.min(input.limit ?? 10, 20));
          items = webResultsToDiscoveredBusinesses(
            prov.providerKey,
            'Tavily API',
            res.results,
            input,
          );
          await logUsage({
            ownerId,
            providerKey: prov.providerKey,
            endpoint: res.endpoint,
            requestSummary: queryText,
            cacheHit: false,
            statusCode: res.statusCode,
            latencyMs: res.latencyMs,
            estimatedCost: prov.estimatedCostPerRequest,
          });
        }

        setCached(cacheKey, items, prov.cacheTtlHours);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'External search failed.';
        await logUsage({
          ownerId,
          providerKey: prov.providerKey,
          endpoint: 'discover_error',
          requestSummary: queryText,
          cacheHit: false,
          errorMessage: msg,
        });
        providersUsed.push({
          providerKey: prov.providerKey,
          status: 'error',
          found: 0,
          cacheHit: false,
          message: msg,
        });
        continue;
      }
    }

    totalDiscovered += items.length;
    for (const item of items) {
      const outcome = await upsertDiscoveredBusiness(ownerId, item);
      if (outcome === 'created') createdCount += 1;
      else if (outcome === 'updated') updatedCount += 1;
      else skippedCount += 1;
    }

    providersUsed.push({
      providerKey: prov.providerKey,
      status: 'ok',
      found: items.length,
      cacheHit: isCacheHit,
    });
  }

  // Record history entry in PostgreSQL
  const [historyRow] = await db
    .insert(searchHistory)
    .values({
      ownerId,
      queryMode: 'external_discovery',
      searchQuery: input.query?.trim() || input.businessName?.trim() || queryText,
      industry: input.industry?.trim() || null,
      country: input.country?.trim() || null,
      provinceState: input.provinceState?.trim() || null,
      city: input.city?.trim() || null,
      municipality: input.municipality?.trim() || null,
      postalCode: input.postalCode?.trim() || null,
      radiusKm: input.radiusKm ?? null,
      filtersJson: { providers: providersUsed.map((p) => p.providerKey) },
      resultCount: totalDiscovered,
      dbHits: updatedCount + skippedCount,
      externalApiCalls,
      cacheHit: cacheHitAny && externalApiCalls === 0,
    })
    .returning();

  if (historyRow && discoveredIds.length > 0) {
    await db.insert(searchResults).values(
      discoveredIds.map((bizId, idx) => ({
        searchHistoryId: historyRow.id,
        businessId: bizId,
        rankPosition: idx + 1,
        matchedSource: 'external',
      })),
    );
  }

  return {
    ok: providersUsed.some((p) => p.status === 'ok'),
    message:
      createdCount > 0 || updatedCount > 0
        ? `Discovered ${totalDiscovered} record(s): ${createdCount} added, ${updatedCount} enriched, ${skippedCount} unchanged.`
        : providersUsed.every((p) => p.status === 'error' || p.status === 'quota_exceeded')
          ? providersUsed[0]?.message || 'External discovery failed.'
          : 'No new business records were returned for this query.',
    providersUsed,
    createdCount,
    updatedCount,
    skippedCount,
    totalDiscovered,
    cacheHitAny,
  };
}

export async function getEnrichmentCandidates(
  ownerId: number,
  missingField: 'any' | EnrichableField = 'any',
) {
  const rows = await loadAllUserBusinessRows(ownerId);
  return rows
    .map((b) => {
      const missingFields: EnrichableField[] = [];
      if (!b.email) missingFields.push('email');
      if (!b.phone) missingFields.push('phone');
      if (!b.website) missingFields.push('website');
      if (!b.socialUrl) missingFields.push('social');
      if (!b.description) missingFields.push('description');
      if (!b.fullAddress) missingFields.push('address');
      if (!b.rating) missingFields.push('rating');
      return {
        id: b.id,
        businessName: b.businessName,
        industry: b.industry,
        city: b.city,
        provinceState: b.provinceState,
        country: b.country,
        email: b.email,
        phone: b.phone,
        website: b.website,
        websiteDomain: b.websiteDomain ?? null,
        socialUrl: b.socialUrl,
        description: b.description,
        dataQualityStatus: b.dataQualityStatus,
        missingFields,
      };
    })
    .filter((c) => {
      if (missingField === 'any') return c.missingFields.length > 0;
      return c.missingFields.includes(missingField);
    })
    .slice(0, 150);
}

const WEB_ENRICH_PRIORITY = ['brave_search', 'bing_search', 'tavily', 'serpapi'];
const LOCATION_ENRICH_PRIORITY = ['geoapify', 'google_places', 'serpapi'];

export async function enrichBusinessRecords(
  ownerId: number,
  params: {
    businessIds: number[];
    requestedFields: EnrichableField[];
  },
) {
  const allProviders = await getReadyProviders(ownerId);
  const readyMap = new Map(
    allProviders
      .filter((p) => p.isConfigured && p.isEnabled)
      .map((p) => [p.providerKey, p]),
  );

  const ownedBiz = await db
    .select({ id: businesses.id })
    .from(businesses)
    .where(
      and(
        eq(businesses.ownerId, ownerId),
        inArray(businesses.id, params.businessIds),
      ),
    );
  const ownedSet = new Set(ownedBiz.map((b) => b.id));
  const allRows = await loadAllUserBusinessRows(ownerId);
  const targets = allRows.filter((r) => ownedSet.has(r.id));

  const results: Array<{
    businessId: number;
    businessName: string;
    status: 'completed' | 'partial' | 'failed' | 'skipped';
    enrichedFields: string[];
    providerKey: string;
    message: string;
  }> = [];

  for (const biz of targets) {
    // Database-first: only attempt to enrich fields currently missing
    const actuallyMissing: EnrichableField[] = params.requestedFields.filter(
      (field) => {
        switch (field) {
          case 'email':
            return !biz.email;
          case 'phone':
            return !biz.phone;
          case 'website':
            return !biz.website;
          case 'social':
            return !biz.socialUrl;
          case 'description':
            return !biz.description;
          case 'address':
            return !biz.fullAddress;
          case 'rating':
            return !biz.rating;
          default:
            return false;
        }
      },
    );

    if (actuallyMissing.length === 0) {
      await db.insert(enrichmentHistory).values({
        ownerId,
        businessId: biz.id,
        requestedFields: params.requestedFields,
        enrichedFields: [],
        providerKey: 'database',
        status: 'skipped',
        errorMessage: 'All requested fields are already populated.',
      });
      results.push({
        businessId: biz.id,
        businessName: biz.businessName,
        status: 'skipped',
        enrichedFields: [],
        providerKey: 'database',
        message: 'Skipped — requested fields are already filled.',
      });
      continue;
    }

    const enrichedFields: string[] = [];
    const usedProviders: string[] = [];
    const errors: string[] = [];
    const queryBase = [biz.businessName, biz.city, biz.provinceState, biz.country]
      .filter(Boolean)
      .join(' ')
      .trim();

    let knownDomain = biz.websiteDomain ?? extractDomain(biz.website);

    // Step 1: Location / Phone / Address / Rating via Google Places or SerpAPI Maps
    const needsLocationData = actuallyMissing.some((f) =>
      ['phone', 'address', 'rating', 'website'].includes(f),
    );
    const locationProv = LOCATION_ENRICH_PRIORITY.map((k) => readyMap.get(k)).find(
      Boolean,
    );

    if (needsLocationData && locationProv) {
      const cacheKey = makeCacheKey(ownerId, locationProv.providerKey, {
        mode: 'enrich_loc',
        queryBase,
      });
      const cached = getCached<DiscoveredBusiness[]>(cacheKey);
      let candidates: DiscoveredBusiness[] | null = cached;

      if (!candidates) {
        const quota = await checkProviderQuota(ownerId, locationProv.providerKey);
        if (!quota.allowed) {
          errors.push(quota.reason || 'Quota exceeded.');
        } else {
          try {
            const res =
              locationProv.providerKey === 'geoapify'
                ? await searchGeoapifyPlaces({
                    businessName: biz.businessName,
                    city: biz.city ?? undefined,
                    provinceState: biz.provinceState ?? undefined,
                    country: biz.country ?? undefined,
                    query: queryBase,
                    limit: 1,
                    offset: 0,
                  })
                : locationProv.providerKey === 'google_places'
                  ? await searchGooglePlaces({ query: queryBase, limit: 1 })
                  : await searchSerpApiMaps({ query: queryBase, limit: 1 });
            candidates = res.items;
            setCached(cacheKey, candidates, locationProv.cacheTtlHours);
            await logUsage({
              ownerId,
              providerKey: locationProv.providerKey,
              endpoint: res.endpoint,
              requestSummary: `Enrich ${biz.businessName}`,
              cacheHit: false,
              statusCode: res.statusCode,
              latencyMs: res.latencyMs,
              estimatedCost: locationProv.estimatedCostPerRequest,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Location enrichment failed.';
            errors.push(msg);
            await logUsage({
              ownerId,
              providerKey: locationProv.providerKey,
              endpoint: 'enrich_error',
              requestSummary: `Enrich ${biz.businessName}`,
              cacheHit: false,
              errorMessage: msg,
            });
          }
        }
      } else {
        await logUsage({
          ownerId,
          providerKey: locationProv.providerKey,
          endpoint: 'enrich_cached',
          requestSummary: `Enrich ${biz.businessName}`,
          cacheHit: true,
          statusCode: 200,
          latencyMs: 0,
        });
      }

      const best = candidates?.[0];
      if (best) {
        usedProviders.push(locationProv.providerKey);
        const [sourceRow] = await db
          .insert(dataSources)
          .values({
            ownerId,
            providerKey: locationProv.providerKey,
            sourceName: best.sourceName,
            sourceUrl: sanitizeHttpUrl(best.sourceUrl),
            externalId: best.externalProviderId ?? null,
            recordType: 'enrichment',
          })
          .returning();

        if (actuallyMissing.includes('phone') && best.phone && !biz.phone) {
          await db.insert(businessContacts).values({
            businessId: biz.id,
            contactType: 'phone',
            value: best.phone,
            normalizedValue: best.phone.replace(/\D/g, ''),
            isPrimary: true,
            verificationStatus: 'needs_verification',
            sourceId: sourceRow.id,
          });
          enrichedFields.push('phone');
        }
        if (actuallyMissing.includes('address') && best.fullAddress && !biz.fullAddress) {
          await db.insert(businessLocations).values({
            businessId: biz.id,
            fullAddress: best.fullAddress,
            streetAddress: best.streetAddress ?? null,
            city: best.city ?? biz.city ?? null,
            provinceState: best.provinceState ?? biz.provinceState ?? null,
            country: best.country ?? biz.country ?? null,
            postalCode: best.postalCode ?? null,
            latitude:
              best.latitude !== null && best.latitude !== undefined
                ? String(best.latitude)
                : null,
            longitude:
              best.longitude !== null && best.longitude !== undefined
                ? String(best.longitude)
                : null,
            isPrimary: true,
            verificationStatus: 'needs_verification',
            sourceId: sourceRow.id,
          });
          enrichedFields.push('address');
        }
        if (actuallyMissing.includes('website') && best.website && !biz.website) {
          const cleanWeb = sanitizeHttpUrl(best.website);
          if (cleanWeb) {
            await db.insert(businessWebsites).values({
              businessId: biz.id,
              url: cleanWeb,
              normalizedDomain: extractDomain(cleanWeb),
              status: 'has_website',
              isPrimary: true,
              sourceId: sourceRow.id,
            });
            knownDomain = extractDomain(cleanWeb);
            enrichedFields.push('website');
          }
        }
        if (
          actuallyMissing.includes('rating') &&
          best.rating !== null &&
          best.rating !== undefined &&
          !biz.rating
        ) {
          await db
            .update(businesses)
            .set({
              rating: best.rating.toFixed(2),
              reviewCount: best.reviewCount ?? null,
              updatedAt: new Date(),
            })
            .where(and(eq(businesses.id, biz.id), eq(businesses.ownerId, ownerId)));
          enrichedFields.push('rating');
        }
      }
    }

    // Step 2: Web search enrichment for website, social, description, or fallback email/phone
    const stillMissing = actuallyMissing.filter((f) => !enrichedFields.includes(f));
    const needsWebData = stillMissing.some((f) =>
      ['website', 'social', 'description', 'email', 'phone'].includes(f),
    );
    const webProv = WEB_ENRICH_PRIORITY.map((k) => readyMap.get(k)).find(Boolean);

    if (needsWebData && webProv) {
      const searchQ = `${queryBase} official website facebook contact`;
      const cacheKey = makeCacheKey(ownerId, webProv.providerKey, {
        mode: 'enrich_web',
        searchQ,
      });
      let findings = getCached<EnrichmentFieldFindings>(cacheKey);

      if (!findings) {
        const quota = await checkProviderQuota(ownerId, webProv.providerKey);
        if (!quota.allowed) {
          errors.push(quota.reason || 'Quota exceeded.');
        } else {
          try {
            let webRes;
            if (webProv.providerKey === 'brave_search') {
              webRes = await searchBraveWeb(searchQ, 8);
            } else if (webProv.providerKey === 'bing_search') {
              webRes = await searchBingWeb(searchQ, 8);
            } else if (webProv.providerKey === 'tavily') {
              webRes = await searchTavilyWeb(searchQ, 8);
            } else {
              webRes = await searchSerpApiWeb(searchQ, 8);
            }
            findings = extractEnrichmentFromWebResults(
              webProv.displayName,
              webRes.results,
              {
                businessName: biz.businessName,
                city: biz.city,
                provinceState: biz.provinceState,
                country: biz.country,
                website: biz.website,
                websiteDomain: knownDomain,
                missingFields: stillMissing,
              },
              webRes,
            );
            setCached(cacheKey, findings, webProv.cacheTtlHours);
            await logUsage({
              ownerId,
              providerKey: webProv.providerKey,
              endpoint: webRes.endpoint,
              requestSummary: `Enrich ${biz.businessName}`,
              cacheHit: false,
              statusCode: webRes.statusCode,
              latencyMs: webRes.latencyMs,
              estimatedCost: webProv.estimatedCostPerRequest,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Web enrichment failed.';
            errors.push(msg);
            await logUsage({
              ownerId,
              providerKey: webProv.providerKey,
              endpoint: 'enrich_error',
              requestSummary: `Enrich ${biz.businessName}`,
              cacheHit: false,
              errorMessage: msg,
            });
          }
        }
      } else {
        await logUsage({
          ownerId,
          providerKey: webProv.providerKey,
          endpoint: 'enrich_cached',
          requestSummary: `Enrich ${biz.businessName}`,
          cacheHit: true,
          statusCode: 200,
          latencyMs: 0,
        });
      }

      if (findings) {
        usedProviders.push(webProv.providerKey);
        const [sourceRow] = await db
          .insert(dataSources)
          .values({
            ownerId,
            providerKey: webProv.providerKey,
            sourceName: findings.sourceName,
            sourceUrl: sanitizeHttpUrl(findings.sourceUrl),
            recordType: 'enrichment',
          })
          .returning();

        if (stillMissing.includes('website') && findings.website) {
          await db.insert(businessWebsites).values({
            businessId: biz.id,
            url: findings.website,
            normalizedDomain: extractDomain(findings.website),
            status: 'has_website',
            isPrimary: true,
            sourceId: sourceRow.id,
          });
          knownDomain = extractDomain(findings.website);
          enrichedFields.push('website');
        }
        if (stillMissing.includes('social') && findings.social) {
          await db.insert(socialMediaAccounts).values({
            businessId: biz.id,
            platform: findings.social.platform,
            url: findings.social.url,
            handle: findings.social.handle ?? null,
            verificationStatus: 'needs_verification',
            sourceId: sourceRow.id,
          });
          enrichedFields.push('social');
        }
        if (stillMissing.includes('email') && findings.email) {
          await db.insert(businessContacts).values({
            businessId: biz.id,
            contactType: 'email',
            value: findings.email,
            normalizedValue: findings.email.toLowerCase(),
            isPrimary: true,
            verificationStatus: 'needs_verification',
            sourceId: sourceRow.id,
          });
          enrichedFields.push('email');
        }
        if (stillMissing.includes('phone') && findings.phone) {
          await db.insert(businessContacts).values({
            businessId: biz.id,
            contactType: 'phone',
            value: findings.phone,
            normalizedValue: findings.phone.replace(/\D/g, ''),
            isPrimary: true,
            verificationStatus: 'needs_verification',
            sourceId: sourceRow.id,
          });
          enrichedFields.push('phone');
        }
        if (stillMissing.includes('description') && findings.description) {
          await db
            .update(businesses)
            .set({ description: findings.description, updatedAt: new Date() })
            .where(and(eq(businesses.id, biz.id), eq(businesses.ownerId, ownerId)));
          enrichedFields.push('description');
        }
      }
    }

    // Step 3: Domain email lookup via Hunter.io if email is still missing and we have a domain
    const hunterProv = readyMap.get('hunter');
    if (
      actuallyMissing.includes('email') &&
      !enrichedFields.includes('email') &&
      knownDomain &&
      hunterProv
    ) {
      const cacheKey = makeCacheKey(ownerId, 'hunter', { domain: knownDomain });
      let hunterRes = getCached<{ email: string | null; verified: boolean }>(cacheKey);

      if (!hunterRes) {
        const quota = await checkProviderQuota(ownerId, 'hunter');
        if (!quota.allowed) {
          errors.push(quota.reason || 'Hunter quota exceeded.');
        } else {
          try {
            const lookup = await lookupHunterDomainEmail(knownDomain);
            hunterRes = { email: lookup.email, verified: lookup.verified };
            setCached(cacheKey, hunterRes, hunterProv.cacheTtlHours);
            await logUsage({
              ownerId,
              providerKey: 'hunter',
              endpoint: lookup.endpoint,
              requestSummary: knownDomain,
              cacheHit: false,
              statusCode: lookup.statusCode,
              latencyMs: lookup.latencyMs,
              estimatedCost: hunterProv.estimatedCostPerRequest,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Hunter lookup failed.';
            errors.push(msg);
            await logUsage({
              ownerId,
              providerKey: 'hunter',
              endpoint: 'v2/domain-search',
              requestSummary: knownDomain,
              cacheHit: false,
              errorMessage: msg,
            });
          }
        }
      } else {
        await logUsage({
          ownerId,
          providerKey: 'hunter',
          endpoint: 'hunter_cached',
          requestSummary: knownDomain,
          cacheHit: true,
          statusCode: 200,
          latencyMs: 0,
        });
      }

      if (hunterRes?.email) {
        usedProviders.push('hunter');
        const [sourceRow] = await db
          .insert(dataSources)
          .values({
            ownerId,
            providerKey: 'hunter',
            sourceName: 'Hunter.io',
            sourceUrl: `https://hunter.io/search/${encodeURIComponent(knownDomain)}`,
            recordType: 'enrichment',
          })
          .returning();

        await db.insert(businessContacts).values({
          businessId: biz.id,
          contactType: 'email',
          value: hunterRes.email,
          normalizedValue: hunterRes.email.toLowerCase(),
          isPrimary: true,
          verificationStatus: hunterRes.verified ? 'verified' : 'needs_verification',
          sourceId: sourceRow.id,
        });
        enrichedFields.push('email');
      }
    }

    // Recompute dataQualityStatus when enriched
    if (enrichedFields.length > 0) {
      const nextQuality = computeQualityStatus({
        hasLocation: Boolean(biz.fullAddress || biz.city || enrichedFields.includes('address')),
        hasEmail: Boolean(biz.email || enrichedFields.includes('email')),
        hasPhone: Boolean(biz.phone || enrichedFields.includes('phone')),
        hasWebsite: Boolean(biz.website || enrichedFields.includes('website')),
      });
      await db
        .update(businesses)
        .set({ dataQualityStatus: nextQuality, updatedAt: new Date() })
        .where(and(eq(businesses.id, biz.id), eq(businesses.ownerId, ownerId)));
    }

    const noProvidersReady = usedProviders.length === 0 && errors.length === 0;
    const status: 'completed' | 'partial' | 'failed' | 'skipped' = noProvidersReady
      ? 'skipped'
      : enrichedFields.length === actuallyMissing.length
        ? 'completed'
        : enrichedFields.length > 0
          ? 'partial'
          : errors.length > 0
            ? 'failed'
            : 'partial';

    const providerLabel = usedProviders.length > 0 ? usedProviders.join(', ') : 'none_configured';
    const message = noProvidersReady
      ? 'No configured & enabled provider can enrich the requested missing fields yet.'
      : enrichedFields.length > 0
        ? `Updated: ${enrichedFields.join(', ')}`
        : errors[0] || 'No new public values found for missing fields.';

    await db.insert(enrichmentHistory).values({
      ownerId,
      businessId: biz.id,
      requestedFields: actuallyMissing,
      enrichedFields,
      providerKey: providerLabel,
      status,
      errorMessage: status === 'completed' ? null : message,
    });

    results.push({
      businessId: biz.id,
      businessName: biz.businessName,
      status,
      enrichedFields,
      providerKey: providerLabel,
      message,
    });
  }

  return {
    totalProcessed: results.length,
    enrichedCount: results.filter((r) => r.enrichedFields.length > 0).length,
    skippedCount: results.filter((r) => r.status === 'skipped').length,
    failedCount: results.filter((r) => r.status === 'failed').length,
    results,
  };
}
