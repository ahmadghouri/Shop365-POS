import {
  ArrowRightLeft,
  BellRing,
  Bike,
  BookUser,
  CalendarClock,
  ClipboardList,
  Coins,
  Factory,
  HandCoins,
  History,
  Landmark,
  LayoutDashboard,
  ListChecks,
  ListX,
  Package,
  PackageX,
  PackagePlus,
  ReceiptText,
  Scale,
  ScrollText,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Shuffle,
  Tag,
  Tags,
  TrendingUp,
  Truck,
  UserRound,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { PAGE_ACCESS, ROLES } from '@/features/auth/roles';
import { env } from '@/config/env';
import { useNewOnlineOrderCount } from '@/features/online-orders/use-online-orders';
import { useAutoOrderCount } from '@/features/purchase-orders/use-purchase-orders';
import { usePendingWriteOffCount } from '@/features/write-offs/use-write-offs';

/**
 * Sidebar links, one line per page: `{ to, label, icon, roles?, permission?, access?, group?,
 * shortcut?, badge? }`. Who sees the link follows `canAccess`: `roles` (default all), a
 * `permission` that must be on, and `access` keys that open a management page to a cashier.
 * `shortcut` is its Alt+digit key. `badge` is a hook returning a count to show next to the link.
 * Links with the same `group` share a heading; links without one come in the first, unlabeled
 * section. Sections keep the order of their first link.
 */
export const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, roles: ROLES, shortcut: 'Alt+1' },
  {
    to: '/pos',
    label: 'Point of sale',
    icon: ShoppingCart,
    roles: ROLES,
    permission: 'sell',
    shortcut: 'Alt+2',
  },
  { to: '/sales', label: 'Sales', icon: ReceiptText, roles: ROLES, shortcut: 'Alt+3' },
  {
    to: '/customers',
    label: 'Customers',
    icon: BookUser,
    roles: ROLES,
    permission: 'sell',
    shortcut: 'Alt+4',
  },
  // Only when the Shop365 online store is switched on (VITE_ONLINE_STORE_ENABLED).
  ...(env.onlineStoreEnabled
    ? [
        {
          to: '/online-orders',
          label: 'Online orders',
          icon: ShoppingBag,
          roles: ['super_admin', 'manager'],
          permission: 'onlineOrders',
          badge: useNewOnlineOrderCount,
        },
      ]
    : []),
  { to: '/reports', label: 'Reports', icon: TrendingUp, permission: 'reports', shortcut: 'Alt+5' },
  { to: '/cash-counts', label: 'Cash counts', icon: Coins, access: ['reports'] },
  { to: '/delivery-charges', label: 'Delivery charges', icon: Bike, access: ['reports'] },
  { to: '/void-items', label: 'Void items', icon: ListX, access: ['reports'] },
  {
    to: '/products',
    label: 'Products',
    icon: Package,
    access: PAGE_ACCESS.products,
    group: 'Catalog',
    shortcut: 'Alt+6',
  },
  {
    to: '/products/price-change',
    label: 'Price change',
    icon: Tag,
    permission: 'catalog',
    group: 'Catalog',
  },
  {
    to: '/categories',
    label: 'Categories',
    icon: Tags,
    access: PAGE_ACCESS.categories,
    group: 'Catalog',
  },
  {
    to: '/inventory/stock',
    label: 'Stock overview',
    icon: Warehouse,
    permission: 'reports',
    group: 'Inventory',
  },
  {
    to: '/inventory/transfers',
    label: 'Transfers',
    icon: ArrowRightLeft,
    access: PAGE_ACCESS.transfers,
    group: 'Inventory',
    shortcut: 'Alt+8',
  },
  {
    to: '/inventory/movements',
    label: 'Stock movements',
    icon: History,
    access: PAGE_ACCESS.stock,
    group: 'Inventory',
  },
  {
    // Anyone reports dead, damaged or expired stock; the badge counts what waits for approval.
    to: '/inventory/write-offs',
    label: 'Write-offs',
    icon: PackageX,
    roles: ROLES,
    group: 'Inventory',
    badge: usePendingWriteOffCount,
  },
  {
    to: '/inventory/expiry',
    label: 'Expiry',
    icon: CalendarClock,
    access: PAGE_ACCESS.stock,
    group: 'Inventory',
  },
  {
    to: '/inventory/counts',
    label: 'Stock counts',
    icon: ListChecks,
    access: PAGE_ACCESS.stock,
    group: 'Inventory',
  },
  {
    to: '/inventory/conversions',
    label: 'Conversions',
    icon: Shuffle,
    access: PAGE_ACCESS.stock,
    group: 'Inventory',
  },
  {
    to: '/inventory/processing',
    label: 'Processing',
    icon: Factory,
    access: PAGE_ACCESS.stock,
    group: 'Inventory',
  },
  {
    to: '/purchase-orders',
    label: 'Purchase orders',
    icon: ClipboardList,
    access: PAGE_ACCESS.purchaseOrders,
    group: 'Purchasing',
    shortcut: 'Alt+7',
  },
  {
    to: '/purchase-orders/auto',
    label: 'Auto orders',
    icon: BellRing,
    access: PAGE_ACCESS.autoOrders,
    group: 'Purchasing',
    badge: useAutoOrderCount,
  },
  {
    to: '/suppliers',
    label: 'Suppliers',
    icon: Truck,
    access: PAGE_ACCESS.suppliers,
    group: 'Purchasing',
  },
  {
    to: '/reorder',
    label: 'Reorder',
    icon: PackagePlus,
    permission: 'reports',
    group: 'Purchasing',
  },
  {
    to: '/finance',
    label: 'Overview',
    icon: Scale,
    access: PAGE_ACCESS.accounts,
    group: 'Finance',
  },
  {
    to: '/finance/accounts',
    label: 'Accounts',
    icon: Landmark,
    access: PAGE_ACCESS.accounts,
    group: 'Finance',
  },
  {
    to: '/finance/payments',
    label: 'Supplier payments',
    icon: HandCoins,
    access: PAGE_ACCESS.supplierPayments,
    group: 'Finance',
  },
  {
    to: '/finance/expenses',
    label: 'Expenses',
    icon: Wallet,
    access: PAGE_ACCESS.accounts,
    group: 'Finance',
  },
  { to: '/staff', label: 'Staff', icon: Users, roles: ['super_admin'], group: 'Admin' },
  { to: '/settings', label: 'Settings', icon: Settings, roles: ['super_admin'], group: 'Admin' },
  { to: '/audit-log', label: 'Audit log', icon: ScrollText, roles: ['super_admin'], group: 'Admin' },
  // "My profile" because the header avatar link is already named "Profile".
  { to: '/profile', label: 'My profile', icon: UserRound, roles: ROLES },
];
