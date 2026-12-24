'use client';

import React from 'react';
import Image from 'next/image';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { ShelfLifeBar } from '@/components/ui/ShelfLifeBar';
import { FoodStatusKind, StatusBadge } from '@/components/ui/StatusBadge';

export interface InspectorRecordPreview {
  product_name: string;
  status: string;
  predicted_shelf_life_days: number;
  needs_manual_review?: boolean;
  ai_confidence?: number | null;
  confidence?: number | null;
  freshness_score?: number | null;
  color_degradation?: number | null;
  texture_roughness?: number | null;
  methodology?: string;
  classification_label?: string;
  is_rule_based_estimate?: boolean;
}

function mapClassificationBadgeStatus(label?: string): FoodStatusKind {
  const lower = (label || '').toLowerCase();
  if (lower.includes('rotten') || lower.includes('spoiled')) return 'spoiled';
  if (lower.includes('fresh')) return 'fresh';
  return 'soon';
}

export function mapInspectionStatus(status: string): FoodStatusKind {
  const up = (status || '').toUpperCase();
  if (up === 'REJECTED' || up === 'QUARANTINED') return 'spoiled';
  if (up === 'WARNING' || up === 'PENDING') return 'soon';
  return 'fresh';
}

export function InspectorFormPanel({
  selectedFile,
  previewUrl,
  uploadError,
  selected,
  onFileChange,
  onSubmit,
  submitting,
  productName,
  setProductName,
  category,
  setCategory,
  packagingType,
  setPackagingType,
  storageLocation,
  setStorageLocation,
  temperature,
  setTemperature,
  humidity,
  setHumidity,
  storageDuration,
  setStorageDuration,
  statusDecision,
  setStatusDecision,
  actionTaken,
  setActionTaken,
  remarks,
  setRemarks,
}: {
  selectedFile: File | null;
  previewUrl: string | null;
  uploadError: string | null;
  selected: InspectorRecordPreview | null;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSubmit: (e: React.FormEvent) => void;
  submitting: boolean;
  productName: string;
  setProductName: (v: string) => void;
  category: string;
  setCategory: (v: string) => void;
  packagingType: string;
  setPackagingType: (v: string) => void;
  storageLocation: string;
  setStorageLocation: (v: string) => void;
  temperature: number;
  setTemperature: (v: number) => void;
  humidity: number;
  setHumidity: (v: number) => void;
  storageDuration: number;
  setStorageDuration: (v: number) => void;
  statusDecision: string;
  setStatusDecision: (v: string) => void;
  actionTaken: string;
  setActionTaken: (v: string) => void;
  remarks: string;
  setRemarks: (v: string) => void;
}) {
  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-5 rounded-[6px] border border-line bg-surface p-5 space-y-4">
        <h2 className="text-[17px] font-semibold text-ink">Lot photo</h2>
        <label
          htmlFor="insp-photo"
          className="flex flex-col items-center justify-center rounded-[6px] border border-dashed border-line bg-ground px-4 py-6 text-center cursor-pointer hover:border-brand ui-transition"
        >
          <Upload size={20} className="text-brand mb-2" aria-hidden="true" />
          <span className="text-[15px] font-medium text-ink">
            {selectedFile ? selectedFile.name : 'Upload lot photo'}
          </span>
          <span className="text-[13px] text-ink-soft mt-1">JPEG or PNG, maximum 4 MB</span>
          <input
            id="insp-photo"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={onFileChange}
            className="sr-only"
          />
        </label>

        {previewUrl && (
          <div className="rounded-[6px] border border-line overflow-hidden bg-ground">
            <Image
              src={previewUrl}
              alt="Inspection lot photo preview"
              width={480}
              height={320}
              unoptimized
              className="w-full h-56 object-cover"
            />
          </div>
        )}

        {uploadError && (
          <p role="alert" className="text-[13px] text-spoiled">
            {uploadError}
          </p>
        )}

        {selected && <InspectorResultCard selected={selected} />}
      </div>

      <form
        onSubmit={onSubmit}
        className="lg:col-span-7 rounded-[6px] border border-line bg-surface p-5 space-y-4"
      >
        <h2 className="text-[17px] font-semibold text-ink">Record decision</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label="Product name" htmlFor="i-prod">
            <Input
              id="i-prod"
              required
              value={productName}
              onChange={(e) => setProductName(e.target.value)}
            />
          </Field>
          <Field label="Category" htmlFor="i-cat">
            <Select id="i-cat" value={category} onChange={(e) => setCategory(e.target.value)}>
              {[
                'Fruits',
                'Vegetables',
                'Dairy Products',
                'Meat & Poultry',
                'Seafood',
                'Bakery Products',
                'Packaged Foods',
                'Beverages',
              ].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Packaging" htmlFor="i-pkg">
            <Input
              id="i-pkg"
              value={packagingType}
              onChange={(e) => setPackagingType(e.target.value)}
            />
          </Field>
          <Field label="Storage location" htmlFor="i-loc">
            <Input
              id="i-loc"
              value={storageLocation}
              onChange={(e) => setStorageLocation(e.target.value)}
            />
          </Field>
          <Field label="Temperature (°C)" htmlFor="i-temp">
            <Input
              id="i-temp"
              type="number"
              step="0.1"
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
            />
          </Field>
          <Field label="Humidity (%)" htmlFor="i-hum">
            <Input
              id="i-hum"
              type="number"
              step="1"
              value={humidity}
              onChange={(e) => setHumidity(Number(e.target.value))}
            />
          </Field>
          <Field label="Days in storage" htmlFor="i-dur">
            <Input
              id="i-dur"
              type="number"
              step="0.5"
              value={storageDuration}
              onChange={(e) => setStorageDuration(Number(e.target.value))}
            />
          </Field>
          <Field label="Decision" htmlFor="i-status">
            <Select
              id="i-status"
              value={statusDecision}
              onChange={(e) => setStatusDecision(e.target.value)}
            >
              <option value="PASSED">PASSED</option>
              <option value="WARNING">WARNING</option>
              <option value="REJECTED">REJECTED</option>
              <option value="QUARANTINED">QUARANTINED</option>
            </Select>
          </Field>
        </div>
        <Field label="Action taken" htmlFor="i-action">
          <Input
            id="i-action"
            value={actionTaken}
            onChange={(e) => setActionTaken(e.target.value)}
          />
        </Field>
        <Field label="Remarks" htmlFor="i-remarks">
          <Input
            id="i-remarks"
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Notes from visual check"
          />
        </Field>
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={submitting} loadingText="Saving">
            Save inspection
          </Button>
        </div>
      </form>
    </section>
  );
}

function InspectorResultCard({ selected }: { selected: InspectorRecordPreview }) {
  const isUnsure = selected.classification_label === 'Unsure';
  const isClassifier =
    Boolean(selected.methodology?.startsWith('Image classifier')) &&
    !selected.is_rule_based_estimate &&
    !isUnsure;
  const isRuleBased = Boolean(
    selected.is_rule_based_estimate || selected.methodology === 'Rule-based estimate'
  );
  const confidenceValue =
    typeof selected.confidence === 'number'
      ? selected.confidence
      : typeof selected.ai_confidence === 'number'
        ? selected.ai_confidence
        : null;

  return (
    <div className="rounded-[6px] border border-line bg-ground p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[15px] font-semibold text-ink">{selected.product_name}</span>
        {isUnsure ? (
          <StatusBadge status="soon" label="Unsure" />
        ) : isClassifier ? (
          <StatusBadge
            status={mapClassificationBadgeStatus(selected.classification_label)}
            label={selected.classification_label ?? selected.status}
          />
        ) : (
          <StatusBadge status={mapInspectionStatus(selected.status)} label={selected.status} />
        )}
      </div>

      {isUnsure ? (
        <>
          <p className="text-[14px] text-ink">
            The photo is not clear enough to classify. Retake it in daylight on a plain background.
          </p>
          {selected.needs_manual_review && (
            <p className="text-[13px] text-spoiled">Photo check failed. Manual review required.</p>
          )}
        </>
      ) : isClassifier ? (
        <>
          {confidenceValue !== null && (
            <p className="text-[13px] text-ink-soft tabular-nums">
              Confidence: {Math.round(confidenceValue * 100)}%
            </p>
          )}
          <div className="text-[13px] text-ink-soft border-t border-line pt-2.5 space-y-1.5">
            <p>
              Model estimate from the photo. Accuracy was measured on Fresh and Rotten Fruits Dataset (8 fruits: Apple, Banana, Grape, Guava, Jujube, Orange, Pomegranate, Strawberry); results on phone photos can be lower.
            </p>
            <p>
              Trained on 8 fruits: Apple, Banana, Grape, Guava, Jujube, Orange, Pomegranate, Strawberry. Cannot detect mold.
            </p>
          </div>
        </>
      ) : (
        <>
          <ShelfLifeBar daysLeft={Math.round(selected.predicted_shelf_life_days)} />
          {selected.needs_manual_review && (
            <p className="text-[13px] text-spoiled">Photo check failed. Manual review required.</p>
          )}
          <p className="text-[13px] text-ink-soft">
            {isRuleBased
              ? 'Rule-based estimate. It cannot detect mold.'
              : 'Estimate from the photo only. It cannot detect mold.'}
          </p>
        </>
      )}
    </div>
  );
}
