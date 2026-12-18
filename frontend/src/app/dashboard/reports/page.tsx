'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import AuthGuard from '@/components/AuthGuard';
import { NotificationsDrawer, useNotifications } from '@/components/NotificationsDrawer';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { DataTable, DataTableColumn } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Select';
import { ShelfLifeBar, getDaysLeft, getFoodStatusFromDays } from '@/components/ui/ShelfLifeBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ToastItem, ToastList } from '@/components/ui/Toast';
import { AuthUser } from '@/lib/auth';
import { getNavItemsForRole } from '@/lib/navigation';

const CATEGORIES = [
  'Fruits',
  'Vegetables',
  'Dairy Products',
  'Meat & Poultry',
  'Seafood',
  'Bakery Products',
  'Packaged Foods',
  'Beverages',
];

const LOCATIONS = [
  'Cold Storage Room 1',
  'Deep Freezer Unit 3',
  'Dry Storage Hall A',
  'Pantry Shelf B',
  'Counter Basket',
];

interface ReportItemType {
  id: string;
  name: string;
  category: string;
  storage_location: string;
  expiry_date: string;
  quantity: number;
  unit: string;
  remaining_shelf_life_days: number;
  status: string;
}

interface ReportData {
  report_title: string;
  summary_stats: {
    total_items: number;
    average_remaining_days?: number;
    shelf_life_warnings?: number;
    use_soon_count?: number;
    storage_compliance_rate?: number;
  };
  items: ReportItemType[];
}

export default function ReportsPageRoute() {
  return (
    <AuthGuard allowedRoles={['ADMIN', 'RETAIL_MANAGER', 'WAREHOUSE_OPERATOR', 'QUALITY_INSPECTOR']}>
      {({ user, token, logout }) => (
        <ReportsPage user={user} authToken={token} logout={logout} />
      )}
    </AuthGuard>
  );
}

function ReportsPage({
  user,
  authToken,
  logout,
}: {
  user: AuthUser;
  authToken: string;
  logout: () => void;
}) {
  const [reportType, setReportType] = useState('freshness');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedLocation, setSelectedLocation] = useState('All');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportData, setReportData] = useState<ReportData | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const notif = useNotifications(authToken);

  const pushToast = (message: string, kind: ToastItem['kind'] = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  };

  const fetchReportPreview = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ report_type: reportType });
    if (startDate) params.append('start_date', startDate);
    if (endDate) params.append('end_date', endDate);
    if (selectedCategory !== 'All') params.append('category', selectedCategory);
    if (selectedLocation !== 'All') params.append('storage_location', selectedLocation);

    try {
      const res = await fetch(`/api/v1/report/preview?${params.toString()}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Report did not load. Check your connection and try again.');
      }
      setReportData(await res.json());
    } catch (err) {
      setReportData(null);
      setError(err instanceof Error ? err.message : 'Report did not load. Try again.');
    } finally {
      setLoading(false);
    }
  }, [authToken, endDate, reportType, selectedCategory, selectedLocation, startDate]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void fetchReportPreview();
    });
    return () => {
      active = false;
    };
  }, [fetchReportPreview]);

  const handleExport = async (format: 'pdf' | 'excel') => {
    const params = new URLSearchParams({ report_type: reportType, format });
    if (startDate) params.append('start_date', startDate);
    if (endDate) params.append('end_date', endDate);
    if (selectedCategory !== 'All') params.append('category', selectedCategory);
    if (selectedLocation !== 'All') params.append('storage_location', selectedLocation);

    try {
      const res = await fetch(`/api/v1/report/export?${params.toString()}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) throw new Error('Report export failed. Try again.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `freshlens_${reportType}_report.${format === 'pdf' ? 'pdf' : 'xlsx'}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      pushToast(format === 'pdf' ? 'PDF exported' : 'Excel exported');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Export failed.', 'error');
    }
  };

  const columns: DataTableColumn<ReportItemType>[] = [
    {
      key: 'name',
      header: 'Item',
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          <p className="text-[13px] text-ink-soft">{r.category}</p>
        </div>
      ),
    },
    {
      key: 'loc',
      header: 'Location',
      render: (r) => <span className="text-ink-soft">{r.storage_location}</span>,
    },
    {
      key: 'qty',
      header: 'Quantity',
      render: (r) => (
        <span>
          {r.quantity} {r.unit}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge status={getFoodStatusFromDays(getDaysLeft(r.expiry_date), r.status)} />
      ),
    },
    {
      key: 'shelf',
      header: 'Shelf life',
      render: (r) => {
        const d = getDaysLeft(r.expiry_date);
        return <ShelfLifeBar daysLeft={d} status={getFoodStatusFromDays(d, r.status)} />;
      },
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
          title="Reports"
          description="Filter stock by date, category, or zone and export PDF or Excel summaries."
          action={
            <>
              <Button variant="secondary" onClick={() => handleExport('excel')}>
                <Download size={16} aria-hidden="true" />
                <span>Export Excel</span>
              </Button>
              <Button variant="primary" onClick={() => handleExport('pdf')}>
                <Download size={16} aria-hidden="true" />
                <span>Export PDF</span>
              </Button>
            </>
          }
        />

        <div className="rounded-[6px] border border-line bg-surface p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <Field label="Report type" htmlFor="rep-type">
            <Select id="rep-type" value={reportType} onChange={(e) => setReportType(e.target.value)}>
              <option value="freshness">Freshness</option>
              <option value="shelf-life">Shelf life</option>
              <option value="storage">Storage compliance</option>
              <option value="waste">Waste risk</option>
            </Select>
          </Field>
          <Field label="Category" htmlFor="rep-cat">
            <Select id="rep-cat" value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)}>
              <option value="All">All categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
          </Field>
          <Field label="Location" htmlFor="rep-loc">
            <Select id="rep-loc" value={selectedLocation} onChange={(e) => setSelectedLocation(e.target.value)}>
              <option value="All">All locations</option>
              {LOCATIONS.map((l) => (
                <option key={l} value={l}>{l}</option>
              ))}
            </Select>
          </Field>
          <Field label="Start date" htmlFor="rep-start">
            <Input id="rep-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="End date" htmlFor="rep-end">
            <Input id="rep-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
        </div>

        {reportData && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px] text-ink tabular-nums">
            <span><strong>{reportData.summary_stats.total_items}</strong> items</span>
            {reportData.summary_stats.average_remaining_days !== undefined && (
              <span><strong>{reportData.summary_stats.average_remaining_days.toFixed(1)}</strong> avg days left</span>
            )}
            {reportData.summary_stats.storage_compliance_rate !== undefined && (
              <span><strong>{reportData.summary_stats.storage_compliance_rate.toFixed(0)}%</strong> storage compliant</span>
            )}
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-[6px] border border-spoiled bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-spoiled">{error}</p>
            <Button variant="secondary" size="sm" onClick={fetchReportPreview}>
              Try again
            </Button>
          </div>
        )}

        {loading ? (
          <Skeleton rows={5} />
        ) : !reportData || reportData.items.length === 0 ? (
          <EmptyState
            title="No matching items"
            description="Adjust your date, category, or location filters and try again."
          />
        ) : (
          <DataTable columns={columns} rows={reportData.items} rowKey={(r) => r.id} />
        )}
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
