import type express from 'express';
import type { Capability, User } from '../src/types';
import { hasEffectiveCapability, resolveUserRoleKey } from '../src/lib/permissions';

export type RouteAccessRule =
  | { kind: 'public'; description: string }
  | { kind: 'authenticated'; description: string }
  | { kind: 'owner_only'; description: string }
  | { kind: 'self_or_owner'; paramKey?: string; description: string }
  | { kind: 'any'; capabilities: Capability[]; description: string }
  | { kind: 'all'; capabilities: Capability[]; description: string };

export const ROUTE_PERMISSION_MAP: Record<string, RouteAccessRule> = {
  // Health, Auth & Real-time SSE
  'GET /api/health': { kind: 'public', description: 'Public liveness health check' },
  'POST /api/auth/login': { kind: 'public', description: 'User credential sign-in' },
  'POST /api/auth/firebase-login': { kind: 'public', description: 'Firebase Google ID token sign-in (cryptographically verified)' },
  'POST /api/auth/logout': { kind: 'authenticated', description: 'Revoke current session' },
  'GET /api/auth/me': { kind: 'authenticated', description: 'Read current authenticated user' },
  'POST /api/events/ticket': { kind: 'authenticated', description: 'Issue single-use SSE stream ticket' },
  'GET /api/events': { kind: 'authenticated', description: 'Subscribe to SSE invalidation stream' },

  // External Webhook (verified by Steadfast HMAC/secret header inside handler)
  'POST /api/webhooks/steadfast': { kind: 'public', description: 'Inbound Steadfast webhook (signature verified)' },

  // Shared Reference & User Notification Endpoints
  'GET /api/warehouses': { kind: 'authenticated', description: 'Read warehouse list' },
  'GET /api/settings': { kind: 'authenticated', description: 'Read company delivery/invoice settings' },
  'PUT /api/settings': { kind: 'any', capabilities: ['system_settings'], description: 'Update company settings' },
  'GET /api/notifications': { kind: 'authenticated', description: 'Read in-app notifications' },
  'POST /api/notifications/mark-read': { kind: 'authenticated', description: 'Mark notifications as read' },

  // Users & Roles Management (Privilege escalation rules 9-16 enforced in handlers)
  'GET /api/users': { kind: 'any', capabilities: ['manage_users'], description: 'List ERP users' },
  'POST /api/users': { kind: 'any', capabilities: ['manage_users'], description: 'Create ERP user' },
  'PUT /api/users/:id/toggles': { kind: 'any', capabilities: ['manage_users'], description: 'Update user permission toggles (legacy)' },
  'PUT /api/users/:id/permissions': { kind: 'any', capabilities: ['manage_users'], description: 'Update user permission overrides' },
  'PUT /api/users/:id/role': { kind: 'any', capabilities: ['manage_users'], description: 'Update user role_key / tier' },
  'PUT /api/users/:id/active': { kind: 'any', capabilities: ['manage_users'], description: 'Activate or deactivate user account' },
  'DELETE /api/users/:id': { kind: 'any', capabilities: ['manage_users'], description: 'Deactivate user account (preserves audit trail)' },
  'PUT /api/users/:id/profile': { kind: 'self_or_owner', paramKey: 'id', description: 'Update own profile (or Owner updating any)' },

  // Products & Catalog
  'GET /api/products': {
    kind: 'any',
    capabilities: ['view_inventory_stock', 'view_sales_orders', 'create_edit_products', 'view_pricing', 'manage_pricing'],
    description: 'List products and stock summary',
  },
  'POST /api/products': { kind: 'any', capabilities: ['create_edit_products'], description: 'Create product SKU' },
  'PUT /api/products/:id': {
    kind: 'any',
    capabilities: ['create_edit_products', 'edit_product_prices', 'manage_pricing'],
    description: 'Update product metadata (price edits additionally gated in handler)',
  },
  'DELETE /api/products/:id': { kind: 'any', capabilities: ['create_edit_products'], description: 'Soft-delete product SKU' },
  'POST /api/products/bulk-csv': { kind: 'any', capabilities: ['create_edit_products'], description: 'Bulk import products via CSV' },

  // Inventory & Stock Reports
  'GET /api/inventory/summary': { kind: 'any', capabilities: ['view_inventory_stock', 'view_inventory_reports'], description: 'Read inventory summary' },
  'GET /api/stock-movements': { kind: 'any', capabilities: ['view_inventory_stock', 'view_inventory_reports'], description: 'Read stock movements' },
  'GET /api/inventory/ledger': { kind: 'any', capabilities: ['view_inventory_stock', 'view_inventory_reports'], description: 'Read inventory ledger' },
  'GET /api/reports/stock': { kind: 'any', capabilities: ['view_inventory_reports', 'view_inventory_stock', 'view_reports'], description: 'Read stock report' },
  'GET /api/reports/stock/:product_id/history': { kind: 'any', capabilities: ['view_inventory_reports', 'view_inventory_stock', 'view_reports'], description: 'Read per-product stock history' },
  'GET /api/inventory/reservations': { kind: 'any', capabilities: ['view_inventory_stock', 'view_inventory_reports'], description: 'Read stock reservation events' },
  'POST /api/inventory/receive': { kind: 'any', capabilities: ['receive_stock', 'receive_inventory'], description: 'Receive imported stock' },
  'GET /api/inventory/batches': { kind: 'any', capabilities: ['view_inventory_stock', 'view_inventory_reports', 'view_sales_orders'], description: 'List product batches' },
  'GET /api/inventory/damaged-stock': { kind: 'any', capabilities: ['view_inventory_stock', 'view_inventory_reports', 'adjust_stock'], description: 'List damaged stock records' },
  'POST /api/inventory/opening-stock': { kind: 'any', capabilities: ['receive_stock', 'adjust_stock'], description: 'Set opening stock balance' },
  'GET /api/inventory/stock-checks': { kind: 'any', capabilities: ['adjust_stock', 'view_inventory_reports', 'view_inventory_stock'], description: 'List weekly stock check sessions' },
  'POST /api/inventory/stock-checks': { kind: 'any', capabilities: ['adjust_stock'], description: 'Create weekly stock check draft session' },
  'PUT /api/inventory/stock-checks/:id': { kind: 'any', capabilities: ['adjust_stock'], description: 'Update weekly stock check counts' },
  'POST /api/inventory/stock-checks/:id/finalize': { kind: 'any', capabilities: ['adjust_stock'], description: 'Finalize weekly stock check and post inventory/GL adjustments' },
  'POST /api/inventory/stock-checks/:id/cancel': { kind: 'any', capabilities: ['adjust_stock'], description: 'Cancel draft weekly stock check session' },

  // Orders & Fulfillment
  'POST /api/orders/resolve-prices': { kind: 'any', capabilities: ['create_edit_orders', 'view_pricing', 'manage_pricing'], description: 'Resolve retail and wholesale selling prices for order entry' },
  'POST /api/orders/parse-messenger': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Parse Messenger order text' },
  'POST /api/orders/check-duplicate': { kind: 'any', capabilities: ['create_edit_orders', 'view_sales_orders'], description: 'Check for duplicate customer/parcel orders within configured window' },
  'POST /api/orders/:id/acknowledge-instant': { kind: 'any', capabilities: ['pack_orders', 'dispatch_orders', 'create_edit_orders', 'view_sales_orders'], description: 'Acknowledge urgent 1-hour instant delivery order in packing queue' },
  'GET /api/orders': {
    kind: 'any',
    capabilities: ['view_sales_orders', 'pack_orders', 'dispatch_orders', 'view_accounts', 'view_sales_financial_ledger'],
    description: 'List and search orders',
  },
  'GET /api/orders/:id': {
    kind: 'any',
    capabilities: ['view_sales_orders', 'pack_orders', 'dispatch_orders', 'view_accounts', 'view_sales_financial_ledger'],
    description: 'Read single order details',
  },
  'POST /api/orders/create': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Create sales order' },
  'PUT /api/orders/:id': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Edit sales order' },
  'POST /api/orders/:id/move-to-today': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Move order to today queue' },
  'POST /api/orders/bulk-move-to-today': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Bulk move orders to today queue' },
  'POST /api/orders/:id/payments': { kind: 'any', capabilities: ['record_order_payment', 'manage_accounts', 'manage_accounting'], description: 'Record payment against order' },
  'POST /api/orders/:id/cancel': { kind: 'any', capabilities: ['cancel_orders'], description: 'Cancel sales order' },
  'DELETE /api/orders/:id': { kind: 'any', capabilities: ['delete_orders'], description: 'Delete sales order' },
  'POST /api/orders/bulk-delete': { kind: 'any', capabilities: ['delete_orders'], description: 'Bulk delete sales orders' },
  'POST /api/orders/:id/pack': { kind: 'any', capabilities: ['pack_orders'], description: 'Mark order packed and deduct stock' },
  'POST /api/orders/:id/book-courier': { kind: 'any', capabilities: ['pack_orders', 'dispatch_orders', 'manage_courier'], description: 'Book order with Steadfast courier' },
  'POST /api/orders/bulk-book-courier': { kind: 'any', capabilities: ['pack_orders', 'dispatch_orders', 'manage_courier'], description: 'Bulk book confirmed/packed orders with Steadfast courier' },
  'POST /api/orders/:id/retry-courier': { kind: 'any', capabilities: ['pack_orders', 'dispatch_orders', 'manage_courier'], description: 'Retry queued Steadfast booking for an order' },
  'POST /api/orders/:id/manual-courier': { kind: 'any', capabilities: ['pack_orders', 'dispatch_orders', 'manage_courier'], description: 'Record manual Steadfast portal consignment and tracking code' },
  'GET /api/courier/retry-queue': { kind: 'any', capabilities: ['view_courier', 'pack_orders', 'dispatch_orders', 'manage_courier'], description: 'List failed Steadfast bookings queued for retry or manual fallback' },
  'POST /api/courier/retry-all': { kind: 'any', capabilities: ['pack_orders', 'dispatch_orders', 'manage_courier'], description: 'Retry all queued Steadfast bookings' },
  'POST /api/orders/:id/label-printed': { kind: 'any', capabilities: ['pack_orders', 'dispatch_orders'], description: 'Mark courier label printed' },
  'POST /api/orders/:id/verify-tracking': { kind: 'any', capabilities: ['pack_orders', 'dispatch_orders'], description: 'Verify scanned courier tracking barcode' },
  'POST /api/orders/:id/dispatch': { kind: 'any', capabilities: ['dispatch_orders'], description: 'Dispatch verified parcel' },
  'POST /api/orders/:id/deliver': { kind: 'any', capabilities: ['dispatch_orders', 'pack_orders', 'create_edit_orders', 'record_order_payment'], description: 'Mark in-house, instant delivery, or self-pickup order as delivered and recognize revenue/COGS' },
  'POST /api/orders/:id/financial-adjustments': { kind: 'any', capabilities: ['adjust_order_financials'], description: 'Post Owner-authorized audited financial adjustment on an order' },

  // Walk-in POS Drafts & Counter Verification
  'GET /api/pos/drafts': { kind: 'any', capabilities: ['view_sales_orders', 'create_edit_orders'], description: 'List walk-in POS drafts and stock holds' },
  'GET /api/pos/drafts/:id': { kind: 'any', capabilities: ['view_sales_orders', 'create_edit_orders'], description: 'Read single walk-in POS draft' },
  'POST /api/pos/drafts': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Create walk-in POS draft with stock reservation' },
  'POST /api/pos/drafts/:id/send': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Send walk-in POS draft to counter verification' },
  'POST /api/pos/drafts/:id/extend': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Extend walk-in POS draft hold timeout' },
  'POST /api/pos/drafts/:id/reopen': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Reopen walk-in POS draft into New sale editor' },
  'POST /api/pos/drafts/:id/cancel': { kind: 'any', capabilities: ['create_edit_orders', 'cancel_orders'], description: 'Cancel walk-in POS draft and release stock' },
  'POST /api/pos/drafts/:id/counter/scan': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Scan or manually verify counter verification item' },
  'POST /api/pos/drafts/:id/counter/remove-line': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Remove unverified line from counter verification draft' },
  'POST /api/pos/drafts/:id/counter/mismatch-add': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Add scanned mismatch item to counter draft' },
  'POST /api/pos/drafts/:id/counter/mismatch-dismiss': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Set aside scanned mismatch item' },
  'POST /api/pos/drafts/:id/complete': { kind: 'any', capabilities: ['create_edit_orders', 'record_order_payment'], description: 'Complete walk-in sale from verified counter draft' },

  // Messenger / New Order Drafts
  'GET /api/orders/messenger-drafts': { kind: 'any', capabilities: ['view_sales_orders', 'create_edit_orders'], description: 'List saved Messenger order drafts' },
  'GET /api/orders/messenger-drafts/:id': { kind: 'any', capabilities: ['view_sales_orders', 'create_edit_orders'], description: 'Read single Messenger order draft' },
  'POST /api/orders/messenger-drafts': { kind: 'any', capabilities: ['create_edit_orders'], description: 'Save or update Messenger order draft' },
  'DELETE /api/orders/messenger-drafts/:id': { kind: 'any', capabilities: ['create_edit_orders', 'cancel_orders', 'delete_orders'], description: 'Delete Messenger order draft' },

  // Courier & Settlement Batches
  'GET /api/courier/bookings': { kind: 'any', capabilities: ['view_courier', 'pack_orders', 'dispatch_orders', 'reconcile_courier'], description: 'List courier bookings' },
  'GET /api/courier/bookings/:id': { kind: 'any', capabilities: ['view_courier', 'pack_orders', 'dispatch_orders', 'reconcile_courier'], description: 'Read courier booking' },
  'POST /api/courier/calculate-charge': { kind: 'any', capabilities: ['view_courier', 'create_edit_orders', 'pack_orders'], description: 'Calculate estimated Steadfast delivery charge' },
  'POST /api/courier/sync-status': { kind: 'any', capabilities: ['manage_courier', 'dispatch_orders'], description: 'Sync single courier booking status' },
  'POST /api/courier/reconcile-payout': { kind: 'any', capabilities: ['reconcile_courier', 'manage_accounting'], description: 'Reconcile single courier payout' },
  'POST /api/courier/bookings/:id/update-actual-charge': { kind: 'any', capabilities: ['manage_courier', 'reconcile_courier'], description: 'Update actual courier charge' },
  'POST /api/courier/bookings/:id/resolve-conflict': { kind: 'any', capabilities: ['manage_courier', 'reconcile_courier'], description: 'Resolve courier charge conflict' },
  'POST /api/courier/bookings/:id/refresh-status': { kind: 'any', capabilities: ['view_courier', 'manage_courier', 'dispatch_orders'], description: 'Refresh tracking status for a single booking from Steadfast' },
  'GET /api/courier/settlement-batches': { kind: 'any', capabilities: ['reconcile_courier', 'view_accounts', 'manage_accounting'], description: 'List courier settlement batches' },
  'GET /api/courier/settlement-batches/:id': { kind: 'any', capabilities: ['reconcile_courier', 'view_accounts', 'manage_accounting'], description: 'Read courier settlement batch' },
  'POST /api/courier/settlement-batches': { kind: 'any', capabilities: ['reconcile_courier', 'manage_accounting'], description: 'Create courier settlement batch' },
  'PUT /api/courier/settlement-batches/:id': { kind: 'any', capabilities: ['reconcile_courier', 'manage_accounting'], description: 'Update courier settlement batch' },
  'POST /api/courier/settlement-batches/:id/post': { kind: 'any', capabilities: ['reconcile_courier', 'manage_accounting'], description: 'Post courier settlement batch to GL' },
  'DELETE /api/courier/settlement-batches/:id': { kind: 'any', capabilities: ['reconcile_courier', 'manage_accounting'], description: 'Delete draft courier settlement batch' },
  'GET /api/courier/webhooks/logs': { kind: 'any', capabilities: ['view_courier', 'manage_courier'], description: 'View courier webhook logs' },
  'POST /api/courier/webhooks/simulate': { kind: 'owner_only', description: 'Simulate Steadfast webhook (Owner only)' },
  'POST /api/courier/sync-all': { kind: 'any', capabilities: ['manage_courier', 'dispatch_orders'], description: 'Batch sync active consignments' },
  'GET /api/courier/health': { kind: 'any', capabilities: ['view_courier', 'manage_courier', 'reconcile_courier'], description: 'Read Steadfast API connection state, rate limit state, and merchant balance' },
  'GET /api/courier/analytics': { kind: 'any', capabilities: ['view_courier', 'manage_courier', 'reconcile_courier', 'view_accounts', 'manage_accounting'], description: 'Read aggregated courier shipment, COD settlement, status distribution, and confirmed charge analytics' },
  'GET /api/courier/return-requests': { kind: 'any', capabilities: ['view_courier', 'manage_courier', 'process_returns', 'reconcile_courier'], description: 'List Steadfast courier return requests' },
  'POST /api/courier/return-requests': { kind: 'any', capabilities: ['manage_courier', 'process_returns'], description: 'Create Steadfast courier return request' },
  'POST /api/courier/return-requests/sync': { kind: 'any', capabilities: ['manage_courier', 'process_returns'], description: 'Sync return requests from Steadfast API' },
  'GET /api/courier/payments': { kind: 'any', capabilities: ['reconcile_courier', 'view_accounts', 'manage_accounting'], description: 'Fetch Steadfast payout/payment history' },
  'GET /api/courier/providers': { kind: 'any', capabilities: ['view_courier', 'create_edit_orders', 'pack_orders', 'reconcile_courier'], description: 'List configured courier providers (Steadfast active; Pathao & CarryBee disabled by default)' },
  'PUT /api/courier/providers/:id/toggle': { kind: 'owner_only', description: 'Enable or disable non-default courier providers (Owner only)' },
  'GET /api/courier/pricing-agreements': { kind: 'any', capabilities: ['view_courier', 'reconcile_courier', 'view_accounts'], description: 'List effective-dated courier pricing agreements' },
  'POST /api/courier/pricing-agreements': { kind: 'any', capabilities: ['manage_courier', 'reconcile_courier', 'manage_accounting'], description: 'Create effective-dated courier pricing agreement' },
  'PUT /api/courier/pricing-agreements/:id': { kind: 'any', capabilities: ['manage_courier', 'reconcile_courier', 'manage_accounting'], description: 'Update effective-dated courier pricing agreement' },
  'GET /api/courier/config': { kind: 'owner_only', description: 'Read masked Steadfast API config (Owner only)' },
  'PUT /api/courier/config': { kind: 'owner_only', description: 'Update Steadfast API credentials (Owner only)' },
  'POST /api/courier/config/test': { kind: 'owner_only', description: 'Test Steadfast API credentials (Owner only)' },

  // Customers & Outlet Membership (Mirage Scent Club)
  'GET /api/customers': { kind: 'any', capabilities: ['view_customers', 'view_sales_orders', 'view_crm'], description: 'List customers' },
  'POST /api/customers': { kind: 'any', capabilities: ['manage_customers', 'create_edit_orders', 'manage_accounts', 'manage_accounting'], description: 'Create customer record' },
  'GET /api/customers/:id': { kind: 'any', capabilities: ['view_customers', 'view_sales_orders', 'view_crm'], description: 'Read customer profile' },
  'GET /api/customers/:id/rfm': { kind: 'any', capabilities: ['view_customers', 'view_sales_orders', 'view_crm'], description: 'Read deterministic Customer RFM & reliability breakdown' },
  'PUT /api/customers/:id/type': { kind: 'any', capabilities: ['manage_customers'], description: 'Update customer retail/wholesale type' },
  'PUT /api/customers/:id/rating': { kind: 'any', capabilities: ['manage_customers'], description: 'Update customer rating' },
  'GET /api/customers/:id/item-history': { kind: 'any', capabilities: ['view_customers', 'view_crm'], description: 'Read customer item purchase history' },
  'GET /api/membership': { kind: 'any', capabilities: ['view_customers', 'view_crm', 'view_sales_orders', 'create_edit_orders'], description: 'Read outlet membership dashboard, member directory, and point ledger' },
  'POST /api/membership/enroll': { kind: 'any', capabilities: ['manage_customers', 'create_edit_orders'], description: 'Enroll retail customer into Mirage Scent Club membership' },
  'PUT /api/membership/members/:id': { kind: 'any', capabilities: ['manage_customers', 'create_edit_orders'], description: 'Update member birthday month, notes, or enrollment status' },
  'POST /api/membership/points/adjust': { kind: 'any', capabilities: ['manage_customers', 'manage_accounts'], description: 'Grant bonus points or adjust member points balance' },
  'PUT /api/membership/settings': { kind: 'any', capabilities: ['system_settings', 'manage_customers'], description: 'Update Mirage Scent Club tier thresholds and earn/redeem rules' },

  // Suppliers & Purchasing
  'GET /api/suppliers': { kind: 'any', capabilities: ['view_purchasing', 'manage_suppliers', 'manage_purchases', 'view_accounts'], description: 'List suppliers' },
  'GET /api/suppliers/:id': { kind: 'any', capabilities: ['view_purchasing', 'manage_suppliers', 'manage_purchases', 'view_accounts'], description: 'Read supplier profile' },
  'POST /api/suppliers': { kind: 'any', capabilities: ['manage_suppliers'], description: 'Create supplier' },
  'PUT /api/suppliers/:id': { kind: 'any', capabilities: ['manage_suppliers'], description: 'Update supplier' },
  'POST /api/suppliers/:id/pay': { kind: 'any', capabilities: ['manage_accounting', 'manage_accounts'], description: 'Record supplier payment' },
  'GET /api/suppliers/:id/payments': { kind: 'any', capabilities: ['view_purchasing', 'manage_suppliers', 'view_accounts'], description: 'List supplier payments' },
  'GET /api/suppliers/:id/statement': { kind: 'any', capabilities: ['view_purchasing', 'manage_suppliers', 'view_accounts'], description: 'Read supplier statement' },
  'GET /api/purchasing/orders': { kind: 'any', capabilities: ['view_purchasing', 'manage_purchases', 'receive_inventory'], description: 'List purchase orders' },
  'GET /api/purchasing/orders/:id': { kind: 'any', capabilities: ['view_purchasing', 'manage_purchases', 'receive_inventory'], description: 'Read purchase order' },
  'POST /api/purchasing/orders': { kind: 'any', capabilities: ['manage_purchases'], description: 'Create purchase order' },
  'PUT /api/purchasing/orders/:id/status': { kind: 'any', capabilities: ['manage_purchases'], description: 'Update purchase order status' },
  'POST /api/purchasing/orders/:id/receive': { kind: 'any', capabilities: ['receive_inventory', 'receive_stock'], description: 'Receive purchase order items' },
  'GET /api/purchasing/returns': { kind: 'any', capabilities: ['view_purchasing', 'manage_purchases'], description: 'List purchase returns' },
  'POST /api/purchasing/returns': { kind: 'any', capabilities: ['manage_purchases'], description: 'Create purchase return' },

  // Customer Returns
  'GET /api/returns': { kind: 'any', capabilities: ['process_returns', 'view_sales_orders', 'view_accounts'], description: 'List customer returns' },
  'GET /api/returns/summary': { kind: 'any', capabilities: ['process_returns', 'view_sales_orders', 'view_accounts'], description: 'Read returns summary' },
  'GET /api/returns/:id': { kind: 'any', capabilities: ['process_returns', 'view_sales_orders', 'view_accounts'], description: 'Read return record' },
  'POST /api/returns': { kind: 'any', capabilities: ['process_returns'], description: 'Create customer return' },
  'POST /api/returns/:id/update-fee': { kind: 'any', capabilities: ['process_returns', 'manage_accounts'], description: 'Update return/RTO courier fee' },

  // Accounting & Finance
  'GET /api/accounting/reconciliation': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting', 'reconcile_courier'], description: 'Read accounting reconciliation summary' },
  'POST /api/accounting/reconcile-bank': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Reconcile bank account' },
  'POST /api/accounting/reconcile-mfs': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Reconcile MFS wallet' },
  'GET /api/accounting/accounts': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'Read chart of accounts' },
  'GET /api/accounting/journal': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'Read journal entries' },
  'POST /api/accounting/journal': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Post manual journal entry' },
  'POST /api/accounting/journal/:id/reverse': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Reverse journal entry' },
  'PUT /api/accounting/journal': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Modify journal entry (blocked)' },
  'PUT /api/accounting/journal/:id': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Modify journal entry (blocked)' },
  'DELETE /api/accounting/journal': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Delete journal entry (blocked)' },
  'DELETE /api/accounting/journal/:id': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Delete journal entry (blocked)' },
  'GET /api/accounting/reports/trial-balance': { kind: 'any', capabilities: ['view_accounts', 'view_full_accounting_pnl', 'manage_accounting'], description: 'Read trial balance' },
  'GET /api/accounting/trial-balance': { kind: 'any', capabilities: ['view_accounts', 'view_full_accounting_pnl', 'manage_accounting'], description: 'Read trial balance alias' },
  'GET /api/accounting/payment-accounts': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting', 'record_order_payment'], description: 'List payment accounts' },
  'GET /api/accounting/payment-accounts/:id': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'Read payment account' },
  'POST /api/accounting/payment-accounts': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Create payment account' },
  'PUT /api/accounting/payment-accounts/:id': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Update payment account' },
  'POST /api/accounting/payment-accounts/:id/toggle-active': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Toggle payment account active status' },
  'POST /api/accounting/payment-accounts/transfer': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Transfer funds between payment accounts' },
  'POST /api/accounting/payment-accounts/deposit': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Record capital/other deposit' },
  'POST /api/accounting/payment-accounts/withdraw': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Record owner withdrawal' },
  'GET /api/accounting/payment-accounts/:id/statement': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'Read payment account statement' },
  'GET /api/accounting/financial-transactions': { kind: 'any', capabilities: ['view_accounts', 'view_sales_financial_ledger', 'manage_accounts', 'manage_accounting'], description: 'Read financial transactions feed' },
  'GET /api/accounting/financial-feed-aggregated': { kind: 'any', capabilities: ['view_accounts', 'view_sales_financial_ledger', 'manage_accounts', 'manage_accounting'], description: 'Read aggregated financial feed' },
  'GET /api/accounting/transfers': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'List internal transfers' },
  'GET /api/accounting/manual-adjustments': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'List manual accounting adjustments' },
  'POST /api/accounting/manual-adjustments': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Create manual accounting adjustment' },
  'POST /api/accounting/manual-adjustments/:id/void': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Void manual accounting adjustment' },
  'POST /api/accounting/opening-balance': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Set opening accounting balances' },
  'GET /api/accounting/reports/pnl': { kind: 'any', capabilities: ['view_full_accounting_pnl', 'view_accounts', 'manage_accounting'], description: 'Read Profit & Loss report' },
  'GET /api/accounting/reports/balance-sheet': { kind: 'any', capabilities: ['view_full_accounting_pnl', 'view_accounts', 'manage_accounting'], description: 'Read Balance Sheet report' },
  'GET /api/accounting/reports/payment-accounts': { kind: 'any', capabilities: ['view_accounts', 'view_full_accounting_pnl', 'manage_accounting'], description: 'Read payment accounts summary report' },
  'GET /api/accounting/reports/daily-control': { kind: 'any', capabilities: ['view_accounts', 'view_full_accounting_pnl', 'manage_accounting'], description: 'Read daily business control report' },
  'GET /api/accounting/reports/cross-check': { kind: 'any', capabilities: ['view_accounts', 'view_full_accounting_pnl', 'manage_accounting'], description: 'Read financial cross-check report' },
  'GET /api/dashboard/owner-overview': {
    kind: 'any',
    capabilities: ['view_full_accounting_pnl', 'manage_accounting', 'view_reports'],
    description: 'Read Owner Overview executive dashboard (financials, wholesale, credit A/R, payables, courier control)',
  },
  'GET /api/accounting/tax': { kind: 'any', capabilities: ['view_accounts', 'view_full_accounting_pnl', 'manage_accounting'], description: 'Read VAT/Tax summary' },
  'POST /api/accounting/tax/deposit': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Record VAT/Tax treasury deposit' },
  'GET /api/accounting/cash-register': { kind: 'any', capabilities: ['view_accounts', 'manage_cashier_closing', 'manage_accounts'], description: 'Read cash register logs' },
  'POST /api/accounting/cash-register/reconcile': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Reconcile daily cash register' },

  // Finance -> Receive / Pay Money
  'GET /api/finance/receive-pay/summary': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'Read Receive / Pay Money summary across customers and suppliers' },
  'GET /api/finance/receive-pay/party/:partyType/:partyId': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'Read customer or supplier ledger statement and unpaid invoices' },
  'GET /api/finance/receive-pay/:id': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'Read single Receive / Pay Money voucher' },
  'POST /api/finance/receive-pay': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting', 'record_order_payment'], description: 'Record Receive / Pay Money voucher, advance apply, or refund' },
  'PUT /api/finance/receive-pay/:id': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Edit Receive / Pay Money voucher' },
  'POST /api/finance/receive-pay/:id/reverse': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Reverse Receive / Pay Money voucher and restore balances' },

  // Cashier Daily Closings
  'GET /api/cashier-closings': { kind: 'any', capabilities: ['manage_cashier_closing', 'view_accounts', 'manage_accounting'], description: 'List cashier closings' },
  'GET /api/cashier-closings/active': { kind: 'any', capabilities: ['manage_cashier_closing', 'manage_accounts', 'manage_accounting'], description: 'Get or initialize active cashier closing' },
  'POST /api/cashier-closings/start': { kind: 'any', capabilities: ['manage_cashier_closing', 'manage_accounts', 'manage_accounting'], description: 'Start cashier closing shift' },
  'POST /api/cashier-closings/:id/expense': { kind: 'any', capabilities: ['manage_cashier_closing', 'manage_accounts', 'manage_accounting'], description: 'Add cash expense to closing' },
  'POST /api/cashier-closings/:id/submit': { kind: 'any', capabilities: ['manage_cashier_closing', 'manage_accounts', 'manage_accounting'], description: 'Submit cashier closing for review' },
  'POST /api/cashier-closings/:id/review': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Approve or reject cashier closing' },

  // Expenses
  'GET /api/accounting/expenses': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'List expenses' },
  'GET /api/accounting/expenses/query': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'Query paginated expenses' },
  'POST /api/accounting/expenses': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Record business expense' },
  'POST /api/accounting/expenses/:id/void': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Void business expense' },
  'GET /api/accounting/expense-categories': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'List expense categories' },
  'POST /api/accounting/expense-categories': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Create expense category' },
  'PUT /api/accounting/expense-categories/:id': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Update expense category' },
  'DELETE /api/accounting/expense-categories/:id': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Delete expense category' },
  'GET /api/accounting/expense-templates': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'List expense templates' },
  'POST /api/accounting/expense-templates': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Create expense template' },
  'PUT /api/accounting/expense-templates/:id': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Update expense template' },
  'DELETE /api/accounting/expense-templates/:id': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Delete expense template' },
  'GET /api/accounting/expense-budgets': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'List expense budgets' },
  'POST /api/accounting/expense-budgets': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Create expense budget' },
  'PUT /api/accounting/expense-budgets/:id': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Update expense budget' },
  'DELETE /api/accounting/expense-budgets/:id': { kind: 'any', capabilities: ['manage_accounts', 'manage_accounting'], description: 'Delete expense budget' },
  'GET /api/accounting/expense-schedules': { kind: 'any', capabilities: ['view_accounts', 'manage_accounts', 'manage_accounting'], description: 'List recurring expense schedules' },

  // Legacy Employees & Payroll
  'GET /api/employees': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'view_salary_data'], description: 'List legacy employee records' },
  'POST /api/employees': { kind: 'any', capabilities: ['manage_hr'], description: 'Create legacy employee record' },
  'PUT /api/employees/:id': { kind: 'any', capabilities: ['manage_hr'], description: 'Update legacy employee record' },
  'GET /api/accounting/payroll': { kind: 'any', capabilities: ['view_salary_data', 'manage_payroll'], description: 'List payroll records' },
  'POST /api/accounting/payroll': { kind: 'any', capabilities: ['manage_payroll'], description: 'Process payroll payout' },

  // HR & Staff Module (self-service routes scoped inside handlers)
  'GET /api/hr/dashboard': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr'], description: 'Read HR executive dashboard metrics' },
  'GET /api/hr/settings': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr'], description: 'Read HR policy settings' },
  'PUT /api/hr/settings': { kind: 'any', capabilities: ['manage_hr'], description: 'Update HR policy settings' },
  'GET /api/hr/departments': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance', 'view_own_employee_portal'], description: 'List HR departments' },
  'POST /api/hr/departments': { kind: 'any', capabilities: ['manage_hr'], description: 'Create HR department' },
  'PUT /api/hr/departments/:id': { kind: 'any', capabilities: ['manage_hr'], description: 'Update HR department' },
  'GET /api/hr/designations': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance', 'view_own_employee_portal'], description: 'List HR designations' },
  'POST /api/hr/designations': { kind: 'any', capabilities: ['manage_hr'], description: 'Create HR designation' },
  'PUT /api/hr/designations/:id': { kind: 'any', capabilities: ['manage_hr'], description: 'Update HR designation' },
  'GET /api/hr/branches': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance', 'view_own_employee_portal'], description: 'List HR branches' },
  'POST /api/hr/branches': { kind: 'any', capabilities: ['manage_hr'], description: 'Create HR branch' },
  'PUT /api/hr/branches/:id': { kind: 'any', capabilities: ['manage_hr'], description: 'Update HR branch' },
  'GET /api/hr/shifts': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance', 'view_own_employee_portal'], description: 'List HR shifts' },
  'POST /api/hr/shifts': { kind: 'any', capabilities: ['manage_hr'], description: 'Create HR shift' },
  'PUT /api/hr/shifts/:id': { kind: 'any', capabilities: ['manage_hr'], description: 'Update HR shift' },
  'GET /api/hr/holidays': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance', 'view_own_employee_portal'], description: 'List HR holidays' },
  'POST /api/hr/holidays': { kind: 'any', capabilities: ['manage_hr'], description: 'Create HR holiday' },
  'DELETE /api/hr/holidays/:id': { kind: 'any', capabilities: ['manage_hr'], description: 'Delete HR holiday' },
  'GET /api/hr/employees': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance', 'view_own_employee_portal'], description: 'List employees (scoped to self for employee portal users)' },
  'GET /api/hr/employees/:id': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance', 'view_own_employee_portal'], description: 'Read employee record (scoped to self for employee portal users)' },
  'POST /api/hr/employees': { kind: 'any', capabilities: ['manage_hr'], description: 'Create employee record' },
  'PUT /api/hr/employees/:id': { kind: 'any', capabilities: ['manage_hr'], description: 'Update employee record' },
  'POST /api/hr/employees/:id/documents': { kind: 'any', capabilities: ['manage_hr'], description: 'Add employee document' },
  'DELETE /api/hr/employees/:id/documents/:docId': { kind: 'any', capabilities: ['manage_hr'], description: 'Remove employee document' },
  'GET /api/hr/attendance': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_attendance', 'view_own_employee_portal'], description: 'List attendance logs (scoped to self for portal users)' },
  'POST /api/hr/attendance/punch': { kind: 'any', capabilities: ['manage_hr', 'approve_attendance', 'view_own_employee_portal'], description: 'Clock in/out punch (scoped to self for portal users)' },
  'POST /api/hr/attendance/manual': { kind: 'any', capabilities: ['manage_hr', 'approve_attendance'], description: 'Record manual attendance' },
  'GET /api/hr/attendance/regularizations': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_attendance', 'view_own_employee_portal'], description: 'List attendance regularizations (scoped to self for portal users)' },
  'POST /api/hr/attendance/regularizations': { kind: 'any', capabilities: ['manage_hr', 'approve_attendance', 'view_own_employee_portal'], description: 'Submit attendance regularization (scoped to self for portal users)' },
  'PUT /api/hr/attendance/regularizations/:id': { kind: 'any', capabilities: ['manage_hr', 'approve_attendance'], description: 'Review attendance regularization' },
  'GET /api/hr/leaves/types': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance', 'view_own_employee_portal'], description: 'List leave types' },
  'POST /api/hr/leaves/types': { kind: 'any', capabilities: ['manage_hr'], description: 'Create leave type' },
  'PUT /api/hr/leaves/types/:id': { kind: 'any', capabilities: ['manage_hr'], description: 'Update leave type' },
  'GET /api/hr/leaves/requests': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_leave', 'view_own_employee_portal'], description: 'List leave requests (scoped to self for portal users)' },
  'POST /api/hr/leaves/requests': { kind: 'any', capabilities: ['manage_hr', 'approve_leave', 'view_own_employee_portal'], description: 'Submit leave request (scoped to self for portal users)' },
  'PUT /api/hr/leaves/requests/:id/review': { kind: 'any', capabilities: ['manage_hr', 'approve_leave'], description: 'Approve or reject leave request' },
  'POST /api/hr/leaves/adjust-balance': { kind: 'any', capabilities: ['manage_hr', 'approve_leave'], description: 'Adjust employee leave balance' },
  'GET /api/hr/advances': { kind: 'any', capabilities: ['manage_hr', 'manage_payroll', 'view_salary_data', 'view_own_employee_portal'], description: 'List salary advances (scoped to self for portal users)' },
  'POST /api/hr/advances/request': { kind: 'any', capabilities: ['manage_hr', 'manage_payroll', 'view_own_employee_portal'], description: 'Request salary advance (scoped to self for portal users)' },
  'POST /api/hr/advances/:id/disburse': { kind: 'any', capabilities: ['manage_payroll'], description: 'Disburse approved salary advance' },
  'GET /api/hr/payroll/calculate': { kind: 'any', capabilities: ['view_salary_data', 'manage_payroll'], description: 'Calculate monthly HR payroll' },
  'POST /api/hr/payroll/override': { kind: 'any', capabilities: ['manage_payroll'], description: 'Override employee payroll line' },
  'POST /api/hr/payroll/finalize': { kind: 'any', capabilities: ['manage_payroll'], description: 'Finalize monthly payroll run' },
  'GET /api/hr/recruitment/jobs': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr'], description: 'List recruitment job requisitions' },
  'POST /api/hr/recruitment/jobs': { kind: 'any', capabilities: ['manage_hr'], description: 'Create job requisition' },
  'PUT /api/hr/recruitment/jobs/:id': { kind: 'any', capabilities: ['manage_hr'], description: 'Update job requisition' },
  'GET /api/hr/recruitment/candidates': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr'], description: 'List job candidates' },
  'POST /api/hr/recruitment/candidates': { kind: 'any', capabilities: ['manage_hr'], description: 'Add job candidate' },
  'PUT /api/hr/recruitment/candidates/:id/stage': { kind: 'any', capabilities: ['manage_hr'], description: 'Update candidate stage' },
  'POST /api/hr/recruitment/candidates/:id/hire': { kind: 'any', capabilities: ['manage_hr'], description: 'Hire candidate into employee directory' },
  'GET /api/hr/performance/goals': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'view_own_employee_portal'], description: 'List performance goals (scoped to self for portal users)' },
  'POST /api/hr/performance/goals': { kind: 'any', capabilities: ['manage_hr'], description: 'Create performance goal' },
  'PUT /api/hr/performance/goals/:id': { kind: 'any', capabilities: ['manage_hr'], description: 'Update performance goal' },
  'GET /api/hr/performance/reviews': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'view_own_employee_portal'], description: 'List performance reviews (scoped to self for portal users)' },
  'POST /api/hr/performance/reviews': { kind: 'any', capabilities: ['manage_hr'], description: 'Create performance review' },
  'GET /api/hr/exits': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr'], description: 'List employee offboardings' },
  'GET /api/hr/exits/:id/calculate-fnf': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'manage_payroll'], description: 'Calculate full and final exit settlement breakdown' },
  'POST /api/hr/exits/initiate': { kind: 'any', capabilities: ['manage_hr'], description: 'Initiate employee exit' },
  'PUT /api/hr/exits/:id/clearance': { kind: 'any', capabilities: ['manage_hr'], description: 'Update exit clearance checklist' },
  'POST /api/hr/exits/:id/settle': { kind: 'any', capabilities: ['manage_hr', 'manage_payroll'], description: 'Finalize employee exit settlement' },
  'GET /api/hr/notifications': { kind: 'any', capabilities: ['view_hr_module', 'manage_hr', 'approve_leave', 'approve_attendance', 'view_own_employee_portal'], description: 'Read HR notifications' },

  // Approvals & Audit Log
  'GET /api/approvals': { kind: 'any', capabilities: ['view_approvals', 'manage_approvals'], description: 'List approval requests' },
  'POST /api/approvals': { kind: 'authenticated', description: 'Submit an approval request' },
  'POST /api/approvals/:id/review': { kind: 'any', capabilities: ['manage_approvals'], description: 'Approve or reject approval request' },
  'GET /api/audit-log': { kind: 'any', capabilities: ['view_audit_log'], description: 'Read immutable audit log' },

  // Pricing & Market Intelligence
  'GET /api/pricing/rules': { kind: 'any', capabilities: ['view_pricing', 'manage_pricing'], description: 'List pricing margin rules' },
  'POST /api/pricing/rules': { kind: 'any', capabilities: ['manage_pricing'], description: 'Create or update pricing rule' },
  'GET /api/pricing/competitors': { kind: 'any', capabilities: ['view_pricing', 'manage_pricing'], description: 'List competitor price observations' },
  'POST /api/pricing/competitors': { kind: 'any', capabilities: ['manage_pricing'], description: 'Record competitor price observation' },
  'PUT /api/pricing/competitors/:id': { kind: 'any', capabilities: ['manage_pricing'], description: 'Update competitor price observation' },
  'DELETE /api/pricing/competitors/:id': { kind: 'any', capabilities: ['manage_pricing'], description: 'Delete competitor price observation' },
  'GET /api/pricing/market-intelligence': { kind: 'any', capabilities: ['view_pricing', 'manage_pricing'], description: 'Read Market Intelligence matrix workspace data' },
  'GET /api/pricing/competitors-meta': { kind: 'any', capabilities: ['view_pricing', 'manage_pricing'], description: 'List configured market competitors' },
  'POST /api/pricing/competitors-meta': { kind: 'any', capabilities: ['manage_pricing'], description: 'Create market competitor column' },
  'PUT /api/pricing/competitors-meta/reorder': { kind: 'any', capabilities: ['manage_pricing'], description: 'Reorder market competitor columns' },
  'PUT /api/pricing/competitors-meta/:id': { kind: 'any', capabilities: ['manage_pricing'], description: 'Update or rename market competitor' },
  'DELETE /api/pricing/competitors-meta/:id': { kind: 'any', capabilities: ['manage_pricing'], description: 'Delete market competitor' },
  'GET /api/pricing/tracked-products': { kind: 'any', capabilities: ['view_pricing', 'manage_pricing'], description: 'List tracked products for Market Intelligence' },
  'POST /api/pricing/tracked-products': { kind: 'any', capabilities: ['manage_pricing'], description: 'Add tracked product to Market Intelligence' },
  'DELETE /api/pricing/tracked-products/:productId': { kind: 'any', capabilities: ['manage_pricing'], description: 'Remove tracked product from Market Intelligence' },
  'GET /api/pricing/market-settings': { kind: 'any', capabilities: ['view_pricing', 'manage_pricing'], description: 'Read Market Intelligence global pricing adjustment setting' },
  'PUT /api/pricing/market-settings': { kind: 'any', capabilities: ['manage_pricing'], description: 'Update Market Intelligence global pricing adjustment setting' },
  'GET /api/pricing/campaigns': { kind: 'any', capabilities: ['view_pricing', 'manage_pricing', 'manage_campaigns'], description: 'List pricing campaigns' },
  'POST /api/pricing/campaigns': { kind: 'any', capabilities: ['manage_campaigns', 'manage_pricing'], description: 'Create pricing campaign' },
  'PUT /api/pricing/campaigns/:id/toggle': { kind: 'any', capabilities: ['manage_campaigns', 'manage_pricing'], description: 'Toggle pricing campaign' },
  'GET /api/pricing/suggestions': { kind: 'any', capabilities: ['view_pricing', 'manage_pricing'], description: 'Read repricing suggestions' },
  'POST /api/pricing/apply': { kind: 'any', capabilities: ['manage_pricing', 'edit_product_prices'], description: 'Apply repricing decision to product' },

  // Security, 2FA, Backups & System Health (Owner only)
  'GET /api/security/settings': { kind: 'owner_only', description: 'Read security settings (Owner only)' },
  'PUT /api/security/settings': { kind: 'owner_only', description: 'Update security settings (Owner only)' },
  'POST /api/security/2fa/setup': { kind: 'owner_only', description: 'Setup 2FA secret (Owner only)' },
  'POST /api/security/2fa/verify': { kind: 'owner_only', description: 'Verify and enable 2FA (Owner only)' },
  'POST /api/security/2fa/disable': { kind: 'owner_only', description: 'Disable 2FA (Owner only)' },
  'GET /api/backups': { kind: 'owner_only', description: 'List backup snapshots (Owner only)' },
  'POST /api/backups/create': { kind: 'owner_only', description: 'Create backup snapshot (Owner only)' },
  'GET /api/backups/:id/download': { kind: 'owner_only', description: 'Download backup snapshot (Owner only)' },
  'POST /api/backups/restore': { kind: 'owner_only', description: 'Restore system from backup (Owner only)' },
  'GET /api/cloud-sync/state': { kind: 'owner_only', description: 'Export sanitized ERP state for Firestore cloud sync (Owner only)' },
  'POST /api/cloud-sync/state': { kind: 'owner_only', description: 'Restore ERP state from Firestore cloud sync (Owner only)' },
  'GET /api/system/health': { kind: 'owner_only', description: 'Read system health diagnostics (Owner only)' },

  // Packaging Materials & Operations
  'GET /api/packaging/materials': { kind: 'any', capabilities: ['view_packaging', 'pack_orders', 'manage_packaging'], description: 'List packaging materials (cost stripped without view_cost_margin)' },
  'POST /api/packaging/materials': { kind: 'any', capabilities: ['manage_packaging'], description: 'Create packaging material' },
  'PUT /api/packaging/materials/:id': { kind: 'any', capabilities: ['manage_packaging'], description: 'Update packaging material' },
  'DELETE /api/packaging/materials/:id': { kind: 'any', capabilities: ['manage_packaging'], description: 'Archive packaging material' },
  'PUT /api/packaging/materials/:id/restore': { kind: 'any', capabilities: ['manage_packaging'], description: 'Restore packaging material' },
  'GET /api/packaging/convert': { kind: 'any', capabilities: ['view_packaging', 'manage_packaging'], description: 'Convert packaging weight to pieces' },
  'GET /api/packaging/movements': { kind: 'any', capabilities: ['view_packaging', 'manage_packaging'], description: 'List packaging stock movements' },
  'GET /api/packaging/rules': { kind: 'any', capabilities: ['manage_packaging_rules'], description: 'List packaging auto-deduction rules' },
  'POST /api/packaging/rules': { kind: 'any', capabilities: ['manage_packaging_rules'], description: 'Create packaging rule' },
  'PUT /api/packaging/rules/:id': { kind: 'any', capabilities: ['manage_packaging_rules'], description: 'Update packaging rule' },
  'DELETE /api/packaging/rules/:id': { kind: 'any', capabilities: ['manage_packaging_rules'], description: 'Delete packaging rule' },
  'GET /api/packaging/counts': { kind: 'any', capabilities: ['view_packaging', 'manage_packaging', 'pack_orders'], description: 'List packaging stock counts' },
  'POST /api/packaging/counts': { kind: 'any', capabilities: ['view_packaging', 'manage_packaging', 'pack_orders'], description: 'Record packaging stock count' },
  'POST /api/packaging/counts/:id/void': { kind: 'any', capabilities: ['view_packaging', 'manage_packaging', 'pack_orders'], description: 'Void packaging stock count' },
  'GET /api/packaging/settings': { kind: 'any', capabilities: ['manage_packaging_rules'], description: 'Read packaging cover settings' },
  'PUT /api/packaging/settings': { kind: 'any', capabilities: ['manage_packaging_rules'], description: 'Update packaging cover settings' },
  'GET /api/packaging/reports/usage': { kind: 'any', capabilities: ['view_packaging', 'manage_packaging', 'view_reports'], description: 'Read packaging usage report' },
  'GET /api/packaging/report': { kind: 'any', capabilities: ['view_packaging', 'manage_packaging', 'view_reports'], description: 'Read packaging usage report alias' },
  'POST /api/packaging/report/close': { kind: 'any', capabilities: ['manage_packaging_rules'], description: 'Close monthly packaging period' },
  'GET /api/packaging/buy-list': { kind: 'any', capabilities: ['view_packaging', 'manage_packaging', 'pack_orders'], description: 'Read packaging buy-list' },
  'GET /api/packaging/purchases': { kind: 'any', capabilities: ['view_packaging', 'manage_packaging', 'view_purchasing'], description: 'List packaging purchases' },
  'POST /api/packaging/purchases': { kind: 'any', capabilities: ['manage_packaging', 'manage_purchases'], description: 'Record packaging purchase' },
  'PUT /api/packaging/purchases/:id': { kind: 'any', capabilities: ['manage_packaging', 'manage_purchases'], description: 'Edit packaging purchase' },
  'POST /api/packaging/purchases/:id/void': { kind: 'any', capabilities: ['manage_packaging', 'manage_purchases'], description: 'Void packaging purchase' },
  'POST /api/packaging/adjustments': { kind: 'any', capabilities: ['manage_packaging'], description: 'Record packaging stock adjustment' },
  'POST /api/packaging/movements/:id/reverse': { kind: 'any', capabilities: ['manage_packaging'], description: 'Reverse packaging movement' },
  'GET /api/packaging/ledger-check': { kind: 'any', capabilities: ['manage_packaging_rules'], description: 'Verify packaging ledger invariants' },

  // CRM & Customer Experience
  'GET /api/crm/dashboard': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'Read CRM dashboard metrics' },
  'GET /api/crm/leads': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List CRM leads' },
  'GET /api/crm/leads/:id': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'Read CRM lead' },
  'POST /api/crm/leads': { kind: 'any', capabilities: ['manage_leads', 'manage_crm'], description: 'Create CRM lead' },
  'PUT /api/crm/leads/:id': { kind: 'any', capabilities: ['manage_leads', 'manage_crm'], description: 'Update CRM lead' },
  'PUT /api/crm/leads/:id/stage': { kind: 'any', capabilities: ['manage_leads', 'manage_crm'], description: 'Change CRM lead stage' },
  'POST /api/crm/leads/:id/convert': { kind: 'any', capabilities: ['manage_leads', 'manage_crm'], description: 'Convert CRM lead to order' },
  'GET /api/crm/interactions': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List CRM interactions' },
  'POST /api/crm/interactions': { kind: 'any', capabilities: ['manage_crm', 'manage_leads'], description: 'Log CRM interaction' },
  'GET /api/crm/tasks': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List CRM tasks' },
  'POST /api/crm/tasks': { kind: 'any', capabilities: ['manage_tasks', 'manage_crm'], description: 'Create CRM task' },
  'PUT /api/crm/tasks/:id': { kind: 'any', capabilities: ['manage_tasks', 'manage_crm'], description: 'Update CRM task' },
  'POST /api/crm/tasks/:id/complete': { kind: 'any', capabilities: ['manage_tasks', 'manage_crm'], description: 'Complete CRM task' },
  'POST /api/crm/tasks/:id/snooze': { kind: 'any', capabilities: ['manage_tasks', 'manage_crm'], description: 'Snooze CRM task' },
  'GET /api/crm/customers/:id/360': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'Read Customer 360 profile' },
  'GET /api/crm/customers/:id/timeline': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'Read Customer CRM timeline' },
  'POST /api/crm/customers/:id/lifecycle/override': { kind: 'any', capabilities: ['manage_crm'], description: 'Override customer lifecycle stage' },
  'POST /api/crm/customers/:id/lifecycle/clear': { kind: 'any', capabilities: ['manage_crm'], description: 'Clear customer lifecycle override' },
  'GET /api/crm/customers/:id/preferences': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'Read customer fragrance preferences' },
  'PUT /api/crm/customers/:id/preferences': { kind: 'any', capabilities: ['manage_crm'], description: 'Update customer fragrance preferences' },
  'GET /api/crm/tags': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List CRM tags' },
  'POST /api/crm/tags': { kind: 'any', capabilities: ['manage_crm'], description: 'Create CRM tag' },
  'POST /api/crm/customers/:id/tags': { kind: 'any', capabilities: ['manage_crm'], description: 'Add CRM tag to customer' },
  'DELETE /api/crm/customers/:id/tags/:tag_id': { kind: 'any', capabilities: ['manage_crm'], description: 'Remove CRM tag from customer' },
  'POST /api/crm/customers/bulk-tag': { kind: 'any', capabilities: ['manage_crm'], description: 'Bulk tag CRM customers' },
  'POST /api/crm/segments/filter': { kind: 'any', capabilities: ['view_crm', 'manage_crm', 'export_crm'], description: 'Filter CRM customer segment' },
  'POST /api/crm/segments/export': { kind: 'any', capabilities: ['export_crm', 'manage_crm'], description: 'Export CRM segment CSV' },
  'GET /api/crm/tickets': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List CRM support tickets' },
  'POST /api/crm/tickets': { kind: 'any', capabilities: ['manage_tickets', 'manage_crm'], description: 'Create CRM support ticket' },
  'PUT /api/crm/tickets/:id': { kind: 'any', capabilities: ['manage_tickets', 'manage_crm'], description: 'Update CRM support ticket' },
  'POST /api/crm/tickets/:id/resolve': { kind: 'any', capabilities: ['manage_tickets', 'manage_crm'], description: 'Resolve CRM support ticket' },
  'GET /api/crm/feedback': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List customer feedback' },
  'POST /api/crm/feedback': { kind: 'any', capabilities: ['manage_crm'], description: 'Record customer feedback' },
  'GET /api/crm/special-dates': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List special dates' },
  'GET /api/crm/special-dates/upcoming': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List upcoming special dates' },
  'POST /api/crm/special-dates': { kind: 'any', capabilities: ['manage_crm'], description: 'Add special date' },
  'DELETE /api/crm/special-dates/:id': { kind: 'any', capabilities: ['manage_crm'], description: 'Delete special date' },
  'GET /api/crm/opportunities': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List CRM sales opportunities' },
  'POST /api/crm/opportunities': { kind: 'any', capabilities: ['manage_crm'], description: 'Create CRM opportunity' },
  'PUT /api/crm/opportunities/:id': { kind: 'any', capabilities: ['manage_crm'], description: 'Update CRM opportunity' },
  'GET /api/crm/campaigns': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List CRM campaigns' },
  'POST /api/crm/campaigns': { kind: 'any', capabilities: ['manage_crm'], description: 'Create CRM campaign' },
  'PUT /api/crm/campaigns/:id': { kind: 'any', capabilities: ['manage_crm'], description: 'Update CRM campaign' },
  'GET /api/crm/reorder-opportunities': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List CRM reorder opportunities' },
  'GET /api/crm/automations': { kind: 'any', capabilities: ['view_crm', 'manage_crm'], description: 'List CRM automation rules' },
  'PUT /api/crm/automations/:id': { kind: 'any', capabilities: ['manage_crm'], description: 'Update CRM automation rule' },
  'POST /api/crm/automations/run': { kind: 'any', capabilities: ['manage_crm'], description: 'Execute CRM automation rules' },
  'GET /api/crm/reports': { kind: 'any', capabilities: ['view_crm', 'manage_crm', 'view_reports'], description: 'Read CRM analytics reports' },
};

const FAIL_CLOSED_RULE: RouteAccessRule = {
  kind: 'owner_only',
  description: 'Fail-closed default for any unmapped route (Owner only)',
};

export function resolveRouteRule(method: string, routePath: string): RouteAccessRule {
  const key = `${method.toUpperCase()} ${routePath}`;
  return ROUTE_PERMISSION_MAP[key] || FAIL_CLOSED_RULE;
}

export function isRouteExplicitlyMapped(method: string, routePath: string): boolean {
  const key = `${method.toUpperCase()} ${routePath}`;
  return Object.prototype.hasOwnProperty.call(ROUTE_PERMISSION_MAP, key);
}

export function evaluateRouteAccess(
  rule: RouteAccessRule,
  user: User | null | undefined,
  req: express.Request
): { allowed: boolean; status: 401 | 403; error?: string } {
  if (rule.kind === 'public') {
    return { allowed: true, status: 401 };
  }

  if (!user || !user.active) {
    return {
      allowed: false,
      status: 401,
      error: 'Authentication required. Please sign in.',
    };
  }

  if (rule.kind === 'authenticated') {
    return { allowed: true, status: 401 };
  }

  const roleKey = resolveUserRoleKey(user);
  const isOwner = roleKey === 'owner' || user.tier === 1;

  if (rule.kind === 'owner_only') {
    if (isOwner) return { allowed: true, status: 403 };
    return {
      allowed: false,
      status: 403,
      error: 'Access denied: Owner authorization required.',
    };
  }

  if (rule.kind === 'self_or_owner') {
    const paramKey = rule.paramKey || 'id';
    if (isOwner || req.params?.[paramKey] === user.id) {
      return { allowed: true, status: 403 };
    }
    return {
      allowed: false,
      status: 403,
      error: 'Access denied: You may only access or update your own record.',
    };
  }

  if (rule.kind === 'any') {
    if (isOwner || rule.capabilities.some((cap) => hasEffectiveCapability(user, cap))) {
      return { allowed: true, status: 403 };
    }
    return {
      allowed: false,
      status: 403,
      error: `Access denied: Requires one of [${rule.capabilities.join(', ')}].`,
    };
  }

  if (rule.kind === 'all') {
    if (isOwner || rule.capabilities.every((cap) => hasEffectiveCapability(user, cap))) {
      return { allowed: true, status: 403 };
    }
    return {
      allowed: false,
      status: 403,
      error: `Access denied: Requires all of [${rule.capabilities.join(', ')}].`,
    };
  }

  return {
    allowed: false,
    status: 403,
    error: 'Access denied.',
  };
}

export function extractRegisteredExpressRoutes(app: express.Application): Array<{
  method: string;
  path: string;
  key: string;
}> {
  const stack: any[] = (app as any)?._router?.stack || [];
  const routes: Array<{ method: string; path: string; key: string }> = [];

  for (const layer of stack) {
    if (!layer.route) continue;
    const rawPaths = Array.isArray(layer.route.path) ? layer.route.path : [layer.route.path];
    const methodsObj = layer.route.methods || {};
    for (const rawPath of rawPaths) {
      if (typeof rawPath !== 'string' || !rawPath.startsWith('/api')) continue;
      for (const m of Object.keys(methodsObj)) {
        if (!methodsObj[m]) continue;
        const method = m.toUpperCase();
        routes.push({
          method,
          path: rawPath,
          key: `${method} ${rawPath}`,
        });
      }
    }
  }

  return routes;
}
