'use client';

import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ hasError = false, className = '', ...props }, ref) => {
    return (
      <input
        ref={ref}
        className={`w-full rounded-[6px] bg-surface px-3 py-2 text-[15px] text-ink placeholder:text-ink-soft border ui-transition min-h-[44px] sm:min-h-[40px] ${
          hasError ? 'border-spoiled' : 'border-line focus:border-brand'
        } ${className}`}
        {...props}
      />
    );
  }
);

Input.displayName = 'Input';
