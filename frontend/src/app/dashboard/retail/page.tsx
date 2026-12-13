'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AuthGuard from '@/components/AuthGuard';
import { RetailItemDetailsModal } from '@/components/retail/RetailItemDetailsModal';
import { BatchFormModal, ItemFormModal } from '@/components/retail/RetailItemModals';
import { RetailNotificationsDrawer } from '@/components/retail/RetailNotificationsDrawer';
import {
  BatchFormState,
  BatchType,
  CATEGORIES,
  getBlendedFreshnessInfo,
  getDynamicRemainingShelfLife,
  getEnvironmentalDefaultsByLocation,
  hasFefoOverride,
  ImageAnalysisType,
  InventoryItemType,
  ItemFormState,
  NotificationItemType,
  NotificationPrefType,
  RecommendationsReportType,
  runShelfLifePredictionKinetics,
  ScoringReportType,
  SimPredictionType,
  StorageFormState,
  StorageHistoryPointType,
  StorageReportType,
  TrendPointType,
} from '@/components/retail/types';
import { AuthUser } from '@/lib/auth';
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

function RetailDashboard({
  user,
  authToken,
  logout,
}: {
  user: AuthUser;
  authToken: string;
  logout: () => void;
}) {
  const currentRole = user.role;

  const [items, setItems] = useState<InventoryItemType[]>([]);
  const [batches, setBatches] = useState<BatchType[]>([]);
  const [latestAnalysesByItem, setLatestAnalysesByItem] = useState<Record<string, ImageAnalysisType>>({});
  const [inventoryLoading, setInventoryLoading] = useState(true);
  const [inventoryError, setInventoryError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [notifError, setNotifError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedStatus, setSelectedStatus] = useState('All');

  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [isAnalysisModalOpen, setIsAnalysisModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItemType | null>(null);
  const [activeItemForAnalysis, setActiveItemForAnalysis] = useState<InventoryItemType | null>(null);

  const [itemAnalyses, setItemAnalyses] = useState<ImageAnalysisType[]>([]);
  const [freshnessTrend, setFreshnessTrend] = useState<TrendPointType[]>([]);
  const [spoilageProbability, setSpoilageProbability] = useState(0.0);
  const [blendedScore, setBlendedScore] = useState(100.0);
  const [simTemp, setSimTemp] = useState<number>(20.0);
  const [simHumidity, setSimHumidity] = useState<number>(50.0);
  const [simPrediction, setSimPrediction] = useState<SimPredictionType | null>(null);
  const [storageReport, setStorageReport] = useState<StorageReportType | null>(null);
  const [storageHistory, setStorageHistory] = useState<StorageHistoryPointType[]>([]);
  const [scoringReport, setScoringReport] = useState<ScoringReportType | null>(null);
  const [recommendationsReport, setRecommendationsReport] = useState<RecommendationsReportType | null>(null);
  const [activeRecTab, setActiveRecTab] = useState<'storage' | 'consumption' | 'rotation' | 'waste' | 'quality'>('storage');

  const [storageForm, setStorageForm] = useState<StorageFormState>({
    temperature: 4.0,
    humidity: 85.0,
    air_circulation: 'Medium',
    light_exposure: 'Low',
  });

  const [isUploading, setIsUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);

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
  const [batchForm, setBatchForm] = useState<BatchFormState>({
    batch_number: '',
    supplier_name: '',
  });

  const [notifications, setNotifications] = useState<NotificationItemType[]>([]);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [renderNow, setRenderNow] = useState<number>(() => Date.now());
  const [notifPref, setNotifPref] = useState<NotificationPrefType>({
    email_enabled: true,
    push_enabled: true,
    min_freshness_threshold: 50.0,
    storage_alerts_enabled: true,
  });

  const canWrite =
    currentRole === 'RETAIL_MANAGER' || currentRole === 'WAREHOUSE_OPERATOR' || currentRole === 'ADMIN';

  const loadInventory = useCallback(async () => {
    setInventoryLoading(true);
    setInventoryError(null);
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const [batchesRes, itemsRes] = await Promise.all([
        fetch('/api/v1/inventory/batches', { headers }),
        fetch('/api/v1/inventory/items', { headers }),
      ]);
      if (!batchesRes.ok || !itemsRes.ok) {
        const errBody = await (!itemsRes.ok ? itemsRes : batchesRes).json().catch(() => ({}));
        throw new Error(errBody.detail || 'Could not load retail inventory.');
      }
      const [batchesData, itemsData] = await Promise.all([batchesRes.json(), itemsRes.json()]);
      setBatches(batchesData);
      setItems(itemsData);
      setRenderNow(Date.now());
    } catch (err) {
      setInventoryError(
        err instanceof Error ? `${err.message} Click Retry to reload.` : 'Could not load retail inventory. Click Retry to try again.'
      );
    } finally {
      setInventoryLoading(false);
    }
  }, [authToken]);

  const loadNotifications = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch('/api/v1/notification/', { headers });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Could not load alerts (${res.status}).`);
      }
      const data: NotificationItemType[] = await res.json();
      setNotifications(data);
      setUnreadNotifCount(data.filter((n) => !n.is_read).length);
      setNotifError(null);
    } catch (err) {
      setNotifError(err instanceof Error ? err.message : 'Could not load alerts.');
    }
  }, [authToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        void loadInventory();
        void loadNotifications();
      }
    });
    const interval = setInterval(() => {
      void loadNotifications();
    }, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [loadInventory, loadNotifications]);

  const markNotifRead = async (id: string) => {
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      await fetch(`/api/v1/notification/${id}/read`, { method: 'PATCH', headers });
    } catch {}
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    setUnreadNotifCount((c) => Math.max(0, c - 1));
  };

  const markAllNotifRead = async () => {
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      await fetch('/api/v1/notification/read-all', { method: 'POST', headers });
    } catch {}
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadNotifCount(0);
  };

  const runSimulation = (temp: number, hum: number, targetItem: InventoryItemType) => {
    const elapsed = (renderNow - new Date(targetItem.entry_date).getTime()) / (1000 * 60 * 60 * 24);
    const latest = latestAnalysesByItem[targetItem.id];
    const visualScore = latest ? latest.freshness_score : 100.0;
    setSimPrediction(
      runShelfLifePredictionKinetics(
        targetItem.category,
        targetItem.packaging_type || 'None',
        temp,
        hum,
        Math.max(0.0, elapsed),
        visualScore
      )
    );
  };

  const loadFreshnessTelemetry = async (targetItem: InventoryItemType) => {
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const response = await fetch(`/api/v1/freshness/item/${targetItem.id}`, { headers });
      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.detail || `Could not load freshness score (${response.status}).`);
      }
      const data = await response.json();
      setBlendedScore(data.current.freshness_score);
      setSpoilageProbability(data.current.spoilage_probability);
      setFreshnessTrend(data.trend || []);

      const imgRes = await fetch(`/api/v1/image-analysis/item/${targetItem.id}`, { headers });
      if (imgRes.ok) {
        const imgData: ImageAnalysisType[] = await imgRes.json();
        setItemAnalyses(imgData);
        if (imgData.length > 0) {
          setLatestAnalysesByItem((prev) => ({ ...prev, [targetItem.id]: imgData[0] }));
        }
      }
    } catch (err) {
      setFreshnessTrend([]);
      setItemAnalyses([]);
      setModalError(err instanceof Error ? `${err.message} Close and reopen to retry.` : 'Could not load freshness data.');
    }
  };

  const loadStorageTelemetry = async (targetItem: InventoryItemType) => {
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch(`/api/v1/storage/item/${targetItem.id}`, { headers });
      if (res.status === 404) {
        setStorageReport(null);
      } else if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Could not load storage readings (${res.status}).`);
      } else {
        setStorageReport(await res.json());
      }

      const histRes = await fetch(`/api/v1/storage/item/${targetItem.id}/history`, { headers });
      setStorageHistory(histRes.ok ? await histRes.json() : []);
    } catch (err) {
      setStorageReport(null);
      setStorageHistory([]);
      setModalError(err instanceof Error ? err.message : 'Could not load storage readings.');
    }
  };

  const loadScoringBreakdown = async (targetItem: InventoryItemType) => {
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch(`/api/v1/scoring/item/${targetItem.id}`, { headers });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Could not load score breakdown (${res.status}).`);
      }
      setScoringReport(await res.json());
    } catch (err) {
      setScoringReport(null);
      setModalError(err instanceof Error ? err.message : 'Could not load score breakdown.');
    }
  };

  const loadRecommendations = async (targetItem: InventoryItemType) => {
    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch(`/api/v1/recommendation/item/${targetItem.id}`, { headers });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Could not load recommendations (${res.status}).`);
      }
      setRecommendationsReport(await res.json());
    } catch (err) {
      setRecommendationsReport(null);
      setModalError(err instanceof Error ? err.message : 'Could not load recommendations.');
    }
  };

  const openAnalysisModal = async (targetItem: InventoryItemType) => {
    setActiveItemForAnalysis(targetItem);
    setIsAnalysisModalOpen(true);
    setSelectedFile(null);
    setFilePreview(null);
    setActiveRecTab('storage');
    setModalError(null);
    setModalLoading(true);
    setStorageReport(null);
    setStorageHistory([]);
    setScoringReport(null);
    setRecommendationsReport(null);
    setItemAnalyses([]);
    setFreshnessTrend([]);

    const [defTemp, defHum] = getEnvironmentalDefaultsByLocation(targetItem.storage_location);
    setSimTemp(defTemp);
    setSimHumidity(defHum);
    setStorageForm({ temperature: defTemp, humidity: defHum, air_circulation: 'Medium', light_exposure: 'Low' });
    runSimulation(defTemp, defHum, targetItem);

    try {
      await Promise.all([
        loadFreshnessTelemetry(targetItem),
        loadStorageTelemetry(targetItem),
        loadScoringBreakdown(targetItem),
        loadRecommendations(targetItem),
      ]);
    } finally {
      setModalLoading(false);
    }
  };

  const handleStorageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeItemForAnalysis) return;
    setModalError(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch('/api/v1/storage/reading', {
        method: 'POST',
        headers,
        body: JSON.stringify({ item_id: activeItemForAnalysis.id, ...storageForm }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Could not save reading (${res.status}).`);
      }
      setStorageReport(await res.json());
      await Promise.all([
        loadStorageTelemetry(activeItemForAnalysis),
        loadScoringBreakdown(activeItemForAnalysis),
        loadRecommendations(activeItemForAnalysis),
      ]);
    } catch (err) {
      setModalError(err instanceof Error ? `${err.message} Check values and try again.` : 'Could not save reading.');
    }
  };

  const openEditModal = (item: InventoryItemType) => {
    if (!canWrite) {
      setActionError('You do not have permission to edit items.');
      return;
    }
    setEditingItem(item);
    setItemForm({
      name: item.name,
      category: item.category,
      batch_id: item.batch_id || '',
      quantity: item.quantity,
      unit: item.unit,
      packaging_type: item.packaging_type || 'None',
      expiry_date: item.expiry_date.split('T')[0],
      storage_location: item.storage_location || '',
    });
    setIsItemModalOpen(true);
  };

  const openAddModal = () => {
    if (!canWrite) {
      setActionError('You do not have permission to add items.');
      return;
    }
    setEditingItem(null);
    setItemForm({
      name: '',
      category: 'Fruits',
      batch_id: batches[0]?.id || '',
      quantity: 1,
      unit: 'kg',
      packaging_type: 'None',
      expiry_date: new Date(renderNow + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      storage_location: '',
    });
    setIsItemModalOpen(true);
  };

  const handleItemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setActionError(null);
    const payload = {
      name: itemForm.name,
      category: itemForm.category,
      batch_id: itemForm.batch_id || null,
      quantity: itemForm.quantity,
      unit: itemForm.unit,
      packaging_type: itemForm.packaging_type || null,
      expiry_date: `${itemForm.expiry_date}T12:00:00Z`,
      storage_location: itemForm.storage_location || null,
    };

    try {
      const url = editingItem ? `/api/v1/inventory/items/${editingItem.id}` : '/api/v1/inventory/items';
      const res = await fetch(url, {
        method: editingItem ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Could not save item (${res.status}).`);
      }
      setIsItemModalOpen(false);
      await loadInventory();
    } catch (err) {
      setActionError(err instanceof Error ? `${err.message} Check fields and try again.` : 'Could not save item.');
    }
  };

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setActionError(null);
    try {
      const res = await fetch('/api/v1/inventory/batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({
          batch_number: batchForm.batch_number,
          supplier_name: batchForm.supplier_name || null,
        }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Could not create batch (${res.status}).`);
      }
      setIsBatchModalOpen(false);
      setBatchForm({ batch_number: '', supplier_name: '' });
      await loadInventory();
    } catch (err) {
      setActionError(err instanceof Error ? `${err.message} Check the batch number and try again.` : 'Could not create batch.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!canWrite || !confirm('Remove this inventory item?')) return;
    setActionError(null);
    try {
      const res = await fetch(`/api/v1/inventory/items/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Could not delete item (${res.status}).`);
      }
      await loadInventory();
    } catch (err) {
      setActionError(err instanceof Error ? `${err.message} Please try again.` : 'Could not delete item.');
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(e.type === 'dragenter' || e.type === 'dragover');
  };

  const handleFileSelected = (file: File) => {
    const sizeError = validateImageUploadSize(file);
    if (sizeError) {
      setModalError(sizeError);
      setSelectedFile(null);
      setFilePreview(null);
      return;
    }
    setModalError(null);
    setSelectedFile(file);
    setFilePreview(URL.createObjectURL(file));
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFileSelected(e.target.files[0]);
      if (validateImageUploadSize(e.target.files[0])) {
        e.target.value = '';
      }
    }
  };

  const handleUploadAndAnalyze = async () => {
    if (!selectedFile || !activeItemForAnalysis) return;
    const sizeError = validateImageUploadSize(selectedFile);
    if (sizeError) {
      setModalError(sizeError);
      return;
    }
    setIsUploading(true);
    const formData = new FormData();
    formData.append('file', selectedFile);
    formData.append('item_id', activeItemForAnalysis.id);

    try {
      const headers: Record<string, string> = {};
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      const res = await fetch('/api/v1/image-analysis/upload', { method: 'POST', headers, body: formData });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || `Photo upload failed (${res.status}).`);
      }
      const newReport: ImageAnalysisType = await res.json();
      setLatestAnalysesByItem((prev) => ({ ...prev, [activeItemForAnalysis.id]: newReport }));
      setModalError(null);
      await Promise.all([
        loadFreshnessTelemetry(activeItemForAnalysis),
        loadScoringBreakdown(activeItemForAnalysis),
        loadRecommendations(activeItemForAnalysis),
      ]);
    } catch (err) {
      setModalError(err instanceof Error ? `${err.message} Try a smaller or different image.` : 'Photo upload failed.');
    } finally {
      setIsUploading(false);
      setSelectedFile(null);
      setFilePreview(null);
    }
  };

  const filteredItems = items.filter((item) => {
    const matchesSearch =
      item.name.toLowerCase().includes(search.toLowerCase()) ||
      (item.batch?.batch_number.toLowerCase().includes(search.toLowerCase()) ?? false);
    const matchesCategory = selectedCategory === 'All' || item.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const getBatchAggregatedHealth = (batchId: string) => {
    const batchItems = items.filter((i) => i.batch_id === batchId);
    if (batchItems.length === 0) return { score: 100.0, classification: 'Fresh' };
    const total = batchItems.reduce(
      (acc, curr) => acc + getBlendedFreshnessInfo(curr, latestAnalysesByItem[curr.id], renderNow).score,
      0
    );
    const avg = total / batchItems.length;
    const classification =
      avg >= 85.0 ? 'Fresh' : avg >= 70.0 ? 'Good' : avg >= 50.0 ? 'Acceptable' : avg >= 30.0 ? 'Near Spoilage' : 'Spoiled';
    return { score: parseFloat(avg.toFixed(1)), classification };
  };

  const getCategoryAvgScore = (category: string) => {
    const catItems = items.filter((i) => i.category === category);
    if (catItems.length === 0) return 0;
    const total = catItems.reduce(
      (acc, curr) => acc + getBlendedFreshnessInfo(curr, latestAnalysesByItem[curr.id], renderNow).score,
      0
    );
    return parseFloat((total / catItems.length).toFixed(1));
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6 selection:bg-emerald-500 selection:text-slate-950">
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 pb-6 border-b border-slate-900 gap-4">
        <div>
          <span className="text-emerald-400 text-xs font-semibold uppercase tracking-wider">
            Signed in as {user.email} ({user.role})
          </span>
          <h1 className="text-3xl font-black tracking-tight text-white mt-1">Retail inventory</h1>
          <p className="text-slate-400 mt-1 text-sm">
            Manage store batches, stock freshness scores, and storage readings.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => setIsNotifOpen(true)}
            className="relative px-3.5 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-sm transition font-bold"
          >
            Alerts
            {unreadNotifCount > 0 && (
              <span className="ml-2 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black">
                {unreadNotifCount}
              </span>
            )}
          </button>
          <Link
            href="/dashboard/reports"
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-sm transition font-medium text-emerald-400"
          >
            Reports
          </Link>
          <Link
            href="/"
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-sm transition font-medium"
          >
            Home
          </Link>
          <button
            type="button"
            onClick={logout}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-sm transition font-semibold"
          >
            Sign out
          </button>
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => setIsBatchModalOpen(true)}
                className="px-4 py-2 bg-slate-800 hover:bg-slate-750 border border-slate-700 rounded-xl text-sm transition font-semibold"
              >
                Add batch
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 rounded-xl text-sm text-slate-950 font-bold transition"
              >
                Add item
              </button>
            </>
          )}
        </div>
      </header>

      {(inventoryError || actionError) && (
        <div className="mb-6 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200 flex items-center justify-between gap-4">
          <span>{inventoryError || actionError}</span>
          <button
            type="button"
            onClick={loadInventory}
            className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-xs font-bold text-rose-100 transition shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      <section className="mb-8">
        <h3 className="text-white font-bold text-sm mb-4 uppercase tracking-wider">Supply batches</h3>
        {inventoryLoading ? (
          <div className="p-8 bg-slate-900 border border-slate-855 rounded-2xl text-center text-slate-400 text-sm">
            Loading batches...
          </div>
        ) : batches.length === 0 ? (
          <div className="p-8 bg-slate-900 border border-slate-855 rounded-2xl text-center text-slate-500 text-sm">
            No supply batches registered yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {batches.map((b) => {
              const stats = getBatchAggregatedHealth(b.id);
              return (
                <div key={b.id} className="bg-slate-900 border border-slate-855 rounded-2xl p-5 space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="font-mono text-xs text-indigo-400 font-bold">{b.batch_number}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-black border border-slate-700 text-slate-200">
                      {stats.classification}
                    </span>
                  </div>
                  <div className="flex justify-between items-baseline pt-1">
                    <div>
                      <span className="text-xs text-slate-400">Average freshness</span>
                      <p className="text-2xl font-black text-white font-mono mt-0.5">{stats.score}%</p>
                    </div>
                    <div className="text-right">
                      <span className="text-xs text-slate-400">Items</span>
                      <p className="text-lg font-bold text-slate-200 mt-0.5">
                        {items.filter((i) => i.batch_id === b.id).length}
                      </p>
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    Supplier: {b.supplier_name || 'Unassigned'} | Received: {new Date(b.received_date).toLocaleDateString()}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <div className="bg-slate-900 border border-slate-900 rounded-2xl p-5">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Total items</span>
          <p className="text-3xl font-extrabold text-white mt-1">{items.length}</p>
        </div>
        <div className="bg-slate-900 border border-slate-900 rounded-2xl p-5">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Fresh or good</span>
          <p className="text-3xl font-extrabold text-emerald-400 mt-1">
            {items.filter((i) => getBlendedFreshnessInfo(i, latestAnalysesByItem[i.id], renderNow).score >= 70).length}
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-900 rounded-2xl p-5">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Needs attention</span>
          <p className="text-3xl font-extrabold text-amber-500 mt-1">
            {
              items.filter((i) => {
                const score = getBlendedFreshnessInfo(i, latestAnalysesByItem[i.id], renderNow).score;
                return score >= 30 && score < 70;
              }).length
            }
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-900 rounded-2xl p-5">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Spoiled</span>
          <p className="text-3xl font-extrabold text-rose-500 mt-1">
            {items.filter((i) => getBlendedFreshnessInfo(i, latestAnalysesByItem[i.id], renderNow).score < 30).length}
          </p>
        </div>
      </div>

      <section className="mb-8 bg-slate-900 border border-slate-900 rounded-3xl p-6">
        <h3 className="text-white font-bold text-sm mb-4 uppercase tracking-wider">Category averages</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
          {CATEGORIES.map((category) => {
            const avg = getCategoryAvgScore(category);
            const count = items.filter((i) => i.category === category).length;
            if (count === 0) return null;
            return (
              <div key={category} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300 font-semibold">
                    {category} <span className="text-slate-500 font-normal">({count} items)</span>
                  </span>
                  <span className="font-bold font-mono text-emerald-400">{avg}% avg</span>
                </div>
                <div className="w-full h-2 bg-slate-950 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-400 transition-all duration-300" style={{ width: `${avg}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <div className="bg-slate-900/50 border border-slate-900 rounded-2xl p-6 mb-8">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="text-xs font-bold uppercase text-slate-400 block mb-2">Search items</label>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by product or batch number"
              className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-slate-400 block mb-2">Category</label>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
            >
              <option value="All">All categories</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-slate-400 block mb-2">Freshness status</label>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
            >
              <option value="All">All statuses</option>
              <option value="Fresh">Fresh (85%+)</option>
              <option value="Good">Good (70% - 85%)</option>
              <option value="Acceptable">Acceptable (50% - 70%)</option>
              <option value="Near Spoilage">Near spoilage (30% - 50%)</option>
              <option value="Spoiled">Spoiled (under 30%)</option>
            </select>
          </div>
        </div>
      </div>

      <div className="bg-slate-900/30 border border-slate-900 rounded-2xl overflow-hidden shadow-xl">
        <div className="px-6 py-4 border-b border-slate-900 flex justify-between items-center">
          <h2 className="text-lg font-bold text-white">Inventory items</h2>
          <span className="text-xs text-slate-400">Showing {filteredItems.length} entries</span>
        </div>

        {inventoryLoading ? (
          <div className="p-12 text-center text-slate-400">Loading inventory items...</div>
        ) : inventoryError ? (
          <div className="p-12 text-center text-rose-400">Could not load inventory items. Click Retry above.</div>
        ) : filteredItems.length === 0 ? (
          <div className="p-12 text-center text-slate-500">No inventory items match the current filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-950 text-slate-400 text-xs font-semibold uppercase bg-slate-900/30">
                  <th className="py-3.5 pl-6">Product</th>
                  <th className="py-3.5">Category</th>
                  <th className="py-3.5">Batch</th>
                  <th className="py-3.5">Quantity</th>
                  <th className="py-3.5">Packaging</th>
                  <th className="py-3.5">Expiry</th>
                  <th className="py-3.5 text-center">Freshness</th>
                  <th className="py-3.5 text-right pr-6">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900 text-sm">
                {filteredItems.map((item) => {
                  const latest = latestAnalysesByItem[item.id];
                  const info = getBlendedFreshnessInfo(item, latest, renderNow);
                  const pred = getDynamicRemainingShelfLife(item, latest, renderNow);
                  const showFefoAlert = hasFefoOverride(item, latest, renderNow);

                  if (selectedStatus !== 'All' && info.classification !== selectedStatus) {
                    return null;
                  }

                  return (
                    <tr key={item.id} className="hover:bg-slate-900/40 transition duration-150">
                      <td className="py-4 pl-6">
                        <div className="font-bold text-white flex items-center gap-2">
                          {item.name}
                          {pred.risk === 'HIGH' && (
                            <span className="px-2 py-0.5 rounded bg-rose-500/10 text-rose-400 border border-rose-500/20 text-[9px] font-black uppercase">
                              High risk
                            </span>
                          )}
                          {showFefoAlert && (
                            <span className="px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/25 text-[9px] font-black uppercase">
                              Dispatch first
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                          Est. shelf life: {pred.remainingDays} days ({pred.risk} risk)
                        </div>
                      </td>
                      <td className="py-4 text-slate-300">{item.category}</td>
                      <td className="py-4 font-mono text-xs text-indigo-400">
                        {item.batch ? item.batch.batch_number : 'Unassigned'}
                      </td>
                      <td className="py-4 text-slate-300 font-semibold">
                        {item.quantity} {item.unit}
                      </td>
                      <td className="py-4 text-slate-400 text-xs">{item.packaging_type}</td>
                      <td className="py-4 text-slate-300 font-mono text-xs">
                        {new Date(item.expiry_date).toLocaleDateString()}
                      </td>
                      <td className="py-4 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <span className={`inline-block px-2.5 py-0.5 rounded-full text-xs font-bold border ${info.colorClass}`}>
                            {info.classification}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">{info.score}%</span>
                        </div>
                      </td>
                      <td className="py-4 text-right pr-6">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => openAnalysisModal(item)}
                            className="px-2.5 py-1 bg-indigo-950/40 hover:bg-indigo-900/50 text-xs text-indigo-400 font-bold rounded-lg border border-indigo-900/20 transition"
                          >
                            View details
                          </button>
                          {canWrite && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-xs font-bold rounded-lg border border-slate-700 transition"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(item.id)}
                                className="px-2.5 py-1 bg-rose-950/20 hover:bg-rose-900/40 text-xs text-rose-400 font-bold rounded-lg border border-rose-900/20 transition"
                              >
                                Delete
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <RetailItemDetailsModal
        isOpen={isAnalysisModalOpen}
        item={activeItemForAnalysis}
        latestAnalysis={activeItemForAnalysis ? latestAnalysesByItem[activeItemForAnalysis.id] : undefined}
        renderNow={renderNow}
        onClose={() => setIsAnalysisModalOpen(false)}
        modalLoading={modalLoading}
        modalError={modalError}
        blendedScore={blendedScore}
        spoilageProbability={spoilageProbability}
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
        onRunSimulation={runSimulation}
        freshnessTrend={freshnessTrend}
        canWrite={canWrite}
        storageForm={storageForm}
        setStorageForm={setStorageForm}
        onStorageSubmit={handleStorageSubmit}
        dragActive={dragActive}
        onDrag={handleDrag}
        onDrop={handleDrop}
        onFileChange={handleFileChange}
        filePreview={filePreview}
        selectedFile={selectedFile}
        onClearFile={() => {
          setSelectedFile(null);
          setFilePreview(null);
        }}
        isUploading={isUploading}
        onUploadAndAnalyze={handleUploadAndAnalyze}
        itemAnalyses={itemAnalyses}
      />

      <ItemFormModal
        isOpen={isItemModalOpen}
        isEditing={Boolean(editingItem)}
        itemForm={itemForm}
        setItemForm={setItemForm}
        batches={batches}
        onClose={() => setIsItemModalOpen(false)}
        onSubmit={handleItemSubmit}
      />

      <BatchFormModal
        isOpen={isBatchModalOpen}
        batchForm={batchForm}
        setBatchForm={setBatchForm}
        onClose={() => setIsBatchModalOpen(false)}
        onSubmit={handleBatchSubmit}
      />

      <RetailNotificationsDrawer
        isOpen={isNotifOpen}
        onClose={() => setIsNotifOpen(false)}
        notifications={notifications}
        unreadNotifCount={unreadNotifCount}
        notifError={notifError}
        notifPref={notifPref}
        setNotifPref={setNotifPref}
        markNotifRead={markNotifRead}
        markAllNotifRead={markAllNotifRead}
        loadNotifications={loadNotifications}
      />
    </div>
  );
}
