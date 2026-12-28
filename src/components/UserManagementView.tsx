import { useEffect, useState } from 'react';
import {
  RefreshCw,
  Shield,
  ShieldCheck,
  UserX,
  UserCheck,
  Trash2,
  ArrowUpCircle,
  ArrowDownCircle,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { AdminUserItem, EffectiveRole, UserProfile } from '../types/app.ts';

interface UserManagementViewProps {
  currentUser: UserProfile;
}

function formatRoleLabel(role: EffectiveRole): string {
  switch (role) {
    case 'master_admin':
      return 'Master Admin';
    case 'administrator':
      return 'Administrator';
    default:
      return 'User';
  }
}

function formatDateTime(value: string | null): string {
  if (!value) return 'Never';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? 'Never' : d.toLocaleString();
}

export function UserManagementView({ currentUser }: UserManagementViewProps) {
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<AdminUserItem | null>(
    null,
  );

  const isMaster = currentUser.effectiveRole === 'master_admin';

  const loadUsers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/admin/users');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load user accounts.');
      setUsers(data.users ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load users.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
  }, []);

  const handleRoleChange = async (
    target: AdminUserItem,
    nextRole: 'administrator' | 'user',
  ) => {
    setBusyId(target.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/users/${target.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Role update failed.');
      setFeedback(
        `${target.username || target.email} updated to ${
          nextRole === 'administrator' ? 'Administrator' : 'User'
        }.`,
      );
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update role.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusToggle = async (target: AdminUserItem) => {
    const nextStatus = target.accountStatus === 'suspended' ? 'active' : 'suspended';
    setBusyId(target.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/users/${target.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ accountStatus: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Status update failed.');
      setFeedback(
        `${target.username || target.email} is now ${nextStatus}.`,
      );
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update account status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteUser) return;
    setBusyId(confirmDeleteUser.id);
    setError(null);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/users/${confirmDeleteUser.id}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      setFeedback(`Deleted account ${confirmDeleteUser.username || confirmDeleteUser.email}.`);
      setConfirmDeleteUser(null);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete account.');
    } finally {
      setBusyId(null);
    }
  };

  const masterCount = users.filter((u) => u.effectiveRole === 'master_admin').length;
  const adminCount = users.filter((u) => u.effectiveRole === 'administrator').length;
  const userCount = users.filter((u) => u.effectiveRole === 'user').length;
  const suspendedCount = users.filter((u) => u.accountStatus === 'suspended').length;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
            User Management
          </h1>
          <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-1">
            {isMaster
              ? 'Promote Users to Administrators, demote Administrators, and manage account access. Designated Master Admins are protected.'
              : 'View accounts and manage active/suspended status for regular User accounts.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadUsers()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Flat Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <SummaryMetric label="Total Accounts" value={users.length} />
        <SummaryMetric label="Master Admins" value={masterCount} />
        <SummaryMetric label="Administrators" value={adminCount} />
        <SummaryMetric label="Regular Users" value={userCount} />
        <SummaryMetric label="Suspended" value={suspendedCount} />
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-700 dark:text-red-400"
        >
          {error}
        </div>
      )}

      {feedback && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-[11px] underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Inline Delete Confirmation */}
      {confirmDeleteUser && (
        <div className="rounded-xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-red-800 dark:text-red-200">
            Permanently delete{' '}
            <span className="font-semibold">
              {confirmDeleteUser.displayName || confirmDeleteUser.username || confirmDeleteUser.email}
            </span>{' '}
            ({confirmDeleteUser.email}) and all records owned by this account? This cannot be
            undone.
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmDeleteUser(null)}
              disabled={busyId === confirmDeleteUser.id}
              className="px-3 py-1.5 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-[#111114] text-zinc-700 dark:text-zinc-200 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmDelete()}
              disabled={busyId === confirmDeleteUser.id}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-red-600 hover:bg-red-700 text-white cursor-pointer disabled:opacity-60"
            >
              {busyId === confirmDeleteUser.id ? 'Deleting...' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            Loading user accounts...
          </div>
        ) : users.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-500">
            No user accounts found.
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[960px]">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 bg-zinc-50/60 dark:bg-zinc-900/40">
                  <tr>
                    <th className="py-3 px-4 font-medium">Full Name</th>
                    <th className="py-3 px-3 font-medium">Username</th>
                    <th className="py-3 px-3 font-medium">Email</th>
                    <th className="py-3 px-3 font-medium">Role</th>
                    <th className="py-3 px-3 font-medium">Registered</th>
                    <th className="py-3 px-3 font-medium">Status</th>
                    <th className="py-3 px-3 font-medium">Last Login</th>
                    <th className="py-3 px-4 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                  {users.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    const isProtected =
                      u.isDesignatedMasterAdmin || u.effectiveRole === 'master_admin';
                    const canToggleStatus =
                      !isProtected &&
                      !isSelf &&
                      (isMaster || u.effectiveRole === 'user');
                    const canChangeRole = isMaster && !isProtected && !isSelf;
                    const canDelete = isMaster && !isProtected && !isSelf;

                    return (
                      <tr
                        key={u.id}
                        className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40 transition-colors"
                      >
                        <td className="py-3 px-4 font-medium text-zinc-900 dark:text-zinc-100">
                          <div>{u.displayName || '—'}</div>
                          {isSelf && (
                            <span className="text-[11px] text-[#0F766E] dark:text-[#2DD4BF]">
                              Current session
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-zinc-700 dark:text-zinc-300">
                          {u.username || '—'}
                        </td>
                        <td className="py-3 px-3 font-mono text-zinc-600 dark:text-zinc-400">
                          {u.email}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 text-zinc-800 dark:text-zinc-200 font-medium">
                            {u.effectiveRole === 'master_admin' ? (
                              <ShieldCheck className="w-3.5 h-3.5 text-[#0F766E] dark:text-[#2DD4BF]" />
                            ) : u.effectiveRole === 'administrator' ? (
                              <Shield className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                            ) : null}
                            <span>{formatRoleLabel(u.effectiveRole)}</span>
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-zinc-500 whitespace-nowrap">
                          {new Date(u.createdAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={
                              u.accountStatus === 'suspended'
                                ? 'text-red-700 dark:text-red-400 font-medium'
                                : 'text-emerald-700 dark:text-emerald-400 font-medium'
                            }
                          >
                            {u.accountStatus === 'suspended' ? 'Suspended' : 'Active'}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono tabular-nums text-zinc-500 whitespace-nowrap">
                          {formatDateTime(u.lastLoginAt)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isProtected ? (
                            <span className="text-[11px] text-zinc-500">Protected</span>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              {canChangeRole && u.effectiveRole === 'user' && (
                                <button
                                  type="button"
                                  disabled={busyId === u.id}
                                  onClick={() => void handleRoleChange(u, 'administrator')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
                                >
                                  <ArrowUpCircle className="w-3 h-3 text-[#0F766E] dark:text-[#2DD4BF]" />
                                  <span>Promote to Admin</span>
                                </button>
                              )}
                              {canChangeRole && u.effectiveRole === 'administrator' && (
                                <button
                                  type="button"
                                  disabled={busyId === u.id}
                                  onClick={() => void handleRoleChange(u, 'user')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
                                >
                                  <ArrowDownCircle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                  <span>Demote to User</span>
                                </button>
                              )}
                              {canToggleStatus && (
                                <button
                                  type="button"
                                  disabled={busyId === u.id}
                                  onClick={() => void handleStatusToggle(u)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
                                >
                                  {u.accountStatus === 'suspended' ? (
                                    <>
                                      <UserCheck className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                      <span>Reactivate</span>
                                    </>
                                  ) : (
                                    <>
                                      <UserX className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                      <span>Suspend</span>
                                    </>
                                  )}
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  disabled={busyId === u.id}
                                  onClick={() => setConfirmDeleteUser(u)}
                                  aria-label={`Delete ${u.username || u.email}`}
                                  className="p-1.5 rounded-md text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {!canChangeRole && !canToggleStatus && !canDelete && (
                                <span className="text-[11px] text-zinc-500">—</span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-zinc-200 dark:divide-zinc-800">
              {users.map((u) => {
                const isSelf = u.id === currentUser.id;
                const isProtected =
                  u.isDesignatedMasterAdmin || u.effectiveRole === 'master_admin';
                const canToggleStatus =
                  !isProtected && !isSelf && (isMaster || u.effectiveRole === 'user');
                const canChangeRole = isMaster && !isProtected && !isSelf;
                const canDelete = isMaster && !isProtected && !isSelf;

                return (
                  <div key={u.id} className="p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {u.displayName || u.username || u.email}
                        </div>
                        <div className="font-mono text-zinc-500 truncate">
                          {u.username ? `@${u.username} · ` : ''}
                          {u.email}
                        </div>
                      </div>
                      <span
                        className={
                          u.accountStatus === 'suspended'
                            ? 'text-red-600 dark:text-red-400 font-medium shrink-0'
                            : 'text-emerald-600 dark:text-emerald-400 font-medium shrink-0'
                        }
                      >
                        {u.accountStatus === 'suspended' ? 'Suspended' : 'Active'}
                      </span>
                    </div>
                    <div className="text-zinc-500 flex flex-wrap gap-x-3 gap-y-1">
                      <span>Role: {formatRoleLabel(u.effectiveRole)}</span>
                      <span>Joined: {new Date(u.createdAt).toLocaleDateString()}</span>
                      <span>Last login: {formatDateTime(u.lastLoginAt)}</span>
                    </div>
                    {isProtected ? (
                      <div className="text-[11px] text-zinc-500 pt-1">Protected account</div>
                    ) : (
                      <div className="flex flex-wrap gap-2 pt-2">
                        {canChangeRole && u.effectiveRole === 'user' && (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => void handleRoleChange(u, 'administrator')}
                            className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 cursor-pointer"
                          >
                            Promote to Admin
                          </button>
                        )}
                        {canChangeRole && u.effectiveRole === 'administrator' && (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => void handleRoleChange(u, 'user')}
                            className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 cursor-pointer"
                          >
                            Demote to User
                          </button>
                        )}
                        {canToggleStatus && (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => void handleStatusToggle(u)}
                            className="px-2.5 py-1.5 rounded-md border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 cursor-pointer"
                          >
                            {u.accountStatus === 'suspended' ? 'Reactivate' : 'Suspend'}
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => setConfirmDeleteUser(u)}
                            className="px-2.5 py-1.5 rounded-md border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function SummaryMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl px-4 py-3.5">
      <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
        {label}
      </div>
      <div className="font-mono tabular-nums text-xl font-bold text-zinc-900 dark:text-zinc-50 mt-1">
        {value}
      </div>
    </div>
  );
}
