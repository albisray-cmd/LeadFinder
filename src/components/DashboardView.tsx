import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Plus, ArrowUpRight } from 'lucide-react';
import type { DashboardData, NavSection } from '../types/app.ts';
import { LEAD_STATUS_LABELS, type LeadStatus } from '../types/app.ts';

interface DashboardViewProps {
  data: DashboardData | null;
  loading: boolean;
  error: string | null;
  theme: 'dark' | 'light';
  onOpenAdd: () => void;
  onNavigate: (section: NavSection) => void;
}

export function DashboardView({
  data,
  loading,
  error,
  theme,
  onOpenAdd,
  onNavigate,
}: DashboardViewProps) {
  const isDark = theme === 'dark';
  const gridColor = isDark ? '#27272A' : '#E4E4E7';
  const tickColor = isDark ? '#A1A1AA' : '#52525B';
  const barColor = isDark ? '#14B8A6' : '#0F766E';
  const tooltipBg = isDark ? '#18181B' : '#FFFFFF';
  const tooltipBorder = isDark ? '#27272A' : '#E4E4E7';

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="h-24 rounded-xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="h-72 rounded-xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 animate-pulse" />
          <div className="h-72 rounded-xl bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 animate-pulse" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl bg-white dark:bg-[#111114] border border-red-200 dark:border-red-900/60 p-6 text-sm text-red-700 dark:text-red-400">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const { totals, apiOverview } = data;
  const kpis = [
    { label: 'Businesses discovered', value: totals.businessesDiscovered },
    { label: 'Saved leads', value: totals.savedLeads },
    { label: 'New leads', value: totals.newLeads },
    { label: 'Qualified leads', value: totals.qualifiedLeads },
    { label: 'Without websites', value: totals.withoutWebsites },
    { label: 'Missing emails', value: totals.missingEmails },
    { label: 'Missing phone numbers', value: totals.missingPhones },
  ];

  const statusChartData = data.leadsByStatus.map((row) => ({
    label: LEAD_STATUS_LABELS[row.status as LeadStatus] ?? row.status,
    count: row.count,
  }));

  const hasBusinesses = totals.businessesDiscovered > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Dashboard
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Live metrics aggregated directly from your PostgreSQL workspace.
          </p>
        </div>
        {!hasBusinesses && (
          <button
            type="button"
            onClick={onOpenAdd}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-[#0F766E] hover:bg-[#115E59] dark:bg-[#14B8A6] dark:hover:bg-[#0D9488] text-white dark:text-[#09090B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add First Business</span>
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        {kpis.map((item) => (
          <div
            key={item.label}
            className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-4"
          >
            <div className="text-xs text-zinc-500 dark:text-zinc-400 leading-snug">
              {item.label}
            </div>
            <div className="font-mono tabular-nums text-2xl font-medium text-zinc-900 dark:text-zinc-50 mt-2">
              {item.value.toLocaleString()}
            </div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        <section className="xl:col-span-2 bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Leads by location
            </h2>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Top {data.leadsByLocation.length} areas
            </span>
          </div>
          {data.leadsByLocation.length === 0 ? (
            <div className="h-60 flex flex-col items-center justify-center text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-lg px-4">
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                No location records yet.
              </p>
              <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-1">
                Add a business record to populate location breakdowns.
              </p>
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.leadsByLocation} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis
                    dataKey="location"
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={{ stroke: gridColor }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      borderColor: tooltipBorder,
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: isDark ? '#FAFAFA' : '#111827',
                    }}
                  />
                  <Bar dataKey="count" fill={barColor} radius={[4, 4, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Leads by industry
            </h2>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Categories
            </span>
          </div>
          {data.leadsByIndustry.length === 0 ? (
            <div className="h-60 flex flex-col items-center justify-center text-center border border-dashed border-zinc-200 dark:border-zinc-800 rounded-lg px-4">
              <p className="text-sm text-zinc-500 dark:text-zinc-400">
                No industry data yet.
              </p>
              <p className="text-xs text-zinc-400 dark:text-zinc-500 mt-1">
                Categorized businesses will appear here automatically.
              </p>
            </div>
          ) : (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.leadsByIndustry}
                  layout="vertical"
                  margin={{ top: 4, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                  <XAxis
                    type="number"
                    allowDecimals={false}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={{ stroke: gridColor }}
                    tickLine={false}
                  />
                  <YAxis
                    type="category"
                    dataKey="industry"
                    width={100}
                    tick={{ fill: tickColor, fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: tooltipBg,
                      borderColor: tooltipBorder,
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: isDark ? '#FAFAFA' : '#111827',
                    }}
                  />
                  <Bar dataKey="count" fill={barColor} radius={[0, 4, 4, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>
      </div>

      {/* Pipeline distribution & API Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="lg:col-span-2 bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Lead status distribution
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('leads')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
            >
              <span>View Saved Leads</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 px-4 font-medium text-right">Records</th>
                  <th className="py-2 pl-4 font-medium w-1/2">Share</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {statusChartData.map((row) => {
                  const pct =
                    totals.savedLeads > 0
                      ? Math.round((row.count / totals.savedLeads) * 100)
                      : 0;
                  return (
                    <tr key={row.label} className="h-9">
                      <td className="py-2 pr-4 text-zinc-800 dark:text-zinc-200">
                        {row.label}
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {row.count}
                      </td>
                      <td className="py-2 pl-4">
                        <div className="flex items-center gap-3">
                          <div className="flex-1 h-1.5 rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden">
                            <div
                              className="h-full bg-[#0F766E] dark:bg-[#14B8A6] rounded-full transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono tabular-nums text-xs text-zinc-500 w-9 text-right">
                            {pct}%
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col justify-between gap-5">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                API usage overview
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('apis')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
              >
                <span>Manage</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <dl className="divide-y divide-zinc-100 dark:divide-zinc-800/70 text-sm">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-500 dark:text-zinc-400">Configured providers</dt>
                <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {apiOverview.configuredProviders} / {apiOverview.totalProviders}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-500 dark:text-zinc-400">Logged requests</dt>
                <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {apiOverview.totalRequests}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-500 dark:text-zinc-400">Cache hits</dt>
                <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {apiOverview.cacheHits}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-500 dark:text-zinc-400">Errors</dt>
                <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {apiOverview.totalErrors}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-zinc-500 dark:text-zinc-400">Estimated spend</dt>
                <dd className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  ${Number(apiOverview.estimatedCost).toFixed(4)}
                </dd>
              </div>
            </dl>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
            No external API requests run automatically. Providers show as disconnected until
            server-side credentials are added.
          </p>
        </section>
      </div>

      {/* Recent Searches & Recent Imports */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Recent searches
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>
          {data.recentSearches.length === 0 ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400 py-6 text-center">
              No searches logged yet.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {data.recentSearches.map((s) => (
                <li key={s.id} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {s.searchQuery || s.industry || [s.city, s.provinceState, s.country].filter(Boolean).join(', ') || 'Database filter'}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      {s.queryMode} · {new Date(s.createdAt).toLocaleDateString()}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-xs text-zinc-500 shrink-0">
                    {s.resultCount} results
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Recent imports
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('spreadsheets')}
              className="text-xs font-medium text-[#0F766E] dark:text-[#2DD4BF] hover:underline cursor-pointer"
            >
              Spreadsheet Manager
            </button>
          </div>
          {data.recentImports.length === 0 ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400 py-6 text-center">
              No spreadsheet imports recorded yet.
            </p>
          ) : (
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
              {data.recentImports.map((imp) => (
                <li key={imp.id} className="py-2.5 flex items-center justify-between gap-4 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {imp.fileName}
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">
                      {imp.fileType.toUpperCase()} · {imp.status}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-xs text-zinc-500 shrink-0">
                    {imp.importedRows} / {imp.totalRows}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
