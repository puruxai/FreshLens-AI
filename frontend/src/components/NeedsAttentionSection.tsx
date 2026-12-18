'use client';

import React from 'react';
import { ShelfLifeBar, getDaysLeft, getFoodStatusFromDays } from '@/components/ui/ShelfLifeBar';
import { Skeleton } from '@/components/ui/Skeleton';
import { StatusBadge } from '@/components/ui/StatusBadge';

export interface AttentionItem {
  id: string;
  name: string;
  expiry_date: string;
  status: string;
  storage_location?: string | null;
}

export function NeedsAttentionSection({
  items,
  loading,
  emptyText,
  onSelect,
}: {
  items: AttentionItem[];
  loading?: boolean;
  emptyText: string;
  onSelect?: (id: string) => void;
}) {
  const attentionItems = [...items]
    .filter((it) => getDaysLeft(it.expiry_date) <= 2)
    .sort((a, b) => getDaysLeft(a.expiry_date) - getDaysLeft(b.expiry_date));

  return (
    <section className="space-y-3">
      <h2 className="text-[17px] font-semibold text-ink">Needs attention today</h2>
      {loading ? (
        <Skeleton rows={2} />
      ) : attentionItems.length === 0 ? (
        <div className="rounded-[6px] border border-line bg-surface px-4 py-3 text-[15px] text-ink-soft">
          {emptyText}
        </div>
      ) : (
        <div className="rounded-[6px] border border-line bg-surface divide-y divide-line">
          {attentionItems.map((it) => {
            const d = getDaysLeft(it.expiry_date);
            const st = getFoodStatusFromDays(d, it.status);
            return (
              <div
                key={it.id}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <StatusBadge status={st} />
                  {onSelect ? (
                    <button
                      type="button"
                      onClick={() => onSelect(it.id)}
                      className="text-left hover:underline cursor-pointer"
                    >
                      <p className="text-[15px] font-medium text-ink">{it.name}</p>
                      <p className="text-[13px] text-ink-soft">{it.storage_location || 'Unassigned'}</p>
                    </button>
                  ) : (
                    <div>
                      <p className="text-[15px] font-medium text-ink">{it.name}</p>
                      <p className="text-[13px] text-ink-soft">{it.storage_location || 'Unassigned'}</p>
                    </div>
                  )}
                </div>
                <ShelfLifeBar daysLeft={d} status={st} />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
