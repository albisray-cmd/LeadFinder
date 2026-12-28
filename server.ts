import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import { adminActivityLogs, users } from './src/db/schema.ts';
import {
  DESIGNATED_MASTER_ADMINS,
  RESERVED_USERNAMES,
  ensureMasterAdminAccounts,
  getEffectiveRole,
  getPendingMasterAdminSetupUsernames,
  hashPassword,
  isValidUsername,
  signLocalSessionToken,
  verifyPassword,
} from './src/lib/localAuth.ts';
import {
  requireAdminOrMaster,
  requireAuth,
  requireMasterAdmin,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  addLeadNote,
  createBusinessRecord,
  deleteBusinessRecord,
  getApiProvidersForUser,
  getApiUsageLogsList,
  getDashboardStats,
  getEnrichmentHistoryList,
  getImportHistoryList,
  getLeadNotes,
  getOrCreateUser,
  getSearchHistoryList,
  getWebsiteAnalysesList,
  listBusinessesAndLeads,
  recordSearchHistory,
  updateApiProviderSettings,
  updateLeadStatus,
  updateUserSettings,
} from './src/db/repository.ts';
import {
  getDuplicateGroups,
  linkParentCompany,
  saveBusinessAsLead,
  searchBusinessesAdvanced,
} from './src/db/search.ts';
import {
  bulkUpdateLeadStatus,
  createUserTag,
  deleteUserTag,
  executeSpreadsheetImport,
  getDetailedSavedLeads,
  getExportableBusinesses,
  listUserTags,
  previewSpreadsheetImport,
  setLeadTags,
  updateBusinessRecord,
  updateLeadMetadata,
} from './src/db/management.ts';
import {
  enrichBusinessRecords,
  getEnrichmentCandidates,
  runExternalDiscovery,
  saveSingleExternalBusiness,
  searchExternalProvidersLive,
  searchGeoapifyLive,
  testAndRecordProvider,
} from './src/server/providers/orchestrator.ts';
import type { EnrichableField } from './src/server/providers/types.ts';
import {
  analyzeBusinessWebsites,
  getWebsiteAnalysisCandidates,
} from './src/server/websiteAnalyzer.ts';
import { getUnifiedLocationSuggestions } from './src/server/locations.ts';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));

const leadStatusSchema = z.enum([
  'new',
  'unreviewed',
  'qualified',
  'contacted',
  'follow_up',
  'converted',
  'not_interested',
]);

const createBusinessSchema = z.object({
  businessName: z.string().trim().min(1).max(200),
  branchName: z.string().trim().max(120).optional().nullable(),
  parentCompanyId: z.number().int().positive().optional().nullable(),
  industry: z.string().trim().max(120).optional().nullable(),
  businessStatus: z
    .enum(['active', 'temporarily_closed', 'permanently_closed', 'unknown'])
    .optional()
    .nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  productsServices: z.string().trim().max(1000).optional().nullable(),
  operatingHours: z.string().trim().max(400).optional().nullable(),
  rating: z.number().min(0).max(5).optional().nullable(),
  reviewCount: z.number().int().min(0).max(10000000).optional().nullable(),
  fullAddress: z.string().trim().max(400).optional().nullable(),
  streetAddress: z.string().trim().max(240).optional().nullable(),
  barangayDistrict: z.string().trim().max(120).optional().nullable(),
  municipality: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
  provinceState: z.string().trim().max(120).optional().nullable(),
  country: z.string().trim().max(120).optional().nullable(),
  postalCode: z.string().trim().max(30).optional().nullable(),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
  email: z.string().trim().email().max(200).optional().or(z.literal('')).nullable(),
  phone: z.string().trim().max(60).optional().nullable(),
  website: z.string().trim().max(400).optional().nullable(),
  websiteStatus: z
    .enum(['has_website', 'no_website_found', 'needs_verification', 'unavailable'])
    .optional()
    .nullable(),
  cmsOrTech: z.string().trim().max(120).optional().nullable(),
  facebookUrl: z.string().trim().max(400).optional().nullable(),
  leadStatus: leadStatusSchema.optional(),
  sourceName: z.string().trim().max(120).optional().nullable(),
  sourceUrl: z.string().trim().max(400).optional().nullable(),
  saveAsLead: z.boolean().optional(),
});

const booleanFilterSchema = z.enum(['any', 'yes', 'no']).default('any');

const advancedSearchSchema = z.object({
  queryMode: z
    .enum(['all', 'name', 'industry', 'location', 'contact', 'advanced'])
    .default('all'),
  logic: z.enum(['AND', 'OR']).default('AND'),
  q: z.string().max(240).optional(),
  businessName: z.string().max(200).optional(),
  industry: z.string().max(120).optional(),
  businessStatus: z.string().max(40).default('all'),
  country: z.string().max(120).optional(),
  provinceState: z.string().max(120).optional(),
  city: z.string().max(120).optional(),
  municipality: z.string().max(120).optional(),
  barangayDistrict: z.string().max(120).optional(),
  streetAddress: z.string().max(240).optional(),
  postalCode: z.string().max(30).optional(),
  radiusKm: z.number().min(0).max(5000).optional().nullable(),
  centerLat: z.number().min(-90).max(90).optional().nullable(),
  centerLng: z.number().min(-180).max(180).optional().nullable(),
  contactQuery: z.string().max(200).optional(),
  hasEmail: booleanFilterSchema,
  hasProfessionalEmail: booleanFilterSchema,
  hasPhone: booleanFilterSchema,
  hasWebsite: booleanFilterSchema,
  hasSocial: booleanFilterSchema,
  websiteCondition: z.string().max(40).default('all'),
  cmsTech: z.string().max(120).optional(),
  leadStatus: z.string().max(40).default('all'),
  dataQuality: z.string().max(40).default('all'),
  sortBy: z
    .enum([
      'businessName',
      'industry',
      'city',
      'provinceState',
      'country',
      'rating',
      'createdAt',
      'dataQuality',
      'leadStatus',
    ])
    .default('createdAt'),
  sortDir: z.enum(['asc', 'desc']).default('desc'),
  page: z.number().int().min(1).default(1),
  pageSize: z.number().int().min(1).max(100).default(20),
  recordHistory: z.boolean().optional(),
});

const updateSettingsSchema = z.object({
  displayName: z.string().trim().max(120).optional().nullable(),
  companyName: z.string().trim().max(160).optional().nullable(),
  themePreference: z.enum(['dark', 'light']).optional(),
});

const updateProviderSchema = z.object({
  isEnabled: z.boolean().optional(),
  dailyLimit: z.number().int().min(1).max(100000).optional(),
  monthlyLimit: z.number().int().min(1).max(1000000).optional(),
  cacheTtlHours: z.number().int().min(1).max(720).optional(),
});

const noteSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

function sanitizeUser(u: typeof users.$inferSelect) {
  return {
    id: u.id,
    uid: u.uid,
    username: u.username ?? null,
    email: u.email,
    displayName: u.displayName ?? null,
    photoUrl: u.photoUrl ?? null,
    role: u.role,
    effectiveRole: getEffectiveRole(u),
    accountStatus: (u.accountStatus === 'suspended' ? 'suspended' : 'active') as
      | 'active'
      | 'suspended',
    isDesignatedMasterAdmin: Boolean(u.isDesignatedMasterAdmin),
    companyName: u.companyName ?? null,
    themePreference: (u.themePreference === 'light' ? 'light' : 'dark') as
      | 'dark'
      | 'light',
    lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    createdAt: u.createdAt.toISOString(),
  };
}

async function resolveUser(req: AuthRequest) {
  if (req.dbUser) {
    return req.dbUser;
  }
  const uid = req.user!.uid;
  const email = req.user!.email ?? '';
  const displayName =
    typeof req.user!.name === 'string' ? req.user!.name : null;
  const photoUrl =
    typeof req.user!.picture === 'string' ? req.user!.picture : null;
  return getOrCreateUser({ uid, email, displayName, photoUrl });
}

async function logAdminActivity(params: {
  actorUserId: number;
  actorUsername: string;
  targetUserId?: number | null;
  targetUsername?: string | null;
  action: string;
  previousRole?: string | null;
  newRole?: string | null;
  details?: string | null;
}) {
  await db.insert(adminActivityLogs).values({
    actorUserId: params.actorUserId,
    actorUsername: params.actorUsername,
    targetUserId: params.targetUserId ?? null,
    targetUsername: params.targetUsername ?? null,
    action: params.action,
    previousRole: params.previousRole ?? null,
    newRole: params.newRole ?? null,
    details: params.details ? params.details.slice(0, 500) : null,
  });
}

// Public health endpoint
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// Check whether designated Master Admin accounts still need initial password setup
app.get('/api/auth/master-admin-setup-status', async (_req, res) => {
  try {
    const pendingUsernames = await getPendingMasterAdminSetupUsernames();
    res.json({ pendingUsernames });
  } catch (error) {
    console.error('GET /api/auth/master-admin-setup-status failed:', error);
    res.status(500).json({ error: 'Failed to check setup status.' });
  }
});

// One-time secure password setup for designated Master Admin accounts (when env password unset)
app.post('/api/auth/claim-master-admin', async (req, res) => {
  try {
    const parsed = z
      .object({
        username: z.enum(['zernyaj', 'just_in']),
        password: z.string().min(10).max(128),
        displayName: z.string().trim().min(1).max(120).optional(),
        email: z.string().trim().email().max(200).optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'Choose zernyaj or just_in and provide a password of at least 10 characters.',
      });
      return;
    }

    await ensureMasterAdminAccounts();
    const def = DESIGNATED_MASTER_ADMINS.find(
      (m) => m.username === parsed.data.username,
    );
    if (!def) {
      res.status(400).json({ error: 'Invalid designated Master Admin username.' });
      return;
    }
    if (process.env[def.envPasswordVar]?.trim()) {
      res.status(403).json({
        error: 'This Master Admin password is managed via server environment secrets.',
      });
      return;
    }

    const [existing] = await db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.username})`, def.username.toLowerCase()))
      .limit(1);

    if (!existing) {
      res.status(404).json({ error: 'Master Admin account not initialized.' });
      return;
    }
    if (existing.passwordHash) {
      res.status(409).json({
        error: 'Initial password has already been configured for this account. Please sign in.',
      });
      return;
    }

    const passwordHash = hashPassword(parsed.data.password);
    const [updated] = await db
      .update(users)
      .set({
        passwordHash,
        displayName: parsed.data.displayName || existing.displayName,
        email: parsed.data.email ? parsed.data.email.toLowerCase() : existing.email,
        role: 'master_admin',
        isDesignatedMasterAdmin: true,
        accountStatus: 'active',
        lastLoginAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, existing.id), isNull(users.passwordHash)))
      .returning();

    if (!updated) {
      res.status(409).json({
        error: 'Initial password has already been configured for this account.',
      });
      return;
    }

    await logAdminActivity({
      actorUserId: updated.id,
      actorUsername: updated.username || def.username,
      targetUserId: updated.id,
      targetUsername: updated.username || def.username,
      action: 'master_admin_setup',
      previousRole: 'master_admin',
      newRole: 'master_admin',
      details: 'Configured initial Master Admin password.',
    });

    const token = signLocalSessionToken({
      uid: updated.uid,
      userId: updated.id,
      username: updated.username,
      role: 'master_admin',
    });

    res.status(200).json({ token, user: sanitizeUser(updated) });
  } catch (error) {
    console.error('POST /api/auth/claim-master-admin failed:', error);
    res.status(500).json({ error: 'Unable to complete Master Admin setup.' });
  }
});

// Public user registration — strictly forces role = 'user' and blocks reserved usernames
app.post('/api/auth/register', async (req, res) => {
  try {
    const parsed = z
      .object({
        fullName: z.string().trim().min(2).max(120),
        username: z.string().trim().min(3).max(32),
        email: z.string().trim().email().max(200),
        password: z.string().min(8).max(128),
      })
      .safeParse(req.body ?? {});

    if (!parsed.success) {
      res.status(400).json({
        error: 'Enter your full name, a valid username (3–32 chars), email, and password (min 8 chars).',
      });
      return;
    }

    const cleanUsername = parsed.data.username.trim();
    const cleanEmail = parsed.data.email.trim().toLowerCase();

    if (!isValidUsername(cleanUsername)) {
      res.status(400).json({
        error: 'Username may only contain letters, numbers, underscores, dots, and hyphens.',
      });
      return;
    }

    if (RESERVED_USERNAMES.has(cleanUsername.toLowerCase())) {
      res.status(403).json({
        error: 'That username is reserved and cannot be registered.',
      });
      return;
    }

    const [dup] = await db
      .select({ id: users.id, username: users.username, email: users.email })
      .from(users)
      .where(
        or(
          eq(sql`lower(${users.username})`, cleanUsername.toLowerCase()),
          eq(sql`lower(${users.email})`, cleanEmail),
        ),
      )
      .limit(1);

    if (dup) {
      res.status(409).json({
        error:
          dup.username?.toLowerCase() === cleanUsername.toLowerCase()
            ? 'Username is already taken.'
            : 'An account with this email already exists.',
      });
      return;
    }

    const uid = `local:${crypto.randomUUID()}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        username: cleanUsername,
        email: cleanEmail,
        displayName: parsed.data.fullName,
        passwordHash: hashPassword(parsed.data.password),
        role: 'user',
        accountStatus: 'active',
        isDesignatedMasterAdmin: false,
        lastLoginAt: new Date(),
        themePreference: 'dark',
      })
      .returning();

    const token = signLocalSessionToken({
      uid: created.uid,
      userId: created.id,
      username: created.username,
      role: 'user',
    });

    res.status(201).json({ token, user: sanitizeUser(created) });
  } catch (error) {
    console.error('POST /api/auth/register failed:', error);
    res.status(500).json({ error: 'Unable to create account.' });
  }
});

// Username or email + password sign-in
app.post('/api/auth/login', async (req, res) => {
  try {
    const parsed = z
      .object({
        identifier: z.string().trim().min(1).max(200),
        password: z.string().min(1).max(128),
      })
      .safeParse(req.body ?? {});

    if (!parsed.success) {
      res.status(400).json({ error: 'Enter both username/email and password.' });
      return;
    }

    await ensureMasterAdminAccounts();
    const idLower = parsed.data.identifier.trim().toLowerCase();

    const [found] = await db
      .select()
      .from(users)
      .where(
        or(
          eq(sql`lower(${users.username})`, idLower),
          eq(sql`lower(${users.email})`, idLower),
        ),
      )
      .limit(1);

    if (!found || !verifyPassword(parsed.data.password, found.passwordHash)) {
      res.status(401).json({ error: 'Invalid username/email or password.' });
      return;
    }

    if (found.accountStatus === 'suspended' && !found.isDesignatedMasterAdmin) {
      res.status(403).json({
        error: 'This account is suspended. Contact a Master Admin for assistance.',
      });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(users.id, found.id))
      .returning();

    const effectiveRole = getEffectiveRole(updated);
    const token = signLocalSessionToken({
      uid: updated.uid,
      userId: updated.id,
      username: updated.username,
      role: effectiveRole,
    });

    res.json({ token, user: sanitizeUser(updated) });
  } catch (error) {
    console.error('POST /api/auth/login failed:', error);
    res.status(500).json({ error: 'Unable to sign in.' });
  }
});

// Current authenticated user profile
app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    res.json({ user: sanitizeUser(user) });
  } catch (error) {
    console.error('GET /api/me failed:', error);
    res.status(500).json({ error: 'Failed to load user profile.' });
  }
});

// Update user profile / theme preference
app.patch('/api/me/settings', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = updateSettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid settings input.' });
      return;
    }
    const user = await resolveUser(req);
    const updated = await updateUserSettings(user.id, parsed.data);
    res.json({ user: sanitizeUser(updated) });
  } catch (error) {
    console.error('PATCH /api/me/settings failed:', error);
    res.status(500).json({ error: 'Failed to update settings.' });
  }
});

// Dashboard stats from real PostgreSQL records
app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const stats = await getDashboardStats(user.id);
    res.json(stats);
  } catch (error) {
    console.error('GET /api/dashboard failed:', error);
    res.status(500).json({ error: 'Failed to load dashboard statistics.' });
  }
});

// Search existing database records (Phase 1 DB foundation)
app.get('/api/businesses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const queryText = typeof req.query.q === 'string' ? req.query.q : '';
    const industry =
      typeof req.query.industry === 'string' ? req.query.industry : '';
    const city = typeof req.query.city === 'string' ? req.query.city : '';
    const provinceState =
      typeof req.query.provinceState === 'string'
        ? req.query.provinceState
        : '';
    const country =
      typeof req.query.country === 'string' ? req.query.country : '';
    const leadStatus =
      typeof req.query.status === 'string' ? req.query.status : 'all';
    const savedOnly = req.query.savedOnly === 'true';
    const recordSearch = req.query.recordSearch === 'true';

    const items = await listBusinessesAndLeads(user.id, {
      query: queryText,
      industry,
      city,
      provinceState,
      country,
      leadStatus,
      savedOnly,
      limit: 50,
    });

    if (
      recordSearch &&
      (queryText.trim() ||
        industry.trim() ||
        city.trim() ||
        provinceState.trim() ||
        country.trim())
    ) {
      await recordSearchHistory(user.id, {
        queryMode: 'database',
        searchQuery: queryText.trim() || null,
        industry: industry.trim() || null,
        city: city.trim() || null,
        provinceState: provinceState.trim() || null,
        country: country.trim() || null,
        resultCount: items.length,
      });
    }

    res.json({ items, total: items.length });
  } catch (error) {
    console.error('GET /api/businesses failed:', error);
    res.status(500).json({ error: 'Failed to search business records.' });
  }
});

// Create a real business/lead record
app.post('/api/businesses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = createBusinessSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Please check the business fields and enter a valid name and optional email.',
      });
      return;
    }
    const user = await resolveUser(req);
    const created = await createBusinessRecord(user.id, parsed.data);
    res.status(201).json({ business: created });
  } catch (error) {
    console.error('POST /api/businesses failed:', error);
    res.status(500).json({ error: 'Failed to save business record.' });
  }
});

// Phase 2 Advanced Search (AND/OR logic, contact search, radius, sorting, pagination, duplicate detection)
app.post('/api/search', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = advancedSearchSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid search filters.' });
      return;
    }
    const user = await resolveUser(req);
    const result = await searchBusinessesAdvanced(user.id, parsed.data);
    res.json(result);
  } catch (error) {
    console.error('POST /api/search failed:', error);
    res.status(500).json({ error: 'Failed to execute business search.' });
  }
});

// Duplicate detection overview
app.get('/api/businesses/duplicates', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const groups = await getDuplicateGroups(user.id);
    res.json({ groups });
  } catch (error) {
    console.error('GET /api/businesses/duplicates failed:', error);
    res.status(500).json({ error: 'Failed to analyze duplicate records.' });
  }
});

// Save a discovered business record as a CRM lead
app.post('/api/businesses/:id/lead', requireAuth, async (req: AuthRequest, res) => {
  try {
    const businessId = Number(req.params.id);
    if (!Number.isInteger(businessId) || businessId <= 0) {
      res.status(400).json({ error: 'Invalid business ID.' });
      return;
    }
    const statusParsed = z
      .object({ status: leadStatusSchema.optional() })
      .safeParse(req.body ?? {});
    const user = await resolveUser(req);
    const lead = await saveBusinessAsLead(
      user.id,
      businessId,
      statusParsed.success ? statusParsed.data.status : 'new',
    );
    if (!lead) {
      res.status(404).json({ error: 'Business not found.' });
      return;
    }
    res.status(201).json({ lead });
  } catch (error) {
    console.error('POST /api/businesses/:id/lead failed:', error);
    res.status(500).json({ error: 'Failed to save lead.' });
  }
});

// Link or unlink a physical branch to a parent company
app.patch('/api/businesses/:id/parent', requireAuth, async (req: AuthRequest, res) => {
  try {
    const businessId = Number(req.params.id);
    if (!Number.isInteger(businessId) || businessId <= 0) {
      res.status(400).json({ error: 'Invalid business ID.' });
      return;
    }
    const parsed = z
      .object({ parentCompanyId: z.number().int().positive().nullable() })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid parent company ID.' });
      return;
    }
    if (parsed.data.parentCompanyId === businessId) {
      res.status(400).json({ error: 'A business cannot be linked to itself.' });
      return;
    }
    const user = await resolveUser(req);
    const updated = await linkParentCompany(
      user.id,
      businessId,
      parsed.data.parentCompanyId,
    );
    if (!updated) {
      res.status(404).json({ error: 'Business or parent company not found.' });
      return;
    }
    res.json({ business: updated });
  } catch (error) {
    console.error('PATCH /api/businesses/:id/parent failed:', error);
    res.status(500).json({ error: 'Failed to update parent company link.' });
  }
});

// Phase 3: Edit an existing business record
const updateBusinessSchema = z.object({
  businessName: z.string().trim().min(1).max(200).optional(),
  branchName: z.string().trim().max(120).optional().nullable(),
  industry: z.string().trim().max(120).optional().nullable(),
  businessStatus: z
    .enum(['active', 'temporarily_closed', 'permanently_closed', 'unknown'])
    .optional()
    .nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  productsServices: z.string().trim().max(1000).optional().nullable(),
  operatingHours: z.string().trim().max(400).optional().nullable(),
  rating: z.number().min(0).max(5).optional().nullable(),
  reviewCount: z.number().int().min(0).max(10000000).optional().nullable(),
  fullAddress: z.string().trim().max(400).optional().nullable(),
  streetAddress: z.string().trim().max(240).optional().nullable(),
  barangayDistrict: z.string().trim().max(120).optional().nullable(),
  municipality: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
  provinceState: z.string().trim().max(120).optional().nullable(),
  country: z.string().trim().max(120).optional().nullable(),
  postalCode: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().email().max(200).optional().or(z.literal('')).nullable(),
  phone: z.string().trim().max(60).optional().nullable(),
  website: z.string().trim().max(400).optional().nullable(),
  websiteStatus: z
    .enum(['has_website', 'no_website_found', 'needs_verification', 'unavailable'])
    .optional()
    .nullable(),
  cmsOrTech: z.string().trim().max(120).optional().nullable(),
  socialUrl: z.string().trim().max(400).optional().nullable(),
});

app.patch('/api/businesses/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid business ID.' });
      return;
    }
    const parsed = updateBusinessSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Please check the edited business fields.' });
      return;
    }
    const user = await resolveUser(req);
    const updated = await updateBusinessRecord(user.id, id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Business record not found.' });
      return;
    }
    res.json({ business: updated });
  } catch (error) {
    console.error('PATCH /api/businesses/:id failed:', error);
    res.status(500).json({ error: 'Failed to update business record.' });
  }
});

// Phase 3: Detailed saved leads with tags, follow-up reminders, and filters
app.get('/api/leads', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const tagIdRaw = typeof req.query.tagId === 'string' ? Number(req.query.tagId) : null;
    const tagId = tagIdRaw && Number.isInteger(tagIdRaw) ? tagIdRaw : null;
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const location = typeof req.query.location === 'string' ? req.query.location : '';
    const industry = typeof req.query.industry === 'string' ? req.query.industry : '';
    const source = typeof req.query.source === 'string' ? req.query.source : '';
    const followUpOnly = req.query.followUpOnly === 'true';

    const items = await getDetailedSavedLeads(user.id, {
      status,
      tagId,
      q,
      location,
      industry,
      source,
      followUpOnly,
    });
    res.json({ items, total: items.length });
  } catch (error) {
    console.error('GET /api/leads failed:', error);
    res.status(500).json({ error: 'Failed to load saved leads.' });
  }
});

app.patch('/api/leads/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const leadId = Number(req.params.id);
    if (!Number.isInteger(leadId) || leadId <= 0) {
      res.status(400).json({ error: 'Invalid lead ID.' });
      return;
    }
    const parsed = z
      .object({
        status: leadStatusSchema.optional(),
        followUpAt: z.string().max(60).optional().nullable(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid lead update payload.' });
      return;
    }
    const user = await resolveUser(req);
    const updated = await updateLeadMetadata(user.id, leadId, parsed.data);
    if (!updated) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    res.json({ lead: updated });
  } catch (error) {
    console.error('PATCH /api/leads/:id failed:', error);
    res.status(500).json({ error: 'Failed to update lead.' });
  }
});

app.post('/api/leads/bulk-status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        leadIds: z.array(z.number().int().positive()).min(1).max(200),
        status: leadStatusSchema,
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid bulk status payload.' });
      return;
    }
    const user = await resolveUser(req);
    const count = await bulkUpdateLeadStatus(
      user.id,
      parsed.data.leadIds,
      parsed.data.status,
    );
    res.json({ updatedCount: count });
  } catch (error) {
    console.error('POST /api/leads/bulk-status failed:', error);
    res.status(500).json({ error: 'Failed to bulk update leads.' });
  }
});

app.put('/api/leads/:id/tags', requireAuth, async (req: AuthRequest, res) => {
  try {
    const leadId = Number(req.params.id);
    if (!Number.isInteger(leadId) || leadId <= 0) {
      res.status(400).json({ error: 'Invalid lead ID.' });
      return;
    }
    const parsed = z
      .object({ tagIds: z.array(z.number().int().positive()).max(50) })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid tag IDs.' });
      return;
    }
    const user = await resolveUser(req);
    const updatedTagIds = await setLeadTags(user.id, leadId, parsed.data.tagIds);
    if (!updatedTagIds) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    res.json({ tagIds: updatedTagIds });
  } catch (error) {
    console.error('PUT /api/leads/:id/tags failed:', error);
    res.status(500).json({ error: 'Failed to update lead tags.' });
  }
});

// Phase 3: Tags CRUD
app.get('/api/tags', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const tags = await listUserTags(user.id);
    res.json({ tags });
  } catch (error) {
    console.error('GET /api/tags failed:', error);
    res.status(500).json({ error: 'Failed to load tags.' });
  }
});

app.post('/api/tags', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        name: z.string().trim().min(1).max(60),
        color: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid tag name is required.' });
      return;
    }
    const user = await resolveUser(req);
    const tag = await createUserTag(user.id, parsed.data.name, parsed.data.color);
    res.status(201).json({ tag });
  } catch (error) {
    console.error('POST /api/tags failed:', error);
    res.status(500).json({ error: 'Failed to create tag.' });
  }
});

app.delete('/api/tags/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const tagId = Number(req.params.id);
    if (!Number.isInteger(tagId) || tagId <= 0) {
      res.status(400).json({ error: 'Invalid tag ID.' });
      return;
    }
    const user = await resolveUser(req);
    const deleted = await deleteUserTag(user.id, tagId);
    if (!deleted) {
      res.status(404).json({ error: 'Tag not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (error) {
    console.error('DELETE /api/tags/:id failed:', error);
    res.status(500).json({ error: 'Failed to delete tag.' });
  }
});

// Phase 3: Spreadsheet duplicate preview, import execution, and export
const importRowSchema = z.object({
  businessName: z.string().trim().max(200),
  branchName: z.string().trim().max(120).optional().nullable(),
  industry: z.string().trim().max(120).optional().nullable(),
  fullAddress: z.string().trim().max(400).optional().nullable(),
  streetAddress: z.string().trim().max(240).optional().nullable(),
  barangayDistrict: z.string().trim().max(120).optional().nullable(),
  municipality: z.string().trim().max(120).optional().nullable(),
  city: z.string().trim().max(120).optional().nullable(),
  provinceState: z.string().trim().max(120).optional().nullable(),
  country: z.string().trim().max(120).optional().nullable(),
  postalCode: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().max(200).optional().nullable(),
  phone: z.string().trim().max(60).optional().nullable(),
  website: z.string().trim().max(400).optional().nullable(),
  facebookUrl: z.string().trim().max(400).optional().nullable(),
  rating: z.number().min(0).max(5).optional().nullable(),
  reviewCount: z.number().int().min(0).optional().nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
  cmsOrTech: z.string().trim().max(120).optional().nullable(),
  sourceName: z.string().trim().max(160).optional().nullable(),
  sourceUrl: z.string().trim().max(400).optional().nullable(),
});

app.post('/api/imports/preview', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({ rows: z.array(importRowSchema).min(1).max(2000) })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid spreadsheet preview rows.' });
      return;
    }
    const user = await resolveUser(req);
    const preview = await previewSpreadsheetImport(user.id, parsed.data.rows);
    res.json(preview);
  } catch (error) {
    console.error('POST /api/imports/preview failed:', error);
    res.status(500).json({ error: 'Failed to preview duplicates.' });
  }
});

app.post('/api/imports/execute', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        fileName: z.string().trim().min(1).max(200),
        fileType: z.enum(['csv', 'xlsx']),
        duplicateRule: z.enum(['skip', 'update', 'keep_both']).default('skip'),
        saveAsLeads: z.boolean().default(true),
        columnMapping: z.record(z.string(), z.string()),
        rows: z.array(importRowSchema).min(1).max(2000),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid spreadsheet import payload.' });
      return;
    }
    const user = await resolveUser(req);
    const result = await executeSpreadsheetImport(user.id, parsed.data);
    res.status(201).json(result);
  } catch (error) {
    console.error('POST /api/imports/execute failed:', error);
    res.status(500).json({ error: 'Failed to import spreadsheet rows.' });
  }
});

app.post('/api/export', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        businessIds: z.array(z.number().int().positive()).max(2000).optional(),
        savedLeadsOnly: z.boolean().optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid export request.' });
      return;
    }
    const user = await resolveUser(req);
    const items = await getExportableBusinesses(user.id, parsed.data);
    res.json({ items, total: items.length });
  } catch (error) {
    console.error('POST /api/export failed:', error);
    res.status(500).json({ error: 'Failed to prepare export.' });
  }
});

// Delete a business record
app.delete('/api/businesses/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid business ID.' });
      return;
    }
    const user = await resolveUser(req);
    const deleted = await deleteBusinessRecord(user.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'Business record not found.' });
      return;
    }
    res.json({ deletedId: deleted.id });
  } catch (error) {
    console.error('DELETE /api/businesses/:id failed:', error);
    res.status(500).json({ error: 'Failed to delete business record.' });
  }
});

// Update lead status
app.patch('/api/leads/:id/status', requireAuth, async (req: AuthRequest, res) => {
  try {
    const leadId = Number(req.params.id);
    if (!Number.isInteger(leadId) || leadId <= 0) {
      res.status(400).json({ error: 'Invalid lead ID.' });
      return;
    }
    const parsed = z.object({ status: leadStatusSchema }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid lead status.' });
      return;
    }
    const user = await resolveUser(req);
    const updated = await updateLeadStatus(user.id, leadId, parsed.data.status);
    if (!updated) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    res.json({ lead: updated });
  } catch (error) {
    console.error('PATCH /api/leads/:id/status failed:', error);
    res.status(500).json({ error: 'Failed to update lead status.' });
  }
});

// Notes on a lead
app.get('/api/leads/:id/notes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const leadId = Number(req.params.id);
    if (!Number.isInteger(leadId) || leadId <= 0) {
      res.status(400).json({ error: 'Invalid lead ID.' });
      return;
    }
    const user = await resolveUser(req);
    const notes = await getLeadNotes(user.id, leadId);
    res.json({ notes });
  } catch (error) {
    console.error('GET /api/leads/:id/notes failed:', error);
    res.status(500).json({ error: 'Failed to load lead notes.' });
  }
});

app.post('/api/leads/:id/notes', requireAuth, async (req: AuthRequest, res) => {
  try {
    const leadId = Number(req.params.id);
    if (!Number.isInteger(leadId) || leadId <= 0) {
      res.status(400).json({ error: 'Invalid lead ID.' });
      return;
    }
    const parsed = noteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Note content is required.' });
      return;
    }
    const user = await resolveUser(req);
    const note = await addLeadNote(user.id, leadId, parsed.data.content);
    if (!note) {
      res.status(404).json({ error: 'Lead not found.' });
      return;
    }
    res.status(201).json({ note });
  } catch (error) {
    console.error('POST /api/leads/:id/notes failed:', error);
    res.status(500).json({ error: 'Failed to save note.' });
  }
});

// History & logs endpoints
app.get('/api/history/searches', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const items = await getSearchHistoryList(user.id);
    res.json({ items });
  } catch (error) {
    console.error('GET /api/history/searches failed:', error);
    res.status(500).json({ error: 'Failed to load search history.' });
  }
});

app.get('/api/imports', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const items = await getImportHistoryList(user.id);
    res.json({ items });
  } catch (error) {
    console.error('GET /api/imports failed:', error);
    res.status(500).json({ error: 'Failed to load import history.' });
  }
});

app.get('/api/enrichments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const items = await getEnrichmentHistoryList(user.id);
    res.json({ items });
  } catch (error) {
    console.error('GET /api/enrichments failed:', error);
    res.status(500).json({ error: 'Failed to load enrichment history.' });
  }
});

// Phase 4: Candidates missing fields for selective enrichment
const enrichableFieldSchema = z.enum([
  'email',
  'phone',
  'website',
  'social',
  'description',
  'address',
  'rating',
]);

app.get('/api/enrichment/candidates', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const rawMissing =
      typeof req.query.missing === 'string' ? req.query.missing : 'any';
    const parsedField =
      rawMissing === 'any' ? 'any' : enrichableFieldSchema.safeParse(rawMissing);
    const missingField: 'any' | EnrichableField =
      parsedField === 'any'
        ? 'any'
        : parsedField.success
          ? parsedField.data
          : 'any';
    const items = await getEnrichmentCandidates(user.id, missingField);
    res.json({ items, total: items.length });
  } catch (error) {
    console.error('GET /api/enrichment/candidates failed:', error);
    res.status(500).json({ error: 'Failed to load enrichment candidates.' });
  }
});

// Phase 4: Execute selective field-specific enrichment (DB-first, never overwrites populated fields)
app.post('/api/enrichment/run', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        businessIds: z.array(z.number().int().positive()).min(1).max(25),
        requestedFields: z.array(enrichableFieldSchema).min(1).max(7),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'Select 1 to 25 businesses and at least one field to enrich.',
      });
      return;
    }
    const user = await resolveUser(req);
    const summary = await enrichBusinessRecords(user.id, parsed.data);
    res.json(summary);
  } catch (error) {
    console.error('POST /api/enrichment/run failed:', error);
    res.status(500).json({ error: 'Failed to run enrichment job.' });
  }
});

// Phase 4: Explicit external discovery across configured & enabled providers
app.post('/api/search/external', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        query: z.string().trim().max(240).optional(),
        businessName: z.string().trim().max(200).optional(),
        industry: z.string().trim().max(120).optional(),
        country: z.string().trim().max(120).optional(),
        provinceState: z.string().trim().max(120).optional(),
        city: z.string().trim().max(120).optional(),
        municipality: z.string().trim().max(120).optional(),
        postalCode: z.string().trim().max(30).optional(),
        radiusKm: z.number().min(1).max(5000).optional(),
        centerLat: z.number().min(-90).max(90).optional().nullable(),
        centerLng: z.number().min(-180).max(180).optional().nullable(),
        limit: z.number().int().min(1).max(20).optional(),
        providerKeys: z.array(z.string().regex(/^[a-z0-9_]+$/)).max(6).optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid external discovery query.' });
      return;
    }
    const user = await resolveUser(req);
    const result = await runExternalDiscovery(user.id, parsed.data);
    res.json(result);
  } catch (error) {
    console.error('POST /api/search/external failed:', error);
    res.status(500).json({ error: 'External discovery failed.' });
  }
});

// Unified worldwide location autocomplete (Country, State/Region, Province, City, Municipality, District/Locality)
app.get('/api/locations/suggest', requireAuth, async (req: AuthRequest, res) => {
  try {
    const rawQ = typeof req.query.q === 'string' ? req.query.q.slice(0, 160) : '';
    const rawLimit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 10;
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.round(rawLimit), 1), 15) : 10;
    const user = await resolveUser(req);
    const result = await getUnifiedLocationSuggestions(user.id, rawQ, limit);
    res.json(result);
  } catch (error) {
    console.error('GET /api/locations/suggest failed:', error);
    res.status(500).json({ error: 'Unable to load location suggestions.' });
  }
});

// Primary Geoapify Places live discovery search (returns live rows annotated with per-user saved status)
app.post('/api/search/geoapify', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        query: z.string().trim().max(240).optional(),
        businessName: z.string().trim().max(200).optional(),
        industry: z.string().trim().max(120).optional(),
        country: z.string().trim().max(120).optional(),
        provinceState: z.string().trim().max(120).optional(),
        city: z.string().trim().max(120).optional(),
        municipality: z.string().trim().max(120).optional(),
        barangayDistrict: z.string().trim().max(120).optional(),
        postalCode: z.string().trim().max(30).optional(),
        locationType: z
          .enum([
            'country',
            'state_region',
            'province',
            'city',
            'municipality',
            'district_locality',
          ])
          .optional()
          .nullable(),
        placeId: z.string().trim().max(200).optional().nullable(),
        radiusKm: z.number().min(1).max(5000).optional().nullable(),
        centerLat: z.number().min(-90).max(90).optional().nullable(),
        centerLng: z.number().min(-180).max(180).optional().nullable(),
        page: z.number().int().min(1).max(50).optional(),
        pageSize: z.number().int().min(1).max(20).optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid Geoapify search query.' });
      return;
    }
    const user = await resolveUser(req);
    const result = await searchGeoapifyLive(user.id, {
      ...parsed.data,
      radiusKm: parsed.data.radiusKm ?? undefined,
    });
    res.json(result);
  } catch (error) {
    console.error('POST /api/search/geoapify failed:', error);
    res.status(500).json({ error: 'Geoapify live search failed.' });
  }
});

// Non-destructive external live search starting with Geoapify, then other configured & enabled providers
app.post('/api/search/live', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        query: z.string().trim().max(240).optional(),
        businessName: z.string().trim().max(200).optional(),
        industry: z.string().trim().max(120).optional(),
        country: z.string().trim().max(120).optional(),
        provinceState: z.string().trim().max(120).optional(),
        city: z.string().trim().max(120).optional(),
        municipality: z.string().trim().max(120).optional(),
        barangayDistrict: z.string().trim().max(120).optional(),
        postalCode: z.string().trim().max(30).optional(),
        locationType: z
          .enum([
            'country',
            'state_region',
            'province',
            'city',
            'municipality',
            'district_locality',
          ])
          .optional()
          .nullable(),
        placeId: z.string().trim().max(200).optional().nullable(),
        radiusKm: z.number().min(1).max(5000).optional().nullable(),
        centerLat: z.number().min(-90).max(90).optional().nullable(),
        centerLng: z.number().min(-180).max(180).optional().nullable(),
        page: z.number().int().min(1).max(50).optional(),
        pageSize: z.number().int().min(1).max(20).optional(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid external search query.' });
      return;
    }
    const user = await resolveUser(req);
    const result = await searchExternalProvidersLive(user.id, {
      ...parsed.data,
      radiusKm: parsed.data.radiusKm ?? undefined,
    });
    res.json(result);
  } catch (error) {
    console.error('POST /api/search/live failed:', error);
    res.status(500).json({ error: 'External live search failed.' });
  }
});

// Save ONE individual external business result to the current user's Saved Leads
app.post('/api/leads/save-one', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        providerKey: z.string().trim().min(1).max(60).default('geoapify'),
        sourceName: z.string().trim().min(1).max(160).default('Geoapify Places API'),
        sourceUrl: z.string().trim().max(400).optional().nullable(),
        externalProviderId: z.string().trim().max(200).optional().nullable(),
        businessName: z.string().trim().min(1).max(200),
        industry: z.string().trim().max(160).optional().nullable(),
        description: z.string().trim().max(1000).optional().nullable(),
        operatingHours: z.string().trim().max(400).optional().nullable(),
        fullAddress: z.string().trim().max(400).optional().nullable(),
        streetAddress: z.string().trim().max(240).optional().nullable(),
        municipality: z.string().trim().max(120).optional().nullable(),
        city: z.string().trim().max(120).optional().nullable(),
        provinceState: z.string().trim().max(120).optional().nullable(),
        country: z.string().trim().max(120).optional().nullable(),
        postalCode: z.string().trim().max(40).optional().nullable(),
        latitude: z.number().min(-90).max(90).optional().nullable(),
        longitude: z.number().min(-180).max(180).optional().nullable(),
        email: z.string().trim().max(200).optional().nullable(),
        phone: z.string().trim().max(80).optional().nullable(),
        website: z.string().trim().max(400).optional().nullable(),
        rating: z.number().min(0).max(5).optional().nullable(),
        reviewCount: z.number().int().min(0).optional().nullable(),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid business payload.' });
      return;
    }
    const user = await resolveUser(req);
    const saved = await saveSingleExternalBusiness(user.id, parsed.data);
    res.status(saved.alreadySaved ? 200 : 201).json(saved);
  } catch (error) {
    console.error('POST /api/leads/save-one failed:', error);
    res.status(500).json({ error: 'Failed to save business to your leads.' });
  }
});

app.get('/api/website-analyses', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const items = await getWebsiteAnalysesList(user.id);
    res.json({ items });
  } catch (error) {
    console.error('GET /api/website-analyses failed:', error);
    res.status(500).json({ error: 'Failed to load website analyses.' });
  }
});

// Phase 5: Candidates for on-demand website opportunity checks
app.get(
  '/api/website-analyses/candidates',
  requireAuth,
  async (req: AuthRequest, res) => {
    try {
      const user = await resolveUser(req);
      const rawFilter =
        typeof req.query.filter === 'string' ? req.query.filter : 'all';
      const filter =
        rawFilter === 'unchecked' ||
        rawFilter === 'has_website' ||
        rawFilter === 'no_website'
          ? rawFilter
          : 'all';
      const items = await getWebsiteAnalysisCandidates(user.id, filter);
      res.json({ items, total: items.length });
    } catch (error) {
      console.error('GET /api/website-analyses/candidates failed:', error);
      res.status(500).json({ error: 'Failed to load analysis candidates.' });
    }
  },
);

// Phase 5: Execute real on-demand website opportunity analysis
app.post('/api/website-analyses/run', requireAuth, async (req: AuthRequest, res) => {
  try {
    const parsed = z
      .object({
        businessIds: z.array(z.number().int().positive()).min(1).max(15),
      })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: 'Select between 1 and 15 businesses to analyze.',
      });
      return;
    }
    const user = await resolveUser(req);
    const summary = await analyzeBusinessWebsites(user.id, parsed.data.businessIds);
    res.json(summary);
  } catch (error) {
    console.error('POST /api/website-analyses/run failed:', error);
    res.status(500).json({ error: 'Failed to analyze websites.' });
  }
});

// API providers & real usage logs (Master Admin only)
app.get('/api/providers', requireAuth, requireMasterAdmin, async (req: AuthRequest, res) => {
  try {
    const user = await resolveUser(req);
    const providers = await getApiProvidersForUser(user.id);
    const logs = await getApiUsageLogsList(user.id);
    res.json({ providers, logs });
  } catch (error) {
    console.error('GET /api/providers failed:', error);
    res.status(500).json({ error: 'Failed to load API provider status.' });
  }
});

app.patch('/api/providers/:key', requireAuth, requireMasterAdmin, async (req: AuthRequest, res) => {
  try {
    const providerKey = req.params.key;
    if (!/^[a-z0-9_]+$/.test(providerKey)) {
      res.status(400).json({ error: 'Invalid provider key.' });
      return;
    }
    const parsed = updateProviderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid provider configuration values.' });
      return;
    }
    const user = await resolveUser(req);
    const updated = await updateApiProviderSettings(
      user.id,
      providerKey,
      parsed.data,
    );
    if (!updated) {
      res.status(404).json({ error: 'Provider not found.' });
      return;
    }
    await logAdminActivity({
      actorUserId: user.id,
      actorUsername: user.username || user.email,
      action: 'update_api_provider',
      details: `Updated provider settings for ${providerKey}.`,
    });
    res.json({ provider: updated });
  } catch (error) {
    console.error('PATCH /api/providers/:key failed:', error);
    res.status(500).json({ error: 'Failed to update provider settings.' });
  }
});

// Phase 4: Real connection test for a provider (Master Admin only)
app.post('/api/providers/:key/test', requireAuth, requireMasterAdmin, async (req: AuthRequest, res) => {
  try {
    const providerKey = req.params.key;
    if (!/^[a-z0-9_]+$/.test(providerKey)) {
      res.status(400).json({ error: 'Invalid provider key.' });
      return;
    }
    const user = await resolveUser(req);
    const result = await testAndRecordProvider(user.id, providerKey);
    res.json(result);
  } catch (error) {
    console.error('POST /api/providers/:key/test failed:', error);
    res.status(500).json({ error: 'Failed to test provider connection.' });
  }
});

// Admin User Management & Activity Logs (RBAC strictly enforced server-side)
app.get('/api/admin/users', requireAuth, requireAdminOrMaster, async (_req, res) => {
  try {
    await ensureMasterAdminAccounts();
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        username: users.username,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        accountStatus: users.accountStatus,
        isDesignatedMasterAdmin: users.isDesignatedMasterAdmin,
        companyName: users.companyName,
        lastLoginAt: users.lastLoginAt,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt));

    const items = rows.map((u) => ({
      ...u,
      effectiveRole: getEffectiveRole(u),
      accountStatus: u.accountStatus === 'suspended' ? 'suspended' : 'active',
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      createdAt: u.createdAt.toISOString(),
    }));

    res.json({ users: items });
  } catch (error) {
    console.error('GET /api/admin/users failed:', error);
    res.status(500).json({ error: 'Failed to load user accounts.' });
  }
});

app.patch('/api/admin/users/:id/role', requireAuth, requireMasterAdmin, async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const parsed = z
      .object({ role: z.enum(['administrator', 'user']) })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Role must be administrator or user.' });
      return;
    }

    const actor = await resolveUser(req);
    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const prevRole = getEffectiveRole(target);
    if (target.isDesignatedMasterAdmin || RESERVED_USERNAMES.has((target.username || '').toLowerCase())) {
      res.status(403).json({
        error: 'Designated Master Admin accounts cannot be modified or demoted.',
      });
      return;
    }
    if (prevRole === 'master_admin') {
      res.status(403).json({
        error: 'Master Admin accounts cannot be demoted through user management.',
      });
      return;
    }
    if (target.id === actor.id) {
      res.status(400).json({ error: 'You cannot change your own role.' });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ role: parsed.data.role, updatedAt: new Date() })
      .where(eq(users.id, target.id))
      .returning();

    const action =
      parsed.data.role === 'administrator' ? 'promote_admin' : 'demote_user';

    await logAdminActivity({
      actorUserId: actor.id,
      actorUsername: actor.username || actor.email,
      targetUserId: target.id,
      targetUsername: target.username || target.email,
      action,
      previousRole: prevRole,
      newRole: parsed.data.role,
      details:
        action === 'promote_admin'
          ? 'Promoted regular user to Administrator.'
          : 'Demoted Administrator to regular User.',
    });

    res.json({ user: sanitizeUser(updated) });
  } catch (error) {
    console.error('PATCH /api/admin/users/:id/role failed:', error);
    res.status(500).json({ error: 'Failed to update user role.' });
  }
});

app.patch('/api/admin/users/:id/status', requireAuth, requireAdminOrMaster, async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    const parsed = z
      .object({ accountStatus: z.enum(['active', 'suspended']) })
      .safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid account status.' });
      return;
    }

    const actor = await resolveUser(req);
    const actorRole = req.effectiveRole ?? getEffectiveRole(actor);
    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const targetRole = getEffectiveRole(target);
    if (target.isDesignatedMasterAdmin || RESERVED_USERNAMES.has((target.username || '').toLowerCase())) {
      res.status(403).json({
        error: 'Designated Master Admin accounts cannot be suspended.',
      });
      return;
    }
    if (target.id === actor.id) {
      res.status(400).json({ error: 'You cannot suspend your own account.' });
      return;
    }
    if (actorRole !== 'master_admin' && targetRole !== 'user') {
      res.status(403).json({
        error: 'Administrators can only suspend or reactivate regular user accounts.',
      });
      return;
    }

    const [updated] = await db
      .update(users)
      .set({ accountStatus: parsed.data.accountStatus, updatedAt: new Date() })
      .where(eq(users.id, target.id))
      .returning();

    await logAdminActivity({
      actorUserId: actor.id,
      actorUsername: actor.username || actor.email,
      targetUserId: target.id,
      targetUsername: target.username || target.email,
      action:
        parsed.data.accountStatus === 'suspended'
          ? 'suspend_user'
          : 'reactivate_user',
      previousRole: targetRole,
      newRole: targetRole,
      details:
        parsed.data.accountStatus === 'suspended'
          ? 'Account suspended.'
          : 'Account reactivated.',
    });

    res.json({ user: sanitizeUser(updated) });
  } catch (error) {
    console.error('PATCH /api/admin/users/:id/status failed:', error);
    res.status(500).json({ error: 'Failed to update account status.' });
  }
});

app.delete('/api/admin/users/:id', requireAuth, requireMasterAdmin, async (req: AuthRequest, res) => {
  try {
    const targetId = Number(req.params.id);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    const actor = await resolveUser(req);
    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.id, targetId))
      .limit(1);
    if (!target) {
      res.status(404).json({ error: 'User account not found.' });
      return;
    }

    const targetRole = getEffectiveRole(target);
    if (
      target.isDesignatedMasterAdmin ||
      RESERVED_USERNAMES.has((target.username || '').toLowerCase()) ||
      targetRole === 'master_admin'
    ) {
      res.status(403).json({
        error: 'Master Admin accounts cannot be deleted through user management.',
      });
      return;
    }
    if (target.id === actor.id) {
      res.status(400).json({ error: 'You cannot delete your own account.' });
      return;
    }

    await logAdminActivity({
      actorUserId: actor.id,
      actorUsername: actor.username || actor.email,
      targetUserId: target.id,
      targetUsername: target.username || target.email,
      action: 'delete_user',
      previousRole: targetRole,
      newRole: null,
      details: `Deleted account ${target.email}.`,
    });

    await db.delete(users).where(eq(users.id, target.id));
    res.json({ deletedId: target.id });
  } catch (error) {
    console.error('DELETE /api/admin/users/:id failed:', error);
    res.status(500).json({ error: 'Failed to delete user account.' });
  }
});

app.get('/api/admin/activity-logs', requireAuth, requireAdminOrMaster, async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(adminActivityLogs)
      .orderBy(desc(adminActivityLogs.createdAt))
      .limit(150);
    res.json({
      logs: rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('GET /api/admin/activity-logs failed:', error);
    res.status(500).json({ error: 'Failed to load activity logs.' });
  }
});

// Downloadable blank spreadsheet template (RFC-4180 CSV)
app.get('/api/templates/businesses.csv', requireAuth, (_req, res) => {
  const headers = [
    'business_name',
    'branch_name',
    'industry',
    'full_address',
    'city',
    'province_state',
    'country',
    'postal_code',
    'email',
    'phone',
    'website',
    'facebook_url',
    'source_name',
    'source_url',
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    'attachment; filename="fieldmark_business_template.csv"',
  );
  res.send(`${headers.join(',')}\n`);
});

// Start Vite dev middleware or production static serving
const port = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  try {
    await ensureMasterAdminAccounts();
  } catch (err) {
    console.error('Warning: could not initialize Master Admin accounts on boot:', err);
  }

  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Fieldmark server listening on port ${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
