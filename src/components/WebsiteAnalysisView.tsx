import { useEffect, useState } from 'react';
import {
  Globe,
  RefreshCw,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  SearchCheck,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  WebsiteAnalysisCandidate,
  WebsiteAnalysisItem,
  WebsiteAnalysisRunSummary,
} from '../types/app.ts';

function safeExternalUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

function opportunityTextClass(level: string): string {
  switch (level) {
    case 'high':
      return 'text-amber-700 dark:text-amber-400 font-medium';
    case 'medium':
      return 'text-[#0F766E] dark:text-[#2DD4BF] font-medium';
    case 'low':
      return 'text-zinc-600 dark:text-zinc-400';
    default:
      return 'text-zinc-500';
  }
}

const FILTER_TABS: Array<{
  id: 'all' | 'unchecked' | 'has_website' | 'no_website';
  label: string;
}> = [
  { id: 'all', label: 'All businesses' },
  { id: 'unchecked', label: 'Never checked' },
  { id: 'has_website', label: 'Has website' },
  { id: 'no_website', label: 'No website' },
];

export function WebsiteAnalysisView({
  refreshTick,
  onChanged,
}: {
  refreshTick: number;
  onChanged: () => void;
}) {
  const [filter, setFilter] = useState<'all' | 'unchecked' | 'has_website' | 'no_website'>(
    'all',
  );
  const [candidates, setCandidates] = useState<WebsiteAnalysisCandidate[]>([]);
  const [analyses, setAnalyses] = useState<WebsiteAnalysisItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastSummary, setLastSummary] = useState<WebsiteAnalysisRunSummary | null>(null);

  const loadData = async (nextFilter: typeof filter) => {
    setLoading(true);
    setError(null);
    try {
      const [candRes, histRes] = await Promise.all([
        authFetch(`/api/website-analyses/candidates?filter=${encodeURIComponent(nextFilter)}`),
        authFetch('/api/website-analyses'),
      ]);
      const [candJson, histJson] = await Promise.all([
        candRes.json(),
        histRes.json(),
      ]);
      if (!candRes.ok) throw new Error(candJson.error || 'Could not load candidates.');
      setCandidates(candJson.items ?? []);
      setAnalyses(histJson.items ?? []);
      setSelectedIds([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analysis data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(filter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filter, refreshTick]);

  const toggleRow = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length >= 15
          ? prev
          : [...prev, id],
    );
  };

  const toggleAll = () => {
    const cap = Math.min(candidates.length, 15);
    if (candidates.length > 0 && selectedIds.length === cap) {
      setSelectedIds([]);
    } else {
      setSelectedIds(candidates.slice(0, 15).map((c) => c.id));
    }
  };

  const runAnalysis = async (ids: number[], singleId?: number) => {
    if (ids.length === 0) return;
    setRunning(true);
    if (singleId) setBusyId(singleId);
    setError(null);
    setLastSummary(null);
    try {
      const res = await authFetch('/api/website-analyses/run', {
        method: 'POST',
        body: JSON.stringify({ businessIds: ids.slice(0, 15) }),
      });
      const json = (await res.json()) as WebsiteAnalysisRunSummary & { error?: string };
      if (!res.ok) throw new Error(json.error || 'Website analysis failed.');
      setLastSummary(json);
      onChanged();
      await loadData(filter);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run analysis.');
    } finally {
      setRunning(false);
      setBusyId(null);
    }
  };

  const highOppCount = analyses.filter((a) => a.opportunityLevel === 'high').length;
  const noWebCount = analyses.filter((a) => !a.url).length;
  const measuredLoads = analyses
    .map((a) => a.loadTimeMs)
    .filter((ms): ms is number => typeof ms === 'number' && ms > 0);
  const avgLoadMs =
    measuredLoads.length > 0
      ? Math.round(measuredLoads.reduce((a, b) => a + b, 0) / measuredLoads.length)
      : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Website Analysis
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Run on-demand HTTP, SSL, mobile viewport, contact link, load speed, and CMS checks.
            No site is flagged without a real live check.
          </p>
        </div>
        <button
          type="button"
          disabled={running || selectedIds.length === 0}
          onClick={() => void runAnalysis(selectedIds)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
        >
          <SearchCheck className="w-4 h-4" />
          <span>
            {running ? 'Analyzing...' : `Analyze Selected (${selectedIds.length})`}
          </span>
        </button>
      </div>

      {/* Summary KPI Strip (from real DB records) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="text-xs text-zinc-500">Checks logged</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-zinc-900 dark:text-zinc-50 mt-1">
            {analyses.length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="text-xs text-zinc-500">High opportunity</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-amber-700 dark:text-amber-400 mt-1">
            {highOppCount}
          </div>
        </div>
        <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="text-xs text-zinc-500">No website listed</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-zinc-900 dark:text-zinc-50 mt-1">
            {noWebCount}
          </div>
        </div>
        <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4">
          <div className="text-xs text-zinc-500">Avg. load time</div>
          <div className="font-mono tabular-nums text-2xl font-semibold text-zinc-900 dark:text-zinc-50 mt-1">
            {avgLoadMs !== null ? `${avgLoadMs} ms` : '—'}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      {lastSummary && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111114] p-4 space-y-2 text-xs">
          <div className="font-semibold text-zinc-900 dark:text-zinc-100">
            Completed {lastSummary.totalAnalyzed} live website check
            {lastSummary.totalAnalyzed === 1 ? '' : 's'} —{' '}
            {lastSummary.highOpportunityCount} high opportunity
          </div>
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80 max-h-48 overflow-y-auto">
            {lastSummary.results.map((r) => (
              <li
                key={r.businessId}
                className="py-1.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1"
              >
                <span className="font-medium text-zinc-800 dark:text-zinc-200">
                  {r.businessName}
                </span>
                <span className="text-zinc-500">
                  <span className={opportunityTextClass(r.opportunityLevel)}>
                    {r.opportunityLevel} opportunity
                  </span>
                  {r.httpStatus ? ` · HTTP ${r.httpStatus}` : ''}
                  {r.cmsDetected ? ` · ${r.cmsDetected}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Candidate Selection Panel */}
      <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {FILTER_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setFilter(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === t.id
                    ? 'bg-[#0F766E]/12 text-[#0F766E] dark:bg-[#14B8A6]/15 dark:text-[#2DD4BF]'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-zinc-500 font-mono tabular-nums shrink-0">
            Max 15 sites / batch
          </span>
        </div>

        {loading ? (
          <div className="py-8 text-center text-sm text-zinc-500">
            Loading business websites...
          </div>
        ) : candidates.length === 0 ? (
          <div className="py-10 text-center text-xs text-zinc-500">
            No businesses match this website filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[740px]">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-2.5 pr-2 w-9">
                    <input
                      type="checkbox"
                      aria-label="Select up to 15 websites"
                      checked={
                        candidates.length > 0 &&
                        selectedIds.length === Math.min(candidates.length, 15)
                      }
                      onChange={toggleAll}
                      className="rounded border-zinc-300 dark:border-zinc-700 accent-[#0F766E] dark:accent-[#14B8A6] cursor-pointer"
                    />
                  </th>
                  <th className="py-2.5 px-3 font-medium">Business</th>
                  <th className="py-2.5 px-3 font-medium">Website</th>
                  <th className="py-2.5 px-3 font-medium">CMS / Tech</th>
                  <th className="py-2.5 px-3 font-medium">Opportunity</th>
                  <th className="py-2.5 px-3 font-medium">Last Check</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {candidates.map((c) => {
                  const checked = selectedIds.includes(c.id);
                  const safeUrl = safeExternalUrl(c.website);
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
                          onChange={() => toggleRow(c.id)}
                          aria-label={`Select ${c.businessName}`}
                          className="rounded border-zinc-300 dark:border-zinc-700 accent-[#0F766E] dark:accent-[#14B8A6] cursor-pointer"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">
                          {c.businessName}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {[c.industry, c.city].filter(Boolean).join(' · ') || 'Uncategorized'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        {safeUrl ? (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
                          >
                            <Globe className="w-3 h-3 shrink-0" />
                            <span className="truncate max-w-[180px]">
                              {c.websiteDomain || new URL(safeUrl).hostname}
                            </span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        ) : (
                          <span className="text-zinc-500">No website listed</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-zinc-600 dark:text-zinc-300">
                        {c.cmsOrTech || 'Not detected'}
                      </td>
                      <td className={`py-2.5 px-3 capitalize ${opportunityTextClass(c.lastOpportunityLevel)}`}>
                        {c.lastOpportunityLevel.replace('_', ' ')}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-500 whitespace-nowrap">
                        {c.lastAnalyzedAt
                          ? new Date(c.lastAnalyzedAt).toLocaleDateString()
                          : 'Never'}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          disabled={running}
                          onClick={() => void runAnalysis([c.id], c.id)}
                          className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline disabled:opacity-45 cursor-pointer"
                        >
                          {busyId === c.id ? 'Checking...' : 'Analyze'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Historical Findings Table */}
      <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Analysis history & findings
          </h2>
          <button
            type="button"
            onClick={() => void loadData(filter)}
            className="inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>
        </div>

        {analyses.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4">
            No website analyses recorded yet. Select one or more businesses above and click
            Analyze.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[760px]">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Business</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 font-medium">SSL</th>
                  <th className="py-2 px-3 font-medium">Mobile</th>
                  <th className="py-2 px-3 font-medium">CMS</th>
                  <th className="py-2 px-3 font-medium text-right">Load</th>
                  <th className="py-2 px-3 font-medium">Opportunity</th>
                  <th className="py-2 pl-3 font-medium text-right">Findings</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {analyses.map((row) => {
                  const isOpen = expandedId === row.id;
                  const safeUrl = safeExternalUrl(row.url);
                  return (
                    <AnalysisRowGroup key={row.id}>
                      <tr className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40">
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-zinc-900 dark:text-zinc-100">
                            {row.businessName || `#${row.businessId}`}
                          </div>
                          {safeUrl ? (
                            <a
                              href={safeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[11px] font-mono text-[#0F766E] dark:text-[#2DD4BF] hover:underline truncate max-w-[200px] inline-block"
                            >
                              {safeUrl}
                            </a>
                          ) : (
                            <span className="text-[11px] text-zinc-500">No website</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {row.httpStatus
                            ? row.httpStatus
                            : row.url
                              ? 'Unreachable'
                              : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-zinc-600 dark:text-zinc-300">
                          {row.url ? (row.hasSsl ? 'HTTPS' : 'HTTP only') : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-zinc-600 dark:text-zinc-300">
                          {row.mobileFriendly === null
                            ? '—'
                            : row.mobileFriendly
                              ? 'Viewport OK'
                              : 'Missing tag'}
                        </td>
                        <td className="py-2.5 px-3 text-zinc-600 dark:text-zinc-300">
                          {row.cmsDetected || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {row.loadTimeMs ? `${row.loadTimeMs} ms` : '—'}
                        </td>
                        <td className={`py-2.5 px-3 capitalize ${opportunityTextClass(row.opportunityLevel)}`}>
                          {row.opportunityLevel.replace('_', ' ')}
                        </td>
                        <td className="py-2.5 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isOpen ? null : row.id)}
                            className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                          >
                            <span>{isOpen ? 'Hide' : 'View'}</span>
                            {isOpen ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr className="bg-zinc-50/70 dark:bg-zinc-900/40">
                          <td colSpan={8} className="px-4 py-3 text-xs space-y-1.5">
                            <div className="text-[11px] text-zinc-500">
                              Checked {new Date(row.analyzedAt).toLocaleString()}
                              {row.hasContactInfo !== null
                                ? ` · Contact info on homepage: ${row.hasContactInfo ? 'Detected' : 'Not detected'}`
                                : ''}
                            </div>
                            <ul className="list-disc pl-5 space-y-1 text-zinc-700 dark:text-zinc-300">
                              {(row.findingsJson ?? []).map((f, idx) => (
                                <li key={idx}>{f}</li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      )}
                    </AnalysisRowGroup>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function AnalysisRowGroup({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
