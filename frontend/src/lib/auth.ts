export type UserRole =
  | 'ADMIN'
  | 'CONSUMER'
  | 'RETAIL_MANAGER'
  | 'WAREHOUSE_OPERATOR'
  | 'QUALITY_INSPECTOR';

export interface AuthUser {
  id: string;
  email: string;
  full_name: string | null;
  role: UserRole;
  is_active: boolean;
}

const TOKEN_STORAGE_KEY = 'token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(TOKEN_STORAGE_KEY, token);
}

export function clearStoredToken(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(TOKEN_STORAGE_KEY);
}

export function getDashboardForRole(role: UserRole): string {
  switch (role) {
    case 'ADMIN':
      return '/dashboard/admin';
    case 'RETAIL_MANAGER':
      return '/dashboard/retail';
    case 'WAREHOUSE_OPERATOR':
      return '/dashboard/warehouse';
    case 'QUALITY_INSPECTOR':
      return '/dashboard/inspector';
    case 'CONSUMER':
    default:
      return '/dashboard/consumer';
  }
}

export async function fetchCurrentUser(token: string): Promise<AuthUser | null> {
  const res = await fetch('/api/v1/auth/me', {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!res.ok) {
    return null;
  }
  return res.json();
}
