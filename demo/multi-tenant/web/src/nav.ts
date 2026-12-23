import {
  ChartColumn,
  Contact,
  FileSearch,
  LayoutDashboard,
  Package,
  ReceiptText,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Users,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  /** The part of the address after `#/`. */
  readonly path: string;
  readonly name: string;
  readonly icon: LucideIcon;
  readonly tone: string;
  /** The feature whose `view` action shows the item. */
  readonly feature: string;
}

export const PRODUCT_NAV: readonly (NavItem & { readonly single: string; readonly detail: string })[] = [
  {
    path: 'invoices',
    name: 'Invoices',
    icon: ReceiptText,
    tone: 'green',
    feature: 'invoices',
    single: 'invoice',
    detail: 'Amount and status',
  },
  {
    path: 'customers',
    name: 'Customers',
    icon: Contact,
    tone: 'pink',
    feature: 'customers',
    single: 'customer',
    detail: 'Industry',
  },
  {
    path: 'products',
    name: 'Products',
    icon: Package,
    tone: 'amber',
    feature: 'products',
    single: 'product',
    detail: 'Price',
  },
  {
    path: 'orders',
    name: 'Orders',
    icon: ShoppingCart,
    tone: 'blue',
    feature: 'orders',
    single: 'order',
    detail: 'Customer and status',
  },
  {
    path: 'reports',
    name: 'Reports',
    icon: ChartColumn,
    tone: 'violet',
    feature: 'reports',
    single: 'report',
    detail: 'Last update',
  },
];

export const ACCESS_NAV: readonly NavItem[] = [
  { path: 'users', name: 'User Accounts', icon: Users, tone: 'pink', feature: 'users' },
  { path: 'roles', name: 'Roles', icon: ShieldCheck, tone: 'green', feature: 'roles' },
  { path: 'features', name: 'Features', icon: SlidersHorizontal, tone: 'amber', feature: 'features' },
  { path: 'audit-logs', name: 'Audit Logs', icon: FileSearch, tone: 'blue', feature: 'audit-log' },
];

export const DASHBOARD = { path: '', name: 'Dashboard', icon: LayoutDashboard, tone: 'ink' } as const;
