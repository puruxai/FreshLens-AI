'use client';

import React from 'react';
import { Loader2 } from 'lucide-react';

export interface SpinnerProps {
  size?: 16 | 20;
  label?: string;
}

export function Spinner({ size = 16, label = 'Loading' }: SpinnerProps) {
  return (
    <span className="inline-flex items-center gap-2 text-[13px] text-ink-soft" role="status">
      <Loader2 size={size} className="animate-spin text-brand shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
