'use client';

import React, { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import AuthGuard from '@/components/AuthGuard';
import { NotificationsDrawer, useNotifications } from '@/components/NotificationsDrawer';
import { ConsumerPhotoCheck, ScanResult } from '@/components/consumer/ConsumerPhotoCheck';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { DataTable, DataTableColumn } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Select';
import { ShelfLifeBar, getFoodStatusFromDays } from '@/components/ui/ShelfLifeBar';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ToastItem, ToastList } from '@/components/ui/Toast';
import { AuthUser } from '@/lib/auth';
import { getNavItemsForRole } from '@/lib/navigation';
import { validateImageUploadSize } from '@/lib/upload';

interface GroceryItem {
  id: string;
  name: string;
  category: string;
  daysLeft: number;
  storage: string;
}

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

const INITIAL_GROCERIES: GroceryItem[] = [
  { id: '1', name: 'Fresh strawberries', category: 'Fruits', daysLeft: 1, storage: 'Fridge' },
  { id: '2', name: 'Spinach bunches', category: 'Vegetables', daysLeft: 2, storage: 'Crisper drawer' },
  { id: '3', name: 'Organic bananas', category: 'Fruits', daysLeft: 3, storage: 'Pantry' },
  { id: '4', name: 'Whole milk', category: 'Dairy Products', daysLeft: 4, storage: 'Fridge' },
  { id: '5', name: 'Eggs carton', category: 'Dairy Products', daysLeft: 12, storage: 'Fridge' },
];

export default function ConsumerDashboardPage() {
  return (
    <AuthGuard allowedRoles={['CONSUMER', 'ADMIN']}>
      {({ user, token, logout }) => (
        <ConsumerDashboard user={user} authToken={token} logout={logout} />
      )}
    </AuthGuard>
  );
}

function ConsumerDashboard({
  user,
  authToken,
  logout,
}: {
  user: AuthUser;
  authToken: string;
  logout: () => void;
}) {
  const [groceries, setGroceries] = useState<GroceryItem[]>(INITIAL_GROCERIES);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'fresh' | 'soon' | 'spoiled'>('ALL');
  const [sortKey, setSortKey] = useState<'daysLeft' | 'name'>('daysLeft');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [itemForm, setItemForm] = useState({ name: '', category: 'Fruits', daysLeft: '5', storage: 'Fridge' });
  const [formError, setFormError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const notif = useNotifications(authToken);

  const pushToast = (message: string, kind: ToastItem['kind'] = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const sizeError = validateImageUploadSize(file);
    if (sizeError) {
      setUploadError(sizeError);
      setSelectedFile(null);
      setPreviewUrl(null);
      setScanResult(null);
      e.target.value = '';
      return;
    }
    setUploadError(null);
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setScanResult(null);
  };

  const runPhotoCheck = async () => {
    if (!selectedFile) return;
    const sizeError = validateImageUploadSize(selectedFile);
    if (sizeError) {
      setUploadError(sizeError);
      return;
    }
    setUploadError(null);
    setIsScanning(true);
    const formData = new FormData();
    formData.append('file', selectedFile);
    try {
      const res = await fetch('/api/v1/image-analysis/scan', {
        method: 'POST',
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        body: formData,
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Photo check failed. Try another image.');
      }
      const data = await res.json();
      const score = typeof data.freshness_score === 'number' ? data.freshness_score : null;
      setScanResult({
        filename: selectedFile.name,
        score,
        daysRemaining: score !== null ? Math.max(0, Math.floor(score / 12)) : null,
        statusMessage: data.status_message || 'Estimate completed.',
        confidence: typeof data.confidence === 'number' ? data.confidence : null,
        freshness_score: score,
        color_degradation: typeof data.color_degradation === 'number' ? data.color_degradation : null,
        texture_roughness: typeof data.texture_roughness === 'number' ? data.texture_roughness : null,
        methodology: typeof data.methodology === 'string' ? data.methodology : undefined,
        classification_label:
          typeof data.classification_label === 'string' ? data.classification_label : undefined,
        is_rule_based_estimate:
          typeof data.is_rule_based_estimate === 'boolean'
            ? data.is_rule_based_estimate
            : undefined,
      });
      pushToast('Photo checked');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Photo check failed. Try again.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!itemForm.name.trim()) {
      setFormError('Enter an item name.');
      return;
    }
    const parsedDays = Number(itemForm.daysLeft);
    if (Number.isNaN(parsedDays)) {
      setFormError('Enter the number of days left.');
      return;
    }
    setGroceries((prev) => [
      ...prev,
      {
        id: `${Date.now()}`,
        name: itemForm.name.trim(),
        category: itemForm.category,
        daysLeft: Math.round(parsedDays),
        storage: itemForm.storage.trim() || 'Fridge',
      },
    ]);
    setItemForm({ name: '', category: 'Fruits', daysLeft: '5', storage: 'Fridge' });
    setAddOpen(false);
    pushToast('Item saved');
  };

  const needsAttention = useMemo(
    () => [...groceries].filter((g) => g.daysLeft <= 2).sort((a, b) => a.daysLeft - b.daysLeft),
    [groceries]
  );

  const visibleRows = useMemo(() => {
    const filtered = groceries.filter(
      (g) => statusFilter === 'ALL' || getFoodStatusFromDays(g.daysLeft) === statusFilter
    );
    return [...filtered].sort((a, b) => {
      const cmp = sortKey === 'daysLeft' ? a.daysLeft - b.daysLeft : a.name.localeCompare(b.name);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [groceries, statusFilter, sortKey, sortDir]);

  const counts = useMemo(() => {
    let soon = 0;
    let spoiled = 0;
    for (const g of groceries) {
      const s = getFoodStatusFromDays(g.daysLeft);
      if (s === 'soon') soon += 1;
      if (s === 'spoiled') spoiled += 1;
    }
    return { total: groceries.length, soon, spoiled };
  }, [groceries]);

  const columns: DataTableColumn<GroceryItem>[] = [
    {
      key: 'name',
      header: 'Item',
      sortable: true,
      render: (row) => (
        <div>
          <p className="font-medium text-ink">{row.name}</p>
          <p className="text-[13px] text-ink-soft">{row.category}</p>
        </div>
      ),
    },
    { key: 'storage', header: 'Location', render: (row) => <span className="text-ink-soft">{row.storage}</span> },
    { key: 'status', header: 'Status', render: (row) => <StatusBadge status={getFoodStatusFromDays(row.daysLeft)} /> },
    { key: 'daysLeft', header: 'Shelf life', sortable: true, render: (row) => <ShelfLifeBar daysLeft={row.daysLeft} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <Button
          variant="quiet"
          size="sm"
          aria-label={`Delete ${row.name}`}
          onClick={() => {
            setGroceries((prev) => prev.filter((g) => g.id !== row.id));
            pushToast('Item removed');
          }}
        >
          <Trash2 size={16} aria-hidden="true" />
        </Button>
      ),
    },
  ];

  return (
    <AppShell
      user={user}
      onLogout={logout}
      navItems={getNavItemsForRole(user.role)}
      variant="topbar"
      unreadCount={notif.unreadCount}
      onOpenNotifications={() => setDrawerOpen(true)}
    >
      <div className="space-y-8">
        <PageHeader
          title="Kitchen inventory"
          description="Check which items to use first and run a photo check on anything uncertain."
          action={
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              <Plus size={16} aria-hidden="true" />
              <span>Add item</span>
            </Button>
          }
        />

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px] text-ink tabular-nums">
          <span><strong>{counts.total}</strong> items</span>
          <span><strong>{counts.soon}</strong> use soon</span>
          <span><strong>{counts.spoiled}</strong> past date</span>
        </div>

        <section className="space-y-3">
          <h2 className="text-[17px] font-semibold text-ink">Needs attention today</h2>
          {needsAttention.length === 0 ? (
            <div className="rounded-[6px] border border-line bg-surface px-4 py-3 text-[15px] text-ink-soft">
              Nothing expires in the next 2 days.
            </div>
          ) : (
            <div className="rounded-[6px] border border-line bg-surface divide-y divide-line">
              {needsAttention.map((item) => (
                <div key={item.id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <StatusBadge status={getFoodStatusFromDays(item.daysLeft)} />
                    <div>
                      <p className="text-[15px] font-medium text-ink">{item.name}</p>
                      <p className="text-[13px] text-ink-soft">{item.storage}</p>
                    </div>
                  </div>
                  <ShelfLifeBar daysLeft={item.daysLeft} />
                </div>
              ))}
            </div>
          )}
        </section>

        <ConsumerPhotoCheck
          selectedFile={selectedFile}
          previewUrl={previewUrl}
          scanResult={scanResult}
          isScanning={isScanning}
          uploadError={uploadError}
          onFileChange={handleFileChange}
          onRunCheck={runPhotoCheck}
        />

        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold text-ink">All items</h2>
            <div className="w-full sm:w-48">
              <Select
                aria-label="Filter items by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              >
                <option value="ALL">All statuses</option>
                <option value="fresh">Fresh</option>
                <option value="soon">Use soon</option>
                <option value="spoiled">Past date</option>
              </Select>
            </div>
          </div>

          {visibleRows.length === 0 ? (
            <EmptyState
              title="No items yet"
              description="Add your first item to start tracking dates."
              action={<Button variant="primary" onClick={() => setAddOpen(true)}>Add item</Button>}
            />
          ) : (
            <DataTable
              columns={columns}
              rows={visibleRows}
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
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add item">
        <form onSubmit={handleSaveItem} className="space-y-4">
          {formError && <p role="alert" className="text-[14px] text-spoiled">{formError}</p>}
          <Field label="Item name" htmlFor="c-name">
            <Input id="c-name" value={itemForm.name} onChange={(e) => setItemForm((p) => ({ ...p, name: e.target.value }))} placeholder="Milk, apples, chicken" />
          </Field>
          <Field label="Category" htmlFor="c-cat">
            <Select id="c-cat" value={itemForm.category} onChange={(e) => setItemForm((p) => ({ ...p, category: e.target.value }))}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Days left" htmlFor="c-days">
              <Input id="c-days" type="number" value={itemForm.daysLeft} onChange={(e) => setItemForm((p) => ({ ...p, daysLeft: e.target.value }))} />
            </Field>
            <Field label="Storage location" htmlFor="c-loc">
              <Input id="c-loc" value={itemForm.storage} onChange={(e) => setItemForm((p) => ({ ...p, storage: e.target.value }))} />
            </Field>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Save item</Button>
          </div>
        </form>
      </Modal>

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
