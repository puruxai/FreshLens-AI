'use client';

import React, { useMemo, useState } from 'react';
import { PackagePlus, Plus, Trash2 } from 'lucide-react';
import AuthGuard from '@/components/AuthGuard';
import { useNotifications } from '@/components/NotificationsDrawer';
import { NeedsAttentionSection } from '@/components/NeedsAttentionSection';
import { RetailItemDetailsModal } from '@/components/retail/RetailItemDetailsModal';
import { BatchFormModal, ItemFormModal } from '@/components/retail/RetailItemModals';
import { RetailNotificationsDrawer } from '@/components/retail/RetailNotificationsDrawer';
import {
  BatchFormState,
  ImageAnalysisType,
  InventoryItemType,
  ItemFormState,
  RecommendationsReportType,
  ScoringReportType,
  SimPredictionType,
  StorageFormState,
  StorageHistoryPointType,
  StorageReportType,
  runShelfLifePredictionKinetics,
} from '@/components/retail/types';
import { useRetailData } from '@/components/retail/useRetailDashboard';
import { AppShell } from '@/components/ui/AppShell';
import { Button } from '@/components/ui/Button';
import { DataTable, DataTableColumn } from '@/components/ui/DataTable';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { PageHeader } from '@/components/ui/PageHeader';
import { Select } from '@/components/ui/Select';
import { ShelfLifeBar, getDaysLeft, getFoodStatusFromDays } from '@/components/ui/ShelfLifeBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { ToastItem, ToastList } from '@/components/ui/Toast';
import { AuthUser } from '@/lib/auth';
import { getNavItemsForRole } from '@/lib/navigation';
import { validateImageUploadSize } from '@/lib/upload';

export default function RetailDashboardPage() {
  return (
    <AuthGuard allowedRoles={['RETAIL_MANAGER', 'ADMIN']}>
      {({ user, token, logout }) => (
        <RetailDashboard user={user} authToken={token} logout={logout} />
      )}
    </AuthGuard>
  );
}

function RetailDashboard({ user, authToken, logout }: { user: AuthUser; authToken: string; logout: () => void }) {
  const { items, batches, loading, error, fetchInventoryAndBatches, fetchItemDetails } = useRetailData(authToken);
  const notif = useNotifications(authToken);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'fresh' | 'soon' | 'spoiled'>('ALL');
  const [sortKey, setSortKey] = useState<'daysLeft' | 'name'>('daysLeft');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [editingItem] = useState<InventoryItemType | null>(null);
  const [itemForm, setItemForm] = useState<ItemFormState>({
    name: '',
    category: 'Fruits',
    batch_id: '',
    quantity: 1,
    unit: 'kg',
    packaging_type: 'None',
    expiry_date: '',
    storage_location: '',
  });
  const [batchForm, setBatchForm] = useState<BatchFormState>({ batch_number: '', supplier_name: '' });
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  const [selectedItem, setSelectedItem] = useState<InventoryItemType | null>(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [itemAnalyses, setItemAnalyses] = useState<ImageAnalysisType[]>([]);
  const [scoringReport, setScoringReport] = useState<ScoringReportType | null>(null);
  const [recommendationsReport, setRecommendationsReport] = useState<RecommendationsReportType | null>(null);
  const [activeRecTab, setActiveRecTab] = useState<'storage' | 'consumption' | 'rotation' | 'waste' | 'quality'>('storage');
  const [storageReport, setStorageReport] = useState<StorageReportType | null>(null);
  const [storageHistory, setStorageHistory] = useState<StorageHistoryPointType[]>([]);
  const [storageForm, setStorageForm] = useState<StorageFormState>({ temperature: 4.0, humidity: 85.0, air_circulation: 'Medium', light_exposure: 'Low' });
  const [simTemp, setSimTemp] = useState(4.0);
  const [simHumidity, setSimHumidity] = useState(85.0);
  const [simPrediction, setSimPrediction] = useState<SimPredictionType | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const canWrite = user.role === 'RETAIL_MANAGER' || user.role === 'ADMIN';

  const pushToast = (message: string, kind: ToastItem['kind'] = 'success') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev, { id, message, kind }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4000);
  };

  const openDetails = async (item: InventoryItemType) => {
    setSelectedItem(item);
    setIsDetailsModalOpen(true);
    setModalLoading(true);
    setModalError(null);
    setSelectedFile(null);
    setFilePreview(null);
    setSimPrediction(null);
    try {
      const details = await fetchItemDetails(item.id);
      setItemAnalyses(details.analyses);
      setStorageReport(details.storage);
      setStorageHistory(details.history);
      setScoringReport(details.scoring);
      setRecommendationsReport(details.recommendations);
    } catch {
      setModalError('Some item details did not load.');
    } finally {
      setModalLoading(false);
    }
  };

  const handleItemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/v1/inventory/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ ...itemForm, batch_id: itemForm.batch_id || null, expiry_date: new Date(`${itemForm.expiry_date}T12:00:00Z`).toISOString() }),
    });
    if (!res.ok) return pushToast('Could not save item.', 'error');
    setIsItemModalOpen(false);
    pushToast('Item saved');
    await fetchInventoryAndBatches();
  };

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/v1/inventory/batches', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(batchForm),
    });
    if (!res.ok) return pushToast('Could not create batch.', 'error');
    setIsBatchModalOpen(false);
    setBatchForm({ batch_number: '', supplier_name: '' });
    pushToast('Batch created');
    await fetchInventoryAndBatches();
  };

  const handleDeleteItem = async (item: InventoryItemType) => {
    if (!confirm(`Delete ${item.name}?`)) return;
    const res = await fetch(`/api/v1/inventory/items/${item.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (!res.ok) return pushToast('Could not delete item.', 'error');
    pushToast('Item deleted');
    await fetchInventoryAndBatches();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const sizeErr = validateImageUploadSize(file);
    if (sizeErr) {
      setModalError(sizeErr);
      e.target.value = '';
      return;
    }
    setModalError(null);
    setSelectedFile(file);
    setFilePreview(URL.createObjectURL(file));
  };

  const handleUploadAndAnalyze = async () => {
    if (!selectedFile || !selectedItem) return;
    const sizeErr = validateImageUploadSize(selectedFile);
    if (sizeErr) return setModalError(sizeErr);
    setIsUploading(true);
    const formData = new FormData();
    formData.append('item_id', selectedItem.id);
    formData.append('file', selectedFile);
    const res = await fetch('/api/v1/image-analysis/upload', {
      method: 'POST',
      headers: { Authorization: `Bearer ${authToken}` },
      body: formData,
    });
    setIsUploading(false);
    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      return setModalError(errData.detail || 'Upload failed.');
    }
    pushToast('Photo uploaded');
    await openDetails(selectedItem);
  };

  const visibleRows = useMemo(() => {
    const filtered = items.filter((it) => {
      const matchesSearch = !search.trim() || it.name.toLowerCase().includes(search.toLowerCase());
      const st = getFoodStatusFromDays(getDaysLeft(it.expiry_date), it.status);
      return matchesSearch && (statusFilter === 'ALL' || st === statusFilter);
    });
    return [...filtered].sort((a, b) => {
      const cmp = sortKey === 'daysLeft' ? getDaysLeft(a.expiry_date) - getDaysLeft(b.expiry_date) : a.name.localeCompare(b.name);
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [items, search, statusFilter, sortKey, sortDir]);

  const counts = useMemo(() => {
    let soon = 0;
    let spoiled = 0;
    for (const it of items) {
      const st = getFoodStatusFromDays(getDaysLeft(it.expiry_date), it.status);
      if (st === 'soon') soon += 1;
      if (st === 'spoiled') spoiled += 1;
    }
    return { total: items.length, soon, spoiled };
  }, [items]);

  const columns: DataTableColumn<InventoryItemType>[] = [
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
    { key: 'loc', header: 'Location', render: (r) => <span className="text-ink-soft">{r.storage_location || 'Unassigned'}</span> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={getFoodStatusFromDays(getDaysLeft(r.expiry_date), r.status)} /> },
    { key: 'daysLeft', header: 'Shelf life', sortable: true, render: (r) => <ShelfLifeBar daysLeft={getDaysLeft(r.expiry_date)} status={getFoodStatusFromDays(getDaysLeft(r.expiry_date), r.status)} /> },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <Button variant="quiet" size="sm" onClick={() => void openDetails(r)}>Inspect</Button>
          {canWrite && (
            <Button variant="quiet" size="sm" aria-label={`Delete ${r.name}`} onClick={() => void handleDeleteItem(r)}>
              <Trash2 size={16} aria-hidden="true" />
            </Button>
          )}
        </div>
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
      onOpenNotifications={() => setIsNotificationsOpen(true)}
    >
      <div className="space-y-8">
        <PageHeader
          title="Store inventory"
          description="Prioritize items closest to expiry and upload photos for freshness checks."
          action={
            canWrite && (
              <>
                <Button variant="secondary" onClick={() => setIsBatchModalOpen(true)}>
                  <PackagePlus size={16} aria-hidden="true" />
                  <span>Create batch</span>
                </Button>
                <Button variant="primary" onClick={() => setIsItemModalOpen(true)}>
                  <Plus size={16} aria-hidden="true" />
                  <span>Add item</span>
                </Button>
              </>
            )
          }
        />

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[15px] text-ink tabular-nums">
          <span><strong>{counts.total}</strong> items</span>
          <span><strong>{counts.soon}</strong> use soon</span>
          <span><strong>{counts.spoiled}</strong> past date</span>
          <span><strong>{batches.length}</strong> batches</span>
        </div>

        {error && (
          <div role="alert" className="rounded-[6px] border border-spoiled bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-spoiled">{error}</p>
            <Button variant="secondary" size="sm" onClick={fetchInventoryAndBatches}>Try again</Button>
          </div>
        )}

        <NeedsAttentionSection
          items={items}
          loading={loading}
          emptyText="Nothing expires in the next 2 days."
          onSelect={(id) => {
            const match = items.find((it) => it.id === id);
            if (match) void openDetails(match);
          }}
        />

        <section className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold text-ink">All store items</h2>
            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
              <Input aria-label="Search items" placeholder="Search items" value={search} onChange={(e) => setSearch(e.target.value)} className="sm:w-56" />
              <Select aria-label="Filter items by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="sm:w-44">
                <option value="ALL">All statuses</option>
                <option value="fresh">Fresh</option>
                <option value="soon">Use soon</option>
                <option value="spoiled">Past date</option>
              </Select>
            </div>
          </div>

          {loading ? (
            <Skeleton rows={4} />
          ) : visibleRows.length === 0 ? (
            <EmptyState title="No items yet" description="Add your first item to start tracking dates." />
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
              onRowClick={(r) => void openDetails(r)}
            />
          )}
        </section>
      </div>

      <ItemFormModal isOpen={isItemModalOpen} isEditing={Boolean(editingItem)} itemForm={itemForm} setItemForm={setItemForm} batches={batches} onClose={() => setIsItemModalOpen(false)} onSubmit={handleItemSubmit} />
      <BatchFormModal isOpen={isBatchModalOpen} batchForm={batchForm} setBatchForm={setBatchForm} onClose={() => setIsBatchModalOpen(false)} onSubmit={handleBatchSubmit} />
      <RetailItemDetailsModal
        isOpen={isDetailsModalOpen}
        item={selectedItem}
        latestAnalysis={itemAnalyses[0]}
        onClose={() => setIsDetailsModalOpen(false)}
        modalLoading={modalLoading}
        modalError={modalError}
        scoringReport={scoringReport}
        recommendationsReport={recommendationsReport}
        activeRecTab={activeRecTab}
        setActiveRecTab={setActiveRecTab}
        storageReport={storageReport}
        storageHistory={storageHistory}
        simTemp={simTemp}
        setSimTemp={setSimTemp}
        simHumidity={simHumidity}
        setSimHumidity={setSimHumidity}
        simPrediction={simPrediction}
        onRunSimulation={() => selectedItem && setSimPrediction(runShelfLifePredictionKinetics(selectedItem.category, selectedItem.packaging_type || 'None', simTemp, simHumidity, 0))}
        canWrite={canWrite}
        storageForm={storageForm}
        setStorageForm={setStorageForm}
        onStorageSubmit={async (e) => {
          e.preventDefault();
          if (!selectedItem) return;
          const res = await fetch('/api/v1/storage/reading', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
            body: JSON.stringify({ item_id: selectedItem.id, ...storageForm }),
          });
          if (!res.ok) return pushToast('Could not save reading.', 'error');
          pushToast('Reading saved');
          await openDetails(selectedItem);
        }}
        onFileChange={handleFileChange}
        filePreview={filePreview}
        selectedFile={selectedFile}
        onClearFile={() => { setSelectedFile(null); setFilePreview(null); }}
        isUploading={isUploading}
        onUploadAndAnalyze={handleUploadAndAnalyze}
        itemAnalyses={itemAnalyses}
      />
      <RetailNotificationsDrawer isOpen={isNotificationsOpen} notifications={notif.notifications} loading={notif.loading} error={notif.error} onRetry={notif.loadNotifications} onClose={() => setIsNotificationsOpen(false)} onMarkAsRead={notif.markAsRead} onMarkAllRead={notif.markAllRead} />
      <ToastList toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </AppShell>
  );
}
