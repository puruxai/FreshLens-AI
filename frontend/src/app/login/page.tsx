'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Spinner } from '@/components/ui/Spinner';
import {
  clearStoredToken,
  fetchCurrentUser,
  getDashboardForRole,
  setStoredToken,
} from '@/lib/auth';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setPasswordError(null);
    setFormError(null);

    if (!email.trim()) {
      setEmailError('Enter your email address.');
      return;
    }
    if (!password) {
      setPasswordError('Enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const formData = new URLSearchParams();
      formData.append('username', email.trim());
      formData.append('password', password);

      const res = await fetch('/api/v1/auth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formData.toString(),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || 'Email or password is incorrect. Check both and try again.');
      }

      const data = await res.json();
      setStoredToken(data.access_token);

      const user = await fetchCurrentUser(data.access_token);
      if (!user) {
        clearStoredToken();
        throw new Error('Account details did not load. Sign in again.');
      }

      if (nextPath && nextPath.startsWith('/dashboard')) {
        router.replace(nextPath);
      } else {
        router.replace(getDashboardForRole(user.role));
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Sign in failed. Check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-ground text-ink flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[400px] rounded-[6px] border border-line bg-surface p-6 sm:p-8 space-y-6">
        <div className="space-y-2">
          <Link href="/" className="text-[13px] font-medium text-brand hover:underline inline-block py-1">
            Back to home
          </Link>
          <h1 className="text-[22px] font-semibold text-ink">Sign in</h1>
          <p className="text-[15px] text-ink-soft">
            Sign in with your FreshLens account to open your dashboard.
          </p>
        </div>

        {formError && (
          <div role="alert" className="rounded-[6px] border border-spoiled bg-surface px-3.5 py-2.5 text-[14px] text-spoiled">
            {formError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Field label="Email" htmlFor="email" error={emailError}>
            <Input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              hasError={Boolean(emailError)}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </Field>

          <Field label="Password" htmlFor="password" error={passwordError}>
            <Input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              hasError={Boolean(passwordError)}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
            />
          </Field>

          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            loadingText="Signing in"
            className="w-full"
          >
            Sign in
          </Button>
        </form>

        <p className="text-[14px] text-ink-soft text-center">
          No account yet?{' '}
          <Link href="/register" className="text-brand hover:underline font-medium">
            Create account
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-ground text-ink flex items-center justify-center p-6">
          <Spinner label="Loading sign-in form" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
