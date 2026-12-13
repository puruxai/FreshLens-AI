'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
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
      <div className="min-h-screen bg-slate-950 text-slate-200 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-400">Checking session...</p>
        </div>
      </div>
    );
  }

  if (status === 'forbidden' && user) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-5">
          <h1 className="text-2xl font-bold text-white">Access Denied</h1>
          <p className="text-sm text-slate-400">
            Your account ({user.email}) has role <span className="font-mono text-slate-200">{user.role}</span>, which cannot access this page.
          </p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
            <Link
              href={getDashboardForRole(user.role)}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-sm transition"
            >
              Go to my dashboard
            </Link>
            <button
              onClick={handleLogout}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold rounded-xl text-sm transition"
            >
              Sign out
            </button>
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
