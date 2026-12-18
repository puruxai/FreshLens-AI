'use client';

import React, { useCallback, useEffect, useState } from 'react';
import AuthGuard from '@/components/AuthGuard';
import { NotificationsDrawer, useNotifications } from '@/components/NotificationsDrawer';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { DataTable, DataTableColumn } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ToastItem, ToastList } from '@/components/ui/Toast';
import { AuthUser, UserRole } from '@/lib/auth';
import { getNavItemsForRole } from '@/lib/navigation';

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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notif = useNotifications(authToken);

  const pushToast = (message: string, kind: ToastItem['kind'] = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  };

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
        throw new Error('Admin data did not load. Check your connection and try again.');
      }
      const [usersData, overviewData] = await Promise.all([
        usersRes.json(),
        overviewRes.json(),
      ]);
      setUsers(usersData);
      setOverview(overviewData);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Admin data did not load. Check your connection and try again.'
      );
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadAdminData();
    });
    return () => {
      active = false;
    };
  }, [loadAdminData]);

  const handleRoleChange = async (userId: string, newRole: UserRole) => {
    setUpdatingUserId(userId);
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
        throw new Error(errData.detail || 'Could not update role.');
      }
      const updated: PlatformUser = await res.json();
      setUsers((prev) => prev.map((u) => (u.id === userId ? updated : u)));
      pushToast(`Role updated for ${updated.email}`);
      await loadAdminData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Role update failed.', 'error');
    } finally {
      setUpdatingUserId(null);
    }
  };

  const userColumns: DataTableColumn<PlatformUser>[] = [
    {
      key: 'name',
      header: 'User',
      render: (u) => (
        <div>
          <p className="font-medium text-ink">{u.full_name || 'No name'}</p>
          <p className="text-[13px] text-ink-soft">{u.email}</p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (u) => (
        <StatusBadge status={u.is_active ? 'fresh' : 'spoiled'} label={u.is_active ? 'Active' : 'Inactive'} />
      ),
    },
    {
      key: 'created',
      header: 'Created',
      render: (u) => (
        <span className="text-[13px] text-ink-soft">
          {new Date(u.created_at).toLocaleDateString()}
        </span>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (u) => (
        <Select
          aria-label={`Role for ${u.email}`}
          value={u.role}
          disabled={updatingUserId === u.id}
          onChange={(e) => handleRoleChange(u.id, e.target.value as UserRole)}
          className="min-w-[230px] max-w-[260px]"
        >
          {ALL_ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </Select>
      ),
    },
  ];

  const logColumns: DataTableColumn<SystemLogEntry>[] = [
    {
      key: 'action',
      header: 'Action',
      render: (log) => <span className="font-medium text-ink">{log.action}</span>,
    },
    {
      key: 'details',
      header: 'Details',
      render: (log) => (
        <span className="text-[13px] text-ink-soft">{JSON.stringify(log.details)}</span>
      ),
    },
    {
      key: 'timestamp',
      header: 'Time',
      render: (log) => (
        <span className="text-[13px] text-ink-soft whitespace-nowrap">
          {new Date(log.timestamp).toLocaleString()}
        </span>
      ),
    },
  ];

  return (
    <AppShell
      user={user}
      onLogout={logout}
      navItems={getNavItemsForRole(user.role)}
      variant="sidebar"
      unreadCount={notif.unreadCount}
      onOpenNotifications={() => setDrawerOpen(true)}
    >
      <div className="space-y-6">
        <PageHeader
          title="Admin"
          description="Assign user roles and review database counts and audit logs."
          action={
            <Button variant="secondary" onClick={loadAdminData} disabled={loading}>
              Refresh
            </Button>
          }
        />

        {overview && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px] text-ink tabular-nums">
            <span>
              <strong>{overview.counts.total_users}</strong> users
            </span>
            <span>
              <strong>{overview.counts.total_items}</strong> items
            </span>
            <span>
              <strong>{overview.counts.total_batches}</strong> batches
            </span>
            <span>
              <strong>{overview.counts.total_inspections}</strong> inspections
            </span>
            <span>
              <strong>{overview.counts.total_image_analyses}</strong> photo checks
            </span>
            <span>
              <strong>{overview.counts.total_storage_readings}</strong> readings
            </span>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-[6px] border border-spoiled bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-spoiled">{error}</p>
            <Button variant="secondary" size="sm" onClick={loadAdminData}>
              Try again
            </Button>
          </div>
        )}

        <section className="space-y-3">
          <h2 className="text-[17px] font-semibold text-ink">Users</h2>
          {loading ? (
            <Skeleton rows={4} />
          ) : users.length === 0 ? (
            <EmptyState
              title="No users found"
              description="Registered accounts will appear here for role assignment."
            />
          ) : (
            <DataTable columns={userColumns} rows={users} rowKey={(u) => u.id} />
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-[17px] font-semibold text-ink">Audit log</h2>
          {loading ? (
            <Skeleton rows={4} />
          ) : !overview || overview.recent_logs.length === 0 ? (
            <EmptyState
              title="No audit events yet"
              description="Role updates and system changes are recorded here."
            />
          ) : (
            <DataTable columns={logColumns} rows={overview.recent_logs} rowKey={(l) => l.id} />
          )}
        </section>
      </div>

      <NotificationsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        notifications={notif.notifications}
        loading={notif.loading}
        error={notif.error}
        onRetry={notif.loadNotifications}
        onMarkRead={notif.markAsRead}
        onMarkAllRead={notif.markAllRead}
      />

      <ToastList toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </AppShell>
  );
}
