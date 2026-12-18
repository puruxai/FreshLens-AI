'use client';

import React from 'react';
import { NotificationEntry, NotificationsDrawer } from '@/components/NotificationsDrawer';

export function RetailNotificationsDrawer({
  isOpen,
  notifications,
  loading,
  error,
  onRetry,
  onClose,
  onMarkAsRead,
  onMarkAllRead,
}: {
  isOpen: boolean;
  notifications: NotificationEntry[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onClose: () => void;
  onMarkAsRead: (id: string) => void;
  onMarkAllRead: () => void;
}) {
  return (
    <NotificationsDrawer
      open={isOpen}
      onClose={onClose}
      notifications={notifications}
      loading={loading}
      error={error}
      onRetry={onRetry}
      onMarkRead={onMarkAsRead}
      onMarkAllRead={onMarkAllRead}
    />
  );
}
