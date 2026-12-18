'use client';

import React from 'react';
import type { FoodStatusKind } from './StatusBadge';

export function getDaysLeft(expiryDate: string | Date): number {
  const target = typeof expiryDate === 'string' ? new Date(expiryDate) : expiryDate;
  if (Number.isNaN(target.getTime())) return 0;
  const now = new Date();
  const msPerDay = 1000 * 60 * 60 * 24;
  return Math.ceil((target.getTime() - now.getTime()) / msPerDay);
}

export function getFoodStatusFromDays(daysLeft: number, backendStatus?: string): FoodStatusKind {
  const upper = (backendStatus || '').toUpperCase();
  if (daysLeft < 0 || upper === 'SPOILED' || upper === 'REJECTED' || upper === 'QUARANTINED') {
    return 'spoiled';
  }
  if (daysLeft <= 2 || upper === 'WARNING' || upper === 'PENDING') {
    return 'soon';
  }
  return 'fresh';
}

export function formatDaysLeftLabel(daysLeft: number): string {
  if (daysLeft < 0) {
    const overdue = Math.abs(daysLeft);
    return `${overdue} ${overdue === 1 ? 'day' : 'days'} past date`;
  }
  if (daysLeft === 0) {
    return 'Use today';
  }
  return `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;
}

export interface ShelfLifeBarProps {
  daysLeft: number;
  maxDays?: number;
  status?: FoodStatusKind;
  showLabel?: boolean;
}

const SEGMENT_COLORS: Record<FoodStatusKind, string> = {
  fresh: 'bg-fresh',
  soon: 'bg-soon',
  spoiled: 'bg-spoiled',
};

export function ShelfLifeBar({
  daysLeft,
  maxDays = 14,
  status,
  showLabel = true,
}: ShelfLifeBarProps) {
  const segments = Math.max(1, Math.min(14, Math.round(maxDays)));
  const resolvedStatus = status ?? getFoodStatusFromDays(daysLeft);
  const clampedDays = Math.max(0, Math.min(segments, Math.round(daysLeft)));
  const filledCount = daysLeft < 0 ? 1 : daysLeft === 0 ? 1 : clampedDays;
  const fillClass = SEGMENT_COLORS[resolvedStatus];
  const label = formatDaysLeftLabel(daysLeft);

  return (
    <div className="flex items-center gap-3 min-w-[160px]">
      <div
        className="flex items-center gap-0.5 flex-1 min-w-[84px] max-w-[140px]"
        role="img"
        aria-label={label}
      >
        {Array.from({ length: segments }).map((_, index) => {
          const isFilled = index < filledCount;
          return (
            <span
              key={index}
              className={`h-2 flex-1 rounded-[2px] ${isFilled ? fillClass : 'bg-line'}`}
            />
          );
        })}
      </div>
      {showLabel && (
        <span className="text-[13px] font-medium text-ink tabular-nums whitespace-nowrap">
          {label}
        </span>
      )}
    </div>
  );
}
