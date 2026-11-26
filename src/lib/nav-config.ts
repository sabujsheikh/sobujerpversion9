/**
 * Literal implementation of Section 36.4a NAV_CONFIG
 * The single source of truth for sidebar navigation
 */

export interface NavChild {
  label: string;
  path: string;
  badgeKey?: string;
  children?: NavChild[];
}

export interface NavItem {
  id: string;
  label: string;
  icon: string;
  path?: string;
  children?: NavChild[];
  requiresTier?: string[];
  badgeKey?: string;
}

export const LEGACY_PATH_ALIASES: Record<string, string> = {
  // Accounting consolidation aliases
  '/orders/today': '/orders/today/steadfast',
  '/accounting': '/accounting/daily-cash',
  '/accounting/daily-till': '/accounting/daily-cash',
  '/accounting/cash-register': '/accounting/daily-cash',
  '/accounting/daily-closing': '/accounting/daily-cash',
  '/orders/daily-closing': '/accounting/daily-cash',
  '/accounting/reconciliation': '/accounting/daily-cash',
  '/accounting/courier-reconciliation': '/accounting/daily-cash',
  '/accounting/sales-payments': '/accounting/income',
  '/accounting/salary': '/accounting/payroll',
  '/payroll': '/accounting/payroll',
  '/accounting/pnl': '/accounting/reports',
  '/accounting/tax': '/accounting/reports',
  '/accounting/vat': '/accounting/reports',
  '/accounting/payment-accounts': '/accounting/payments',
  '/accounting/journal': '/accounting/ledger',
  '/accounting/journals': '/accounting/ledger',
  '/operations/packaging': '/inventory/packaging',
  '/operations/staff': '/staff',
  '/hr': '/staff',
  '/hr/employees': '/staff',
  '/hr/attendance': '/staff',
  '/hr/leaves': '/staff',
  '/hr/payroll': '/staff',
  '/hr/recruitment': '/staff',
  '/hr/performance': '/staff',
  '/hr/offboarding': '/staff',
};

export const PAGE_TITLE_OVERRIDES: Record<string, string> = {
  '/accounting': 'Daily Cash',
  '/accounting/daily-cash': 'Daily Cash',
  '/accounting/daily-till': 'Daily Cash',
  '/accounting/cash-register': 'Daily Cash',
  '/accounting/daily-closing': 'Daily Cash',
  '/accounting/reconciliation': 'Daily Cash',
  '/accounting/income': 'Income & Sales',
  '/accounting/sales-payments': 'Income & Sales',
  '/accounting/expenses': 'Expenses',
  '/accounting/payments': 'Payment Accounts',
  '/accounting/payment-accounts': 'Payment Accounts',
  '/payment-inbox': 'Payment Inbox',
  '/accounting/payable-receivable': 'Payable & Receivable',
  '/accounting/payroll': 'Payroll',
  '/accounting/salary': 'Payroll',
  '/payroll': 'Payroll',
  '/accounting/reports': 'Financial Reports',
  '/accounting/pnl': 'Financial Reports',
  '/accounting/tax': 'Financial Reports',
  '/accounting/vat': 'Financial Reports',
  '/accounting/ledger': 'Journal (Advanced)',
  '/accounting/journal': 'Journal (Advanced)',
  '/accounting/journals': 'Journal (Advanced)',
  '/packing': 'Packing Station',
  '/profile': 'My Profile',
  '/my-profile': 'My Profile',
  '/settings': 'Settings',
  '/audit-log': 'Audit Log',
  '/inventory/packaging/count': 'Count',
  '/inventory/packaging/purchase': 'Purchase',
  '/orders': 'All Orders',
  '/courier/bookings': 'Courier Bookings',
  '/settings/security': 'System Security',
  '/inventory/ledger': 'Stock Movements',
  '/orders/today': "Today's Orders",
  '/orders/today/steadfast': 'Steadfast Courier',
  '/orders/today/all': "Today's Combined Sales",
  '/orders/today/walk-in': 'Walk-in Sales',
  '/orders/today/instant': 'Instant Delivery',
  '/orders/today/dropship': 'Dropship Fulfillment',
};

export function resolveNavPath(path: string): string {
  if (!path) return path;
  const [base, query] = path.split('?');
  const resolved = LEGACY_PATH_ALIASES[base] || base;
  return query !== undefined ? `${resolved}?${query}` : resolved;
}

export function findParentNavGroupId(path: string): string | null {
  if (!path) return null;
  const basePath = path.split('?')[0];
  const resolvedActive = resolveNavPath(basePath);

  for (const item of NAV_CONFIG) {
    if (!item.children || item.children.length === 0) continue;
    const matchesChild = item.children.some(c => {
      if (resolveNavPath(c.path) === resolvedActive) return true;
      if (c.children?.some(sub => resolveNavPath(sub.path) === resolvedActive)) return true;
      return false;
    });
    if (matchesChild) return item.id;
  }

  for (const item of NAV_CONFIG) {
    if (!item.children || item.children.length === 0) continue;
    const matchesPrefix = item.children.some(c => {
      const resolvedChild = resolveNavPath(c.path);
      return resolvedChild !== '/orders' && resolvedActive.startsWith(`${resolvedChild}/`);
    });
    if (matchesPrefix) return item.id;
  }

  return null;
}

export const NAV_CONFIG: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: 'LayoutDashboard', path: '/dashboard' },
  {
    id: 'orders',
    label: 'Orders',
    icon: 'ShoppingCart',
    children: [
      { label: 'New Order', path: '/orders/new' },
      { label: 'Walk-in Sale', path: '/orders/walk-in' },
      {
        label: "Today's Orders",
        path: '/orders/today',
        children: [
          { label: 'Steadfast Courier', path: '/orders/today/steadfast' },
          { label: "Today's Combined Sales", path: '/orders/today/all' },
          { label: 'Walk-in Sales', path: '/orders/today/walk-in' },
          { label: 'Instant Delivery', path: '/orders/today/instant' },
          { label: 'Dropship Fulfillment', path: '/orders/today/dropship' },
        ],
      },
      { label: 'Scheduled Orders', path: '/orders/scheduled', badgeKey: 'scheduled_orders' },
      { label: 'Pre-Orders', path: '/orders/pre-orders', badgeKey: 'pre_orders' },
      { label: 'All Sales & Orders', path: '/orders' },
      { label: 'Cancelled Orders', path: '/orders/cancelled' },
      { label: 'Returns & RTO', path: '/orders/returns' },
    ],
  },
  {
    id: 'payment-inbox',
    label: 'Payment Inbox',
    icon: 'Inbox',
    path: '/payment-inbox',
    requiresTier: ['owner', 'general_manager', 'manager'],
  },
  {
    id: 'contacts',
    label: 'Contacts',
    icon: 'Users',
    requiresTier: ['owner', 'general_manager', 'manager', 'packing_staff'],
    children: [
      { label: 'Customers', path: '/customers' },
      { label: 'Suppliers', path: '/purchasing/suppliers' },
    ],
  },
  {
    id: 'packing',
    label: 'Packing',
    icon: 'PackageCheck',
    path: '/packing',
    badgeKey: 'pending_packing',
    requiresTier: ['owner', 'general_manager', 'manager', 'packing_staff'],
  },
  {
    id: 'staff',
    label: 'Staff',
    icon: 'UserCheck',
    path: '/staff',
    requiresTier: ['owner', 'general_manager', 'manager', 'packing_staff'],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    icon: 'Boxes',
    children: [
      { label: 'Products', path: '/inventory/products' },
      { label: 'Stock Report', path: '/inventory/stock-report' },
      { label: 'Locations', path: '/inventory/locations' },
      { label: 'Stock Movements', path: '/inventory/movements' },
      { label: 'Stock Transfer', path: '/inventory/transfer' },
      { label: 'Batches', path: '/inventory/batches' },
      { label: 'Testers', path: '/inventory/testers' },
      { label: 'Packaging Materials', path: '/inventory/packaging' },
      { label: 'Fragrance Notes', path: '/inventory/fragrance-notes' },
    ],
  },
  {
    id: 'purchasing',
    label: 'Purchasing',
    icon: 'Truck',
    requiresTier: ['owner', 'general_manager', 'manager'],
    children: [
      { label: 'Purchase Orders', path: '/purchasing/orders' },
      { label: 'Purchase Returns', path: '/purchasing/returns' },
    ],
  },
  {
    id: 'courier',
    label: 'Courier',
    icon: 'Send',
    requiresTier: ['owner', 'general_manager', 'manager', 'packing_staff'],
    children: [
      { label: 'Booking History', path: '/courier/bookings' },
      { label: 'Live Tracking', path: '/courier/tracking' },
      { label: 'RTO Tracking', path: '/courier/rto' },
    ],
  },
  {
    id: 'accounting',
    label: 'Accounting',
    icon: 'Landmark',
    requiresTier: ['owner', 'general_manager'],
    children: [
      { label: 'Daily Cash', path: '/accounting/daily-cash' },
      { label: 'Income & Sales', path: '/accounting/income' },
      { label: 'Expenses', path: '/accounting/expenses' },
      { label: 'Payment Accounts', path: '/accounting/payments' },
      { label: 'Payable & Receivable', path: '/accounting/payable-receivable' },
      { label: 'Payroll', path: '/accounting/payroll' },
      { label: 'Financial Reports', path: '/accounting/reports' },
      { label: 'Journal (Advanced)', path: '/accounting/ledger' },
    ],
  },
  {
    id: 'pricing',
    label: 'Pricing',
    icon: 'Tag',
    requiresTier: ['owner', 'general_manager', 'manager'],
    children: [
      { label: 'Pricing Engine', path: '/pricing/engine' },
      { label: 'Market/Competitor Data', path: '/pricing/market' },
    ],
  },
  { id: 'reports', label: 'Reports', icon: 'FileBarChart', path: '/reports', requiresTier: ['owner', 'general_manager', 'manager'] },
  { id: 'users', label: 'Users & Roles', icon: 'ShieldCheck', path: '/settings/users', requiresTier: ['owner', 'general_manager'] },
  { id: 'audit', label: 'Audit Log', icon: 'History', path: '/audit-log', requiresTier: ['owner', 'general_manager'] },
  { id: 'settings', label: 'Settings', icon: 'Settings', path: '/settings', requiresTier: ['owner', 'general_manager'] },
];
