'use client';

import React from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

export interface DataTableColumn<T> {
  key: string;
  header: string;
  sortable?: boolean;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  sortKey?: string;
  sortDir?: 'asc' | 'desc';
  onSort?: (key: string) => void;
  onRowClick?: (row: T) => void;
  maxHeightClass?: string;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  sortKey,
  sortDir = 'asc',
  onSort,
  onRowClick,
  maxHeightClass = '',
}: DataTableProps<T>) {
  return (
    <div className="rounded-[6px] border border-line bg-surface overflow-hidden">
      <div className={`overflow-x-auto ${maxHeightClass}`}>
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-surface border-b border-line">
            <tr className="h-11">
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                const alignClass = col.align === 'right' ? 'text-right' : 'text-left';
                return (
                  <th
                    key={col.key}
                    scope="col"
                    className={`px-3 text-[13px] font-semibold text-ink-soft whitespace-nowrap ${alignClass}`}
                  >
                    {col.sortable && onSort ? (
                      <button
                        type="button"
                        onClick={() => onSort(col.key)}
                        className="inline-flex items-center gap-1.5 text-ink-soft hover:text-ink ui-transition cursor-pointer min-h-[32px]"
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp size={16} aria-hidden="true" />
                          ) : (
                            <ArrowDown size={16} aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown size={16} aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                className={`h-11 text-[15px] text-ink tabular-nums ${
                  onRowClick ? 'hover:bg-ground cursor-pointer ui-transition' : ''
                }`}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-3 py-2 align-middle ${
                      col.align === 'right' ? 'text-right' : 'text-left'
                    }`}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
