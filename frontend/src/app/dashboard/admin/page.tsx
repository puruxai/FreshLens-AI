'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AuthGuard from '@/components/AuthGuard';
import { AuthUser, UserRole } from '@/lib/auth';

interface PlatformUser {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  is_active: boolean;
  created_at: string;
}

interface SystemLogEntry {
  id: string;
  action: string;
  user_id: string | null;
  details: Record<string, unknown>;
  timestamp: string;
}

interface AdminOverview {
  database_status: string;
  counts: {
    total_users: number;
    total_batches: number;
    total_items: number;
    total_image_analyses: number;
    total_storage_readings: number;
    total_inspections: number;
  };
  recent_logs: SystemLogEntry[];
}

const ALL_ROLES: UserRole[] = [
  'CONSUMER',
  'WAREHOUSE_OPERATOR',
  'RETAIL_MANAGER',
  'QUALITY_INSPECTOR',
  'ADMIN',
];

export default function AdminDashboardPage() {
  return (
    <AuthGuard allowedRoles={['ADMIN']}>
      {({ user, token, logout }) => (
        <AdminDashboard user={user} authToken={token} logout={logout} />
      )}
    </AuthGuard>
  );
}

function AdminDashboard({
  user,
  authToken,
  logout,
}: {
  user: AuthUser;
  authToken: string;
  logout: () => void;
}) {
  const [users, setUsers] = useState<PlatformUser[]>([]);
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updatingUserId, setUpdatingUserId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = { Authorization: `Bearer ${authToken}` };
      const [usersRes, overviewRes] = await Promise.all([
        fetch('/api/v1/admin/users', { headers }),
        fetch('/api/v1/admin/overview', { headers }),
      ]);

      if (!usersRes.ok || !overviewRes.ok) {
        throw new Error('Could not load admin data from the server.');
      }

      const [usersData, overviewData] = await Promise.all([
        usersRes.json(),
        overviewRes.json(),
      ]);

      setUsers(usersData);
      setOverview(overviewData);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load admin overview. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        void loadAdminData();
      }
    });
    return () => {
      active = false;
    };
  }, [loadAdminData]);

  const handleRoleChange = async (userId: string, newRole: UserRole) => {
    setUpdatingUserId(userId);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch(`/api/v1/admin/users/${userId}/role`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ role: newRole }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Could not update user role.');
      }

      const updated: PlatformUser = await res.json();
      setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
      setFeedback(`Updated role for ${updated.email} to ${updated.role}.`);
      await loadAdminData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Role update failed. Please try again.'
      );
    } finally {
      setUpdatingUserId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="max-w-7xl mx-auto space-y-8">
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center pb-6 border-b border-slate-900 gap-4">
          <div>
            <span className="text-rose-400 text-xs font-semibold uppercase tracking-wider">
              Signed in as {user.email} ({user.role})
            </span>
            <h1 className="text-3xl font-black tracking-tight text-white mt-1">
              Admin Console
            </h1>
            <p className="text-slate-400 mt-1 text-sm">
              Manage user roles and inspect database counts and audit logs.
            </p>
          </div>
          <div className="flex gap-3">
            <Link
              href="/dashboard/reports"
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-sm transition font-medium"
            >
              Reports
            </Link>
            <Link
              href="/"
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-sm transition font-medium"
            >
              Portal Hub
            </Link>
            <button
              onClick={loadAdminData}
              className="px-4 py-2 bg-rose-500 hover:bg-rose-600 rounded-xl text-sm text-white font-semibold transition"
            >
              Refresh
            </button>
            <button
              onClick={logout}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-sm transition font-semibold"
            >
              Sign out
            </button>
          </div>
        </header>

        {error && (
          <div className="p-4 rounded-xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-300 flex items-center justify-between gap-4">
            <span>{error}</span>
            <button
              onClick={loadAdminData}
              className="px-3 py-1 bg-rose-500/20 hover:bg-rose-500/30 rounded-lg text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {feedback && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-300">
            {feedback}
          </div>
        )}

        {loading && !overview ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center text-slate-400 text-sm">
            Loading admin data...
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400">Database</p>
                <p className="text-lg font-bold text-emerald-400 mt-1 uppercase">
                  {overview?.database_status || 'unknown'}
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400">Users</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {overview?.counts.total_users ?? 0}
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400">Batches</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {overview?.counts.total_batches ?? 0}
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400">Inventory items</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {overview?.counts.total_items ?? 0}
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400">Image analyses</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {overview?.counts.total_image_analyses ?? 0}
                </p>
              </div>
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4">
                <p className="text-xs text-slate-400">Inspections</p>
                <p className="text-2xl font-bold text-white mt-1">
                  {overview?.counts.total_inspections ?? 0}
                </p>
              </div>
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
              <h2 className="text-white font-bold text-sm mb-4 uppercase tracking-wider">
                User accounts & roles
              </h2>

              {users.length === 0 ? (
                <p className="text-sm text-slate-400 py-8 text-center">
                  No users found in the database.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 uppercase font-semibold">
                        <th className="py-2.5 pl-4">Name</th>
                        <th className="py-2.5">Email</th>
                        <th className="py-2.5">Role</th>
                        <th className="py-2.5">Status</th>
                        <th className="py-2.5 text-right pr-4">Change role</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {users.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-800/30">
                          <td className="py-3 pl-4 font-semibold text-white">
                            {u.full_name || '—'}
                          </td>
                          <td className="py-3 text-slate-300 font-mono">{u.email}</td>
                          <td className="py-3 font-mono text-indigo-400 font-bold">
                            {u.role}
                          </td>
                          <td className="py-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                u.is_active
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              }`}
                            >
                              {u.is_active ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td className="py-3 text-right pr-4">
                            <select
                              aria-label={`Role for ${u.email}`}
                              value={u.role}
                              disabled={updatingUserId === u.id}
                              onChange={(e) =>
                                handleRoleChange(u.id, e.target.value as UserRole)
                              }
                              className="px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-rose-500 disabled:opacity-50"
                            >
                              {ALL_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {r}
                                </option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
              <h2 className="text-white font-bold text-sm mb-3 uppercase tracking-wider">
                Recent audit logs
              </h2>
              {overview?.recent_logs && overview.recent_logs.length > 0 ? (
                <div className="font-mono text-xs text-slate-300 space-y-2 bg-black/40 p-4 rounded-xl max-h-56 overflow-y-auto border border-slate-800">
                  {overview.recent_logs.map((log) => (
                    <p key={log.id}>
                      <span className="text-slate-500">
                        [{new Date(log.timestamp).toLocaleString()}]
                      </span>{' '}
                      <span className="text-rose-400 font-bold">{log.action}</span>{' '}
                      <span>{JSON.stringify(log.details)}</span>
                    </p>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-400 py-4">
                  No audit events logged yet.
                </p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
