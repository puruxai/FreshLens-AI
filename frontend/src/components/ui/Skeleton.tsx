'use client';

import React from 'react';

export interface SkeletonProps {
  rows?: number;
  className?: string;
}

export function Skeleton({ rows = 4, className = '' }: SkeletonProps) {
  return (
    <div
      className={`rounded-[6px] border border-line bg-surface p-4 space-y-3 ${className}`}
      aria-busy="true"
      aria-label="Loading content"
    >
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4">
          <div className="h-4 flex-1 rounded-[4px] bg-ground" />
          <div className="h-4 w-28 rounded-[4px] bg-ground" />
          <div className="h-4 w-20 rounded-[4px] bg-ground" />
        </div>
      ))}
    </div>
  );
}
