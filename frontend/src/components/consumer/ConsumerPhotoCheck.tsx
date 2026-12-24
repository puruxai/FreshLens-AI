'use client';

import React from 'react';
import Image from 'next/image';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ShelfLifeBar, getFoodStatusFromDays } from '@/components/ui/ShelfLifeBar';
import { FoodStatusKind, StatusBadge } from '@/components/ui/StatusBadge';

export interface ScanResult {
  filename: string;
  score: number | null;
  daysRemaining: number | null;
  statusMessage: string;
  confidence: number | null;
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

export function ConsumerPhotoCheck({
  selectedFile,
  previewUrl,
  scanResult,
  isScanning,
  uploadError,
  onFileChange,
  onRunCheck,
}: {
  selectedFile: File | null;
  previewUrl: string | null;
  scanResult: ScanResult | null;
  isScanning: boolean;
  uploadError: string | null;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onRunCheck: () => void;
}) {
  return (
    <section className="rounded-[6px] border border-line bg-surface p-5 space-y-4">
      <div className="space-y-1">
        <h2 className="text-[17px] font-semibold text-ink">Photo check</h2>
        <p className="text-[13px] text-ink-soft">
          Upload a JPEG or PNG up to 4 MB to get an estimated freshness reading.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-start">
        <div className="space-y-3">
          <label
            htmlFor="consumer-image-file"
            className="flex flex-col items-center justify-center rounded-[6px] border border-dashed border-line bg-ground px-4 py-6 text-center cursor-pointer hover:border-brand ui-transition"
          >
            <Upload size={20} className="text-brand mb-2" aria-hidden="true" />
            <span className="text-[15px] font-medium text-ink">
              {selectedFile ? selectedFile.name : 'Choose a food photo'}
            </span>
            <span className="text-[13px] text-ink-soft mt-1">JPEG or PNG, maximum 4 MB</span>
            <input
              id="consumer-image-file"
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
                alt="Selected food item preview"
                width={480}
                height={320}
                unoptimized
                className="w-full h-48 object-cover"
              />
            </div>
          )}

          {uploadError && (
            <p role="alert" className="text-[13px] text-spoiled">
              {uploadError}
            </p>
          )}

          <Button
            variant="primary"
            onClick={onRunCheck}
            disabled={!selectedFile}
            loading={isScanning}
            loadingText="Checking photo"
          >
            Check photo
          </Button>
        </div>

        {scanResult ? (
          <ScanResultCard scanResult={scanResult} />
        ) : (
          <div className="rounded-[6px] border border-line bg-ground p-4 text-[14px] text-ink-soft">
            Choose a photo and select Check photo to view the estimate here.
          </div>
        )}
      </div>
    </section>
  );
}

function ScanResultCard({ scanResult }: { scanResult: ScanResult }) {
  const isUnsure = scanResult.classification_label === 'Unsure';
  const isClassifier =
    Boolean(scanResult.methodology?.startsWith('Image classifier')) &&
    !scanResult.is_rule_based_estimate &&
    !isUnsure;
  const isRuleBased = Boolean(
    scanResult.is_rule_based_estimate || scanResult.methodology === 'Rule-based estimate'
  );

  return (
    <div className="rounded-[6px] border border-line bg-ground p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[15px] font-semibold text-ink truncate">{scanResult.filename}</p>
        {isUnsure ? (
          <StatusBadge status="soon" label="Unsure" />
        ) : isClassifier ? (
          <StatusBadge
            status={mapClassificationBadgeStatus(scanResult.classification_label)}
            label={scanResult.classification_label ?? 'Classified'}
          />
        ) : (
          <StatusBadge
            status={
              scanResult.daysRemaining !== null
                ? getFoodStatusFromDays(scanResult.daysRemaining)
                : 'soon'
            }
          />
        )}
      </div>

      {isUnsure ? (
        <p className="text-[14px] text-ink">
          The photo is not clear enough to classify. Retake it in daylight on a plain background.
        </p>
      ) : isClassifier ? (
        <>
          {scanResult.confidence !== null && (
            <p className="text-[13px] text-ink-soft tabular-nums">
              Confidence: {Math.round(scanResult.confidence * 100)}%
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
          {scanResult.daysRemaining !== null && <ShelfLifeBar daysLeft={scanResult.daysRemaining} />}
          <p className="text-[14px] text-ink">{scanResult.statusMessage}</p>
          {scanResult.confidence !== null && (
            <p className="text-[13px] text-ink-soft tabular-nums">
              Confidence: {Math.round(scanResult.confidence * 100)}%
            </p>
          )}
          <p className="text-[13px] text-ink-soft border-t border-line pt-2.5">
            {isRuleBased
              ? 'Rule-based estimate. It cannot detect mold.'
              : 'Estimate from the photo only. It cannot detect mold.'}
          </p>
        </>
      )}
    </div>
  );
}
