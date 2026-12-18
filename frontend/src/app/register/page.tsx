'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { setStoredToken } from '@/lib/auth';

export default function RegisterPage() {
  const router = useRouter();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError(null);
    setPasswordError(null);
    setConfirmError(null);
    setFormError(null);

    if (!email.trim()) {
      setEmailError('Enter your email address.');
      return;
    }
    if (password.length < 8) {
      setPasswordError('Password needs at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setConfirmError('Passwords do not match. Enter the same password again.');
      return;
    }

    setSubmitting(true);
    try {
      const regRes = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          full_name: fullName.trim() || undefined,
        }),
      });

      if (!regRes.ok) {
        const errData = await regRes.json().catch(() => ({}));
        throw new Error(errData.detail || 'Could not create account. Check your details and try again.');
      }

      const formData = new URLSearchParams();
      formData.append('username', email.trim());
      formData.append('password', password);

      const tokenRes = await fetch('/api/v1/auth/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formData.toString(),
      });

      if (!tokenRes.ok) {
        router.replace('/login');
        return;
      }

      const tokenData = await tokenRes.json();
      setStoredToken(tokenData.access_token);
      router.replace('/dashboard/consumer');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Account creation failed. Try again.');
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
          <h1 className="text-[22px] font-semibold text-ink">Create account</h1>
          <p className="text-[15px] text-ink-soft">
            New accounts start as a consumer. An administrator assigns staff roles.
          </p>
        </div>

        {formError && (
          <div role="alert" className="rounded-[6px] border border-spoiled bg-surface px-3.5 py-2.5 text-[14px] text-spoiled">
            {formError}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Field label="Full name" htmlFor="fullName">
            <Input
              id="fullName"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Alex Rivera"
            />
          </Field>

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

          <Field label="Password" htmlFor="password" hint="At least 8 characters" error={passwordError}>
            <Input
              id="password"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={password}
              hasError={Boolean(passwordError)}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 8 characters"
            />
          </Field>

          <Field label="Confirm password" htmlFor="confirmPassword" error={confirmError}>
            <Input
              id="confirmPassword"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              value={confirmPassword}
              hasError={Boolean(confirmError)}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your password"
            />
          </Field>

          <Button
            type="submit"
            variant="primary"
            loading={submitting}
            loadingText="Creating account"
            className="w-full"
          >
            Create account
          </Button>
        </form>

        <p className="text-[14px] text-ink-soft text-center">
          Already have an account?{' '}
          <Link href="/login" className="text-brand hover:underline font-medium">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
