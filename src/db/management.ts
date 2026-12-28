import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from './index.ts';
import {
  businessContacts,
  businesses,
  businessLocations,
  businessWebsites,
  dataSources,
  leadNotes,
  leadRecords,
  leadTagAssignments,
  leadTags,
  socialMediaAccounts,
  spreadsheetImports,
} from './schema.ts';
import { loadAllUserBusinessRows, type EnrichedBusinessRow } from './search.ts';

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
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
  console.error(`Management DB error (${label}):`, error);
  throw new Error('Database operation failed. Please try again.', {
    cause: error,
  });
}

export interface UpdateBusinessInput {
  businessName?: string;
  branchName?: string | null;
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
  socialUrl?: string | null;
}

export async function updateBusinessRecord(
  userId: number,
  businessId: number,
  input: UpdateBusinessInput,
) {
  try {
    const [existing] = await db
      .select()
      .from(businesses)
      .where(and(eq(businesses.id, businessId), eq(businesses.ownerId, userId)))
      .limit(1);

    if (!existing) return null;

    const bizPatch: Partial<typeof businesses.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.businessName !== undefined && input.businessName.trim()) {
      bizPatch.businessName = input.businessName.trim();
      bizPatch.normalizedName = normalizeText(input.businessName);
    }
    if (input.branchName !== undefined) {
      bizPatch.branchName = input.branchName?.trim() || null;
    }
    if (input.industry !== undefined) {
      bizPatch.industry = input.industry?.trim() || null;
    }
    if (input.businessStatus !== undefined) {
      bizPatch.businessStatus = input.businessStatus?.trim() || 'active';
    }
    if (input.description !== undefined) {
      bizPatch.description = input.description?.trim() || null;
    }
    if (input.productsServices !== undefined) {
      bizPatch.productsServices = input.productsServices?.trim() || null;
    }
    if (input.operatingHours !== undefined) {
      bizPatch.operatingHours = input.operatingHours?.trim() || null;
    }
    if (input.rating !== undefined) {
      bizPatch.rating =
        typeof input.rating === 'number' && !Number.isNaN(input.rating)
          ? input.rating.toFixed(2)
          : null;
    }
    if (input.reviewCount !== undefined) {
      bizPatch.reviewCount =
        typeof input.reviewCount === 'number' &&
        Number.isInteger(input.reviewCount)
          ? input.reviewCount
          : null;
    }

    await db
      .update(businesses)
      .set(bizPatch)
      .where(eq(businesses.id, businessId));

    // Upsert location
    const hasLocationField =
      input.fullAddress !== undefined ||
      input.streetAddress !== undefined ||
      input.barangayDistrict !== undefined ||
      input.municipality !== undefined ||
      input.city !== undefined ||
      input.provinceState !== undefined ||
      input.country !== undefined ||
      input.postalCode !== undefined;

    if (hasLocationField) {
      const [existingLoc] = await db
        .select()
        .from(businessLocations)
        .where(eq(businessLocations.businessId, businessId))
        .limit(1);

      const nextStreet =
        input.streetAddress !== undefined
          ? input.streetAddress?.trim() || null
          : existingLoc?.streetAddress ?? null;
      const nextBarangay =
        input.barangayDistrict !== undefined
          ? input.barangayDistrict?.trim() || null
          : existingLoc?.barangayDistrict ?? null;
      const nextMuni =
        input.municipality !== undefined
          ? input.municipality?.trim() || null
          : existingLoc?.municipality ?? null;
      const nextCity =
        input.city !== undefined
          ? input.city?.trim() || null
          : existingLoc?.city ?? null;
      const nextProv =
        input.provinceState !== undefined
          ? input.provinceState?.trim() || null
          : existingLoc?.provinceState ?? null;
      const nextCountry =
        input.country !== undefined
          ? input.country?.trim() || null
          : existingLoc?.country ?? null;
      const nextPostal =
        input.postalCode !== undefined
          ? input.postalCode?.trim() || null
          : existingLoc?.postalCode ?? null;
      const nextFull =
        input.fullAddress !== undefined
          ? input.fullAddress?.trim() ||
            [
              nextStreet,
              nextBarangay,
              nextMuni,
              nextCity,
              nextProv,
              nextPostal,
              nextCountry,
            ]
              .filter(Boolean)
              .join(', ') ||
            null
          : existingLoc?.fullAddress ?? null;

      if (existingLoc) {
        await db
          .update(businessLocations)
          .set({
            fullAddress: nextFull,
            streetAddress: nextStreet,
            barangayDistrict: nextBarangay,
            municipality: nextMuni,
            city: nextCity,
            provinceState: nextProv,
            country: nextCountry,
            postalCode: nextPostal,
          })
          .where(eq(businessLocations.id, existingLoc.id));
      } else {
        await db.insert(businessLocations).values({
          businessId,
          fullAddress: nextFull,
          streetAddress: nextStreet,
          barangayDistrict: nextBarangay,
          municipality: nextMuni,
          city: nextCity,
          provinceState: nextProv,
          country: nextCountry,
          postalCode: nextPostal,
          isPrimary: true,
          verificationStatus: 'not_checked',
          sourceId: existing.primarySourceId,
        });
      }
    }

    // Email contact
    if (input.email !== undefined) {
      const [existingEmail] = await db
        .select()
        .from(businessContacts)
        .where(
          and(
            eq(businessContacts.businessId, businessId),
            eq(businessContacts.contactType, 'email'),
          ),
        )
        .limit(1);

      const cleanEmail = input.email?.trim() || '';
      if (!cleanEmail) {
        if (existingEmail) {
          await db
            .delete(businessContacts)
            .where(eq(businessContacts.id, existingEmail.id));
        }
      } else if (existingEmail) {
        await db
          .update(businessContacts)
          .set({
            value: cleanEmail,
            normalizedValue: normalizeText(cleanEmail),
          })
          .where(eq(businessContacts.id, existingEmail.id));
      } else {
        await db.insert(businessContacts).values({
          businessId,
          contactType: 'email',
          value: cleanEmail,
          normalizedValue: normalizeText(cleanEmail),
          isPrimary: true,
          verificationStatus: 'not_checked',
          sourceId: existing.primarySourceId,
        });
      }
    }

    // Phone contact
    if (input.phone !== undefined) {
      const [existingPhone] = await db
        .select()
        .from(businessContacts)
        .where(
          and(
            eq(businessContacts.businessId, businessId),
            eq(businessContacts.contactType, 'phone'),
          ),
        )
        .limit(1);

      const cleanPhone = input.phone?.trim() || '';
      if (!cleanPhone) {
        if (existingPhone) {
          await db
            .delete(businessContacts)
            .where(eq(businessContacts.id, existingPhone.id));
        }
      } else if (existingPhone) {
        await db
          .update(businessContacts)
          .set({
            value: cleanPhone,
            normalizedValue: cleanPhone.replace(/[^\d+]/g, ''),
          })
          .where(eq(businessContacts.id, existingPhone.id));
      } else {
        await db.insert(businessContacts).values({
          businessId,
          contactType: 'phone',
          value: cleanPhone,
          normalizedValue: cleanPhone.replace(/[^\d+]/g, ''),
          isPrimary: true,
          verificationStatus: 'not_checked',
          sourceId: existing.primarySourceId,
        });
      }
    }

    // Website
    if (
      input.website !== undefined ||
      input.websiteStatus !== undefined ||
      input.cmsOrTech !== undefined
    ) {
      const [existingWeb] = await db
        .select()
        .from(businessWebsites)
        .where(eq(businessWebsites.businessId, businessId))
        .limit(1);

      const nextUrl =
        input.website !== undefined
          ? sanitizeUrl(input.website)
          : existingWeb?.url ?? null;
      const nextStatus =
        input.websiteStatus ??
        (nextUrl ? 'needs_verification' : 'no_website_found');
      const nextCms =
        input.cmsOrTech !== undefined
          ? input.cmsOrTech?.trim() || null
          : existingWeb?.cmsOrTech ?? null;

      if (existingWeb) {
        await db
          .update(businessWebsites)
          .set({
            url: nextUrl,
            normalizedDomain: nextUrl ? normalizeDomain(nextUrl) : null,
            status: nextStatus,
            cmsOrTech: nextCms,
          })
          .where(eq(businessWebsites.id, existingWeb.id));
      } else {
        await db.insert(businessWebsites).values({
          businessId,
          url: nextUrl,
          normalizedDomain: nextUrl ? normalizeDomain(nextUrl) : null,
          status: nextStatus,
          cmsOrTech: nextCms,
          isPrimary: true,
          sourceId: existing.primarySourceId,
        });
      }
    }

    // Social account (primary Facebook / social link)
    if (input.socialUrl !== undefined) {
      const [existingSocial] = await db
        .select()
        .from(socialMediaAccounts)
        .where(eq(socialMediaAccounts.businessId, businessId))
        .limit(1);

      const cleanSocial = sanitizeUrl(input.socialUrl);
      const inferredPlatform = cleanSocial?.toLowerCase().includes('instagram')
        ? 'instagram'
        : cleanSocial?.toLowerCase().includes('linkedin')
          ? 'linkedin'
          : cleanSocial?.toLowerCase().includes('facebook')
            ? 'facebook'
            : 'other';

      if (!cleanSocial) {
        if (existingSocial) {
          await db
            .delete(socialMediaAccounts)
            .where(eq(socialMediaAccounts.id, existingSocial.id));
        }
      } else if (existingSocial) {
        await db
          .update(socialMediaAccounts)
          .set({ url: cleanSocial, platform: inferredPlatform })
          .where(eq(socialMediaAccounts.id, existingSocial.id));
      } else {
        await db.insert(socialMediaAccounts).values({
          businessId,
          platform: inferredPlatform,
          url: cleanSocial,
          verificationStatus: 'not_checked',
          sourceId: existing.primarySourceId,
        });
      }
    }

    // Recalculate basic data completeness
    const [locCheck, contactCheck, webCheck] = await Promise.all([
      db
        .select({ id: businessLocations.id })
        .from(businessLocations)
        .where(eq(businessLocations.businessId, businessId))
        .limit(1),
      db
        .select({ type: businessContacts.contactType })
        .from(businessContacts)
        .where(eq(businessContacts.businessId, businessId)),
      db
        .select({ url: businessWebsites.url })
        .from(businessWebsites)
        .where(eq(businessWebsites.businessId, businessId))
        .limit(1),
    ]);

    const hasEmail = contactCheck.some((c) => c.type === 'email');
    const hasPhone = contactCheck.some(
      (c) => c.type === 'phone' || c.type === 'mobile',
    );
    const hasLoc = locCheck.length > 0;
    const hasWeb = Boolean(webCheck[0]?.url);

    await db
      .update(businesses)
      .set({
        dataQualityStatus:
          hasEmail && hasPhone && hasLoc && hasWeb ? 'complete' : 'incomplete',
      })
      .where(eq(businesses.id, businessId));

    const [updated] = await db
      .select()
      .from(businesses)
      .where(eq(businesses.id, businessId))
      .limit(1);

    return updated;
  } catch (error) {
    wrapDbError('updateBusinessRecord', error);
  }
}

export async function updateLeadMetadata(
  userId: number,
  leadId: number,
  updates: {
    status?:
      | 'new'
      | 'unreviewed'
      | 'qualified'
      | 'contacted'
      | 'follow_up'
      | 'converted'
      | 'not_interested';
    followUpAt?: string | null;
  },
) {
  try {
    const patch: Partial<typeof leadRecords.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (updates.status !== undefined) {
      patch.status = updates.status;
      if (updates.status === 'contacted') {
        patch.lastContactedAt = new Date();
      }
    }
    if (updates.followUpAt !== undefined) {
      if (!updates.followUpAt) {
        patch.followUpAt = null;
      } else {
        const dt = new Date(updates.followUpAt);
        patch.followUpAt = Number.isNaN(dt.getTime()) ? null : dt;
      }
    }

    const [updated] = await db
      .update(leadRecords)
      .set(patch)
      .where(and(eq(leadRecords.id, leadId), eq(leadRecords.ownerId, userId)))
      .returning();

    return updated ?? null;
  } catch (error) {
    wrapDbError('updateLeadMetadata', error);
  }
}

export async function bulkUpdateLeadStatus(
  userId: number,
  leadIds: number[],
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
    if (leadIds.length === 0) return 0;
    const updated = await db
      .update(leadRecords)
      .set({
        status,
        updatedAt: new Date(),
        ...(status === 'contacted' ? { lastContactedAt: new Date() } : {}),
      })
      .where(
        and(eq(leadRecords.ownerId, userId), inArray(leadRecords.id, leadIds)),
      )
      .returning({ id: leadRecords.id });
    return updated.length;
  } catch (error) {
    wrapDbError('bulkUpdateLeadStatus', error);
  }
}

export async function listUserTags(userId: number) {
  try {
    return await db
      .select()
      .from(leadTags)
      .where(eq(leadTags.ownerId, userId))
      .orderBy(leadTags.name);
  } catch (error) {
    wrapDbError('listUserTags', error);
  }
}

export async function createUserTag(
  userId: number,
  name: string,
  color = '#0D9488',
) {
  try {
    const cleanName = name.trim();
    const [existing] = await db
      .select()
      .from(leadTags)
      .where(and(eq(leadTags.ownerId, userId), eq(leadTags.name, cleanName)))
      .limit(1);
    if (existing) return existing;

    const [created] = await db
      .insert(leadTags)
      .values({
        ownerId: userId,
        name: cleanName,
        color,
      })
      .returning();
    return created;
  } catch (error) {
    wrapDbError('createUserTag', error);
  }
}

export async function deleteUserTag(userId: number, tagId: number) {
  try {
    const [deleted] = await db
      .delete(leadTags)
      .where(and(eq(leadTags.id, tagId), eq(leadTags.ownerId, userId)))
      .returning({ id: leadTags.id });
    return deleted ?? null;
  } catch (error) {
    wrapDbError('deleteUserTag', error);
  }
}

export async function setLeadTags(
  userId: number,
  leadId: number,
  tagIds: number[],
) {
  try {
    const [lead] = await db
      .select({ id: leadRecords.id })
      .from(leadRecords)
      .where(and(eq(leadRecords.id, leadId), eq(leadRecords.ownerId, userId)))
      .limit(1);
    if (!lead) return null;

    let validTagIds: number[] = [];
    if (tagIds.length > 0) {
      const ownedTags = await db
        .select({ id: leadTags.id })
        .from(leadTags)
        .where(
          and(eq(leadTags.ownerId, userId), inArray(leadTags.id, tagIds)),
        );
      validTagIds = ownedTags.map((t) => t.id);
    }

    await db
      .delete(leadTagAssignments)
      .where(eq(leadTagAssignments.leadId, leadId));

    if (validTagIds.length > 0) {
      await db.insert(leadTagAssignments).values(
        validTagIds.map((tagId) => ({
          leadId,
          tagId,
        })),
      );
    }

    return validTagIds;
  } catch (error) {
    wrapDbError('setLeadTags', error);
  }
}

export async function getDetailedSavedLeads(
  userId: number,
  filters: {
    status?: string;
    tagId?: number | null;
    q?: string;
    location?: string;
    industry?: string;
    source?: string;
    followUpOnly?: boolean;
  },
) {
  try {
    const allRows = await loadAllUserBusinessRows(userId);
    const savedRows = allRows.filter((r) => r.leadId !== null);
    if (savedRows.length === 0) return [];

    const leadIds = savedRows.map((r) => r.leadId!);

    const [leadMetaRows, tagAssignments, userTags, notesRows] =
      await Promise.all([
        db
          .select()
          .from(leadRecords)
          .where(
            and(
              eq(leadRecords.ownerId, userId),
              inArray(leadRecords.id, leadIds),
            ),
          ),
        db
          .select()
          .from(leadTagAssignments)
          .where(inArray(leadTagAssignments.leadId, leadIds)),
        db.select().from(leadTags).where(eq(leadTags.ownerId, userId)),
        db
          .select({
            leadId: leadNotes.leadId,
          })
          .from(leadNotes)
          .where(inArray(leadNotes.leadId, leadIds)),
      ]);

    const leadMetaMap = new Map(leadMetaRows.map((l) => [l.id, l]));
    const tagById = new Map(userTags.map((t) => [t.id, t]));
    const tagsByLead = new Map<
      number,
      Array<{ id: number; name: string; color: string }>
    >();

    for (const assign of tagAssignments) {
      const tag = tagById.get(assign.tagId);
      if (!tag) continue;
      const arr = tagsByLead.get(assign.leadId) ?? [];
      arr.push({ id: tag.id, name: tag.name, color: tag.color });
      tagsByLead.set(assign.leadId, arr);
    }

    const noteCountByLead = new Map<number, number>();
    for (const n of notesRows) {
      noteCountByLead.set(n.leadId, (noteCountByLead.get(n.leadId) ?? 0) + 1);
    }

    const enriched = savedRows.map((row) => {
      const meta = leadMetaMap.get(row.leadId!);
      return {
        ...row,
        followUpAt: meta?.followUpAt ? meta.followUpAt.toISOString() : null,
        lastContactedAt: meta?.lastContactedAt
          ? meta.lastContactedAt.toISOString()
          : null,
        tags: tagsByLead.get(row.leadId!) ?? [],
        notesCount: noteCountByLead.get(row.leadId!) ?? 0,
      };
    });

    const q = filters.q?.trim().toLowerCase() ?? '';
    const loc = filters.location?.trim().toLowerCase() ?? '';
    const ind = filters.industry?.trim().toLowerCase() ?? '';
    const src = filters.source?.trim().toLowerCase() ?? '';

    return enriched.filter((item) => {
      if (filters.status && filters.status !== 'all' && item.leadStatus !== filters.status) {
        return false;
      }
      if (
        filters.tagId &&
        !item.tags.some((t) => t.id === filters.tagId)
      ) {
        return false;
      }
      if (filters.followUpOnly && !item.followUpAt) {
        return false;
      }
      if (q) {
        const hay = [
          item.businessName,
          item.branchName,
          item.industry,
          item.email,
          item.phone,
          item.website,
          item.city,
          item.provinceState,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (loc) {
        const locHay = [item.fullAddress, item.city, item.provinceState, item.country]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!locHay.includes(loc)) return false;
      }
      if (ind && !(item.industry ?? '').toLowerCase().includes(ind)) {
        return false;
      }
      if (src && !item.sourceName.toLowerCase().includes(src)) {
        return false;
      }
      return true;
    });
  } catch (error) {
    wrapDbError('getDetailedSavedLeads', error);
  }
}

export interface MappedImportRow {
  businessName: string;
  branchName?: string | null;
  industry?: string | null;
  fullAddress?: string | null;
  streetAddress?: string | null;
  barangayDistrict?: string | null;
  municipality?: string | null;
  city?: string | null;
  provinceState?: string | null;
  country?: string | null;
  postalCode?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  facebookUrl?: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  description?: string | null;
  cmsOrTech?: string | null;
  sourceName?: string | null;
  sourceUrl?: string | null;
}

function findMatchingExisting(
  row: MappedImportRow,
  existingRows: EnrichedBusinessRow[],
): { match: EnrichedBusinessRow; reason: string } | null {
  const rowName = normalizeText(row.businessName);
  const rowCity = normalizeText(row.city || '');
  const rowAddr = normalizeText(row.fullAddress || row.streetAddress || '');
  const rowPhone = row.phone ? digitsOnly(row.phone) : '';
  const rowDomain = row.website ? normalizeDomain(row.website) : null;

  for (const ex of existingRows) {
    const exName = normalizeText(ex.businessName);
    const exCity = normalizeText(ex.city || '');
    const exAddr = normalizeText(ex.fullAddress || ex.streetAddress || '');
    const exPhone = ex.phone ? digitsOnly(ex.phone) : '';

    if (rowAddr && exAddr && rowName === exName && rowAddr === exAddr) {
      return { match: ex, reason: 'Name & Address' };
    }
    if (rowCity && exCity && rowName === exName && rowCity === exCity) {
      return { match: ex, reason: 'Name & City' };
    }
    if (rowPhone.length >= 7 && exPhone === rowPhone && rowName === exName) {
      return { match: ex, reason: 'Name & Phone' };
    }
    if (rowDomain && ex.websiteDomain === rowDomain && rowName === exName) {
      return { match: ex, reason: 'Name & Website' };
    }
  }
  return null;
}

export async function previewSpreadsheetImport(
  userId: number,
  rows: MappedImportRow[],
) {
  try {
    const existingRows = await loadAllUserBusinessRows(userId);
    const seenKeys = new Set<string>();
    const results: Array<{
      index: number;
      businessName: string;
      status: 'new' | 'duplicate_db' | 'duplicate_file';
      reason: string | null;
      existingId: number | null;
    }> = [];

    let newCount = 0;
    let dupDbCount = 0;
    let dupFileCount = 0;

    rows.forEach((row, idx) => {
      const nameKey = normalizeText(row.businessName);
      const locKey = normalizeText(row.fullAddress || row.city || '');
      const fileKey = `${nameKey}::${locKey}`;

      const dbDup = findMatchingExisting(row, existingRows);
      if (dbDup) {
        dupDbCount++;
        results.push({
          index: idx,
          businessName: row.businessName,
          status: 'duplicate_db',
          reason: dbDup.reason,
          existingId: dbDup.match.id,
        });
      } else if (seenKeys.has(fileKey)) {
        dupFileCount++;
        results.push({
          index: idx,
          businessName: row.businessName,
          status: 'duplicate_file',
          reason: 'Duplicate inside file',
          existingId: null,
        });
      } else {
        seenKeys.add(fileKey);
        newCount++;
        results.push({
          index: idx,
          businessName: row.businessName,
          status: 'new',
          reason: null,
          existingId: null,
        });
      }
    });

    return {
      totalRows: rows.length,
      newCount,
      duplicateDbCount: dupDbCount,
      duplicateFileCount: dupFileCount,
      rows: results,
    };
  } catch (error) {
    wrapDbError('previewSpreadsheetImport', error);
  }
}

export async function executeSpreadsheetImport(
  userId: number,
  params: {
    fileName: string;
    fileType: 'csv' | 'xlsx';
    duplicateRule: 'skip' | 'update' | 'keep_both';
    saveAsLeads: boolean;
    columnMapping: Record<string, string>;
    rows: MappedImportRow[];
  },
) {
  try {
    const existingRows = await loadAllUserBusinessRows(userId);
    let importedRows = 0;
    let updatedRows = 0;
    let skippedRows = 0;
    let duplicateRows = 0;
    const errors: string[] = [];

    for (let i = 0; i < params.rows.length; i++) {
      const row = params.rows[i];
      if (!row.businessName?.trim()) {
        skippedRows++;
        continue;
      }

      try {
        const dup = findMatchingExisting(row, existingRows);
        if (dup) {
          duplicateRows++;
          if (params.duplicateRule === 'skip') {
            skippedRows++;
            continue;
          }
          if (params.duplicateRule === 'update') {
            await updateBusinessRecord(userId, dup.match.id, {
              branchName: row.branchName ?? dup.match.branchName,
              industry: row.industry ?? dup.match.industry,
              fullAddress: row.fullAddress ?? dup.match.fullAddress,
              streetAddress: row.streetAddress ?? dup.match.streetAddress,
              barangayDistrict:
                row.barangayDistrict ?? dup.match.barangayDistrict,
              municipality: row.municipality ?? dup.match.municipality,
              city: row.city ?? dup.match.city,
              provinceState: row.provinceState ?? dup.match.provinceState,
              country: row.country ?? dup.match.country,
              postalCode: row.postalCode ?? dup.match.postalCode,
              email: row.email || dup.match.email,
              phone: row.phone || dup.match.phone,
              website: row.website || dup.match.website,
              cmsOrTech: row.cmsOrTech || dup.match.cmsOrTech,
              socialUrl: row.facebookUrl || dup.match.socialUrl,
              description: row.description || dup.match.description,
              rating: row.rating ?? (dup.match.rating ? Number(dup.match.rating) : null),
              reviewCount: row.reviewCount ?? dup.match.reviewCount,
            });
            updatedRows++;
            continue;
          }
        }

        const cleanWebsite = sanitizeUrl(row.website);
        const cleanSocial = sanitizeUrl(row.facebookUrl);
        const cleanSourceUrl = sanitizeUrl(row.sourceUrl);
        const hasEmail = Boolean(row.email?.trim());
        const hasPhone = Boolean(row.phone?.trim());
        const hasLoc = Boolean(
          row.fullAddress?.trim() || row.city?.trim() || row.country?.trim(),
        );

        const [source] = await db
          .insert(dataSources)
          .values({
            ownerId: userId,
            providerKey: 'spreadsheet_import',
            sourceName: row.sourceName?.trim() || `Import: ${params.fileName}`,
            sourceUrl: cleanSourceUrl,
            recordType: 'business',
          })
          .returning();

        const [created] = await db
          .insert(businesses)
          .values({
            ownerId: userId,
            businessName: row.businessName.trim(),
            normalizedName: normalizeText(row.businessName),
            branchName: row.branchName?.trim() || null,
            industry: row.industry?.trim() || null,
            description: row.description?.trim() || null,
            rating:
              typeof row.rating === 'number' && !Number.isNaN(row.rating)
                ? row.rating.toFixed(2)
                : null,
            reviewCount:
              typeof row.reviewCount === 'number' &&
              Number.isInteger(row.reviewCount)
                ? row.reviewCount
                : null,
            dataQualityStatus:
              hasEmail && hasPhone && hasLoc && cleanWebsite
                ? 'complete'
                : 'incomplete',
            primarySourceId: source.id,
          })
          .returning();

        if (hasLoc || row.provinceState?.trim() || row.postalCode?.trim()) {
          await db.insert(businessLocations).values({
            businessId: created.id,
            fullAddress: row.fullAddress?.trim() || null,
            streetAddress: row.streetAddress?.trim() || null,
            barangayDistrict: row.barangayDistrict?.trim() || null,
            municipality: row.municipality?.trim() || null,
            city: row.city?.trim() || null,
            provinceState: row.provinceState?.trim() || null,
            country: row.country?.trim() || null,
            postalCode: row.postalCode?.trim() || null,
            isPrimary: true,
            verificationStatus: 'not_checked',
            sourceId: source.id,
          });
        }

        if (hasEmail && row.email) {
          await db.insert(businessContacts).values({
            businessId: created.id,
            contactType: 'email',
            value: row.email.trim(),
            normalizedValue: normalizeText(row.email),
            isPrimary: true,
            verificationStatus: 'not_checked',
            sourceId: source.id,
          });
        }

        if (hasPhone && row.phone) {
          await db.insert(businessContacts).values({
            businessId: created.id,
            contactType: 'phone',
            value: row.phone.trim(),
            normalizedValue: row.phone.replace(/[^\d+]/g, ''),
            isPrimary: true,
            verificationStatus: 'not_checked',
            sourceId: source.id,
          });
        }

        await db.insert(businessWebsites).values({
          businessId: created.id,
          url: cleanWebsite,
          normalizedDomain: cleanWebsite ? normalizeDomain(cleanWebsite) : null,
          status: cleanWebsite ? 'needs_verification' : 'no_website_found',
          cmsOrTech: row.cmsOrTech?.trim() || null,
          isPrimary: true,
          sourceId: source.id,
        });

        if (cleanSocial) {
          await db.insert(socialMediaAccounts).values({
            businessId: created.id,
            platform: cleanSocial.toLowerCase().includes('instagram')
              ? 'instagram'
              : cleanSocial.toLowerCase().includes('linkedin')
                ? 'linkedin'
                : 'facebook',
            url: cleanSocial,
            verificationStatus: 'not_checked',
            sourceId: source.id,
          });
        }

        if (params.saveAsLeads) {
          await db.insert(leadRecords).values({
            ownerId: userId,
            businessId: created.id,
            status: 'new',
            opportunityLevel: cleanWebsite ? 'not_checked' : 'high',
          });
        }

        importedRows++;
      } catch (rowErr) {
        errors.push(
          `Row ${i + 1}: ${rowErr instanceof Error ? rowErr.message : 'Insert error'}`,
        );
        skippedRows++;
      }
    }

    const importStatus =
      errors.length === 0
        ? 'completed'
        : importedRows + updatedRows > 0
          ? 'partial'
          : 'failed';

    const [importLog] = await db
      .insert(spreadsheetImports)
      .values({
        ownerId: userId,
        fileName: params.fileName.slice(0, 200),
        fileType: params.fileType,
        totalRows: params.rows.length,
        importedRows,
        updatedRows,
        skippedRows,
        duplicateRows,
        status: importStatus,
        columnMappingJson: params.columnMapping,
        errorSummary: errors.length > 0 ? errors.slice(0, 10).join('; ') : null,
      })
      .returning();

    return {
      importLog,
      importedRows,
      updatedRows,
      skippedRows,
      duplicateRows,
      errors: errors.slice(0, 10),
    };
  } catch (error) {
    wrapDbError('executeSpreadsheetImport', error);
  }
}

export async function getExportableBusinesses(
  userId: number,
  options: { businessIds?: number[]; savedLeadsOnly?: boolean },
) {
  try {
    const allRows = await loadAllUserBusinessRows(userId);
    let rows = allRows;
    if (options.businessIds && options.businessIds.length > 0) {
      const idSet = new Set(options.businessIds);
      rows = rows.filter((r) => idSet.has(r.id));
    } else if (options.savedLeadsOnly) {
      rows = rows.filter((r) => r.leadId !== null);
    }
    return rows.sort((a, b) => a.businessName.localeCompare(b.businessName));
  } catch (error) {
    wrapDbError('getExportableBusinesses', error);
  }
}

export { desc };
