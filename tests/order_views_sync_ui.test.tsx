// @vitest-environment jsdom
import React, { act } from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import type { Order } from '../src/types';

let mockOrders: Order[] = [];
let mockActivePath = '/orders';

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

import { AllOrdersView } from '../src/components/orders/AllOrdersView';
import { TodaysOrdersView } from '../src/components/orders/TodaysOrdersView';

const makeOrder = (id: string, invoice: string, customer: string): Order => ({
  id,
  invoice_number: invoice,
  customer_id: 'cust_1',
  customer_name: customer,
  customer_phone: '01711223344',
  channel: 'messenger',
  order_type: 'direct_sale',
  fulfillment_method: 'steadfast',
  status: 'confirmed',
  items: [],
  subtotal: 2500,
  delivery_charge: 70,
  discount_amount: 0,
  total: 2570,
  order_barcode: `MP-${invoice}`,
  payments: [],
  order_timing: 'today',
  created_by: 'usr_owner',
  created_by_name: 'Sobuj',
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

describe('Order Views Live Synchronization & Error Handling', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    mockOrders = [];
    mockActivePath = '/orders';
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it('re-fetches AllOrdersView when AppContext orders changes and surfaces non-OK API errors', async () => {
    const firstOrder = makeOrder('ORD-1', 'INV-2026-1001', 'Initial Customer');
    const secondOrder = makeOrder('ORD-2', 'INV-2026-1002', 'Brand New Customer');

    mockOrders = [firstOrder];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () =>
          JSON.stringify({
            orders: [firstOrder],
            total: 1,
            page: 1,
            page_size: 25,
            total_pages: 1,
            status_counts: { confirmed: 1 },
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () =>
          JSON.stringify({
            orders: [secondOrder, firstOrder],
            total: 2,
            page: 1,
            page_size: 25,
            total_pages: 1,
            status_counts: { confirmed: 2 },
          }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => JSON.stringify({ error: 'Orders endpoint unavailable' }),
      });

    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(<AllOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Initial Customer');
    expect(container.textContent).not.toContain('Brand New Customer');

    // Simulate AppContext updating with a newly created order
    mockOrders = [secondOrder, firstOrder];
    await act(async () => {
      root.render(<AllOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Brand New Customer');

    // Simulate error on next refresh -> must show error banner instead of wiping silently
    mockOrders = [...mockOrders, makeOrder('ORD-3', 'INV-2026-1003', 'Third')];
    await act(async () => {
      root.render(<AllOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Orders endpoint unavailable');
  });

  it('re-fetches TodaysOrdersView when AppContext orders updates', async () => {
    mockActivePath = '/orders/today/all';
    const order1 = makeOrder('ORD-10', 'INV-2026-1010', 'Today Initial');
    const order2 = makeOrder('ORD-11', 'INV-2026-1011', 'Today Newly Created');

    mockOrders = [order1];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () =>
          JSON.stringify({
            orders: [order1],
            total: 1,
            page: 1,
            page_size: 25,
            total_pages: 1,
            status_counts: { confirmed: 1 },
          }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () =>
          JSON.stringify({
            orders: [order2, order1],
            total: 2,
            page: 1,
            page_size: 25,
            total_pages: 1,
            status_counts: { confirmed: 2 },
          }),
      });

    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(<TodaysOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('Today Initial');

    mockOrders = [order2, order1];
    await act(async () => {
      root.render(<TodaysOrdersView />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain('Today Newly Created');
  });
});
