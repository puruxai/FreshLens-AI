'use client';

import React from 'react';
import { BatchFormState, BatchType, CATEGORIES, ItemFormState } from './types';

export function ItemFormModal({
  isOpen,
  isEditing,
  itemForm,
  setItemForm,
  batches,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  isEditing: boolean;
  itemForm: ItemFormState;
  setItemForm: React.Dispatch<React.SetStateAction<ItemFormState>>;
  batches: BatchType[];
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl">
        <div className="px-6 py-5 border-b border-slate-800 flex justify-between items-center">
          <h3 className="text-xl font-bold text-white">
            {isEditing ? 'Edit item' : 'Add item'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white text-lg"
            aria-label="Close modal"
          >
            x
          </button>
        </div>

        <form onSubmit={onSubmit} className="p-6 space-y-4">
          <div>
            <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Product name</label>
            <input
              type="text"
              required
              value={itemForm.name}
              onChange={(e) => setItemForm((prev) => ({ ...prev, name: e.target.value }))}
              placeholder="Strawberries"
              className="w-full px-4 py-2 bg-slate-955 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Category</label>
              <select
                value={itemForm.category}
                onChange={(e) => setItemForm((prev) => ({ ...prev, category: e.target.value }))}
                className="w-full px-4 py-2 bg-slate-955 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Batch</label>
              <select
                value={itemForm.batch_id}
                onChange={(e) => setItemForm((prev) => ({ ...prev, batch_id: e.target.value }))}
                className="w-full px-4 py-2 bg-slate-955 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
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
              <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Quantity</label>
              <input
                type="number"
                step="any"
                required
                min="0.01"
                value={itemForm.quantity}
                onChange={(e) => setItemForm((prev) => ({ ...prev, quantity: parseFloat(e.target.value) || 0 }))}
                className="w-full px-4 py-2 bg-slate-955 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Unit</label>
              <input
                type="text"
                required
                value={itemForm.unit}
                onChange={(e) => setItemForm((prev) => ({ ...prev, unit: e.target.value }))}
                placeholder="kg, unit, L"
                className="w-full px-4 py-2 bg-slate-955 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Packaging</label>
              <input
                type="text"
                value={itemForm.packaging_type}
                onChange={(e) => setItemForm((prev) => ({ ...prev, packaging_type: e.target.value }))}
                placeholder="Plastic Wrap"
                className="w-full px-4 py-2 bg-slate-955 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Expiry date</label>
              <input
                type="date"
                required
                value={itemForm.expiry_date}
                onChange={(e) => setItemForm((prev) => ({ ...prev, expiry_date: e.target.value }))}
                className="w-full px-4 py-2 bg-slate-955 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Storage location</label>
            <input
              type="text"
              value={itemForm.storage_location}
              onChange={(e) => setItemForm((prev) => ({ ...prev, storage_location: e.target.value }))}
              placeholder="Fridge Unit A"
              className="w-full px-4 py-2 bg-slate-955 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-850">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-slate-800 hover:bg-slate-750 rounded-xl text-sm transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-emerald-500 hover:bg-emerald-600 text-slate-955 font-bold rounded-xl text-sm transition"
            >
              {isEditing ? 'Save changes' : 'Save item'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function BatchFormModal({
  isOpen,
  batchForm,
  setBatchForm,
  onClose,
  onSubmit,
}: {
  isOpen: boolean;
  batchForm: BatchFormState;
  setBatchForm: React.Dispatch<React.SetStateAction<BatchFormState>>;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-md overflow-hidden shadow-2xl">
        <div className="px-6 py-5 border-b border-slate-800 flex justify-between items-center">
          <h3 className="text-xl font-bold text-white">Add batch</h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white text-lg"
            aria-label="Close modal"
          >
            x
          </button>
        </div>

        <form onSubmit={onSubmit} className="p-6 space-y-4">
          <div>
            <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Batch number</label>
            <input
              type="text"
              required
              value={batchForm.batch_number}
              onChange={(e) => setBatchForm((prev) => ({ ...prev, batch_number: e.target.value }))}
              placeholder="LOT-2026-001"
              className="w-full px-4 py-2 bg-slate-955 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Supplier</label>
            <input
              type="text"
              required
              value={batchForm.supplier_name}
              onChange={(e) => setBatchForm((prev) => ({ ...prev, supplier_name: e.target.value }))}
              placeholder="AgroFresh Wholesalers"
              className="w-full px-4 py-2 bg-slate-955 border border-slate-800 rounded-xl text-sm text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-850">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 bg-slate-800 hover:bg-slate-750 rounded-xl text-sm transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-emerald-500 hover:bg-emerald-600 text-slate-955 font-bold rounded-xl text-sm transition"
            >
              Create batch
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
