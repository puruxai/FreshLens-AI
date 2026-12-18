'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/Skeleton';

export interface NotificationEntry {
  id: string;
  user_id: string | null;
  role: string | null;
  title: string;
  message: string;
  type: string;
  is_read: boolean;
  created_at: string;
}

export function useNotifications(token: string) {
  const [notifications, setNotifications] = useState<NotificationEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadNotifications = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/notification/', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error('Notifications did not load.');
      }
      const data: NotificationEntry[] = await res.json();
      setNotifications(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Notifications did not load. Check your connection and try again.'
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void loadNotifications();
    });
    return () => {
      active = false;
    };
  }, [loadNotifications]);

  const markAsRead = async (id: string) => {
    await fetch(`/api/v1/notification/${id}/read`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}` },
    });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
  };

  const markAllRead = async () => {
    await fetch('/api/v1/notification/read-all', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return {
    notifications,
    loading,
    error,
    unreadCount,
    loadNotifications,
    markAsRead,
    markAllRead,
  };
}

export function NotificationsDrawer({
  open,
  onClose,
  notifications,
  loading,
  error,
  onRetry,
  onMarkRead,
  onMarkAllRead,
}: {
  open: boolean;
  onClose: () => void;
  notifications: NotificationEntry[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
}) {
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="Notifications"
      subtitle={unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
    >
      <div className="space-y-4">
        {unreadCount > 0 && (
          <div className="flex justify-end">
            <Button variant="secondary" size="sm" onClick={onMarkAllRead}>
              Mark all read
            </Button>
          </div>
        )}

        {loading ? (
          <Skeleton rows={4} />
        ) : error ? (
          <div className="rounded-[6px] border border-spoiled bg-surface p-4 space-y-3">
            <p className="text-[14px] text-spoiled">{error}</p>
            <Button variant="secondary" size="sm" onClick={onRetry}>
              Try again
            </Button>
          </div>
        ) : notifications.length === 0 ? (
          <EmptyState
            title="No notifications"
            description="Expiry warnings and inspection alerts will appear here."
          />
        ) : (
          <div className="divide-y divide-line border border-line rounded-[6px] bg-surface">
            {notifications.map((n) => (
              <div key={n.id} className="p-3.5 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <p className={`text-[14px] ${n.is_read ? 'text-ink-soft' : 'font-semibold text-ink'}`}>
                    {n.title}
                  </p>
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={() => onMarkRead(n.id)}
                      className="text-[13px] font-medium text-brand hover:underline shrink-0 cursor-pointer"
                    >
                      Mark read
                    </button>
                  )}
                </div>
                <p className="text-[13px] text-ink-soft">{n.message}</p>
                <p className="text-[12px] text-ink-soft tabular-nums">
                  {new Date(n.created_at).toLocaleString()}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </Drawer>
  );
}
