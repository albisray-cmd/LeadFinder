import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { AdminActivityLogItem } from '../types/app.ts';

function formatActionLabel(action: string): string {
  switch (action) {
    case 'promote_admin':
      return 'Promoted to Admin';
    case 'demote_user':
      return 'Demoted to User';
    case 'suspend_user':
      return 'Suspended Account';
    case 'reactivate_user':
      return 'Reactivated Account';
    case 'delete_user':
      return 'Deleted Account';
    case 'master_admin_setup':
      return 'Master Admin Setup';
    case 'update_api_provider':
      return 'API Provider Updated';
    default:
      return action.replace(/_/g, ' ');
  }
}

export function ActivityLogsView() {
  const [logs, setLogs] = useState<AdminActivityLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState('all');

  const loadLogs = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/admin/activity-logs');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load activity logs.');
      setLogs(data.logs ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load activity logs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadLogs();
  }, []);

  const filteredLogs = logs.filter((log) => {
    if (filter === 'all') return true;
    if (filter === 'roles') {
      return log.action === 'promote_admin' || log.action === 'demote_user';
    }
    if (filter === 'status') {
      return log.action === 'suspend_user' || log.action === 'reactivate_user';
    }
    if (filter === 'deletes') return log.action === 'delete_user';
    if (filter === 'api') return log.action === 'update_api_provider';
    if (filter === 'setup') return log.action === 'master_admin_setup';
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            Activity Logs
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            Audit trail of administrative actions, role changes, account suspensions, deletions,
            and API setting updates.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <select
            aria-label="Filter activity log type"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-[#111114] border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200"
          >
            <option value="all">All events</option>
            <option value="roles">Role changes</option>
            <option value="status">Account status</option>
            <option value="deletes">Deletions</option>
            <option value="api">API settings</option>
            <option value="setup">Master Admin setup</option>
          </select>
          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-400"
        >
          {error}
        </div>
      )}

      <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            Loading audit logs...
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            No administrative events recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[820px]">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 bg-zinc-50/60 dark:bg-zinc-900/40">
                <tr>
                  <th className="py-3 px-4 font-medium">Timestamp</th>
                  <th className="py-3 px-3 font-medium">Acting Admin</th>
                  <th className="py-3 px-3 font-medium">Action</th>
                  <th className="py-3 px-3 font-medium">Affected Account</th>
                  <th className="py-3 px-3 font-medium">Role Change</th>
                  <th className="py-3 px-4 font-medium">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {filteredLogs.map((log) => (
                  <tr
                    key={log.id}
                    className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono tabular-nums text-zinc-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="py-3 px-3 font-mono text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                      {log.actorUsername}
                    </td>
                    <td className="py-3 px-3 font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                      {formatActionLabel(log.action)}
                    </td>
                    <td className="py-3 px-3 font-mono text-zinc-700 dark:text-zinc-300 whitespace-nowrap">
                      {log.targetUsername || '—'}
                    </td>
                    <td className="py-3 px-3 font-mono text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
                      {log.previousRole && log.newRole && log.previousRole !== log.newRole
                        ? `${log.previousRole} → ${log.newRole}`
                        : log.previousRole || log.newRole || '—'}
                    </td>
                    <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400">
                      {log.details || '—'}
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
