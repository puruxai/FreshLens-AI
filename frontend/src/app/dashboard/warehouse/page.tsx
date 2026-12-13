'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import AuthGuard from '@/components/AuthGuard';
import { AuthUser } from '@/lib/auth';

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

interface BatchType {
  id: string;
  batch_number: string;
  supplier_name: string | null;
  received_date: string;
}

interface InventoryItemType {
  id: string;
  name: string;
  category: string;
  batch_id: string | null;
  batch?: BatchType | null;
  quantity: number;
  unit: string;
  packaging_type?: string | null;
  entry_date: string;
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
  light_exposure: string;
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
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedZone, setSelectedZone] = useState<string>('ALL');

  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [isReadingModalOpen, setIsReadingModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItemType | null>(null);

  const [itemForm, setItemForm] = useState({
    name: '',
    category: 'Fruits',
    batch_id: '',
    quantity: 1,
    unit: 'kg',
    packaging_type: 'None',
    expiry_date: '',
    storage_location: 'Cold Storage Room 1',
  });

  const [readingForm, setReadingForm] = useState({
    item_id: '',
    temperature: 4.0,
    humidity: 85.0,
    air_circulation: 'Medium',
    light_exposure: 'Low',
  });

  const canWrite =
    user.role === 'WAREHOUSE_OPERATOR' ||
    user.role === 'RETAIL_MANAGER' ||
    user.role === 'ADMIN';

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
        throw new Error('Failed to load warehouse inventory and storage readings.');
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
        err instanceof Error ? err.message : 'Unable to load warehouse data.'
      );
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        void loadWarehouseData();
      }
    });
    return () => {
      active = false;
    };
  }, [loadWarehouseData]);

  const handleItemSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setError(null);
    setActionMessage(null);

    const payload = {
      name: itemForm.name,
      category: itemForm.category,
      batch_id: itemForm.batch_id || null,
      quantity: itemForm.quantity,
      unit: itemForm.unit,
      packaging_type: itemForm.packaging_type || 'None',
      expiry_date: new Date(`${itemForm.expiry_date}T12:00:00Z`).toISOString(),
      storage_location: itemForm.storage_location || null,
    };

    try {
      const url = editingItem
        ? `/api/v1/inventory/items/${editingItem.id}`
        : '/api/v1/inventory/items';
      const method = editingItem ? 'PUT' : 'POST';

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Could not save inventory item.');
      }

      setIsItemModalOpen(false);
      setActionMessage(editingItem ? 'Item updated.' : 'Item added.');
      await loadWarehouseData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save inventory item.'
      );
    }
  };

  const handleReadingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !readingForm.item_id) return;
    setError(null);
    setActionMessage(null);

    try {
      const res = await fetch('/api/v1/storage/reading', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(readingForm),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Could not record storage reading.');
      }

      const compliance = await res.json();
      setIsReadingModalOpen(false);
      setActionMessage(
        `Reading saved for ${compliance.warehouse_zone} (${compliance.compliance_status}).`
      );
      await loadWarehouseData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save storage reading.'
      );
    }
  };

  const handleDelete = async (id: string) => {
    if (!canWrite) return;
    if (!confirm('Are you sure you want to delete this item?')) return;
    setError(null);
    setActionMessage(null);

    try {
      const res = await fetch(`/api/v1/inventory/items/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Could not delete item.');
      }
      setActionMessage('Item deleted.');
      await loadWarehouseData();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to delete inventory item.'
      );
    }
  };

  const openAddModal = () => {
    setEditingItem(null);
    setItemForm({
      name: '',
      category: 'Fruits',
      batch_id: batches[0]?.id || '',
      quantity: 1,
      unit: 'kg',
      packaging_type: 'None',
      expiry_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0],
      storage_location: 'Cold Storage Room 1',
    });
    setIsItemModalOpen(true);
  };

  const openEditModal = (item: InventoryItemType) => {
    setEditingItem(item);
    setItemForm({
      name: item.name,
      category: item.category,
      batch_id: item.batch_id || '',
      quantity: item.quantity,
      unit: item.unit,
      packaging_type: item.packaging_type || 'None',
      expiry_date: item.expiry_date.split('T')[0],
      storage_location: item.storage_location || 'Cold Storage Room 1',
    });
    setIsItemModalOpen(true);
  };

  const openReadingModal = () => {
    setReadingForm({
      item_id: items[0]?.id || '',
      temperature: 4.0,
      humidity: 85.0,
      air_circulation: 'Medium',
      light_exposure: 'Low',
    });
    setIsReadingModalOpen(true);
  };

  const zones = Array.from(new Set(readings.map((r) => r.warehouse_zone)));

  const visibleReadings =
    selectedZone === 'ALL'
      ? readings
      : readings.filter((r) => r.warehouse_zone === selectedZone);

  const filteredItems = items.filter((item) => {
    const matchesSearch =
      item.name.toLowerCase().includes(search.toLowerCase()) ||
      (item.batch?.batch_number.toLowerCase().includes(search.toLowerCase()) ??
        false);
    const matchesCategory =
      selectedCategory === 'All' || item.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-6">
      <div className="max-w-7xl mx-auto space-y-8">
        <header className="flex flex-col md:flex-row justify-between items-start md:items-center pb-6 border-b border-slate-900 gap-4">
          <div>
            <span className="text-amber-400 text-xs font-semibold uppercase tracking-wider">
              Signed in as {user.email} ({user.role})
            </span>
            <h1 className="text-3xl font-black tracking-tight text-white mt-1">
              Warehouse Storage Monitoring
            </h1>
            <p className="text-slate-400 mt-1 text-sm">
              Track storage zone telemetry readings and warehouse inventory items.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/dashboard/reports"
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-sm transition font-medium text-amber-400"
            >
              Reports
            </Link>
            <Link
              href="/"
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-sm transition font-medium"
            >
              Portal Hub
            </Link>
            {canWrite && (
              <>
                <button
                  onClick={openReadingModal}
                  disabled={items.length === 0}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 rounded-xl text-sm font-semibold transition"
                >
                  Log reading
                </button>
                <button
                  onClick={openAddModal}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 rounded-xl text-sm text-slate-950 font-bold transition"
                >
                  Add item
                </button>
              </>
            )}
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
              onClick={loadWarehouseData}
              className="px-3 py-1 bg-rose-500/20 hover:bg-rose-500/30 rounded-lg text-xs font-semibold"
            >
              Retry
            </button>
          </div>
        )}

        {actionMessage && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-sm text-emerald-300">
            {actionMessage}
          </div>
        )}

        {loading && items.length === 0 && readings.length === 0 ? (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center text-slate-400 text-sm">
            Loading warehouse inventory and storage readings...
          </div>
        ) : (
          <>
            {/* Storage Zone Summary Cards from real telemetry */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                <h2 className="text-lg font-bold text-white">
                  Storage telemetry readings ({visibleReadings.length})
                </h2>
                <select
                  aria-label="Filter by zone"
                  value={selectedZone}
                  onChange={(e) => setSelectedZone(e.target.value)}
                  className="px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-amber-500"
                >
                  <option value="ALL">All zones</option>
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              </div>

              {visibleReadings.length === 0 ? (
                <p className="text-sm text-slate-400 py-6 text-center">
                  No storage telemetry readings recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 uppercase">
                        <th className="py-2.5 pl-3">Zone</th>
                        <th className="py-2.5">Temperature</th>
                        <th className="py-2.5">Humidity</th>
                        <th className="py-2.5">Air circulation</th>
                        <th className="py-2.5">Light exposure</th>
                        <th className="py-2.5">Recorded at</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {visibleReadings.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-800/30">
                          <td className="py-2.5 pl-3 font-semibold text-white">
                            {r.warehouse_zone}
                          </td>
                          <td className="py-2.5 font-mono text-amber-300">
                            {r.temperature}°C
                          </td>
                          <td className="py-2.5 font-mono text-indigo-300">
                            {r.humidity}%
                          </td>
                          <td className="py-2.5 text-slate-300">{r.air_circulation}</td>
                          <td className="py-2.5 text-slate-300">{r.light_exposure}</td>
                          <td className="py-2.5 font-mono text-slate-400">
                            {new Date(r.recorded_at).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Warehouse Inventory Section */}
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
                <h2 className="text-lg font-bold text-white">
                  Warehouse inventory ({filteredItems.length})
                </h2>
                <div className="flex gap-2 w-full sm:w-auto">
                  <input
                    type="text"
                    placeholder="Search items"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="px-4 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500"
                  />
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="px-4 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-amber-500"
                  >
                    <option value="All">All Categories</option>
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {filteredItems.length === 0 ? (
                <p className="text-sm text-slate-400 py-8 text-center">
                  No inventory items match the current filters.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 text-xs uppercase bg-slate-950/20">
                        <th className="py-3 pl-4">Item Name</th>
                        <th className="py-3">Category</th>
                        <th className="py-3">Batch</th>
                        <th className="py-3">Quantity</th>
                        <th className="py-3">Location</th>
                        <th className="py-3">Expiry Date</th>
                        <th className="py-3 text-center">Status</th>
                        {canWrite && <th className="py-3 text-right pr-4">Actions</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 text-sm">
                      {filteredItems.map((item) => (
                        <tr key={item.id} className="hover:bg-slate-800/30 transition">
                          <td className="py-3.5 pl-4 font-semibold text-white">
                            {item.name}
                          </td>
                          <td className="py-3.5 text-slate-300">{item.category}</td>
                          <td className="py-3.5 font-mono text-xs text-amber-400">
                            {item.batch ? item.batch.batch_number : 'Unassigned'}
                          </td>
                          <td className="py-3.5 text-white font-bold">
                            {item.quantity} {item.unit}
                          </td>
                          <td className="py-3.5 text-slate-300">
                            {item.storage_location || '—'}
                          </td>
                          <td className="py-3.5 font-mono text-xs text-slate-400">
                            {new Date(item.expiry_date).toLocaleDateString()}
                          </td>
                          <td className="py-3.5 text-center">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-xs font-bold ${
                                item.status === 'FRESH'
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                  : item.status === 'WARNING'
                                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                              }`}
                            >
                              {item.status}
                            </span>
                          </td>
                          {canWrite && (
                            <td className="py-3.5 text-right pr-4">
                              <div className="flex justify-end gap-2">
                                <button
                                  onClick={() => openEditModal(item)}
                                  className="px-2 py-0.5 bg-slate-800 hover:bg-slate-700 text-xs rounded border border-slate-700 transition"
                                >
                                  Edit
                                </button>
                                <button
                                  onClick={() => handleDelete(item.id)}
                                  className="px-2 py-0.5 bg-rose-950/25 text-rose-400 hover:bg-rose-900/30 text-xs rounded border border-rose-900/20 transition"
                                >
                                  Delete
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Item Modal */}
      {isItemModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-800 flex justify-between items-center">
              <h3 className="text-lg font-bold text-white">
                {editingItem ? 'Edit item' : 'Add warehouse item'}
              </h3>
              <button
                onClick={() => setIsItemModalOpen(false)}
                className="text-slate-400 hover:text-white text-lg"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleItemSubmit} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                  Product Name
                </label>
                <input
                  type="text"
                  required
                  value={itemForm.name}
                  onChange={(e) =>
                    setItemForm((prev) => ({ ...prev, name: e.target.value }))
                  }
                  className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                    Category
                  </label>
                  <select
                    value={itemForm.category}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, category: e.target.value }))
                    }
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-amber-500"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                    Batch
                  </label>
                  <select
                    value={itemForm.batch_id}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, batch_id: e.target.value }))
                    }
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-amber-500"
                  >
                    <option value="">Unassigned</option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.batch_number}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                    Quantity
                  </label>
                  <input
                    type="number"
                    step="any"
                    required
                    min="0.01"
                    value={itemForm.quantity}
                    onChange={(e) =>
                      setItemForm((prev) => ({
                        ...prev,
                        quantity: parseFloat(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                    Unit
                  </label>
                  <input
                    type="text"
                    required
                    value={itemForm.unit}
                    onChange={(e) =>
                      setItemForm((prev) => ({ ...prev, unit: e.target.value }))
                    }
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                    Packaging Type
                  </label>
                  <input
                    type="text"
                    value={itemForm.packaging_type}
                    onChange={(e) =>
                      setItemForm((prev) => ({
                        ...prev,
                        packaging_type: e.target.value,
                      }))
                    }
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                    Expiry Date
                  </label>
                  <input
                    type="date"
                    required
                    value={itemForm.expiry_date}
                    onChange={(e) =>
                      setItemForm((prev) => ({
                        ...prev,
                        expiry_date: e.target.value,
                      }))
                    }
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                  Storage location
                </label>
                <input
                  type="text"
                  value={itemForm.storage_location}
                  onChange={(e) =>
                    setItemForm((prev) => ({
                      ...prev,
                      storage_location: e.target.value,
                    }))
                  }
                  className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsItemModalOpen(false)}
                  className="px-5 py-2 bg-slate-800 hover:bg-slate-700 rounded-xl text-sm transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-sm transition"
                >
                  {editingItem ? 'Save changes' : 'Add item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Log Storage Reading Modal */}
      {isReadingModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl">
            <div className="px-6 py-4 border-b border-slate-800 flex justify-between items-center">
              <h3 className="text-lg font-bold text-white">Log storage reading</h3>
              <button
                onClick={() => setIsReadingModalOpen(false)}
                className="text-slate-400 hover:text-white text-lg"
              >
                ✕
              </button>
            </div>
            <form onSubmit={handleReadingSubmit} className="p-6 space-y-4">
              <div>
                <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                  Item
                </label>
                <select
                  required
                  value={readingForm.item_id}
                  onChange={(e) =>
                    setReadingForm((prev) => ({ ...prev, item_id: e.target.value }))
                  }
                  className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
                >
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.name} ({it.storage_location || 'General Zone'})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                    Temperature (°C)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={readingForm.temperature}
                    onChange={(e) =>
                      setReadingForm((prev) => ({
                        ...prev,
                        temperature: parseFloat(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                    Humidity (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    required
                    value={readingForm.humidity}
                    onChange={(e) =>
                      setReadingForm((prev) => ({
                        ...prev,
                        humidity: parseFloat(e.target.value) || 0,
                      }))
                    }
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                    Air circulation
                  </label>
                  <select
                    value={readingForm.air_circulation}
                    onChange={(e) =>
                      setReadingForm((prev) => ({
                        ...prev,
                        air_circulation: e.target.value,
                      }))
                    }
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
                  >
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold uppercase text-slate-400 block mb-1">
                    Light exposure
                  </label>
                  <select
                    value={readingForm.light_exposure}
                    onChange={(e) =>
                      setReadingForm((prev) => ({
                        ...prev,
                        light_exposure: e.target.value,
                      }))
                    }
                    className="w-full px-4 py-2 bg-slate-950 border border-slate-800 rounded-xl text-sm text-white"
                  >
                    <option value="Dark">Dark</option>
                    <option value="Low">Low</option>
                    <option value="Medium">Medium</option>
                    <option value="High">High</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsReadingModalOpen(false)}
                  className="px-5 py-2 bg-slate-800 hover:bg-slate-700 rounded-xl text-sm"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-sm"
                >
                  Save reading
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
