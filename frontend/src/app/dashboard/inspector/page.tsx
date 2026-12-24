'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import AuthGuard from '@/components/AuthGuard';
import { NotificationsDrawer, useNotifications } from '@/components/NotificationsDrawer';
import { InspectorFormPanel, mapInspectionStatus } from '@/components/inspector/InspectorForm';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { DataTable, DataTableColumn } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Select';
import { ShelfLifeBar, getFoodStatusFromDays } from '@/components/ui/ShelfLifeBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ToastItem, ToastList } from '@/components/ui/Toast';
import { AuthUser } from '@/lib/auth';
import { getNavItemsForRole } from '@/lib/navigation';
import { validateImageUploadSize } from '@/lib/upload';

interface InspectionRecord {
  id: string;
  product_name: string;
  category: string;
  predicted_shelf_life_days: number;
  status: string;
  needs_manual_review?: boolean;
  ai_confidence?: number | null;
  confidence?: number | null;
  freshness_score?: number | null;
  color_degradation?: number | null;
  texture_roughness?: number | null;
  methodology?: string;
  classification_label?: string;
  is_rule_based_estimate?: boolean;
  inspected_at: string;
}

interface DashboardSummary {
  total_inspections: number;
  pending_inspections: number;
  passed_inspections: number;
  warning_inspections: number;
  quarantined_inspections: number;
}

export default function InspectorDashboardRoute() {
  return (
    <AuthGuard allowedRoles={['QUALITY_INSPECTOR', 'ADMIN']}>
      {({ user, token, logout }) => (
        <InspectorDashboardPage user={user} authToken={token} logout={logout} />
      )}
    </AuthGuard>
  );
}

function InspectorDashboardPage({
  user,
  authToken,
  logout,
}: {
  user: AuthUser;
  authToken: string;
  logout: () => void;
}) {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [selected, setSelected] = useState<InspectionRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const [productName, setProductName] = useState('Gala Apples');
  const [category, setCategory] = useState('Fruits');
  const [packagingType, setPackagingType] = useState('Cartboard Box');
  const [storageLocation, setStorageLocation] = useState('Cold Storage A');
  const [temperature, setTemperature] = useState(4.0);
  const [humidity, setHumidity] = useState(85.0);
  const [storageDuration, setStorageDuration] = useState(2.0);
  const [statusDecision, setStatusDecision] = useState('PASSED');
  const [actionTaken, setActionTaken] = useState('APPROVED FOR RETAIL');
  const [remarks, setRemarks] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const notif = useNotifications(authToken);

  const pushToast = (message: string, kind: ToastItem['kind'] = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = { Authorization: `Bearer ${authToken}` };
      const [sumRes, listRes] = await Promise.all([
        fetch('/api/v1/inspection/dashboard', { headers }),
        fetch('/api/v1/inspection/list', { headers }),
      ]);
      if (!sumRes.ok || !listRes.ok) {
        throw new Error('Inspections did not load. Check your connection and try again.');
      }
      const [sumData, listData] = await Promise.all([sumRes.json(), listRes.json()]);
      setSummary(sumData);
      setInspections(listData);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Inspections did not load. Check your connection and try again.'
      );
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const sizeError = validateImageUploadSize(file);
    if (sizeError) {
      setUploadError(sizeError);
      setSelectedFile(null);
      setPreviewUrl(null);
      e.target.value = '';
      return;
    }
    setUploadError(null);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleCreateInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFile) {
      const sizeError = validateImageUploadSize(selectedFile);
      if (sizeError) {
        setUploadError(sizeError);
        return;
      }
    }
    setSubmitting(true);
    setUploadError(null);

    const formData = new FormData();
    formData.append('product_name', productName);
    formData.append('category', category);
    formData.append('packaging_type', packagingType);
    formData.append('storage_location', storageLocation);
    formData.append('storage_temperature', temperature.toString());
    formData.append('humidity', humidity.toString());
    formData.append('air_circulation', 'Medium');
    formData.append('light_exposure', 'Low');
    formData.append('storage_duration_days', storageDuration.toString());
    formData.append('status_in', statusDecision);
    formData.append('action_taken', actionTaken);
    formData.append('remarks', remarks);
    if (selectedFile) formData.append('file', selectedFile);

    try {
      const res = await fetch('/api/v1/inspection/', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
        body: formData,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Could not save inspection.');
      }
      const created: InspectionRecord = await res.json();
      setSelected(created);
      setSelectedFile(null);
      setPreviewUrl(null);
      pushToast('Inspection saved');
      await loadData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not save inspection.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const visibleInspections = useMemo(
    () => inspections.filter((r) => statusFilter === 'ALL' || r.status.toUpperCase() === statusFilter),
    [inspections, statusFilter]
  );

  const columns: DataTableColumn<InspectionRecord>[] = [
    {
      key: 'product',
      header: 'Lot / Item',
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.product_name}</p>
          <p className="text-[13px] text-ink-soft">{r.category}</p>
        </div>
      ),
    },
    {
      key: 'decision',
      header: 'Decision',
      render: (r) => <StatusBadge status={mapInspectionStatus(r.status)} label={r.status} />,
    },
    {
      key: 'days',
      header: 'Estimated life',
      render: (r) => (
        <ShelfLifeBar
          daysLeft={Math.round(r.predicted_shelf_life_days)}
          status={getFoodStatusFromDays(Math.round(r.predicted_shelf_life_days), r.status)}
        />
      ),
    },
    {
      key: 'when',
      header: 'Inspected',
      render: (r) => <span className="text-[13px] text-ink-soft">{new Date(r.inspected_at).toLocaleString()}</span>,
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
      <div className="space-y-8">
        <PageHeader
          title="Quality inspections"
          description="Upload a lot photo, review the estimate, and record an inspection decision."
        />

        {summary && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px] text-ink tabular-nums">
            <span><strong>{summary.total_inspections}</strong> inspections</span>
            <span><strong>{summary.passed_inspections}</strong> passed</span>
            <span><strong>{summary.warning_inspections}</strong> warning</span>
            <span><strong>{summary.pending_inspections}</strong> pending</span>
            <span><strong>{summary.quarantined_inspections}</strong> quarantined</span>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-[6px] border border-spoiled bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-spoiled">{error}</p>
            <Button variant="secondary" size="sm" onClick={loadData}>Try again</Button>
          </div>
        )}

        <InspectorFormPanel
          selectedFile={selectedFile}
          previewUrl={previewUrl}
          uploadError={uploadError}
          selected={selected}
          onFileChange={handleFileChange}
          onSubmit={handleCreateInspection}
          submitting={submitting}
          productName={productName}
          setProductName={setProductName}
          category={category}
          setCategory={setCategory}
          packagingType={packagingType}
          setPackagingType={setPackagingType}
          storageLocation={storageLocation}
          setStorageLocation={setStorageLocation}
          temperature={temperature}
          setTemperature={setTemperature}
          humidity={humidity}
          setHumidity={setHumidity}
          storageDuration={storageDuration}
          setStorageDuration={setStorageDuration}
          statusDecision={statusDecision}
          setStatusDecision={setStatusDecision}
          actionTaken={actionTaken}
          setActionTaken={setActionTaken}
          remarks={remarks}
          setRemarks={setRemarks}
        />

        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold text-ink">Inspection log</h2>
            <div className="w-full sm:w-48">
              <Select aria-label="Filter inspections by decision" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="ALL">All decisions</option>
                <option value="PASSED">Passed</option>
                <option value="WARNING">Warning</option>
                <option value="PENDING">Pending</option>
                <option value="REJECTED">Rejected</option>
                <option value="QUARANTINED">Quarantined</option>
              </Select>
            </div>
          </div>

          {loading ? (
            <Skeleton rows={4} />
          ) : visibleInspections.length === 0 ? (
            <EmptyState title="No inspections yet" description="Record an inspection above to see the decision log." />
          ) : (
            <DataTable columns={columns} rows={visibleInspections} rowKey={(r) => r.id} onRowClick={(r) => setSelected(r)} />
          )}
        </section>
      </div>

      <NotificationsDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} notifications={notif.notifications} loading={notif.loading} error={notif.error} onRetry={notif.loadNotifications} onMarkRead={notif.markAsRead} onMarkAllRead={notif.markAllRead} />
      <ToastList toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </AppShell>
  );
}
