'use client';

import React from 'react';
import Image from 'next/image';
import { Upload } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { ShelfLifeBar, getDaysLeft, getFoodStatusFromDays } from '@/components/ui/ShelfLifeBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';
import {
  ImageAnalysisType,
  InventoryItemType,
  RecommendationsReportType,
  ScoringReportType,
  SimPredictionType,
  StorageFormState,
  StorageHistoryPointType,
  StorageReportType,
  TrendPointType,
} from './types';

export function RetailItemDetailsModal({
  isOpen,
  item,
  latestAnalysis,
  onClose,
  modalLoading,
  modalError,
  scoringReport,
  recommendationsReport,
  activeRecTab,
  setActiveRecTab,
  storageReport,
  storageHistory,
  simTemp,
  setSimTemp,
  simHumidity,
  setSimHumidity,
  simPrediction,
  onRunSimulation,
  canWrite,
  storageForm,
  setStorageForm,
  onStorageSubmit,
  onFileChange,
  filePreview,
  selectedFile,
  onClearFile,
  isUploading,
  onUploadAndAnalyze,
  itemAnalyses,
}: {
  isOpen: boolean;
  item: InventoryItemType | null;
  latestAnalysis: ImageAnalysisType | undefined;
  renderNow?: number;
  onClose: () => void;
  modalLoading: boolean;
  modalError: string | null;
  blendedScore?: number;
  spoilageProbability?: number;
  scoringReport: ScoringReportType | null;
  recommendationsReport: RecommendationsReportType | null;
  activeRecTab: 'storage' | 'consumption' | 'rotation' | 'waste' | 'quality';
  setActiveRecTab: (tab: 'storage' | 'consumption' | 'rotation' | 'waste' | 'quality') => void;
  storageReport: StorageReportType | null;
  storageHistory: StorageHistoryPointType[];
  simTemp: number;
  setSimTemp: (value: number) => void;
  simHumidity: number;
  setSimHumidity: (value: number) => void;
  simPrediction: SimPredictionType | null;
  onRunSimulation: () => void;
  freshnessTrend?: TrendPointType[];
  canWrite: boolean;
  storageForm: StorageFormState;
  setStorageForm: React.Dispatch<React.SetStateAction<StorageFormState>>;
  onStorageSubmit: (e: React.FormEvent) => void;
  dragActive?: boolean;
  onDrag?: (e: React.DragEvent) => void;
  onDrop?: (e: React.DragEvent) => void;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  filePreview: string | null;
  selectedFile: File | null;
  onClearFile: () => void;
  isUploading: boolean;
  onUploadAndAnalyze: () => void;
  itemAnalyses: ImageAnalysisType[];
}) {
  if (!item) return null;

  const daysLeft = getDaysLeft(item.expiry_date);
  const foodStatus = getFoodStatusFromDays(daysLeft, item.status);
  const recList = recommendationsReport
    ? recommendationsReport[`${activeRecTab === 'waste' ? 'waste_reduction' : activeRecTab === 'quality' ? 'quality_improvement' : activeRecTab}_advisories`]
    : [];

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      title={item.name}
      description={`${item.category} · ${item.quantity} ${item.unit} · ${item.storage_location || 'Unassigned'}`}
      maxWidthClass="max-w-3xl"
    >
      {modalLoading ? (
        <Skeleton rows={5} />
      ) : (
        <div className="space-y-6">
          {modalError && (
            <p role="alert" className="rounded-[6px] border border-spoiled bg-surface px-3.5 py-2.5 text-[14px] text-spoiled">
              {modalError}
            </p>
          )}

          <div className="rounded-[6px] border border-line bg-ground p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <StatusBadge status={foodStatus} />
              <span className="text-[14px] text-ink-soft tabular-nums">
                {scoringReport ? `Score ${Math.round(scoringReport.combined_health_score)}/100` : 'Score pending'}
              </span>
            </div>
            <ShelfLifeBar daysLeft={daysLeft} status={foodStatus} />
          </div>

          {/* Photo upload & history */}
          <section className="rounded-[6px] border border-line bg-surface p-4 space-y-4">
            <h3 className="text-[15px] font-semibold text-ink">Photo check</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
              <div className="space-y-3">
                <label
                  htmlFor="retail-item-photo"
                  className="flex flex-col items-center justify-center rounded-[6px] border border-dashed border-line bg-ground px-4 py-5 text-center cursor-pointer hover:border-brand ui-transition"
                >
                  <Upload size={18} className="text-brand mb-1.5" aria-hidden="true" />
                  <span className="text-[14px] font-medium text-ink">
                    {selectedFile ? selectedFile.name : 'Choose a photo'}
                  </span>
                  <span className="text-[12px] text-ink-soft mt-0.5">JPEG or PNG, maximum 4 MB</span>
                  <input
                    id="retail-item-photo"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={onFileChange}
                    className="sr-only"
                  />
                </label>

                {filePreview && (
                  <div className="rounded-[6px] border border-line overflow-hidden">
                    <Image
                      src={filePreview}
                      alt="Selected photo preview"
                      width={400}
                      height={260}
                      unoptimized
                      className="w-full h-40 object-cover"
                    />
                  </div>
                )}

                <div className="flex gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={onUploadAndAnalyze}
                    disabled={!selectedFile}
                    loading={isUploading}
                    loadingText="Uploading"
                  >
                    Upload photo
                  </Button>
                  {selectedFile && (
                    <Button variant="secondary" size="sm" onClick={onClearFile}>
                      Clear
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                {latestAnalysis ? (
                  <div className="rounded-[6px] border border-line bg-ground p-3 space-y-2">
                    <p className="text-[14px] font-medium text-ink">{latestAnalysis.filename}</p>
                    <p className="text-[13px] text-ink-soft">{latestAnalysis.status_message}</p>
                    {latestAnalysis.file_url && (
                      <Image
                        src={latestAnalysis.file_url}
                        alt={latestAnalysis.filename}
                        width={400}
                        height={240}
                        unoptimized
                        className="w-full h-36 object-cover rounded-[4px] border border-line"
                      />
                    )}
                    <p className="text-[12px] text-ink-soft">
                      Estimate from the photo only. It cannot detect mold.
                    </p>
                  </div>
                ) : (
                  <p className="text-[14px] text-ink-soft">No photos uploaded for this item yet.</p>
                )}

                {itemAnalyses.length > 1 && (
                  <p className="text-[12px] text-ink-soft tabular-nums">
                    {itemAnalyses.length} total photo checks recorded
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Recommendations */}
          {recommendationsReport && (
            <section className="rounded-[6px] border border-line bg-surface p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-ink">Guidance</h3>
                <div className="flex flex-wrap gap-1.5">
                  {(['storage', 'consumption', 'rotation', 'waste', 'quality'] as const).map((tab) => (
                    <Button
                      key={tab}
                      size="sm"
                      variant={activeRecTab === tab ? 'primary' : 'secondary'}
                      onClick={() => setActiveRecTab(tab)}
                    >
                      {tab.charAt(0).toUpperCase() + tab.slice(1)}
                    </Button>
                  ))}
                </div>
              </div>
              <ul className="list-disc pl-5 space-y-1 text-[14px] text-ink">
                {recList.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </section>
          )}

          {/* Storage readings & what-if */}
          <section className="rounded-[6px] border border-line bg-surface p-4 space-y-4">
            <h3 className="text-[15px] font-semibold text-ink">Storage and shelf-life check</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2 text-[14px] tabular-nums">
                {storageReport ? (
                  <>
                    <p>
                      Current: <strong>{storageReport.temperature.toFixed(1)} °C</strong>,{' '}
                      <strong>{storageReport.humidity.toFixed(0)}%</strong> ({storageReport.compliance_status})
                    </p>
                    <p className="text-[13px] text-ink-soft">
                      {storageHistory.length} recent readings recorded
                    </p>
                  </>
                ) : (
                  <p className="text-ink-soft">No storage readings logged for this item.</p>
                )}

                {canWrite && (
                  <form onSubmit={onStorageSubmit} className="pt-2 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="Temp (°C)" htmlFor="det-temp">
                        <Input
                          id="det-temp"
                          type="number"
                          step="0.1"
                          value={storageForm.temperature}
                          onChange={(e) =>
                            setStorageForm((p) => ({ ...p, temperature: Number(e.target.value) }))
                          }
                        />
                      </Field>
                      <Field label="Humidity (%)" htmlFor="det-hum">
                        <Input
                          id="det-hum"
                          type="number"
                          step="1"
                          value={storageForm.humidity}
                          onChange={(e) =>
                            setStorageForm((p) => ({ ...p, humidity: Number(e.target.value) }))
                          }
                        />
                      </Field>
                    </div>
                    <Field label="Airflow" htmlFor="det-air">
                      <Select
                        id="det-air"
                        value={storageForm.air_circulation}
                        onChange={(e) =>
                          setStorageForm((p) => ({ ...p, air_circulation: e.target.value }))
                        }
                      >
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                      </Select>
                    </Field>
                    <Button type="submit" variant="secondary" size="sm">
                      Save reading
                    </Button>
                  </form>
                )}
              </div>

              <div className="space-y-2 text-[14px] tabular-nums">
                <p className="font-medium text-ink">Estimate shelf life at another temperature</p>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Test temp (°C)" htmlFor="sim-temp">
                    <Input
                      id="sim-temp"
                      type="number"
                      step="0.5"
                      value={simTemp}
                      onChange={(e) => setSimTemp(Number(e.target.value))}
                    />
                  </Field>
                  <Field label="Test humidity (%)" htmlFor="sim-hum">
                    <Input
                      id="sim-hum"
                      type="number"
                      step="1"
                      value={simHumidity}
                      onChange={(e) => setSimHumidity(Number(e.target.value))}
                    />
                  </Field>
                </div>
                <Button variant="secondary" size="sm" onClick={onRunSimulation}>
                  Estimate days
                </Button>
                {simPrediction && (
                  <div className="pt-2">
                    <ShelfLifeBar daysLeft={Math.round(simPrediction.remainingDays)} />
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </Modal>
  );
}
