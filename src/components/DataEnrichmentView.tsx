import { useEffect, useState } from 'react';
import { RefreshCw, Sparkles, AlertCircle, CheckCircle2, Settings2 } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  ApiProviderItem,
  EnrichableField,
  EnrichmentCandidate,
  EnrichmentHistoryItem,
  EnrichmentRunSummary,
} from '../types/app.ts';

const ENRICH_FIELD_OPTIONS: Array<{ key: EnrichableField; label: string }> = [
  { key: 'email', label: 'Email' },
  { key: 'phone', label: 'Phone' },
  { key: 'website', label: 'Website' },
  { key: 'social', label: 'Social media' },
  { key: 'description', label: 'Description' },
  { key: 'address', label: 'Full address' },
  { key: 'rating', label: 'Rating / reviews' },
];

const MISSING_FILTERS: Array<{ id: 'any' | EnrichableField; label: string }> = [
  { id: 'any', label: 'All incomplete' },
  { id: 'email', label: 'Missing email' },
  { id: 'phone', label: 'Missing phone' },
  { id: 'website', label: 'Missing website' },
  { id: 'social', label: 'Missing social' },
  { id: 'description', label: 'Missing description' },
];

const ENRICH_PROVIDER_KEYS = new Set([
  'google_places',
  'brave_search',
  'bing_search',
  'serpapi',
  'tavily',
  'hunter',
]);

export function DataEnrichmentView({
  refreshTick,
  onNavigateApis,
  onChanged,
}: {
  refreshTick: number;
  onNavigateApis: () => void;
  onChanged: () => void;
}) {
  const [missingFilter, setMissingFilter] = useState<'any' | EnrichableField>('any');
  const [candidates, setCandidates] = useState<EnrichmentCandidate[]>([]);
  const [history, setHistory] = useState<EnrichmentHistoryItem[]>([]);
  const [providers, setProviders] = useState<ApiProviderItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [targetFields, setTargetFields] = useState<EnrichableField[]>([
    'email',
    'phone',
    'website',
    'social',
  ]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<EnrichmentRunSummary | null>(null);

  const loadData = async (filter: 'any' | EnrichableField) => {
    setLoading(true);
    setError(null);
    try {
      const [candRes, histRes, provRes] = await Promise.all([
        authFetch(`/api/enrichment/candidates?missing=${encodeURIComponent(filter)}`),
        authFetch('/api/enrichments'),
        authFetch('/api/providers'),
      ]);
      const [candJson, histJson, provJson] = await Promise.all([
        candRes.json(),
        histRes.json(),
        provRes.json(),
      ]);
      if (!candRes.ok) throw new Error(candJson.error || 'Could not load candidates.');
      setCandidates(candJson.items ?? []);
      setHistory(histJson.items ?? []);
      setProviders(
        (provJson.providers ?? []).filter((p: ApiProviderItem) =>
          ENRICH_PROVIDER_KEYS.has(p.providerKey),
        ),
      );
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load enrichment workspace.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(missingFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [missingFilter, refreshTick]);

  const readyProviders = providers.filter((p) => p.isConfigured && p.isEnabled);
  const configuredOnly = providers.filter((p) => p.isConfigured && !p.isEnabled);

  const toggleCandidate = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= 25
          ? prev
          : [...prev, id],
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === Math.min(candidates.length, 25) && candidates.length > 0) {
      setSelectedIds([]);
    } else {
      setSelectedIds(candidates.slice(0, 25).map((c) => c.id));
    }
  };

  const toggleTargetField = (field: EnrichableField) => {
    setTargetFields((prev) =>
      prev.includes(field)
        ? prev.length > 1
          ? prev.filter((f) => f !== field)
          : prev
        : [...prev, field],
    );
  };

  const handleRunEnrichment = async () => {
    if (selectedIds.length === 0 || targetFields.length === 0) return;
    setRunning(true);
    setError(null);
    setLastSummary(null);
    try {
      const res = await authFetch('/api/enrichment/run', {
        method: 'POST',
        body: JSON.stringify({
          businessIds: selectedIds,
          requestedFields: targetFields,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Enrichment request failed.');
      setLastSummary(json);
      onChanged();
      await loadData(missingFilter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to execute enrichment.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Data Enrichment
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Inspects PostgreSQL first and queries enabled providers strictly for missing fields.
            Existing populated data is never overwritten.
          </p>
        </div>
        <button
          type="button"
          onClick={onNavigateApis}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Settings2 className="w-3.5 h-3.5" />
          <span>Manage Providers</span>
        </button>
      </div>

      {/* Live Provider Readiness Strip */}
      <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
        {readyProviders.length > 0 ? (
          <div className="flex items-start sm:items-center gap-2 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              {readyProviders.length} active provider{readyProviders.length > 1 ? 's' : ''}:{' '}
              <span className="font-medium">
                {readyProviders.map((p) => p.displayName).join(', ')}
              </span>
            </span>
          </div>
        ) : (
          <div className="flex items-start sm:items-center gap-2 text-amber-700 dark:text-amber-400">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
            <span>
              {configuredOnly.length > 0
                ? `${configuredOnly.length} provider key(s) detected on server, but currently disabled. Enable them in API Management to run live lookups.`
                : 'No enrichment API keys configured on the server yet. Enrichment runs will be logged honestly as skipped until keys are added.'}
            </span>
          </div>
        )}
        <span className="text-zinc-500 font-mono tabular-nums shrink-0">
          Max 25 records / batch · Cached per provider TTL
        </span>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      {lastSummary && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] p-4 space-y-2 text-xs">
          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
            Enrichment run complete — {lastSummary.enrichedCount} enriched,{' '}
            {lastSummary.skippedCount} skipped, {lastSummary.failedCount} failed (of{' '}
            {lastSummary.totalProcessed})
          </div>
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80 max-h-44 overflow-y-auto">
            {lastSummary.results.map((r) => (
              <li key={r.businessId} className="py-1.5 flex items-center justify-between gap-4">
                <span className="text-zinc-800 dark:text-zinc-200 font-medium truncate">
                  {r.businessName}
                </span>
                <span className="text-zinc-500 shrink-0 text-right">
                  {r.status} · {r.message}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Selective Field Controls */}
      <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              Target missing fields to request
            </div>
            <div className="flex flex-wrap gap-3">
              {ENRICH_FIELD_OPTIONS.map((opt) => (
                <label
                  key={opt.key}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={targetFields.includes(opt.key)}
                    onChange={() => toggleTargetField(opt.key)}
                    className="rounded border-zinc-300 dark:border-zinc-700 accent-[#0F766E] dark:accent-[#14B8A6]"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={running || selectedIds.length === 0}
            onClick={() => void handleRunEnrichment()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {running
                ? 'Enriching...'
                : `Enrich Selected (${selectedIds.length})`}
            </span>
          </button>
        </div>

        {/* Missing Field Filter Tabs */}
        <div className="flex items-center gap-1 overflow-x-auto pt-2 border-t border-zinc-100 dark:border-zinc-800/80">
          {MISSING_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setMissingFilter(f.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                missingFilter === f.id
                  ? 'bg-[#0F766E]/12 text-[#0F766E] dark:bg-[#14B8A6]/15 dark:text-[#2DD4BF]'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Candidate List */}
        {loading ? (
          <div className="py-8 text-center text-sm text-zinc-500">
            Scanning database records for missing fields...
          </div>
        ) : candidates.length === 0 ? (
          <div className="py-10 text-center text-xs text-zinc-500">
            No business records match this missing-field filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[740px]">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-2.5 pr-2 w-9">
                    <input
                      type="checkbox"
                      aria-label="Select up to 25 candidates"
                      checked={
                        candidates.length > 0 &&
                        selectedIds.length === Math.min(candidates.length, 25)
                      }
                      onChange={toggleSelectAll}
                      className="rounded border-zinc-300 dark:border-zinc-700 accent-[#0F766E] dark:accent-[#14B8A6] cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-3 font-medium">Business</th>
                  <th className="py-2.5 px-3 font-medium">Location</th>
                  <th className="py-2.5 px-3 font-medium">Domain / Email</th>
                  <th className="py-2.5 px-3 font-medium">Missing Fields</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {candidates.map((c) => {
                  const checked = selectedIds.includes(c.id);
                  return (
                    <tr
                      key={c.id}
                      className={
                        checked
                          ? 'bg-[#0F766E]/5 dark:bg-[#14B8A6]/8'
                          : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/40'
                      }
                    >
                      <td className="py-2.5 pr-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleCandidate(c.id)}
                          aria-label={`Select ${c.businessName}`}
                          className="rounded border-zinc-300 dark:border-zinc-700 accent-[#0F766E] dark:accent-[#14B8A6] cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          {c.businessName}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {c.industry || 'Uncategorized'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-zinc-600 dark:text-zinc-300">
                        {[c.city, c.provinceState].filter(Boolean).join(', ') || 'Not found'}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-zinc-600 dark:text-zinc-300">
                        {c.websiteDomain || c.email || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-amber-700 dark:text-amber-400">
                        {c.missingFields.join(', ')}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Enrichment History */}
      <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Enrichment history
          </h2>
          <button
            type="button"
            onClick={() => void loadData(missingFilter)}
            className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4">
            No enrichment jobs have been logged yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Business</th>
                  <th className="py-2 px-3 font-medium">Provider</th>
                  <th className="py-2 px-3 font-medium">Requested</th>
                  <th className="py-2 px-3 font-medium">Updated</th>
                  <th className="py-2 px-3 font-medium">Status / Note</th>
                  <th className="py-2 pl-3 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {history.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-4 font-medium text-zinc-900 dark:text-zinc-100">
                      {item.businessName || `#${item.businessId}`}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-zinc-600 dark:text-zinc-300">
                      {item.providerKey}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-600 dark:text-zinc-300">
                      {item.requestedFields.join(', ')}
                    </td>
                    <td className="py-2.5 px-3 text-emerald-700 dark:text-emerald-400">
                      {item.enrichedFields?.length ? item.enrichedFields.join(', ') : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-zinc-500">
                      <span className="font-medium text-zinc-700 dark:text-zinc-300">
                        {item.status}
                      </span>
                      {item.errorMessage ? ` · ${item.errorMessage}` : ''}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-zinc-500 whitespace-nowrap">
                      {new Date(item.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
