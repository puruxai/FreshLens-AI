import { UserRole } from './auth';
import type { NavItem } from '@/components/ui/AppShell';

export function getNavItemsForRole(role: UserRole): NavItem[] {
  switch (role) {
    case 'ADMIN':
      return [
        { label: 'Admin', href: '/dashboard/admin' },
        { label: 'Retail', href: '/dashboard/retail' },
        { label: 'Warehouse', href: '/dashboard/warehouse' },
        { label: 'Inspections', href: '/dashboard/inspector' },
        { label: 'Reports', href: '/dashboard/reports' },
      ];
    case 'RETAIL_MANAGER':
      return [
        { label: 'Inventory', href: '/dashboard/retail' },
        { label: 'Reports', href: '/dashboard/reports' },
      ];
    case 'WAREHOUSE_OPERATOR':
      return [
        { label: 'Warehouse', href: '/dashboard/warehouse' },
        { label: 'Reports', href: '/dashboard/reports' },
      ];
    case 'QUALITY_INSPECTOR':
      return [
        { label: 'Inspections', href: '/dashboard/inspector' },
        { label: 'Reports', href: '/dashboard/reports' },
      ];
    case 'CONSUMER':
    default:
      return [{ label: 'Kitchen list', href: '/dashboard/consumer' }];
  }
}
