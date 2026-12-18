'use client';

import React from 'react';

export interface PageHeaderProps {
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export function PageHeader({ title, description, action }: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between pb-5 border-b border-line">
      <div className="space-y-1 max-w-[65ch]">
        <h1 className="text-[22px] sm:text-[30px] font-semibold text-ink">{title}</h1>
        {description && <p className="text-[15px] text-ink-soft">{description}</p>}
      </div>
      {action && <div className="flex flex-wrap items-center gap-2 shrink-0">{action}</div>}
    </div>
  );
}
