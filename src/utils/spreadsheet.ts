import * as XLSX from 'xlsx';
import type { BusinessRecord } from '../types/app.ts';

/**
 * Neutralize spreadsheet formula injection characters (=, +, -, @, tab, CR)
 * before writing CSV or Excel export cells.
 */
function safeCellValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

export const TEMPLATE_HEADERS = [
  'business_name',
  'branch_name',
  'industry',
  'full_address',
  'street_address',
  'barangay_district',
  'municipality',
  'city',
  'province_state',
  'country',
  'postal_code',
  'email',
  'phone',
  'website',
  'facebook_url',
  'rating',
  'review_count',
  'cms_or_tech',
  'description',
  'source_name',
  'source_url',
] as const;

export function businessesToSheetRows(items: BusinessRecord[]) {
  return items.map((b) => ({
    business_name: safeCellValue(b.businessName),
    branch_name: safeCellValue(b.branchName),
    industry: safeCellValue(b.industry),
    full_address: safeCellValue(b.fullAddress),
    street_address: safeCellValue(b.streetAddress),
    barangay_district: safeCellValue(b.barangayDistrict),
    municipality: safeCellValue(b.municipality),
    city: safeCellValue(b.city),
    province_state: safeCellValue(b.provinceState),
    country: safeCellValue(b.country),
    postal_code: safeCellValue(b.postalCode),
    email: safeCellValue(b.email),
    phone: safeCellValue(b.phone),
    website: safeCellValue(b.website),
    website_status: safeCellValue(b.websiteStatus),
    cms_or_tech: safeCellValue(b.cmsOrTech),
    facebook_url: safeCellValue(b.socialUrl),
    rating: safeCellValue(b.rating),
    review_count: safeCellValue(b.reviewCount),
    source_name: safeCellValue(b.sourceName),
    source_url: safeCellValue(b.sourceUrl),
    verification_status: safeCellValue(b.verificationSummary),
    lead_status: safeCellValue(b.leadStatus),
    data_quality: safeCellValue(b.dataQualityStatus),
  }));
}

export function downloadRecordsAsCsv(items: BusinessRecord[], fileName: string) {
  const rows = businessesToSheetRows(items);
  const headers =
    rows.length > 0
      ? Object.keys(rows[0])
      : Array.from(TEMPLATE_HEADERS);

  const escapeCsv = (v: string) => {
    if (/[",\n\r]/.test(v)) {
      return `"${v.replace(/"/g, '""')}"`;
    }
    return v;
  };

  const lines = [
    headers.join(','),
    ...rows.map((r) =>
      headers.map((h) => escapeCsv(String(r[h as keyof typeof r] ?? ''))).join(','),
    ),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadRecordsAsXlsx(items: BusinessRecord[], fileName: string) {
  const rows = businessesToSheetRows(items);
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Leads');
  XLSX.writeFile(
    workbook,
    fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`,
  );
}

export function downloadTemplateXlsx() {
  const emptyRow: Record<string, string> = {};
  for (const h of TEMPLATE_HEADERS) emptyRow[h] = '';
  const worksheet = XLSX.utils.json_to_sheet([emptyRow], {
    header: [...TEMPLATE_HEADERS],
  });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Businesses');
  XLSX.writeFile(workbook, 'fieldmark_business_template.xlsx');
}

export interface ParsedSheetData {
  headers: string[];
  rows: Record<string, string>[];
  fileType: 'csv' | 'xlsx';
}

export async function parseSpreadsheetFile(file: File): Promise<ParsedSheetData> {
  const maxBytes = 5 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('File exceeds the 5 MB upload limit.');
  }

  const ext = file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls')
    ? 'xlsx'
    : 'csv';

  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error('The uploaded file has no sheets.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  });

  if (rawRows.length === 0) {
    throw new Error('No data rows were found in the uploaded file.');
  }

  if (rawRows.length > 2000) {
    throw new Error('Please upload 2,000 rows or fewer per batch.');
  }

  const headers = Object.keys(rawRows[0]);
  const normalizedRows = rawRows.map((row) => {
    const out: Record<string, string> = {};
    for (const h of headers) {
      const raw = row[h];
      out[h] = raw === null || raw === undefined ? '' : String(raw).trim();
    }
    return out;
  });

  return { headers, rows: normalizedRows, fileType: ext };
}

export function autoGuessMapping(headers: string[]): Record<string, string> {
  const aliases: Record<string, string[]> = {
    businessName: ['business_name', 'business name', 'company', 'company_name', 'company name', 'name'],
    branchName: ['branch_name', 'branch name', 'branch', 'location_name'],
    industry: ['industry', 'category', 'business_category', 'sector', 'type'],
    fullAddress: ['full_address', 'full address', 'address', 'street_full'],
    streetAddress: ['street_address', 'street address', 'street'],
    barangayDistrict: ['barangay_district', 'barangay', 'district'],
    municipality: ['municipality', 'town'],
    city: ['city'],
    provinceState: ['province_state', 'province', 'state', 'region'],
    country: ['country'],
    postalCode: ['postal_code', 'postal', 'zip', 'zip_code'],
    email: ['email', 'email_address', 'business_email', 'contact_email'],
    phone: ['phone', 'phone_number', 'telephone', 'mobile', 'contact_number'],
    website: ['website', 'website_url', 'url', 'site', 'domain'],
    facebookUrl: ['facebook_url', 'facebook', 'social', 'social_url', 'fb_page'],
    rating: ['rating', 'stars'],
    reviewCount: ['review_count', 'reviews'],
    cmsOrTech: ['cms_or_tech', 'cms', 'technology', 'tech'],
    description: ['description', 'about', 'summary'],
    sourceName: ['source_name', 'source'],
    sourceUrl: ['source_url', 'source_link'],
  };

  const mapping: Record<string, string> = {};
  const lowerHeaders = headers.map((h) => ({ orig: h, lower: h.toLowerCase().trim() }));

  for (const [field, names] of Object.entries(aliases)) {
    const match = lowerHeaders.find((h) => names.includes(h.lower));
    if (match) mapping[field] = match.orig;
  }
  return mapping;
}
