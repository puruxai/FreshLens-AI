'use client';

import React from 'react';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ hasError = false, className = '', children, ...props }, ref) => {
    return (
      <select
        ref={ref}
        className={`w-full rounded-[6px] bg-surface px-3 py-2 text-[15px] text-ink border ui-transition min-h-[44px] sm:min-h-[40px] ${
          hasError ? 'border-spoiled' : 'border-line focus:border-brand'
        } ${className}`}
        {...props}
      >
        {children}
      </select>
    );
  }
);

Select.displayName = 'Select';
