'use client';

import React from 'react';
import Image from 'next/image';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ShelfLifeBar, getFoodStatusFromDays } from '@/components/ui/ShelfLifeBar';
import { StatusBadge } from '@/components/ui/StatusBadge';

export interface ScanResult {
  filename: string;
  score: number;
  daysRemaining: number;
  statusMessage: string;
  confidence: number | null;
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
          <div className="rounded-[6px] border border-line bg-ground p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[15px] font-semibold text-ink truncate">{scanResult.filename}</p>
              <StatusBadge status={getFoodStatusFromDays(scanResult.daysRemaining)} />
            </div>
            <ShelfLifeBar daysLeft={scanResult.daysRemaining} />
            <p className="text-[14px] text-ink">{scanResult.statusMessage}</p>
            {scanResult.confidence !== null && (
              <p className="text-[13px] text-ink-soft tabular-nums">
                Confidence: {Math.round(scanResult.confidence * 100)}%
              </p>
            )}
            <p className="text-[13px] text-ink-soft border-t border-line pt-2.5">
              Estimate from the photo only. It cannot detect mold.
            </p>
          </div>
        ) : (
          <div className="rounded-[6px] border border-line bg-ground p-4 text-[14px] text-ink-soft">
            Choose a photo and select Check photo to view the estimate here.
          </div>
        )}
      </div>
    </section>
  );
}
