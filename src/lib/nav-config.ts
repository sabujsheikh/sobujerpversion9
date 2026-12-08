/**
 * Literal implementation of Section 36.4a NAV_CONFIG
 * The single source of truth for sidebar navigation
 */
import type { Capability } from '../types';

export interface NavChild {
  label: string;
  path: string;
  badgeKey?: string;
  requiredCapabilities?: Capability[];
  children?: NavChild[];
}

export interface NavItem {
  id: string;
  label: string;
  icon: string;
  path?: string;
  children?: NavChild[];
  requiredCapabilities?: Capability[];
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
  '/cashier-closing': '/accounting/daily-cash',
  '/accounting/courier-reconciliation': '/accounting/reconciliation',
  '/accounting/sales-payments': '/accounting/income',
  '/accounting/salary': '/accounting/payroll',
  '/payroll': '/accounting/payroll',
  '/accounting/pnl': '/accounting/reports',
  '/accounting/tax': '/accounting/reports',
  '/accounting/vat': '/accounting/reports',
  '/accounting/payment-accounts': '/accounting/payments',
  '/accounting/receive-pay-money': '/accounting/receive-pay',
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
  '/reports': '/reports/daily-sales',
  '/reports/stock': '/inventory/stock-report',
  '/pricing': '/pricing/engine',
  '/courier': '/courier/overview',
  '/courier/tracking': '/courier/bookings',
  '/courier/reconciliation': '/courier/charge-reconciliation',
};

export const PAGE_TITLE_OVERRIDES: Record<string, string> = {
  '/accounting': 'Daily Cash',
  '/accounting/daily-cash': 'Daily Cash',
  '/accounting/daily-till': 'Daily Cash',
  '/accounting/cash-register': 'Daily Cash',
  '/accounting/daily-closing': 'Daily Cash',
  '/cashier-closing': 'Daily Cash',
  '/accounting/reconciliation': 'Financial Reconciliation',
  '/accounting/courier-reconciliation': 'Financial Reconciliation',
  '/accounting/income': 'Income & Sales',
  '/accounting/sales-payments': 'Income & Sales',
  '/accounting/expenses': 'Expenses',
  '/accounting/payments': 'Payment Accounts',
  '/accounting/payment-accounts': 'Payment Accounts',
  '/accounting/receive-pay': 'Receive / Pay Money',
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
  '/membership': 'Outlet Membership',
  '/courier': 'Courier Management',
  '/courier/overview': 'Courier Management — Overview',
  '/courier/bookings': 'Courier Management — Shipments',
  '/courier/tracking': 'Courier Management — Shipments',
  '/courier/settlements': 'Courier Management — COD & Settlements',
  '/courier/charge-reconciliation': 'Courier Management — Charge Reconciliation',
  '/courier/reconciliation': 'Courier Management — Charge Reconciliation',
  '/courier/rto': 'Courier Management — Returns & RTO',
  '/courier/settings': 'Courier Management — Settings',
  '/settings/security': 'System Security',
  '/inventory/ledger': 'Stock Movements',
  '/orders/today': "Today's Orders",
  '/orders/today/steadfast': 'Steadfast Courier',
  '/orders/today/all': "Today's Combined Sales",
  '/orders/today/walk-in': 'Walk-in Sales',
  '/orders/today/instant': 'Instant Delivery',
  '/orders/today/dropship': 'Dropship Fulfillment',
  '/reports': 'Daily Sales & Profit Summary',
  '/reports/daily-sales': 'Daily Sales & Profit Summary',
  '/reports/daily-control': 'Daily Business Control Matrix',
  '/reports/payment-accounts': 'Payment Accounts Audit',
  '/reports/inventory-valuation': 'Inventory Valuation & Reorder Sheet',
  '/reports/courier-rto': 'Steadfast Courier & RTO Audit',
  '/reports/financial-summary': 'Executive P&L & Balance Sheet',
  '/reports/stock-history': 'Product Stock History',
  '/inventory/stock-history': 'Product Stock History',
  '/pricing': 'Product Price List',
  '/pricing/engine': 'Product Price List',
  '/pricing/market': 'Market Intelligence',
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
    requiredCapabilities: ['view_sales_orders', 'create_edit_orders', 'cancel_orders'],
    children: [
      { label: 'New Order', path: '/orders/new', requiredCapabilities: ['create_edit_orders'] },
      { label: 'Walk-in Sale', path: '/orders/walk-in', requiredCapabilities: ['create_edit_orders'] },
      {
        label: "Today's Orders",
        path: '/orders/today',
        requiredCapabilities: ['view_sales_orders', 'create_edit_orders'],
        children: [
          { label: 'Steadfast Courier', path: '/orders/today/steadfast' },
          { label: "Today's Combined Sales", path: '/orders/today/all' },
          { label: 'Walk-in Sales', path: '/orders/today/walk-in' },
          { label: 'Instant Delivery', path: '/orders/today/instant' },
          { label: 'Dropship Fulfillment', path: '/orders/today/dropship' },
        ],
      },
      { label: 'Scheduled Orders', path: '/orders/scheduled', badgeKey: 'scheduled_orders', requiredCapabilities: ['view_sales_orders', 'create_edit_orders'] },
      { label: 'Pre-Orders', path: '/orders/pre-orders', badgeKey: 'pre_orders', requiredCapabilities: ['view_sales_orders', 'create_edit_orders'] },
      { label: 'All Sales & Orders', path: '/orders', requiredCapabilities: ['view_sales_orders'] },
      { label: 'Cancelled Orders', path: '/orders/cancelled', requiredCapabilities: ['cancel_orders', 'view_sales_orders'] },
      { label: 'Returns & RTO', path: '/orders/returns', requiredCapabilities: ['process_returns', 'view_sales_orders'] },
    ],
  },
  {
    id: 'payment-inbox',
    label: 'Payment Inbox',
    icon: 'Inbox',
    path: '/payment-inbox',
    requiredCapabilities: ['view_payment_inbox', 'view_payment_needs_review', 'manage_payment_email_sync'],
  },
  {
    id: 'contacts',
    label: 'Contacts',
    icon: 'Users',
    requiredCapabilities: ['view_customers', 'view_crm', 'view_purchasing', 'manage_suppliers'],
    children: [
      { label: 'Customers', path: '/customers', requiredCapabilities: ['view_customers', 'view_crm'] },
      { label: 'Suppliers', path: '/purchasing/suppliers', requiredCapabilities: ['view_purchasing', 'manage_suppliers'] },
    ],
  },
  {
    id: 'membership',
    label: 'Membership',
    icon: 'Award',
    path: '/membership',
    requiredCapabilities: ['view_customers', 'view_crm', 'create_edit_orders'],
  },
  {
    id: 'packing',
    label: 'Packing',
    icon: 'PackageCheck',
    path: '/packing',
    badgeKey: 'pending_packing',
    requiredCapabilities: ['pack_orders', 'dispatch_orders'],
  },
  {
    id: 'staff',
    label: 'HR',
    icon: 'UserCheck',
    path: '/staff',
    requiredCapabilities: ['view_hr_module', 'manage_hr', 'view_own_employee_portal'],
  },
  {
    id: 'inventory',
    label: 'Products & Inventory',
    icon: 'Boxes',
    requiredCapabilities: [
      'view_inventory_stock',
      'view_inventory_reports',
      'create_edit_products',
      'view_packaging',
      'adjust_stock',
      'transfer_stock',
      'receive_stock',
    ],
    children: [
      { label: 'Products', path: '/inventory/products', requiredCapabilities: ['view_inventory_stock', 'create_edit_products'] },
      { label: 'Stock Report', path: '/inventory/stock-report', requiredCapabilities: ['view_inventory_reports', 'view_inventory_stock'] },
      { label: 'Locations', path: '/inventory/locations', requiredCapabilities: ['view_inventory_stock'] },
      { label: 'Stock Movements', path: '/inventory/movements', requiredCapabilities: ['view_inventory_reports', 'adjust_stock', 'transfer_stock', 'receive_stock'] },
      { label: 'Product Stock History', path: '/inventory/stock-history', requiredCapabilities: ['view_inventory_reports', 'view_inventory_stock'] },
      { label: 'Stock Transfer', path: '/inventory/transfer', requiredCapabilities: ['transfer_stock'] },
      { label: 'Weekly Stock Check', path: '/inventory/stock-check', requiredCapabilities: ['adjust_stock'] },
      { label: 'Batches', path: '/inventory/batches', requiredCapabilities: ['view_inventory_reports', 'receive_stock', 'adjust_stock'] },
      { label: 'Testers', path: '/inventory/testers', requiredCapabilities: ['adjust_stock'] },
      { label: 'Packaging Materials', path: '/inventory/packaging', requiredCapabilities: ['view_packaging', 'manage_packaging', 'pack_orders'] },
      { label: 'Fragrance Notes', path: '/inventory/fragrance-notes', requiredCapabilities: ['view_inventory_stock', 'create_edit_products'] },
    ],
  },
  {
    id: 'purchasing',
    label: 'Purchasing',
    icon: 'Truck',
    requiredCapabilities: ['view_purchasing', 'manage_purchases', 'receive_inventory'],
    children: [
      { label: 'Purchase Orders', path: '/purchasing/orders', requiredCapabilities: ['view_purchasing', 'manage_purchases', 'receive_inventory'] },
      { label: 'Purchase Returns', path: '/purchasing/returns', requiredCapabilities: ['view_purchasing', 'manage_purchases'] },
    ],
  },
  {
    id: 'courier',
    label: 'Courier Management',
    icon: 'Send',
    requiredCapabilities: ['view_courier', 'manage_courier', 'reconcile_courier'],
    children: [
      { label: 'Overview', path: '/courier/overview', requiredCapabilities: ['view_courier', 'manage_courier', 'reconcile_courier'] },
      { label: 'Shipments', path: '/courier/bookings', requiredCapabilities: ['view_courier', 'manage_courier', 'reconcile_courier'] },
      { label: 'COD & Settlements', path: '/courier/settlements', requiredCapabilities: ['view_courier', 'reconcile_courier', 'manage_accounting'] },
      { label: 'Charge Reconciliation', path: '/courier/charge-reconciliation', requiredCapabilities: ['view_courier', 'reconcile_courier', 'manage_accounting'] },
      { label: 'Returns & RTO', path: '/courier/rto', requiredCapabilities: ['view_courier', 'manage_courier', 'reconcile_courier', 'process_returns'] },
      { label: 'Courier Settings', path: '/courier/settings', requiredCapabilities: ['manage_courier', 'system_settings'] },
    ],
  },
  {
    id: 'accounting',
    label: 'Finance & Cash',
    icon: 'Landmark',
    requiredCapabilities: [
      'view_accounts',
      'manage_accounts',
      'manage_accounting',
      'view_full_accounting_pnl',
      'manage_cashier_closing',
      'manage_payroll',
      'view_salary_data',
      'view_sales_financial_ledger',
    ],
    children: [
      { label: 'Daily Cash', path: '/accounting/daily-cash', requiredCapabilities: ['manage_cashier_closing', 'view_accounts', 'manage_accounts', 'manage_accounting'] },
      { label: 'Receive / Pay Money', path: '/accounting/receive-pay', requiredCapabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'] },
      { label: 'Income & Sales', path: '/accounting/income', requiredCapabilities: ['view_accounts', 'view_sales_financial_ledger', 'manage_accounting'] },
      { label: 'Expenses', path: '/accounting/expenses', requiredCapabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'] },
      { label: 'Payment Accounts', path: '/accounting/payments', requiredCapabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'] },
      { label: 'Payable & Receivable', path: '/accounting/payable-receivable', requiredCapabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'] },
      { label: 'Financial Reconciliation', path: '/accounting/reconciliation', requiredCapabilities: ['view_accounts', 'manage_accounts', 'manage_accounting', 'reconcile_courier'] },
      { label: 'Payroll', path: '/accounting/payroll', requiredCapabilities: ['view_salary_data', 'manage_payroll'] },
      { label: 'Financial Reports', path: '/accounting/reports', requiredCapabilities: ['view_full_accounting_pnl', 'view_accounts', 'manage_accounting'] },
      { label: 'Journal (Advanced)', path: '/accounting/ledger', requiredCapabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'] },
    ],
  },
  {
    id: 'pricing',
    label: 'Product & Pricing',
    icon: 'Tag',
    requiredCapabilities: ['view_pricing', 'manage_pricing'],
    children: [
      { label: 'Product Price List', path: '/pricing/engine', requiredCapabilities: ['view_pricing', 'manage_pricing'] },
      { label: 'Market Intelligence', path: '/pricing/market', requiredCapabilities: ['view_pricing', 'manage_pricing'] },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    icon: 'FileBarChart',
    requiredCapabilities: [
      'view_reports',
      'view_inventory_reports',
      'view_inventory_stock',
      'view_full_accounting_pnl',
      'view_sales_financial_ledger',
    ],
    children: [
      { label: 'Daily Sales & Profit Summary', path: '/reports/daily-sales', requiredCapabilities: ['view_reports', 'view_sales_financial_ledger', 'view_full_accounting_pnl'] },
      { label: 'Daily Business Control Matrix', path: '/reports/daily-control', requiredCapabilities: ['view_reports', 'view_full_accounting_pnl', 'view_accounts'] },
      { label: 'Payment Accounts Audit', path: '/reports/payment-accounts', requiredCapabilities: ['view_reports', 'view_accounts', 'view_full_accounting_pnl'] },
      { label: 'Inventory Valuation & Reorder Sheet', path: '/reports/inventory-valuation', requiredCapabilities: ['view_reports', 'view_inventory_reports'] },
      { label: 'Steadfast Courier & RTO Audit', path: '/reports/courier-rto', requiredCapabilities: ['view_reports', 'view_courier', 'reconcile_courier'] },
      { label: 'Executive P&L & Balance Sheet', path: '/reports/financial-summary', requiredCapabilities: ['view_full_accounting_pnl', 'view_reports'] },
      { label: 'Product Stock History', path: '/reports/stock-history', requiredCapabilities: ['view_reports', 'view_inventory_reports', 'view_inventory_stock'] },
    ],
  },
  {
    id: 'users',
    label: 'Users & Roles',
    icon: 'ShieldCheck',
    path: '/settings/users',
    requiredCapabilities: ['manage_users'],
  },
  {
    id: 'audit',
    label: 'Audit Log',
    icon: 'History',
    path: '/audit-log',
    requiredCapabilities: ['view_audit_log'],
  },
  {
    id: 'settings',
    label: 'Settings',
    icon: 'Settings',
    path: '/settings',
    requiredCapabilities: ['system_settings'],
  },
];
