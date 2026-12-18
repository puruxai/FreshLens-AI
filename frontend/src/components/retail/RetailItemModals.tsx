'use client';

import React from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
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
  return (
    <Modal open={isOpen} onClose={onClose} title={isEditing ? 'Edit item' : 'Add item'}>
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Product name" htmlFor="ret-name">
          <Input
            id="ret-name"
            required
            value={itemForm.name}
            onChange={(e) => setItemForm((prev) => ({ ...prev, name: e.target.value }))}
            placeholder="Strawberries"
          />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Category" htmlFor="ret-cat">
            <Select
              id="ret-cat"
              value={itemForm.category}
              onChange={(e) => setItemForm((prev) => ({ ...prev, category: e.target.value }))}
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Batch" htmlFor="ret-batch">
            <Select
              id="ret-batch"
              value={itemForm.batch_id}
              onChange={(e) => setItemForm((prev) => ({ ...prev, batch_id: e.target.value }))}
            >
              <option value="">None</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.batch_number}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Quantity" htmlFor="ret-qty">
            <Input
              id="ret-qty"
              type="number"
              step="0.1"
              min="0.1"
              required
              value={itemForm.quantity}
              onChange={(e) =>
                setItemForm((prev) => ({ ...prev, quantity: parseFloat(e.target.value) || 0 }))
              }
            />
          </Field>
          <Field label="Unit" htmlFor="ret-unit">
            <Input
              id="ret-unit"
              required
              value={itemForm.unit}
              onChange={(e) => setItemForm((prev) => ({ ...prev, unit: e.target.value }))}
              placeholder="kg, packs"
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Packaging" htmlFor="ret-pkg">
            <Select
              id="ret-pkg"
              value={itemForm.packaging_type}
              onChange={(e) => setItemForm((prev) => ({ ...prev, packaging_type: e.target.value }))}
            >
              <option value="None">None</option>
              <option value="Plastic Wrap">Plastic wrap</option>
              <option value="Plastic Jug">Plastic jug</option>
              <option value="Cartboard Box">Cardboard box</option>
              <option value="Vacuum Sealed">Vacuum sealed</option>
              <option value="Modified Atmosphere Packaging (MAP)">MAP packaging</option>
            </Select>
          </Field>
          <Field label="Expiry date" htmlFor="ret-exp">
            <Input
              id="ret-exp"
              type="date"
              required
              value={itemForm.expiry_date}
              onChange={(e) => setItemForm((prev) => ({ ...prev, expiry_date: e.target.value }))}
            />
          </Field>
        </div>

        <Field label="Storage location" htmlFor="ret-loc">
          <Input
            id="ret-loc"
            value={itemForm.storage_location}
            onChange={(e) => setItemForm((prev) => ({ ...prev, storage_location: e.target.value }))}
            placeholder="Cold Storage Room 1"
          />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            {isEditing ? 'Save changes' : 'Save item'}
          </Button>
        </div>
      </form>
    </Modal>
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
  return (
    <Modal open={isOpen} onClose={onClose} title="Create batch" maxWidthClass="max-w-md">
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Batch number" htmlFor="ret-batch-num">
          <Input
            id="ret-batch-num"
            required
            value={batchForm.batch_number}
            onChange={(e) => setBatchForm((p) => ({ ...p, batch_number: e.target.value }))}
            placeholder="LOT-2026-01"
          />
        </Field>

        <Field label="Supplier name" htmlFor="ret-supplier">
          <Input
            id="ret-supplier"
            value={batchForm.supplier_name}
            onChange={(e) => setBatchForm((p) => ({ ...p, supplier_name: e.target.value }))}
            placeholder="Valley Farms"
          />
        </Field>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary">
            Save batch
          </Button>
        </div>
      </form>
    </Modal>
  );
}
