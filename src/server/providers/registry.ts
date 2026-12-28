import type { ProviderDefinition, SearchProviderAdapter } from './types.ts';

export const PROVIDER_DEFINITIONS: ProviderDefinition[] = [
  {
    providerKey: 'geoapify',
    displayName: 'Geoapify Places API (Primary)',
    category: 'location',
    envVarName: 'GEOAPIFY_API_KEY',
    description:
      'Primary business discovery provider for addresses, categories, websites, phone numbers, and geographic coordinates.',
    setupInstructions:
      'Add GEOAPIFY_API_KEY in server environment secrets (create a key at myprojects.geoapify.com).',
    defaultDailyLimit: 500,
    defaultMonthlyLimit: 10000,
    defaultCacheTtlHours: 72,
    estimatedCostPerRequest: '0.00000',
    phaseLabel: 'Primary',
  },
  {
    providerKey: 'google_places',
    displayName: 'Google Places API',
    category: 'location',
    envVarName: 'GOOGLE_PLACES_API_KEY',
    description:
      'Optional business location discovery, addresses, phone numbers, ratings, and operating hours.',
    setupInstructions:
      'Add GOOGLE_PLACES_API_KEY in server environment secrets (enable Places API in Google Cloud Console).',
    defaultDailyLimit: 100,
    defaultMonthlyLimit: 2000,
    defaultCacheTtlHours: 72,
    estimatedCostPerRequest: '0.03200',
    phaseLabel: 'Optional',
  },
  {
    providerKey: 'brave_search',
    displayName: 'Brave Search API',
    category: 'web_search',
    envVarName: 'BRAVE_SEARCH_API_KEY',
    description:
      'Locate official business websites, social media profiles, and public contact pages.',
    setupInstructions:
      'Add BRAVE_SEARCH_API_KEY in server environment secrets from your Brave Search API account.',
    defaultDailyLimit: 200,
    defaultMonthlyLimit: 2000,
    defaultCacheTtlHours: 48,
    estimatedCostPerRequest: '0.00500',
    phaseLabel: 'Phase 4',
  },
  {
    providerKey: 'bing_search',
    displayName: 'Bing Search API',
    category: 'web_search',
    envVarName: 'BING_SEARCH_API_KEY',
    description:
      'Alternative web search provider for cross-checking official URLs and directories.',
    setupInstructions:
      'Add BING_SEARCH_API_KEY in server environment secrets from Azure AI Services.',
    defaultDailyLimit: 100,
    defaultMonthlyLimit: 1000,
    defaultCacheTtlHours: 48,
    estimatedCostPerRequest: '0.00700',
    phaseLabel: 'Phase 4',
  },
  {
    providerKey: 'serpapi',
    displayName: 'SerpAPI',
    category: 'web_search',
    envVarName: 'SERPAPI_API_KEY',
    description:
      'Structured search engine results and local listings backup provider.',
    setupInstructions:
      'Add SERPAPI_API_KEY in server environment secrets from your SerpAPI dashboard.',
    defaultDailyLimit: 50,
    defaultMonthlyLimit: 500,
    defaultCacheTtlHours: 48,
    estimatedCostPerRequest: '0.01000',
    phaseLabel: 'Phase 4',
  },
  {
    providerKey: 'tavily',
    displayName: 'Tavily API',
    category: 'web_search',
    envVarName: 'TAVILY_API_KEY',
    description:
      'Targeted web research for business descriptions, services, and public pages.',
    setupInstructions:
      'Add TAVILY_API_KEY in server environment secrets from your Tavily account.',
    defaultDailyLimit: 100,
    defaultMonthlyLimit: 1000,
    defaultCacheTtlHours: 48,
    estimatedCostPerRequest: '0.00800',
    phaseLabel: 'Phase 4',
  },
  {
    providerKey: 'hunter',
    displayName: 'Hunter.io',
    category: 'enrichment',
    envVarName: 'HUNTER_API_KEY',
    description:
      'Domain-based business email discovery and verification for missing email fields only.',
    setupInstructions:
      'Add HUNTER_API_KEY in server environment secrets from your Hunter.io account.',
    defaultDailyLimit: 50,
    defaultMonthlyLimit: 500,
    defaultCacheTtlHours: 168,
    estimatedCostPerRequest: '0.02000',
    phaseLabel: 'Phase 4',
  },
  {
    providerKey: 'google_sheets',
    displayName: 'Google Sheets Integration',
    category: 'sheets',
    envVarName: 'GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON',
    description:
      'Import and synchronize prospect spreadsheets directly from Google Sheets.',
    setupInstructions:
      'Configure GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON in server environment secrets.',
    defaultDailyLimit: 50,
    defaultMonthlyLimit: 500,
    defaultCacheTtlHours: 12,
    estimatedCostPerRequest: null,
    phaseLabel: 'Phase 3',
  },
  {
    providerKey: 'python_service',
    displayName: 'Python / FastAPI Search Service',
    category: 'website_check',
    envVarName: 'PYTHON_SEARCH_SERVICE_URL',
    description:
      'Optional external microservice endpoint for advanced website analysis or custom crawlers.',
    setupInstructions:
      'Set PYTHON_SEARCH_SERVICE_URL to your FastAPI service base URL in server environment secrets.',
    defaultDailyLimit: 200,
    defaultMonthlyLimit: 5000,
    defaultCacheTtlHours: 24,
    estimatedCostPerRequest: null,
    phaseLabel: 'Phase 5',
  },
];

export const providerAdapters: SearchProviderAdapter[] =
  PROVIDER_DEFINITIONS.map((definition) => ({
    definition,
    isConfigured: () => Boolean(process.env[definition.envVarName]?.trim()),
  }));

export function getProviderEnvStatus(providerKey: string): boolean {
  const adapter = providerAdapters.find(
    (item) => item.definition.providerKey === providerKey,
  );
  return adapter ? adapter.isConfigured() : false;
}

export function getProviderDefinition(
  providerKey: string,
): ProviderDefinition | undefined {
  return PROVIDER_DEFINITIONS.find(
    (item) => item.providerKey === providerKey,
  );
}
