'use client';

import React from 'react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';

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

export interface WarehouseItemForm {
  name: string;
  category: string;
  batch_id: string;
  quantity: number;
  unit: string;
  packaging_type: string;
  expiry_date: string;
  storage_location: string;
}

export interface WarehouseReadingForm {
  item_id: string;
  temperature: number;
  humidity: number;
  air_circulation: string;
  light_exposure: string;
}

export function WarehouseItemModal({
  open,
  editing,
  itemForm,
  setItemForm,
  batches,
  saving,
  onClose,
  onSubmit,
}: {
  open: boolean;
  editing: boolean;
  itemForm: WarehouseItemForm;
  setItemForm: React.Dispatch<React.SetStateAction<WarehouseItemForm>>;
  batches: Array<{ id: string; batch_number: string }>;
  saving: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={editing ? 'Edit item' : 'Add item'}>
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Item name" htmlFor="wh-name">
          <Input
            id="wh-name"
            required
            value={itemForm.name}
            onChange={(e) => setItemForm((p) => ({ ...p, name: e.target.value }))}
          />
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Category" htmlFor="wh-cat">
            <Select
              id="wh-cat"
              value={itemForm.category}
              onChange={(e) => setItemForm((p) => ({ ...p, category: e.target.value }))}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Batch" htmlFor="wh-batch">
            <Select
              id="wh-batch"
              value={itemForm.batch_id}
              onChange={(e) => setItemForm((p) => ({ ...p, batch_id: e.target.value }))}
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
          <Field label="Quantity" htmlFor="wh-qty">
            <Input
              id="wh-qty"
              type="number"
              step="0.1"
              min="0.1"
              required
              value={itemForm.quantity}
              onChange={(e) => setItemForm((p) => ({ ...p, quantity: Number(e.target.value) }))}
            />
          </Field>
          <Field label="Unit" htmlFor="wh-unit">
            <Input
              id="wh-unit"
              required
              value={itemForm.unit}
              onChange={(e) => setItemForm((p) => ({ ...p, unit: e.target.value }))}
            />
          </Field>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Expiry date" htmlFor="wh-exp">
            <Input
              id="wh-exp"
              type="date"
              required
              value={itemForm.expiry_date}
              onChange={(e) => setItemForm((p) => ({ ...p, expiry_date: e.target.value }))}
            />
          </Field>
          <Field label="Zone" htmlFor="wh-zone">
            <Input
              id="wh-zone"
              value={itemForm.storage_location}
              onChange={(e) => setItemForm((p) => ({ ...p, storage_location: e.target.value }))}
            />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving} loadingText="Saving">
            Save item
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function WarehouseReadingModal({
  open,
  readingForm,
  setReadingForm,
  items,
  saving,
  onClose,
  onSubmit,
}: {
  open: boolean;
  readingForm: WarehouseReadingForm;
  setReadingForm: React.Dispatch<React.SetStateAction<WarehouseReadingForm>>;
  items: Array<{ id: string; name: string }>;
  saving: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title="Log reading">
      <form onSubmit={onSubmit} className="space-y-4">
        <Field label="Item" htmlFor="r-item">
          <Select
            id="r-item"
            required
            value={readingForm.item_id}
            onChange={(e) => setReadingForm((p) => ({ ...p, item_id: e.target.value }))}
          >
            {items.map((it) => (
              <option key={it.id} value={it.id}>
                {it.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Temperature (°C)" htmlFor="r-temp">
            <Input
              id="r-temp"
              type="number"
              step="0.1"
              required
              value={readingForm.temperature}
              onChange={(e) =>
                setReadingForm((p) => ({ ...p, temperature: Number(e.target.value) }))
              }
            />
          </Field>
          <Field label="Humidity (%)" htmlFor="r-hum">
            <Input
              id="r-hum"
              type="number"
              step="1"
              required
              value={readingForm.humidity}
              onChange={(e) =>
                setReadingForm((p) => ({ ...p, humidity: Number(e.target.value) }))
              }
            />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={saving} loadingText="Saving">
            Save reading
          </Button>
        </div>
      </form>
    </Modal>
  );
}
