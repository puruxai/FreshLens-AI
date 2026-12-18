'use client';

import React from 'react';
import Link from 'next/link';
import { ShelfLifeBar } from '@/components/ui/ShelfLifeBar';
import { StatusBadge } from '@/components/ui/StatusBadge';

const EXAMPLE_ITEMS = [
  { name: 'Yogurt', daysLeft: 0, status: 'soon' as const },
  { name: 'Chicken breast', daysLeft: 3, status: 'fresh' as const },
  { name: 'Spinach', daysLeft: 6, status: 'fresh' as const },
];

const AUDIENCE_ITEMS = [
  { title: 'Home kitchens', detail: 'Track groceries and check questionable items.' },
  { title: 'Retail stores', detail: 'Spot stock that needs to move today.' },
  { title: 'Warehouses', detail: 'Record cold-room temperatures and lot dates.' },
  { title: 'Quality inspectors', detail: 'Log lot checks and pass or reject decisions.' },
];

export default function HomePortal() {
  return (
    <div className="min-h-screen bg-ground text-ink flex flex-col">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 min-h-[64px]">
          <Link href="/" className="text-[17px] font-semibold text-ink">
            FreshLens
          </Link>
          <div className="flex items-center gap-4">
            <Link
              href="/login"
              className="text-[15px] font-medium text-ink-soft hover:text-ink ui-transition py-2"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="inline-flex items-center justify-center rounded-[6px] bg-brand px-4 py-2 text-[15px] font-medium text-surface hover:opacity-90 ui-transition min-h-[44px] sm:min-h-[38px]"
            >
              Create account
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-10 sm:py-16 space-y-12">
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
          <div className="lg:col-span-7 space-y-5">
            <h1 className="text-[30px] sm:text-[44px] font-semibold text-ink max-w-[18ch]">
              Know which food to use first.
            </h1>
            <p className="text-[17px] text-ink-soft max-w-[54ch]">
              Log what you store, photograph what you are unsure about, and get a freshness check.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/register"
                className="inline-flex items-center justify-center rounded-[6px] bg-brand px-5 py-2.5 text-[15px] font-medium text-surface hover:opacity-90 ui-transition min-h-[44px]"
              >
                Create account
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center justify-center rounded-[6px] border border-line bg-surface px-5 py-2.5 text-[15px] font-medium text-ink hover:bg-ground ui-transition min-h-[44px]"
              >
                Sign in
              </Link>
            </div>
            <p className="text-[13px] text-ink-soft max-w-[60ch] pt-1">
              Photo checks are estimates from the picture. They cannot detect mold or tell you food is safe to eat.
            </p>
          </div>

          <div className="lg:col-span-5 rounded-[6px] border border-line bg-surface p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h2 className="text-[17px] font-semibold text-ink">Example list</h2>
              <span className="text-[13px] text-ink-soft">Sorted by days left</span>
            </div>

            <div className="divide-y divide-line">
              {EXAMPLE_ITEMS.map((item) => (
                <div key={item.name} className="py-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[15px] font-medium text-ink">{item.name}</span>
                    <StatusBadge status={item.status} />
                  </div>
                  <ShelfLifeBar daysLeft={item.daysLeft} status={item.status} />
                </div>
              ))}
            </div>

            <p className="text-[13px] text-ink-soft border-t border-line pt-3">
              This list is example data. Sign in to view your own items.
            </p>
          </div>
        </section>

        <section className="border-t border-line pt-8">
          <h2 className="text-[15px] font-semibold text-ink mb-4">Who it is for</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {AUDIENCE_ITEMS.map((item) => (
              <div key={item.title} className="space-y-1">
                <p className="text-[15px] font-medium text-ink">{item.title}</p>
                <p className="text-[13px] text-ink-soft">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 py-4 text-[13px] text-ink-soft">
          <span>FreshLens</span>
          <div className="flex items-center gap-6">
            <a
              href="/docs"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-ink ui-transition py-1"
            >
              API docs
            </a>
            <a
              href="/health"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-ink ui-transition py-1"
            >
              System status
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
