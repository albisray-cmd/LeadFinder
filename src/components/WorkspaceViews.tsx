import { useEffect, useState, type FormEvent } from 'react';
import {
  Search,
  Plus,
  ExternalLink,
  Trash2,
  Download,
  ChevronDown,
  ChevronUp,
  Sun,
  Moon,
  Check,
  AlertCircle,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  ApiProviderItem,
  ApiUsageLogItem,
  BusinessRecord,
  EnrichmentHistoryItem,
  LeadNoteItem,
  LeadStatus,
  SearchFiltersState,
  SearchHistoryItem,
  SearchMode,
  SpreadsheetImportItem,
  UserProfile,
  WebsiteAnalysisItem,
} from '../types/app.ts';
import { LEAD_STATUS_LABELS } from '../types/app.ts';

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

const inputBase =
  'w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40 dark:focus:ring-[#14B8A6]/40 focus:border-[#0F766E] dark:focus:border-[#14B8A6]';

/* 1. Lead Finder (Phase 1 DB Search Foundation) */
export function LeadFinderView({
  refreshTick,
  onOpenAdd,
  onChanged,
}: {
  refreshTick: number;
  onOpenAdd: () => void;
  onChanged: () => void;
}) {
  const [query, setQuery] = useState('');
  const [industry, setIndustry] = useState('');
  const [city, setCity] = useState('');
  const [provinceState, setProvinceState] = useState('');
  const [country, setCountry] = useState('');
  const [results, setResults] = useState<BusinessRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const runSearch = async (recordHistory: boolean) => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (industry.trim()) params.set('industry', industry.trim());
      if (city.trim()) params.set('city', city.trim());
      if (provinceState.trim()) params.set('provinceState', provinceState.trim());
      if (country.trim()) params.set('country', country.trim());
      if (recordHistory) params.set('recordSearch', 'true');

      const res = await authFetch(`/api/businesses?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Search failed.');
      setResults(data.items ?? []);
      if (recordHistory) onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to query records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runSearch(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(true);
  };

  const clearFilters = () => {
    setQuery('');
    setIndustry('');
    setCity('');
    setProvinceState('');
    setCountry('');
    setTimeout(() => void runSearch(false), 0);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Lead Finder
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Phase 1 database-first search across your PostgreSQL business records. External API
            discovery providers connect in Phase 4.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAdd}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Business</span>
        </button>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Business name or keyword"
            aria-label="Business name or keyword"
            className={inputBase}
          />
          <input
            type="text"
            value={industry}
            onChange={(e) => setIndustry(e.target.value)}
            placeholder="Industry / category"
            aria-label="Industry or category"
            className={inputBase}
          />
          <input
            type="text"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            placeholder="City"
            aria-label="City"
            className={inputBase}
          />
          <input
            type="text"
            value={provinceState}
            onChange={(e) => setProvinceState(e.target.value)}
            placeholder="Province / State"
            aria-label="Province or State"
            className={inputBase}
          />
          <input
            type="text"
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            placeholder="Country"
            aria-label="Country"
            className={inputBase}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <span className="text-xs text-zinc-500 dark:text-zinc-400">
            Searches local PostgreSQL records first before calling any external API.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={clearFilters}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              Clear
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Search Database</span>
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-zinc-500">
            Searching database...
          </div>
        ) : results.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              No matching businesses in your database
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              Add a business manually to test PostgreSQL storage, or configure external discovery
              providers in API Management once Phase 4 is enabled.
            </p>
            <button
              type="button"
              onClick={onOpenAdd}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Business Record</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[920px]">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="py-3 px-4 font-medium">Business</th>
                  <th className="py-3 px-3 font-medium">Industry</th>
                  <th className="py-3 px-3 font-medium">Location</th>
                  <th className="py-3 px-3 font-medium">Email</th>
                  <th className="py-3 px-3 font-medium">Phone</th>
                  <th className="py-3 px-3 font-medium">Website</th>
                  <th className="py-3 px-3 font-medium">Source</th>
                  <th className="py-3 px-4 font-medium text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {results.map((biz) => {
                  const isOpen = expandedId === biz.id;
                  const safeWeb = safeExternalUrl(biz.website);
                  const safeSrc = safeExternalUrl(biz.sourceUrl);
                  const safeSocial = safeExternalUrl(biz.socialUrl);
                  const locText = [biz.city, biz.provinceState, biz.country]
                    .filter(Boolean)
                    .join(', ');
                  return (
                    <FragmentRow
                      key={biz.id}
                      isOpen={isOpen}
                      mainRow={
                        <tr className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors">
                          <td className="py-3 px-4">
                            <div className="font-medium text-zinc-900 dark:text-zinc-100">
                              {biz.businessName}
                            </div>
                            {biz.branchName && (
                              <div className="text-[11px] text-zinc-500">
                                {biz.branchName}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-zinc-600 dark:text-zinc-300">
                            {biz.industry || 'Not found'}
                          </td>
                          <td className="py-3 px-3 text-zinc-600 dark:text-zinc-300">
                            {locText || 'Not found'}
                          </td>
                          <td className="py-3 px-3 font-mono text-zinc-700 dark:text-zinc-300">
                            {biz.email || 'Not found'}
                          </td>
                          <td className="py-3 px-3 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                            {biz.phone || 'Not found'}
                          </td>
                          <td className="py-3 px-3">
                            {safeWeb ? (
                              <a
                                href={safeWeb}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
                              >
                                <span className="truncate max-w-[140px]">
                                  {new URL(safeWeb).hostname}
                                </span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ) : (
                              <span className="text-zinc-500">No website found</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-zinc-500 dark:text-zinc-400">
                            {safeSrc ? (
                              <a
                                href={safeSrc}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hover:underline"
                              >
                                {biz.sourceName}
                              </a>
                            ) : (
                              biz.sourceName
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setExpandedId(isOpen ? null : biz.id)}
                              className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                            >
                              <span>{isOpen ? 'Hide' : 'Inspect'}</span>
                              {isOpen ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </td>
                        </tr>
                      }
                      expandedRow={
                        <tr className="bg-zinc-50/70 dark:bg-zinc-900/40">
                          <td colSpan={8} className="px-4 py-4">
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                              <div>
                                <div className="text-zinc-500 mb-1">Full address</div>
                                <div className="text-zinc-800 dark:text-zinc-200">
                                  {biz.fullAddress || 'Not found'}
                                  {biz.postalCode ? ` · ${biz.postalCode}` : ''}
                                </div>
                              </div>
                              <div>
                                <div className="text-zinc-500 mb-1">Social profile</div>
                                {safeSocial ? (
                                  <a
                                    href={safeSocial}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
                                  >
                                    <span>Open social page</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </a>
                                ) : (
                                  <span className="text-zinc-500">Not found</span>
                                )}
                              </div>
                              <div>
                                <div className="text-zinc-500 mb-1">Record status</div>
                                <div className="text-zinc-800 dark:text-zinc-200">
                                  {biz.leadStatus
                                    ? LEAD_STATUS_LABELS[biz.leadStatus]
                                    : 'Unlinked'}
                                  {' · '}
                                  {biz.dataQualityStatus.replace('_', ' ')}
                                  {' · '}
                                  {biz.websiteStatus.replace(/_/g, ' ')}
                                </div>
                              </div>
                            </div>
                          </td>
                        </tr>
                      }
                    />
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function FragmentRow({
  isOpen,
  mainRow,
  expandedRow,
}: {
  isOpen: boolean;
  mainRow: React.ReactNode;
  expandedRow: React.ReactNode;
}) {
  return (
    <>
      {mainRow}
      {isOpen && expandedRow}
    </>
  );
}

/* 2. Saved Leads (Real DB CRUD + Status + Notes) */
export function SavedLeadsView({
  refreshTick,
  onOpenAdd,
  onChanged,
}: {
  refreshTick: number;
  onOpenAdd: () => void;
  onChanged: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState<'all' | LeadStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [leads, setLeads] = useState<BusinessRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedLead, setSelectedLead] = useState<BusinessRecord | null>(null);
  const [notes, setNotes] = useState<LeadNoteItem[]>([]);
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const loadLeads = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ savedOnly: 'true' });
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (searchTerm.trim()) params.set('q', searchTerm.trim());
      const res = await authFetch(`/api/businesses?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load leads.');
      setLeads(data.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load leads.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLeads();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick, statusFilter]);

  const handleStatusChange = async (leadId: number, status: LeadStatus) => {
    try {
      const res = await authFetch(`/api/leads/${leadId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      if (!res.ok) return;
      setLeads((prev) =>
        prev.map((item) =>
          item.leadId === leadId ? { ...item, leadStatus: status } : item,
        ),
      );
      if (selectedLead?.leadId === leadId) {
        setSelectedLead({ ...selectedLead, leadStatus: status });
      }
      onChanged();
    } catch {
      // handled cleanly by keeping existing state
    }
  };

  const handleDelete = async (businessId: number) => {
    try {
      const res = await authFetch(`/api/businesses/${businessId}`, {
        method: 'DELETE',
      });
      if (!res.ok) return;
      setLeads((prev) => prev.filter((item) => item.id !== businessId));
      if (selectedLead?.id === businessId) setSelectedLead(null);
      onChanged();
    } catch {
      // silent preserve
    }
  };

  const openLeadNotes = async (lead: BusinessRecord) => {
    setSelectedLead(lead);
    if (!lead.leadId) return;
    try {
      const res = await authFetch(`/api/leads/${lead.leadId}/notes`);
      const data = await res.json();
      if (res.ok) setNotes(data.notes ?? []);
    } catch {
      setNotes([]);
    }
  };

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedLead?.leadId || !noteText.trim()) return;
    setSavingNote(true);
    try {
      const res = await authFetch(`/api/leads/${selectedLead.leadId}/notes`, {
        method: 'POST',
        body: JSON.stringify({ content: noteText.trim() }),
      });
      const data = await res.json();
      if (res.ok && data.note) {
        setNotes((prev) => [data.note, ...prev]);
        setNoteText('');
      }
    } finally {
      setSavingNote(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Saved Leads
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Manage qualification status, internal notes, and branch contacts.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenAdd}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add Lead</span>
        </button>
      </div>

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto pb-1">
          {(['all', ...(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[])] as const).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === st
                    ? 'bg-[#0F766E]/12 text-[#0F766E] dark:bg-[#14B8A6]/15 dark:text-[#2DD4BF]'
                    : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                }`}
              >
                {st === 'all' ? 'All' : LEAD_STATUS_LABELS[st]}
              </button>
            ),
          )}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadLeads();
          }}
          className="flex items-center gap-2 w-full md:w-72"
        >
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter leads..."
            className={inputBase}
          />
          <button
            type="submit"
            className="px-3 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Apply
          </button>
        </form>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div
          className={`${
            selectedLead ? 'xl:col-span-8' : 'xl:col-span-12'
          } bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden`}
        >
          {loading ? (
            <div className="p-8 text-center text-sm text-zinc-500">
              Loading saved leads...
            </div>
          ) : leads.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                No saved leads match this filter
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Add a business record to begin tracking outreach status and notes.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[680px]">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-3 px-4 font-medium">Business</th>
                    <th className="py-3 px-3 font-medium">Location</th>
                    <th className="py-3 px-3 font-medium">Contact</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {leads.map((lead) => (
                    <tr
                      key={lead.id}
                      className={`hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors ${
                        selectedLead?.id === lead.id
                          ? 'bg-zinc-50 dark:bg-zinc-900/60'
                          : ''
                      }`}
                    >
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => void openLeadNotes(lead)}
                          className="text-left cursor-pointer"
                        >
                          <div className="font-medium text-zinc-900 dark:text-zinc-100 hover:text-[#0F766E] dark:hover:text-[#2DD4BF]">
                            {lead.businessName}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            {lead.industry || 'Uncategorized'}
                            {lead.branchName ? ` · ${lead.branchName}` : ''}
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-3 text-zinc-600 dark:text-zinc-300">
                        {[lead.city, lead.provinceState].filter(Boolean).join(', ') ||
                          'Not found'}
                      </td>
                      <td className="py-3 px-3 font-mono text-zinc-600 dark:text-zinc-300">
                        {lead.email || lead.phone || 'Not found'}
                      </td>
                      <td className="py-3 px-3">
                        {lead.leadId && lead.leadStatus ? (
                          <select
                            aria-label={`Status for ${lead.businessName}`}
                            value={lead.leadStatus}
                            onChange={(e) =>
                              void handleStatusChange(
                                lead.leadId!,
                                e.target.value as LeadStatus,
                              )
                            }
                            className="px-2 py-1 text-xs rounded-md bg-zinc-50 dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 focus:outline-none focus:border-[#0F766E] dark:focus:border-[#14B8A6]"
                          >
                            {(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map(
                              (st) => (
                                <option key={st} value={st}>
                                  {LEAD_STATUS_LABELS[st]}
                                </option>
                              ),
                            )}
                          </select>
                        ) : (
                          'Unreviewed'
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void openLeadNotes(lead)}
                            className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                          >
                            Notes
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(lead.id)}
                            aria-label={`Delete ${lead.businessName}`}
                            className="text-zinc-400 hover:text-red-600 dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {selectedLead && (
          <aside className="xl:col-span-4 bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-zinc-900 dark:text-zinc-50">
                  {selectedLead.businessName}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {selectedLead.industry || 'Uncategorized'}
                  {selectedLead.city ? ` · ${selectedLead.city}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLead(null)}
                className="text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
              >
                Close
              </button>
            </div>

            <form onSubmit={handleAddNote} className="space-y-2">
              <textarea
                rows={3}
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="Add an internal note or call summary..."
                className={inputBase}
              />
              <button
                type="submit"
                disabled={savingNote || !noteText.trim()}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] disabled:opacity-50 cursor-pointer"
              >
                {savingNote ? 'Saving...' : 'Save Note'}
              </button>
            </form>

            <div className="border-t border-zinc-200 dark:border-zinc-800 pt-3 space-y-3">
              <div className="text-xs font-medium text-zinc-500">Activity notes</div>
              {notes.length === 0 ? (
                <p className="text-xs text-zinc-500">No notes saved yet.</p>
              ) : (
                <ul className="space-y-2.5">
                  {notes.map((n) => (
                    <li
                      key={n.id}
                      className="text-xs bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-lg p-3 space-y-1"
                    >
                      <p className="text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap">
                        {n.content}
                      </p>
                      <div className="text-[11px] text-zinc-500">
                        {new Date(n.createdAt).toLocaleString()}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

/* 3. Data Enrichment (Phase 4 Queue & Real History) */
export function DataEnrichmentView({
  onNavigateApis,
}: {
  onNavigateApis: () => void;
}) {
  const [items, setItems] = useState<EnrichmentHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authFetch('/api/enrichments')
      .then((r) => r.json())
      .then((d) => setItems(d.items ?? []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Data Enrichment
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Field-specific enrichment runs in Phase 4 after external web search or contact APIs are
            configured.
          </p>
        </div>
        <button
          type="button"
          onClick={onNavigateApis}
          className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Check API Providers
        </button>
      </div>

      <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6">
        {loading ? (
          <p className="text-sm text-zinc-500">Loading enrichment history...</p>
        ) : items.length === 0 ? (
          <div className="py-8 text-center space-y-2 max-w-lg mx-auto">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              No enrichment jobs have been executed yet
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              When enrichment runs, Fieldmark inspects existing PostgreSQL fields first and only
              queries configured providers for missing websites, emails, phones, or social profiles.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Business</th>
                  <th className="py-2 px-3 font-medium">Provider</th>
                  <th className="py-2 px-3 font-medium">Requested</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 pl-3 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-4">{item.businessName || `#${item.businessId}`}</td>
                    <td className="py-2.5 px-3 font-mono">{item.providerKey}</td>
                    <td className="py-2.5 px-3">{item.requestedFields.join(', ')}</td>
                    <td className="py-2.5 px-3">{item.status}</td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-zinc-500">
                      {new Date(item.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* 4. Website Analysis (Phase 5 Real Check Records) */
export function WebsiteAnalysisView() {
  const [items, setItems] = useState<WebsiteAnalysisItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authFetch('/api/website-analyses')
      .then((r) => r.json())
      .then((d) => setItems(d.items ?? []))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Website Analysis
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
          On-demand website opportunity checks arrive in Phase 5. No site is ever flagged as
          broken or outdated without an actual HTTP and responsiveness check.
        </p>
      </div>

      <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6">
        {loading ? (
          <p className="text-sm text-zinc-500">Loading analysis records...</p>
        ) : items.length === 0 ? (
          <div className="py-8 text-center space-y-2 max-w-lg mx-auto">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              No website analyses recorded yet
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              The PostgreSQL <span className="font-mono">website_analyses</span> table is ready to
              store reachability, SSL, mobile responsiveness, CMS detection, load time, and
              preliminary opportunity levels.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Business</th>
                  <th className="py-2 px-3 font-medium">URL</th>
                  <th className="py-2 px-3 font-medium">CMS</th>
                  <th className="py-2 px-3 font-medium">Opportunity</th>
                  <th className="py-2 pl-3 font-medium text-right">Analyzed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {items.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 pr-4">{row.businessName || `#${row.businessId}`}</td>
                    <td className="py-2.5 px-3 font-mono">{row.url || 'No website'}</td>
                    <td className="py-2.5 px-3">{row.cmsDetected || 'Not detected'}</td>
                    <td className="py-2.5 px-3">{row.opportunityLevel}</td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-zinc-500">
                      {new Date(row.analyzedAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* 5. Spreadsheet Manager (Phase 3 Logs + Real Template Download) */
export function SpreadsheetManagerView() {
  const [items, setItems] = useState<SpreadsheetImportItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    authFetch('/api/imports')
      .then((r) => r.json())
      .then((d) => setItems(d.items ?? []))
      .finally(() => setLoading(false));
  }, []);

  const handleDownloadTemplate = async () => {
    setDownloading(true);
    try {
      const res = await authFetch('/api/templates/businesses.csv');
      if (!res.ok) return;
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'fieldmark_business_template.csv';
      link.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Spreadsheet Manager
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            CSV and Excel (.xlsx) import mapping, duplicate detection, and bulk export arrive in
            Phase 3. Download the database-aligned template now to prepare files.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleDownloadTemplate()}
          disabled={downloading}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
        >
          <Download className="w-4 h-4" />
          <span>{downloading ? 'Preparing...' : 'Download Template CSV'}</span>
        </button>
      </div>

      <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6">
        {loading ? (
          <p className="text-sm text-zinc-500">Loading import history...</p>
        ) : items.length === 0 ? (
          <div className="py-8 text-center space-y-2 max-w-lg mx-auto">
            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
              No spreadsheet imports logged yet
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Template includes columns for branch names, locations, email, phone, website, social
              links, and source attribution.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">File</th>
                  <th className="py-2 px-3 font-medium">Type</th>
                  <th className="py-2 px-3 font-medium text-right">Imported</th>
                  <th className="py-2 px-3 font-medium text-right">Duplicates</th>
                  <th className="py-2 pl-3 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {items.map((imp) => (
                  <tr key={imp.id}>
                    <td className="py-2.5 pr-4">{imp.fileName}</td>
                    <td className="py-2.5 px-3 uppercase">{imp.fileType}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {imp.importedRows} / {imp.totalRows}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {imp.duplicateRows}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-zinc-500">
                      {new Date(imp.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* 6. Search History */
export function SearchHistoryView({
  refreshTick,
  onRerunSearch,
}: {
  refreshTick: number;
  onRerunSearch?: (filters: Partial<SearchFiltersState>) => void;
}) {
  const [items, setItems] = useState<SearchHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    authFetch('/api/history/searches')
      .then((r) => r.json())
      .then((d) => setItems(d.items ?? []))
      .finally(() => setLoading(false));
  }, [refreshTick]);

  const handleRerun = (item: SearchHistoryItem) => {
    if (!onRerunSearch) return;
    const saved = (item.filtersJson ?? {}) as Record<string, unknown>;
    onRerunSearch({
      queryMode: (item.queryMode as SearchMode) || 'all',
      logic: saved.logic === 'OR' ? 'OR' : 'AND',
      q: item.searchQuery ?? '',
      industry: item.industry ?? '',
      country: item.country ?? '',
      provinceState: item.provinceState ?? '',
      city: item.city ?? '',
      municipality: item.municipality ?? '',
      postalCode: item.postalCode ?? '',
      radiusKm: item.radiusKm ? String(item.radiusKm) : '',
      hasEmail:
        saved.hasEmail === 'yes' || saved.hasEmail === 'no' ? saved.hasEmail : 'any',
      hasProfessionalEmail:
        saved.hasProfessionalEmail === 'yes' || saved.hasProfessionalEmail === 'no'
          ? saved.hasProfessionalEmail
          : 'any',
      hasPhone:
        saved.hasPhone === 'yes' || saved.hasPhone === 'no' ? saved.hasPhone : 'any',
      hasWebsite:
        saved.hasWebsite === 'yes' || saved.hasWebsite === 'no'
          ? saved.hasWebsite
          : 'any',
      hasSocial:
        saved.hasSocial === 'yes' || saved.hasSocial === 'no' ? saved.hasSocial : 'any',
      websiteCondition:
        typeof saved.websiteCondition === 'string' ? saved.websiteCondition : 'all',
      leadStatus: typeof saved.leadStatus === 'string' ? saved.leadStatus : 'all',
      dataQuality: typeof saved.dataQuality === 'string' ? saved.dataQuality : 'all',
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Search History
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
          Database and external search queries recorded with hit counts and caching metrics.
        </p>
      </div>

      <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-zinc-500">Loading history...</div>
        ) : items.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            No search queries logged yet. Run a search inside Lead Finder to record it here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[700px]">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Query</th>
                  <th className="py-3 px-3 font-medium">Location</th>
                  <th className="py-3 px-3 font-medium">Mode</th>
                  <th className="py-3 px-3 font-medium text-right">Results</th>
                  <th className="py-3 px-3 font-medium text-right">API Calls</th>
                  <th className="py-3 px-3 font-medium text-right">Timestamp</th>
                  <th className="py-3 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 px-4 font-medium text-zinc-900 dark:text-zinc-100">
                      {item.searchQuery || item.industry || 'Filtered query'}
                    </td>
                    <td className="py-3 px-3 text-zinc-600 dark:text-zinc-300">
                      {[item.city, item.provinceState, item.country]
                        .filter(Boolean)
                        .join(', ') || 'Any'}
                    </td>
                    <td className="py-3 px-3 text-zinc-500">{item.queryMode}</td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {item.resultCount}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {item.externalApiCalls}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-zinc-500">
                      {new Date(item.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {onRerunSearch && (
                        <button
                          type="button"
                          onClick={() => handleRerun(item)}
                          className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                        >
                          Re-run
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

/* 7. API Management (Real env status + budgets persisted in PostgreSQL) */
export function ApiManagementView({ onChanged }: { onChanged: () => void }) {
  const [providers, setProviders] = useState<ApiProviderItem[]>([]);
  const [logs, setLogs] = useState<ApiUsageLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [testingKey, setTestingKey] = useState<string | null>(null);
  const [testMessages, setTestMessages] = useState<
    Record<string, { ok: boolean; message: string }>
  >({});
  const [error, setError] = useState<string | null>(null);

  const loadProviders = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/providers');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load API providers.');
      setProviders(data.providers ?? []);
      setLogs(data.logs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load providers.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProviders();
  }, []);

  const updateProvider = async (
    key: string,
    patch: Partial<Pick<ApiProviderItem, 'isEnabled' | 'dailyLimit' | 'monthlyLimit' | 'cacheTtlHours'>>,
  ) => {
    setSavingKey(key);
    try {
      const res = await authFetch(`/api/providers/${key}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (res.ok && data.provider) {
        setProviders((prev) =>
          prev.map((p) =>
            p.providerKey === key
              ? { ...p, ...data.provider, isConfigured: p.isConfigured }
              : p,
          ),
        );
        onChanged();
      }
    } finally {
      setSavingKey(null);
    }
  };

  const testProviderConnection = async (key: string) => {
    setTestingKey(key);
    try {
      const res = await authFetch(`/api/providers/${key}/test`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        setTestMessages((prev) => ({
          ...prev,
          [key]: { ok: false, message: data.error || 'Connection test failed.' },
        }));
        return;
      }
      setTestMessages((prev) => ({
        ...prev,
        [key]: { ok: Boolean(data.ok), message: data.message || 'Checked.' },
      }));
      await loadProviders();
      onChanged();
    } catch (err) {
      setTestMessages((prev) => ({
        ...prev,
        [key]: {
          ok: false,
          message: err instanceof Error ? err.message : 'Unable to test provider.',
        },
      }));
    } finally {
      setTestingKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          API Management
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
          All provider credentials stay strictly in server-side environment secrets. Connection
          status reflects actual runtime configuration—never simulated values.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-zinc-500">Loading provider registry...</div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {providers.map((p) => (
            <div
              key={p.providerKey}
              className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                      {p.displayName}
                    </h2>
                    <span className="text-[11px] text-zinc-500">· {p.phaseLabel}</span>
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    {p.description}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  {p.isConfigured ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      <Check className="w-3.5 h-3.5" />
                      <span>Configured</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                      <AlertCircle className="w-3.5 h-3.5" />
                      <span>Not connected</span>
                    </span>
                  )}
                </div>
              </div>

              {!p.isConfigured && (
                <div className="text-xs text-zinc-600 dark:text-zinc-400 bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-lg px-3 py-2">
                  {p.setupInstructions}
                </div>
              )}

              <div className="grid grid-cols-3 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-zinc-500 block">Daily limit</span>
                  <input
                    type="number"
                    min={1}
                    max={100000}
                    defaultValue={p.dailyLimit}
                    onBlur={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isInteger(val) && val > 0 && val !== p.dailyLimit) {
                        void updateProvider(p.providerKey, { dailyLimit: val });
                      }
                    }}
                    className={`${inputBase} font-mono tabular-nums py-1.5`}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500 block">Monthly limit</span>
                  <input
                    type="number"
                    min={1}
                    max={1000000}
                    defaultValue={p.monthlyLimit}
                    onBlur={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isInteger(val) && val > 0 && val !== p.monthlyLimit) {
                        void updateProvider(p.providerKey, { monthlyLimit: val });
                      }
                    }}
                    className={`${inputBase} font-mono tabular-nums py-1.5`}
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-500 block">Cache TTL (hrs)</span>
                  <input
                    type="number"
                    min={1}
                    max={720}
                    defaultValue={p.cacheTtlHours}
                    onBlur={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isInteger(val) && val > 0 && val !== p.cacheTtlHours) {
                        void updateProvider(p.providerKey, { cacheTtlHours: val });
                      }
                    }}
                    className={`${inputBase} font-mono tabular-nums py-1.5`}
                  />
                </label>
              </div>

              {(testMessages[p.providerKey] || p.lastTestedAt) && (
                <div
                  className={`text-[11px] rounded-lg px-3 py-2 border ${
                    testMessages[p.providerKey]?.ok || p.lastTestStatus === 'ok'
                      ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400'
                      : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  <div>
                    {testMessages[p.providerKey]?.message ||
                      p.lastError ||
                      `Last test status: ${p.lastTestStatus || 'checked'}`}
                  </div>
                  {p.lastTestedAt && (
                    <div className="opacity-75 font-mono tabular-nums mt-0.5">
                      Tested {new Date(p.lastTestedAt).toLocaleString()}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800/80 text-xs">
                <div className="text-zinc-500 font-mono tabular-nums">
                  {p.totalRequests} reqs · {p.cacheHits} cached · {p.totalErrors} errors · $
                  {Number(p.totalCost || 0).toFixed(2)}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={testingKey === p.providerKey}
                    onClick={() => void testProviderConnection(p.providerKey)}
                    className="px-3 py-1.5 rounded-md font-medium border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-45"
                  >
                    {testingKey === p.providerKey ? 'Testing...' : 'Test Connection'}
                  </button>
                  <button
                    type="button"
                    disabled={!p.isConfigured || savingKey === p.providerKey}
                    onClick={() =>
                      void updateProvider(p.providerKey, { isEnabled: !p.isEnabled })
                    }
                    className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      p.isEnabled && p.isConfigured
                        ? 'bg-[#0F766E] text-white dark:bg-[#14B8A6] dark:text-[#09090B]'
                        : 'border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {p.isEnabled && p.isConfigured ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
        <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          API request history
        </h2>
        {logs.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4">
            No external API requests have been recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">Provider</th>
                  <th className="py-2 px-3 font-medium">Endpoint</th>
                  <th className="py-2 px-3 font-medium">Cache</th>
                  <th className="py-2 px-3 font-medium text-right">Status</th>
                  <th className="py-2 pl-3 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {logs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 pr-4 font-mono">{log.providerKey}</td>
                    <td className="py-2 px-3 font-mono">{log.endpoint}</td>
                    <td className="py-2 px-3">{log.cacheHit ? 'Hit' : 'Miss'}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums">
                      {log.statusCode ?? '—'}
                    </td>
                    <td className="py-2 pl-3 text-right font-mono tabular-nums text-zinc-500">
                      {new Date(log.createdAt).toLocaleString()}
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

/* 8. Settings (Theme + Workspace Profile + Phase Status) */
export function SettingsView({
  user,
  theme,
  onSetTheme,
  onUserUpdated,
  onSignOut,
}: {
  user: UserProfile;
  theme: 'dark' | 'light';
  onSetTheme: (next: 'dark' | 'light') => void;
  onUserUpdated: (next: UserProfile) => void;
  onSignOut: () => void;
}) {
  const [displayName, setDisplayName] = useState(user.displayName ?? '');
  const [companyName, setCompanyName] = useState(user.companyName ?? '');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    try {
      const res = await authFetch('/api/me/settings', {
        method: 'PATCH',
        body: JSON.stringify({
          displayName: displayName.trim() || null,
          companyName: companyName.trim() || null,
          themePreference: theme,
        }),
      });
      const data = await res.json();
      if (res.ok && data.user) {
        onUserUpdated(data.user);
        setSavedMsg('Settings saved to your account.');
      }
    } finally {
      setSaving(false);
    }
  };

  const phases = [
    { label: 'Phase 1 — Foundation', status: 'Active', detail: 'PostgreSQL schema (19 tables), Google authentication, navigation, dark/light theme, live Dashboard.' },
    { label: 'Phase 2 — Search Engine', status: 'Active', detail: '6 search modes, AND/OR logic, expandable filters, 15-column sortable table, 20-row pagination, branch linking, duplicate detection.' },
    { label: 'Phase 3 — Data Management', status: 'Active', detail: 'Excel/CSV upload mapper, duplicate preview & rules, formula-safe bulk export, lead tags, follow-up reminders, record editing, and Google Sheets readiness check.' },
    { label: 'Phase 4 — API Integration', status: 'Active', detail: 'Google Places, Brave, Bing, SerpAPI, Tavily, Hunter adapters, response caching, daily/monthly budgets, connection tests, and field-specific enrichment.' },
    { label: 'Phase 5 — Advanced Features', status: 'Active', detail: 'On-demand website reachability, HTTP status, SSL, mobile viewport, contact link, load speed, CMS detection, and opportunity scoring.' },
  ];

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          Settings
        </h1>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
          Configure appearance, workspace details, and account preferences.
        </p>
      </div>

      <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
        <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Appearance
        </h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSetTheme('dark')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              theme === 'dark'
                ? 'bg-[#14B8A6]/15 border-[#14B8A6] text-[#2DD4BF]'
                : 'border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
            <span>Dark mode (default)</span>
          </button>
          <button
            type="button"
            onClick={() => onSetTheme('light')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
              theme === 'light'
                ? 'bg-[#0F766E]/10 border-[#0F766E] text-[#0F766E]'
                : 'border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            <span>Light mode</span>
          </button>
        </div>
      </section>

      <form
        onSubmit={handleSave}
        className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
      >
        <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Workspace profile
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1">
            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400 block">
              Display name
            </span>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className={inputBase}
            />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400 block">
              Business / agency name
            </span>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="e.g. Northstar Web Studio"
              className={inputBase}
            />
          </label>
        </div>
        <div className="text-xs text-zinc-500">Signed in as {user.email}</div>
        {savedMsg && (
          <div className="text-xs text-emerald-700 dark:text-emerald-400">{savedMsg}</div>
        )}
        <div className="flex items-center justify-between pt-2">
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] disabled:opacity-60 cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </form>

      <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
        <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Implementation roadmap
        </h2>
        <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/80 text-xs">
          {phases.map((phase) => (
            <li key={phase.label} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="font-medium text-zinc-900 dark:text-zinc-100">
                  {phase.label}
                </div>
                <p className="text-zinc-500 dark:text-zinc-400">{phase.detail}</p>
              </div>
              <span
                className={`shrink-0 font-medium ${
                  phase.status === 'Active'
                    ? 'text-[#0F766E] dark:text-[#2DD4BF]'
                    : 'text-zinc-500'
                }`}
              >
                {phase.status}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
