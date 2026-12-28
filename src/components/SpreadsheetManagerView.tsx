import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Download,
  FileSpreadsheet,
  AlertCircle,
  CheckCircle2,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { ApiProviderItem, SpreadsheetImportItem } from '../types/app.ts';
import {
  autoGuessMapping,
  downloadRecordsAsCsv,
  downloadRecordsAsXlsx,
  downloadTemplateXlsx,
  parseSpreadsheetFile,
  type ParsedSheetData,
} from '../utils/spreadsheet.ts';

const DB_FIELD_OPTIONS: Array<{ key: string; label: string; required?: boolean }> = [
  { key: 'businessName', label: 'Business Name', required: true },
  { key: 'branchName', label: 'Branch Name' },
  { key: 'industry', label: 'Industry / Category' },
  { key: 'fullAddress', label: 'Full Address' },
  { key: 'streetAddress', label: 'Street Address' },
  { key: 'barangayDistrict', label: 'Barangay / District' },
  { key: 'municipality', label: 'Municipality' },
  { key: 'city', label: 'City' },
  { key: 'provinceState', label: 'Province / State' },
  { key: 'country', label: 'Country' },
  { key: 'postalCode', label: 'Postal Code' },
  { key: 'email', label: 'Email Address' },
  { key: 'phone', label: 'Phone Number' },
  { key: 'website', label: 'Website URL' },
  { key: 'facebookUrl', label: 'Facebook / Social URL' },
  { key: 'rating', label: 'Rating' },
  { key: 'reviewCount', label: 'Review Count' },
  { key: 'cmsOrTech', label: 'Website CMS / Tech' },
  { key: 'description', label: 'Description' },
  { key: 'sourceName', label: 'Source Name' },
  { key: 'sourceUrl', label: 'Source URL' },
];

interface DuplicatePreviewState {
  totalRows: number;
  newCount: number;
  duplicateDbCount: number;
  duplicateFileCount: number;
  rows: Array<{
    index: number;
    businessName: string;
    status: 'new' | 'duplicate_db' | 'duplicate_file';
    reason: string | null;
    existingId: number | null;
  }>;
}

const selectClass =
  'w-full px-2.5 py-1.5 text-xs rounded-md bg-white dark:bg-[#09090B] border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0F766E] dark:focus:border-[#14B8A6]';

export function SpreadsheetManagerView({
  onChanged,
}: {
  onChanged: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [history, setHistory] = useState<SpreadsheetImportItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [sheetsConfigured, setSheetsConfigured] = useState(false);

  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedSheetData | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [duplicateRule, setDuplicateRule] = useState<'skip' | 'update' | 'keep_both'>('skip');
  const [saveAsLeads, setSaveAsLeads] = useState(true);

  const [preview, setPreview] = useState<DuplicatePreviewState | null>(null);
  const [checkingPreview, setCheckingPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summaryMsg, setSummaryMsg] = useState<string | null>(null);

  const loadHistory = async () => {
    setLoadingHistory(true);
    try {
      const [impRes, provRes] = await Promise.all([
        authFetch('/api/imports'),
        authFetch('/api/providers'),
      ]);
      const impData = await impRes.json();
      if (impRes.ok) setHistory(impData.items ?? []);
      if (provRes.ok) {
        const provData = await provRes.json();
        const sheets = (provData.providers ?? []).find(
          (p: ApiProviderItem) => p.providerKey === 'google_sheets',
        );
        setSheetsConfigured(Boolean(sheets?.isConfigured));
      }
    } finally {
      setLoadingHistory(false);
    }
  };

  useEffect(() => {
    void loadHistory();
  }, []);

  const buildMappedRows = () => {
    if (!parsed) return [];
    return parsed.rows.map((raw) => {
      const getVal = (key: string) => {
        const col = mapping[key];
        if (!col) return null;
        const val = raw[col]?.trim();
        return val ? val : null;
      };
      const ratingRaw = getVal('rating');
      const reviewRaw = getVal('reviewCount');
      const ratingNum = ratingRaw ? Number(ratingRaw) : null;
      const reviewNum = reviewRaw ? parseInt(reviewRaw.replace(/,/g, ''), 10) : null;

      return {
        businessName: getVal('businessName') ?? '',
        branchName: getVal('branchName'),
        industry: getVal('industry'),
        fullAddress: getVal('fullAddress'),
        streetAddress: getVal('streetAddress'),
        barangayDistrict: getVal('barangayDistrict'),
        municipality: getVal('municipality'),
        city: getVal('city'),
        provinceState: getVal('provinceState'),
        country: getVal('country'),
        postalCode: getVal('postalCode'),
        email: getVal('email'),
        phone: getVal('phone'),
        website: getVal('website'),
        facebookUrl: getVal('facebookUrl'),
        rating:
          ratingNum !== null && !Number.isNaN(ratingNum) && ratingNum >= 0 && ratingNum <= 5
            ? ratingNum
            : null,
        reviewCount:
          reviewNum !== null && !Number.isNaN(reviewNum) && reviewNum >= 0
            ? reviewNum
            : null,
        cmsOrTech: getVal('cmsOrTech'),
        description: getVal('description'),
        sourceName: getVal('sourceName'),
        sourceUrl: getVal('sourceUrl'),
      };
    });
  };

  const handleFileSelected = async (file: File | null) => {
    if (!file) return;
    setError(null);
    setSummaryMsg(null);
    setPreview(null);
    try {
      const data = await parseSpreadsheetFile(file);
      setFileName(file.name);
      setParsed(data);
      setMapping(autoGuessMapping(data.headers));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to parse spreadsheet.');
      setParsed(null);
    }
  };

  const handleRunPreview = async () => {
    if (!mapping.businessName) {
      setError('Map the Business Name column before checking duplicates.');
      return;
    }
    setError(null);
    setCheckingPreview(true);
    try {
      const rows = buildMappedRows();
      const res = await authFetch('/api/imports/preview', {
        method: 'POST',
        body: JSON.stringify({ rows }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Duplicate preview failed.');
      setPreview(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Duplicate check failed.');
    } finally {
      setCheckingPreview(false);
    }
  };

  const handleExecuteImport = async () => {
    if (!parsed || !mapping.businessName) {
      setError('Map the Business Name column before importing.');
      return;
    }
    setError(null);
    setImporting(true);
    try {
      const rows = buildMappedRows();
      const res = await authFetch('/api/imports/execute', {
        method: 'POST',
        body: JSON.stringify({
          fileName,
          fileType: parsed.fileType,
          duplicateRule,
          saveAsLeads,
          columnMapping: mapping,
          rows,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Import failed.');
      setSummaryMsg(
        `Import finished: ${json.importedRows} added, ${json.updatedRows} updated, ${json.skippedRows} skipped (${json.duplicateRows} duplicates detected).`,
      );
      setParsed(null);
      setPreview(null);
      setFileName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      onChanged();
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadCsvTemplate = async () => {
    const res = await authFetch('/api/templates/businesses.csv');
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'fieldmark_business_template.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleExportAll = async (format: 'csv' | 'xlsx') => {
    setExporting(true);
    setError(null);
    try {
      const res = await authFetch('/api/export', {
        method: 'POST',
        body: JSON.stringify({ savedLeadsOnly: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Export failed.');
      const items = data.items ?? [];
      if (items.length === 0) {
        setError('No saved leads available to export yet.');
        return;
      }
      if (format === 'xlsx') {
        downloadRecordsAsXlsx(items, 'fieldmark_saved_leads.xlsx');
      } else {
        downloadRecordsAsCsv(items, 'fieldmark_saved_leads.csv');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  const previewRows = parsed ? buildMappedRows().slice(0, 10) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Spreadsheet Manager
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Import CSV or Excel (.xlsx) business lists with column mapping, duplicate rules, and
            full searchability in Lead Finder.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleDownloadCsvTemplate()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Template CSV</span>
          </button>
          <button
            type="button"
            onClick={() => downloadTemplateXlsx()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Template XLSX</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportAll('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Leads CSV</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportAll('xlsx')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#0F766E] dark:border-[#14B8A6] text-[#0F766E] dark:text-[#2DD4BF] hover:bg-[#0F766E]/10 cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export Leads XLSX</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      {summaryMsg && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{summaryMsg}</span>
        </div>
      )}

      {/* Upload Box */}
      <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Upload CSV or Excel file
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Supports <span className="font-mono">.csv</span> and{' '}
              <span className="font-mono">.xlsx</span> up to 5 MB and 2,000 rows per batch.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={(e) => void handleFileSelected(e.target.files?.[0] ?? null)}
              className="sr-only"
              id="spreadsheet-upload"
            />
            <label
              htmlFor="spreadsheet-upload"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Select Spreadsheet</span>
            </label>
            {parsed && (
              <button
                type="button"
                onClick={() => {
                  setParsed(null);
                  setPreview(null);
                  setFileName('');
                  if (fileInputRef.current) fileInputRef.current.value = '';
                }}
                className="p-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                aria-label="Clear uploaded file"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Column Mapping & Import Controls */}
        {parsed && (
          <div className="space-y-5 pt-4 border-t border-zinc-200 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <FileSpreadsheet className="w-4 h-4 text-[#0F766E] dark:text-[#2DD4BF]" />
              <span className="font-medium text-zinc-900 dark:text-zinc-100">{fileName}</span>
              <span>·</span>
              <span className="font-mono tabular-nums">{parsed.rows.length} rows</span>
              <span>·</span>
              <span className="font-mono tabular-nums">{parsed.headers.length} columns</span>
            </div>

            <div>
              <h3 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 mb-3">
                Map spreadsheet columns to database fields
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
                {DB_FIELD_OPTIONS.map((field) => (
                  <label key={field.key} className="space-y-1">
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400 block">
                      {field.label}
                      {field.required ? ' *' : ''}
                    </span>
                    <select
                      value={mapping[field.key] ?? ''}
                      onChange={(e) => {
                        setMapping((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }));
                        setPreview(null);
                      }}
                      className={selectClass}
                    >
                      <option value="">— Ignore —</option>
                      {parsed.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-zinc-200 dark:border-zinc-800">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Duplicate handling rule
                </div>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'skip', label: 'Skip duplicates' },
                      { id: 'update', label: 'Update existing' },
                      { id: 'keep_both', label: 'Keep both (branches)' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setDuplicateRule(opt.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                        duplicateRule === opt.id
                          ? 'bg-[#0F766E]/12 border-[#0F766E] text-[#0F766E] dark:bg-[#14B8A6]/15 dark:border-[#14B8A6] dark:text-[#2DD4BF]'
                          : 'border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between md:justify-end gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={saveAsLeads}
                    onChange={(e) => setSaveAsLeads(e.target.checked)}
                    className="rounded border-zinc-400"
                  />
                  <span>Also save imported rows as leads</span>
                </label>
              </div>
            </div>

            {preview && (
              <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                <span>
                  Total: <strong className="font-mono tabular-nums">{preview.totalRows}</strong>
                </span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  New records: <strong className="font-mono tabular-nums">{preview.newCount}</strong>
                </span>
                <span className="text-amber-700 dark:text-amber-400">
                  Matches in DB:{' '}
                  <strong className="font-mono tabular-nums">{preview.duplicateDbCount}</strong>
                </span>
                <span className="text-amber-700 dark:text-amber-400">
                  Duplicates in file:{' '}
                  <strong className="font-mono tabular-nums">{preview.duplicateFileCount}</strong>
                </span>
              </div>
            )}

            {/* Preview Table (first 10 rows) */}
            <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-lg">
              <table className="w-full text-left text-xs min-w-[760px]">
                <thead className="bg-zinc-50 dark:bg-zinc-900/60 border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="py-2 px-3 font-medium">Row</th>
                    <th className="py-2 px-3 font-medium">Business Name</th>
                    <th className="py-2 px-3 font-medium">Industry</th>
                    <th className="py-2 px-3 font-medium">City / Province</th>
                    <th className="py-2 px-3 font-medium">Email</th>
                    <th className="py-2 px-3 font-medium">Phone</th>
                    <th className="py-2 px-3 font-medium">Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {previewRows.map((row, idx) => {
                    const statusInfo = preview?.rows[idx];
                    return (
                      <tr key={idx}>
                        <td className="py-2 px-3 font-mono tabular-nums text-zinc-500">
                          {idx + 1}
                        </td>
                        <td className="py-2 px-3 font-medium text-zinc-900 dark:text-zinc-100">
                          {row.businessName || (
                            <span className="text-red-500">Missing name</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-zinc-600 dark:text-zinc-300">
                          {row.industry || '—'}
                        </td>
                        <td className="py-2 px-3 text-zinc-600 dark:text-zinc-300">
                          {[row.city, row.provinceState].filter(Boolean).join(', ') || '—'}
                        </td>
                        <td className="py-2 px-3 font-mono text-zinc-600 dark:text-zinc-300">
                          {row.email || '—'}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {row.phone || '—'}
                        </td>
                        <td className="py-2 px-3">
                          {!statusInfo ? (
                            <span className="text-zinc-500">Unchecked</span>
                          ) : statusInfo.status === 'new' ? (
                            <span className="text-emerald-700 dark:text-emerald-400">New</span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400">
                              Duplicate ({statusInfo.reason})
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={checkingPreview}
                onClick={() => void handleRunPreview()}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-60"
              >
                {checkingPreview ? 'Checking duplicates...' : 'Check Duplicates'}
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={() => void handleExecuteImport()}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] cursor-pointer disabled:opacity-60"
              >
                {importing ? 'Importing records...' : `Import ${parsed.rows.length} Rows`}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Google Sheets Integration Honest Status */}
      <div className="flex items-start gap-3 rounded-xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 p-4 text-xs">
        <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-0.5">
          <div className="font-medium text-zinc-900 dark:text-zinc-100">
            Google Sheets sync:{' '}
            {sheetsConfigured ? 'Configured on server' : 'Not connected'}
          </div>
          <p className="text-zinc-500 dark:text-zinc-400">
            {sheetsConfigured
              ? 'Server credentials detected for Google Sheets sync.'
              : 'Add GOOGLE_SHEETS_SERVICE_ACCOUNT_JSON in server environment secrets to enable direct Google Sheets synchronization.'}
          </p>
        </div>
      </div>

      {/* Import History */}
      <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
        <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          Import history
        </h2>
        {loadingHistory ? (
          <p className="text-xs text-zinc-500">Loading import logs...</p>
        ) : history.length === 0 ? (
          <p className="text-xs text-zinc-500 py-4">
            No spreadsheet imports recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-2 pr-4 font-medium">File</th>
                  <th className="py-2 px-3 font-medium">Type</th>
                  <th className="py-2 px-3 font-medium text-right">Added</th>
                  <th className="py-2 px-3 font-medium text-right">Updated</th>
                  <th className="py-2 px-3 font-medium text-right">Skipped</th>
                  <th className="py-2 px-3 font-medium text-right">Duplicates</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 pl-3 font-medium text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {history.map((imp) => (
                  <tr key={imp.id}>
                    <td className="py-2.5 pr-4 font-medium text-zinc-900 dark:text-zinc-100">
                      {imp.fileName}
                    </td>
                    <td className="py-2.5 px-3 uppercase">{imp.fileType}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {imp.importedRows}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {imp.updatedRows}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {imp.skippedRows}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {imp.duplicateRows}
                    </td>
                    <td className="py-2.5 px-3">{imp.status}</td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums text-zinc-500">
                      {new Date(imp.createdAt).toLocaleString()}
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
