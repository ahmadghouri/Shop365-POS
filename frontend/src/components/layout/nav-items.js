import {
  ArrowRightLeft,
  CalendarClock,
  ClipboardList,
  History,
  LayoutDashboard,
  Package,
  ReceiptText,
  Settings,
  ShoppingCart,
  Tags,
  TrendingUp,
  Truck,
  UserRound,
  Users,
} from 'lucide-react';
import { MANAGEMENT_ROLES, ROLES } from '@/features/auth/roles';

/**
 * Sidebar links, one line per page: `{ to, label, icon, roles, group? }`.
 * `roles` lists who sees the link. Links with the same `group` share a heading; links without
 * one come in the first, unlabeled section. Sections keep the order of their first link.
 */
export const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ROLES },
  { to: '/pos', label: 'Point of sale', icon: ShoppingCart, roles: ROLES },
  { to: '/sales', label: 'Sales', icon: ReceiptText, roles: ROLES },
  { to: '/reports', label: 'Reports', icon: TrendingUp, roles: MANAGEMENT_ROLES },
  { to: '/products', label: 'Products', icon: Package, roles: MANAGEMENT_ROLES, group: 'Catalog' },
  { to: '/categories', label: 'Categories', icon: Tags, roles: MANAGEMENT_ROLES, group: 'Catalog' },
  {
    to: '/inventory/transfers',
    label: 'Transfers',
    icon: ArrowRightLeft,
    roles: MANAGEMENT_ROLES,
    group: 'Inventory',
  },
  {
    to: '/inventory/movements',
    label: 'Stock movements',
    icon: History,
    roles: MANAGEMENT_ROLES,
    group: 'Inventory',
  },
  {
    to: '/inventory/expiry',
    label: 'Expiry',
    icon: CalendarClock,
    roles: MANAGEMENT_ROLES,
    group: 'Inventory',
  },
  {
    to: '/purchase-orders',
    label: 'Purchase orders',
    icon: ClipboardList,
    roles: MANAGEMENT_ROLES,
    group: 'Purchasing',
  },
  {
    to: '/suppliers',
    label: 'Suppliers',
    icon: Truck,
    roles: MANAGEMENT_ROLES,
    group: 'Purchasing',
  },
  { to: '/staff', label: 'Staff', icon: Users, roles: ['super_admin'], group: 'Admin' },
  { to: '/settings', label: 'Settings', icon: Settings, roles: ['super_admin'], group: 'Admin' },
  // "My profile" because the header avatar link is already named "Profile".
  { to: '/profile', label: 'My profile', icon: UserRound, roles: ROLES },
];
