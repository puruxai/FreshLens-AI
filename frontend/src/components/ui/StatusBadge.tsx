'use client';

import React from 'react';

export type FoodStatusKind = 'fresh' | 'soon' | 'spoiled';

export interface StatusBadgeProps {
  status: FoodStatusKind;
  label?: string;
}

const DEFAULT_LABELS: Record<FoodStatusKind, string> = {
  fresh: 'Fresh',
  soon: 'Use soon',
  spoiled: 'Past date',
};

const DOT_CLASSES: Record<FoodStatusKind, string> = {
  fresh: 'bg-fresh',
  soon: 'bg-soon',
  spoiled: 'bg-spoiled',
};

const BORDER_CLASSES: Record<FoodStatusKind, string> = {
  fresh: 'border-fresh',
  soon: 'border-soon',
  spoiled: 'border-spoiled',
};

export function StatusBadge({ status, label }: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[999px] border bg-surface px-2.5 py-0.5 text-[13px] font-medium text-ink whitespace-nowrap ${BORDER_CLASSES[status]}`}
    >
      <span className={`h-2 w-2 rounded-[999px] shrink-0 ${DOT_CLASSES[status]}`} aria-hidden="true" />
      <span>{label ?? DEFAULT_LABELS[status]}</span>
    </span>
  );
}
