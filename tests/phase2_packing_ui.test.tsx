// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createRoot, Root } from 'react-dom/client';
import { act } from 'react';
import type { Order, Product } from '../src/types';

const mockStartLoop = vi.fn();
const mockStopLoop = vi.fn();
const mockAcknowledge = vi.fn(async (id: string) => ({ id }));

let mockOrders: Order[] = [];
const mockProducts: Product[] = [
  {
    id: 'prod_1',
    sku: 'KDL001',
    brand: 'Khadlaj',
    name: 'Karus Gold',
    perfume_name: 'Karus Gold',
    concentration: 'EDP',
    size_variant: '100ML',
    category_id: 'cat_amber',
    category_name: 'Amber',
    gender: 'Unisex',
    display_name: 'Khadlaj Karus Gold EDP 100ML',
    barcode: '8901234567001',
    selling_price: 2750,
    avg_cost: 1500,
    is_bundle: false,
    active: true,
    stock_on_hand: 10,
    stock_reserved: 2,
    stock_available: 8,
    low_stock_threshold: 2,
    created_at: '2026-01-01T00:00:00.000Z',
  },
];

vi.mock('../src/lib/audio', () => ({
  sound: {
    playSuccessBeep: vi.fn(),
    playErrorBuzzer: vi.fn(),
    playNewOrderAlert: vi.fn(),
    playInstantOrderAlert: vi.fn(),
    startInstantOrderLoop: (...args: any[]) => mockStartLoop(...args),
    stopInstantOrderLoop: (...args: any[]) => mockStopLoop(...args),
  },
}));

vi.mock('../src/context/AppContext', () => ({
  useApp: () => ({
    orders: mockOrders,
    products: mockProducts,
    batches: [],
    warehouses: [{ id: 'wh_shop', name: 'Shop Floor (Showroom)', code: 'SHOP', is_default_fulfillment: true }],
    packOrder: vi.fn(),
    bookCourier: vi.fn(),
    recordLabelPrinted: vi.fn(),
    verifyTrackingBarcode: vi.fn(),
    dispatchOrder: vi.fn(),
    acknowledgeInstantOrder: mockAcknowledge,
  }),
}));

import { PackingView } from '../src/components/packing/PackingView';

const makeOrder = (overrides: Partial<Order>): Order => ({
  id: 'ord_default',
  invoice_number: 'INV-2026-1001',
  customer_id: 'cust_1',
  customer_name: 'Customer',
  customer_phone: '01712345678',
  delivery_address_text: 'Dhaka',
  channel: 'messenger',
  fulfillment_method: 'steadfast',
  order_barcode: 'INV-2026-1001',
  status: 'confirmed',
  items: [
    {
      id: 'item_1',
      order_id: 'ord_default',
      product_id: 'prod_1',
      product_name: 'Khadlaj Karus Gold EDP 100ML',
      sku: 'KDL001',
      barcode: '8901234567001',
      quantity: 1,
      unit_price: 2750,
      discount_amount: 0,
      total_price: 2750,
      unit_cost_at_sale: 1500,
    },
  ],
  subtotal: 2750,
  delivery_charge: 70,
  discount_amount: 0,
  total: 2820,
  paid_amount: 0,
  due_amount: 2820,
  courier_booked: false,
  label_printed: false,
  tracking_verified: false,
  payments: [],
  created_by: 'usr_owner',
  created_by_name: 'Owner',
  created_at: '2026-04-01T10:00:00.000Z',
  updated_at: '2026-04-01T10:00:00.000Z',
  ...overrides,
});

describe('Phase 2 PackingView: Instant Delivery Alerts & Queue Priority', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
    mockOrders = [
      makeOrder({
        id: 'ord_std',
        invoice_number: 'INV-2026-1001',
        customer_name: 'Standard Buyer',
        fulfillment_method: 'steadfast',
        created_at: '2026-04-01T09:00:00.000Z',
      }),
      makeOrder({
        id: 'ord_inst',
        invoice_number: 'INV-2026-1002',
        customer_name: 'Urgent Instant Buyer',
        fulfillment_method: 'instant_delivery',
        instant_delivery_provider: 'pathao',
        delivery_charge: 0,
        created_at: '2026-04-01T10:00:00.000Z',
      }),
    ];
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('highlights unacknowledged instant orders first, starts alert sound loop, and acknowledges on open', async () => {
    await act(async () => {
      root.render(<PackingView />);
    });

    expect(mockStartLoop).toHaveBeenCalled();
    expect(container.textContent).toContain('Urgent 1-Hour Instant Delivery Order');
    expect(container.textContent).toContain('URGENT 1-HR');

    // Unacknowledged instant order must appear BEFORE earlier standard order in queue
    const text = container.textContent || '';
    const idxInstant = text.indexOf('INV-2026-1002');
    const idxStd = text.indexOf('INV-2026-1001');
    expect(idxInstant).toBeGreaterThan(-1);
    expect(idxStd).toBeGreaterThan(-1);
    expect(idxInstant).toBeLessThan(idxStd);

    // Click Mute Alert stops loop
    const muteBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Mute Alert')
    );
    expect(muteBtn).toBeTruthy();
    await act(async () => {
      muteBtn!.click();
    });
    expect(mockStopLoop).toHaveBeenCalled();

    // Click Open Order acknowledges the instant order
    const openBtn = Array.from(container.querySelectorAll('button')).find(b =>
      b.textContent?.includes('Open Order')
    );
    expect(openBtn).toBeTruthy();
    await act(async () => {
      openBtn!.click();
    });
    expect(mockAcknowledge).toHaveBeenCalledWith('ord_inst');
  });
});
