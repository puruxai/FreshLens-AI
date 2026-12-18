'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, LogOut, Menu, X } from 'lucide-react';
import { AuthUser } from '@/lib/auth';

export interface NavItem {
  label: string;
  href: string;
}

export interface AppShellProps {
  user: AuthUser;
  onLogout: () => void;
  navItems: NavItem[];
  variant?: 'sidebar' | 'topbar';
  unreadCount?: number;
  onOpenNotifications?: () => void;
  children: React.ReactNode;
}

function formatRoleLabel(role: string): string {
  return role
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function AppShell({
  user,
  onLogout,
  navItems,
  variant = 'sidebar',
  unreadCount = 0,
  onOpenNotifications,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const displayName = user.full_name || user.email;
  const roleLabel = formatRoleLabel(user.role);

  if (variant === 'topbar') {
    return (
      <div className="min-h-screen bg-ground text-ink flex flex-col">
        <header className="border-b border-line bg-surface">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 sm:px-6 min-h-[60px]">
            <div className="flex items-center gap-6">
              <Link href="/" className="text-[17px] font-semibold text-ink">
                FreshLens
              </Link>
              <nav aria-label="Main navigation" className="hidden sm:flex items-center gap-2">
                {navItems.map((item) => {
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`rounded-[6px] px-3 py-1.5 text-[14px] ui-transition ${
                        active
                          ? 'bg-ground text-ink font-medium'
                          : 'text-ink-soft hover:text-ink hover:bg-ground'
                      }`}
                    >
                      {item.label}
                    </Link>
                  );
                })}
              </nav>
            </div>

            <div className="flex items-center gap-2">
              {onOpenNotifications && (
                <button
                  type="button"
                  onClick={onOpenNotifications}
                  aria-label="Open notifications"
                  className="relative inline-flex items-center gap-1.5 rounded-[6px] border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-ink hover:bg-ground ui-transition min-h-[44px] sm:min-h-[36px] cursor-pointer"
                >
                  <Bell size={16} aria-hidden="true" />
                  <span className="hidden sm:inline">Notifications</span>
                  {unreadCount > 0 && (
                    <span className="rounded-[999px] bg-brand px-1.5 py-0.5 text-[12px] leading-none text-surface tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </button>
              )}

              <span className="hidden md:inline text-[13px] text-ink-soft px-2">
                {displayName}
              </span>

              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-ink hover:bg-ground ui-transition min-h-[44px] sm:min-h-[36px] cursor-pointer"
              >
                <LogOut size={16} aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-6 sm:py-8">
          {children}
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-ground text-ink flex flex-col lg:flex-row">
      {/* Desktop sidebar (220px) */}
      <aside className="hidden lg:flex lg:w-[220px] lg:shrink-0 lg:flex-col border-r border-line bg-surface">
        <div className="px-4 py-5 border-b border-line">
          <Link href="/" className="text-[17px] font-semibold text-ink">
            FreshLens
          </Link>
        </div>

        <nav aria-label="Dashboard navigation" className="flex-1 px-3 py-4 space-y-1">
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`block rounded-[6px] px-3 py-2 text-[14px] ui-transition ${
                  active
                    ? 'bg-ground text-ink font-semibold border border-line'
                    : 'text-ink-soft hover:text-ink hover:bg-ground'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-line p-4 space-y-3">
          <div>
            <p className="text-[14px] font-medium text-ink truncate">{displayName}</p>
            <p className="text-[13px] text-ink-soft">{roleLabel}</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full inline-flex items-center justify-center gap-2 rounded-[6px] border border-line bg-surface px-3 py-2 text-[13px] font-medium text-ink hover:bg-ground ui-transition cursor-pointer"
          >
            <LogOut size={16} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top bar (mobile nav toggle + notifications) */}
        <header className="border-b border-line bg-surface px-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="lg:hidden inline-flex h-11 w-11 items-center justify-center rounded-[6px] border border-line bg-surface text-ink hover:bg-ground ui-transition cursor-pointer"
            >
              <Menu size={20} aria-hidden="true" />
            </button>
            <Link href="/" className="lg:hidden text-[17px] font-semibold text-ink">
              FreshLens
            </Link>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                aria-label="Open notifications"
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-line bg-surface px-3 py-1.5 text-[13px] font-medium text-ink hover:bg-ground ui-transition min-h-[44px] sm:min-h-[36px] cursor-pointer"
              >
                <Bell size={16} aria-hidden="true" />
                <span>Notifications</span>
                {unreadCount > 0 && (
                  <span className="rounded-[999px] bg-brand px-1.5 py-0.5 text-[12px] leading-none text-surface tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 py-6 sm:py-8 max-w-6xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile navigation drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-ink/35 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="w-[260px] max-w-[85vw] h-full bg-surface border-r border-line modal-shadow flex flex-col">
            <div className="flex items-center justify-between px-4 py-4 border-b border-line">
              <span className="text-[17px] font-semibold text-ink">FreshLens</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="inline-flex h-11 w-11 items-center justify-center rounded-[6px] text-ink-soft hover:text-ink hover:bg-ground ui-transition cursor-pointer"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Mobile navigation" className="flex-1 px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`block rounded-[6px] px-3 py-2.5 text-[15px] min-h-[44px] ui-transition ${
                      active
                        ? 'bg-ground text-ink font-semibold border border-line'
                        : 'text-ink-soft hover:text-ink hover:bg-ground'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-line p-4 space-y-3">
              <div>
                <p className="text-[14px] font-medium text-ink truncate">{displayName}</p>
                <p className="text-[13px] text-ink-soft">{roleLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onLogout();
                }}
                className="w-full inline-flex items-center justify-center gap-2 rounded-[6px] border border-line bg-surface px-3 py-2 text-[14px] font-medium text-ink hover:bg-ground min-h-[44px] ui-transition cursor-pointer"
              >
                <LogOut size={16} aria-hidden="true" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
