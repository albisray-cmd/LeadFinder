import { and, count, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  apiProviders,
  apiUsageLogs,
  businessContacts,
  businesses,
  businessLocations,
  businessWebsites,
  dataSources,
  enrichmentHistory,
  leadNotes,
  leadRecords,
  searchHistory,
  socialMediaAccounts,
  spreadsheetImports,
  users,
  websiteAnalyses,
} from './schema.ts';
import {
  PROVIDER_DEFINITIONS,
  getProviderEnvStatus,
} from '../server/providers/registry.ts';

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizeDomain(rawUrl: string): string | null {
  try {
    const withScheme = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

function sanitizeUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || !rawUrl.trim()) return null;
  try {
    const trimmed = rawUrl.trim();
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function wrapDbError(label: string, error: unknown): never {
  console.error(`Database error (${label}):`, error);
  throw new Error('Database request failed. Please try again.', {
    cause: error,
  });
}

export async function getOrCreateUser(params: {
  uid: string;
  email: string;
  displayName?: string | null;
  photoUrl?: string | null;
}) {
  try {
    const [existing] = await db
      .select()
      .from(users)
      .where(eq(users.uid, params.uid))
      .limit(1);

    if (existing) {
      const [updated] = await db
        .update(users)
        .set({
          email: params.email,
          displayName: params.displayName ?? existing.displayName,
          photoUrl: params.photoUrl ?? existing.photoUrl,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, existing.id))
        .returning();
      return updated;
    }

    const [created] = await db
      .insert(users)
      .values({
        uid: params.uid,
        email: params.email,
        displayName: params.displayName ?? null,
        photoUrl: params.photoUrl ?? null,
        role: 'user',
        accountStatus: 'active',
        lastLoginAt: new Date(),
        themePreference: 'dark',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: params.email,
          displayName: params.displayName ?? null,
          photoUrl: params.photoUrl ?? null,
          updatedAt: new Date(),
        },
      })
      .returning();

    return created;
  } catch (error) {
    wrapDbError('getOrCreateUser', error);
  }
}

export async function updateUserSettings(
  userId: number,
  data: {
    displayName?: string | null;
    companyName?: string | null;
    themePreference?: 'dark' | 'light';
  },
) {
  try {
    const updatePayload: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (data.displayName !== undefined) {
      updatePayload.displayName = data.displayName || null;
    }
    if (data.companyName !== undefined) {
      updatePayload.companyName = data.companyName || null;
    }
    if (data.themePreference !== undefined) {
      updatePayload.themePreference = data.themePreference;
    }
    const [updated] = await db
      .update(users)
      .set(updatePayload)
      .where(eq(users.id, userId))
      .returning();
    return updated;
  } catch (error) {
    wrapDbError('updateUserSettings', error);
  }
}

export async function ensureApiProvidersForUser(userId: number) {
  try {
    for (const def of PROVIDER_DEFINITIONS) {
      await db
        .insert(apiProviders)
        .values({
          ownerId: userId,
          providerKey: def.providerKey,
          displayName: def.displayName,
          category: def.category,
          isEnabled: false,
          dailyLimit: def.defaultDailyLimit,
          monthlyLimit: def.defaultMonthlyLimit,
          cacheTtlHours: def.defaultCacheTtlHours,
          estimatedCostPerRequest: def.estimatedCostPerRequest,
        })
        .onConflictDoNothing();
    }
  } catch (error) {
    wrapDbError('ensureApiProvidersForUser', error);
  }
}

export async function getApiProvidersForUser(userId: number) {
  try {
    await ensureApiProvidersForUser(userId);
    const rows = await db
      .select()
      .from(apiProviders)
      .where(eq(apiProviders.ownerId, userId))
      .orderBy(apiProviders.id);

    const usageRows = await db
      .select({
        providerKey: apiUsageLogs.providerKey,
        totalRequests: count(apiUsageLogs.id),
        totalErrors: sql<number>`count(*) filter (where ${apiUsageLogs.errorMessage} is not null)`.mapWith(Number),
        cacheHits: sql<number>`count(*) filter (where ${apiUsageLogs.cacheHit} = true)`.mapWith(Number),
        totalCost: sql<string>`coalesce(sum(${apiUsageLogs.estimatedCost}), 0)`,
      })
      .from(apiUsageLogs)
      .where(eq(apiUsageLogs.ownerId, userId))
      .groupBy(apiUsageLogs.providerKey);

    const usageMap = new Map(usageRows.map((u) => [u.providerKey, u]));

    return rows.map((row) => {
      const def = PROVIDER_DEFINITIONS.find(
        (d) => d.providerKey === row.providerKey,
      );
      const usage = usageMap.get(row.providerKey);
      const isConfigured = getProviderEnvStatus(row.providerKey);
      return {
        ...row,
        isConfigured,
        envVarName: def?.envVarName ?? '',
        description: def?.description ?? '',
        setupInstructions: def?.setupInstructions ?? '',
        phaseLabel: def?.phaseLabel ?? 'Phase 4',
        totalRequests: usage?.totalRequests ?? 0,
        totalErrors: usage?.totalErrors ?? 0,
        cacheHits: usage?.cacheHits ?? 0,
        totalCost: usage?.totalCost ?? '0',
      };
    });
  } catch (error) {
    wrapDbError('getApiProvidersForUser', error);
  }
}

export async function updateApiProviderSettings(
  userId: number,
  providerKey: string,
  updates: {
    isEnabled?: boolean;
    dailyLimit?: number;
    monthlyLimit?: number;
    cacheTtlHours?: number;
  },
) {
  try {
    const isConfigured = getProviderEnvStatus(providerKey);
    const nextEnabled =
      updates.isEnabled !== undefined ? updates.isEnabled && isConfigured : undefined;

    const payload: Partial<typeof apiProviders.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (nextEnabled !== undefined) payload.isEnabled = nextEnabled;
    if (updates.dailyLimit !== undefined) payload.dailyLimit = updates.dailyLimit;
    if (updates.monthlyLimit !== undefined) payload.monthlyLimit = updates.monthlyLimit;
    if (updates.cacheTtlHours !== undefined) payload.cacheTtlHours = updates.cacheTtlHours;

    const [updated] = await db
      .update(apiProviders)
      .set(payload)
      .where(
        and(
          eq(apiProviders.ownerId, userId),
          eq(apiProviders.providerKey, providerKey),
        ),
      )
      .returning();

    return updated
      ? {
          ...updated,
          isConfigured,
        }
      : null;
  } catch (error) {
    wrapDbError('updateApiProviderSettings', error);
  }
}

export async function getDashboardStats(userId: number) {
  try {
    const [bizCountRow] = await db
      .select({ value: count(businesses.id) })
      .from(businesses)
      .where(eq(businesses.ownerId, userId));

    const [leadCountRow] = await db
      .select({ value: count(leadRecords.id) })
      .from(leadRecords)
      .where(eq(leadRecords.ownerId, userId));

    const statusRows = await db
      .select({
        status: leadRecords.status,
        value: count(leadRecords.id),
      })
      .from(leadRecords)
      .where(eq(leadRecords.ownerId, userId))
      .groupBy(leadRecords.status);

    const statusCounts: Record<string, number> = {
      new: 0,
      unreviewed: 0,
      qualified: 0,
      contacted: 0,
      follow_up: 0,
      converted: 0,
      not_interested: 0,
    };
    for (const row of statusRows) {
      statusCounts[row.status] = row.value;
    }

    // Businesses without a verified website URL
    const ownerBusinesses = await db
      .select({
        id: businesses.id,
        industry: businesses.industry,
      })
      .from(businesses)
      .where(eq(businesses.ownerId, userId));

    const bizIds = ownerBusinesses.map((b) => b.id);

    let withoutWebsiteCount = 0;
    let missingEmailCount = 0;
    let missingPhoneCount = 0;
    let leadsByLocation: Array<{ location: string; count: number }> = [];

    if (bizIds.length > 0) {
      const websiteRows = await db
        .select({
          businessId: businessWebsites.businessId,
          url: businessWebsites.url,
          status: businessWebsites.status,
        })
        .from(businessWebsites)
        .where(inArray(businessWebsites.businessId, bizIds));

      const hasWebsiteSet = new Set<number>();
      for (const w of websiteRows) {
        if (w.url && w.status === 'has_website') {
          hasWebsiteSet.add(w.businessId);
        }
      }
      withoutWebsiteCount = bizIds.filter((id) => !hasWebsiteSet.has(id)).length;

      const contactRows = await db
        .select({
          businessId: businessContacts.businessId,
          contactType: businessContacts.contactType,
        })
        .from(businessContacts)
        .where(inArray(businessContacts.businessId, bizIds));

      const hasEmailSet = new Set<number>();
      const hasPhoneSet = new Set<number>();
      for (const c of contactRows) {
        if (c.contactType === 'email') hasEmailSet.add(c.businessId);
        if (c.contactType === 'phone' || c.contactType === 'mobile') {
          hasPhoneSet.add(c.businessId);
        }
      }
      missingEmailCount = bizIds.filter((id) => !hasEmailSet.has(id)).length;
      missingPhoneCount = bizIds.filter((id) => !hasPhoneSet.has(id)).length;

      const locRows = await db
        .select({
          city: businessLocations.city,
          provinceState: businessLocations.provinceState,
          country: businessLocations.country,
          value: count(businessLocations.id),
        })
        .from(businessLocations)
        .where(inArray(businessLocations.businessId, bizIds))
        .groupBy(
          businessLocations.city,
          businessLocations.provinceState,
          businessLocations.country,
        )
        .orderBy(desc(count(businessLocations.id)))
        .limit(8);

      leadsByLocation = locRows.map((l) => ({
        location:
          [l.city, l.provinceState, l.country].filter(Boolean).join(', ') ||
          'Unspecified',
        count: l.value,
      }));
    }

    const industryRows = await db
      .select({
        industry: businesses.industry,
        value: count(businesses.id),
      })
      .from(businesses)
      .where(eq(businesses.ownerId, userId))
      .groupBy(businesses.industry)
      .orderBy(desc(count(businesses.id)))
      .limit(8);

    const leadsByIndustry = industryRows.map((r) => ({
      industry: r.industry || 'Uncategorized',
      count: r.value,
    }));

    const recentSearches = await db
      .select()
      .from(searchHistory)
      .where(eq(searchHistory.ownerId, userId))
      .orderBy(desc(searchHistory.createdAt))
      .limit(5);

    const recentImports = await db
      .select()
      .from(spreadsheetImports)
      .where(eq(spreadsheetImports.ownerId, userId))
      .orderBy(desc(spreadsheetImports.createdAt))
      .limit(5);

    const [apiSummary] = await db
      .select({
        totalRequests: count(apiUsageLogs.id),
        cacheHits: sql<number>`count(*) filter (where ${apiUsageLogs.cacheHit} = true)`.mapWith(Number),
        totalErrors: sql<number>`count(*) filter (where ${apiUsageLogs.errorMessage} is not null)`.mapWith(Number),
        estimatedCost: sql<string>`coalesce(sum(${apiUsageLogs.estimatedCost}), 0)`,
      })
      .from(apiUsageLogs)
      .where(eq(apiUsageLogs.ownerId, userId));

    const providers = await getApiProvidersForUser(userId);
    const configuredProviders = providers.filter((p) => p.isConfigured).length;

    return {
      totals: {
        businessesDiscovered: bizCountRow?.value ?? 0,
        savedLeads: leadCountRow?.value ?? 0,
        newLeads: statusCounts['new'] ?? 0,
        qualifiedLeads: statusCounts['qualified'] ?? 0,
        withoutWebsites: withoutWebsiteCount,
        missingEmails: missingEmailCount,
        missingPhones: missingPhoneCount,
      },
      leadsByStatus: Object.entries(statusCounts).map(([status, value]) => ({
        status,
        count: value,
      })),
      leadsByIndustry,
      leadsByLocation,
      recentSearches,
      recentImports,
      apiOverview: {
        configuredProviders,
        totalProviders: providers.length,
        totalRequests: apiSummary?.totalRequests ?? 0,
        cacheHits: apiSummary?.cacheHits ?? 0,
        totalErrors: apiSummary?.totalErrors ?? 0,
        estimatedCost: apiSummary?.estimatedCost ?? '0',
      },
    };
  } catch (error) {
    wrapDbError('getDashboardStats', error);
  }
}

export interface CreateBusinessInput {
  businessName: string;
  branchName?: string | null;
  parentCompanyId?: number | null;
  industry?: string | null;
  businessStatus?: string | null;
  description?: string | null;
  productsServices?: string | null;
  operatingHours?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  fullAddress?: string | null;
  streetAddress?: string | null;
  barangayDistrict?: string | null;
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
  websiteStatus?:
    | 'has_website'
    | 'no_website_found'
    | 'needs_verification'
    | 'unavailable'
    | null;
  cmsOrTech?: string | null;
  facebookUrl?: string | null;
  leadStatus?:
    | 'new'
    | 'unreviewed'
    | 'qualified'
    | 'contacted'
    | 'follow_up'
    | 'converted'
    | 'not_interested';
  sourceName?: string | null;
  sourceUrl?: string | null;
  saveAsLead?: boolean;
}

export async function createBusinessRecord(
  userId: number,
  input: CreateBusinessInput,
) {
  try {
    const cleanWebsite = sanitizeUrl(input.website);
    const cleanFacebook = sanitizeUrl(input.facebookUrl);
    const cleanSourceUrl = sanitizeUrl(input.sourceUrl);
    const hasEmail = Boolean(input.email?.trim());
    const hasPhone = Boolean(input.phone?.trim());
    const hasLocation = Boolean(
      input.fullAddress?.trim() ||
        input.streetAddress?.trim() ||
        input.municipality?.trim() ||
        input.city?.trim() ||
        input.country?.trim(),
    );

    const dataQuality =
      hasEmail && hasPhone && hasLocation && cleanWebsite
        ? 'complete'
        : 'incomplete';

    const derivedWebsiteStatus =
      input.websiteStatus ??
      (cleanWebsite ? 'needs_verification' : 'no_website_found');

    const [source] = await db
      .insert(dataSources)
      .values({
        ownerId: userId,
        providerKey: 'manual',
        sourceName: input.sourceName?.trim() || 'Manual Entry',
        sourceUrl: cleanSourceUrl,
        recordType: 'business',
      })
      .returning();

    let validParentId: number | null = null;
    if (input.parentCompanyId) {
      const [parentRow] = await db
        .select({ id: businesses.id })
        .from(businesses)
        .where(
          and(
            eq(businesses.id, input.parentCompanyId),
            eq(businesses.ownerId, userId),
          ),
        )
        .limit(1);
      if (parentRow) validParentId = parentRow.id;
    }

    const [business] = await db
      .insert(businesses)
      .values({
        ownerId: userId,
        parentCompanyId: validParentId,
        businessName: input.businessName.trim(),
        normalizedName: normalizeText(input.businessName),
        branchName: input.branchName?.trim() || null,
        industry: input.industry?.trim() || null,
        businessStatus: input.businessStatus?.trim() || 'active',
        description: input.description?.trim() || null,
        productsServices: input.productsServices?.trim() || null,
        operatingHours: input.operatingHours?.trim() || null,
        rating:
          typeof input.rating === 'number' && !Number.isNaN(input.rating)
            ? input.rating.toFixed(2)
            : null,
        reviewCount:
          typeof input.reviewCount === 'number' &&
          Number.isInteger(input.reviewCount)
            ? input.reviewCount
            : null,
        dataQualityStatus: dataQuality,
        primarySourceId: source.id,
      })
      .returning();

    if (
      hasLocation ||
      input.provinceState?.trim() ||
      input.postalCode?.trim() ||
      input.barangayDistrict?.trim() ||
      typeof input.latitude === 'number'
    ) {
      const composedAddress =
        input.fullAddress?.trim() ||
        [
          input.streetAddress?.trim(),
          input.barangayDistrict?.trim(),
          input.municipality?.trim(),
          input.city?.trim(),
          input.provinceState?.trim(),
          input.postalCode?.trim(),
          input.country?.trim(),
        ]
          .filter(Boolean)
          .join(', ') ||
        null;

      await db.insert(businessLocations).values({
        businessId: business.id,
        fullAddress: composedAddress,
        streetAddress: input.streetAddress?.trim() || null,
        barangayDistrict: input.barangayDistrict?.trim() || null,
        municipality: input.municipality?.trim() || null,
        city: input.city?.trim() || null,
        provinceState: input.provinceState?.trim() || null,
        country: input.country?.trim() || null,
        postalCode: input.postalCode?.trim() || null,
        latitude:
          typeof input.latitude === 'number' ? input.latitude.toFixed(7) : null,
        longitude:
          typeof input.longitude === 'number'
            ? input.longitude.toFixed(7)
            : null,
        isPrimary: true,
        verificationStatus: 'not_checked',
        sourceId: source.id,
      });
    }

    if (hasEmail && input.email) {
      await db.insert(businessContacts).values({
        businessId: business.id,
        contactType: 'email',
        value: input.email.trim(),
        normalizedValue: normalizeText(input.email),
        isPrimary: true,
        verificationStatus: 'not_checked',
        sourceId: source.id,
      });
    }

    if (hasPhone && input.phone) {
      await db.insert(businessContacts).values({
        businessId: business.id,
        contactType: 'phone',
        value: input.phone.trim(),
        normalizedValue: input.phone.replace(/[^\d+]/g, ''),
        isPrimary: true,
        verificationStatus: 'not_checked',
        sourceId: source.id,
      });
    }

    await db.insert(businessWebsites).values({
      businessId: business.id,
      url: cleanWebsite,
      normalizedDomain: cleanWebsite ? normalizeDomain(cleanWebsite) : null,
      status: derivedWebsiteStatus,
      cmsOrTech: input.cmsOrTech?.trim() || null,
      isPrimary: true,
      sourceId: source.id,
    });

    if (cleanFacebook) {
      await db.insert(socialMediaAccounts).values({
        businessId: business.id,
        platform: 'facebook',
        url: cleanFacebook,
        verificationStatus: 'not_checked',
        sourceId: source.id,
      });
    }

    if (input.saveAsLead !== false) {
      await db.insert(leadRecords).values({
        ownerId: userId,
        businessId: business.id,
        status: input.leadStatus ?? 'new',
        opportunityLevel: cleanWebsite ? 'not_checked' : 'high',
      });
    }

    return business;
  } catch (error) {
    wrapDbError('createBusinessRecord', error);
  }
}

export async function listBusinessesAndLeads(
  userId: number,
  filters: {
    query?: string;
    industry?: string;
    city?: string;
    provinceState?: string;
    country?: string;
    leadStatus?: string;
    savedOnly?: boolean;
    limit?: number;
  },
) {
  try {
    const conditions = [eq(businesses.ownerId, userId)];
    if (filters.query?.trim()) {
      const pattern = `%${filters.query.trim()}%`;
      conditions.push(
        or(
          ilike(businesses.businessName, pattern),
          ilike(businesses.industry, pattern),
          ilike(businesses.branchName, pattern),
          ilike(businesses.description, pattern),
        )!,
      );
    }
    if (filters.industry?.trim()) {
      conditions.push(ilike(businesses.industry, `%${filters.industry.trim()}%`));
    }

    const bizRows = await db
      .select()
      .from(businesses)
      .where(and(...conditions))
      .orderBy(desc(businesses.createdAt))
      .limit(Math.min(filters.limit ?? 50, 100));

    if (bizRows.length === 0) {
      return [];
    }

    const bizIds = bizRows.map((b) => b.id);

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
        db
          .select()
          .from(dataSources)
          .where(eq(dataSources.ownerId, userId)),
      ]);

    const locByBiz = new Map(locations.map((l) => [l.businessId, l]));
    const webByBiz = new Map(websites.map((w) => [w.businessId, w]));
    const leadByBiz = new Map(leads.map((l) => [l.businessId, l]));
    const sourceById = new Map(sources.map((s) => [s.id, s]));

    const emailsByBiz = new Map<number, string>();
    const phonesByBiz = new Map<number, string>();
    for (const c of contacts) {
      if (c.contactType === 'email' && !emailsByBiz.has(c.businessId)) {
        emailsByBiz.set(c.businessId, c.value);
      }
      if (
        (c.contactType === 'phone' || c.contactType === 'mobile') &&
        !phonesByBiz.has(c.businessId)
      ) {
        phonesByBiz.set(c.businessId, c.value);
      }
    }

    const socialByBiz = new Map<number, string>();
    for (const s of socials) {
      if (!socialByBiz.has(s.businessId)) {
        socialByBiz.set(s.businessId, s.url);
      }
    }

    const results = bizRows.map((b) => {
      const loc = locByBiz.get(b.id);
      const web = webByBiz.get(b.id);
      const lead = leadByBiz.get(b.id);
      const src = b.primarySourceId ? sourceById.get(b.primarySourceId) : null;

      return {
        id: b.id,
        leadId: lead?.id ?? null,
        businessName: b.businessName,
        branchName: b.branchName,
        industry: b.industry,
        description: b.description,
        dataQualityStatus: b.dataQualityStatus,
        rating: b.rating,
        reviewCount: b.reviewCount,
        fullAddress: loc?.fullAddress ?? null,
        city: loc?.city ?? null,
        provinceState: loc?.provinceState ?? null,
        country: loc?.country ?? null,
        postalCode: loc?.postalCode ?? null,
        email: emailsByBiz.get(b.id) ?? null,
        phone: phonesByBiz.get(b.id) ?? null,
        website: web?.url ?? null,
        websiteStatus: web?.status ?? 'not_checked',
        socialUrl: socialByBiz.get(b.id) ?? null,
        sourceName: src?.sourceName ?? 'Manual Entry',
        sourceUrl: src?.sourceUrl ?? null,
        leadStatus: lead?.status ?? null,
        opportunityLevel: lead?.opportunityLevel ?? 'not_checked',
        createdAt: b.createdAt,
      };
    });

    return results.filter((item) => {
      if (filters.savedOnly && !item.leadId) return false;
      if (
        filters.leadStatus &&
        filters.leadStatus !== 'all' &&
        item.leadStatus !== filters.leadStatus
      ) {
        return false;
      }
      if (
        filters.city?.trim() &&
        !item.city?.toLowerCase().includes(filters.city.trim().toLowerCase())
      ) {
        return false;
      }
      if (
        filters.provinceState?.trim() &&
        !item.provinceState
          ?.toLowerCase()
          .includes(filters.provinceState.trim().toLowerCase())
      ) {
        return false;
      }
      if (
        filters.country?.trim() &&
        !item.country
          ?.toLowerCase()
          .includes(filters.country.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  } catch (error) {
    wrapDbError('listBusinessesAndLeads', error);
  }
}

export async function recordSearchHistory(
  userId: number,
  entry: {
    queryMode: string;
    searchQuery?: string | null;
    industry?: string | null;
    city?: string | null;
    provinceState?: string | null;
    country?: string | null;
    resultCount: number;
  },
) {
  try {
    const [row] = await db
      .insert(searchHistory)
      .values({
        ownerId: userId,
        queryMode: entry.queryMode,
        searchQuery: entry.searchQuery ?? null,
        industry: entry.industry ?? null,
        city: entry.city ?? null,
        provinceState: entry.provinceState ?? null,
        country: entry.country ?? null,
        resultCount: entry.resultCount,
        dbHits: entry.resultCount,
        externalApiCalls: 0,
        cacheHit: false,
      })
      .returning();
    return row;
  } catch (error) {
    wrapDbError('recordSearchHistory', error);
  }
}

export async function updateLeadStatus(
  userId: number,
  leadId: number,
  status:
    | 'new'
    | 'unreviewed'
    | 'qualified'
    | 'contacted'
    | 'follow_up'
    | 'converted'
    | 'not_interested',
) {
  try {
    const [updated] = await db
      .update(leadRecords)
      .set({
        status,
        updatedAt: new Date(),
        ...(status === 'contacted' ? { lastContactedAt: new Date() } : {}),
      })
      .where(and(eq(leadRecords.id, leadId), eq(leadRecords.ownerId, userId)))
      .returning();
    return updated ?? null;
  } catch (error) {
    wrapDbError('updateLeadStatus', error);
  }
}

export async function deleteBusinessRecord(userId: number, businessId: number) {
  try {
    const [deleted] = await db
      .delete(businesses)
      .where(and(eq(businesses.id, businessId), eq(businesses.ownerId, userId)))
      .returning({ id: businesses.id });
    return deleted ?? null;
  } catch (error) {
    wrapDbError('deleteBusinessRecord', error);
  }
}

export async function addLeadNote(
  userId: number,
  leadId: number,
  content: string,
) {
  try {
    const [lead] = await db
      .select({ id: leadRecords.id })
      .from(leadRecords)
      .where(and(eq(leadRecords.id, leadId), eq(leadRecords.ownerId, userId)))
      .limit(1);
    if (!lead) return null;

    const [note] = await db
      .insert(leadNotes)
      .values({
        leadId,
        authorId: userId,
        content: content.trim(),
      })
      .returning();
    return note;
  } catch (error) {
    wrapDbError('addLeadNote', error);
  }
}

export async function getLeadNotes(userId: number, leadId: number) {
  try {
    const [lead] = await db
      .select({ id: leadRecords.id })
      .from(leadRecords)
      .where(and(eq(leadRecords.id, leadId), eq(leadRecords.ownerId, userId)))
      .limit(1);
    if (!lead) return [];

    return await db
      .select()
      .from(leadNotes)
      .where(eq(leadNotes.leadId, leadId))
      .orderBy(desc(leadNotes.createdAt));
  } catch (error) {
    wrapDbError('getLeadNotes', error);
  }
}

export async function getSearchHistoryList(userId: number) {
  try {
    return await db
      .select()
      .from(searchHistory)
      .where(eq(searchHistory.ownerId, userId))
      .orderBy(desc(searchHistory.createdAt))
      .limit(50);
  } catch (error) {
    wrapDbError('getSearchHistoryList', error);
  }
}

export async function getImportHistoryList(userId: number) {
  try {
    return await db
      .select()
      .from(spreadsheetImports)
      .where(eq(spreadsheetImports.ownerId, userId))
      .orderBy(desc(spreadsheetImports.createdAt))
      .limit(50);
  } catch (error) {
    wrapDbError('getImportHistoryList', error);
  }
}

export async function getEnrichmentHistoryList(userId: number) {
  try {
    return await db
      .select({
        id: enrichmentHistory.id,
        businessId: enrichmentHistory.businessId,
        businessName: businesses.businessName,
        requestedFields: enrichmentHistory.requestedFields,
        enrichedFields: enrichmentHistory.enrichedFields,
        providerKey: enrichmentHistory.providerKey,
        status: enrichmentHistory.status,
        errorMessage: enrichmentHistory.errorMessage,
        createdAt: enrichmentHistory.createdAt,
      })
      .from(enrichmentHistory)
      .leftJoin(businesses, eq(enrichmentHistory.businessId, businesses.id))
      .where(eq(enrichmentHistory.ownerId, userId))
      .orderBy(desc(enrichmentHistory.createdAt))
      .limit(50);
  } catch (error) {
    wrapDbError('getEnrichmentHistoryList', error);
  }
}

export async function getWebsiteAnalysesList(userId: number) {
  try {
    return await db
      .select({
        id: websiteAnalyses.id,
        businessId: websiteAnalyses.businessId,
        businessName: businesses.businessName,
        url: websiteAnalyses.url,
        isReachable: websiteAnalyses.isReachable,
        httpStatus: websiteAnalyses.httpStatus,
        mobileFriendly: websiteAnalyses.mobileFriendly,
        hasSsl: websiteAnalyses.hasSsl,
        hasContactInfo: websiteAnalyses.hasContactInfo,
        loadTimeMs: websiteAnalyses.loadTimeMs,
        cmsDetected: websiteAnalyses.cmsDetected,
        opportunityLevel: websiteAnalyses.opportunityLevel,
        findingsJson: websiteAnalyses.findingsJson,
        analyzedAt: websiteAnalyses.analyzedAt,
      })
      .from(websiteAnalyses)
      .leftJoin(businesses, eq(websiteAnalyses.businessId, businesses.id))
      .where(eq(websiteAnalyses.ownerId, userId))
      .orderBy(desc(websiteAnalyses.analyzedAt))
      .limit(50);
  } catch (error) {
    wrapDbError('getWebsiteAnalysesList', error);
  }
}

export async function getApiUsageLogsList(userId: number) {
  try {
    return await db
      .select()
      .from(apiUsageLogs)
      .where(eq(apiUsageLogs.ownerId, userId))
      .orderBy(desc(apiUsageLogs.createdAt))
      .limit(50);
  } catch (error) {
    wrapDbError('getApiUsageLogsList', error);
  }
}

// Unused import guard check
export { isNull };
