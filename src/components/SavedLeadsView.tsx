import { useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  Download,
  Trash2,
  ExternalLink,
  Calendar,
  Tag as TagIcon,
  Pencil,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  DetailedLeadRecord,
  LeadNoteItem,
  LeadStatus,
  LeadTagItem,
} from '../types/app.ts';
import { LEAD_STATUS_LABELS } from '../types/app.ts';
import {
  downloadRecordsAsCsv,
  downloadRecordsAsXlsx,
} from '../utils/spreadsheet.ts';
import { formatCombinedAddress } from '../utils/address.ts';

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
  'w-full px-3 py-2 text-xs sm:text-sm rounded-lg bg-white dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#0F766E]/40 dark:focus:ring-[#14B8A6]/40 focus:border-[#0F766E] dark:focus:border-[#14B8A6]';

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
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [followUpOnly, setFollowUpOnly] = useState(false);
  const [q, setQ] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [industryFilter, setIndustryFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');

  const [leads, setLeads] = useState<DetailedLeadRecord[]>([]);
  const [tags, setTags] = useState<LeadTagItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newTagName, setNewTagName] = useState('');
  const [showTagManager, setShowTagManager] = useState(false);

  const [activeLead, setActiveLead] = useState<DetailedLeadRecord | null>(null);
  const [notes, setNotes] = useState<LeadNoteItem[]>([]);
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState({
    businessName: '',
    branchName: '',
    industry: '',
    fullAddress: '',
    city: '',
    provinceState: '',
    country: '',
    postalCode: '',
    email: '',
    phone: '',
    website: '',
    cmsOrTech: '',
    socialUrl: '',
    description: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (tagFilter !== 'all') params.set('tagId', tagFilter);
      if (followUpOnly) params.set('followUpOnly', 'true');
      if (q.trim()) params.set('q', q.trim());
      if (locationFilter.trim()) params.set('location', locationFilter.trim());
      if (industryFilter.trim()) params.set('industry', industryFilter.trim());
      if (sourceFilter.trim()) params.set('source', sourceFilter.trim());

      const [leadsRes, tagsRes] = await Promise.all([
        authFetch(`/api/leads?${params.toString()}`),
        authFetch('/api/tags'),
      ]);
      const leadsData = await leadsRes.json();
      const tagsData = await tagsRes.json();
      if (!leadsRes.ok) throw new Error(leadsData.error || 'Failed to load leads.');
      setLeads(leadsData.items ?? []);
      if (tagsRes.ok) setTags(tagsData.tags ?? []);

      if (activeLead) {
        const refreshed = (leadsData.items ?? []).find(
          (i: DetailedLeadRecord) => i.id === activeLead.id,
        );
        if (refreshed) setActiveLead(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load leads.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick, statusFilter, tagFilter, followUpOnly]);

  const openDetail = async (lead: DetailedLeadRecord) => {
    setActiveLead(lead);
    setEditing(false);
    setEditDraft({
      businessName: lead.businessName,
      branchName: lead.branchName ?? '',
      industry: lead.industry ?? '',
      fullAddress: lead.fullAddress ?? '',
      city: lead.city ?? '',
      provinceState: lead.provinceState ?? '',
      country: lead.country ?? '',
      postalCode: lead.postalCode ?? '',
      email: lead.email ?? '',
      phone: lead.phone ?? '',
      website: lead.website ?? '',
      cmsOrTech: lead.cmsOrTech ?? '',
      socialUrl: lead.socialUrl ?? '',
      description: lead.description ?? '',
    });
    if (!lead.leadId) return;
    try {
      const res = await authFetch(`/api/leads/${lead.leadId}/notes`);
      const data = await res.json();
      if (res.ok) setNotes(data.notes ?? []);
    } catch {
      setNotes([]);
    }
  };

  const handleStatusChange = async (leadId: number, status: LeadStatus) => {
    const res = await authFetch(`/api/leads/${leadId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (!res.ok) return;
    setLeads((prev) =>
      prev.map((item) =>
        item.leadId === leadId ? { ...item, leadStatus: status } : item,
      ),
    );
    if (activeLead?.leadId === leadId) {
      setActiveLead({ ...activeLead, leadStatus: status });
    }
    onChanged();
  };

  const handleFollowUpChange = async (leadId: number, dateValue: string) => {
    const res = await authFetch(`/api/leads/${leadId}`, {
      method: 'PATCH',
      body: JSON.stringify({ followUpAt: dateValue ? new Date(dateValue).toISOString() : null }),
    });
    if (!res.ok) return;
    const nextIso = dateValue ? new Date(dateValue).toISOString() : null;
    setLeads((prev) =>
      prev.map((item) =>
        item.leadId === leadId ? { ...item, followUpAt: nextIso } : item,
      ),
    );
    if (activeLead?.leadId === leadId) {
      setActiveLead({ ...activeLead, followUpAt: nextIso });
    }
  };

  const handleToggleTagOnLead = async (lead: DetailedLeadRecord, tagId: number) => {
    if (!lead.leadId) return;
    const hasTag = lead.tags.some((t) => t.id === tagId);
    const nextIds = hasTag
      ? lead.tags.filter((t) => t.id !== tagId).map((t) => t.id)
      : [...lead.tags.map((t) => t.id), tagId];
    const res = await authFetch(`/api/leads/${lead.leadId}/tags`, {
      method: 'PUT',
      body: JSON.stringify({ tagIds: nextIds }),
    });
    if (!res.ok) return;
    const nextTags = tags.filter((t) => nextIds.includes(t.id));
    setLeads((prev) =>
      prev.map((item) => (item.id === lead.id ? { ...item, tags: nextTags } : item)),
    );
    if (activeLead?.id === lead.id) {
      setActiveLead({ ...activeLead, tags: nextTags });
    }
  };

  const handleCreateTag = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTagName.trim()) return;
    const res = await authFetch('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ name: newTagName.trim(), color: '#0D9488' }),
    });
    const data = await res.json();
    if (res.ok && data.tag) {
      setTags((prev) => [...prev.filter((t) => t.id !== data.tag.id), data.tag]);
      setNewTagName('');
    }
  };

  const handleDeleteTag = async (tagId: number) => {
    const res = await authFetch(`/api/tags/${tagId}`, { method: 'DELETE' });
    if (!res.ok) return;
    setTags((prev) => prev.filter((t) => t.id !== tagId));
    setLeads((prev) =>
      prev.map((l) => ({ ...l, tags: l.tags.filter((t) => t.id !== tagId) })),
    );
    if (tagFilter === String(tagId)) setTagFilter('all');
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeLead) return;
    setSavingEdit(true);
    try {
      const res = await authFetch(`/api/businesses/${activeLead.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          businessName: editDraft.businessName.trim() || activeLead.businessName,
          branchName: editDraft.branchName.trim() || null,
          industry: editDraft.industry.trim() || null,
          fullAddress: editDraft.fullAddress.trim() || null,
          city: editDraft.city.trim() || null,
          provinceState: editDraft.provinceState.trim() || null,
          country: editDraft.country.trim() || null,
          postalCode: editDraft.postalCode.trim() || null,
          email: editDraft.email.trim() || null,
          phone: editDraft.phone.trim() || null,
          website: editDraft.website.trim() || null,
          cmsOrTech: editDraft.cmsOrTech.trim() || null,
          socialUrl: editDraft.socialUrl.trim() || null,
          description: editDraft.description.trim() || null,
        }),
      });
      if (res.ok) {
        setEditing(false);
        onChanged();
        await loadData();
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleAddNote = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeLead?.leadId || !noteText.trim()) return;
    setSavingNote(true);
    try {
      const res = await authFetch(`/api/leads/${activeLead.leadId}/notes`, {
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

  const handleDeleteLead = async (businessId: number) => {
    const res = await authFetch(`/api/businesses/${businessId}`, {
      method: 'DELETE',
    });
    if (!res.ok) return;
    setLeads((prev) => prev.filter((item) => item.id !== businessId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(businessId);
      return next;
    });
    if (activeLead?.id === businessId) setActiveLead(null);
    onChanged();
  };

  const handleBulkStatus = async (status: LeadStatus) => {
    const leadIds = leads
      .filter((l) => selectedIds.has(l.id) && l.leadId)
      .map((l) => l.leadId!);
    if (leadIds.length === 0) return;
    const res = await authFetch('/api/leads/bulk-status', {
      method: 'POST',
      body: JSON.stringify({ leadIds, status }),
    });
    if (res.ok) {
      setSelectedIds(new Set());
      onChanged();
      await loadData();
    }
  };

  const exportList = (format: 'csv' | 'xlsx', onlySelected: boolean) => {
    const target = onlySelected
      ? leads.filter((l) => selectedIds.has(l.id))
      : leads;
    if (target.length === 0) return;
    const name = onlySelected ? 'fieldmark_selected_leads' : 'fieldmark_leads';
    if (format === 'xlsx') downloadRecordsAsXlsx(target, `${name}.xlsx`);
    else downloadRecordsAsCsv(target, `${name}.csv`);
  };

  const toggleAllSelected = () => {
    if (selectedIds.size === leads.length && leads.length > 0) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(leads.map((l) => l.id)));
    }
  };

  const toggleOne = (id: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Saved Leads
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Edit business records, manage tags, schedule follow-ups, track notes, and export
            selected prospects.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowTagManager((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
          >
            <TagIcon className="w-3.5 h-3.5" />
            <span>Manage Tags</span>
          </button>
          <button
            type="button"
            disabled={leads.length === 0}
            onClick={() => exportList('csv', false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer whitespace-nowrap disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            disabled={leads.length === 0}
            onClick={() => exportList('xlsx', false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer whitespace-nowrap disabled:opacity-45"
          >
            <Download className="w-3.5 h-3.5" />
            <span>XLSX</span>
          </button>
          <button
            type="button"
            onClick={onOpenAdd}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Lead</span>
          </button>
        </div>
      </div>

      {/* Inline Tag Manager */}
      {showTagManager && (
        <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
              Lead tags
            </h2>
            <button
              type="button"
              onClick={() => setShowTagManager(false)}
              className="text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
              aria-label="Close tag manager"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <form onSubmit={handleCreateTag} className="flex items-center gap-2 max-w-sm">
            <input
              type="text"
              value={newTagName}
              onChange={(e) => setNewTagName(e.target.value)}
              placeholder="New tag (e.g. No website, High priority)"
              className={inputBase}
            />
            <button
              type="submit"
              className="px-3 py-2 text-xs font-medium rounded-lg bg-[#0F766E] dark:bg-[#14B8A6] text-white dark:text-[#09090B] whitespace-nowrap cursor-pointer"
            >
              Add Tag
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            {tags.length === 0 ? (
              <span className="text-xs text-zinc-500">No tags created yet.</span>
            ) : (
              tags.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void handleDeleteTag(t.id)}
                  title="Click to delete tag"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:border-red-400 cursor-pointer"
                >
                  <span>{t.name}</span>
                  <X className="w-3 h-3 text-zinc-400" />
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* Status tabs & multi-field filter bar */}
      <div className="space-y-3">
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
            void loadData();
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5"
        >
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search leads..."
            className={inputBase}
          />
          <input
            type="text"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            placeholder="Location..."
            className={inputBase}
          />
          <input
            type="text"
            value={industryFilter}
            onChange={(e) => setIndustryFilter(e.target.value)}
            placeholder="Category..."
            className={inputBase}
          />
          <input
            type="text"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            placeholder="Source..."
            className={inputBase}
          />
          <select
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
            className={inputBase}
          >
            <option value="all">All tags</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFollowUpOnly((f) => !f)}
              className={`px-2.5 py-2 text-xs font-medium rounded-lg border whitespace-nowrap cursor-pointer ${
                followUpOnly
                  ? 'border-[#0F766E] bg-[#0F766E]/10 text-[#0F766E] dark:border-[#14B8A6] dark:text-[#2DD4BF]'
                  : 'border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
              }`}
            >
              Follow-ups
            </button>
            <button
              type="submit"
              className="flex-1 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              Filter
            </button>
          </div>
        </form>
      </div>

      {/* Bulk action bar */}
      {selectedIds.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 px-4 py-2.5 text-xs">
          <span className="font-medium text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
            {selectedIds.size} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleBulkStatus('qualified')}
              className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-800 cursor-pointer"
            >
              Mark Qualified
            </button>
            <button
              type="button"
              onClick={() => void handleBulkStatus('contacted')}
              className="px-2.5 py-1 rounded border border-zinc-300 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-800 cursor-pointer"
            >
              Mark Contacted
            </button>
            <button
              type="button"
              onClick={() => exportList('csv', true)}
              className="px-2.5 py-1 rounded bg-[#0F766E] dark:bg-[#14B8A6] text-white dark:text-[#09090B] cursor-pointer"
            >
              Export Selected CSV
            </button>
            <button
              type="button"
              onClick={() => exportList('xlsx', true)}
              className="px-2.5 py-1 rounded border border-[#0F766E] dark:border-[#14B8A6] text-[#0F766E] dark:text-[#2DD4BF] cursor-pointer"
            >
              Export Selected XLSX
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div
          className={`${
            activeLead ? 'xl:col-span-7' : 'xl:col-span-12'
          } bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden`}
        >
          {loading ? (
            <div className="p-8 text-center text-sm text-zinc-500">
              Loading saved leads...
            </div>
          ) : leads.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                No saved leads match these filters
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Add a lead manually or import a CSV/Excel spreadsheet to build your pipeline.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[740px]">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-3 px-3 w-9">
                      <input
                        type="checkbox"
                        aria-label="Select all leads"
                        checked={leads.length > 0 && selectedIds.size === leads.length}
                        onChange={toggleAllSelected}
                      />
                    </th>
                    <th className="py-3 px-3 font-medium">Business</th>
                    <th className="py-3 px-3 font-medium">Address</th>
                    <th className="py-3 px-3 font-medium">Tags</th>
                    <th className="py-3 px-3 font-medium">Follow-up</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {leads.map((lead) => (
                    <tr
                      key={lead.id}
                      className={`hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition-colors ${
                        activeLead?.id === lead.id ? 'bg-zinc-50 dark:bg-zinc-900/60' : ''
                      }`}
                    >
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${lead.businessName}`}
                          checked={selectedIds.has(lead.id)}
                          onChange={() => toggleOne(lead.id)}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <button
                          type="button"
                          onClick={() => void openDetail(lead)}
                          className="text-left cursor-pointer"
                        >
                          <div className="font-medium text-zinc-900 dark:text-zinc-100 hover:text-[#0F766E] dark:hover:text-[#2DD4BF]">
                            {lead.businessName}
                          </div>
                          <div className="text-[11px] text-zinc-500">
                            {lead.industry || 'Uncategorized'}
                            {lead.branchName ? ` · ${lead.branchName}` : ''}
                            {lead.notesCount > 0 ? ` · ${lead.notesCount} notes` : ''}
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-3 text-zinc-600 dark:text-zinc-300 min-w-[220px] max-w-[340px]">
                        {formatCombinedAddress(lead) || 'Not found'}
                      </td>
                      <td className="py-3 px-3 text-zinc-500 dark:text-zinc-400">
                        {lead.tags.length > 0
                          ? lead.tags.map((t) => t.name).join(' · ')
                          : '—'}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                        {lead.followUpAt
                          ? new Date(lead.followUpAt).toLocaleDateString()
                          : '—'}
                      </td>
                      <td className="py-3 px-3">
                        {lead.leadId && lead.leadStatus && (
                          <select
                            aria-label={`Status for ${lead.businessName}`}
                            value={lead.leadStatus}
                            onChange={(e) =>
                              void handleStatusChange(
                                lead.leadId!,
                                e.target.value as LeadStatus,
                              )
                            }
                            className="px-2 py-1 text-[11px] rounded-md bg-zinc-50 dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700"
                          >
                            {(Object.keys(LEAD_STATUS_LABELS) as LeadStatus[]).map(
                              (st) => (
                                <option key={st} value={st}>
                                  {LEAD_STATUS_LABELS[st]}
                                </option>
                              ),
                            )}
                          </select>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => void openDetail(lead)}
                            className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
                          >
                            Details
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteLead(lead.id)}
                            aria-label={`Delete ${lead.businessName}`}
                            className="text-zinc-400 hover:text-red-500 cursor-pointer"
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

        {/* Lead Detail & Edit Panel */}
        {activeLead && (
          <aside className="xl:col-span-5 bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-lg font-semibold text-zinc-900 dark:text-zinc-50">
                  {activeLead.businessName}
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  {activeLead.industry || 'Uncategorized'}
                  {activeLead.branchName ? ` · ${activeLead.branchName}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditing((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{editing ? 'Cancel' : 'Edit'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveLead(null)}
                  aria-label="Close detail panel"
                  className="p-1 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {editing ? (
              <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-zinc-500 block">Business name</span>
                    <input
                      required
                      value={editDraft.businessName}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, businessName: e.target.value })
                      }
                      className={inputBase}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-500 block">Branch name</span>
                    <input
                      value={editDraft.branchName}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, branchName: e.target.value })
                      }
                      className={inputBase}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-zinc-500 block">Industry</span>
                    <input
                      value={editDraft.industry}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, industry: e.target.value })
                      }
                      className={inputBase}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-500 block">CMS / Tech</span>
                    <input
                      value={editDraft.cmsOrTech}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, cmsOrTech: e.target.value })
                      }
                      className={inputBase}
                    />
                  </label>
                </div>
                <label className="space-y-1 block">
                  <span className="text-zinc-500 block">Full address</span>
                  <input
                    value={editDraft.fullAddress}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, fullAddress: e.target.value })
                    }
                    className={inputBase}
                  />
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-zinc-500 block">City</span>
                    <input
                      value={editDraft.city}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, city: e.target.value })
                      }
                      className={inputBase}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-500 block">Province / State</span>
                    <input
                      value={editDraft.provinceState}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, provinceState: e.target.value })
                      }
                      className={inputBase}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-zinc-500 block">Email</span>
                    <input
                      type="email"
                      value={editDraft.email}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, email: e.target.value })
                      }
                      className={inputBase}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-500 block">Phone</span>
                    <input
                      value={editDraft.phone}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, phone: e.target.value })
                      }
                      className={inputBase}
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="space-y-1">
                    <span className="text-zinc-500 block">Website</span>
                    <input
                      value={editDraft.website}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, website: e.target.value })
                      }
                      className={inputBase}
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-500 block">Facebook / Social</span>
                    <input
                      value={editDraft.socialUrl}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, socialUrl: e.target.value })
                      }
                      className={inputBase}
                    />
                  </label>
                </div>
                <label className="space-y-1 block">
                  <span className="text-zinc-500 block">Description</span>
                  <textarea
                    rows={2}
                    value={editDraft.description}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, description: e.target.value })
                    }
                    className={inputBase}
                  />
                </label>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="px-3 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-3.5 py-1.5 rounded-md bg-[#0F766E] dark:bg-[#14B8A6] text-white dark:text-[#09090B] cursor-pointer disabled:opacity-50"
                  >
                    {savingEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4 text-xs">
                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-zinc-600 dark:text-zinc-300">
                  <div>
                    <dt className="text-zinc-500">Email</dt>
                    <dd className="font-mono break-all">{activeLead.email || 'Not found'}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Phone</dt>
                    <dd className="font-mono tabular-nums">{activeLead.phone || 'Not found'}</dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Website</dt>
                    <dd>
                      {safeExternalUrl(activeLead.website) ? (
                        <a
                          href={safeExternalUrl(activeLead.website)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
                        >
                          <span>{activeLead.websiteDomain || 'Visit'}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        'No website found'
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Social</dt>
                    <dd>
                      {safeExternalUrl(activeLead.socialUrl) ? (
                        <a
                          href={safeExternalUrl(activeLead.socialUrl)!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[#0F766E] dark:text-[#2DD4BF] hover:underline"
                        >
                          <span>Open page</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        'Not found'
                      )}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-zinc-500">Address</dt>
                    <dd>{formatCombinedAddress(activeLead) || 'Not found'}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-zinc-500">Source history</dt>
                    <dd>
                      {activeLead.sourceName}
                      {activeLead.retrievedAt
                        ? ` · Retrieved ${new Date(activeLead.retrievedAt).toLocaleString()}`
                        : ''}
                    </dd>
                  </div>
                </dl>

                {/* Follow-up Reminder */}
                {activeLead.leadId && (
                  <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5">
                    <label className="text-xs font-medium text-zinc-700 dark:text-zinc-300 inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                      <span>Follow-up reminder</span>
                    </label>
                    <input
                      type="date"
                      value={
                        activeLead.followUpAt
                          ? activeLead.followUpAt.slice(0, 10)
                          : ''
                      }
                      onChange={(e) =>
                        void handleFollowUpChange(activeLead.leadId!, e.target.value)
                      }
                      className={inputBase}
                    />
                  </div>
                )}

                {/* Tag assignment */}
                {activeLead.leadId && (
                  <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
                    <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Assigned tags
                    </div>
                    {tags.length === 0 ? (
                      <p className="text-[11px] text-zinc-500">
                        Create tags via “Manage Tags” above to organize leads.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {tags.map((t) => {
                          const assigned = activeLead.tags.some((x) => x.id === t.id);
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => void handleToggleTagOnLead(activeLead, t.id)}
                              className={`px-2.5 py-1 text-[11px] rounded-md border transition-colors cursor-pointer ${
                                assigned
                                  ? 'bg-[#0F766E]/12 border-[#0F766E] text-[#0F766E] dark:bg-[#14B8A6]/15 dark:border-[#14B8A6] dark:text-[#2DD4BF]'
                                  : 'border-zinc-300 dark:border-zinc-700 text-zinc-500'
                              }`}
                            >
                              {t.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Notes section */}
            <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Internal notes
              </div>
              <form onSubmit={handleAddNote} className="space-y-2">
                <textarea
                  rows={2}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Add an outreach note or call summary..."
                  className={inputBase}
                />
                <button
                  type="submit"
                  disabled={savingNote || !noteText.trim()}
                  className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#0F766E] dark:bg-[#14B8A6] text-white dark:text-[#09090B] disabled:opacity-50 cursor-pointer"
                >
                  {savingNote ? 'Saving...' : 'Save Note'}
                </button>
              </form>
              {notes.length === 0 ? (
                <p className="text-xs text-zinc-500">No notes saved yet.</p>
              ) : (
                <ul className="space-y-2 max-h-56 overflow-y-auto">
                  {notes.map((n) => (
                    <li
                      key={n.id}
                      className="text-xs bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 rounded-lg p-3 space-y-1"
                    >
                      <p className="text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap">
                        {n.content}
                      </p>
                      <div className="text-[11px] text-zinc-500 font-mono tabular-nums">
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
