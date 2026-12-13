'use client';

import React from 'react';
import { NotificationItemType, NotificationPrefType } from './types';

export function RetailNotificationsDrawer({
  isOpen,
  onClose,
  notifications,
  unreadNotifCount,
  notifError,
  notifPref,
  setNotifPref,
  markNotifRead,
  markAllNotifRead,
  loadNotifications,
}: {
  isOpen: boolean;
  onClose: () => void;
  notifications: NotificationItemType[];
  unreadNotifCount: number;
  notifError: string | null;
  notifPref: NotificationPrefType;
  setNotifPref: React.Dispatch<React.SetStateAction<NotificationPrefType>>;
  markNotifRead: (id: string) => void;
  markAllNotifRead: () => void;
  loadNotifications: () => void;
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/50 backdrop-blur-sm flex justify-end">
      <div className="w-full max-w-md bg-slate-900 border-l border-slate-800 p-6 flex flex-col justify-between shadow-2xl">
        <div>
          <div className="flex justify-between items-center pb-4 border-b border-slate-800 mb-6">
            <h3 className="text-lg font-black text-white">Notifications</h3>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-750 text-slate-400 hover:text-white flex items-center justify-center text-sm transition"
              aria-label="Close notifications"
            >
              x
            </button>
          </div>

          <div className="bg-slate-955 border border-slate-850 rounded-2xl p-4 mb-6 space-y-3">
            <h4 className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">Notification settings</h4>

            <label className="flex justify-between items-center text-xs">
              <span className="text-slate-300">Email alerts</span>
              <input
                type="checkbox"
                checked={notifPref.email_enabled}
                onChange={(e) => setNotifPref((prev) => ({ ...prev, email_enabled: e.target.checked }))}
                className="accent-emerald-400"
              />
            </label>

            <label className="flex justify-between items-center text-xs">
              <span className="text-slate-300">In-app alerts</span>
              <input
                type="checkbox"
                checked={notifPref.push_enabled}
                onChange={(e) => setNotifPref((prev) => ({ ...prev, push_enabled: e.target.checked }))}
                className="accent-emerald-400"
              />
            </label>

            <label className="flex justify-between items-center text-xs">
              <span className="text-slate-300">Storage alerts</span>
              <input
                type="checkbox"
                checked={notifPref.storage_alerts_enabled}
                onChange={(e) => setNotifPref((prev) => ({ ...prev, storage_alerts_enabled: e.target.checked }))}
                className="accent-emerald-400"
              />
            </label>

            <div className="pt-2 border-t border-slate-900">
              <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                <span>Minimum freshness threshold</span>
                <span>{notifPref.min_freshness_threshold}%</span>
              </div>
              <input
                type="range"
                min="10"
                max="90"
                value={notifPref.min_freshness_threshold}
                onChange={(e) =>
                  setNotifPref((prev) => ({ ...prev, min_freshness_threshold: parseFloat(e.target.value) }))
                }
                className="w-full h-1.5 bg-slate-800 rounded appearance-none cursor-pointer accent-emerald-400"
              />
            </div>
          </div>

          <div className="flex justify-between items-center mb-3">
            <span className="text-xs font-bold text-slate-400">Alerts ({unreadNotifCount} unread)</span>
            {unreadNotifCount > 0 && (
              <button
                type="button"
                onClick={markAllNotifRead}
                className="text-[10px] text-emerald-400 hover:text-emerald-300 font-bold uppercase transition"
              >
                Mark all read
              </button>
            )}
          </div>

          <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
            {notifError ? (
              <div className="py-8 px-4 rounded-xl border border-rose-500/30 bg-rose-500/10 text-center text-rose-200 text-xs">
                {notifError} Use Refresh below to try again.
              </div>
            ) : notifications.length === 0 ? (
              <div className="py-12 text-center text-slate-500 text-xs">No alerts recorded.</div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  className={`relative border-l-4 rounded-xl p-3.5 bg-slate-950 transition ${
                    n.is_read
                      ? 'border-slate-800 opacity-60'
                      : n.type === 'spoilage'
                      ? 'border-rose-500 bg-rose-950/5'
                      : n.type === 'storage'
                      ? 'border-amber-500 bg-amber-950/5'
                      : n.type === 'shelf-life'
                      ? 'border-indigo-500 bg-indigo-950/5'
                      : 'border-emerald-400 bg-emerald-950/5'
                  }`}
                >
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <h4 className="font-extrabold text-xs text-white leading-tight">{n.title}</h4>
                      <p className="text-[11px] text-slate-400 mt-1 leading-normal">{n.message}</p>
                    </div>
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => markNotifRead(n.id)}
                        className="text-[9px] text-slate-500 hover:text-white shrink-0 font-bold transition uppercase"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                  <span className="text-[8px] text-slate-600 block mt-2.5 font-mono">
                    {new Date(n.created_at).toLocaleString()}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="pt-4 border-t border-slate-800 flex justify-between items-center text-[10px] text-slate-500 font-mono">
          <span>Checks every 10s</span>
          <button type="button" onClick={loadNotifications} className="hover:text-white transition font-bold">
            Refresh alerts
          </button>
        </div>
      </div>
    </div>
  );
}
