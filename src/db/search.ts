import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import {
  businessContacts,
  businesses,
  businessLocations,
  businessWebsites,
  dataSources,
  leadRecords,
  searchHistory,
  searchResults,
  socialMediaAccounts,
} from './schema.ts';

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

export interface AdvancedSearchParams {
  queryMode: SearchMode;
  logic: 'AND' | 'OR';
  q?: string;
  businessName?: string;
  industry?: string;
  businessStatus?: string;
  country?: string;
  provinceState?: string;
  city?: string;
  municipality?: string;
  barangayDistrict?: string;
  streetAddress?: string;
  postalCode?: string;
  radiusKm?: number | null;
  centerLat?: number | null;
  centerLng?: number | null;
  contactQuery?: string;
  hasEmail: BooleanFilter;
  hasProfessionalEmail: BooleanFilter;
  hasPhone: BooleanFilter;
  hasWebsite: BooleanFilter;
  hasSocial: BooleanFilter;
  websiteCondition: string;
  cmsTech?: string;
  leadStatus: string;
  dataQuality: string;
  sortBy: SortField;
  sortDir: 'asc' | 'desc';
  page: number;
  pageSize: number;
  recordHistory?: boolean;
}

const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'yahoo.com.ph',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'protonmail.com',
  'proton.me',
  'ymail.com',
  'gmx.com',
  'mail.com',
]);

function isProfessionalEmail(email: string): boolean {
  const parts = email.toLowerCase().trim().split('@');
  if (parts.length !== 2) return false;
  const domain = parts[1];
  if (!domain || !domain.includes('.')) return false;
  return !PERSONAL_EMAIL_DOMAINS.has(domain);
}

function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function digitsOnly(val: string): string {
  return val.replace(/\D/g, '');
}

function containsIgnoreCase(
  target: string | null | undefined,
  needle: string | undefined,
): boolean {
  if (!needle?.trim()) return false;
  if (!target) return false;
  return target.toLowerCase().includes(needle.trim().toLowerCase());
}

export interface DuplicateMatchInfo {
  businessId: number;
  businessName: string;
  branchName: string | null;
  city: string | null;
  reasons: string[];
  sameLocation: boolean;
}

export interface EnrichedBusinessRow {
  id: number;
  leadId: number | null;
  parentCompanyId: number | null;
  parentCompanyName: string | null;
  branchCount: number;
  businessName: string;
  branchName: string | null;
  industry: string | null;
  businessStatus: string;
  description: string | null;
  productsServices: string | null;
  operatingHours: string | null;
  dataQualityStatus: 'incomplete' | 'needs_verification' | 'complete' | 'verified';
  rating: string | null;
  reviewCount: number | null;
  externalProviderId: string | null;
  fullAddress: string | null;
  streetAddress: string | null;
  barangayDistrict: string | null;
  municipality: string | null;
  city: string | null;
  provinceState: string | null;
  country: string | null;
  postalCode: string | null;
  latitude: string | null;
  longitude: string | null;
  locationVerificationStatus: string;
  distanceKm: number | null;
  email: string | null;
  emailVerificationStatus: string;
  additionalEmails: string[];
  phone: string | null;
  phoneVerificationStatus: string;
  additionalPhones: string[];
  website: string | null;
  websiteDomain: string | null;
  websiteStatus:
    | 'has_website'
    | 'no_website_found'
    | 'needs_verification'
    | 'unavailable'
    | 'not_checked';
  cmsOrTech: string | null;
  httpStatus: number | null;
  socialUrl: string | null;
  socials: Array<{
    platform: string;
    url: string;
    handle: string | null;
    verificationStatus: string;
  }>;
  sourceName: string;
  sourceUrl: string | null;
  retrievedAt: string;
  verificationSummary:
    | 'verified'
    | 'needs_verification'
    | 'not_checked'
    | 'not_found';
  leadStatus:
    | 'new'
    | 'unreviewed'
    | 'qualified'
    | 'contacted'
    | 'follow_up'
    | 'converted'
    | 'not_interested'
    | null;
  opportunityLevel: 'not_checked' | 'low' | 'medium' | 'high';
  duplicates: DuplicateMatchInfo[];
  createdAt: string;
}

function wrapDbError(label: string, error: unknown): never {
  console.error(`Search DB error (${label}):`, error);
  throw new Error('Search request failed. Please try again.', { cause: error });
}

export async function loadAllUserBusinessRows(
  userId: number,
): Promise<EnrichedBusinessRow[]> {
  const bizRows = await db
    .select()
    .from(businesses)
    .where(eq(businesses.ownerId, userId))
    .orderBy(desc(businesses.createdAt));

  if (bizRows.length === 0) return [];

  const bizIds = bizRows.map((b) => b.id);
  const nameById = new Map(bizRows.map((b) => [b.id, b.businessName]));

  const [locations, contacts, websites, socials, leads, sources] =
    await Promise.all([
      db
        .select()
        .from(businessLocations)
        .where(inArray(businessLocations.businessId, bizIds)),
      db
        .select()
        .from(businessContacts)
        .where(inArray(businessContacts.businessId, bizIds)),
      db
        .select()
        .from(businessWebsites)
        .where(inArray(businessWebsites.businessId, bizIds)),
      db
        .select()
        .from(socialMediaAccounts)
        .where(inArray(socialMediaAccounts.businessId, bizIds)),
      db
        .select()
        .from(leadRecords)
        .where(
          and(
            eq(leadRecords.ownerId, userId),
            inArray(leadRecords.businessId, bizIds),
          ),
        ),
      db.select().from(dataSources).where(eq(dataSources.ownerId, userId)),
    ]);

  const locByBiz = new Map(locations.map((l) => [l.businessId, l]));
  const webByBiz = new Map(websites.map((w) => [w.businessId, w]));
  const leadByBiz = new Map(leads.map((l) => [l.businessId, l]));
  const sourceById = new Map(sources.map((s) => [s.id, s]));

  const contactsByBiz = new Map<number, typeof contacts>();
  for (const c of contacts) {
    const arr = contactsByBiz.get(c.businessId) ?? [];
    arr.push(c);
    contactsByBiz.set(c.businessId, arr);
  }

  const socialsByBiz = new Map<number, typeof socials>();
  for (const s of socials) {
    const arr = socialsByBiz.get(s.businessId) ?? [];
    arr.push(s);
    socialsByBiz.set(s.businessId, arr);
  }

  const branchCountByParent = new Map<number, number>();
  for (const b of bizRows) {
    if (b.parentCompanyId) {
      branchCountByParent.set(
        b.parentCompanyId,
        (branchCountByParent.get(b.parentCompanyId) ?? 0) + 1,
      );
    }
  }

  const enriched: EnrichedBusinessRow[] = bizRows.map((b) => {
    const loc = locByBiz.get(b.id);
    const web = webByBiz.get(b.id);
    const lead = leadByBiz.get(b.id);
    const src = b.primarySourceId ? sourceById.get(b.primarySourceId) : null;
    const bizContacts = contactsByBiz.get(b.id) ?? [];
    const bizSocials = socialsByBiz.get(b.id) ?? [];

    const emailContacts = bizContacts.filter((c) => c.contactType === 'email');
    const phoneContacts = bizContacts.filter(
      (c) => c.contactType === 'phone' || c.contactType === 'mobile',
    );

    const primaryEmail =
      emailContacts.find((c) => c.isPrimary) ?? emailContacts[0] ?? null;
    const primaryPhone =
      phoneContacts.find((c) => c.isPrimary) ?? phoneContacts[0] ?? null;

    const preferredSocial =
      bizSocials.find((s) => s.platform === 'facebook') ?? bizSocials[0] ?? null;

    // Derive honest verification summary
    const statuses = [
      loc?.verificationStatus,
      primaryEmail?.verificationStatus,
      primaryPhone?.verificationStatus,
    ].filter(Boolean) as string[];

    let verificationSummary: EnrichedBusinessRow['verificationSummary'] =
      'not_checked';
    if (b.dataQualityStatus === 'verified' || statuses.includes('verified')) {
      verificationSummary = 'verified';
    } else if (
      statuses.includes('needs_verification') ||
      web?.status === 'needs_verification'
    ) {
      verificationSummary = 'needs_verification';
    } else if (statuses.length === 0 && !web?.url) {
      verificationSummary = 'not_found';
    }

    return {
      id: b.id,
      leadId: lead?.id ?? null,
      parentCompanyId: b.parentCompanyId ?? null,
      parentCompanyName: b.parentCompanyId
        ? nameById.get(b.parentCompanyId) ?? null
        : null,
      branchCount: branchCountByParent.get(b.id) ?? 0,
      businessName: b.businessName,
      branchName: b.branchName,
      industry: b.industry,
      businessStatus: b.businessStatus,
      description: b.description,
      productsServices: b.productsServices,
      operatingHours: b.operatingHours,
      dataQualityStatus: b.dataQualityStatus,
      rating: b.rating,
      reviewCount: b.reviewCount,
      externalProviderId: b.externalProviderId,
      fullAddress: loc?.fullAddress ?? null,
      streetAddress: loc?.streetAddress ?? null,
      barangayDistrict: loc?.barangayDistrict ?? null,
      municipality: loc?.municipality ?? null,
      city: loc?.city ?? null,
      provinceState: loc?.provinceState ?? null,
      country: loc?.country ?? null,
      postalCode: loc?.postalCode ?? null,
      latitude: loc?.latitude ?? null,
      longitude: loc?.longitude ?? null,
      locationVerificationStatus: loc?.verificationStatus ?? 'not_checked',
      distanceKm: null,
      email: primaryEmail?.value ?? null,
      emailVerificationStatus: primaryEmail
        ? primaryEmail.verificationStatus
        : 'not_found',
      additionalEmails: emailContacts
        .filter((e) => e.id !== primaryEmail?.id)
        .map((e) => e.value),
      phone: primaryPhone?.value ?? null,
      phoneVerificationStatus: primaryPhone
        ? primaryPhone.verificationStatus
        : 'not_found',
      additionalPhones: phoneContacts
        .filter((p) => p.id !== primaryPhone?.id)
        .map((p) => p.value),
      website: web?.url ?? null,
      websiteDomain: web?.normalizedDomain ?? null,
      websiteStatus: web?.status ?? 'not_checked',
      cmsOrTech: web?.cmsOrTech ?? null,
      httpStatus: web?.httpStatus ?? null,
      socialUrl: preferredSocial?.url ?? null,
      socials: bizSocials.map((s) => ({
        platform: s.platform,
        url: s.url,
        handle: s.handle,
        verificationStatus: s.verificationStatus,
      })),
      sourceName: src?.sourceName ?? 'Manual Entry',
      sourceUrl: src?.sourceUrl ?? null,
      retrievedAt: (src?.retrievedAt ?? b.createdAt).toISOString(),
      verificationSummary,
      leadStatus: lead?.status ?? null,
      opportunityLevel: lead?.opportunityLevel ?? 'not_checked',
      duplicates: [],
      createdAt: b.createdAt.toISOString(),
    };
  });

  // Duplicate detection pass (preserves distinct physical branches!)
  for (let i = 0; i < enriched.length; i++) {
    const a = enriched[i];
    const aName = a.businessName.trim().toLowerCase();
    const aAddr = (a.fullAddress || a.streetAddress || '').trim().toLowerCase();
    const aPhone = a.phone ? digitsOnly(a.phone) : '';
    const aCity = (a.city || '').trim().toLowerCase();

    for (let j = 0; j < enriched.length; j++) {
      if (i === j) continue;
      const b = enriched[j];
      const reasons: string[] = [];

      const bName = b.businessName.trim().toLowerCase();
      const bAddr = (b.fullAddress || b.streetAddress || '').trim().toLowerCase();
      const bPhone = b.phone ? digitsOnly(b.phone) : '';
      const bCity = (b.city || '').trim().toLowerCase();

      if (aName && aName === bName) reasons.push('Business name');
      if (aAddr && bAddr && aAddr === bAddr) reasons.push('Address');
      if (aPhone.length >= 7 && aPhone === bPhone) reasons.push('Phone');
      if (a.websiteDomain && b.websiteDomain && a.websiteDomain === b.websiteDomain) {
        reasons.push('Website domain');
      }
      if (
        a.externalProviderId &&
        b.externalProviderId &&
        a.externalProviderId === b.externalProviderId
      ) {
        reasons.push('Provider ID');
      }

      if (reasons.length > 0) {
        const sameLocation =
          Boolean(aAddr && bAddr && aAddr === bAddr) ||
          (reasons.includes('Provider ID') && aCity === bCity);
        a.duplicates.push({
          businessId: b.id,
          businessName: b.businessName,
          branchName: b.branchName,
          city: b.city,
          reasons,
          sameLocation,
        });
      }
    }
  }

  return enriched;
}

export async function searchBusinessesAdvanced(
  userId: number,
  params: AdvancedSearchParams,
) {
  try {
    const allRows = await loadAllUserBusinessRows(userId);
    const hasRadiusFilter =
      typeof params.radiusKm === 'number' &&
      params.radiusKm > 0 &&
      typeof params.centerLat === 'number' &&
      typeof params.centerLng === 'number';

    const filtered = allRows
      .map((row) => {
        if (
          hasRadiusFilter &&
          row.latitude !== null &&
          row.longitude !== null
        ) {
          const d = haversineKm(
            params.centerLat!,
            params.centerLng!,
            Number(row.latitude),
            Number(row.longitude),
          );
          return { ...row, distanceKm: Math.round(d * 10) / 10 };
        }
        return row;
      })
      .filter((row) => {
        const checks: boolean[] = [];

        // General / mode search box
        if (params.q?.trim()) {
          const needle = params.q.trim();
          if (params.queryMode === 'name') {
            checks.push(
              containsIgnoreCase(row.businessName, needle) ||
                containsIgnoreCase(row.branchName, needle),
            );
          } else if (params.queryMode === 'industry') {
            checks.push(containsIgnoreCase(row.industry, needle));
          } else if (params.queryMode === 'location') {
            checks.push(
              containsIgnoreCase(row.fullAddress, needle) ||
                containsIgnoreCase(row.streetAddress, needle) ||
                containsIgnoreCase(row.barangayDistrict, needle) ||
                containsIgnoreCase(row.municipality, needle) ||
                containsIgnoreCase(row.city, needle) ||
                containsIgnoreCase(row.provinceState, needle) ||
                containsIgnoreCase(row.country, needle) ||
                containsIgnoreCase(row.postalCode, needle),
            );
          } else if (params.queryMode === 'contact') {
            const needleDigits = digitsOnly(needle);
            checks.push(
              containsIgnoreCase(row.email, needle) ||
                row.additionalEmails.some((e) => containsIgnoreCase(e, needle)) ||
                containsIgnoreCase(row.phone, needle) ||
                (needleDigits.length >= 4 &&
                  Boolean(row.phone && digitsOnly(row.phone).includes(needleDigits))) ||
                containsIgnoreCase(row.website, needle) ||
                containsIgnoreCase(row.websiteDomain, needle) ||
                row.socials.some((s) => containsIgnoreCase(s.url, needle)) ||
                containsIgnoreCase(row.fullAddress, needle),
            );
          } else {
            checks.push(
              containsIgnoreCase(row.businessName, needle) ||
                containsIgnoreCase(row.branchName, needle) ||
                containsIgnoreCase(row.industry, needle) ||
                containsIgnoreCase(row.description, needle) ||
                containsIgnoreCase(row.fullAddress, needle) ||
                containsIgnoreCase(row.city, needle) ||
                containsIgnoreCase(row.provinceState, needle) ||
                containsIgnoreCase(row.country, needle) ||
                containsIgnoreCase(row.email, needle) ||
                containsIgnoreCase(row.phone, needle) ||
                containsIgnoreCase(row.website, needle) ||
                containsIgnoreCase(row.socialUrl, needle),
            );
          }
        }

        if (params.businessName?.trim()) {
          checks.push(
            containsIgnoreCase(row.businessName, params.businessName) ||
              containsIgnoreCase(row.branchName, params.businessName),
          );
        }

        if (params.industry?.trim()) {
          checks.push(containsIgnoreCase(row.industry, params.industry));
        }

        if (params.businessStatus && params.businessStatus !== 'all') {
          checks.push(
            row.businessStatus.toLowerCase() ===
              params.businessStatus.toLowerCase(),
          );
        }

        if (params.country?.trim()) {
          checks.push(containsIgnoreCase(row.country, params.country));
        }
        if (params.provinceState?.trim()) {
          checks.push(
            containsIgnoreCase(row.provinceState, params.provinceState),
          );
        }
        if (params.city?.trim()) {
          checks.push(containsIgnoreCase(row.city, params.city));
        }
        if (params.municipality?.trim()) {
          checks.push(
            containsIgnoreCase(row.municipality, params.municipality) ||
              containsIgnoreCase(row.city, params.municipality),
          );
        }
        if (params.barangayDistrict?.trim()) {
          checks.push(
            containsIgnoreCase(row.barangayDistrict, params.barangayDistrict),
          );
        }
        if (params.streetAddress?.trim()) {
          checks.push(
            containsIgnoreCase(row.streetAddress, params.streetAddress) ||
              containsIgnoreCase(row.fullAddress, params.streetAddress),
          );
        }
        if (params.postalCode?.trim()) {
          checks.push(containsIgnoreCase(row.postalCode, params.postalCode));
        }

        if (params.contactQuery?.trim()) {
          const cq = params.contactQuery.trim();
          const cqDigits = digitsOnly(cq);
          checks.push(
            containsIgnoreCase(row.email, cq) ||
              containsIgnoreCase(row.phone, cq) ||
              (cqDigits.length >= 4 &&
                Boolean(row.phone && digitsOnly(row.phone).includes(cqDigits))) ||
              containsIgnoreCase(row.website, cq) ||
              row.socials.some((s) => containsIgnoreCase(s.url, cq)) ||
              containsIgnoreCase(row.fullAddress, cq),
          );
        }

        if (params.hasEmail === 'yes') checks.push(Boolean(row.email));
        if (params.hasEmail === 'no') checks.push(!row.email);

        if (params.hasProfessionalEmail === 'yes') {
          checks.push(Boolean(row.email && isProfessionalEmail(row.email)));
        }
        if (params.hasProfessionalEmail === 'no') {
          checks.push(!row.email || !isProfessionalEmail(row.email));
        }

        if (params.hasPhone === 'yes') checks.push(Boolean(row.phone));
        if (params.hasPhone === 'no') checks.push(!row.phone);

        if (params.hasWebsite === 'yes') checks.push(Boolean(row.website));
        if (params.hasWebsite === 'no') checks.push(!row.website);

        if (params.hasSocial === 'yes') checks.push(row.socials.length > 0);
        if (params.hasSocial === 'no') checks.push(row.socials.length === 0);

        if (params.websiteCondition && params.websiteCondition !== 'all') {
          checks.push(row.websiteStatus === params.websiteCondition);
        }

        if (params.cmsTech?.trim()) {
          checks.push(containsIgnoreCase(row.cmsOrTech, params.cmsTech));
        }

        if (params.leadStatus && params.leadStatus !== 'all') {
          if (params.leadStatus === 'not_saved') {
            checks.push(row.leadId === null);
          } else {
            checks.push(row.leadStatus === params.leadStatus);
          }
        }

        if (params.dataQuality && params.dataQuality !== 'all') {
          checks.push(row.dataQualityStatus === params.dataQuality);
        }

        if (hasRadiusFilter) {
          checks.push(
            row.distanceKm !== null && row.distanceKm <= params.radiusKm!,
          );
        }

        if (checks.length === 0) return true;
        return params.logic === 'OR'
          ? checks.some(Boolean)
          : checks.every(Boolean);
      });

    // Sort results
    const dir = params.sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      switch (params.sortBy) {
        case 'businessName':
          return a.businessName.localeCompare(b.businessName) * dir;
        case 'industry':
          return (a.industry ?? '').localeCompare(b.industry ?? '') * dir;
        case 'city':
          return (a.city ?? '').localeCompare(b.city ?? '') * dir;
        case 'provinceState':
          return (a.provinceState ?? '').localeCompare(b.provinceState ?? '') * dir;
        case 'country':
          return (a.country ?? '').localeCompare(b.country ?? '') * dir;
        case 'rating':
          return ((Number(a.rating) || 0) - (Number(b.rating) || 0)) * dir;
        case 'dataQuality':
          return a.dataQualityStatus.localeCompare(b.dataQualityStatus) * dir;
        case 'leadStatus':
          return (a.leadStatus ?? '').localeCompare(b.leadStatus ?? '') * dir;
        case 'createdAt':
        default:
          return (
            (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) *
            dir
          );
      }
    });

    const total = filtered.length;
    const pageSize = Math.min(Math.max(params.pageSize || 20, 1), 100);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(params.page || 1, 1), totalPages);
    const startIdx = (safePage - 1) * pageSize;
    const items = filtered.slice(startIdx, startIdx + pageSize);

    // Record search history and linked search_results rows on explicit search
    if (params.recordHistory) {
      const filtersSnapshot: Record<string, unknown> = {
        logic: params.logic,
        businessName: params.businessName || null,
        businessStatus:
          params.businessStatus !== 'all' ? params.businessStatus : null,
        municipality: params.municipality || null,
        barangayDistrict: params.barangayDistrict || null,
        hasEmail: params.hasEmail,
        hasProfessionalEmail: params.hasProfessionalEmail,
        hasPhone: params.hasPhone,
        hasWebsite: params.hasWebsite,
        hasSocial: params.hasSocial,
        websiteCondition: params.websiteCondition,
        cmsTech: params.cmsTech || null,
        leadStatus: params.leadStatus,
        dataQuality: params.dataQuality,
        contactQuery: params.contactQuery || null,
      };

      const [histRow] = await db
        .insert(searchHistory)
        .values({
          ownerId: userId,
          queryMode: params.queryMode,
          searchQuery:
            params.q?.trim() ||
            params.businessName?.trim() ||
            params.contactQuery?.trim() ||
            null,
          industry: params.industry?.trim() || null,
          country: params.country?.trim() || null,
          provinceState: params.provinceState?.trim() || null,
          city: params.city?.trim() || null,
          municipality: params.municipality?.trim() || null,
          postalCode: params.postalCode?.trim() || null,
          radiusKm:
            typeof params.radiusKm === 'number' && params.radiusKm > 0
              ? Math.round(params.radiusKm)
              : null,
          filtersJson: filtersSnapshot,
          resultCount: total,
          dbHits: total,
          externalApiCalls: 0,
          cacheHit: false,
        })
        .returning();

      if (histRow && items.length > 0) {
        await db.insert(searchResults).values(
          items.map((item, idx) => ({
            searchHistoryId: histRow.id,
            businessId: item.id,
            rankPosition: startIdx + idx + 1,
            matchedSource: 'database',
          })),
        );
      }
    }

    // Distinct company options for branch linking dropdown
    const companyOptions = allRows.map((r) => ({
      id: r.id,
      businessName: r.businessName,
      branchName: r.branchName,
      city: r.city,
    }));

    return {
      items,
      total,
      page: safePage,
      pageSize,
      totalPages,
      hasMore: safePage < totalPages,
      companyOptions,
      externalProvidersConfigured: false,
    };
  } catch (error) {
    wrapDbError('searchBusinessesAdvanced', error);
  }
}

export async function saveBusinessAsLead(
  userId: number,
  businessId: number,
  status:
    | 'new'
    | 'unreviewed'
    | 'qualified'
    | 'contacted'
    | 'follow_up'
    | 'converted'
    | 'not_interested' = 'new',
) {
  try {
    const [biz] = await db
      .select({ id: businesses.id })
      .from(businesses)
      .where(and(eq(businesses.id, businessId), eq(businesses.ownerId, userId)))
      .limit(1);
    if (!biz) return null;

    const [web] = await db
      .select({ url: businessWebsites.url })
      .from(businessWebsites)
      .where(eq(businessWebsites.businessId, businessId))
      .limit(1);

    const [existing] = await db
      .select()
      .from(leadRecords)
      .where(
        and(
          eq(leadRecords.ownerId, userId),
          eq(leadRecords.businessId, businessId),
        ),
      )
      .limit(1);

    if (existing) return existing;

    const [created] = await db
      .insert(leadRecords)
      .values({
        ownerId: userId,
        businessId,
        status,
        opportunityLevel: web?.url ? 'not_checked' : 'high',
      })
      .returning();

    return created;
  } catch (error) {
    wrapDbError('saveBusinessAsLead', error);
  }
}

export async function linkParentCompany(
  userId: number,
  businessId: number,
  parentCompanyId: number | null,
) {
  try {
    if (parentCompanyId === businessId) {
      throw new Error('A business cannot be its own parent company.');
    }

    if (parentCompanyId !== null) {
      const [parent] = await db
        .select({ id: businesses.id })
        .from(businesses)
        .where(
          and(
            eq(businesses.id, parentCompanyId),
            eq(businesses.ownerId, userId),
          ),
        )
        .limit(1);
      if (!parent) return null;
    }

    const [updated] = await db
      .update(businesses)
      .set({
        parentCompanyId,
        updatedAt: new Date(),
      })
      .where(and(eq(businesses.id, businessId), eq(businesses.ownerId, userId)))
      .returning();

    return updated ?? null;
  } catch (error) {
    wrapDbError('linkParentCompany', error);
  }
}

export async function getDuplicateGroups(userId: number) {
  try {
    const rows = await loadAllUserBusinessRows(userId);
    const flagged = rows
      .filter((r) => r.duplicates.length > 0)
      .map((r) => ({
        businessId: r.id,
        businessName: r.businessName,
        branchName: r.branchName,
        city: r.city,
        parentCompanyId: r.parentCompanyId,
        matches: r.duplicates,
      }));
    return flagged;
  } catch (error) {
    wrapDbError('getDuplicateGroups', error);
  }
}
