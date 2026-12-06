// @vitest-environment jsdom
import React, { act } from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';

const mockAppState = {
  activePath: '/orders',
  setActivePath: vi.fn(),
  sidebarOpen: false,
  setSidebarOpen: vi.fn(),
  toggleSidebar: vi.fn(),
  orders: [
    {
      id: 'ord_1',
      invoice_number: 'INV-2026-1001',
      customer_id: 'cust_1',
      customer_name: 'Arif Islam',
      customer_phone: '01999033027',
      channel: 'messenger',
      order_type: 'direct_sale',
      fulfillment_method: 'steadfast',
      status: 'confirmed',
      items: [
        {
          id: 'item_1',
          product_id: 'prod_1',
          sku: 'KDL006',
          product_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
          quantity: 1,
          unit_price: 2750,
          total_price: 2750,
        },
      ],
      subtotal: 2750,
      delivery_charge: 70,
      discount_amount: 0,
      total: 2820,
      order_barcode: 'MP-INV-2026-1001',
      payments: [{ method: 'cod_pending', amount: 0, status: 'pending' }],
      order_timing: 'today',
      created_by: 'usr_owner',
      created_by_name: 'Sobuj',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ],
  products: [
    {
      id: 'prod_1',
      sku: 'KDL006',
      brand: 'Khadlaj',
      perfume_name: 'Karus Gold Absolu',
      display_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
      concentration: 'EDP',
      size: '100ML',
      category: 'Amber',
      gender: 'Unisex',
      barcode: '6291107971001',
      avg_cost: 1800,
      selling_price: 2750,
      on_hand: 10,
      reserved: 1,
      available: 9,
      reorder_level: 3,
      active: true,
    },
  ],
  customers: [
    {
      id: 'cust_1',
      name: 'Arif Islam',
      phone: '01999033027',
      customer_type: 'retail',
      city: 'Dhaka',
      total_spent: 2820,
      order_count: 1,
    },
  ],
  courierBookings: [],
  customerReturns: [],
  stockMovements: [
    {
      id: 'sm_1',
      product_id: 'prod_1',
      product_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
      sku: 'KDL006',
      warehouse_id: 'wh_main',
      warehouse_name: 'Main Store',
      quantity_change: -1,
      unit_cost: 1800,
      total_value: -1800,
      reason: 'SALE',
      reference_id: 'ord_1',
      created_by: 'usr_owner',
      created_by_name: 'Sobuj',
      created_at: new Date().toISOString(),
    },
  ],
  warehouses: [{ id: 'wh_main', name: 'Main Store', code: 'MAIN', is_default: true }],
  paymentAccounts: [{ id: 'acc_cash', account_name: 'Showroom Till', account_type: 'cash', balance: 10000, active: true }],
  expenses: [],
  accounts: [],
  journalEntries: [],
  settings: {
    company_name: 'Mirage Perfume',
    phone: '01999033027',
    address: 'Banani, Dhaka',
    delivery_charge_dhaka: 70,
    delivery_charge_outside: 120,
  },
  cancelOrder: vi.fn(),
  refreshAll: vi.fn(),
  bookCourier: vi.fn(),
  addProduct: vi.fn(),
  updateProduct: vi.fn(),
  deleteProduct: vi.fn(),
  createStockMovement: vi.fn(),
  createCustomerReturn: vi.fn(),
  updateRtoCourierFee: vi.fn(),
  isPosWorkspaceMode: false,
};

vi.mock('../src/context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    can: () => true,
    currentUser: {
      id: 'usr_owner',
      name: 'Sobuj',
      email: 'sobuj@mirageperfume.com',
      phone: '01999033027',
      tier: 1,
      role: 'Owner',
      role_key: 'owner',
      active: true,
    },
    users: [],
    allUsers: [],
    tier: 1,
    isAuthenticated: true,
    isLoading: false,
    sessionToken: 'test-token',
    updateProfile: vi.fn(),
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  AppProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useApp: () => mockAppState,
}));

import { AllOrdersView } from '../src/components/orders/AllOrdersView';
import { TodaysOrdersView } from '../src/components/orders/TodaysOrdersView';
import { ProductsView } from '../src/components/inventory/ProductsView';
import { StockLedgerView } from '../src/components/inventory/StockLedgerView';
import { CustomerReturnsView } from '../src/components/returns/CustomerReturnsView';
import { CustomersView } from '../src/components/customers/CustomersView';
import { IncomeView } from '../src/components/accounting/IncomeView';
import { UserProfileView } from '../src/components/profile/UserProfileView';

describe('Enterprise Responsive Layout & Shared Data Table Architecture', () => {
  let container: HTMLDivElement;
  let root: Root;

  const mockJsonResponse = (data: unknown) => ({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: async () => JSON.stringify(data),
    json: async () => data,
  });

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/api/orders')) {
          return Promise.resolve(
            mockJsonResponse({
              orders: mockAppState.orders,
              total: 1,
              page: 1,
              page_size: 25,
              total_pages: 1,
              status_counts: { confirmed: 1 },
            })
          );
        }
        if (url.includes('/api/customers')) {
          return Promise.resolve(mockJsonResponse({ customers: mockAppState.customers, total: 1 }));
        }
        return Promise.resolve(mockJsonResponse({}));
      })
    );
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('defines full-width workspace and internal table horizontal scroll primitives in index.css', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
    expect(css).toContain('.erp-page-workspace');
    expect(css).toMatch(/\.erp-page-workspace\s*\{[^}]*width:\s*100%[^}]*max-width:\s*none/s);
    expect(css).toContain('.dense-table-scroll');
    expect(css).toMatch(/\.dense-table-scroll\s*\{[^}]*overflow-x:\s*auto/s);
    expect(css).toMatch(/\.dense-table-container\s*\{[^}]*width:\s*100%/s);
  });

  it('renders AllOrdersView and TodaysOrdersView at full workspace width with scrollable wide tables', async () => {
    for (const [label, Component] of [
      ['AllOrdersView', AllOrdersView],
      ['TodaysOrdersView', TodaysOrdersView],
    ] as const) {
      await act(async () => {
        root.render(<Component />);
      });

      const rootEl = container.firstElementChild as HTMLElement | null;
      expect(rootEl, `${label} should mount`).not.toBeNull();
      expect(rootEl!.className).toContain('erp-page-workspace');
      expect(rootEl!.className).not.toMatch(/\bmax-w-(7xl|6xl|\[1400px\]|\[1600px\])\b/);

      const table = container.querySelector('table');
      expect(table, `${label} should render table`).not.toBeNull();
      expect(table!.className).toContain('w-full');
      expect(table!.className).toMatch(/min-w-\[\d+px\]/);

      const scrollWrapper = table!.closest('.dense-table-scroll, .overflow-x-auto, .overflow-auto');
      expect(scrollWrapper, `${label} table must live inside a scrollable wrapper`).not.toBeNull();
    }
  });

  it('renders ProductsView, StockLedgerView, CustomerReturnsView, CustomersView, and IncomeView with erp-page-workspace and scrollable tables', async () => {
    for (const [label, Component] of [
      ['ProductsView', ProductsView],
      ['StockLedgerView', StockLedgerView],
      ['CustomerReturnsView', CustomerReturnsView],
      ['CustomersView', CustomersView],
      ['IncomeView', IncomeView],
    ] as const) {
      await act(async () => {
        root.render(<Component />);
      });

      const rootEl = container.firstElementChild as HTMLElement | null;
      expect(rootEl, `${label} should mount`).not.toBeNull();
      expect(rootEl!.className).toContain('erp-page-workspace');
      expect(rootEl!.className).not.toMatch(/\bmax-w-(7xl|6xl|\[1400px\]|\[1600px\])\b/);

      const table = container.querySelector('table');
      expect(table, `${label} should render table`).not.toBeNull();
      expect(table!.className).toContain('w-full');
      expect(table!.className).toMatch(/min-w-\[\d+px\]/);

      const scrollWrapper = table!.closest('.dense-table-scroll, .overflow-x-auto, .overflow-auto');
      expect(scrollWrapper, `${label} table must live inside a scrollable wrapper`).not.toBeNull();
    }
  });

  it('keeps focused form/profile containers (UserProfileView) comfortably bounded instead of stretching full ultrawide', async () => {
    await act(async () => {
      root.render(<UserProfileView />);
    });

    const rootEl = container.firstElementChild as HTMLElement | null;
    expect(rootEl).not.toBeNull();
    expect(rootEl!.className).toContain('max-w-4xl');
  });

  it('keeps App main workspace canvas flexible (flex-1 min-w-0) so sidebar collapse/overlay expands content automatically', () => {
    const appSource = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(appSource).toContain('data-testid="main-workspace-canvas"');
    expect(appSource).toMatch(/className=\{`flex-1 overflow-y-auto[^`]*min-w-0/);
  });
});
