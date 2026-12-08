// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { Capability, Product, User } from '../src/types';

let mockActivePath = '/reports/daily-sales';
const mockSetActivePath = vi.fn((next: string) => {
  mockActivePath = next;
});
const mockRefreshAll = vi.fn(async () => {});
const mockFetchPaymentAccountsReport = vi.fn(async () => ({
  accounts: [],
  totals: { total_inflow: 0, total_outflow: 0, current_balance: 0 },
}));
const mockFetchDailyBusinessControlReport = vi.fn(async () => ({ rows: [], summary: {} }));
let mockCanViewCost = true;

const MOCK_USER: User = {
  id: 'usr_owner',
  name: 'Sobuj Owner',
  email: 'sobuj@mirageperfume.com',
  phone: '01700000001',
  role: 'Owner',
  role_key: 'owner',
  tier: 1,
  active: true,
  capabilities: ['view_reports', 'view_inventory_reports', 'view_inventory_stock', 'view_cost_margin', 'view_sales_financial_ledger'],
  toggles: {},
  created_at: '2026-01-01T00:00:00.000Z',
};

const MOCK_PRODUCTS: Product[] = [
  {
    id: 'prod_1',
    sku: 'KDL006',
    name: 'Karus Gold Absolu',
    display_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
    brand: 'Khadlaj',
    concentration: 'EDP',
    size_variant: '100ML',
    barcode: '629110852006',
    category_id: 'cat_1',
    category_name: 'Oriental',
    selling_price: 2750,
    avg_cost: 1800,
    stock_on_hand: 12,
    stock_reserved: 2,
    stock_available: 10,
    low_stock_threshold: 4,
    is_bundle: false,
    active: true,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    currentUser: MOCK_USER,
    sessionToken: 'test-session-token',
    tier: 1,
    can: (cap: Capability) => (cap === 'view_cost_margin' ? mockCanViewCost : true),
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => {
    const [activePath, setStatePath] = useState(mockActivePath);
    const [sidebarOpen, setSidebarOpen] = useState(true);
    const navigate = (p: string) => {
      mockSetActivePath(p);
      setStatePath(p);
    };
    return {
      activePath,
      setActivePath: navigate,
      orders: [
        {
          id: 'ord_1',
          invoice_number: 'INV-2026-0093',
          channel: 'walk_in',
          fulfillment_method: 'walk_in',
          status: 'delivered',
          customer_id: 'cust_1',
          customer_name: 'Imran Hossain',
          customer_phone: '01712345678',
          customer_address: 'Walk-in',
          delivery_zone: 'inside_dhaka',
          items: [{ id: 'oi_1', product_id: 'prod_1', product_name: 'Khadlaj Karus Gold', sku: 'KDL006', quantity: 1, unit_price: 2750, unit_cost_at_sale: 1800, line_total: 2750 }],
          subtotal: 2750,
          discount: 0,
          delivery_charge: 0,
          total: 2750,
          paid_amount: 2750,
          due_amount: 0,
          payment_status: 'paid',
          payments: [],
          created_by: 'usr_owner',
          created_at: '2026-12-07T08:00:00.000Z',
          updated_at: '2026-12-07T08:00:00.000Z',
        },
      ],
      products: MOCK_PRODUCTS,
      courierBookings: [],
      pnlReport: { revenue: 2750, cogs: 1800, gross_profit: 950, expenses: 0, net_profit: 950 },
      balanceSheetReport: { assets: 10000, liabilities: 1000, equity: 9000 },
      settings: { company_name: 'Mirage Perfume Bangladesh' },
      sidebarOpen,
      setSidebarOpen,
      refreshAll: mockRefreshAll,
      fetchPaymentAccountsReport: mockFetchPaymentAccountsReport,
      fetchDailyBusinessControlReport: mockFetchDailyBusinessControlReport,
    };
  },
}));

import { Sidebar } from '../src/components/layout/Sidebar';
import { PrintReportsView } from '../src/components/dashboard/PrintReportsView';
import { StockReportView } from '../src/components/inventory/StockReportView';
import { findParentNavGroupId, resolveNavPath } from '../src/lib/nav-config';

describe('Sidebar Reports Accordion, PrintReportsView Routing & StockReportView Integrity', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    mockActivePath = '/reports/daily-sales';
    mockCanViewCost = true;
    mockSetActivePath.mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('maps /reports/* routes under reports and keeps Stock Report under inventory without Product Stock History', () => {
    expect(resolveNavPath('/reports')).toBe('/reports/daily-sales');
    expect(findParentNavGroupId('/reports/daily-sales')).toBe('reports');
    expect(findParentNavGroupId('/reports/daily-control')).toBe('reports');
    expect(findParentNavGroupId('/reports/payment-accounts')).toBe('reports');
    expect(findParentNavGroupId('/reports/inventory-valuation')).toBe('reports');
    expect(findParentNavGroupId('/reports/courier-rto')).toBe('reports');
    expect(findParentNavGroupId('/reports/financial-summary')).toBe('reports');
    expect(findParentNavGroupId('/inventory/stock-report')).toBe('inventory');
    expect(findParentNavGroupId('/inventory/stock-history')).toBeNull();
    expect(findParentNavGroupId('/reports/stock-history')).toBeNull();
  });

  it('excludes Product Stock History from Sidebar while preserving Stock Report and all 6 Reports links', () => {
    act(() => {
      root.render(<Sidebar />);
    });

    const reportsBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'Reports'
    );
    expect(reportsBtn).toBeTruthy();
    expect(reportsBtn?.getAttribute('aria-expanded')).toBe('true');

    const reportsPanel = reportsBtn!.nextElementSibling as HTMLElement;
    expect(reportsPanel).toBeTruthy();

    const expectedLabels = [
      'Daily Sales & Profit Summary',
      'Daily Business Control Matrix',
      'Payment Accounts Audit',
      'Inventory Valuation & Reorder Sheet',
      'Steadfast Courier & RTO Audit',
      'Executive P&L & Balance Sheet',
    ];
    for (const label of expectedLabels) {
      const btn = Array.from(reportsPanel.querySelectorAll('button')).find(b =>
        b.textContent?.includes(label)
      );
      expect(btn, `Expected sidebar report link "${label}" inside Reports panel`).toBeTruthy();
    }

    expect(container.textContent).not.toContain('Product Stock History');

    // Expand Products & Inventory to verify Stock Report exists and Product Stock History does not
    const invBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'Products & Inventory'
    )!;
    act(() => {
      invBtn.click();
    });
    expect(container.textContent).toContain('Stock Report');
    expect(container.textContent).not.toContain('Product Stock History');
  });

  it('renders PrintReportsView without horizontal report tabs and switches content by sidebar route', async () => {
    mockActivePath = '/reports/courier-rto';
    await act(async () => {
      root.render(<PrintReportsView />);
    });

    const text = container.textContent || '';
    expect(text).toContain('Steadfast Courier & RTO Audit');
    const tabButtons = Array.from(container.querySelectorAll('button')).filter(b =>
      b.textContent?.includes('Daily Business Control Matrix') ||
      b.textContent?.includes('Payment Accounts Audit')
    );
    expect(tabButtons).toHaveLength(0);
  });

  it('renders StockReportView intact without any Product Stock History button or column', async () => {
    const mockStockReport = {
      summary: {
        total_stock_on_hand: 0,
        closing_stock_value_purchase: 0,
        closing_stock_value_sale: 0,
        potential_profit: 0,
        profit_margin_pct: 0,
        total_units_sold: 11,
        total_transferred: 0,
        total_adjusted: 1,
        total_products_count: 1,
        low_stock_count: 1,
      },
      products: [
        {
          id: 'prod_9am',
          sku: '0002',
          name: '9AM Dive',
          display_name: 'Afnan 9AM Dive EDP 100ML',
          brand: 'Afnan',
          category_name: '100ML - EDP',
          location: 'Mirage Perfumes(Retail)',
          selling_price: 2750,
          avg_cost: 1800,
          current_stock: 0,
          available_stock: 0,
          closing_stock_value_purchase: 0,
          closing_stock_value_sale: 0,
          potential_profit: 0,
          profit_margin_pct: 0,
          total_unit_sold: 11,
          total_transferred: 0,
          total_adjusted: 1,
        },
      ],
      total: 1,
      page: 1,
      page_size: 25,
      total_pages: 1,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(JSON.stringify(mockStockReport), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    mockActivePath = '/inventory/stock-report';
    await act(async () => {
      root.render(<StockReportView />);
    });

    expect(container.textContent).toContain('Stock Report');
    expect(container.textContent).toContain('Afnan 9AM Dive EDP 100ML');
    expect(container.textContent).not.toContain('Stock History');
    const headers = Array.from(container.querySelectorAll('th')).map(th => th.textContent?.trim());
    expect(headers).not.toContain('History');
  });
});
