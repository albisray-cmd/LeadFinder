import dns from 'node:dns/promises';
import net from 'node:net';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  businesses,
  businessWebsites,
  leadRecords,
  websiteAnalyses,
} from '../db/schema.ts';
import { loadAllUserBusinessRows } from '../db/search.ts';

const FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;
const MAX_HTML_BYTES = 512 * 1024; // 512 KB cap

export interface WebsiteCheckResult {
  url: string | null;
  isReachable: boolean;
  httpStatus: number | null;
  hasSsl: boolean;
  mobileFriendly: boolean | null;
  hasContactInfo: boolean | null;
  loadTimeMs: number | null;
  cmsDetected: string | null;
  opportunityLevel: 'low' | 'medium' | 'high';
  findings: string[];
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 127) return true; // Loopback 127.0.0.0/8
  if (a === 169 && b === 254) return true; // Link-local / metadata 169.254.0.0/16
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // Unique local fc00::/7
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true; // Link-local fe80::/10
  }
  if (normalized.startsWith('ff')) return true; // Multicast
  // Mapped IPv4 like ::ffff:127.0.0.1
  if (normalized.startsWith('::ffff:')) {
    const v4 = normalized.slice('::ffff:'.length);
    if (net.isIPv4(v4)) return isPrivateIpv4(v4);
    return true;
  }
  return false;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) return isPrivateIpv4(ip);
  if (version === 6) return isPrivateIpv6(ip);
  return true;
}

async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Invalid website URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https websites can be checked.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    throw new Error('Website hostname is missing.');
  }
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Local or internal hostnames cannot be analyzed.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private or loopback IP addresses cannot be analyzed.');
    }
    return parsed;
  }

  // Resolve all A/AAAA records and verify every address is public
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records || records.length === 0) {
    throw new Error('Domain could not be resolved.');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Domain resolves to a private or restricted network address.');
    }
  }

  return parsed;
}

async function readBodyCapped(res: Response): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = MAX_HTML_BYTES - total;
        const slice = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        chunks.push(slice);
        total += slice.byteLength;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks));
}

function detectCms(html: string, headers: Headers): string | null {
  const lower = html.toLowerCase();
  const poweredBy = (headers.get('x-powered-by') || '').toLowerCase();
  const server = (headers.get('server') || '').toLowerCase();
  const generatorMatch = lower.match(/<meta[^>]+name=["']generator["'][^>]+content=["']([^"']{1,80})["']/i);
  const generator = generatorMatch ? generatorMatch[1].toLowerCase() : '';

  if (lower.includes('/wp-content/') || lower.includes('/wp-includes/') || generator.includes('wordpress')) {
    return 'WordPress';
  }
  if (lower.includes('cdn.shopify.com') || lower.includes('shopify.theme') || headers.has('x-shopify-stage')) {
    return 'Shopify';
  }
  if (lower.includes('static.wixstatic.com') || generator.includes('wix.com')) {
    return 'Wix';
  }
  if (lower.includes('static1.squarespace.com') || generator.includes('squarespace')) {
    return 'Squarespace';
  }
  if (lower.includes('website-files.com') || generator.includes('webflow')) {
    return 'Webflow';
  }
  if (lower.includes('sites.google.com') || lower.includes('goog-sites')) {
    return 'Google Sites';
  }
  if (generator.includes('joomla')) return 'Joomla';
  if (generator.includes('drupal') || headers.has('x-drupal-cache')) return 'Drupal';
  if (lower.includes('mage/cookies') || lower.includes('magento')) return 'Magento';
  if (generator.includes('ghost')) return 'Ghost';
  if (lower.includes('__next_data__') || poweredBy.includes('next.js')) return 'Next.js';
  if (generator.includes('gatsby')) return 'Gatsby';
  if (lower.includes('blogger.com') || generator.includes('blogger')) return 'Blogger';
  if (lower.includes('weebly.com')) return 'Weebly';
  if (server.includes('godaddy') || lower.includes('img1.wsimg.com')) return 'GoDaddy Builder';

  if (lower.includes('bootstrap')) return 'Bootstrap (static/custom)';
  if (lower.includes('tailwindcss') || lower.includes('tailwind')) return 'Tailwind CSS (custom)';
  return null;
}

function detectMobileViewport(html: string): boolean {
  return /<meta[^>]+name=["']viewport["'][^>]*>/i.test(html);
}

function detectContactInfo(html: string): boolean {
  const lower = html.toLowerCase();
  if (lower.includes('mailto:') || lower.includes('tel:')) return true;
  if (/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/.test(lower)) return true;
  if (/<a[^>]+href=["'][^"']*contact[^"']*["']/i.test(lower)) return true;
  return false;
}

export async function analyzeWebsiteUrl(rawUrl: string | null | undefined): Promise<WebsiteCheckResult> {
  if (!rawUrl || !rawUrl.trim()) {
    return {
      url: null,
      isReachable: false,
      httpStatus: null,
      hasSsl: false,
      mobileFriendly: null,
      hasContactInfo: null,
      loadTimeMs: null,
      cmsDetected: null,
      opportunityLevel: 'high',
      findings: ['No website listed — strong candidate for a new business website.'],
    };
  }

  let currentUrl: URL;
  try {
    currentUrl = await assertSafePublicUrl(rawUrl);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Website URL failed safety check.';
    return {
      url: rawUrl.trim().slice(0, 400),
      isReachable: false,
      httpStatus: null,
      hasSsl: rawUrl.trim().toLowerCase().startsWith('https://'),
      mobileFriendly: null,
      hasContactInfo: null,
      loadTimeMs: null,
      cmsDetected: null,
      opportunityLevel: 'medium',
      findings: [`Could not verify website: ${msg}`],
    };
  }

  const started = Date.now();
  let response: Response | null = null;
  let finalUrl = currentUrl;

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      response = await fetch(finalUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'FieldmarkLeadAudit/1.0 (+https://example.invalid)',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        await response.body?.cancel().catch(() => {});
        if (!location || hop === MAX_REDIRECTS) break;
        const resolved = new URL(location, finalUrl).toString();
        finalUrl = await assertSafePublicUrl(resolved);
        continue;
      }
      break;
    }
  } catch (err) {
    const loadTimeMs = Date.now() - started;
    const msg =
      err instanceof Error && err.name === 'TimeoutError'
        ? `Timed out after ${FETCH_TIMEOUT_MS / 1000}s.`
        : err instanceof Error
          ? err.message
          : 'Connection failed.';
    return {
      url: currentUrl.toString(),
      isReachable: false,
      httpStatus: null,
      hasSsl: currentUrl.protocol === 'https:',
      mobileFriendly: null,
      hasContactInfo: null,
      loadTimeMs,
      cmsDetected: null,
      opportunityLevel: 'high',
      findings: [
        `Website was unreachable during live check (${msg.slice(0, 140)}).`,
        'Candidate for hosting repair, SSL troubleshooting, or website rebuild.',
      ],
    };
  }

  const loadTimeMs = Date.now() - started;
  if (!response) {
    return {
      url: currentUrl.toString(),
      isReachable: false,
      httpStatus: null,
      hasSsl: currentUrl.protocol === 'https:',
      mobileFriendly: null,
      hasContactInfo: null,
      loadTimeMs,
      cmsDetected: null,
      opportunityLevel: 'high',
      findings: ['No HTTP response received from website.'],
    };
  }

  const httpStatus = response.status;
  const isReachable = httpStatus >= 200 && httpStatus < 400;
  const hasSsl = finalUrl.protocol === 'https:';
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  const html =
    contentType.includes('text/html') || contentType.includes('xhtml') || contentType === ''
      ? await readBodyCapped(response)
      : '';

  if (!contentType.includes('text/html') && !contentType.includes('xhtml') && contentType !== '') {
    await response.body?.cancel().catch(() => {});
  }

  const cmsDetected = html ? detectCms(html, response.headers) : null;
  const mobileFriendly = html ? detectMobileViewport(html) : null;
  const hasContactInfo = html ? detectContactInfo(html) : null;

  const findings: string[] = [];
  let score = 0;

  if (!isReachable) {
    findings.push(`Returned HTTP status ${httpStatus} — site may be down or misconfigured.`);
    score += 3;
  } else {
    findings.push(`Reachable (HTTP ${httpStatus}) in ${loadTimeMs} ms.`);
  }

  if (!hasSsl) {
    findings.push('Served over insecure HTTP (no active HTTPS redirect detected).');
    score += 2;
  } else {
    findings.push('HTTPS enabled.');
  }

  if (mobileFriendly === false) {
    findings.push('No mobile viewport meta tag detected — likely not mobile-responsive.');
    score += 2;
  } else if (mobileFriendly === true) {
    findings.push('Mobile viewport meta tag detected.');
  }

  if (hasContactInfo === false) {
    findings.push('No direct email, phone link, or contact page link detected on the homepage.');
    score += 1;
  } else if (hasContactInfo === true) {
    findings.push('Contact link, email, or phone reference detected on homepage.');
  }

  if (loadTimeMs > 3500) {
    findings.push(`Slow initial response (${loadTimeMs} ms) — opportunity for performance optimization.`);
    score += 1;
  }

  if (cmsDetected) {
    findings.push(`Detected technology / CMS: ${cmsDetected}.`);
    if (['Google Sites', 'Blogger', 'Weebly', 'GoDaddy Builder'].includes(cmsDetected)) {
      findings.push('Uses a basic site builder — potential redesign/custom development opportunity.');
      score += 1;
    }
  }

  const opportunityLevel: 'low' | 'medium' | 'high' =
    score >= 3 ? 'high' : score >= 1 ? 'medium' : 'low';

  return {
    url: finalUrl.toString(),
    isReachable,
    httpStatus,
    hasSsl,
    mobileFriendly,
    hasContactInfo,
    loadTimeMs,
    cmsDetected,
    opportunityLevel,
    findings,
  };
}

export async function getWebsiteAnalysisCandidates(
  ownerId: number,
  filter: 'all' | 'unchecked' | 'has_website' | 'no_website' = 'all',
) {
  const rows = await loadAllUserBusinessRows(ownerId);
  const latestAnalyses = await db
    .select()
    .from(websiteAnalyses)
    .where(eq(websiteAnalyses.ownerId, ownerId))
    .orderBy(desc(websiteAnalyses.analyzedAt));

  const latestByBiz = new Map<number, typeof latestAnalyses[number]>();
  for (const a of latestAnalyses) {
    if (!latestByBiz.has(a.businessId)) {
      latestByBiz.set(a.businessId, a);
    }
  }

  return rows
    .map((b) => {
      const latest = latestByBiz.get(b.id) ?? null;
      return {
        id: b.id,
        businessName: b.businessName,
        industry: b.industry,
        city: b.city,
        provinceState: b.provinceState,
        website: b.website,
        websiteDomain: b.websiteDomain ?? null,
        websiteStatus: b.websiteStatus,
        cmsOrTech: b.cmsOrTech ?? latest?.cmsDetected ?? null,
        lastAnalyzedAt: latest?.analyzedAt ? latest.analyzedAt.toISOString() : null,
        lastOpportunityLevel: latest?.opportunityLevel ?? b.opportunityLevel,
        lastHttpStatus: latest?.httpStatus ?? b.httpStatus ?? null,
      };
    })
    .filter((c) => {
      if (filter === 'unchecked') return !c.lastAnalyzedAt;
      if (filter === 'has_website') return Boolean(c.website);
      if (filter === 'no_website') return !c.website;
      return true;
    })
    .slice(0, 150);
}

export async function analyzeBusinessWebsites(ownerId: number, businessIds: number[]) {
  const owned = await db
    .select({ id: businesses.id, businessName: businesses.businessName })
    .from(businesses)
    .where(and(eq(businesses.ownerId, ownerId), inArray(businesses.id, businessIds)));

  const results: Array<{
    businessId: number;
    businessName: string;
    url: string | null;
    isReachable: boolean;
    httpStatus: number | null;
    cmsDetected: string | null;
    opportunityLevel: 'low' | 'medium' | 'high';
    findings: string[];
  }> = [];

  for (const biz of owned) {
    const [webRow] = await db
      .select()
      .from(businessWebsites)
      .where(
        and(
          eq(businessWebsites.businessId, biz.id),
          eq(businessWebsites.isPrimary, true),
        ),
      )
      .limit(1);

    const check = await analyzeWebsiteUrl(webRow?.url ?? null);

    await db.insert(websiteAnalyses).values({
      ownerId,
      businessId: biz.id,
      url: check.url,
      isReachable: check.isReachable,
      httpStatus: check.httpStatus,
      mobileFriendly: check.mobileFriendly,
      hasSsl: check.hasSsl,
      hasContactInfo: check.hasContactInfo,
      loadTimeMs: check.loadTimeMs,
      cmsDetected: check.cmsDetected,
      opportunityLevel: check.opportunityLevel,
      findingsJson: check.findings,
    });

    if (webRow) {
      await db
        .update(businessWebsites)
        .set({
          status: !webRow.url
            ? 'no_website_found'
            : check.isReachable
              ? 'has_website'
              : 'unavailable',
          httpStatus: check.httpStatus,
          cmsOrTech: check.cmsDetected ?? webRow.cmsOrTech,
          lastCheckedAt: new Date(),
        })
        .where(eq(businessWebsites.id, webRow.id));
    }

    // Update opportunity level on linked lead record if one exists
    await db
      .update(leadRecords)
      .set({
        opportunityLevel: check.opportunityLevel,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(leadRecords.ownerId, ownerId),
          eq(leadRecords.businessId, biz.id),
        ),
      );

    results.push({
      businessId: biz.id,
      businessName: biz.businessName,
      url: check.url,
      isReachable: check.isReachable,
      httpStatus: check.httpStatus,
      cmsDetected: check.cmsDetected,
      opportunityLevel: check.opportunityLevel,
      findings: check.findings,
    });
  }

  return {
    totalAnalyzed: results.length,
    highOpportunityCount: results.filter((r) => r.opportunityLevel === 'high').length,
    results,
  };
}
