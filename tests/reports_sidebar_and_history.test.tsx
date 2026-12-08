// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { Capability, Product, ProductStockHistoryResponse, User } from '../src/types';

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
import { ProductStockHistoryView } from '../src/components/inventory/ProductStockHistoryView';
import { StockReportView } from '../src/components/inventory/StockReportView';
import { findParentNavGroupId, resolveNavPath } from '../src/lib/nav-config';

describe('Sidebar Reports Accordion, PrintReportsView Routing & ProductStockHistoryView UI', () => {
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

  it('maps /reports/* routes under reports and maps /inventory/stock-history and /reports/stock-history', () => {
    expect(resolveNavPath('/reports')).toBe('/reports/daily-sales');
    expect(findParentNavGroupId('/reports/daily-sales')).toBe('reports');
    expect(findParentNavGroupId('/reports/daily-control')).toBe('reports');
    expect(findParentNavGroupId('/reports/payment-accounts')).toBe('reports');
    expect(findParentNavGroupId('/reports/inventory-valuation')).toBe('reports');
    expect(findParentNavGroupId('/reports/courier-rto')).toBe('reports');
    expect(findParentNavGroupId('/reports/financial-summary')).toBe('reports');
    expect(findParentNavGroupId('/inventory/stock-report')).toBe('inventory');
    expect(findParentNavGroupId('/inventory/stock-history')).toBe('inventory');
    expect(findParentNavGroupId('/reports/stock-history')).toBe('reports');
  });

  it('expands Reports in Sidebar with all 7 report links and includes Product Stock History under Products & Inventory', () => {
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
      'Product Stock History',
    ];
    for (const label of expectedLabels) {
      const btn = Array.from(reportsPanel.querySelectorAll('button')).find(b =>
        b.textContent?.includes(label)
      );
      expect(btn, `Expected sidebar report link "${label}" inside Reports panel`).toBeTruthy();
    }

    const stockHistBtn = Array.from(reportsPanel.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Product Stock History')
    )!;
    act(() => {
      stockHistBtn.click();
    });
    expect(mockSetActivePath).toHaveBeenCalledWith('/reports/stock-history');
    expect(stockHistBtn.getAttribute('aria-current')).toBe('page');

    // Expand Products & Inventory to verify Stock Report and Product Stock History both exist
    const invBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'Products & Inventory'
    )!;
    act(() => {
      invBtn.click();
    });
    expect(container.textContent).toContain('Stock Report');
    expect(container.textContent).toContain('Product Stock History');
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

  it('renders ProductStockHistoryView matching reference layout with PC summary, export/visibility toolbar, running balance, dates, reference numbers, and parties', async () => {
    const sampleHistory: ProductStockHistoryResponse = {
      product: {
        id: 'prod_1',
        sku: 'KDL006',
        name: 'Karus Gold Absolu',
        display_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
        brand: 'Khadlaj',
        concentration: 'EDP',
        size_variant: '100ML',
        selling_price: 2750,
        avg_cost: 1800,
        current_stock: 12,
      },
      warehouse_id: 'all',
      summary: {
        total_purchase: 15,
        opening_stock: 5,
        total_sell_return: 0,
        stock_transfers_in: 0,
        total_sold: 8,
        total_stock_adjustment: 0,
        positive_adjustments: 0,
        total_purchase_return: 0,
        stock_transfers_out: 0,
        current_stock: 12,
        total_inflow: 20,
        total_outflow: 8,
      },
      movements: [
        {
          id: 'mov_1',
          movement_reason: 'SALE',
          reason_label: 'Customer Sale',
          quantity_delta: -2,
          previous_quantity: 14,
          new_quantity: 12,
          created_at: '2026-12-07T08:15:00.000Z',
          reference_id: 'ord_1',
          reference_number: 'INV-2026-0093',
          warehouse_id: 'wh_outlet',
          warehouse_name: 'Banani Outlet',
          unit_cost: 1800,
          total_cost: 3600,
          customer_name: 'Imran Hossain',
          supplier_name: null,
          party_name: 'Imran Hossain',
          party_type: 'customer',
          actor_name: 'Tanvir Sales',
          notes: 'Walk-in checkout',
        },
        {
          id: 'mov_2',
          movement_reason: 'PO_RECEIVING',
          reason_label: 'PO Receiving',
          quantity_delta: 14,
          previous_quantity: 0,
          new_quantity: 14,
          created_at: '2026-12-01T06:00:00.000Z',
          reference_id: 'po_99',
          reference_number: 'PO-2026-0041',
          warehouse_id: 'wh_main',
          warehouse_name: 'Main Warehouse',
          unit_cost: 1800,
          total_cost: 25200,
          customer_name: null,
          supplier_name: 'Dubai Fragrance Supply',
          party_name: 'Dubai Fragrance Supply',
          party_type: 'supplier',
          actor_name: 'Sobuj Owner',
          notes: 'Initial shipment received',
        },
      ],
      total: 2,
      page: 1,
      page_size: 25,
      total_pages: 1,
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      return new Response(JSON.stringify(sampleHistory), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    mockActivePath = '/inventory/stock-history?product_id=prod_1';
    await act(async () => {
      root.render(<ProductStockHistoryView productId="prod_1" />);
    });

    expect(fetchSpy).toHaveBeenCalled();
    const content = container.textContent || '';
    expect(content).toContain('Product stock history');
    expect(content).toContain('Karus Gold Absolu (KDL006)');
    expect(content).toContain('Quantities In');
    expect(content).toContain('Quantities Out');
    expect(content).toContain('Totals');
    expect(content).toContain('15.00 PC');
    expect(content).toContain('12.00 PC');
    expect(content).toContain('Export CSV');
    expect(content).toContain('Export Excel');
    expect(content).toContain('Column visibility');
    expect(content).toContain('Export PDF');
    expect(content).toContain('Sell');
    expect(content).toContain('Purchase');
    expect(content).toContain('INV-2026-0093');
    expect(content).toContain('PO-2026-0041');
    expect(content).toContain('Imran Hossain');
    expect(content).toContain('- Dubai Fragrance Supply');
    expect(content).toContain('-2.00');
    expect(content).toContain('+14.00');
    expect(content).toContain('12.00');
    expect(content).toContain('14.00');
    expect(content).toContain('Showing 1 to 2 of 2 entries');

    // Warehouse column is hidden by default and becomes visible via Column visibility menu
    expect(container.textContent).not.toContain('Banani Outlet');
    const colVisBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Column visibility')
    )!;
    act(() => {
      colVisBtn.click();
    });
    const whOpt = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'Warehouse'
    )!;
    act(() => {
      whOpt.click();
    });
    expect(container.textContent).toContain('Banani Outlet');
  });

  it('navigates from StockReportView only via intentional Product Name or History clicks and allows text selection without navigating', async () => {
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

    const row = Array.from(container.querySelectorAll('tbody tr')).find(tr =>
      tr.textContent?.includes('Afnan 9AM Dive EDP 100ML')
    );
    expect(row).toBeTruthy();

    // Clicking a plain table cell (like SKU or Brand) must NOT trigger navigation so users can copy text freely
    const skuCell = row!.querySelector('td');
    expect(skuCell).toBeTruthy();
    act(() => {
      skuCell!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(mockSetActivePath).not.toHaveBeenCalled();

    // Clicking Product Name while text is selected must NOT trigger navigation
    const productBtn = Array.from(row!.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Afnan 9AM Dive EDP 100ML')
    );
    expect(productBtn).toBeTruthy();
    const getSelectionSpy = vi.spyOn(window, 'getSelection').mockReturnValue({
      toString: () => 'Afnan 9AM',
    } as Selection);
    act(() => {
      productBtn!.click();
    });
    expect(mockSetActivePath).not.toHaveBeenCalled();
    getSelectionSpy.mockRestore();

    // Intentional click on Product Name navigates to Product Stock History
    act(() => {
      productBtn!.click();
    });
    expect(mockSetActivePath).toHaveBeenCalledWith('/inventory/stock-history?product_id=prod_9am');

    // Intentional click on History button also navigates to Product Stock History
    mockSetActivePath.mockClear();
    const historyBtn = Array.from(row!.querySelectorAll('button')).find(b =>
      b.textContent?.trim() === 'History'
    );
    expect(historyBtn).toBeTruthy();
    act(() => {
      historyBtn!.click();
    });
    expect(mockSetActivePath).toHaveBeenCalledWith('/inventory/stock-history?product_id=prod_9am');
  });
});
