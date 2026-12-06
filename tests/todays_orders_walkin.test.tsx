// @vitest-environment jsdom
import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import type { Order } from '../src/types';

let mockOrders: Order[] = [];
let mockActivePath = '/orders/today/all';

vi.mock('../src/context/AuthContext', () => ({
  useAuth: () => ({
    can: () => true,
    currentUser: { id: 'usr_owner', name: 'Sobuj', tier: 1 },
  }),
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    activePath: mockActivePath,
    orders: mockOrders,
    products: [],
    customers: [],
    courierBookings: [],
    customerReturns: [],
    settings: { company_name: 'Mirage Perfume', phone: '01999033027', address: 'Banani' },
    cancelOrder: vi.fn(),
    refreshAll: vi.fn(),
    bookCourier: vi.fn(),
  }),
}));

import { TodaysOrdersView } from '../src/components/orders/TodaysOrdersView';

const makeWalkInOrder = (): Order => ({
  id: 'ORD-WALKIN-1',
  invoice_number: 'INV-2026-1001',
  customer_id: 'cust_walkin',
  customer_name: 'Walk-in Customer',
  customer_phone: '',
  channel: 'walk-in',
  order_type: 'direct_sale',
  fulfillment_method: 'n_a_walk_in',
  status: 'delivered',
  items: [
    {
      id: 'item_1',
      order_id: 'ORD-WALKIN-1',
      product_id: 'prod_1',
      product_name: 'Khadlaj Karus Gold Absolu EDP 100ML',
      sku: 'KDL006',
      barcode: '6291100110011',
      quantity: 1,
      unit_price: 2650,
      discount_amount: 0,
      total_price: 2650,
      unit_cost_at_sale: 1800,
    },
  ],
  subtotal: 2650,
  delivery_charge: 0,
  discount_amount: 0,
  total: 2650,
  paid_amount: 2650,
  due_amount: 0,
  order_barcode: 'MP-INV-2026-1001',
  payments: [
    {
      id: 'PAY-1',
      order_id: 'ORD-WALKIN-1',
      method: 'cash',
      amount: 2650,
      payment_account_id: 'acc_cash',
      received_by: 'usr_owner',
      status: 'completed',
      created_at: new Date().toISOString(),
    },
  ],
  order_timing: 'today',
  created_by: 'usr_owner',
  created_by_name: 'Sobuj Sekh (Owner)',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

const makeSteadfastOrder = (): Order => ({
  id: 'ORD-SF-1',
  invoice_number: 'INV-2026-1002',
  customer_id: 'cust_2',
  customer_name: 'Arif Islam',
  customer_phone: '01999033027',
  delivery_address_text: 'Banani, Dhaka',
  channel: 'messenger',
  order_type: 'direct_sale',
  fulfillment_method: 'steadfast',
  status: 'confirmed',
  items: [
    {
      id: 'item_2',
      order_id: 'ORD-SF-1',
      product_id: 'prod_2',
      product_name: 'Armaf Dunescape EDP 100ML',
      sku: 'AMF002',
      barcode: '6294015100022',
      quantity: 1,
      unit_price: 3400,
      discount_amount: 0,
      total_price: 3400,
      unit_cost_at_sale: 2200,
    },
  ],
  subtotal: 3400,
  delivery_charge: 70,
  discount_amount: 0,
  total: 3470,
  paid_amount: 0,
  due_amount: 3470,
  courier_estimated_charge: 70,
  actual_courier_charge: 85,
  order_barcode: 'MP-INV-2026-1002',
  payments: [],
  order_timing: 'today',
  created_by: 'usr_owner',
  created_by_name: 'Sobuj Sekh (Owner)',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

describe("TodaysOrdersView Walk-in & Courier Charge Display", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mockOrders = [];
    mockActivePath = '/orders/today/all';
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("shows '—' instead of ৳70 courier charges and labels shipping as 'Walk-in' for walk-in orders in Combined Sales", async () => {
    const walkIn = makeWalkInOrder();
    const steadfast = makeSteadfastOrder();
    mockOrders = [walkIn, steadfast];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () =>
          JSON.stringify({
            orders: [walkIn, steadfast],
            total: 2,
            page: 1,
            page_size: 25,
            total_pages: 1,
            status_counts: { confirmed: 1, delivered: 1 },
          }),
      })
    );

    await act(async () => {
      root.render(<TodaysOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const rows = Array.from(container.querySelectorAll('tbody tr'));
    expect(rows).toHaveLength(2);

    const walkInRowText = rows[0].textContent || '';
    const walkInCells = Array.from(rows[0].querySelectorAll('td')).map((td) => td.textContent?.trim() || '');
    // Columns: 0 Invoice, 1 Customer, 2 Qty, 3 Status, 4 Payment, 5 Financials, 6 Return, 7 Shipping, 8 Est. 1st, 9 Actual, 10 Variance
    expect(walkInRowText).toContain('Walk-in Customer');
    expect(walkInCells[7]).toContain('Walk-in');
    expect(walkInCells[7]).toContain('Store Counter');
    expect(walkInCells[7]).not.toContain('Self-Pickup');
    expect(walkInCells[7]).not.toContain('Book Steadfast');
    expect(walkInCells[8]).toBe('—');
    expect(walkInCells[9]).toBe('—');
    expect(walkInCells[10]).toBe('—');

    const steadfastCells = Array.from(rows[1].querySelectorAll('td')).map((td) => td.textContent?.trim() || '');
    expect(steadfastCells[7]).toContain('Book Steadfast');
    expect(steadfastCells[8]).toBe('৳70');
    expect(steadfastCells[9]).toBe('৳85');
    expect(steadfastCells[10]).toBe('+৳15');
  });

  it("hides Est. 1st, Actual, and Variance courier columns in Today's Walk-in Sales sub-view", async () => {
    mockActivePath = '/orders/today/walk-in';
    const walkIn = makeWalkInOrder();
    mockOrders = [walkIn];

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () =>
          JSON.stringify({
            orders: [walkIn],
            total: 1,
            page: 1,
            page_size: 25,
            total_pages: 1,
            status_counts: { delivered: 1 },
          }),
      })
    );

    await act(async () => {
      root.render(<TodaysOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const headers = Array.from(container.querySelectorAll('thead th')).map((th) => th.textContent?.trim() || '');
    expect(headers).not.toContain('Est. 1st');
    expect(headers).not.toContain('Actual');
    expect(headers).not.toContain('Variance');
    expect(container.textContent).not.toContain('৳70');
  });
});
