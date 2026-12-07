// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import { hasEffectiveCapability } from '../src/lib/permissions';
import type { Capability, OwnerDashboardOverviewResponse, User } from '../src/types';

let mockUiUser: User | null = null;
const mockSetActivePath = vi.fn();

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: mockUiUser,
    tier: mockUiUser?.tier || 4,
    can: (cap: Capability) => hasEffectiveCapability(mockUiUser, cap),
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    orders: [
      { id: 'ord_pack_1', status: 'confirmed', items: [], payments: [] },
      { id: 'ord_pack_2', status: 'packed', items: [], payments: [] },
    ],
    products: [{ id: 'p_1', stock_available: 1, low_stock_threshold: 3 }],
    setActivePath: mockSetActivePath,
  }),
}));

import { DashboardView } from '../src/components/dashboard/DashboardView';

const SAMPLE_PAYLOAD: OwnerDashboardOverviewResponse = {
  period: {
    preset: '30d',
    label: 'Last 30 days',
    start_date: '2026-11-08',
    end_date: '2026-12-07',
    prev_start_date: '2026-10-09',
    prev_end_date: '2026-11-07',
    comparison_label: 'previous 30 days',
    day_count: 30,
    earliest_record_date: '2026-01-01',
    as_of_date: '2026-12-07',
    generated_at: new Date().toISOString(),
  },
  executive: {
    net_sales: 1842600,
    prev_net_sales: 1648100,
    net_sales_delta_pct: 11.8,
    gross_profit: 542900,
    prev_gross_profit: 480000,
    gross_margin_pct: 29.5,
    operating_profit: 216400,
    operating_margin_pct: 11.7,
    operating_expenses_total: 326500,
    cogs: 1299700,
    order_booked_sales: 1842600,
    cash_and_equivalents: 628500,
    customer_receivables_total: 318700,
    customer_receivables_overdue: 102400,
    customer_receivables_unscheduled_count: 0,
    supplier_payables_total: 472300,
    supplier_payables_due_soon: 138000,
    supplier_advances_total: 45000,
    inventory_at_cost: 1485000,
    warehouses_count: 2,
    orders_count: 342,
    prev_orders_count: 316,
    orders_delta_pct: 8.2,
    accounting_basis_note: 'Accrual journals + verified subledgers.',
  },
  sales_performance: {
    trend: [
      { label: 'W1', start_date: '2026-11-08', end_date: '2026-11-15', net_sales: 420000, gross_profit: 124000, retail_sales: 240000, wholesale_sales: 180000, orders_count: 80 },
      { label: 'W2', start_date: '2026-11-16', end_date: '2026-11-23', net_sales: 460000, gross_profit: 136000, retail_sales: 265000, wholesale_sales: 195000, orders_count: 88 },
      { label: 'W3', start_date: '2026-11-24', end_date: '2026-11-30', net_sales: 480000, gross_profit: 141000, retail_sales: 278000, wholesale_sales: 202000, orders_count: 86 },
      { label: 'W4', start_date: '2026-12-01', end_date: '2026-12-07', net_sales: 482600, gross_profit: 141900, retail_sales: 286700, wholesale_sales: 195900, orders_count: 88 },
    ],
    segment_mix: {
      net_sales: 1842600,
      retail_sales: 1069700,
      retail_pct: 58.1,
      wholesale_sales: 772900,
      wholesale_pct: 41.9,
    },
    channel_mix: {
      total_orders: 342,
      walk_in_orders: 185,
      walk_in_pct: 54.1,
      messenger_orders: 157,
      messenger_pct: 45.9,
      excluded_legacy_orders_count: 0,
    },
    payment_method_mix: {
      total_received: 1680000,
      cash: 520800,
      cash_pct: 31,
      bkash: 436800,
      bkash_pct: 26,
      bank: 319200,
      bank_pct: 19,
      nagad: 235200,
      nagad_pct: 14,
      other: 168000,
      other_pct: 10,
    },
    channel_segment_matrix: {
      walk_in: { retail: 595000, wholesale: 100000, total: 695000, wholesale_share_pct: 14.4 },
      messenger: { retail: 474700, wholesale: 672900, total: 1147600, wholesale_share_pct: 58.6 },
      total: { retail: 1069700, wholesale: 772900, total: 1842600, wholesale_share_pct: 41.9 },
    },
  },
  wholesale: {
    net_sales: 772900,
    share_of_sales_pct: 41.9,
    gross_profit: 169900,
    gross_margin_pct: 22.0,
    active_customers: 38,
    orders_count: 42,
    avg_order_value: 18402,
    trend_buckets: [
      { label: 'W1', retail_sales: 240000, wholesale_sales: 180000 },
      { label: 'W2', retail_sales: 265000, wholesale_sales: 195000 },
    ],
    customer_concentration: {
      active_accounts: 38,
      total_wholesale_sales: 772900,
      top_accounts: [{ customer_id: 'c1', name: 'Aroma House', sales: 185000, pct: 23.9 }],
      others_sales: 587900,
      others_pct: 76.1,
    },
  },
  customer_credit: {
    total_due: 318700,
    wholesale_due: 274200,
    wholesale_share_pct: 86,
    retail_due: 44500,
    retail_share_pct: 14,
    overdue_amount: 102400,
    overdue_accounts_count: 12,
    high_priority_count: 5,
    unscheduled_amount: 0,
    unscheduled_invoices_count: 0,
    has_due_dates_configured: true,
    has_credit_limits_configured: true,
    missing_prerequisites: [],
    aging: {
      current_not_due: 143000,
      overdue_1_30: 73300,
      overdue_31_60: 51000,
      overdue_over_60: 51400,
      unscheduled_no_due_date: 0,
    },
    collection_queue: [
      { customer_id: 'c1', name: 'Aroma House', segment: 'wholesale', outstanding: 68000, overdue_days: 42, status_label: '42 days' },
    ],
    credit_limit_breaches_count: 2,
    collections_due_this_week: 86000,
  },
  purchasing_payables: {
    purchases_received_period: 865000,
    credit_purchases_period: 540000,
    credit_purchases_pct: 62.4,
    supplier_payments_period: 325000,
    total_payable: 472300,
    due_within_7_days: 138000,
    due_within_30_days: 280000,
    overdue_amount: 61400,
    unscheduled_amount: 0,
    unscheduled_count: 0,
    supplier_advances_total: 45000,
    open_purchase_orders_count: 6,
    open_purchase_orders_value: 215000,
    invoices_awaiting_approval_count: null,
    has_invoice_due_dates: true,
    missing_prerequisites: [],
    aging: {
      not_yet_due: 179000,
      overdue_1_30: 142000,
      overdue_31_60: 89900,
      overdue_over_60: 61400,
      unscheduled_no_due_date: 0,
    },
    attention_rows: [
      { supplier_id: 's1', name: 'Dubai Fragrance LLC', terms: 'Net 30', due_date: '2026-12-10', status_label: '2026-12-10', is_overdue: false, balance_due: 185000 },
    ],
  },
  cash_working_capital: {
    cash: { total: 628500, cash_in_tills: 78000, bank: 385000, bkash_nagad: 165500 },
    customer_receivables: { total: 318700, wholesale: 274200, retail: 44500, overdue: 102400 },
    courier_clearing: { net_receivable_expected: 186400, gross_cod_awaiting_settlement: 214800, expected_deductions: 28400, unmatched_variance: 4650 },
    supplier_obligations: { total: 472300, due_within_7_days: 138000, due_within_30_days: 280000, overdue: 61400, supplier_advances_prepaid: 45000, other_tracked_liabilities: 70500 },
    efficiency: {
      dso_days: 24,
      dpo_days: 38,
      dio_days: 72,
      ccc_days: 58,
      dso_note: 'Based on period sales',
      dpo_note: 'Based on period purchases',
      dio_note: 'Based on period COGS',
      ccc_note: 'DIO + DSO - DPO',
    },
  },
  inventory_health: {
    total_skus: 210,
    healthy_count: 151,
    low_stock_count: 34,
    out_of_stock_count: 17,
    inactive_count: 8,
    inventory_at_cost: 1485000,
    reserved_at_cost: 142000,
    available_at_cost: 1343000,
    slow_moving_skus: 12,
    inventory_turnover: 10.65,
    period_cogs: 1299700,
    warehouses: [
      { warehouse_id: 'w1', name: 'Main Store', value_at_cost: 1010000, pct: 68 },
      { warehouse_id: 'w2', name: 'Shop Floor', value_at_cost: 475000, pct: 32 },
    ],
  },
  courier_control: {
    providers_supported: ['steadfast', 'pathao', 'carrybee'],
    active_provider_label: 'Steadfast',
    total_bookings: 124,
    unconfirmed_charge_count: 6,
    mismatch_count: 3,
    pending_payout_count: 24,
    matched_count: 91,
    status_mix: {
      total_expected_cod: 486000,
      matched_amount: 300000,
      matched_pct: 62,
      pending_payout_amount: 140000,
      pending_payout_pct: 29,
      mismatch_amount: 28000,
      mismatch_pct: 6,
      unconfirmed_charge_amount: 18000,
      unconfirmed_charge_pct: 3,
    },
    gross_cod_awaiting_settlement: 222450,
    confirmed_delivery_charges: 31200,
    cod_service_fees: 3600,
    vat_tax_and_adjustments: 1250,
    expected_net_payout: 186400,
    actual_payout_received: 95000,
    remaining_payout_due: 86750,
    unmatched_settlement_variance: 4650,
    customer_shipping_fees: 38400,
  },
  action_center: [
    {
      id: 'act_1',
      severity: 'red',
      title: 'Courier settlement mismatch',
      description: 'Unmatched variance needs investigation.',
      meta: '৳4,650 · Investigate reconciliation',
      route: '/accounting/reconciliation',
    },
  ],
  data_foundations: [
    {
      id: 'df_1',
      label: 'Direct Customer A/R separation',
      detail: 'Steadfast COD excluded from Customer Trade A/R.',
      status: 'verified',
      badge: 'Verified',
    },
  ],
};

describe('Owner Dashboard V3 UI — Fidelity, Custom Range, Courier 8 Metrics, Channel Restriction & Role Isolation', () => {
  let container: HTMLDivElement;
  let root: Root;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    originalFetch = globalThis.fetch;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mockSetActivePath.mockReset();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    globalThis.fetch = originalFetch;
    mockUiUser = null;
  });

  it('renders V3 Owner Overview, supports Custom Range Apply/Cancel, omits All Time, shows 8 Courier metrics, and restricts channels to Walk-in & Messenger', async () => {
    mockUiUser = {
      id: 'usr_owner',
      name: 'Owner',
      email: 'sobuj@mirageperfume.com',
      phone: '01700000000',
      role: 'Owner',
      role_key: 'owner',
      tier: 1,
      active: true,
      capabilities: [],
      toggles: {},
      created_at: new Date().toISOString(),
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('preset=custom')) {
        return new Response(
          JSON.stringify({
            ...SAMPLE_PAYLOAD,
            period: {
              ...SAMPLE_PAYLOAD.period,
              preset: 'custom',
              label: 'Custom Range',
              start_date: '2026-10-01',
              end_date: '2026-10-15',
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify(SAMPLE_PAYLOAD), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    globalThis.fetch = fetchMock as any;

    await act(async () => {
      root.render(<DashboardView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const dash = container.querySelector('[data-testid="owner-dashboard-v3"]');
    expect(dash).toBeTruthy();

    const text = container.textContent || '';
    const rangeButtons = Array.from(container.querySelectorAll('.v3-range button')).map((b) =>
      b.textContent?.trim()
    );
    expect(rangeButtons).toEqual([
      'Today',
      '7 Days',
      '30 Days',
      'Month to Date',
      '12 Months',
      'Custom Range',
    ]);
    expect(text).not.toContain('All Time');

    // Channels: Walk-in / POS and Messenger ONLY
    expect(text).toContain('Walk-in / POS');
    expect(text).toContain('Messenger');
    expect(text).not.toContain('WhatsApp');
    expect(text).not.toContain('Website');

    // Courier Expected Payout 8 metrics
    const courierCard = container.querySelector('[data-testid="courier-expected-payout-card"]');
    expect(courierCard?.textContent).toContain('Gross COD awaiting settlement');
    expect(courierCard?.textContent).toContain('Confirmed courier delivery charges');
    expect(courierCard?.textContent).toContain('COD service fees');
    expect(courierCard?.textContent).toContain('VAT, tax & other confirmed adjustments');
    expect(courierCard?.textContent).toContain('Expected Net Payout');
    expect(courierCard?.textContent).toContain('Actual Payout Received');
    expect(courierCard?.textContent).toContain('Remaining Payout Due');
    expect(courierCard?.textContent).toContain('Unmatched Settlement Variance');

    // Supplier Advances separated from Supplier Payables
    expect(text).toContain('Supplier advances (prepayments, separate from A/P)');

    // Open Custom Range picker -> set Start & End -> Apply
    const customBtn = Array.from(container.querySelectorAll('.v3-range button')).find(
      (b) => b.textContent?.trim() === 'Custom Range'
    ) as HTMLButtonElement;
    await act(async () => {
      customBtn.click();
    });

    const picker = container.querySelector('[data-testid="custom-range-picker"]');
    expect(picker).toBeTruthy();

    const startInput = container.querySelector('#v3-custom-start') as HTMLInputElement;
    const endInput = container.querySelector('#v3-custom-end') as HTMLInputElement;
    const setNativeValue = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      setNativeValue.call(startInput, '2026-10-01');
      startInput.dispatchEvent(new Event('change', { bubbles: true }));
      setNativeValue.call(endInput, '2026-10-15');
      endInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const applyBtn = Array.from(picker!.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Apply'
    ) as HTMLButtonElement;
    await act(async () => {
      applyBtn.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(
      fetchMock.mock.calls.some((call) =>
        String(call[0]).includes('preset=custom&start_date=2026-10-01&end_date=2026-10-15')
      )
    ).toBe(true);
  });

  it('isolates Packing Team from financial overview API & metrics', async () => {
    mockUiUser = {
      id: 'usr_pack',
      name: 'Packing Staff',
      email: 'kalam@mirageperfume.com',
      phone: '01700000004',
      role: 'Packing Team',
      role_key: 'packing',
      tier: 4,
      active: true,
      capabilities: ['pack_orders', 'dispatch_orders', 'view_sales_orders'],
      toggles: {},
      created_at: new Date().toISOString(),
    };

    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as any;

    await act(async () => {
      root.render(<DashboardView />);
    });

    expect(container.querySelector('[data-testid="operational-role-dashboard"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="owner-dashboard-v3"]')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent).not.toContain('Gross profit');
    expect(container.textContent).not.toContain('Operating profit');
    expect(container.textContent).toContain('Orders awaiting packing');
  });
});
