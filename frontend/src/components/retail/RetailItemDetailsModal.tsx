'use client';

import React from 'react';
import {
  getBlendedFreshnessInfo,
  getDecayFactor,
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

function getSvgCoordinates(trend: TrendPointType[], width: number, height: number): string {
  if (trend.length === 0) return '';
  const pointsCount = trend.length;
  return trend
    .map((point, index) => {
      const x = 40 + (index / (pointsCount - 1 || 1)) * (width - 80);
      const y = height - 40 - (point.freshness_score / 100.0) * (height - 80);
      return `${x},${y}`;
    })
    .join(' ');
}

export function RetailItemDetailsModal({
  isOpen,
  item,
  latestAnalysis,
  renderNow,
  onClose,
  modalLoading,
  modalError,
  blendedScore,
  spoilageProbability,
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
  freshnessTrend,
  canWrite,
  storageForm,
  setStorageForm,
  onStorageSubmit,
  dragActive,
  onDrag,
  onDrop,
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
  renderNow: number;
  onClose: () => void;
  modalLoading: boolean;
  modalError: string | null;
  blendedScore: number;
  spoilageProbability: number;
  scoringReport: ScoringReportType | null;
  recommendationsReport: RecommendationsReportType | null;
  activeRecTab: 'storage' | 'consumption' | 'rotation' | 'waste' | 'quality';
  setActiveRecTab: (tab: 'storage' | 'consumption' | 'rotation' | 'waste' | 'quality') => void;
  storageReport: StorageReportType | null;
  storageHistory: StorageHistoryPointType[];
  simTemp: number;
  setSimTemp: (v: number) => void;
  simHumidity: number;
  setSimHumidity: (v: number) => void;
  simPrediction: SimPredictionType | null;
  onRunSimulation: (temp: number, hum: number, item: InventoryItemType) => void;
  freshnessTrend: TrendPointType[];
  canWrite: boolean;
  storageForm: StorageFormState;
  setStorageForm: React.Dispatch<React.SetStateAction<StorageFormState>>;
  onStorageSubmit: (e: React.FormEvent) => void;
  dragActive: boolean;
  onDrag: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  filePreview: string | null;
  selectedFile: File | null;
  onClearFile: () => void;
  isUploading: boolean;
  onUploadAndAnalyze: () => void;
  itemAnalyses: ImageAnalysisType[];
}) {
  if (!isOpen || !item) return null;

  const info = getBlendedFreshnessInfo(item, latestAnalysis, renderNow);
  const decayPercent = getDecayFactor(item.entry_date, item.expiry_date, new Date(renderNow)).toFixed(0);

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-5xl max-h-[92vh] overflow-y-auto shadow-2xl flex flex-col">
        <div className="px-6 py-5 border-b border-slate-855 flex justify-between items-center bg-slate-900/80 backdrop-blur sticky top-0 z-10">
          <div>
            <span className="text-indigo-400 text-xs font-bold uppercase tracking-wider">Item details</span>
            <h3 className="text-2xl font-black text-white mt-0.5">{item.name}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-750 text-slate-400 hover:text-white flex items-center justify-center text-sm transition"
            aria-label="Close item details"
          >
            x
          </button>
        </div>

        <div className="p-6 space-y-6">
          {modalLoading && (
            <div className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-2.5 text-xs text-slate-300">
              Loading freshness and storage records...
            </div>
          )}
          {modalError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
              {modalError}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="bg-slate-955 border border-slate-850 rounded-2xl p-5 flex items-center gap-5">
              <div className="relative w-20 h-20 shrink-0">
                <svg className="w-full h-full transform -rotate-90">
                  <circle cx="40" cy="40" r="34" className="stroke-slate-800 fill-none" strokeWidth="6" />
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    className={`fill-none transition-all duration-500 ${
                      blendedScore >= 85.0
                        ? 'stroke-emerald-400'
                        : blendedScore >= 70.0
                        ? 'stroke-green-400'
                        : blendedScore >= 50.0
                        ? 'stroke-amber-500'
                        : 'stroke-rose-500'
                    }`}
                    strokeWidth="6"
                    strokeDasharray={`${2 * Math.PI * 34}`}
                    strokeDashoffset={`${2 * Math.PI * 34 * (1 - blendedScore / 100.0)}`}
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className="text-sm font-black text-white font-mono">{blendedScore}%</span>
                </div>
              </div>
              <div>
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Freshness score</span>
                <h4 className="text-xl font-extrabold text-white mt-1">{info.classification}</h4>
              </div>
            </div>

            <div className="bg-slate-955 border border-slate-850 rounded-2xl p-5">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Spoilage risk</span>
              <div className="flex items-baseline gap-2 mt-1">
                <p className="text-3xl font-black text-rose-500 font-mono">{spoilageProbability}%</p>
                <span className="text-xs text-slate-400">estimated risk</span>
              </div>
              <div className="w-full h-2 bg-slate-900 rounded-full mt-3 overflow-hidden">
                <div className="h-full bg-rose-500 transition-all duration-300" style={{ width: `${spoilageProbability}%` }} />
              </div>
            </div>

            <div className="bg-slate-955 border border-slate-850 rounded-2xl p-5">
              <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">Remaining window</span>
              <div className="flex items-baseline gap-2 mt-1">
                <p className="text-3xl font-black text-indigo-400 font-mono">{decayPercent}%</p>
                <span className="text-xs text-slate-400">calendar time left</span>
              </div>
              <p className="text-[10px] text-slate-500 mt-3 font-mono">
                Entry: {new Date(item.entry_date).toLocaleDateString()} | Exp: {new Date(item.expiry_date).toLocaleDateString()}
              </p>
            </div>
          </div>

          {scoringReport && (
            <div className="bg-slate-955 border border-slate-850 rounded-3xl p-6 grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="space-y-4">
                <div>
                  <h4 className="text-white font-bold text-sm">Score breakdown</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Weighted across visual, storage, shelf life, and age.</p>
                </div>

                <div className="space-y-3 pt-1">
                  {[
                    { label: 'Visual condition (40%)', val: scoringReport.breakdown.visual_score, color: 'text-emerald-400', bar: 'bg-emerald-400' },
                    { label: 'Storage compliance (25%)', val: scoringReport.breakdown.storage_score, color: 'text-indigo-400', bar: 'bg-indigo-400' },
                    { label: 'Remaining shelf life (20%)', val: scoringReport.breakdown.shelflife_score, color: 'text-blue-400', bar: 'bg-blue-400' },
                    { label: 'Product age (15%)', val: scoringReport.breakdown.age_score, color: 'text-amber-400', bar: 'bg-amber-400' },
                  ].map((row) => (
                    <div key={row.label} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-slate-300 font-medium">{row.label}</span>
                        <span className={`${row.color} font-black font-mono`}>{row.val}%</span>
                      </div>
                      <div className="w-full h-2 bg-slate-900 rounded-full overflow-hidden">
                        <div className={`h-full ${row.bar}`} style={{ width: `${row.val}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-slate-900/40 border border-slate-850 rounded-2xl p-5 flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Data completeness</span>
                    <span className="px-2.5 py-0.5 rounded text-[10px] font-bold border bg-indigo-500/10 text-indigo-400 border-indigo-500/20">
                      {scoringReport.confidence_score}%
                    </span>
                  </div>
                  <div>
                    <div className="text-3xl font-black text-white font-mono">{scoringReport.combined_health_score}%</div>
                    <span className="text-xs text-slate-400">Overall freshness score</span>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-800 text-[10px] font-mono text-slate-500 flex justify-between">
                  <span>Updated: {new Date(scoringReport.recorded_at || renderNow).toLocaleTimeString()}</span>
                  <span>Status: {scoringReport.quality_classification}</span>
                </div>
              </div>
            </div>
          )}

          {recommendationsReport && (
            <div className="bg-slate-955 border border-slate-850 rounded-3xl p-6 space-y-4">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 border-b border-slate-900 pb-3">
                <div>
                  <h4 className="text-white font-bold text-sm">Handling recommendations</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Suggested actions for storage and stock rotation.</p>
                </div>
                <span className="px-2.5 py-1 rounded text-xs font-black border bg-slate-900 text-slate-200 border-slate-700">
                  {recommendationsReport.priority_level} priority
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 bg-slate-900/50 p-1 rounded-xl">
                {(
                  [
                    ['storage', 'Storage'],
                    ['consumption', 'Distribution'],
                    ['rotation', 'Rotation'],
                    ['waste', 'Waste'],
                    ['quality', 'Quality'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActiveRecTab(key)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      activeRecTab === key ? 'bg-indigo-500 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="bg-slate-900/30 border border-slate-850 rounded-2xl p-4">
                <ul className="space-y-2 text-xs text-slate-200">
                  {(activeRecTab === 'storage'
                    ? recommendationsReport.storage_advisories
                    : activeRecTab === 'consumption'
                    ? recommendationsReport.consumption_advisories
                    : activeRecTab === 'rotation'
                    ? recommendationsReport.rotation_advisories
                    : activeRecTab === 'waste'
                    ? recommendationsReport.waste_reduction_advisories
                    : recommendationsReport.quality_improvement_advisories
                  ).map((rec, idx) => (
                    <li key={idx}>- {rec}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {storageReport && (
            <div className="bg-slate-955 border border-slate-850 rounded-3xl p-6 space-y-6">
              <div className="flex justify-between items-center border-b border-slate-900 pb-4">
                <div>
                  <h4 className="text-white font-bold text-sm">Latest storage reading</h4>
                  <p className="text-xs text-slate-400 mt-0.5">Zone: {storageReport.warehouse_zone}</p>
                </div>
                <span className="px-3 py-1 rounded-full text-xs font-bold border bg-slate-900 border-slate-700 text-slate-200">
                  {storageReport.compliance_status}
                </span>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                  <span className="text-xs text-slate-400 block mb-1">Temperature</span>
                  <span className="text-2xl font-black text-white font-mono">{storageReport.temperature}°C</span>
                  <span className="text-[10px] text-slate-500 block mt-1">
                    Diff: {storageReport.temperature_deviation > 0 ? '+' : ''}
                    {storageReport.temperature_deviation}°C
                  </span>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                  <span className="text-xs text-slate-400 block mb-1">Humidity</span>
                  <span className="text-2xl font-black text-white font-mono">{storageReport.humidity}%</span>
                  <span className="text-[10px] text-slate-500 block mt-1">
                    Diff: {storageReport.humidity_deviation > 0 ? '+' : ''}
                    {storageReport.humidity_deviation}%
                  </span>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                  <span className="text-xs text-slate-400 block mb-1">Airflow</span>
                  <span className="text-xl font-bold text-indigo-300 block py-0.5">{storageReport.air_circulation}</span>
                </div>
                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                  <span className="text-xs text-slate-400 block mb-1">Light exposure</span>
                  <span className="text-xl font-bold text-amber-400 block py-0.5">{storageReport.light_exposure}</span>
                </div>
              </div>
            </div>
          )}

          <div className="bg-slate-955 border border-slate-850 rounded-3xl p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h4 className="text-white font-bold text-sm mb-1">Shelf-life simulator</h4>
              <p className="text-xs text-slate-400 mb-4">Adjust temperature and humidity to estimate remaining days.</p>

              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Temperature: {simTemp}°C</span>
                    <span className="text-slate-500 font-mono">Ideal: {simPrediction?.recommendedTemp}°C</span>
                  </div>
                  <input
                    type="range"
                    min="-20"
                    max="40"
                    step="0.5"
                    value={simTemp}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setSimTemp(val);
                      onRunSimulation(val, simHumidity, item);
                    }}
                    className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-emerald-400"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Humidity: {simHumidity}%</span>
                    <span className="text-slate-500 font-mono">Ideal: {simPrediction?.recommendedHumidity}%</span>
                  </div>
                  <input
                    type="range"
                    min="10"
                    max="100"
                    step="1"
                    value={simHumidity}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setSimHumidity(val);
                      onRunSimulation(simTemp, val, item);
                    }}
                    className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-indigo-400"
                  />
                </div>
              </div>
            </div>

            {simPrediction && (
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between">
                <div>
                  <div className="flex justify-between items-start mb-2">
                    <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Estimated shelf life</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold border border-slate-700 text-slate-200">
                      {simPrediction.risk} risk
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-4xl font-black font-mono text-emerald-400">{simPrediction.remainingDays} days</span>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-800 text-[11px] space-y-1.5 text-slate-400">
                  <p>{simPrediction.temp_impact}</p>
                  <p>{simPrediction.hum_impact}</p>
                </div>
              </div>
            )}
          </div>

          <div className="bg-slate-955 border border-slate-850 rounded-3xl p-6">
            <h4 className="text-white font-bold text-sm mb-4">Freshness trend</h4>
            <div className="w-full aspect-[21/9] relative">
              <svg className="w-full h-full" viewBox="0 0 600 200">
                <line x1="40" y1="40" x2="560" y2="40" stroke="#1e293b" strokeDasharray="3" />
                <line x1="40" y1="80" x2="560" y2="80" stroke="#1e293b" strokeDasharray="3" />
                <line x1="40" y1="120" x2="560" y2="120" stroke="#1e293b" strokeDasharray="3" />
                <line x1="40" y1="160" x2="560" y2="160" stroke="#1e293b" strokeDasharray="3" />
                <polyline
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={getSvgCoordinates(freshnessTrend, 600, 200)}
                />
                {freshnessTrend.map((pt, index) => {
                  const x = 40 + (index / (freshnessTrend.length - 1 || 1)) * 520;
                  const y = 160 - (pt.freshness_score / 100.0) * 120;
                  return <circle key={index} cx={x} cy={y} r="5" className="fill-emerald-400 stroke-slate-950 stroke-2" />;
                })}
              </svg>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-4">
            <div className="bg-slate-955 border border-slate-850 rounded-3xl p-6">
              <h4 className="text-white font-bold text-sm mb-1">Log storage reading</h4>
              <p className="text-xs text-slate-400 mb-4">Record temperature and humidity for this item.</p>

              {canWrite ? (
                <form onSubmit={onStorageSubmit} className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Temperature (°C)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={storageForm.temperature}
                        onChange={(e) =>
                          setStorageForm((prev) => ({ ...prev, temperature: parseFloat(e.target.value) || 0.0 }))
                        }
                        className="w-full px-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Humidity (%)</label>
                      <input
                        type="number"
                        step="0.5"
                        value={storageForm.humidity}
                        onChange={(e) =>
                          setStorageForm((prev) => ({ ...prev, humidity: parseFloat(e.target.value) || 0.0 }))
                        }
                        className="w-full px-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-sm text-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Air circulation</label>
                      <select
                        value={storageForm.air_circulation}
                        onChange={(e) => setStorageForm((prev) => ({ ...prev, air_circulation: e.target.value }))}
                        className="w-full px-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-sm text-white"
                      >
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                      </select>
                    </div>
                    <div>
                      <label className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Light exposure</label>
                      <select
                        value={storageForm.light_exposure}
                        onChange={(e) => setStorageForm((prev) => ({ ...prev, light_exposure: e.target.value }))}
                        className="w-full px-4 py-2 bg-slate-900 border border-slate-800 rounded-xl text-sm text-white"
                      >
                        <option value="Dark">Dark</option>
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                      </select>
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2.5 bg-indigo-500 hover:bg-indigo-600 text-white font-bold rounded-xl text-sm transition"
                  >
                    Save reading
                  </button>
                </form>
              ) : (
                <div className="p-8 border border-slate-850 bg-slate-900 text-center text-slate-500 text-xs rounded-xl">
                  Only staff accounts can log storage readings.
                </div>
              )}
            </div>

            <div className="bg-slate-955 border border-slate-850 rounded-3xl p-6 space-y-4">
              <h4 className="text-white font-bold text-sm">Storage history</h4>
              {storageHistory.length === 0 ? (
                <div className="p-12 text-slate-500 text-center text-xs">No readings recorded yet.</div>
              ) : (
                <div className="max-h-[30vh] overflow-y-auto pr-1 space-y-2">
                  {storageHistory.map((log) => (
                    <div
                      key={log.id}
                      className="bg-slate-900 border border-slate-855 rounded-xl p-3 flex justify-between items-center text-xs font-mono"
                    >
                      <div>
                        <span className="text-slate-300 font-bold">{log.temperature}°C</span> |{' '}
                        <span className="text-indigo-400">{log.humidity}%</span>
                        <span className="text-[10px] text-slate-500 block mt-0.5">
                          Airflow: {log.air_circulation} | Light: {log.light_exposure}
                        </span>
                      </div>
                      <span className="text-[10px] text-slate-500">
                        {new Date(log.recorded_at).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-4">
            <div>
              <h4 className="text-white font-bold text-sm mb-2">Upload photo</h4>
              <p className="text-xs text-slate-400 mb-4">Upload a food photo (PNG, JPG, WebP, or BMP up to 4 MB).</p>

              {canWrite ? (
                <div
                  onDragEnter={onDrag}
                  onDragOver={onDrag}
                  onDragLeave={onDrag}
                  onDrop={onDrop}
                  className={`border-2 border-dashed rounded-2xl p-6 text-center transition duration-150 ${
                    dragActive ? 'border-emerald-500 bg-emerald-500/5' : 'border-slate-800 bg-slate-950 hover:border-slate-700'
                  }`}
                >
                  <input
                    type="file"
                    id="food-img-input"
                    accept="image/*"
                    onChange={onFileChange}
                    className="hidden"
                  />

                  {filePreview ? (
                    <div className="relative aspect-video w-full rounded-xl overflow-hidden mb-4 bg-slate-900 border border-slate-855">
                      <img src={filePreview} alt="Upload preview" className="object-contain w-full h-full" />
                      <button
                        type="button"
                        onClick={onClearFile}
                        className="absolute top-2 right-2 px-2.5 py-1 bg-red-600 text-xs font-bold text-white rounded-lg"
                      >
                        Remove photo
                      </button>
                    </div>
                  ) : (
                    <label htmlFor="food-img-input" className="cursor-pointer block py-8">
                      <span className="text-sm font-semibold text-white block">Drop a photo here</span>
                      <span className="text-xs text-slate-500 mt-1 block">or click to choose a file (max 4 MB)</span>
                    </label>
                  )}

                  {selectedFile && (
                    <button
                      type="button"
                      onClick={onUploadAndAnalyze}
                      disabled={isUploading}
                      className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-800 disabled:text-slate-500 text-slate-955 font-extrabold rounded-xl text-sm transition"
                    >
                      {isUploading ? 'Analyzing photo...' : 'Upload photo'}
                    </button>
                  )}
                </div>
              ) : (
                <div className="bg-slate-950 border border-slate-855 rounded-2xl p-6 text-center text-slate-500 text-xs font-medium">
                  Only staff accounts can upload item photos.
                </div>
              )}
            </div>

            <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-2">
              <h4 className="text-white font-bold text-sm">Photo history ({itemAnalyses.length})</h4>
              {itemAnalyses.length === 0 ? (
                <div className="p-12 border border-slate-855 bg-slate-955 text-slate-500 text-center text-xs rounded-2xl">
                  No photos uploaded for this item yet.
                </div>
              ) : (
                itemAnalyses.map((report) => (
                  <div key={report.id} className="bg-slate-950 border border-slate-855 rounded-2xl p-4 space-y-4">
                    <div className="flex justify-between items-start border-b border-slate-900 pb-3">
                      <div>
                        <span className="text-slate-400 text-xs font-mono">{report.filename}</span>
                        <span className="text-[10px] text-slate-500 block mt-0.5">
                          {new Date(report.analyzed_at).toLocaleString()}
                        </span>
                      </div>
                      <span className="text-sm font-black text-emerald-400">Score: {report.freshness_score}%</span>
                    </div>

                    <div className="flex flex-col md:flex-row gap-4">
                      {report.file_url &&
                        (report.file_url.startsWith('http') ||
                          report.file_url.startsWith('blob:') ||
                          report.file_url.startsWith('/')) && (
                          <div className="w-full md:w-24 aspect-square rounded-xl overflow-hidden border border-slate-900 bg-slate-900 shrink-0">
                            <img src={report.file_url} alt="Uploaded food photo" className="object-cover w-full h-full" />
                          </div>
                        )}

                      <div className="flex-1 space-y-2">
                        <div>
                          <div className="flex justify-between text-[11px] mb-1">
                            <span className="text-slate-400">Color degradation</span>
                            <span className="text-white font-mono">{(report.color_degradation * 100).toFixed(0)}%</span>
                          </div>
                          <div className="w-full h-1 bg-slate-900 rounded-full overflow-hidden">
                            <div className="h-full bg-amber-500" style={{ width: `${report.color_degradation * 100}%` }} />
                          </div>
                        </div>
                        <div>
                          <div className="flex justify-between text-[11px] mb-1">
                            <span className="text-slate-400">Surface roughness</span>
                            <span className="text-white font-mono">{(report.texture_roughness * 100).toFixed(0)}%</span>
                          </div>
                          <div className="w-full h-1 bg-slate-900 rounded-full overflow-hidden">
                            <div className="h-full bg-indigo-500" style={{ width: `${report.texture_roughness * 100}%` }} />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center text-[10px]">
                      <div
                        className={`py-1 rounded border ${
                          report.is_rule_based_estimate || report.mold_detection_supported === false
                            ? 'bg-amber-500/10 border-amber-500/20 text-amber-300'
                            : report.mold_detected
                            ? 'bg-rose-500/10 border-rose-500/20 text-rose-400'
                            : 'bg-slate-900 border-slate-900 text-slate-500'
                        }`}
                      >
                        Mold:{' '}
                        {report.is_rule_based_estimate || report.mold_detection_supported === false
                          ? 'Not supported'
                          : report.mold_detected
                          ? 'Yes'
                          : 'No'}
                      </div>
                      <div
                        className={`py-1 rounded border ${
                          report.bruising_detected
                            ? 'bg-amber-500/10 border-amber-500/20 text-amber-500'
                            : 'bg-slate-900 border-slate-900 text-slate-500'
                        }`}
                      >
                        Bruise: {report.bruising_detected ? 'Yes' : 'No'}
                      </div>
                      <div
                        className={`py-1 rounded border ${
                          report.damage_detected
                            ? 'bg-orange-500/10 border-orange-500/20 text-orange-400'
                            : 'bg-slate-900 border-slate-900 text-slate-500'
                        }`}
                      >
                        Damage: {report.damage_detected ? 'Yes' : 'No'}
                      </div>
                    </div>

                    {(report.is_rule_based_estimate || report.mold_detection_supported === false) && (
                      <div className="rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                        {report.analysis_disclaimer ||
                          'Rule-based color and texture estimate (demo mode). Does not detect mold and is not a food safety check.'}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
