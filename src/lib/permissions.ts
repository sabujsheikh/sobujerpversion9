import type {
  Capability,
  PermissionOverride,
  PermissionOverrideMap,
  RoleKey,
  User,
  UserRoleTier,
} from '../types';

export const ALL_CAPABILITIES: readonly Capability[] = [
  'view_sales_orders',
  'view_inventory_stock',
  'view_cost_margin',
  'view_full_accounting_pnl',
  'view_salary_data',
  'create_edit_orders',
  'cancel_orders',
  'delete_orders',
  'record_order_payment',
  'process_returns',
  'manage_cashier_closing',
  'pack_orders',
  'dispatch_orders',
  'edit_product_prices',
  'create_edit_products',
  'receive_stock',
  'transfer_stock',
  'adjust_stock',
  'view_inventory_reports',
  'view_packaging',
  'manage_packaging',
  'manage_packaging_rules',
  'view_purchasing',
  'manage_purchases',
  'manage_suppliers',
  'receive_inventory',
  'view_courier',
  'manage_courier',
  'reconcile_courier',
  'view_pricing',
  'manage_pricing',
  'manage_campaigns',
  'view_customers',
  'manage_customers',
  'view_accounts',
  'manage_accounts',
  'manage_accounting',
  'manage_users',
  'system_settings',
  'view_audit_log',
  'view_approvals',
  'manage_approvals',
  'view_reports',
  'view_hr_module',
  'manage_hr',
  'manage_payroll',
  'approve_leave',
  'approve_attendance',
  'view_own_employee_portal',
  'view_crm',
  'manage_crm',
  'manage_leads',
  'manage_tasks',
  'manage_tickets',
  'export_crm',
  'view_sales_financial_ledger',
  'view_payment_inbox',
  'view_payment_needs_review',
  'manage_payment_email_sync',
] as const;

const CAPABILITY_SET = new Set<string>(ALL_CAPABILITIES);

export function isValidCapability(value: unknown): value is Capability {
  return typeof value === 'string' && CAPABILITY_SET.has(value);
}

export const ROLE_LABELS: Record<RoleKey, string> = {
  owner: 'Owner',
  manager: 'Manager',
  accountant: 'Accountant',
  sales: 'Showroom & Sales',
  packing: 'Packing Team',
  inventory: 'Inventory & Warehouse',
};

export const ROLE_KEY_TO_TIER: Record<RoleKey, UserRoleTier> = {
  owner: 1,
  manager: 2,
  accountant: 2,
  sales: 3,
  inventory: 3,
  packing: 4,
};

export const TIER_TO_ROLE_KEY: Record<UserRoleTier, RoleKey> = {
  1: 'owner',
  2: 'accountant',
  3: 'sales',
  4: 'packing',
};

export const VALID_ROLE_KEYS: readonly RoleKey[] = [
  'owner',
  'manager',
  'accountant',
  'sales',
  'packing',
  'inventory',
] as const;

export function isValidRoleKey(value: unknown): value is RoleKey {
  return typeof value === 'string' && (VALID_ROLE_KEYS as readonly string[]).includes(value);
}

export const ROLE_TEMPLATES: Record<RoleKey, readonly Capability[]> = {
  owner: [...ALL_CAPABILITIES],

  manager: [
    'view_sales_orders',
    'create_edit_orders',
    'cancel_orders',
    'delete_orders',
    'record_order_payment',
    'process_returns',
    'manage_cashier_closing',
    'pack_orders',
    'dispatch_orders',
    'view_inventory_stock',
    'view_inventory_reports',
    'create_edit_products',
    'edit_product_prices',
    'receive_stock',
    'receive_inventory',
    'transfer_stock',
    'adjust_stock',
    'view_cost_margin',
    'view_packaging',
    'manage_packaging',
    'manage_packaging_rules',
    'view_purchasing',
    'manage_purchases',
    'manage_suppliers',
    'view_courier',
    'manage_courier',
    'reconcile_courier',
    'view_pricing',
    'manage_pricing',
    'manage_campaigns',
    'view_customers',
    'manage_customers',
    'view_crm',
    'manage_crm',
    'manage_leads',
    'manage_tasks',
    'manage_tickets',
    'export_crm',
    'view_accounts',
    'view_sales_financial_ledger',
    'view_full_accounting_pnl',
    'view_reports',
    'view_audit_log',
    'view_approvals',
    'manage_approvals',
    'view_hr_module',
    'manage_hr',
    'approve_leave',
    'approve_attendance',
    'view_own_employee_portal',
    'view_payment_inbox',
    'view_payment_needs_review',
    'manage_users',
  ],

  accountant: [
    'view_sales_orders',
    'record_order_payment',
    'process_returns',
    'manage_cashier_closing',
    'view_inventory_stock',
    'view_inventory_reports',
    'view_packaging',
    'view_purchasing',
    'view_courier',
    'reconcile_courier',
    'view_pricing',
    'view_customers',
    'view_cost_margin',
    'view_full_accounting_pnl',
    'view_salary_data',
    'view_accounts',
    'manage_accounts',
    'manage_accounting',
    'manage_payroll',
    'view_sales_financial_ledger',
    'view_reports',
    'view_audit_log',
    'view_approvals',
    'manage_approvals',
    'view_hr_module',
    'view_own_employee_portal',
    'view_payment_inbox',
    'view_payment_needs_review',
  ],

  sales: [
    'view_sales_orders',
    'create_edit_orders',
    'record_order_payment',
    'process_returns',
    'manage_cashier_closing',
    'view_inventory_stock',
    'view_courier',
    'view_pricing',
    'view_customers',
    'manage_customers',
    'view_crm',
    'manage_crm',
    'manage_leads',
    'manage_tasks',
    'manage_tickets',
    'view_own_employee_portal',
    'view_payment_inbox',
  ],

  packing: [
    'view_sales_orders',
    'view_inventory_stock',
    'pack_orders',
    'dispatch_orders',
    'view_courier',
    'view_packaging',
    'view_own_employee_portal',
  ],

  inventory: [
    'view_inventory_stock',
    'view_inventory_reports',
    'create_edit_products',
    'receive_stock',
    'receive_inventory',
    'transfer_stock',
    'adjust_stock',
    'view_packaging',
    'manage_packaging',
    'view_purchasing',
    'manage_purchases',
    'manage_suppliers',
    'view_own_employee_portal',
  ],
};

export function resolveUserRoleKey(
  user: Pick<User, 'tier' | 'role' | 'role_key'> | null | undefined
): RoleKey {
  if (!user) return 'packing';
  if (user.role_key && isValidRoleKey(user.role_key)) {
    return user.role_key;
  }
  if (user.tier === 1) return 'owner';
  const roleStr = String(user.role || '').trim().toLowerCase();
  if (roleStr.includes('owner')) return 'owner';
  if (roleStr.includes('inventory') || roleStr.includes('warehouse')) return 'inventory';
  if (roleStr.includes('accountant')) return 'accountant';
  if (roleStr === 'manager' || roleStr === 'general manager') return 'manager';
  if (roleStr.includes('sales') || roleStr.includes('showroom') || roleStr.includes('moderator')) {
    return 'sales';
  }
  if (roleStr.includes('pack')) return 'packing';
  return TIER_TO_ROLE_KEY[user.tier] || 'packing';
}

export function derivePermissionOverridesFromLegacy(
  user: Pick<User, 'permission_overrides' | 'toggles'> | null | undefined
): PermissionOverrideMap {
  const overrides: PermissionOverrideMap = {};
  if (!user) return overrides;

  if (user.permission_overrides && typeof user.permission_overrides === 'object') {
    for (const [key, val] of Object.entries(user.permission_overrides)) {
      if (isValidCapability(key) && (val === 'allow' || val === 'deny')) {
        overrides[key] = val;
      }
    }
  }

  if (user.toggles && typeof user.toggles === 'object') {
    for (const [key, val] of Object.entries(user.toggles)) {
      if (!isValidCapability(key)) continue;
      if (overrides[key] !== undefined) continue;
      if (val === false) {
        overrides[key] = 'deny';
      } else if (val === true) {
        overrides[key] = 'allow';
      }
    }
  }

  return overrides;
}

export function getSyncedTogglesFromOverrides(
  overrides: PermissionOverrideMap,
  existingToggles?: Record<string, boolean>
): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  if (existingToggles) {
    for (const [key, val] of Object.entries(existingToggles)) {
      if (typeof val === 'boolean' && !isValidCapability(key)) {
        result[key] = val;
      }
    }
  }
  for (const [key, val] of Object.entries(overrides)) {
    if (isValidCapability(key)) {
      if (val === 'allow') result[key] = true;
      else if (val === 'deny') result[key] = false;
    }
  }
  return result;
}

export function resolveEffectiveCapabilities(
  user: Pick<User, 'tier' | 'role' | 'role_key' | 'permission_overrides' | 'toggles'> | null | undefined
): Capability[] {
  if (!user) return [];
  const roleKey = resolveUserRoleKey(user);
  if (roleKey === 'owner' || user.tier === 1) {
    return [...ALL_CAPABILITIES];
  }

  const templateSet = new Set<Capability>(ROLE_TEMPLATES[roleKey] || []);
  const overrides = derivePermissionOverridesFromLegacy(user);

  const effective: Capability[] = [];
  for (const cap of ALL_CAPABILITIES) {
    const override: PermissionOverride | undefined = overrides[cap];
    if (override === 'deny') {
      continue;
    }
    if (override === 'allow' || templateSet.has(cap)) {
      effective.push(cap);
    }
  }
  return effective;
}

export function hasEffectiveCapability(
  user:
    | Pick<User, 'tier' | 'role' | 'role_key' | 'permission_overrides' | 'toggles' | 'capabilities' | 'effective_capabilities' | 'active'>
    | null
    | undefined,
  capability: Capability
): boolean {
  if (!user) return false;
  if (user.active === false) return false;

  const roleKey = resolveUserRoleKey(user);
  if (roleKey === 'owner' || user.tier === 1) return true;

  // Explicit Deny ALWAYS wins, even over role template and legacy capabilities[]
  if (user.permission_overrides?.[capability] === 'deny') return false;
  if (user.toggles?.[capability] === false) return false;

  // Explicit Allow wins next
  if (user.permission_overrides?.[capability] === 'allow') return true;
  if (user.toggles?.[capability] === true) return true;

  // Server-computed effective_capabilities (already excludes denied caps unless toggles mutated client-side)
  if (Array.isArray(user.effective_capabilities)) {
    return user.effective_capabilities.includes(capability);
  }

  // Fallback to canonical role template
  return ROLE_TEMPLATES[roleKey]?.includes(capability) ?? false;
}
