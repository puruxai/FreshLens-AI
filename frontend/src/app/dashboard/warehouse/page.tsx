'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Thermometer, Trash2 } from 'lucide-react';
import AuthGuard from '@/components/AuthGuard';
import { NeedsAttentionSection } from '@/components/NeedsAttentionSection';
import { NotificationsDrawer, useNotifications } from '@/components/NotificationsDrawer';
import { StorageChart } from '@/components/warehouse/StorageChart';
import {
  WarehouseItemForm,
  WarehouseItemModal,
  WarehouseReadingForm,
  WarehouseReadingModal,
} from '@/components/warehouse/WarehouseModals';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { DataTable, DataTableColumn } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Select';
import { ShelfLifeBar, getDaysLeft, getFoodStatusFromDays } from '@/components/ui/ShelfLifeBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ToastItem, ToastList } from '@/components/ui/Toast';
import { AuthUser } from '@/lib/auth';
import { getNavItemsForRole } from '@/lib/navigation';

interface BatchType {
  id: string;
  batch_number: string;
}

interface InventoryItemType {
  id: string;
  name: string;
  category: string;
  batch_id: string | null;
  quantity: number;
  unit: string;
  packaging_type?: string | null;
  expiry_date: string;
  status: string;
  storage_location?: string | null;
}

interface StorageReadingType {
  id: string;
  item_id: string;
  warehouse_zone: string;
  temperature: number;
  humidity: number;
  air_circulation: string;
  recorded_at: string;
}

export default function WarehouseDashboardPage() {
  return (
    <AuthGuard allowedRoles={['WAREHOUSE_OPERATOR', 'ADMIN']}>
      {({ user, token, logout }) => (
        <WarehouseDashboard user={user} authToken={token} logout={logout} />
      )}
    </AuthGuard>
  );
}

function WarehouseDashboard({
  user,
  authToken,
  logout,
}: {
  user: AuthUser;
  authToken: string;
  logout: () => void;
}) {
  const [items, setItems] = useState<InventoryItemType[]>([]);
  const [batches, setBatches] = useState<BatchType[]>([]);
  const [readings, setReadings] = useState<StorageReadingType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'fresh' | 'soon' | 'spoiled'>('ALL');
  const [sortKey, setSortKey] = useState<'daysLeft' | 'name'>('daysLeft');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [readingModalOpen, setReadingModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItemType | null>(null);
  const [saving, setSaving] = useState(false);
  const [itemForm, setItemForm] = useState<WarehouseItemForm>({
    name: '',
    category: 'Fruits',
    batch_id: '',
    quantity: 1,
    unit: 'kg',
    packaging_type: 'None',
    expiry_date: '',
    storage_location: 'Cold Storage Room 1',
  });
  const [readingForm, setReadingForm] = useState<WarehouseReadingForm>({
    item_id: '',
    temperature: 4.0,
    humidity: 85.0,
    air_circulation: 'Medium',
    light_exposure: 'Low',
  });

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const notif = useNotifications(authToken);

  const pushToast = (message: string, kind: ToastItem['kind'] = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  };

  const loadWarehouseData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = { Authorization: `Bearer ${authToken}` };
      const [itemsRes, batchesRes, readingsRes] = await Promise.all([
        fetch('/api/v1/inventory/items', { headers }),
        fetch('/api/v1/inventory/batches', { headers }),
        fetch('/api/v1/storage/readings?limit=50', { headers }),
      ]);
      if (!itemsRes.ok || !batchesRes.ok || !readingsRes.ok) {
        throw new Error('Warehouse data did not load. Check your connection and try again.');
      }
      const [itemsData, batchesData, readingsData] = await Promise.all([
        itemsRes.json(),
        batchesRes.json(),
        readingsRes.json(),
      ]);
      setItems(itemsData);
      setBatches(batchesData);
      setReadings(readingsData);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Warehouse data did not load. Check your connection and try again.'
      );
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadWarehouseData();
    });
    return () => {
      active = false;
    };
  }, [loadWarehouseData]);

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = { ...itemForm, batch_id: itemForm.batch_id || null, expiry_date: new Date(`${itemForm.expiry_date}T12:00:00Z`).toISOString(), storage_location: itemForm.storage_location || null };
      const url = editingItem ? `/api/v1/inventory/items/${editingItem.id}` : '/api/v1/inventory/items';
      const res = await fetch(url, { method: editingItem ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` }, body: JSON.stringify(payload) });
      if (!res.ok) throw new Error('Could not save item.');
      setItemModalOpen(false);
      pushToast('Item saved');
      await loadWarehouseData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not save item.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveReading = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!readingForm.item_id) return;
    setSaving(true);
    try {
      const res = await fetch('/api/v1/storage/reading', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` }, body: JSON.stringify(readingForm) });
      if (!res.ok) throw new Error('Could not save reading.');
      setReadingModalOpen(false);
      pushToast('Reading saved');
      await loadWarehouseData();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not save reading.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: InventoryItemType) => {
    if (!confirm(`Delete ${item.name}?`)) return;
    const res = await fetch(`/api/v1/inventory/items/${item.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (!res.ok) {
      pushToast('Could not delete item.', 'error');
      return;
    }
    pushToast('Item deleted');
    await loadWarehouseData();
  };

  const visibleItems = useMemo(() => {
    const filtered = items.filter((it) => {
      if (statusFilter === 'ALL') return true;
      return getFoodStatusFromDays(getDaysLeft(it.expiry_date), it.status) === statusFilter;
    });
    return [...filtered].sort((a, b) => {
      const cmp =
        sortKey === 'daysLeft'
          ? getDaysLeft(a.expiry_date) - getDaysLeft(b.expiry_date)
          : a.name.localeCompare(b.name);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [items, statusFilter, sortKey, sortDir]);

  const counts = useMemo(() => {
    let soon = 0;
    let spoiled = 0;
    for (const it of items) {
      const s = getFoodStatusFromDays(getDaysLeft(it.expiry_date), it.status);
      if (s === 'soon') soon += 1;
      if (s === 'spoiled') spoiled += 1;
    }
    return { total: items.length, soon, spoiled };
  }, [items]);

  const itemColumns: DataTableColumn<InventoryItemType>[] = [
    {
      key: 'name',
      header: 'Item',
      sortable: true,
      render: (r) => (
        <div>
          <p className="font-medium text-ink">{r.name}</p>
          <p className="text-[13px] text-ink-soft">{r.category}</p>
        </div>
      ),
    },
    { key: 'qty', header: 'Quantity', render: (r) => <span>{r.quantity} {r.unit}</span> },
    { key: 'zone', header: 'Zone', render: (r) => <span className="text-ink-soft">{r.storage_location || 'Unassigned'}</span> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={getFoodStatusFromDays(getDaysLeft(r.expiry_date), r.status)} /> },
    {
      key: 'daysLeft',
      header: 'Shelf life',
      sortable: true,
      render: (r) => <ShelfLifeBar daysLeft={getDaysLeft(r.expiry_date)} status={getFoodStatusFromDays(getDaysLeft(r.expiry_date), r.status)} />,
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1">
          <Button
            variant="quiet"
            size="sm"
            onClick={() => {
              setEditingItem(r);
              setItemForm({
                name: r.name,
                category: r.category,
                batch_id: r.batch_id || '',
                quantity: r.quantity,
                unit: r.unit,
                packaging_type: r.packaging_type || 'None',
                expiry_date: r.expiry_date.slice(0, 10),
                storage_location: r.storage_location || 'Cold Storage Room 1',
              });
              setItemModalOpen(true);
            }}
          >
            Edit
          </Button>
          <Button variant="quiet" size="sm" aria-label={`Delete ${r.name}`} onClick={() => void handleDelete(r)}>
            <Trash2 size={16} aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  const readingColumns: DataTableColumn<StorageReadingType>[] = [
    { key: 'zone', header: 'Zone', render: (r) => <span className="font-medium">{r.warehouse_zone}</span> },
    { key: 'temp', header: 'Temp', render: (r) => <span>{r.temperature.toFixed(1)} °C</span> },
    { key: 'hum', header: 'Humidity', render: (r) => <span>{r.humidity.toFixed(0)}%</span> },
    { key: 'air', header: 'Airflow', render: (r) => <span className="text-ink-soft">{r.air_circulation}</span> },
    { key: 'recorded', header: 'Recorded', render: (r) => <span className="text-[13px] text-ink-soft">{new Date(r.recorded_at).toLocaleString()}</span> },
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
          title="Warehouse storage"
          description="Monitor stock dates and cold-room temperature and humidity."
          action={
            <>
              <Button variant="secondary" onClick={() => { setReadingForm((p) => ({ ...p, item_id: items[0]?.id || '' })); setReadingModalOpen(true); }} disabled={items.length === 0}>
                <Thermometer size={16} aria-hidden="true" />
                <span>Log reading</span>
              </Button>
              <Button variant="primary" onClick={() => { setEditingItem(null); setItemModalOpen(true); }}>
                <Plus size={16} aria-hidden="true" />
                <span>Add item</span>
              </Button>
            </>
          }
        />

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px] text-ink tabular-nums">
          <span><strong>{counts.total}</strong> items</span>
          <span><strong>{counts.soon}</strong> use soon</span>
          <span><strong>{counts.spoiled}</strong> past date</span>
          <span><strong>{readings.length}</strong> readings</span>
        </div>

        {error && (
          <div role="alert" className="rounded-[6px] border border-spoiled bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-spoiled">{error}</p>
            <Button variant="secondary" size="sm" onClick={loadWarehouseData}>Try again</Button>
          </div>
        )}

        <NeedsAttentionSection
          items={items}
          loading={loading}
          emptyText="No warehouse items expire within 2 days."
        />

        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold text-ink">Warehouse stock</h2>
            <div className="w-full sm:w-48">
              <Select aria-label="Filter stock by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
                <option value="ALL">All statuses</option>
                <option value="fresh">Fresh</option>
                <option value="soon">Use soon</option>
                <option value="spoiled">Past date</option>
              </Select>
            </div>
          </div>

          {loading ? (
            <Skeleton rows={4} />
          ) : visibleItems.length === 0 ? (
            <EmptyState title="No items yet" description="Add your first item to start tracking warehouse dates." />
          ) : (
            <DataTable
              columns={itemColumns}
              rows={visibleItems}
              rowKey={(r) => r.id}
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={(k) => {
                const nextKey = k === 'name' ? 'name' : 'daysLeft';
                if (sortKey === nextKey) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                else {
                  setSortKey(nextKey);
                  setSortDir('asc');
                }
              }}
            />
          )}
        </section>

        <section className="space-y-3">
          <h2 className="text-[17px] font-semibold text-ink">Storage readings</h2>
          {loading ? (
            <Skeleton rows={3} />
          ) : readings.length === 0 ? (
            <EmptyState title="No storage readings yet" description="Log a temperature and humidity reading for an item." />
          ) : (
            <div className="space-y-4">
              <StorageChart readings={readings} />
              <DataTable columns={readingColumns} rows={readings} rowKey={(r) => r.id} />
            </div>
          )}
        </section>
      </div>

      <WarehouseItemModal open={itemModalOpen} editing={Boolean(editingItem)} itemForm={itemForm} setItemForm={setItemForm} batches={batches} saving={saving} onClose={() => setItemModalOpen(false)} onSubmit={handleSaveItem} />
      <WarehouseReadingModal open={readingModalOpen} readingForm={readingForm} setReadingForm={setReadingForm} items={items} saving={saving} onClose={() => setReadingModalOpen(false)} onSubmit={handleSaveReading} />
      <NotificationsDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} notifications={notif.notifications} loading={notif.loading} error={notif.error} onRetry={notif.loadNotifications} onMarkRead={notif.markAsRead} onMarkAllRead={notif.markAllRead} />
      <ToastList toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </AppShell>
  );
}
