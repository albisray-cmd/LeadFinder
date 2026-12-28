import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// Enums
export const userRoleEnum = pgEnum('user_role', [
  'owner',
  'admin',
  'member',
  'master_admin',
  'administrator',
  'user',
]);
export const verificationStatusEnum = pgEnum('verification_status', [
  'not_checked',
  'not_found',
  'needs_verification',
  'verified',
]);
export const contactTypeEnum = pgEnum('contact_type', [
  'email',
  'phone',
  'mobile',
  'fax',
]);
export const websiteStatusEnum = pgEnum('website_status', [
  'has_website',
  'no_website_found',
  'needs_verification',
  'unavailable',
]);
export const socialPlatformEnum = pgEnum('social_platform', [
  'facebook',
  'instagram',
  'linkedin',
  'x',
  'youtube',
  'tiktok',
  'other',
]);
export const leadStatusEnum = pgEnum('lead_status', [
  'new',
  'unreviewed',
  'qualified',
  'contacted',
  'follow_up',
  'converted',
  'not_interested',
]);
export const opportunityLevelEnum = pgEnum('opportunity_level', [
  'not_checked',
  'low',
  'medium',
  'high',
]);
export const dataQualityStatusEnum = pgEnum('data_quality_status', [
  'incomplete',
  'needs_verification',
  'complete',
  'verified',
]);
export const enrichmentStatusEnum = pgEnum('enrichment_status', [
  'pending',
  'completed',
  'partial',
  'failed',
  'skipped',
]);
export const providerCategoryEnum = pgEnum('provider_category', [
  'location',
  'web_search',
  'enrichment',
  'website_check',
  'sheets',
]);
export const importFileTypeEnum = pgEnum('import_file_type', [
  'csv',
  'xlsx',
  'google_sheets',
]);
export const importStatusEnum = pgEnum('import_status', [
  'completed',
  'partial',
  'failed',
]);

// 1. Users
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    username: text('username'),
    email: text('email').notNull(),
    displayName: text('display_name'),
    photoUrl: text('photo_url'),
    passwordHash: text('password_hash'),
    role: userRoleEnum('role').notNull().default('user'),
    accountStatus: text('account_status').notNull().default('active'),
    isDesignatedMasterAdmin: boolean('is_designated_master_admin')
      .notNull()
      .default(false),
    companyName: text('company_name'),
    themePreference: text('theme_preference').notNull().default('dark'),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('users_uid_idx').on(table.uid),
    uniqueIndex('users_username_idx').on(table.username),
    index('users_email_idx').on(table.email),
  ],
);

// 1b. Administrative Activity Logs
export const adminActivityLogs = pgTable(
  'admin_activity_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorUsername: text('actor_username').notNull(),
    targetUserId: integer('target_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    targetUsername: text('target_username'),
    action: text('action').notNull(),
    previousRole: text('previous_role'),
    newRole: text('new_role'),
    details: text('details'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('admin_activity_logs_created_idx').on(table.createdAt),
    index('admin_activity_logs_actor_idx').on(table.actorUserId),
  ],
);

// 2. Business Categories
export const businessCategories = pgTable(
  'business_categories',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    parentId: integer('parent_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('business_categories_slug_idx').on(table.slug)],
);

// 3. Data Sources
export const dataSources = pgTable(
  'data_sources',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    providerKey: text('provider_key').notNull(),
    sourceName: text('source_name').notNull(),
    sourceUrl: text('source_url'),
    externalId: text('external_id'),
    recordType: text('record_type').notNull().default('business'),
    retrievedAt: timestamp('retrieved_at').defaultNow().notNull(),
    rawMetadata: jsonb('raw_metadata').$type<Record<string, unknown>>(),
  },
  (table) => [
    index('data_sources_owner_idx').on(table.ownerId),
    index('data_sources_provider_idx').on(table.providerKey, table.externalId),
  ],
);

// 4. Businesses (each row represents one physical business location / branch)
export const businesses = pgTable(
  'businesses',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    parentCompanyId: integer('parent_company_id'),
    categoryId: integer('category_id').references(() => businessCategories.id, {
      onDelete: 'set null',
    }),
    businessName: text('business_name').notNull(),
    normalizedName: text('normalized_name').notNull(),
    branchName: text('branch_name'),
    industry: text('industry'),
    description: text('description'),
    productsServices: text('products_services'),
    operatingHours: text('operating_hours'),
    businessStatus: text('business_status').notNull().default('active'),
    dataQualityStatus: dataQualityStatusEnum('data_quality_status')
      .notNull()
      .default('incomplete'),
    rating: numeric('rating', { precision: 3, scale: 2 }),
    reviewCount: integer('review_count'),
    primarySourceId: integer('primary_source_id').references(
      () => dataSources.id,
      { onDelete: 'set null' },
    ),
    externalProviderId: text('external_provider_id'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('businesses_owner_idx').on(table.ownerId),
    index('businesses_name_idx').on(table.ownerId, table.normalizedName),
    index('businesses_industry_idx').on(table.ownerId, table.industry),
    index('businesses_parent_idx').on(table.parentCompanyId),
  ],
);

// 5. Business Locations
export const businessLocations = pgTable(
  'business_locations',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .references(() => businesses.id, { onDelete: 'cascade' })
      .notNull(),
    fullAddress: text('full_address'),
    streetAddress: text('street_address'),
    barangayDistrict: text('barangay_district'),
    municipality: text('municipality'),
    city: text('city'),
    provinceState: text('province_state'),
    country: text('country'),
    postalCode: text('postal_code'),
    latitude: numeric('latitude', { precision: 10, scale: 7 }),
    longitude: numeric('longitude', { precision: 10, scale: 7 }),
    isPrimary: boolean('is_primary').notNull().default(true),
    verificationStatus: verificationStatusEnum('verification_status')
      .notNull()
      .default('not_checked'),
    sourceId: integer('source_id').references(() => dataSources.id, {
      onDelete: 'set null',
    }),
    retrievedAt: timestamp('retrieved_at').defaultNow().notNull(),
  },
  (table) => [
    index('business_locations_business_idx').on(table.businessId),
    index('business_locations_geo_idx').on(
      table.country,
      table.provinceState,
      table.city,
    ),
    index('business_locations_postal_idx').on(table.postalCode),
  ],
);

// 6. Business Contacts
export const businessContacts = pgTable(
  'business_contacts',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .references(() => businesses.id, { onDelete: 'cascade' })
      .notNull(),
    contactType: contactTypeEnum('contact_type').notNull(),
    value: text('value').notNull(),
    normalizedValue: text('normalized_value').notNull(),
    label: text('label'),
    isPrimary: boolean('is_primary').notNull().default(false),
    verificationStatus: verificationStatusEnum('verification_status')
      .notNull()
      .default('not_checked'),
    sourceId: integer('source_id').references(() => dataSources.id, {
      onDelete: 'set null',
    }),
    retrievedAt: timestamp('retrieved_at').defaultNow().notNull(),
  },
  (table) => [
    index('business_contacts_business_idx').on(table.businessId),
    index('business_contacts_lookup_idx').on(
      table.contactType,
      table.normalizedValue,
    ),
  ],
);

// 7. Business Websites
export const businessWebsites = pgTable(
  'business_websites',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .references(() => businesses.id, { onDelete: 'cascade' })
      .notNull(),
    url: text('url'),
    normalizedDomain: text('normalized_domain'),
    status: websiteStatusEnum('status').notNull().default('needs_verification'),
    cmsOrTech: text('cms_or_tech'),
    httpStatus: integer('http_status'),
    isPrimary: boolean('is_primary').notNull().default(true),
    lastCheckedAt: timestamp('last_checked_at'),
    sourceId: integer('source_id').references(() => dataSources.id, {
      onDelete: 'set null',
    }),
    retrievedAt: timestamp('retrieved_at').defaultNow().notNull(),
  },
  (table) => [
    index('business_websites_business_idx').on(table.businessId),
    index('business_websites_domain_idx').on(table.normalizedDomain),
  ],
);

// 8. Social Media Accounts
export const socialMediaAccounts = pgTable(
  'social_media_accounts',
  {
    id: serial('id').primaryKey(),
    businessId: integer('business_id')
      .references(() => businesses.id, { onDelete: 'cascade' })
      .notNull(),
    platform: socialPlatformEnum('platform').notNull(),
    url: text('url').notNull(),
    handle: text('handle'),
    verificationStatus: verificationStatusEnum('verification_status')
      .notNull()
      .default('not_checked'),
    sourceId: integer('source_id').references(() => dataSources.id, {
      onDelete: 'set null',
    }),
    retrievedAt: timestamp('retrieved_at').defaultNow().notNull(),
  },
  (table) => [
    index('social_media_business_idx').on(table.businessId),
    index('social_media_platform_idx').on(table.platform),
  ],
);

// 9. Search History
export const searchHistory = pgTable(
  'search_history',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    queryMode: text('query_mode').notNull().default('advanced'),
    searchQuery: text('search_query'),
    industry: text('industry'),
    country: text('country'),
    provinceState: text('province_state'),
    city: text('city'),
    municipality: text('municipality'),
    postalCode: text('postal_code'),
    radiusKm: integer('radius_km'),
    filtersJson: jsonb('filters_json').$type<Record<string, unknown>>(),
    resultCount: integer('result_count').notNull().default(0),
    dbHits: integer('db_hits').notNull().default(0),
    externalApiCalls: integer('external_api_calls').notNull().default(0),
    cacheHit: boolean('cache_hit').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('search_history_owner_idx').on(table.ownerId, table.createdAt)],
);

// 10. Search Results
export const searchResults = pgTable(
  'search_results',
  {
    id: serial('id').primaryKey(),
    searchHistoryId: integer('search_history_id')
      .references(() => searchHistory.id, { onDelete: 'cascade' })
      .notNull(),
    businessId: integer('business_id')
      .references(() => businesses.id, { onDelete: 'cascade' })
      .notNull(),
    rankPosition: integer('rank_position').notNull().default(1),
    matchedSource: text('matched_source').notNull().default('database'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('search_results_history_idx').on(table.searchHistoryId)],
);

// 11. Lead Records
export const leadRecords = pgTable(
  'lead_records',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    businessId: integer('business_id')
      .references(() => businesses.id, { onDelete: 'cascade' })
      .notNull(),
    status: leadStatusEnum('status').notNull().default('new'),
    opportunityLevel: opportunityLevelEnum('opportunity_level')
      .notNull()
      .default('not_checked'),
    followUpAt: timestamp('follow_up_at'),
    lastContactedAt: timestamp('last_contacted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('lead_records_owner_business_idx').on(
      table.ownerId,
      table.businessId,
    ),
    index('lead_records_owner_status_idx').on(table.ownerId, table.status),
  ],
);

// 12. Lead Notes
export const leadNotes = pgTable(
  'lead_notes',
  {
    id: serial('id').primaryKey(),
    leadId: integer('lead_id')
      .references(() => leadRecords.id, { onDelete: 'cascade' })
      .notNull(),
    authorId: integer('author_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    content: text('content').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('lead_notes_lead_idx').on(table.leadId)],
);

// 13. Lead Tags & Assignments
export const leadTags = pgTable(
  'lead_tags',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    color: text('color').notNull().default('#0D9488'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('lead_tags_owner_name_idx').on(table.ownerId, table.name)],
);

export const leadTagAssignments = pgTable(
  'lead_tag_assignments',
  {
    leadId: integer('lead_id')
      .references(() => leadRecords.id, { onDelete: 'cascade' })
      .notNull(),
    tagId: integer('tag_id')
      .references(() => leadTags.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [primaryKey({ columns: [table.leadId, table.tagId] })],
);

// 14. Enrichment History
export const enrichmentHistory = pgTable(
  'enrichment_history',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    businessId: integer('business_id')
      .references(() => businesses.id, { onDelete: 'cascade' })
      .notNull(),
    requestedFields: jsonb('requested_fields').$type<string[]>().notNull(),
    enrichedFields: jsonb('enriched_fields').$type<string[]>(),
    providerKey: text('provider_key').notNull(),
    status: enrichmentStatusEnum('status').notNull().default('pending'),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('enrichment_history_owner_idx').on(table.ownerId, table.createdAt),
    index('enrichment_history_business_idx').on(table.businessId),
  ],
);

// 15. API Providers
export const apiProviders = pgTable(
  'api_providers',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    providerKey: text('provider_key').notNull(),
    displayName: text('display_name').notNull(),
    category: providerCategoryEnum('category').notNull(),
    isEnabled: boolean('is_enabled').notNull().default(false),
    dailyLimit: integer('daily_limit').notNull().default(100),
    monthlyLimit: integer('monthly_limit').notNull().default(1000),
    cacheTtlHours: integer('cache_ttl_hours').notNull().default(24),
    estimatedCostPerRequest: numeric('estimated_cost_per_request', {
      precision: 10,
      scale: 5,
    }),
    lastTestedAt: timestamp('last_tested_at'),
    lastTestStatus: text('last_test_status'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('api_providers_owner_key_idx').on(
      table.ownerId,
      table.providerKey,
    ),
  ],
);

// 16. API Usage Logs
export const apiUsageLogs = pgTable(
  'api_usage_logs',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    providerKey: text('provider_key').notNull(),
    endpoint: text('endpoint').notNull(),
    requestSummary: text('request_summary'),
    cacheHit: boolean('cache_hit').notNull().default(false),
    statusCode: integer('status_code'),
    latencyMs: integer('latency_ms'),
    estimatedCost: numeric('estimated_cost', { precision: 10, scale: 5 }),
    errorMessage: text('error_message'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('api_usage_owner_date_idx').on(table.ownerId, table.createdAt),
    index('api_usage_provider_idx').on(table.providerKey),
  ],
);

// 17. Spreadsheet Imports
export const spreadsheetImports = pgTable(
  'spreadsheet_imports',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    fileName: text('file_name').notNull(),
    fileType: importFileTypeEnum('file_type').notNull(),
    totalRows: integer('total_rows').notNull().default(0),
    importedRows: integer('imported_rows').notNull().default(0),
    updatedRows: integer('updated_rows').notNull().default(0),
    skippedRows: integer('skipped_rows').notNull().default(0),
    duplicateRows: integer('duplicate_rows').notNull().default(0),
    status: importStatusEnum('status').notNull().default('completed'),
    columnMappingJson: jsonb('column_mapping_json').$type<Record<string, string>>(),
    errorSummary: text('error_summary'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('spreadsheet_imports_owner_idx').on(table.ownerId, table.createdAt),
  ],
);

// 18. Website Analyses
export const websiteAnalyses = pgTable(
  'website_analyses',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    businessId: integer('business_id')
      .references(() => businesses.id, { onDelete: 'cascade' })
      .notNull(),
    url: text('url'),
    isReachable: boolean('is_reachable'),
    httpStatus: integer('http_status'),
    mobileFriendly: boolean('mobile_friendly'),
    hasSsl: boolean('has_ssl'),
    hasContactInfo: boolean('has_contact_info'),
    loadTimeMs: integer('load_time_ms'),
    cmsDetected: text('cms_detected'),
    opportunityLevel: opportunityLevelEnum('opportunity_level')
      .notNull()
      .default('not_checked'),
    findingsJson: jsonb('findings_json').$type<string[]>(),
    analyzedAt: timestamp('analyzed_at').defaultNow().notNull(),
  },
  (table) => [
    index('website_analyses_owner_idx').on(table.ownerId, table.analyzedAt),
    index('website_analyses_business_idx').on(table.businessId),
  ],
);
