'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import AuthGuard from '@/components/AuthGuard';
import { AuthUser } from '@/lib/auth';

// Allowed Categories matching backend database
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

// Allowed Storage Locations
const LOCATIONS = [
  'Cold Storage Room 1',
  'Deep Freezer Unit 3',
  'Dry Storage Hall A',
  'Pantry Shelf B',
  'Counter Basket',
];

interface ReportItemType {
  id: string;
  name: string;
  category: string;
  storage_location: string;
  entry_date: string;
  expiry_date: string;
  quantity: number;
  unit: string;
  freshness_score: number;
  remaining_shelf_life_days: number;
  status: string;
}

interface ReportStats {
  total_items: number;
  average_freshness_score: number;
  fresh_percentage: number;
  distribution: {
    Spoiled: number;
    [key: string]: number;
  };
  average_remaining_days: number;
  shelf_life_warnings: number;
  fefo_overruns: number;
  average_visual_condition: number;
  potential_mold_alerts: number;
  critical_quality_warnings: number;
  potential_waste_qty: number;
  use_soon_count: number;
  risk_items_count: number;
  storage_compliance_rate: number;
  non_compliant_count: number;
  ideal_rate_achieved: boolean;
}

interface ReportData {
  report_title: string;
  generated_at: string;
  generated_by: string;
  filters_applied: {
    start_date?: string | null;
    end_date?: string | null;
    category?: string | null;
    storage_location?: string | null;
  };
  summary_stats: ReportStats;
  items: ReportItemType[];
}

export default function ReportsPageRoute() {
  return (
    <AuthGuard allowedRoles={['ADMIN', 'RETAIL_MANAGER', 'WAREHOUSE_OPERATOR', 'QUALITY_INSPECTOR']}>
      {({ user, token, logout }) => (
        <ReportsPage user={user} authToken={token} logout={logout} />
      )}
    </AuthGuard>
  );
}

function ReportsPage({
  user,
  authToken,
  logout,
}: {
  user: AuthUser;
  authToken: string;
  logout: () => void;
}) {
  const [reportType, setReportType] = useState('freshness');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedLocation, setSelectedLocation] = useState('All');

  // Preview data state
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reportData, setReportData] = useState<ReportData | null>(null);

  const fetchReportPreview = useCallback(async () => {
    setLoading(true);
    setError(null);

    const params = new URLSearchParams({
      report_type: reportType,
    });
    if (startDate) params.append('start_date', startDate);
    if (endDate) params.append('end_date', endDate);
    if (selectedCategory !== 'All') params.append('category', selectedCategory);
    if (selectedLocation !== 'All') params.append('storage_location', selectedLocation);

    try {
      const res = await fetch(`/api/v1/report/preview?${params.toString()}`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
        },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Could not load report preview.');
      }
      const data: ReportData = await res.json();
      setReportData(data);
    } catch (err) {
      setReportData(null);
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load report preview. Please try again.'
      );
    } finally {
      setLoading(false);
    }
  }, [authToken, endDate, reportType, selectedCategory, selectedLocation, startDate]);

  // Generate initial preview on mount
  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) {
        void fetchReportPreview();
      }
    });
    return () => {
      active = false;
    };
  }, [fetchReportPreview]);

  const handleExport = async (format: 'pdf' | 'excel') => {
    const params = new URLSearchParams({
      report_type: reportType,
      format,
    });
    if (startDate) params.append('start_date', startDate);
    if (endDate) params.append('end_date', endDate);
    if (selectedCategory !== 'All') params.append('category', selectedCategory);
    if (selectedLocation !== 'All') params.append('storage_location', selectedLocation);

    const res = await fetch(`/api/v1/report/export?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${authToken}`,
      },
    });
    if (!res.ok) {
      alert('Failed to export report. Please try again.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `freshlens_${reportType}_report.${format === 'pdf' ? 'pdf' : 'xlsx'}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen bg-slate-955 text-slate-100 p-6 selection:bg-emerald-500 selection:text-slate-950">
      {/* Header Bar */}
      <header className="flex flex-col md:flex-row justify-between items-start md:items-center mb-8 pb-6 border-b border-slate-900 gap-4">
        <div>
          <span className="text-emerald-400 text-xs font-semibold uppercase tracking-wider">
            Signed in as {user.email} ({user.role})
          </span>
          <h1 className="text-3xl font-black tracking-tight text-white mt-1">Analytics Report Hub</h1>
          <p className="text-slate-400 mt-1 text-sm">
            Generate, preview, and export visual freshness indexes, shelf-life forecasts, and storage climate compliance logs.
          </p>
        </div>
        <div className="flex gap-3">
          <Link href="/dashboard/retail" className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-sm transition font-medium">
            🏪 Retail Portal
          </Link>
          <Link href="/dashboard/warehouse" className="px-4 py-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-xl text-sm transition font-medium">
            🏭 Warehouse Portal
          </Link>
          <button
            onClick={logout}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-xl text-sm transition font-semibold"
          >
            Sign out
          </button>
        </div>
      </header>

      {/* Main Workspace Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
        
        {/* Sidebar Filters */}
        <div className="lg:col-span-1 bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-6">
          <div>
            <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">Report Filters</h3>
            
            <div className="space-y-4">
              {/* Report Type */}
              <div>
                <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Report Type</label>
                <select
                  value={reportType}
                  onChange={e => setReportType(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="freshness">Freshness Report</option>
                  <option value="shelf-life">Shelf-Life Predictor</option>
                  <option value="quality">Visual Quality Logs</option>
                  <option value="waste">Waste Reduction Analytics</option>
                  <option value="storage">Storage Zone Compliance</option>
                </select>
              </div>

              {/* Start Date */}
              <div>
                <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Start Entry Date</label>
                <input
                  type="date"
                  value={startDate}
                  onChange={e => setStartDate(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* End Date */}
              <div>
                <label className="text-xs font-bold uppercase text-slate-400 block mb-1">End Entry Date</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={e => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Category */}
              <div>
                <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Category</label>
                <select
                  value={selectedCategory}
                  onChange={e => setSelectedCategory(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="All">All Categories</option>
                  {CATEGORIES.map(cat => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
              </div>

              {/* Location */}
              <div>
                <label className="text-xs font-bold uppercase text-slate-400 block mb-1">Storage Location</label>
                <select
                  value={selectedLocation}
                  onChange={e => setSelectedLocation(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white focus:outline-none focus:border-emerald-500"
                >
                  <option value="All">All Locations</option>
                  {LOCATIONS.map(loc => (
                    <option key={loc} value={loc}>{loc}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <button
            onClick={fetchReportPreview}
            className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-600 rounded-xl text-slate-950 font-bold text-sm shadow-lg shadow-emerald-500/20 transition duration-150"
          >
            Generate Preview
          </button>
        </div>

        {/* Content Pane */}
        <div className="lg:col-span-3 space-y-6">
          {error ? (
            <div className="bg-rose-500/10 border border-rose-500/30 rounded-3xl p-8 text-center space-y-4">
              <p className="text-sm text-rose-300">{error}</p>
              <button
                type="button"
                onClick={fetchReportPreview}
                className="px-4 py-2 bg-rose-500/20 hover:bg-rose-500/30 rounded-xl text-xs font-semibold text-rose-200"
              >
                Retry
              </button>
            </div>
          ) : loading ? (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-16 text-center text-slate-400">
              <p>Loading report preview...</p>
            </div>
          ) : reportData && reportData.items && reportData.items.length > 0 ? (
            <>
              {/* Export Controls Toolbar */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row justify-between items-center gap-4">
                <div>
                  <h3 className="font-bold text-white text-sm">Report Preview: {reportType.toUpperCase()}</h3>
                  <span className="text-[10px] text-slate-500 font-mono block mt-0.5">
                    Generated: {new Date(reportData.generated_at).toLocaleString()}
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleExport('pdf')}
                    className="px-4 py-1.5 bg-slate-850 hover:bg-slate-800 border border-slate-700 rounded-lg text-xs font-semibold transition text-slate-200"
                  >
                    📄 Export PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('excel')}
                    className="px-4 py-1.5 bg-emerald-500 hover:bg-emerald-600 rounded-lg text-xs font-bold text-slate-950 transition"
                  >
                    📊 Export Excel
                  </button>
                </div>
              </div>

              {/* Summary Stats Cards */}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                {reportType === 'freshness' && (
                  <>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Total Items</span>
                      <p className="text-3xl font-black text-white font-mono">{reportData.summary_stats.total_items}</p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Avg. Freshness</span>
                      <p className="text-3xl font-black text-emerald-400 font-mono">{reportData.summary_stats.average_freshness_score}%</p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Fresh/Good Ratio</span>
                      <p className="text-3xl font-black text-emerald-400 font-mono">{reportData.summary_stats.fresh_percentage}%</p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Spoiled count</span>
                      <p className={`text-3xl font-black font-mono ${reportData.summary_stats.distribution.Spoiled > 0 ? 'text-rose-400' : 'text-slate-400'}`}>
                        {reportData.summary_stats.distribution.Spoiled}
                      </p>
                    </div>
                  </>
                )}

                {reportType === 'shelf-life' && (
                  <>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Total Items</span>
                      <p className="text-3xl font-black text-white font-mono">{reportData.summary_stats.total_items}</p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Avg. Shelf Life</span>
                      <p className="text-3xl font-black text-emerald-400 font-mono">{reportData.summary_stats.average_remaining_days} days</p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Expiry Warnings</span>
                      <p className={`text-3xl font-black font-mono ${reportData.summary_stats.shelf_life_warnings > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                        {reportData.summary_stats.shelf_life_warnings}
                      </p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">FEFO Overruns</span>
                      <p className={`text-3xl font-black font-mono ${reportData.summary_stats.fefo_overruns > 0 ? 'text-indigo-400' : 'text-slate-400'}`}>
                        {reportData.summary_stats.fefo_overruns}
                      </p>
                    </div>
                  </>
                )}

                {reportType === 'quality' && (
                  <>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Total Items</span>
                      <p className="text-3xl font-black text-white font-mono">{reportData.summary_stats.total_items}</p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Avg. Visual Score</span>
                      <p className="text-3xl font-black text-emerald-400 font-mono">{reportData.summary_stats.average_visual_condition}%</p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Mold Alerts</span>
                      <p className={`text-3xl font-black font-mono ${reportData.summary_stats.potential_mold_alerts > 0 ? 'text-rose-400' : 'text-slate-400'}`}>
                        {reportData.summary_stats.potential_mold_alerts}
                      </p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Quality Warns</span>
                      <p className={`text-3xl font-black font-mono ${reportData.summary_stats.critical_quality_warnings > 0 ? 'text-orange-400' : 'text-slate-400'}`}>
                        {reportData.summary_stats.critical_quality_warnings}
                      </p>
                    </div>
                  </>
                )}

                {reportType === 'waste' && (
                  <>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Total Items</span>
                      <p className="text-3xl font-black text-white font-mono">{reportData.summary_stats.total_items}</p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Potential Waste</span>
                      <p className={`text-3xl font-black font-mono ${reportData.summary_stats.potential_waste_qty > 0 ? 'text-rose-400 font-black' : 'text-slate-400'}`}>
                        {reportData.summary_stats.potential_waste_qty} units
                      </p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Use Soon Counts</span>
                      <p className={`text-3xl font-black font-mono ${reportData.summary_stats.use_soon_count > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                        {reportData.summary_stats.use_soon_count}
                      </p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Risk Items</span>
                      <p className={`text-3xl font-black font-mono ${reportData.summary_stats.risk_items_count > 0 ? 'text-orange-400' : 'text-slate-400'}`}>
                        {reportData.summary_stats.risk_items_count}
                      </p>
                    </div>
                  </>
                )}

                {reportType === 'storage' && (
                  <>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Total Items</span>
                      <p className="text-3xl font-black text-white font-mono">{reportData.summary_stats.total_items}</p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Compliance Rate</span>
                      <p className="text-3xl font-black text-emerald-400 font-mono">{reportData.summary_stats.storage_compliance_rate}%</p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Non-Compliant</span>
                      <p className={`text-3xl font-black font-mono ${reportData.summary_stats.non_compliant_count > 0 ? 'text-rose-400' : 'text-slate-400'}`}>
                        {reportData.summary_stats.non_compliant_count}
                      </p>
                    </div>
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 text-center">
                      <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">Target Met</span>
                      <p className="text-3xl font-black font-mono text-emerald-400">
                        {reportData.summary_stats.ideal_rate_achieved ? 'YES' : 'NO'}
                      </p>
                    </div>
                  </>
                )}
              </div>

              {/* Data Table */}
              <div className="bg-slate-900 border border-slate-800 rounded-3xl p-6">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-xs font-bold text-slate-400">
                        <th className="pb-3">Item Name</th>
                        <th className="pb-3">Category</th>
                        <th className="pb-3">Location</th>
                        <th className="pb-3 text-right">Quantity</th>
                        <th className="pb-3 text-right">Freshness</th>
                        <th className="pb-3 text-right">Remaining Life</th>
                        <th className="pb-3 pl-6">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-850">
                      {reportData.items.map((item: ReportItemType) => (
                        <tr key={item.id} className="text-xs text-slate-300 hover:bg-slate-850/30 transition">
                          <td className="py-3 font-semibold text-white">{item.name}</td>
                          <td className="py-3">{item.category}</td>
                          <td className="py-3">{item.storage_location}</td>
                          <td className="py-3 text-right font-mono">{item.quantity} {item.unit}</td>
                          <td className="py-3 text-right font-mono font-bold text-slate-100">{item.freshness_score}%</td>
                          <td className="py-3 text-right font-mono">{item.remaining_shelf_life_days} days</td>
                          <td className="py-3 pl-6">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                              item.status === 'Fresh' || item.status === 'Good' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' :
                              item.status === 'Acceptable' ? 'bg-amber-500/10 text-amber-500 border-amber-500/20' :
                              'bg-rose-500/10 text-rose-400 border-rose-500/20'
                            }`}>
                              {item.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-16 text-center text-slate-400">
              No preview data matches current filters.
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
