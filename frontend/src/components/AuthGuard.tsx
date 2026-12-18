'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  AuthUser,
  UserRole,
  clearStoredToken,
  fetchCurrentUser,
  getDashboardForRole,
  getStoredToken,
} from '@/lib/auth';

interface AuthGuardProps {
  allowedRoles: UserRole[];
  children: (ctx: { user: AuthUser; token: string; logout: () => void }) => React.ReactNode;
}

export default function AuthGuard({ allowedRoles, children }: AuthGuardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [status, setStatus] = useState<'loading' | 'authorized' | 'forbidden'>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const verifySession = async () => {
      const storedToken = getStoredToken();
      if (!storedToken) {
        router.replace(`/login?next=${encodeURIComponent(pathname || '/dashboard/consumer')}`);
        return;
      }

      try {
        const currentUser = await fetchCurrentUser(storedToken);
        if (!active) return;

        if (!currentUser) {
          clearStoredToken();
          router.replace(`/login?next=${encodeURIComponent(pathname || '/dashboard/consumer')}`);
          return;
        }

        setUser(currentUser);
        setToken(storedToken);

        if (!allowedRoles.includes(currentUser.role)) {
          setStatus('forbidden');
          return;
        }

        setStatus('authorized');
      } catch {
        if (!active) return;
        clearStoredToken();
        router.replace(`/login?next=${encodeURIComponent(pathname || '/dashboard/consumer')}`);
      }
    };

    verifySession();

    return () => {
      active = false;
    };
  }, [allowedRoles, pathname, router]);

  const handleLogout = () => {
    clearStoredToken();
    router.replace('/login');
  };

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-ground text-ink flex items-center justify-center p-6">
        <div className="w-full max-w-md space-y-3">
          <p className="text-[14px] text-ink-soft">Checking session</p>
          <Skeleton rows={3} />
        </div>
      </div>
    );
  }

  if (status === 'forbidden' && user) {
    return (
      <div className="min-h-screen bg-ground text-ink flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-[6px] border border-line bg-surface p-6 space-y-4">
          <h1 className="text-[22px] font-semibold text-ink">Access denied</h1>
          <p className="text-[15px] text-ink-soft">
            Your account ({user.email}) has role {user.role}, which cannot open this page.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              href={getDashboardForRole(user.role)}
              className="inline-flex items-center justify-center rounded-[6px] bg-brand px-4 py-2 text-[15px] font-medium text-surface hover:opacity-90 ui-transition min-h-[44px] sm:min-h-[40px]"
            >
              Go to my dashboard
            </Link>
            <Button variant="secondary" onClick={handleLogout}>
              Sign out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!user || !token) {
    return null;
  }

  return <>{children({ user, token, logout: handleLogout })}</>;
}
